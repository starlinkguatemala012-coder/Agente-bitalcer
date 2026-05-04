/**
 * Búsqueda unificada: local (RAG léxico + embeddings + grep) + opcional GitHub Code Search (Fase 3).
 */
import path from 'node:path';
import { searchFiles } from './lib.js';
import { searchContext } from './rag.js';
import { searchSemanticHits } from './semantic-index.js';
import { searchGitHubCode } from './github-code-search.js';

/** Segunda query heurística (plan Deepseek): tokens y CamelCase. */
function reformulateQueryForSecondPass(q) {
  const s = String(q ?? '').trim();
  if (!s) return s;
  const split = s.split(/(?=[A-Z][a-z])|\s+|_+/).filter((t) => t && t.length > 1);
  if (split.length >= 2) return split.slice(0, 8).join(' ');
  return `${s} class function`;
}

function mergePathKey(workspaceRoot, hit) {
  if (hit.source === 'github') {
    return `/${String(hit.path ?? '').replace(/\\/g, '/').replace(/^\/+/, '')}`;
  }
  try {
    const rel = path.relative(path.resolve(workspaceRoot), path.resolve(String(hit.path ?? '')));
    if (rel.startsWith('..')) return `@abs:${path.resolve(String(hit.path ?? ''))}`;
    return `/${rel.split(path.sep).join('/')}`;
  } catch {
    return `@abs:${String(hit.path ?? '')}`;
  }
}

/**
 * @param {string} query
 * @param {string} workspaceRoot
 * @param {{ topK?: number, maxGrepResults?: number, maxSnippetChars?: number, weakScoreThreshold?: number, minHitsForStrong?: number, isPathBlocked?: (abs: string) => boolean, config?: object, agentRoot?: string }} [options]
 * @returns {Promise<{ hits: Array<{ path: string, snippet: string, score: number, source: 'semantic'|'rag'|'grep'|'github', line?: number, htmlUrl?: string, repository?: string }>, meta: { maxScore: number, secondPassSuggested: boolean, ragCount: number, grepCount: number, semanticCount: number, embeddingSearchUsed: boolean, githubCount: number, githubSearchUsed: boolean, githubFromCache?: boolean, githubError?: string } }>}
 */
