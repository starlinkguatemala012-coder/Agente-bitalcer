/**
 * Índice semántico opcional: chunks + embeddings en disco (JSON) + búsqueda por coseno.
 * Fase 2 del plan «igualar VS Code». Si falla el proveedor o no hay caché válida, degradar sin romper el servidor.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolveFrom, readText, writeText } from './lib.js';
import { hashChunkText, chunkReuseKey, reuseMapFromStoredChunks } from './lib/semantic-vector-store.js';
import {
  acquireSemanticSqlite,
  releaseSemanticSqlite,
  ensureDbDirectory,
  initMetaTable,
  setMeta,
  createVecTable,
  insertChunksTransaction,
  knnSearch,
  tryOpenSemanticSqlite,
  readSqliteIndexMeta
} from './lib/semantic-sqlite-store.js';

/** @type {{ chunks: Array<{ path: string, vec: number[], snippet: string }>, dim: number, fingerprint: string, provider: string, model: string, workspaceRoot: string, storeVersion?: number } | null} */
let loaded = null;

export function invalidateSemanticIndex() {
  loaded = null;
  releaseSemanticSqlite();
}

/**
 * @param {object} [agentCfg] config.agent
 */
export function getSemanticIndexStatus(agentCfg = {}) {
  const si = agentCfg.semanticIndex ?? {};
  const vs = String(si.vectorStore ?? 'json').toLowerCase();
  const sqliteActive = loaded?.backend === 'sqlite';
  return {
    configEnabled: si.enabled === true,
    incremental: si.incremental !== false,
    vectorStore: vs,
    loaded: Boolean(loaded),
    chunkCount: sqliteActive ? (loaded.chunkCount ?? 0) : (loaded?.chunks?.length ?? 0),
    dim: loaded?.dim ?? null,
    provider: loaded?.provider ?? null,
    model: loaded?.model ?? null,
    storeVersion: loaded?.storeVersion ?? null,
    cacheFingerprint: loaded?.fingerprint ?? null,
    sqliteBackend: sqliteActive
  };
}

function cosineSimilarity(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d > 0 ? dot / d : 0;
}

function chunkDocument(content, chunkChars, overlap) {
  const c = String(content ?? '');
  const size = Math.max(200, Math.min(8000, chunkChars));
  const ov = Math.max(0, Math.min(Math.floor(size / 2), overlap));
  if (!c.length) return [];
  const out = [];
  for (let i = 0; i < c.length; i += size - ov) {
    out.push(c.slice(i, i + size));
    if (i + size >= c.length) break;
  }
  return out;
}

function buildAllChunks(documents, chunkChars, chunkOverlap, maxChunks) {
  /** @type {Array<{ path: string, text: string, ci: number, th: string }>} */
  const chunks = [];
  const cap = Math.max(50, Math.min(20_000, maxChunks));
  for (const doc of documents) {
    if (chunks.length >= cap) break;
    const parts = chunkDocument(doc.content, chunkChars, chunkOverlap);
    for (let i = 0; i < parts.length; i++) {
      if (chunks.length >= cap) break;
      const text = parts[i];
      if (!text.trim()) continue;
      chunks.push({ path: doc.path, text, ci: i, th: hashChunkText(text) });
    }
  }
  return chunks;
}

async function fetchWithTimeout(url, opts, timeoutMs) {
  const ms = Math.max(5000, Math.min(600_000, timeoutMs));
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
}

async function embedOllamaOne(text, baseUrl, model, timeoutMs) {
  const base = String(baseUrl || '').replace(/\/$/, '');
  const url = `${base}/embeddings`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, prompt: text })
    },
    timeoutMs
  );
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Ollama embeddings HTTP ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  const emb = data.embedding;
  if (!Array.isArray(emb) || emb.length === 0) throw new Error('Ollama embeddings: respuesta sin vector');
  return emb.map(Number);
}

