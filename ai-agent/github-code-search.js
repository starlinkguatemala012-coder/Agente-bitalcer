/**
 * Búsqueda de código en GitHub (API /search/code). Fase 3 del plan «igualar VS Code».
 * Caché en memoria + disco opcional; nunca registrar el token.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { resolveFrom } from './lib.js';

const memoryCache = new Map();

function cacheMemKey(repo, query, perPage) {
  return `${repo}\n${String(query).trim()}\n${perPage}`;
}

function diskCachePath(agentRoot, dirRel, repo, query, perPage) {
  const slug = createHash('sha256').update(cacheMemKey(repo, query, perPage), 'utf8').digest('hex').slice(0, 40);
  const safeRepo = String(repo || 'na').replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80);
  const base = resolveFrom(agentRoot, dirRel || './data/github-code-search-cache');
  return path.join(base, `${safeRepo}-${slug}.json`);
}

function resolveToken(cfg) {
  const t = cfg?.github?.token ?? cfg?.github?.accessToken;
  if (typeof t === 'string' && t.trim()) return t.trim();
  const env = process.env.GITHUB_TOKEN || process.env.BITALCER_GITHUB_TOKEN;
  if (typeof env === 'string' && env.trim()) return env.trim();
  return '';
}

function resolveRepo(cfg) {
  const r = cfg?.github?.repo;
  if (typeof r === 'string' && r.trim()) return r.trim().replace(/^\/+/, '');
  return '';
}

/**
 * @param {string} query términos de búsqueda (sin el calificador repo:)
 * @param {object} options
 * @param {object} options.config — config raíz (github.*, agent.remoteCodeSearch.*)
 * @param {string} options.agentRoot
 * @returns {Promise<{ hits: Array<{ path: string, snippet: string, score: number, source: 'github', htmlUrl?: string, repository?: string }>, meta: { ok: boolean, fromCache: boolean, rateLimitRemaining?: number, error?: string } }>}
 */
export async function searchGitHubCode(query, options = {}) {
  const cfg = options.config ?? {};
  const rc = cfg.agent?.remoteCodeSearch ?? {};
  const q = String(query ?? '').trim();
  const emptyMeta = { ok: true, fromCache: false };

  if (rc.enabled !== true || !q) {
    return { hits: [], meta: { ...emptyMeta, ok: false, error: !q ? 'empty query' : 'remote disabled' } };
  }

  const token = resolveToken(cfg);
  const repo = resolveRepo(cfg);
  if (!token) {
    return { hits: [], meta: { ok: false, fromCache: false, error: 'Sin token GitHub (github.token o GITHUB_TOKEN)' } };
  }
  if (!repo || !repo.includes('/')) {
    return { hits: [], meta: { ok: false, fromCache: false, error: 'github.repo debe ser owner/nombre (p. ej. org/repo)' } };
  }

  const perPage = Math.min(100, Math.max(1, Number(rc.maxResults) || 12));
  const timeoutMs = Math.max(5000, Math.min(120_000, Number(rc.requestTimeoutMs) || 25_000));
  const ttlMs = Math.max(0, Math.min(600_000, Number(rc.cacheTtlMs) ?? 90_000));
  const apiBase = String(cfg.github?.apiBaseUrl ?? 'https://api.github.com').replace(/\/$/, '');
  const agentRoot = path.resolve(String(options.agentRoot || '.'));

  const memKey = cacheMemKey(repo, q, perPage);
  const now = Date.now();
  if (ttlMs > 0 && memoryCache.has(memKey)) {
    const e = memoryCache.get(memKey);
    if (e && now - e.at < ttlMs) {
      return { hits: e.hits, meta: { ok: true, fromCache: true, rateLimitRemaining: e.rl } };
    }
  }

  const diskRel = rc.diskCacheDir;
  let diskPath = '';
  if (ttlMs > 0 && diskRel) {
    diskPath = diskCachePath(agentRoot, diskRel, repo, q, perPage);
    try {
      const raw = await fsp.readFile(diskPath, 'utf8');
      const saved = JSON.parse(raw);
      if (saved && typeof saved.savedAt === 'number' && now - saved.savedAt < ttlMs && Array.isArray(saved.hits)) {
        memoryCache.set(memKey, { at: saved.savedAt, hits: saved.hits, rl: saved.rl });
        return { hits: saved.hits, meta: { ok: true, fromCache: true, rateLimitRemaining: saved.rl } };
      }
    } catch { /* miss */ }
  }

  const qGithub = `${q} repo:${repo}`.trim();
  const url = `${apiBase}/search/code?q=${encodeURIComponent(qGithub)}&per_page=${perPage}`;

  let res;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (e) {
    return { hits: [], meta: { ok: false, fromCache: false, error: String(e?.message ?? e).slice(0, 200) } };
  }

  const rl = res.headers.get('x-ratelimit-remaining');
  const rlNum = rl != null ? Number(rl) : undefined;

  if (res.status === 403 || res.status === 429) {
    const retry = res.headers.get('retry-after');
    return {
      hits: [],
      meta: {
        ok: false,
        fromCache: false,
        rateLimitRemaining: rlNum,
        error: `GitHub HTTP ${res.status}${retry ? `; retry-after=${retry}` : ''}`
      }
    };
  }

  if (!res.ok) {
    const t = await res.text().catch(() => '');
    return {
      hits: [],
      meta: { ok: false, fromCache: false, rateLimitRemaining: rlNum, error: `GitHub HTTP ${res.status}: ${t.slice(0, 200)}` }
    };
  }

  let data;
  try {
    data = await res.json();
  } catch {
    return { hits: [], meta: { ok: false, fromCache: false, error: 'JSON inválido' } };
  }

  const items = Array.isArray(data.items) ? data.items : [];
  /** @type {Array<{ path: string, snippet: string, score: number, source: 'github', htmlUrl?: string, repository?: string }>} */
  const hits = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const p = String(it.path ?? '').replace(/\\/g, '/');
    if (!p) continue;
    const score = 1.25 + 0.15 * Math.max(0, 5 - Math.floor(i / 3));
    const repoFull = it.repository?.full_name ? String(it.repository.full_name) : repo;
    const htmlUrl = typeof it.html_url === 'string' ? it.html_url : undefined;
    let snippet = '';
    if (Array.isArray(it.text_matches) && it.text_matches.length) {
      snippet = it.text_matches.map((m) => String(m?.fragment ?? '')).join('\n…\n').slice(0, 2400);
    } else if (typeof it.description === 'string') {
      snippet = it.description.slice(0, 2400);
    }
    if (!snippet) snippet = `(sin fragmento) ${repoFull}/${p}`;
    hits.push({
      path: p,
      snippet,
      score,
      source: /** @type {'github'} */ ('github'),
      htmlUrl,
      repository: repoFull
    });
  }

  memoryCache.set(memKey, { at: now, hits, rl: rlNum });

  if (ttlMs > 0 && diskRel && diskPath) {
    try {
      await fsp.mkdir(path.dirname(diskPath), { recursive: true });
      await fsp.writeFile(
        diskPath,
        JSON.stringify({ savedAt: now, hits, rl: rlNum, repo, query: q.slice(0, 200) }),
        'utf8'
      );
    } catch { /* ignore disk cache errors */ }
  }

  return { hits, meta: { ok: true, fromCache: false, rateLimitRemaining: rlNum } };
}