export async function searchCodebaseUnified(query, workspaceRoot, options = {}) {
  const q = coerceStringArg(query, '');
  if (!q.trim()) {
    return {
      hits: [],
      meta: {
        maxScore: 0,
        secondPassSuggested: false,
        ragCount: 0,
        grepCount: 0,
        semanticCount: 0,
        embeddingSearchUsed: false,
        githubCount: 0,
        githubSearchUsed: false
      }
    };
  }

  const topK = Math.min(25, Math.max(1, Number(options.topK) || 8));
  const maxGrep = Math.min(150, Math.max(10, Number(options.maxGrepResults) || 50));
  const maxSnippetChars = Math.min(
    12_000,
    Math.max(200, Number(options.maxSnippetChars) || 2200)
  );
  const weakThreshold = Number(options.weakScoreThreshold);
  const weakTh = Number.isFinite(weakThreshold) && weakThreshold > 0 ? weakThreshold : 2;
  const minStrongHits = Number(options.minHitsForStrong);
  const minHits = Number.isFinite(minStrongHits) && minStrongHits > 0 ? minStrongHits : 3;

  const blocked = typeof options.isPathBlocked === 'function' ? options.isPathBlocked : () => false;
  const cfg = options.config;
  const agentRoot = options.agentRoot ?? '';
  const semanticEnabled = cfg?.agent?.semanticIndex?.enabled === true;

  let semanticHits = [];
  if (semanticEnabled && cfg) {
    try {
      semanticHits = await searchSemanticHits(q, topK, { config: cfg, maxSnippetChars });
    } catch {
      semanticHits = [];
    }
  }

  let githubHits = [];
  let ghMeta = { fromCache: false, error: undefined };
  if (cfg?.agent?.remoteCodeSearch?.enabled === true && cfg) {
    try {
      const gh = await searchGitHubCode(q, { config: cfg, agentRoot });
      githubHits = gh.hits || [];
      ghMeta = { fromCache: gh.meta?.fromCache, error: gh.meta?.error };
    } catch (e) {
      ghMeta = { fromCache: false, error: String(e?.message ?? e).slice(0, 200) };
    }
  }

  const ragHits = searchContext(q, topK, { maxSnippetChars }).map((h) => ({
    path: h.path,
    snippet: h.snippet,
    score: Number(h.score) || 0,
    source: /** @type {'rag'} */ ('rag')
  }));

  const grepRaw = await searchFiles(workspaceRoot, q, { maxResults: maxGrep });
  const grepHits = grepRaw
    .filter((r) => {
      const p = typeof r?.file === 'string' ? r.file : '';
      return p && !blocked(p);
    })
    .map((r) => ({
      path: r.file,
      snippet: String(r.preview ?? '').trim(),
      score: 0.5,
      source: /** @type {'grep'} */ ('grep'),
      line: r.line
    }));

  const semanticFiltered = semanticHits.filter((h) => !blocked(h.path));
  const ragFiltered = ragHits.filter((h) => !blocked(h.path));

  const byKey = new Map();
  for (const h of [...semanticFiltered, ...ragFiltered, ...grepHits, ...githubHits]) {
    const key = mergePathKey(workspaceRoot, h);
    const prev = byKey.get(key);
    if (!prev || h.score > prev.score) {
      byKey.set(key, { ...h });
    } else if (prev && h.source === 'grep' && h.line && !prev.line) {
      byKey.set(key, { ...prev, line: h.line });
    }
  }

  const merged = [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, topK);
  const maxScore = merged.length ? Math.max(...merged.map((m) => m.score)) : 0;
  const secondPassSuggested = maxScore < weakTh || merged.length < minHits;

  const chain = cfg?.agent?.codebaseSearchRefinement ?? {};
  const maxExtra = Math.max(0, Math.min(3, Number(chain.maxExtraPasses) || 0));
  const passIdx = Math.max(0, Number(options.internalPass) || 0);
  const chainTimeoutMs = Math.max(2000, Math.min(120_000, Number(chain.passChainTimeoutMs) || 12_000));

  if (secondPassSuggested && passIdx < maxExtra && maxExtra > 0) {
    const q2 = reformulateQueryForSecondPass(q);
    if (q2 && q2 !== q) {
      try {
        const t0 = Date.now();
        const passPromise = searchCodebaseUnified(q2, workspaceRoot, {
          ...options,
          internalPass: passIdx + 1,
          topK,
          maxGrepResults: maxGrep,
          maxSnippetChars,
          weakScoreThreshold: weakTh,
          minHitsForStrong: minHits,
          isPathBlocked: blocked,
          config: cfg,
          agentRoot
        });
        const winner = await Promise.race([
          passPromise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), chainTimeoutMs))
        ]);
        if (Date.now() - t0 <= chainTimeoutMs && winner?.hits) {
          const byKey2 = new Map();
          for (const h of merged) {
            const k0 = mergePathKey(workspaceRoot, h);
            byKey2.set(k0, h);
          }
          for (const h of winner.hits) {
            const key = mergePathKey(workspaceRoot, h);
            const prev = byKey2.get(key);
            if (!prev || h.score > prev.score) byKey2.set(key, { ...h });
          }
          const merged2 = [...byKey2.values()].sort((a, b) => b.score - a.score).slice(0, topK);
          const max2 = merged2.length ? Math.max(...merged2.map((m) => m.score)) : 0;
          return {
            hits: merged2,
            meta: {
              maxScore: max2,
              secondPassSuggested: max2 < weakTh || merged2.length < minHits,
              ragCount: ragFiltered.length,
              grepCount: grepHits.length + (winner.meta?.grepCount ?? 0),
              semanticCount: semanticFiltered.length,
              embeddingSearchUsed: semanticFiltered.length > 0,
              githubCount: githubHits.length,
              githubSearchUsed: githubHits.length > 0,
              githubFromCache: ghMeta.fromCache,
              githubError: ghMeta.error,
              refinementPasses: (passIdx || 0) + 2,
              refinementQuery: q2
            }
          };
        }
      } catch {
        /* timeout o error: devolver primer pase */
      }
    }
  }

  return {
    hits: merged,
    meta: {
      maxScore,
      secondPassSuggested,
      ragCount: ragFiltered.length,
      grepCount: grepHits.length,
      semanticCount: semanticFiltered.length,
      embeddingSearchUsed: semanticFiltered.length > 0,
      githubCount: githubHits.length,
      githubSearchUsed: githubHits.length > 0,
      githubFromCache: ghMeta.fromCache,
      githubError: ghMeta.error,
      refinementPasses: passIdx > 0 ? passIdx + 1 : undefined
    }
  };
}

function coerceStringArg(v, fallback = '') {
  if (v == null) return fallback;
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && typeof v.query === 'string') return v.query;
  return String(v);
}