async function embedOpenAIBatch(texts, apiKey, model, timeoutMs) {
  if (!apiKey) throw new Error('OpenAI API key no configurada (apiKeys.openai)');
  const res = await fetchWithTimeout(
    'https://api.openai.com/v1/embeddings',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, input: texts })
    },
    timeoutMs
  );
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`OpenAI embeddings HTTP ${res.status}: ${t.slice(0, 240)}`);
  }
  const data = await res.json();
  const list = data.data;
  if (!Array.isArray(list)) throw new Error('OpenAI embeddings: data inválida');
  list.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return list.map((row) => {
    const emb = row.embedding;
    if (!Array.isArray(emb)) throw new Error('OpenAI embeddings: fila sin vector');
    return emb.map(Number);
  });
}

/** API compatible OpenAI: https://api.deepseek.com/v1/embeddings (modelo típico deepseek-embedding). */
async function embedDeepSeekBatch(texts, apiKey, model, timeoutMs) {
  if (!apiKey) throw new Error('DeepSeek API key no configurada (apiKeys.deepseek)');
  const res = await fetchWithTimeout(
    'https://api.deepseek.com/v1/embeddings',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, input: texts })
    },
    timeoutMs
  );
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`DeepSeek embeddings HTTP ${res.status}: ${t.slice(0, 240)}`);
  }
  const data = await res.json();
  const list = data.data;
  if (!Array.isArray(list)) throw new Error('DeepSeek embeddings: data inválida');
  list.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return list.map((row) => {
    const emb = row.embedding;
    if (!Array.isArray(emb)) throw new Error('DeepSeek embeddings: fila sin vector');
    return emb.map(Number);
  });
}

function resolveCacheAbsPath(agentRoot, workspaceRoot, si) {
  const rel = typeof si.cacheFile === 'string' && si.cacheFile.trim() ? si.cacheFile.trim() : './data/semantic-index.json';
  const wsSlug = Buffer.from(path.resolve(workspaceRoot)).toString('base64url').slice(0, 24);
  if (rel.includes('{workspaceHash}')) {
    return resolveFrom(agentRoot, rel.replace('{workspaceHash}', wsSlug));
  }
  return resolveFrom(agentRoot, rel);
}

function usesSqliteVectorStore(si) {
  return String(si?.vectorStore ?? '').toLowerCase() === 'sqlite';
}

function resolveSqliteDbPath(agentRoot, workspaceRoot, si) {
  const rel =
    typeof si.sqliteFile === 'string' && si.sqliteFile.trim()
      ? si.sqliteFile.trim()
      : './data/semantic-vec-{workspaceHash}.db';
  const wsSlug = Buffer.from(path.resolve(workspaceRoot)).toString('base64url').slice(0, 24);
  if (rel.includes('{workspaceHash}')) {
    return resolveFrom(agentRoot, rel.replace('{workspaceHash}', wsSlug));
  }
  return resolveFrom(agentRoot, rel);
}

/**
 * Carga caché desde disco si coincide la huella con el índice RAG actual.
 * @returns {Promise<boolean>} true si quedó cargado en RAM
 */
export async function tryLoadSemanticIndexFromDisk({
  agentRoot,
  workspaceRoot,
  agentConfig,
  currentFingerprint
}) {
  const si = agentConfig?.agent?.semanticIndex ?? {};
  if (si.enabled !== true) {
    loaded = null;
    releaseSemanticSqlite();
    return false;
  }
  const wsAbs = path.resolve(workspaceRoot);
  const agentRootResolved = path.resolve(agentRoot);

  if (usesSqliteVectorStore(si)) {
    const dbPath = resolveSqliteDbPath(agentRootResolved, wsAbs, si);
    const ok = await tryOpenSemanticSqlite(dbPath, currentFingerprint, wsAbs);
    if (!ok) {
      loaded = null;
      return false;
    }
    const db = acquireSemanticSqlite(path.resolve(dbPath));
    const meta = readSqliteIndexMeta(db);
    const cnt = db.prepare('SELECT count(*) AS c FROM vchunks').get();
    loaded = {
      backend: 'sqlite',
      dbPath: path.resolve(dbPath),
      dim: meta.dim,
      fingerprint: meta.fingerprint,
      provider: String(meta.provider ?? ''),
      model: String(meta.model ?? ''),
      workspaceRoot: wsAbs,
      storeVersion: 3,
      chunkCount: Number(cnt?.c) || 0
    };
    return true;
  }

  const abs = resolveCacheAbsPath(agentRoot, workspaceRoot, si);
  let raw;
  try {
    raw = await readText(abs);
  } catch {
    loaded = null;
    return false;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    loaded = null;
    return false;
  }
  if ((data.version !== 1 && data.version !== 2) || !Array.isArray(data.chunks)) {
    loaded = null;
    return false;
  }
  if (data.fingerprint !== currentFingerprint || data.workspaceRoot !== path.resolve(workspaceRoot)) {
    loaded = null;
    return false;
  }
  const dim = Number(data.dim);
  const chunks = [];
  for (const row of data.chunks) {
    const v = row.v;
    if (!Array.isArray(v) || v.length !== dim) continue;
    chunks.push({
      path: String(row.path),
      vec: v.map(Number),
      snippet: String(row.snippet ?? '').slice(0, 4000)
    });
  }
  if (chunks.length === 0) {
    loaded = null;
    return false;
  }
  loaded = {
    backend: 'json',
    chunks,
    dim,
    fingerprint: data.fingerprint,
    provider: String(data.provider ?? ''),
    model: String(data.model ?? ''),
    workspaceRoot: path.resolve(workspaceRoot),
    storeVersion: Number(data.version) || 1
  };
  return true;
}

/**
 * @returns {Promise<{ ok: boolean, chunks: number, path: string, reused?: number, embedded?: number, error?: string }>}
 */
export async function rebuildSemanticIndex({
  agentRoot,
  workspaceRoot,
  documents,
  fingerprint,
  config,
  onProgress
}) {
  const si = config?.agent?.semanticIndex ?? {};
  const agentRootResolved = path.resolve(agentRoot);
  const ws = path.resolve(workspaceRoot);
  const provider = String(si.provider ?? 'ollama').toLowerCase();
  const timeoutMs = Number(si.requestTimeoutMs) > 0 ? Number(si.requestTimeoutMs) : 180_000;
  const chunkChars = Number(si.chunkChars) > 0 ? Number(si.chunkChars) : 1200;
  const chunkOverlap = Number(si.chunkOverlap) >= 0 ? Number(si.chunkOverlap) : 200;
  const maxChunks = Number(si.maxChunks) > 0 ? Number(si.maxChunks) : 1500;
  const incremental = si.incremental !== false;
  const emit = typeof onProgress === 'function' ? onProgress : () => {};

  const chunksIn = buildAllChunks(documents, chunkChars, chunkOverlap, maxChunks);
  if (chunksIn.length === 0) {
    return { ok: false, chunks: 0, path: '', error: 'Sin chunks (índice RAG vacío o sin texto)' };
  }

  emit({
    phase: 'start',
    documentCount: Array.isArray(documents) ? documents.length : 0,
    chunks: chunksIn.length,
    done: 0,
    total: chunksIn.length
  });

  const cacheAbs = resolveCacheAbsPath(agentRootResolved, ws, si);
  const sqliteOutPath = usesSqliteVectorStore(si) ? resolveSqliteDbPath(agentRootResolved, ws, si) : '';
  /** @type {Map<string, number[]>} */
  let reuseMap = new Map();
  if (incremental) {
    try {
      const prevRaw = await readText(cacheAbs);
      const prev = JSON.parse(prevRaw);
      if ((prev.version === 1 || prev.version === 2) && Array.isArray(prev.chunks) && prev.dim > 0) {
        reuseMap = reuseMapFromStoredChunks(prev.chunks);
      }
    } catch {
      reuseMap = new Map();
    }
  }

  let dim = 0;
  let model = '';
  /** @type {Array<{ path: string, ci: number, th: string, v: number[], snippet: string } | null>} */
  const slots = new Array(chunksIn.length).fill(null);
  /** @type {number[]} */
  const pendingIdx = [];
  let reused = 0;

  for (let i = 0; i < chunksIn.length; i++) {
    const ch = chunksIn[i];
    const key = chunkReuseKey(ch.path, ch.ci, ch.th);
    const prevV = reuseMap.get(key);
    if (prevV && Array.isArray(prevV) && prevV.length > 0) {
      if (!dim) dim = prevV.length;
      if (prevV.length === dim) {
        slots[i] = {
          path: ch.path,
          ci: ch.ci,
          th: ch.th,
          v: prevV,
          snippet: ch.text.slice(0, 2400)
        };
        reused++;
        continue;
      }
    }
    pendingIdx.push(i);
  }

  emit({
    phase: 'reuse',
    reused,
    pending: pendingIdx.length,
    done: reused,
    total: chunksIn.length
  });

  try {
    if (provider === 'openai') {
      model = String(si.openaiEmbeddingModel ?? 'text-embedding-3-small');
      const key = config?.apiKeys?.openai;
      const batch = Math.max(1, Math.min(64, Number(si.openaiBatchSize) || 32));
      let doneEmbed = 0;
      for (let b = 0; b < pendingIdx.length; b += batch) {
        const sliceIdx = pendingIdx.slice(b, b + batch);
        const slice = sliceIdx.map((i) => chunksIn[i]);
        const texts = slice.map((c) => c.text);
        emit({ phase: 'embed', done: reused + doneEmbed, total: chunksIn.length });
        const vectors = await embedOpenAIBatch(texts, key, model, timeoutMs);
        if (!dim) dim = vectors[0].length;
        for (let j = 0; j < slice.length; j++) {
          const vec = vectors[j];
          if (vec.length !== dim) throw new Error('Dimensión inconsistente en batch OpenAI');
          const i = sliceIdx[j];
          const ch = chunksIn[i];
          slots[i] = {
            path: ch.path,
            ci: ch.ci,
            th: ch.th,
            v: vec,
            snippet: ch.text.slice(0, 2400)
          };
        }
        doneEmbed += slice.length;
        emit({ phase: 'embed', done: reused + doneEmbed, total: chunksIn.length });
      }
    } else if (provider === 'deepseek') {
      model = String(si.deepseekEmbeddingModel ?? 'deepseek-embedding');
      const key = config?.apiKeys?.deepseek;
      const batch = Math.max(1, Math.min(64, Number(si.openaiBatchSize) || 32));
      let doneEmbed = 0;
      for (let b = 0; b < pendingIdx.length; b += batch) {
        const sliceIdx = pendingIdx.slice(b, b + batch);
        const slice = sliceIdx.map((i) => chunksIn[i]);
        const texts = slice.map((c) => c.text);
        emit({ phase: 'embed', done: reused + doneEmbed, total: chunksIn.length });
        const vectors = await embedDeepSeekBatch(texts, key, model, timeoutMs);
        if (!dim) dim = vectors[0].length;
        for (let j = 0; j < slice.length; j++) {
          const vec = vectors[j];
          if (vec.length !== dim) throw new Error('Dimensión inconsistente en batch DeepSeek');
          const i = sliceIdx[j];
          const ch = chunksIn[i];
          slots[i] = {
            path: ch.path,
            ci: ch.ci,
            th: ch.th,
            v: vec,
            snippet: ch.text.slice(0, 2400)
          };
        }
        doneEmbed += slice.length;
        emit({ phase: 'embed', done: reused + doneEmbed, total: chunksIn.length });
      }
    } else {
      const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
      model = String(si.ollamaModel ?? 'nomic-embed-text');
      const conc = Math.max(1, Math.min(6, Number(si.ollamaConcurrency) || 2));
      let p = 0;
      let embedCompleted = 0;
      async function worker() {
        for (;;) {
          const my = p++;
          if (my >= pendingIdx.length) break;
          const i = pendingIdx[my];
          const ch = chunksIn[i];
          const vec = await embedOllamaOne(ch.text, baseUrl, model, timeoutMs);
          if (!dim) dim = vec.length;
          if (vec.length !== dim) throw new Error('Dimensión inconsistente en embeddings Ollama');
          slots[i] = {
            path: ch.path,
            ci: ch.ci,
            th: ch.th,
            v: vec,
            snippet: ch.text.slice(0, 2400)
          };
          embedCompleted += 1;
          emit({ phase: 'embed', done: reused + embedCompleted, total: chunksIn.length });
        }
      }
      await Promise.all(Array.from({ length: Math.min(conc, pendingIdx.length || 1) }, () => worker()));
    }

    const outChunks = slots.filter(Boolean);
    if (outChunks.length !== chunksIn.length) {
      throw new Error('Rebuild incompleto: faltan vectores por chunk');
    }

    const embedded = pendingIdx.length;

    if (usesSqliteVectorStore(si)) {
      const dbFile = sqliteOutPath;
      await ensureDbDirectory(dbFile);
      releaseSemanticSqlite();
      try {
        await fsp.unlink(dbFile);
      } catch {
        /* puede no existir */
      }
      const db = acquireSemanticSqlite(dbFile);
      initMetaTable(db);
      createVecTable(db, dim);
      const rows = outChunks.map((c) => ({
        embedding: c.v,
        path: c.path,
        ci: c.ci,
        th: c.th,
        snippet: c.snippet.slice(0, 2400)
      }));
      const BATCH = 400;
      for (let i = 0; i < rows.length; i += BATCH) {
        insertChunksTransaction(db, rows.slice(i, i + BATCH));
      }
      emit({ phase: 'write', done: chunksIn.length, total: chunksIn.length });
      setMeta(db, 'fingerprint', fingerprint);
      setMeta(db, 'workspaceRoot', ws);
      setMeta(db, 'dim', String(dim));
      setMeta(db, 'provider', provider);
      setMeta(db, 'model', model);
      setMeta(db, 'storeVersion', '3');
      setMeta(db, 'builtAt', new Date().toISOString());
      const cnt = db.prepare('SELECT count(*) AS c FROM vchunks').get();
      const chunkN = Number(cnt?.c) || outChunks.length;
      loaded = {
        backend: 'sqlite',
        dbPath: path.resolve(dbFile),
        dim,
        fingerprint,
        provider,
        model,
        workspaceRoot: ws,
        storeVersion: 3,
        chunkCount: chunkN
      };
      emit({
        phase: 'done',
        done: chunkN,
        total: chunksIn.length,
        chunks: chunkN,
        reused,
        embedded
      });
      return { ok: true, chunks: chunkN, path: dbFile, reused, embedded };
    }

    const payload = {
      version: 2,
      provider,
      model,
      dim,
      workspaceRoot: ws,
      fingerprint,
      builtAt: new Date().toISOString(),
      incremental: true,
      chunks: outChunks
    };

    const tmp = `${cacheAbs}.tmp`;
    await fsp.mkdir(path.dirname(cacheAbs), { recursive: true });
    emit({ phase: 'write', done: chunksIn.length, total: chunksIn.length });
    await writeText(tmp, JSON.stringify(payload));
    await fsp.rename(tmp, cacheAbs);

    loaded = {
      backend: 'json',
      chunks: outChunks.map((c) => ({ path: c.path, vec: c.v, snippet: c.snippet })),
      dim,
      fingerprint,
      provider,
      model,
      workspaceRoot: ws,
      storeVersion: 2
    };

    emit({
      phase: 'done',
      done: outChunks.length,
      total: chunksIn.length,
      chunks: outChunks.length,
      reused,
      embedded
    });
    return { ok: true, chunks: outChunks.length, path: cacheAbs, reused, embedded };
  } catch (e) {
    const msg = String(e?.message ?? e);
    return { ok: false, chunks: 0, path: sqliteOutPath || cacheAbs, error: msg };
  }
}

/**
 * Búsqueda por similitud coseno contra chunks cargados.
 * @returns {Promise<Array<{ path: string, score: number, snippet: string, source: 'semantic' }>>}
 */
export async function searchSemanticHits(query, topK, { config, maxSnippetChars = 2200 }) {
  const q = String(query ?? '').trim();
  if (!q || !loaded) return [];

  const si = config?.agent?.semanticIndex ?? {};
  const provider = String(loaded.provider || si.provider || 'ollama').toLowerCase();
  const timeoutMs = Number(si.requestTimeoutMs) > 0 ? Number(si.requestTimeoutMs) : 180_000;
  let qVec;
  try {
    if (provider === 'openai') {
      const vecs = await embedOpenAIBatch(
        [q],
        config?.apiKeys?.openai,
        String(loaded.model || si.openaiEmbeddingModel || 'text-embedding-3-small'),
        timeoutMs
      );
      qVec = vecs[0];
    } else if (provider === 'deepseek') {
      const vecs = await embedDeepSeekBatch(
        [q],
        config?.apiKeys?.deepseek,
        String(loaded.model || si.deepseekEmbeddingModel || 'deepseek-embedding'),
        timeoutMs
      );
      qVec = vecs[0];
    } else {
      const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
      qVec = await embedOllamaOne(q, baseUrl, String(loaded.model || si.ollamaModel || 'nomic-embed-text'), timeoutMs);
    }
  } catch {
    return [];
  }

  if (!qVec || qVec.length !== loaded.dim) return [];

  if (loaded.backend === 'sqlite' && loaded.dbPath) {
    const db = acquireSemanticSqlite(loaded.dbPath);
    const rawHits = knnSearch(db, qVec, Math.max(1, topK) * 2);
    const byPath = new Map();
    for (const h of rawHits) {
      const snippet =
        h.snippet.length > maxSnippetChars ? h.snippet.slice(0, maxSnippetChars) : h.snippet;
      const prev = byPath.get(h.path);
      if (!prev || h.score > prev.score) {
        byPath.set(h.path, {
          path: h.path,
          score: h.score,
          snippet,
          source: /** @type {'semantic'} */ ('semantic')
        });
      }
    }
    return [...byPath.values()].sort((a, b) => b.score - a.score).slice(0, Math.max(1, topK));
  }

  if (!loaded.chunks?.length) return [];

  const byPath = new Map();
  for (const ch of loaded.chunks) {
    const sim = cosineSimilarity(qVec, ch.vec);
    const score = 1 + 9 * sim;
    const prev = byPath.get(ch.path);
    const snippet = ch.snippet.length > maxSnippetChars ? ch.snippet.slice(0, maxSnippetChars) : ch.snippet;
    if (!prev || score > prev.score) {
      byPath.set(ch.path, { path: ch.path, score, snippet, source: /** @type {'semantic'} */ ('semantic') });
    }
  }

  return [...byPath.values()].sort((a, b) => b.score - a.score).slice(0, Math.max(1, topK));
}

/**
 * Embeddings en lote para corpus arbitrario (p. ej. documentación externa).
 * Reutiliza proveedor/modelo de `config.agent.semanticIndex`.
 * @param {string[]} texts
 * @param {object} config configuración mergeada (default + local)
 * @returns {Promise<number[][]>}
 */
export async function embedTextsForRag(texts, config) {
  const list = Array.isArray(texts) ? texts.map((t) => String(t ?? '')) : [];
  if (list.length === 0) return [];

  const si = config?.agent?.semanticIndex ?? {};
  const provider = String(si.provider ?? 'ollama').toLowerCase();
  const timeoutMs = Number(si.requestTimeoutMs) > 0 ? Number(si.requestTimeoutMs) : 180_000;

  if (provider === 'openai') {
    const model = String(si.openaiEmbeddingModel ?? 'text-embedding-3-small');
    const key = config?.apiKeys?.openai;
    const batch = Math.max(1, Math.min(64, Number(si.openaiBatchSize) || 32));
    const out = [];
    for (let b = 0; b < list.length; b += batch) {
      const slice = list.slice(b, b + batch);
      const vectors = await embedOpenAIBatch(slice, key, model, timeoutMs);
      out.push(...vectors);
    }
    return out;
  }

  if (provider === 'deepseek') {
    const model = String(si.deepseekEmbeddingModel ?? 'deepseek-embedding');
    const key = config?.apiKeys?.deepseek;
    const batch = Math.max(1, Math.min(64, Number(si.openaiBatchSize) || 32));
    const out = [];
    for (let b = 0; b < list.length; b += batch) {
      const slice = list.slice(b, b + batch);
      const vectors = await embedDeepSeekBatch(slice, key, model, timeoutMs);
      out.push(...vectors);
    }
    return out;
  }

  const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
  const model = String(si.ollamaModel ?? 'nomic-embed-text');
  const conc = Math.max(1, Math.min(6, Number(si.ollamaConcurrency) || 2));
  const out = new Array(list.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= list.length) break;
      out[i] = await embedOllamaOne(list[i], baseUrl, model, timeoutMs);
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, list.length) }, () => worker()));
  return out;
}
