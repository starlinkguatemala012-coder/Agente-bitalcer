import fs from 'node:fs/promises';
import os from 'node:os';
import { readPersistedWorkspacePath, writePersistedWorkspacePath, getLastWorkspaceFilePath } from './lib/workspace-user-state.js';
import https from 'node:https';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendLog,
  fileExists,
  loadAgentConfig,
  readText,
  resolveFrom,
  runShellCommand,
  searchFiles,
  writeText,
  setShellCommandTimeoutMs,
  getShellCommandTimeoutMs
} from './lib.js';
import { buildIndex, searchContext, getIndexStats, getIndexDocuments, computeIndexFingerprint } from './rag.js';
import { searchCodebaseUnified } from './codebase-search.js';
import {
  invalidateSemanticIndex,
  tryLoadSemanticIndexFromDisk,
  rebuildSemanticIndex,
  getSemanticIndexStatus
} from './semantic-index.js';
import { createProjectScaffold, validateProjectScaffold } from './scaffold.js';
import { initMemory, memoryStore, memoryRecall, memoryForget, memoryGetAll, memoryGetRecentContext } from './memory.js';
import {
  initAgentLearning,
  appendLearningEpisode,
  searchLearningEpisodes,
  buildLearningContextForPrompt,
  learningRoutingHint,
  isAgentLearningEnabled
} from './lib/agent-learning.js';
import { scheduleRestartBitAlcerServer, canRestartBitAlcerFromConfig } from './lib/bitalcer-local-restart.js';
import {
  detectProvider,
  buildProviderRequest,
  parseProviderResponse,
  parseStreamChunk,
  usesExpandedCloudApiLimits
} from './providers.js';
import { runNativeToolCallingLoop } from './lib/native-agent-tools.js';
import { SubagentManager } from './lib/subagent-manager.js';
import { estimateTokens, estimateMessagesTokens, tokenTracker } from './tokens.js';
import { needsCompaction, compactTranscript, generateUnifiedDiff } from './compaction.js';
import { initSessions, saveSession, updateSession, loadSession, listSessions, deleteSession } from './sessions.js';
import { startWatcher, stopWatcher, isWatcherActive } from './watcher.js';
import { runTests, buildTestFeedback } from './testrunner.js';
import {
  scanHeaders, scanCookies, scanSSL, scanCORS, scanDNS,
  scanTech, scanDirectories, crawlSite, scanForms,
  scanXSS, scanSQLi, scanOpenRedirect, scanPorts,
  securityScan, scanWithZAP, deepEndpointScan,
  configureScannerDefaults, resetRequestCounter, resolveNmapExecutable
} from './security-scanner.js';
import { generateSecurityReport, generateCompactReport } from './security-report.js';
import {
  analyzeSourceSecurity, findDatabaseConfigs, findDBEndpoints,
  findHardcodedSecrets, findInsecureFunctions,
  findSQLInjectionPatterns, findXSSPatterns, findAuthIssues
} from './security-code-analysis.js';
import {
  createAuthSession, authenticatedRequest, authenticatedScan,
  checkAuthStatus, destroySession, listSessions as listAuthSessions
} from './security-auth-session.js';
import {
  withAgentLspSession,
  guessLanguageId,
  flattenDefinitionResult,
  flattenReferencesResult,
  flattenWorkspaceSymbols
} from './lib/agent-lsp-session.js';
import {
  invalidateMcpToolsCache,
  listMcpToolsTool,
  mcpInvokeTool,
  getMcpCapabilitiesSlice
} from './lib/mcp-client/index.js';
import {
  mergeWorkspaceMcpCredentials,
  getWorkspaceMcpCredentialsStatus,
  WHATSAPP_MCP_SERVER_ID
} from './lib/mcp-workspace-credentials.js';
import { readLintsUnified } from './lib/read-lints.js';
import { webSearchUnified } from './lib/web-search-rich.js';
import {
  invalidateExternalDocs,
  rebuildExternalDocsIndex,
  searchExternalDocs,
  getExternalDocsStatus
} from './lib/external-docs-rag.js';

const agentRoot = path.dirname(fileURLToPath(import.meta.url));
const configDir = path.join(agentRoot, 'config');
const API_KEY_FIELDS = ['openai', 'anthropic', 'google', 'deepseek'];
/** Tamaño máx. del texto de diff enviado por SSE/UI (el archivo se escribe completo). */
const MAX_DIFF_PREVIEW_CHARS = 120_000;
/** Contenidos lado original/modificado para la UI Monaco (SSE). */
const MAX_SSE_DIFF_SIDE_CHARS = 90_000;

function guessMonacoLanguageFromPath(relPath) {
  const ext = path.extname(String(relPath || '')).slice(1).toLowerCase();
  const map = {
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    json: 'json',
    css: 'css',
    scss: 'scss',
    less: 'less',
    html: 'html',
    htm: 'html',
    md: 'markdown',
    yaml: 'yaml',
    yml: 'yaml',
    py: 'python',
    rs: 'rust',
    go: 'go',
    java: 'java',
    cs: 'csharp',
    cpp: 'cpp',
    cxx: 'cpp',
    cc: 'cpp',
    h: 'cpp',
    c: 'c',
    sql: 'sql',
    xml: 'xml',
    vue: 'html',
    sh: 'shell',
    bash: 'shell',
    ps1: 'powershell',
    bat: 'bat'
  };
  return map[ext] || 'plaintext';
}

function capTextForSSE(text, maxChars = MAX_SSE_DIFF_SIDE_CHARS) {
  const s = String(text ?? '');
  if (s.length <= maxChars) {
    return { text: s, truncated: false };
  }
  return { text: s.slice(0, maxChars), truncated: true };
}

const config = await loadAgentConfig(configDir);

/** Claves API desde entorno (sobrescribe config cargado desde JSON). Solo en proceso. */
function mergeApiKeysFromEnv() {
  if (!config.apiKeys) config.apiKeys = {};
  const pairs = [
    ['BITALCER_OPENAI_KEY', 'openai'],
    ['BITALCER_ANTHROPIC_KEY', 'anthropic'],
    ['BITALCER_GOOGLE_KEY', 'google'],
    ['BITALCER_DEEPSEEK_KEY', 'deepseek']
  ];
  for (const [envKey, ck] of pairs) {
    const raw = process.env[envKey];
    if (raw != null && String(raw).trim() !== '') {
      config.apiKeys[ck] = String(raw).trim();
    }
  }
}
mergeApiKeysFromEnv();

if (!config.github) config.github = {};
if (!String(config.github.token ?? '').trim() && process.env.GITHUB_TOKEN) {
  config.github.token = String(process.env.GITHUB_TOKEN).trim();
}
if (!String(config.github.token ?? '').trim() && process.env.BITALCER_GITHUB_TOKEN) {
  config.github.token = String(process.env.BITALCER_GITHUB_TOKEN).trim();
}

{
  const shellMs = Number(config.agent?.shellCommandTimeoutMs);
  if (Number.isFinite(shellMs) && shellMs > 0) {
    setShellCommandTimeoutMs(shellMs);
  }
}

/**
 * Copia claves válidas cargadas desde default.json merged a remote.local.json
 * cuando el secreto falta en remote (evita "Sin clave" en UI tras arranque).
 */
async function consolidateLegacyApiKeysIntoRemoteLocal() {
  const secretsPath = path.join(configDir, 'remote.local.json');
  let local = {};
  try {
    local = JSON.parse(await readText(secretsPath));
  } catch { /* sin archivo */ }
  if (!local.apiKeys || typeof local.apiKeys !== 'object') local.apiKeys = {};
  const looksUsableKey = v => typeof v === 'string' && v.trim().length > 0 && !v.includes('•');
  let changed = false;
  for (const f of API_KEY_FIELDS) {
    const cfgVal = config.apiKeys?.[f];
    const localVal = local.apiKeys[f];
    if ((!localVal || localVal.trim() === '') && looksUsableKey(cfgVal)) {
      local.apiKeys[f] = cfgVal.trim();
      changed = true;
    }
  }
  if (changed) {
    try {
      await writeText(secretsPath, `${JSON.stringify(local, null, 2)}\n`);
    } catch { /* permisos disco / OneDrive */ }
  }
}
await consolidateLegacyApiKeysIntoRemoteLocal();

const fallbackWorkspaceRoot = path.resolve(agentRoot, config.agent.workspaceRoot);
const logFilePath = resolveFrom(agentRoot, config.agent.logFile);
const remoteConfigPath = path.join(configDir, 'remote.local.json');

async function resolveExistingDir(candidate) {
  if (!candidate?.trim?.()) return null;
  try {
    const abs = path.resolve(candidate.trim());
    const st = await fs.stat(abs);
    if (!st.isDirectory()) return null;
    return abs;
  } catch {
    return null;
  }
}

async function resolveInitialWorkspaceRoot() {
  const fromEnv = process.env.BITALCER_WORKSPACE?.trim?.();
  if (fromEnv) {
    const u = await resolveExistingDir(fromEnv);
    if (u) return u;
    await appendLog(logFilePath, {
      action: 'workspaceIgnoredInvalidEnv',
      requested: String(fromEnv).slice(0, 500),
      fallback: fallbackWorkspaceRoot
    }).catch(() => {});
  }
  const persisted = await readPersistedWorkspacePath();
  if (persisted) return persisted;
  return fallbackWorkspaceRoot;
}

/** @type {string} */
let workspaceRoot = await resolveInitialWorkspaceRoot();

function restartFileWatcherForWorkspace(root) {
  stopWatcher();
  if (config.fileWatcher?.enabled === false) return;
  startWatcher(root, {
    debounceMs: config.fileWatcher?.debounceMs ?? 2000,
    onChange: (stats) => {
      invalidateSemanticIndex();
      appendLog(logFilePath, { action: 'fileWatcherReindex', docs: stats.docs, changed: stats.changedFile }).catch(() => {});
    }
  });
}

// Configurar security scanner con valores del config
if (config.securityScanner) {
  configureScannerDefaults(config.securityScanner);
}

async function refreshSemanticIndexLayer(root) {
  const fp = computeIndexFingerprint(getIndexDocuments());
  if (config.agent?.semanticIndex?.enabled === true) {
    await tryLoadSemanticIndexFromDisk({
      agentRoot,
      workspaceRoot: root,
      agentConfig: config,
      currentFingerprint: fp
    });
    if (config.agent.semanticIndex.rebuildOnStartup === true) {
      const docs = getIndexDocuments();
      const r = await rebuildSemanticIndex({
        agentRoot,
        workspaceRoot: root,
        documents: docs,
        fingerprint: fp,
        config,
        onProgress: (data) => {
          appendLog(logFilePath, { action: 'index_progress', source: 'semantic_index_startup', ...data }).catch(() => {});
        }
      });
      await appendLog(logFilePath, {
        action: 'semanticIndexRebuildOnStartup',
        ok: r.ok,
        chunks: r.chunks,
        error: r.error ? String(r.error).slice(0, 400) : undefined
      }).catch(() => {});
      if (r.ok) {
        await tryLoadSemanticIndexFromDisk({
          agentRoot,
          workspaceRoot: root,
          agentConfig: config,
          currentFingerprint: fp
        });
      }
    }
  } else {
    invalidateSemanticIndex();
  }
}

// Construir índice RAG al arrancar (asíncrono, no bloquea el módulo)
const ragDocsCount = await buildIndex(workspaceRoot);
await appendLog(logFilePath, {
  action: 'ragIndexBuilt',
  docs: ragDocsCount,
  stats: getIndexStats(),
  workspaceRootAtBoot: workspaceRoot
});
await refreshSemanticIndexLayer(workspaceRoot).catch(() => {});

// Inicializar memoria persistente
const memoryPath = resolveFrom(agentRoot, config.memory?.file ?? './data/memory.json');
await initMemory(memoryPath);

const learningPath = resolveFrom(agentRoot, config.agent?.learning?.file ?? './data/agent-learning.json');
await initAgentLearning(learningPath);

// Inicializar sesiones
const sessionsDir = resolveFrom(agentRoot, config.sessions?.dir ?? './data/sessions');
await initSessions(sessionsDir);

restartFileWatcherForWorkspace(workspaceRoot);

// ── Permiso pendiente: mapa de promesas para esperar respuesta del frontend ──
const pendingPermissions = new Map(); // requestId → { resolve, timer, tool }
const PERMISSION_TIMEOUT_MS = 120000; // 2 minutos max de espera

export function resolvePermission(requestId, action) {
  const entry = pendingPermissions.get(requestId);
  if (!entry) return false;
  if (entry.timer) clearTimeout(entry.timer);
  pendingPermissions.delete(requestId);
  if (action === 'allow_always') {
    entry.resolve({ allowed: true, always: true, tool: entry.tool });
  } else if (action === 'allow_once') {
    entry.resolve({ allowed: true, always: false });
  } else {
    entry.resolve({ allowed: false });
  }
  return true;
}

// Permisos en sesión (upgrades temporales vía "allow_always")
const sessionPermissionOverrides = new Map();

function getToolPermission(toolName) {
  if (sessionPermissionOverrides.has(toolName)) return sessionPermissionOverrides.get(toolName);
  return config.permissions?.[toolName] ?? 'allow';
}

// ── Archivos protegidos ──
function isFileProtected(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const name = path.basename(filePath).toLowerCase();
  const patterns = config.protectedFiles ?? [];
  const exceptions = config.protectedExceptions ?? [];
  const matchGlob = (pattern, str) => {
    const re = new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$', 'i');
    return re.test(str);
  };
  if (exceptions.some(p => matchGlob(p, name))) return false;
  return patterns.some(p => matchGlob(p, name));
}

// ── Doom loop tracker ──
const doomTracker = [];
function trackToolCall(tool, args) {
  const argsHash = JSON.stringify(args ?? {});
  doomTracker.push({ tool, argsHash, ts: Date.now() });
  if (doomTracker.length > 20) doomTracker.shift();
}
function detectDoomLoop(tool, args) {
  const warnThreshold = config.agent.doomLoopThreshold ?? 3;
  const abortThreshold = config.agent.doomLoopAbortThreshold ?? 4;
  const argsHash = JSON.stringify(args ?? {});
  let consecutive = 0;
  for (let i = doomTracker.length - 1; i >= 0; i--) {
    if (doomTracker[i].tool === tool && doomTracker[i].argsHash === argsHash) {
      consecutive++;
    } else break;
  }
  if (consecutive >= abortThreshold) return 'abort';
  if (consecutive >= warnThreshold) return 'warn';
  return null;
}

export function getWorkspaceRoot() { return workspaceRoot; }

export async function setWorkspaceRoot(newPath) {
  workspaceRoot = path.resolve(newPath);
  invalidateMcpToolsCache();
  invalidateExternalDocs();
  await buildIndex(workspaceRoot);
  await refreshSemanticIndexLayer(workspaceRoot).catch(() => {});
  await appendLog(logFilePath, { action: 'workspaceChanged', workspaceRoot });
  restartFileWatcherForWorkspace(workspaceRoot);
  try {
    await writePersistedWorkspacePath(workspaceRoot);
  } catch (e) {
    await appendLog(logFilePath, {
      action: 'workspacePersistError',
      error: String(e?.message ?? e).slice(0, 240)
    }).catch(() => {});
  }
  return workspaceRoot;
}

function isCommandBlocked(command) {
  return config.commands.blockList.some((entry) => command.toLowerCase().includes(entry.toLowerCase()));
}

function isCommandAllowed(command) {
  return config.commands.allowList.some((entry) => command.toLowerCase().startsWith(entry.toLowerCase()));
}

/** Texto fijo para el prompt: reglas + prefijos allowList + ejemplos (config/commands). */
function buildRunCommandShellGuidance() {
  const cmdCfg = config.commands ?? {};
  const lines = Array.isArray(cmdCfg.shellGuidanceLines) ? cmdCfg.shellGuidanceLines : [];
  const examples = Array.isArray(cmdCfg.exampleCommands) ? cmdCfg.exampleCommands : [];
  const allow = Array.isArray(cmdCfg.allowList)
    ? cmdCfg.allowList.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const allowText = allow.join(', ');
  const exampleText = examples.join(' · ');
  const chunks = [
    ...lines,
    allowText ? `Prefijos allowList (el comando debe empezar por uno de estos, ignorando espacios iniciales): ${allowText}.` : '',
    exampleText ? `Ejemplos típicos (una sola invocación runCommand por línea de ejemplo): ${exampleText}.` : ''
  ].filter(Boolean);
  if (!chunks.length) return '';
  return `\n\n[Sistema / runCommand]\n${chunks.join('\n')}`;
}

async function previewWrite(filePath, newContent, pendingWrites) {
  let oldContent = '';
  let exists = false;
  const pend = pendingWrites?.get(path.resolve(filePath));
  if (pend !== undefined) {
    oldContent = pend;
    exists = true;
  } else {
    exists = await fileExists(filePath);
    oldContent = exists ? await readText(filePath) : '';
  }
  const oldLines = oldContent ? oldContent.split('\n') : [];
  const newLines = newContent ? newContent.split('\n') : [];
  // Conteo aproximado de líneas añadidas y eliminadas (diff simple)
  const linesAdded = Math.max(0, newLines.length - oldLines.length);
  const linesRemoved = Math.max(0, oldLines.length - newLines.length);
  return {
    filePath,
    exists,
    previousSize: oldContent.length,
    nextSize: newContent.length,
    changed: oldContent !== newContent,
    oldPreview: oldContent.slice(0, 500),
    newPreview: newContent.slice(0, 500),
    previousContent: oldContent,
    linesAdded,
    linesRemoved,
    totalLinesNew: newLines.length
  };
}

export async function readFileTool(targetPath, options = {}) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath);
  if (isFileProtected(absolutePath)) {
    throw new Error(`Archivo protegido: ${path.basename(absolutePath)}. No se permite leer archivos sensibles (.env, .key, .pem, etc.)`);
  }
  const pend = options.session?.pendingWrites?.get(path.resolve(absolutePath));
  if (pend !== undefined) {
    await appendLog(logFilePath, { action: 'readFile', targetPath: absolutePath, fromPending: true });
    return { path: absolutePath, content: pend, fromPendingWrite: true };
  }
  const content = await readText(absolutePath);
  await appendLog(logFilePath, { action: 'readFile', targetPath: absolutePath });
  return { path: absolutePath, content };
}

/** Lista entradas de un directorio bajo el workspace (solo nombres y tipo; plan Deepseek / VS Code). */
export async function listDirectoryTool(targetPath = '.') {
  const rel = coerceStringArg(targetPath, '.');
  const absolutePath = path.resolve(resolveFrom(workspaceRoot, rel));
  const root = path.resolve(workspaceRoot);
  if (absolutePath !== root && !absolutePath.startsWith(root + path.sep)) {
    throw new Error('list_directory: la ruta debe estar dentro del workspace del agente');
  }
  const maxEntries = Math.min(500, Math.max(16, Number(config.agent?.listDirectoryMaxEntries) || 200));
  let dirents;
  try {
    dirents = await fs.readdir(absolutePath, { withFileTypes: true });
  } catch (e) {
    throw new Error(`list_directory: ${e?.message ?? e}`);
  }
  dirents.sort((a, b) => {
    if (a.isDirectory() === b.isDirectory()) return String(a.name).localeCompare(String(b.name));
    return a.isDirectory() ? -1 : 1;
  });
  const slice = dirents.slice(0, maxEntries);
  const entries = slice.map((d) => ({
    name: d.name,
    type: d.isDirectory() ? 'dir' : 'file'
  }));
  await appendLog(logFilePath, { action: 'listDirectory', path: absolutePath, count: entries.length });
  return {
    path: absolutePath,
    entries,
    truncated: dirents.length > maxEntries,
    totalListed: entries.length
  };
}

export async function searchCodeTool(query) {
  const results = await searchFiles(workspaceRoot, query, { maxResults: 100 });
  const resolvePath = (r) =>
    typeof r?.file === 'string' ? r.file : typeof r?.path === 'string' ? r.path : '';
  const safe = results.filter((r) => {
    const p = resolvePath(r);
    return p && !isFileProtected(p);
  });
  await appendLog(logFilePath, { action: 'searchCode', query, results: safe.length, filteredProtected: results.length - safe.length });
  return safe;
}

/** Herramienta RAG: devuelve fragmentos del repo relevantes para la query */
export async function searchProjectContext(query, topK = 5) {
  const ragSnippetChars = Math.min(
    12_000,
    Math.max(200, Number(config.agent.ragSearchSnippetChars ?? 2000))
  );
  const results = searchContext(query, topK, { maxSnippetChars: ragSnippetChars });
  await appendLog(logFilePath, { action: 'ragSearch', query, hits: results.length });
  return results;
}

/** Búsqueda unificada local: RAG (`searchContext`) + texto (`searchFiles`); ver `codebase-search.js`. */
export async function searchCodebaseTool(query, topK) {
  const ragSnippetChars = Math.min(
    12_000,
    Math.max(200, Number(config.agent.ragSearchSnippetChars ?? 2000))
  );
  const defaultTopK = Number(config.agent.codebaseSearchDefaultTopK);
  const resolvedTopK = Number(topK);
  const top = Math.min(
    25,
    Math.max(1, Number.isFinite(resolvedTopK) && resolvedTopK > 0 ? resolvedTopK : (Number.isFinite(defaultTopK) && defaultTopK > 0 ? defaultTopK : 8))
  );
  const maxGrepCfg = Number(config.agent.codebaseSearchMaxGrepResults);
  const weakCfg = Number(config.agent.codebaseSearchWeakScoreThreshold);
  const minHitsCfg = Number(config.agent.codebaseSearchMinHitsForStrong);

  const out = await searchCodebaseUnified(String(query ?? ''), workspaceRoot, {
    topK: top,
    maxGrepResults: Number.isFinite(maxGrepCfg) && maxGrepCfg > 0 ? maxGrepCfg : undefined,
    maxSnippetChars: ragSnippetChars,
    weakScoreThreshold: Number.isFinite(weakCfg) && weakCfg > 0 ? weakCfg : undefined,
    minHitsForStrong: Number.isFinite(minHitsCfg) && minHitsCfg > 0 ? minHitsCfg : undefined,
    isPathBlocked: (p) => isFileProtected(p),
    config,
    agentRoot
  });
  await appendLog(logFilePath, {
    action: 'searchCodebase',
    query: String(query ?? '').slice(0, 200),
    hits: out.hits.length,
    secondPassSuggested: out.meta.secondPassSuggested,
    embeddingSearchUsed: Boolean(out.meta?.embeddingSearchUsed),
    githubSearchUsed: Boolean(out.meta?.githubSearchUsed),
    githubCount: out.meta?.githubCount ?? 0
  });
  return out;
}

/** Reconstruye caché de embeddings en disco y recarga la capa semántica (Fase 2). */
export async function rebuildSemanticIndexTool(emit) {
  const docs = getIndexDocuments();
  if (docs.length === 0) {
    return { ok: false, chunks: 0, path: '', error: 'Índice RAG vacío: no hay documentos que embedir.' };
  }
  const fp = computeIndexFingerprint(docs);
  const onProgress = (data) => {
    const entry = { action: 'index_progress', source: 'semantic_index', ...data };
    appendLog(logFilePath, entry).catch(() => {});
    if (typeof emit === 'function') {
      try {
        emit('index_progress', { ...data, source: 'semantic_index' });
      } catch {
        /* noop */
      }
    }
  };
  const r = await rebuildSemanticIndex({
    agentRoot,
    workspaceRoot,
    documents: docs,
    fingerprint: fp,
    config,
    onProgress
  });
  if (r.ok) {
    await tryLoadSemanticIndexFromDisk({
      agentRoot,
      workspaceRoot,
      agentConfig: config,
      currentFingerprint: fp
    });
  }
  await appendLog(logFilePath, {
    action: 'rebuildSemanticIndexTool',
    ok: r.ok,
    chunks: r.chunks,
    path: r.path,
    reused: r.reused,
    embedded: r.embedded,
    error: r.error ? String(r.error).slice(0, 400) : undefined
  }).catch(() => {});
  return r;
}

/** Índice vectorial de URLs de documentación externa (`config.externalDocsRag`). */
export async function rebuildExternalDocsIndexTool(emit) {
  const onProgress = (data) => {
    appendLog(logFilePath, { action: 'index_progress', source: 'external_docs', ...data }).catch(() => {});
    if (typeof emit === 'function') {
      try {
        emit('index_progress', { ...data, source: 'external_docs' });
      } catch {
        /* noop */
      }
    }
  };
  const r = await rebuildExternalDocsIndex({ agentRoot, workspaceRoot, config, onProgress });
  await appendLog(logFilePath, {
    action: 'rebuildExternalDocsIndexTool',
    ok: r.ok,
    chunks: r.chunks,
    path: r.path,
    error: r.error ? String(r.error).slice(0, 400) : undefined
  }).catch(() => {});
  return r;
}

export async function searchExternalDocsTool(args = {}) {
  const q = coerceStringArg(args.query ?? args.q, '');
  const topK = args.topK != null ? Number(args.topK) : 6;
  const r = await searchExternalDocs({ query: q, topK, config, agentRoot, workspaceRoot });
  await appendLog(logFilePath, {
    action: 'searchExternalDocs',
    query: q.slice(0, 200),
    hits: r.hits?.length ?? 0
  });
  return { query: q, hits: r.hits ?? [], content: r.content, message: r.message };
}

function getIdeConfigForLsp() {
  return config.ide && typeof config.ide === 'object' ? config.ide : {};
}

function lspSessionOpts() {
  const ms = Number(config.agent.lspToolTimeoutMs);
  return { requestTimeoutMs: Number.isFinite(ms) && ms > 0 ? ms : 12_000 };
}

/** LSP: ir a definición (stdio; requiere ide.lspServers en config). */
export async function lspDefinitionTool(args = {}) {
  const server = String(args.server ?? config.agent.lspDefaultServer ?? 'typescript').trim();
  const rel = coerceStringArg(args.path, '');
  const abs = resolveFrom(workspaceRoot, rel);
  if (isFileProtected(abs)) {
    throw new Error(`Archivo protegido: ${path.basename(abs)}`);
  }
  const line = Math.max(0, Number(args.line) || 0);
  const character = Math.max(0, Number(args.character) || 0);
  const maxChars = Number(config.agent.lspMaxOpenChars) > 0 ? Number(config.agent.lspMaxOpenChars) : 400_000;
  let content = await readText(abs);
  let truncated = false;
  if (content.length > maxChars) {
    content = content.slice(0, maxChars);
    truncated = true;
  }
  const lang = guessLanguageId(abs);
  const locations = await withAgentLspSession(workspaceRoot, getIdeConfigForLsp(), server, lspSessionOpts(), async (session) => {
    session.didOpen(abs, lang, content);
    const raw = await session.definition(abs, line, character);
    return flattenDefinitionResult(raw);
  });
  await appendLog(logFilePath, { action: 'lspDefinition', server, path: abs, line, character, hits: locations.length }).catch(() => {});
  return { server, path: abs, line, character, truncated, locations };
}

/** LSP: buscar referencias. */
export async function lspReferencesTool(args = {}) {
  const server = String(args.server ?? config.agent.lspDefaultServer ?? 'typescript').trim();
  const rel = coerceStringArg(args.path, '');
  const abs = resolveFrom(workspaceRoot, rel);
  if (isFileProtected(abs)) {
    throw new Error(`Archivo protegido: ${path.basename(abs)}`);
  }
  const line = Math.max(0, Number(args.line) || 0);
  const character = Math.max(0, Number(args.character) || 0);
  const maxChars = Number(config.agent.lspMaxOpenChars) > 0 ? Number(config.agent.lspMaxOpenChars) : 400_000;
  let content = await readText(abs);
  let truncated = false;
  if (content.length > maxChars) {
    content = content.slice(0, maxChars);
    truncated = true;
  }
  const lang = guessLanguageId(abs);
  const locations = await withAgentLspSession(workspaceRoot, getIdeConfigForLsp(), server, lspSessionOpts(), async (session) => {
    session.didOpen(abs, lang, content);
    const raw = await session.references(abs, line, character);
    return flattenReferencesResult(raw);
  });
  await appendLog(logFilePath, { action: 'lspReferences', server, path: abs, line, character, hits: locations.length }).catch(() => {});
  return { server, path: abs, line, character, truncated, locations };
}

/** LSP: símbolos de workspace por nombre. */
export async function lspWorkspaceSymbolTool(args = {}) {
  const server = String(args.server ?? config.agent.lspDefaultServer ?? 'typescript').trim();
  const query = coerceStringArg(args.query ?? args.pattern, '');
  if (!query.trim()) {
    throw new Error('lspWorkspaceSymbol: indica query (nombre de símbolo o fragmento)');
  }
  const symbols = await withAgentLspSession(workspaceRoot, getIdeConfigForLsp(), server, lspSessionOpts(), async (session) => {
    const raw = await session.workspaceSymbol(query);
    return flattenWorkspaceSymbols(raw);
  });
  await appendLog(logFilePath, { action: 'lspWorkspaceSymbol', server, query: query.slice(0, 120), hits: symbols.length }).catch(() => {});
  return { server, query, symbols };
}

export function getProjectProfiles() {
  return config.agent.projectProfiles ?? {};
}

export function getProjectProfile(name) {
  const profiles = getProjectProfiles();
  return name ? profiles[name] ?? null : profiles;
}

export function createProjectPlan(profileName, task = '') {
  const profile = getProjectProfile(profileName);
  if (!profile) {
    return null;
  }

  const sharedSteps = [
    'Definir alcance y criterios de exito.',
    'Crear estructura base del proyecto.',
    'Implementar primera version funcional.',
    'Validar build, errores y comportamiento.',
    'Preparar checklist de despliegue.'
  ];

  return {
    profile: profile.name,
    goal: profile.goal,
    task,
    stack: {
      frontend: profile.frontend,
      backend: profile.backend,
      database: profile.database
    },
    deliverables: profile.deliverables,
    steps: sharedSteps
  };
}

export function getRemoteAccessConfig() {
  return config.remote;
}

/** Quita secretos que el modelo a veces envía fuera de `auth` (p. ej. `password` en la raíz del objeto `remote`). */
function stripStrayRemoteSecretFields(obj) {
  if (!obj || typeof obj !== 'object') return;
  if ('password' in obj) delete obj.password;
  if ('privateKey' in obj) delete obj.privateKey;
}

function sanitizeRemoteConfig(remoteConfig = {}) {
  if (!remoteConfig) {
    return null;
  }

  const safe = { ...remoteConfig };
  stripStrayRemoteSecretFields(safe);
  return {
    ...safe,
    auth: remoteConfig.auth
      ? {
          ...remoteConfig.auth,
          password: remoteConfig.auth.password ? '***' : '',
          privateKey: remoteConfig.auth.privateKey ? '***' : undefined
        }
      : undefined
  };
}

export async function saveRemoteAccessConfigTool(remoteConfig) {
  let existing = {};
  try {
    existing = JSON.parse(await readText(remoteConfigPath));
  } catch {
    existing = {};
  }
  const prevRemote = existing.remote && typeof existing.remote === 'object' ? existing.remote : {};
  const incoming = remoteConfig && typeof remoteConfig === 'object' ? { ...remoteConfig } : {};
  stripStrayRemoteSecretFields(incoming);
  const mergedRemote = {
    ...prevRemote,
    ...incoming,
    enabled: incoming.enabled ?? prevRemote.enabled ?? true,
    readOnly: incoming.readOnly ?? prevRemote.readOnly ?? true,
    allowedCommands:
      incoming.allowedCommands ?? prevRemote.allowedCommands ?? config.remote?.allowedCommands ?? []
  };
  stripStrayRemoteSecretFields(mergedRemote);
  const payload = {
    ...existing,
    remote: mergedRemote
  };

  await writeText(remoteConfigPath, `${JSON.stringify(payload, null, 2)}\n`);

  config.remote = {
    ...(config.remote ?? {}),
    ...mergedRemote,
    auth: {
      ...(config.remote?.auth ?? {}),
      ...(mergedRemote.auth ?? {})
    }
  };

  await appendLog(logFilePath, {
    action: 'saveRemoteAccessConfig',
    remote: sanitizeRemoteConfig(payload.remote)
  });

  return {
    saved: true,
    file: remoteConfigPath,
    remote: sanitizeRemoteConfig(payload.remote)
  };
}

export async function fetchUrlTool(url, options = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`URL inválida: ${url}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Solo se permiten URLs http/https. Recibido: ${parsed.protocol}`);
  }

  const method = String(options.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    throw new Error(`fetchUrl sólo permite GET o POST; recibido: ${method}`);
  }

  const bodySrc = options.body;
  const bodyStr =
    typeof bodySrc === 'string'
      ? bodySrc
      : bodySrc !== undefined && bodySrc !== null
        ? JSON.stringify(bodySrc)
        : null;
  const maxBodyLen = 12000;
  if (bodyStr && bodyStr.length > maxBodyLen) {
    throw new Error(`fetchUrl POST body demasiado largo (> ${maxBodyLen} caracteres)`);
  }

  /** @typedef {{ url: URL, protocol: string, statusCode?: number }} FetchMeta */
  const requestOnce = (targetUrl, forceGet = false) =>
    new Promise((resolve, reject) => {
      const p =
        typeof targetUrl === 'string'
          ? new URL(targetUrl, parsed.origin)
          : targetUrl instanceof URL
            ? targetUrl
            : new URL(String(targetUrl));
      const lib = p.protocol === 'https:' ? https : http;
      const effectiveMethod = forceGet ? 'GET' : method;
      const hdrs = {
        'user-agent': 'Mozilla/5.0 (compatible; ai-agent/1.0)',
        accept:
          effectiveMethod === 'GET' ? 'text/html,application/json' : 'application/json,text/html,*/*',
        ...(options.headers && typeof options.headers === 'object' ? options.headers : {})
      };
      let payloadBuf = null;
      if (effectiveMethod === 'POST' && bodyStr) {
        const ct =
          options.contentType ||
          (bodyStr.trim().startsWith('{') ? 'application/json; charset=utf-8' : 'application/x-www-form-urlencoded; charset=utf-8');
        hdrs['content-type'] = ct;
        payloadBuf = Buffer.from(bodyStr, 'utf8');
        hdrs['content-length'] = String(Buffer.byteLength(payloadBuf));
      }

      const reqOpts = {
        hostname: p.hostname,
        port: p.port || (p.protocol === 'https:' ? 443 : 80),
        path: p.pathname + p.search,
        method: effectiveMethod,
        timeout: effectiveMethod === 'POST' ? 25000 : 15000,
        rejectUnauthorized: false,
        headers: hdrs
      };

      const req = lib.request(reqOpts, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const rawBody = Buffer.concat(chunks).toString('utf8');
          resolve({ statusCode: res.statusCode, headers: res.headers, rawBody });
        });
      });
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Timeout al consultar URL'));
      });
      req.on('error', reject);
      if (payloadBuf) req.write(payloadBuf);
      req.end();
    });

  /** @param {number} redirectDepth */
  const runGetFollowRedirects = async (startUrl, redirectDepth = 0) => {
    if (redirectDepth > 4) throw new Error('Demasiadas redirecciones');
    let u = typeof startUrl === 'string' ? new URL(startUrl) : startUrl;
    const { statusCode, headers: h, rawBody } = await requestOnce(u, true);

    const loc =
      typeof h.location === 'string'
        ? h.location
        : Array.isArray(h.location)
          ? h.location[0]
          : null;
    if (
      statusCode !== undefined &&
      statusCode >= 300 &&
      statusCode < 400 &&
      loc
    ) {
      const nextAbs = new URL(loc, u).href;
      return runGetFollowRedirects(nextAbs, redirectDepth + 1);
    }
    if (statusCode !== undefined && (statusCode < 200 || statusCode >= 400)) {
      throw new Error(`HTTP ${statusCode}: ${rawBody.slice(0, 1500)}`);
    }
    return { statusCode, rawBody };
  };

  let text = '';
  let statusCodeFinal = -1;

  if (method === 'GET') {
    const got = await runGetFollowRedirects(parsed.href);
    text = got.rawBody ?? '';
    statusCodeFinal = got.statusCode ?? 200;
  } else {
    const first = await requestOnce(parsed.href, false);
    statusCodeFinal = first.statusCode ?? -1;
    const locPost =
      typeof first.headers.location === 'string'
        ? first.headers.location
        : Array.isArray(first.headers.location)
          ? first.headers.location[0]
          : null;
    if (
      first.statusCode !== undefined &&
      first.statusCode >= 300 &&
      first.statusCode < 400 &&
      locPost
    ) {
      try {
        const second = await runGetFollowRedirects(new URL(locPost, parsed.href).href);
        text = `[POST ${parsed.href} respondió HTTP ${first.statusCode} Location: ${locPost}]\n\n${second.rawBody}`;
        statusCodeFinal = second.statusCode ?? first.statusCode;
      } catch {
        text = `[POST ${parsed.href}] HTTP ${first.statusCode}\nRedirect a: ${locPost}\nCuerpo: ${first.rawBody.slice(0, 6000)}`;
      }
    } else {
      text = `[POST ${parsed.href} HTTP ${first.statusCode}]\n\n${first.rawBody}`;
    }
  }

  let clean = text;
  const cssVarMatches = [];
  const styleBlocks = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
  for (const [, css] of styleBlocks) {
    const rootBlock = css.match(/:root\s*\{([^}]+)\}/i);
    if (rootBlock) {
      const vars = rootBlock[1].match(/--[\w-]+\s*:\s*[^;]+/g);
      if (vars) cssVarMatches.push(...vars.map(v => v.trim()));
    }
  }
  const colorFreq = {};
  for (const m of text.matchAll(/#([0-9a-fA-F]{3,8})\b/g)) {
    const c = m[1].toLowerCase();
    colorFreq[c] = (colorFreq[c] ?? 0) + 1;
  }
  const dominantColors = Object.entries(colorFreq)
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c]) => '#' + c);
  const cssContext = [
    cssVarMatches.length > 0 ? `[CSS Variables del sitio: ${cssVarMatches.slice(0, 15).join('; ')}]` : '',
    dominantColors.length > 0 ? `[Colores dominantes detectados: ${dominantColors.join(', ')}]` : ''
  ].filter(Boolean).join('\n');

  clean = clean
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, l, t) => '\n' + '#'.repeat(+l) + ' ' + t.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<(nav|header|footer|section|main|aside)[^>]*>/gi, (_, t) => `\n[${t.toUpperCase()}]\n`)
    .replace(/<\/(nav|header|footer|section|main|aside)>/gi, '\n')
    .replace(/<a[^>]+href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, txt) => {
      const t = txt.replace(/<[^>]+>/g, '').trim();
      return t ? `[${t}](${href})` : '';
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => '- ' + t.replace(/<[^>]+>/g, '').trim() + '\n')
    .replace(/<\/(p|div|br|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const maxChars = Math.max(2000, Math.min(200_000, Number(config.agent.fetchUrlMaxChars) || 12_000));
  const truncated = clean.length > maxChars;
  const prelude =
    statusCodeFinal > 0
      ? `[HTTP ${statusCodeFinal} método ${method}]\n`
      : '';
  const snippet = prelude + (cssContext ? cssContext + '\n\n' : '') + clean.slice(0, maxChars);

  await appendLog(logFilePath, {
    action: 'fetchUrl',
    url: parsed.href,
    method,
    statusCode: statusCodeFinal > 0 ? statusCodeFinal : undefined,
    chars: snippet.length,
    truncated,
    cssVars: cssVarMatches.length,
    dominantColors: dominantColors.length
  });

  return {
    url: parsed.href,
    method,
    statusCode: statusCodeFinal > 0 ? statusCodeFinal : undefined,
    content: snippet,
    truncated,
    contentType: typeof text === 'string' ? 'text/html' : 'application/json'
  };
}

/**
 * Búsqueda web (SerpAPI / Google CSE / Bing si hay claves; si no, DuckDuckGo) + extracción en cadena opcional (cupos por tarea).
 */
async function webSearchTool(query, toolOpts = {}) {
  const unified = await webSearchUnified({
    query,
    config,
    quotas: toolOpts.quotas,
    appendLog: (e) => appendLog(logFilePath, e)
  });
  if (unified.results?.length) {
    return unified;
  }
  // Fallback Wikipedia si no hubo hits en la ruta unificada
  const q = String(query ?? '').trim();
  async function wikiSearch(lang, qq) {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(qq)}&limit=7&format=json&redirects=resolve`;
    const resp = await fetch(url, {
      headers: { 'user-agent': 'ai-agent/1.0', accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    const data = await resp.json();
    return (data[1] || []).filter((t) => !/^(Anexo|Category|Talk|User|Wikipedia):/i.test(t));
  }
  async function wikiSummary(lang, title) {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
    const resp = await fetch(url, {
      headers: { 'user-agent': 'ai-agent/1.0', accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    if (!resp.ok) return null;
    const page = await resp.json();
    const extract = (page.extract || '').slice(0, 600);
    if (extract.length < 30) return null;
    return {
      title: page.title || title,
      url: page.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`,
      snippet: extract
    };
  }
  let results = [];
  try {
    let lang = 'es';
    let titles = await wikiSearch('es', q);
    if (titles.length === 0) {
      titles = await wikiSearch('en', q);
      if (titles.length > 0) lang = 'en';
    }
    for (const title of titles.slice(0, 4)) {
      if (results.length >= 3) break;
      const entry = await wikiSummary(lang, title);
      if (entry) results.push(entry);
    }
  } catch (wikiErr) {
    await appendLog(logFilePath, { action: 'webSearchWikiFail', query: q, error: wikiErr.message });
    return { query: q, results: [], content: `No se pudo buscar: ${wikiErr.message}` };
  }
  await appendLog(logFilePath, { action: 'webSearch', query: q, source: 'wikipedia', results: results.length });
  if (results.length === 0) {
    return { query: q, results: [], content: `No se encontraron resultados para: "${q}"` };
  }
  const content = results
    .map((r, i) => `${i + 1}. **${r.title}**\n${r.snippet}\n🔗 ${r.url}`)
    .join('\n\n---\n\n');
  return { query: q, results, content: `Resultados de búsqueda para "${q}" (wikipedia):\n\n${content}`, provider: 'wikipedia' };
}

export async function runCommandTool(command, options = {}) {
  // FASE 5 — bloquear encadenamiento de comandos (injection via && | ; `)
  if (/&&|\|\|?|;|`|\$\(/.test(command)) {
    throw new Error(`Command chaining not allowed: ${command}`);
  }

  if (isCommandBlocked(command)) {
    throw new Error(`Command blocked by policy: ${command}`);
  }

  if (!isCommandAllowed(command)) {
    throw new Error(`Command not in allowList: ${command}`);
  }

  const cwd = options.cwd ? resolveFrom(workspaceRoot, options.cwd) : workspaceRoot;
  const result = await runShellCommand(command, cwd);
  await appendLog(logFilePath, { action: 'runCommand', command, cwd, code: result.code });
  return result;
}

/** Destino SSH: Host de ~/.ssh/config o user@host. */
function remoteSshDestination(remoteConfig) {
  const alias = String(remoteConfig?.sshHostAlias ?? '').trim();
  if (alias) return alias;
  const u = String(remoteConfig?.username ?? '').trim();
  const h = String(remoteConfig?.host ?? '').trim();
  return `${u}@${h}`;
}

function remoteSshConfigured(remoteConfig) {
  if (String(remoteConfig?.sshHostAlias ?? '').trim()) return true;
  return Boolean(String(remoteConfig?.host ?? '').trim() && String(remoteConfig?.username ?? '').trim());
}

function remoteSshHostForLog(remoteConfig) {
  return String(remoteConfig?.sshHostAlias ?? '').trim() || String(remoteConfig?.host ?? '').trim() || 'remote';
}

function looksLikeInlinePemPrivateKey(value) {
  const s = String(value ?? '').trim();
  return s.length >= 32 && /BEGIN [A-Z0-9 ]+PRIVATE KEY/.test(s);
}

/** Hay ruta -i o PEM en texto (se materializa a archivo temporal al conectar). */
function hasRemoteSshKeyMaterial(remoteConfig) {
  if (String(remoteConfig?.auth?.privateKeyPath ?? '').trim()) return true;
  return looksLikeInlinePemPrivateKey(remoteConfig?.auth?.privateKey);
}

/**
 * Contraseña en JSON no se usa salvo allowPasswordSsh + sshpass (Unix).
 * Sin clave ni sshpass, OpenSSH puede usar identidades por defecto (~/.ssh).
 */
function assertRemoteSshAuthPolicy(remoteConfig) {
  const pwd = String(remoteConfig?.auth?.password ?? '').trim();
  if (!pwd) return;
  if (hasRemoteSshKeyMaterial(remoteConfig)) return;
  if (remoteConfig.allowPasswordSsh === true) {
    if (process.platform === 'win32') {
      throw new Error(
        'remote.allowPasswordSsh no está soportado en Windows (no hay sshpass nativo). ' +
        'Usa auth.privateKeyPath o auth.privateKey (PEM), o quita auth.password.'
      );
    }
    return;
  }
  throw new Error(
    'remote.auth.password está definida pero el agente no la envía a SSH. ' +
    'Opciones: (1) auth.privateKeyPath o auth.privateKey con el PEM de la droplet; ' +
    '(2) en Linux/macOS, allowPasswordSsh=true y el binario sshpass en PATH; ' +
    '(3) quitar password y usar solo claves en ~/.ssh del proceso.'
  );
}

const REMOTE_SSH_TIMEOUT_HINT =
  '\n[SSH] Timeout o red: si desde tu PC sí entras pero desde el agente no, abre el puerto 22 en el firewall del droplet (p. ej. DigitalOcean) para la IP pública del equipo donde corre este proceso Node, no solo para la IP de tu hogar u oficina.';

/** OpenSSH en Windows: dos `ssh` seguidos vía spawn/shell pueden colgar; una pausa breve evita el bloqueo del segundo cliente. */
async function maybeSleepWindowsSshRemoteCooldown() {
  if (process.platform !== 'win32') return;
  await new Promise((r) => setTimeout(r, 2000));
}

/** Si falla la conexión por red, añade una pista al stderr para el modelo. */
function withRemoteSshFailureHint(result) {
  if (!result || typeof result !== 'object') return result;
  const combined = `${String(result.stderr ?? '')}\n${String(result.stdout ?? '')}`;
  if (
    result.code !== 0 &&
    /connection timed out|timed out|operation timed out|no route to host|network is unreachable/i.test(
      combined
    )
  ) {
    return {
      ...result,
      stderr: (String(result.stderr ?? '') + REMOTE_SSH_TIMEOUT_HINT).trimEnd()
    };
  }
  return result;
}

function parseSshOptionPiece(raw) {
  const piece = String(raw).replace(/^\s*-o\s+/i, '').trim();
  if (!piece) return null;
  const key = piece.split('=')[0]?.toLowerCase() ?? '';
  return key ? { key, piece } : null;
}

/** Última aparición gana (permite sobrescribir BatchMode vía sshOptions). */
function mergeSshOptionPieces(lists) {
  const m = new Map();
  for (const list of lists) {
    for (const raw of list) {
      const p = parseSshOptionPiece(raw);
      if (p) m.set(p.key, p.piece);
    }
  }
  return [...m.values()];
}

/** Ruta de socket estable por destino/puerto/clave (multiplex OpenSSH). */
function getRemoteSshMultiplexSocketPath(remoteConfig) {
  if (remoteConfig?.sshMultiplexing === false) return null;
  // ControlMaster + ControlPath en el cliente OpenSSH de Windows suele fallar con
  // "getsockname failed: Not a socket"; el multiplex solo se usa en Unix.
  if (process.platform === 'win32') return null;
  try {
    const dest = remoteSshDestination(remoteConfig);
    const port = Number(remoteConfig?.port ?? 22) || 22;
    let keyTag = String(remoteConfig?.auth?.privateKeyPath ?? '').trim();
    if (!keyTag && looksLikeInlinePemPrivateKey(remoteConfig?.auth?.privateKey)) {
      keyTag = createHash('sha256').update(String(remoteConfig.auth.privateKey), 'utf8').digest('hex');
    }
    if (!keyTag) keyTag = '__default_identity__';
    const pwdMux =
      remoteConfig.allowPasswordSsh === true && String(remoteConfig?.auth?.password ?? '').trim()
        ? ':sshpass'
        : '';
    const id = createHash('sha256')
      .update(`${dest}\0${port}\0${keyTag}${pwdMux}`, 'utf8')
      .digest('hex')
      .slice(0, 24);
    return path.join(os.tmpdir(), 'bitalcer-ssh-mux', `${id}.sock`);
  } catch {
    return null;
  }
}

/** OpenSSH ControlMaster: reutiliza un solo túnel TCP entre invocaciones (ssh/scp). */
function getRemoteSshMultiplexOptionPieces(remoteConfig) {
  if (remoteConfig?.sshMultiplexing === false) return [];
  const sockPath = getRemoteSshMultiplexSocketPath(remoteConfig);
  if (!sockPath) return [];
  const persistRaw =
    remoteConfig.controlPersist != null && String(remoteConfig.controlPersist).trim() !== ''
      ? String(remoteConfig.controlPersist).trim()
      : '10m';
  const pathForOpt = sockPath.replace(/\\/g, '/');
  return [`ControlMaster=auto`, `ControlPath=${pathForOpt}`, `ControlPersist=${persistRaw}`];
}

async function ensureRemoteSshMultiplexDir(remoteConfig) {
  if (remoteConfig?.sshMultiplexing === false) return;
  const p = getRemoteSshMultiplexSocketPath(remoteConfig);
  if (!p) return;
  await fs.mkdir(path.dirname(p), { recursive: true });
}

/** Opciones -o para ssh/scp. BatchMode=yes salvo contraseña+sshpass (Unix). Multiplex entre defaults y overrides del usuario. */
function buildRemoteSshOptionArgs(remoteConfig) {
  const custom = Array.isArray(remoteConfig?.sshOptions)
    ? remoteConfig.sshOptions.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const pwd = String(remoteConfig?.auth?.password ?? '').trim();
  const pwdOnly = Boolean(pwd && !hasRemoteSshKeyMaterial(remoteConfig));
  const sshpassOk =
    pwdOnly && remoteConfig.allowPasswordSsh === true && process.platform !== 'win32';
  const defaults = sshpassOk || !pwdOnly ? ['BatchMode=yes', 'ConnectTimeout=20'] : ['ConnectTimeout=20'];
  const muxPieces = getRemoteSshMultiplexOptionPieces(remoteConfig);
  const mergedPieces = mergeSshOptionPieces([defaults, muxPieces, custom]);
  const parts = [];
  for (const piece of mergedPieces) {
    if (/[\s;&|<>()]/.test(piece)) {
      parts.push(`-o "${piece.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
    } else {
      parts.push(`-o ${piece}`);
    }
  }
  return parts.join(' ');
}

/**
 * -i desde archivo o desde PEM en auth.privateKey (archivo temporal bajo os.tmpdir(), se borra tras el comando).
 * @returns {{ keyArg: string, cleanup: () => Promise<void> }}
 */
async function prepareRemoteSshIdentity(remoteConfig) {
  const auth = remoteConfig?.auth ?? {};
  const keyPath = String(auth.privateKeyPath ?? '').trim();
  if (keyPath) {
    if (!(await fileExists(keyPath))) {
      throw new Error(`SSH private key file not found: ${keyPath}`);
    }
    return { keyArg: ` -i "${escapeRemoteSshDoubleQuotedSegment(keyPath)}"`, cleanup: async () => {} };
  }
  if (looksLikeInlinePemPrivateKey(auth.privateKey)) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bitalcer-ssh-'));
    const fp = path.join(dir, 'id_temp');
    const pem = String(auth.privateKey).replace(/\r\n/g, '\n').trimEnd() + '\n';
    await fs.writeFile(fp, pem, { mode: 0o600 });
    return {
      keyArg: ` -i "${escapeRemoteSshDoubleQuotedSegment(fp)}"`,
      cleanup: async () => {
        try {
          await fs.rm(dir, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    };
  }
  return { keyArg: '', cleanup: async () => {} };
}

/** Envuelve la línea completa con sshpass cuando procede (solo Unix + allowPasswordSsh). */
function wrapRemoteSshWithSshpassIfNeeded(remoteConfig, commandLine) {
  const pwd = String(remoteConfig?.auth?.password ?? '').trim();
  if (!pwd || hasRemoteSshKeyMaterial(remoteConfig)) return commandLine;
  if (remoteConfig.allowPasswordSsh !== true || process.platform === 'win32') return commandLine;
  const bin = String(remoteConfig.sshpassPath ?? 'sshpass').trim() || 'sshpass';
  const safe = pwd.replace(/'/g, `'\"'\"'`);
  return `${bin} -p '${safe}' ${commandLine}`;
}

function escapeRemoteSshDoubleQuotedSegment(inner) {
  return String(inner).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function assertSafeScpLocalUserPath(str, label) {
  const s = String(str ?? '');
  if (!s.trim()) throw new Error(`${label} is required`);
  if (/[\r\n;&|`<>\(\)\$\`]/.test(s)) {
    throw new Error(`${label} contains forbidden shell characters`);
  }
}

function assertSafeScpRemotePath(str, label) {
  const s = String(str ?? '');
  if (!s.trim()) throw new Error(`${label} is required`);
  if (s.includes('..')) {
    throw new Error(`${label} must not contain ..`);
  }
  if (/[\r\n;&|`<>\(\)\$\`]/.test(s)) {
    throw new Error(`${label} contains forbidden shell characters`);
  }
}

function assertLocalPathUnderWorkspace(absLocal) {
  const root = path.resolve(workspaceRoot);
  const abs = path.resolve(absLocal);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error('localPath must resolve inside the agent workspace');
  }
}

/** Timeout SSH/scp remoto (Fase 7); si no está en config, reusa el del shell local. */
function effectiveRemoteCommandTimeoutMs() {
  const n = Number(config.agent?.remoteCommandTimeoutMs);
  if (Number.isFinite(n) && n >= 5000 && n <= 3_600_000) return n;
  return getShellCommandTimeoutMs();
}

export async function runRemoteReadOnlyTool(command) {
  const remoteConfig = config.remote ?? {};
  if (!remoteConfig.enabled) {
    throw new Error('Remote access disabled in config.remote.enabled');
  }

  if (!remoteSshConfigured(remoteConfig)) {
    throw new Error('Remote not configured: set host+username or sshHostAlias in config/remote.local.json');
  }
  assertRemoteSshAuthPolicy(remoteConfig);

  if (/&&|\|\|?|;|`|\$\(|rm |mv |cp |chmod |chown |sudo |nano |vim |vi |tee |>/.test(command)) {
    throw new Error(`Remote command not allowed: ${command}`);
  }

  const allowed = remoteConfig.allowedCommands ?? [];
  if (!allowed.some((entry) => command.toLowerCase().startsWith(entry.toLowerCase()))) {
    throw new Error(`Remote command not in allowList: ${command}`);
  }

  await ensureRemoteSshMultiplexDir(remoteConfig);
  const { keyArg, cleanup } = await prepareRemoteSshIdentity(remoteConfig);
  try {
    const optArgs = buildRemoteSshOptionArgs(remoteConfig);
    const dest = remoteSshDestination(remoteConfig);
    const port = Number(remoteConfig.port ?? 22) || 22;
    const ws = remoteConfig.workspacePath ? String(remoteConfig.workspacePath).trim() : '';
    const remotePath = ws
      ? `cd "${escapeRemoteSshDoubleQuotedSegment(ws)}" && ${command}`
      : command;
    let sshCommand = `ssh${keyArg} ${optArgs} -p ${port} ${dest} "${escapeRemoteSshDoubleQuotedSegment(remotePath)}"`;
    sshCommand = wrapRemoteSshWithSshpassIfNeeded(remoteConfig, sshCommand);
    const result = withRemoteSshFailureHint(
      await runShellCommand(sshCommand, workspaceRoot, { timeout: effectiveRemoteCommandTimeoutMs() })
    );
    await maybeSleepWindowsSshRemoteCooldown();
    await appendLog(logFilePath, { action: 'runRemoteReadOnly', command, code: result.code, host: remoteSshHostForLog(remoteConfig) });
    return result;
  } finally {
    await cleanup();
  }
}

export async function runRemoteCommandTool(command) {
  const remoteConfig = config.remote ?? {};
  if (!remoteConfig.enabled) {
    throw new Error('Remote access disabled in config.remote.enabled');
  }

  if (remoteConfig.readOnly) {
    throw new Error('Remote write mode disabled. Set remote.readOnly=false in config/remote.local.json');
  }

  if (!remoteSshConfigured(remoteConfig)) {
    throw new Error('Remote not configured: set host+username or sshHostAlias in config/remote.local.json');
  }
  assertRemoteSshAuthPolicy(remoteConfig);

  if (/&&|\|\|?|;|`|\$\(|shutdown|reboot|mkfs|fdisk|iptables|ufw reset/.test(command)) {
    throw new Error(`Remote command blocked by policy: ${command}`);
  }

  const allowed = remoteConfig.allowedCommands ?? [];
  if (!allowed.some((entry) => command.toLowerCase().startsWith(entry.toLowerCase()))) {
    throw new Error(`Remote command not in allowList: ${command}`);
  }

  await ensureRemoteSshMultiplexDir(remoteConfig);
  const { keyArg, cleanup } = await prepareRemoteSshIdentity(remoteConfig);
  try {
    const optArgs = buildRemoteSshOptionArgs(remoteConfig);
    const dest = remoteSshDestination(remoteConfig);
    const port = Number(remoteConfig.port ?? 22) || 22;
    const ws = remoteConfig.workspacePath ? String(remoteConfig.workspacePath).trim() : '';
    const remotePath = ws
      ? `cd "${escapeRemoteSshDoubleQuotedSegment(ws)}" && ${command}`
      : command;
    let sshCommand = `ssh${keyArg} ${optArgs} -p ${port} ${dest} "${escapeRemoteSshDoubleQuotedSegment(remotePath)}"`;
    sshCommand = wrapRemoteSshWithSshpassIfNeeded(remoteConfig, sshCommand);
    const result = withRemoteSshFailureHint(
      await runShellCommand(sshCommand, workspaceRoot, { timeout: effectiveRemoteCommandTimeoutMs() })
    );
    await maybeSleepWindowsSshRemoteCooldown();
    await appendLog(logFilePath, { action: 'runRemoteCommand', command, code: result.code, host: remoteSshHostForLog(remoteConfig) });
    return result;
  } finally {
    await cleanup();
  }
}

/**
 * Copia archivos entre workspace local y el host remoto configurado (solo ese destino), vía scp.
 * @param {{ direction: 'upload'|'download', localPath: string, remotePath: string }} args
 */
export async function runRemoteCopyTool(args = {}) {
  const remoteConfig = config.remote ?? {};
  if (!remoteConfig.enabled) {
    throw new Error('Remote access disabled in config.remote.enabled');
  }
  if (!remoteSshConfigured(remoteConfig)) {
    throw new Error('Remote not configured: set host+username or sshHostAlias in config/remote.local.json');
  }
  assertRemoteSshAuthPolicy(remoteConfig);

  const direction = String(args.direction ?? '').toLowerCase();
  if (direction !== 'upload' && direction !== 'download') {
    throw new Error('runRemoteCopy: direction must be "upload" or "download"');
  }

  const localRel = coerceStringArg(args.localPath, '');
  const remoteRel = coerceStringArg(args.remotePath, '');
  assertSafeScpLocalUserPath(localRel, 'localPath');
  assertSafeScpRemotePath(remoteRel, 'remotePath');

  const localAbs = path.resolve(resolveFrom(workspaceRoot, localRel));
  assertLocalPathUnderWorkspace(localAbs);

  const ws = String(remoteConfig.workspacePath ?? '').replace(/\/$/, '');
  let remoteSpec = remoteRel.startsWith('/') ? remoteRel : (ws ? `${ws}/${remoteRel.replace(/^\.\//, '')}` : remoteRel);
  assertSafeScpRemotePath(remoteSpec, 'remotePath (resolved)');

  await ensureRemoteSshMultiplexDir(remoteConfig);
  const { keyArg, cleanup } = await prepareRemoteSshIdentity(remoteConfig);
  try {
    const optArgs = buildRemoteSshOptionArgs(remoteConfig);
    const dest = remoteSshDestination(remoteConfig);
    const port = Number(remoteConfig.port ?? 22) || 22;
    const scpBase = `scp${keyArg} ${optArgs} -P ${port}`;

    const remoteUrl = `${dest}:${remoteSpec}`;
    let scpCommand =
      direction === 'upload'
        ? `${scpBase} "${escapeRemoteSshDoubleQuotedSegment(localAbs)}" "${escapeRemoteSshDoubleQuotedSegment(remoteUrl)}"`
        : `${scpBase} "${escapeRemoteSshDoubleQuotedSegment(remoteUrl)}" "${escapeRemoteSshDoubleQuotedSegment(localAbs)}"`;
    scpCommand = wrapRemoteSshWithSshpassIfNeeded(remoteConfig, scpCommand);

    const result = withRemoteSshFailureHint(
      await runShellCommand(scpCommand, workspaceRoot, { timeout: effectiveRemoteCommandTimeoutMs() })
    );
    await maybeSleepWindowsSshRemoteCooldown();
    await appendLog(logFilePath, {
      action: 'runRemoteCopy',
      direction,
      code: result.code,
      host: remoteSshHostForLog(remoteConfig)
    });
    return result;
  } finally {
    await cleanup();
  }
}

export async function createProjectScaffoldTool(profileName, projectName, targetPath) {
  const scaffold = await createProjectScaffold(workspaceRoot, profileName, projectName, targetPath);
  await appendLog(logFilePath, {
    action: 'createProjectScaffold',
    profileName,
    projectName,
    outputRoot: scaffold.outputRoot,
    files: scaffold.files.length
  });
  return scaffold;
}

export async function validateProjectTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath);
  const result = await validateProjectScaffold(absolutePath);
  await appendLog(logFilePath, {
    action: 'validateProject',
    targetPath: absolutePath,
    ok: result.ok,
    jsChecks: result.jsChecks.length
  });
  return result;
}

export async function writeFileTool(targetPath, content, options = {}) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath);
  if (isFileProtected(absolutePath)) {
    throw new Error(`Archivo protegido: ${path.basename(absolutePath)}. No se permite escribir archivos sensibles (.env, .key, .pem, etc.)`);
  }
  const session = options.session;
  const absKey = path.resolve(absolutePath);
  let undoBaseline = session?.undoBaselines?.get(absKey);
  if (undoBaseline === undefined) {
    const ex = await fileExists(absolutePath);
    undoBaseline = ex ? await readText(absolutePath) : '';
    session?.undoBaselines?.set(absKey, undoBaseline);
  }

  const preview = await previewWrite(absolutePath, content, session?.pendingWrites);
  const relativePath = path.relative(workspaceRoot, absolutePath) || path.basename(absolutePath);

  const previewOnlyMode = !!options.previewOnly;
  const emitDiffUi = typeof options.emit === 'function' && (config.agent.previewChanges || previewOnlyMode);

  let diffEmitted = null;
  if (emitDiffUi || previewOnlyMode) {
    const rawDiff = generateUnifiedDiff(preview.previousContent, content, relativePath);
    await appendLog(logFilePath, { action: 'previewWrite', targetPath: absolutePath, changed: preview.changed });
    const truncated = rawDiff.length > MAX_DIFF_PREVIEW_CHARS;
    const diffPayload = truncated
      ? `${rawDiff.slice(0, MAX_DIFF_PREVIEW_CHARS)}\n\n... [diff truncado en vista; archivo guardado completo]`
      : rawDiff;
    const prevCap = capTextForSSE(preview.previousContent ?? '');
    const nextCap = capTextForSSE(content ?? '');
    if (typeof options.emit === 'function') {
      options.emit('diff_preview', {
        path: absolutePath,
        relativePath,
        diff: diffPayload,
        diffTruncated: truncated,
        linesAdded: preview.linesAdded,
        linesRemoved: preview.linesRemoved,
        isNew: !preview.exists,
        languageGuess: guessMonacoLanguageFromPath(relativePath),
        previousContent: prevCap.text,
        newContent: nextCap.text,
        previousContentTruncated: prevCap.truncated,
        newContentTruncated: nextCap.truncated
      });
    }
    diffEmitted = diffPayload;
    if (previewOnlyMode) {
      return { previewOnly: true, preview, diff: diffEmitted };
    }
  }

  const requireConfirm = session?.deferWrites === true && !previewOnlyMode;

  if (requireConfirm) {
    session?.pendingWrites?.set(absKey, content);
    await appendLog(logFilePath, { action: 'writeFilePending', targetPath: absolutePath, changed: preview.changed });
    if (typeof options.emit === 'function') {
      options.emit('file_written', {
        path: absolutePath,
        relativePath,
        linesAdded: preview.linesAdded,
        linesRemoved: preview.linesRemoved,
        totalLines: preview.totalLinesNew,
        isNew: !(await fileExists(absolutePath)),
        previousContent: undoBaseline,
        newContent: content,
        pendingCommit: true
      });
    }
    return {
      previewOnly: false,
      pendingCommit: true,
      preview,
      relativePath,
      linesAdded: preview.linesAdded,
      linesRemoved: preview.linesRemoved,
      message:
        'Cambio preparado pero aún NO está en disco. El usuario debe pulsar «Keep» (confirmar) en la UI del playground para guardar. Hasta entonces, readFile en esta misma tarea ve el texto propuesto.',
      ...(diffEmitted != null ? { diff: diffEmitted } : {})
    };
  }

  await writeText(absolutePath, content);
  await appendLog(logFilePath, { action: 'writeFile', targetPath: absolutePath, changed: preview.changed });

  if (typeof options.emit === 'function') {
    options.emit('file_written', {
      path: absolutePath,
      relativePath,
      linesAdded: preview.linesAdded,
      linesRemoved: preview.linesRemoved,
      totalLines: preview.totalLinesNew,
      isNew: !preview.exists,
      previousContent: preview.previousContent
    });
  }

  return {
    previewOnly: false,
    preview,
    relativePath,
    linesAdded: preview.linesAdded,
    linesRemoved: preview.linesRemoved,
    ...(diffEmitted != null ? { diff: diffEmitted } : {})
  };
}

// ── Git tools ──
async function gitExec(command) {
  const result = await runShellCommand(command, workspaceRoot);
  await appendLog(logFilePath, { action: 'gitTool', command, code: result.code });
  return result;
}

export async function gitStatusTool() {
  return gitExec('git status --porcelain');
}

export async function gitDiffTool(file) {
  return gitExec(file ? `git diff ${file}` : 'git diff');
}

export async function gitLogTool(n = 10) {
  return gitExec(`git log --oneline -n ${Math.min(n, 50)}`);
}

export async function gitAddTool(files) {
  if (!files || files === '.') return gitExec('git add .');
  return gitExec(`git add ${files}`);
}

export async function gitCommitTool(message) {
  if (!message) throw new Error('Commit message is required');
  // Sanitize message for shell
  const safe = message.replace(/"/g, '\\"').slice(0, 200);
  return gitExec(`git commit -m "${safe}"`);
}

// ── PDF reader (basic text extraction without external deps) ──
export async function readPdfTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath);
  const buf = await fs.readFile(absolutePath);
  const text = extractPdfText(buf);
  await appendLog(logFilePath, { action: 'readPdf', targetPath: absolutePath, chars: text.length });
  const maxChars = 50000;
  return { path: absolutePath, text: text.slice(0, maxChars), truncated: text.length > maxChars, pages: (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length };
}

function extractPdfText(buffer) {
  const raw = buffer.toString('latin1');
  const texts = [];
  // Extract text between BT...ET blocks (basic PDF text extraction)
  const btEt = raw.matchAll(/BT\s([\s\S]*?)ET/g);
  for (const [, block] of btEt) {
    const parts = block.matchAll(/\(([^)]*)\)|<([0-9a-fA-F]+)>/g);
    for (const [, literal, hex] of parts) {
      if (literal) texts.push(literal);
      else if (hex) {
        let decoded = '';
        for (let i = 0; i < hex.length; i += 2) decoded += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
        texts.push(decoded);
      }
    }
  }
  // Also try stream decompression markers for plain text
  const streamTexts = raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g);
  for (const [, stream] of streamTexts) {
    const printable = stream.replace(/[^\x20-\x7E\n\r\t]/g, '');
    if (printable.length > 20 && printable.length / stream.length > 0.5) texts.push(printable);
  }
  return texts.join(' ').replace(/\s{2,}/g, ' ').trim() || '(No se pudo extraer texto del PDF. Puede ser un PDF escaneado/imagen.)';
}

export async function readLintsTool(args = {}) {
  const paths = Array.isArray(args.paths)
    ? args.paths
    : args.path != null && String(args.path).trim() !== ''
      ? [args.path]
      : [];
  const timeoutMs = Math.min(Math.max(5000, Number(config.agent.shellCommandTimeoutMs) || 120_000), 240_000);
  await appendLog(logFilePath, { action: 'readLints', pathCount: paths.length });
  return readLintsUnified({ workspaceRoot: getWorkspaceRoot(), paths, timeoutMs });
}

// ── Security Scanner Tool Wrappers ──

export async function scanHeadersTool(url) {
  const result = await scanHeaders(url);
  await appendLog(logFilePath, { action: 'scanHeaders', url, findings: result.findings.length });
  return result;
}

export async function scanCookiesTool(url) {
  const result = await scanCookies(url);
  await appendLog(logFilePath, { action: 'scanCookies', url, findings: result.findings.length });
  return result;
}

export async function scanSSLTool(hostname, port) {
  const result = await scanSSL(hostname, port || 443);
  await appendLog(logFilePath, { action: 'scanSSL', hostname, findings: result.findings.length });
  return result;
}

export async function scanCORSTool(url) {
  const result = await scanCORS(url);
  await appendLog(logFilePath, { action: 'scanCORS', url, findings: result.findings.length });
  return result;
}

export async function scanDNSTool(hostname) {
  const result = await scanDNS(hostname);
  await appendLog(logFilePath, { action: 'scanDNS', hostname, findings: result.findings.length });
  return result;
}

export async function scanTechTool(url) {
  const result = await scanTech(url);
  await appendLog(logFilePath, { action: 'scanTech', url, techs: result.technologies.length });
  return result;
}

export async function scanDirectoriesTool(url) {
  const result = await scanDirectories(url);
  await appendLog(logFilePath, { action: 'scanDirectories', url, found: result.found.length, findings: result.findings.length });
  return result;
}

export async function crawlSiteTool(url, options) {
  const result = await crawlSite(url, options);
  await appendLog(logFilePath, { action: 'crawlSite', url, pages: result.pagesDiscovered, forms: result.formsFound });
  return result;
}

export async function scanFormsTool(url) {
  const result = await scanForms(url);
  await appendLog(logFilePath, { action: 'scanForms', url, forms: result.formsFound, findings: result.findings.length });
  return result;
}

export async function scanXSSTool(url, params) {
  const result = await scanXSS(url, params);
  await appendLog(logFilePath, { action: 'scanXSS', url, findings: result.findings.length });
  return result;
}

export async function scanSQLiTool(url, params) {
  const result = await scanSQLi(url, params);
  await appendLog(logFilePath, { action: 'scanSQLi', url, findings: result.findings.length });
  return result;
}

export async function scanOpenRedirectTool(url) {
  const result = await scanOpenRedirect(url);
  await appendLog(logFilePath, { action: 'scanOpenRedirect', url, findings: result.findings.length });
  return result;
}

export async function scanPortsTool(hostname, ports) {
  const result = await scanPorts(hostname, ports);
  await appendLog(logFilePath, { action: 'scanPorts', hostname, open: result.openPorts, findings: result.findings.length });
  return result;
}

export async function securityScanTool(url, options = {}) {
  resetRequestCounter();
  const emit = options._emit || (() => {});
  const result = await securityScan(url, { scope: options.scope || 'standard', emit });
  const report = generateSecurityReport(result);
  await appendLog(logFilePath, { action: 'securityScan', url, scope: options.scope || 'standard', findings: result.summary?.total || 0, duration: result.duration });
  return { ...result, report };
}

export async function scanWithZAPTool(url, options = {}) {
  const result = await scanWithZAP(url, options);
  await appendLog(logFilePath, { action: 'scanWithZAP', url, available: result.available, findings: result.findings?.length || 0 });
  return result;
}

export async function deepEndpointScanTool(url) {
  resetRequestCounter();
  const result = await deepEndpointScan(url);
  await appendLog(logFilePath, { action: 'deepEndpointScan', url, endpoints: result.endpointsDiscovered, findings: result.findings?.length || 0 });
  return result;
}

export async function analyzeSourceSecurityTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await analyzeSourceSecurity(absolutePath);
  await appendLog(logFilePath, { action: 'analyzeSourceSecurity', path: absolutePath, findings: result.summary?.total || 0, duration: result.duration });
  return result;
}

export async function findDatabaseConfigsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findDatabaseConfigs(absolutePath);
  await appendLog(logFilePath, { action: 'findDatabaseConfigs', path: absolutePath, configs: result.configsFound });
  return result;
}

export async function findDBEndpointsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findDBEndpoints(absolutePath);
  await appendLog(logFilePath, { action: 'findDBEndpoints', path: absolutePath, endpoints: result.totalEndpoints, dbEndpoints: result.dbEndpoints });
  return result;
}

export async function findHardcodedSecretsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findHardcodedSecrets(absolutePath);
  await appendLog(logFilePath, { action: 'findHardcodedSecrets', path: absolutePath, secrets: result.secretsFound });
  return result;
}

export async function findInsecureFunctionsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findInsecureFunctions(absolutePath);
  await appendLog(logFilePath, { action: 'findInsecureFunctions', path: absolutePath, issues: result.issuesFound });
  return result;
}

export async function findSQLInjectionPatternsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findSQLInjectionPatterns(absolutePath);
  await appendLog(logFilePath, { action: 'findSQLInjectionPatterns', path: absolutePath, vulns: result.vulnerabilitiesFound });
  return result;
}

export async function findXSSPatternsTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findXSSPatterns(absolutePath);
  await appendLog(logFilePath, { action: 'findXSSPatterns', path: absolutePath, vulns: result.vulnerabilitiesFound });
  return result;
}

export async function findAuthIssuesTool(targetPath) {
  const absolutePath = resolveFrom(workspaceRoot, targetPath || '.');
  const result = await findAuthIssues(absolutePath);
  await appendLog(logFilePath, { action: 'findAuthIssues', path: absolutePath, issues: result.issuesFound });
  return result;
}

// ── Authenticated Session Tool Wrappers ──

export async function createAuthSessionTool(loginUrl, credentials, options = {}) {
  const result = await createAuthSession(loginUrl, credentials, options);
  await appendLog(logFilePath, { action: 'createAuthSession', loginUrl, authenticated: result.authenticated, cookies: result.cookieCount });
  return result;
}

export async function authenticatedRequestTool(sessionId, url, options = {}) {
  const result = await authenticatedRequest(sessionId, url, options);
  await appendLog(logFilePath, { action: 'authenticatedRequest', sessionId, url, statusCode: result.statusCode });
  return result;
}

export async function authenticatedScanTool(sessionId, url, options = {}) {
  resetRequestCounter();
  const result = await authenticatedScan(sessionId, url, options);
  const report = generateSecurityReport(result);
  await appendLog(logFilePath, { action: 'authenticatedScan', sessionId, url, scope: options.scope || 'standard', findings: result.summary?.total || 0, duration: result.duration });
  return { ...result, report };
}

export async function checkAuthStatusTool(sessionId) {
  const result = await checkAuthStatus(sessionId);
  await appendLog(logFilePath, { action: 'checkAuthStatus', sessionId, authenticated: result.authenticated });
  return result;
}

export async function destroySessionTool(sessionId) {
  const result = await destroySession(sessionId);
  await appendLog(logFilePath, { action: 'destroySession', sessionId, destroyed: result.destroyed });
  return result;
}

export function listAuthSessionsTool() {
  return listAuthSessions();
}

// ── /init — Auto-context del proyecto ──
export async function initProjectContext() {
  const indicators = {};
  // Detect package managers and languages
  const checks = [
    { file: 'package.json', key: 'node' },
    { file: 'composer.json', key: 'php' },
    { file: 'requirements.txt', key: 'python' },
    { file: 'Gemfile', key: 'ruby' },
    { file: 'Cargo.toml', key: 'rust' },
    { file: 'go.mod', key: 'go' },
    { file: 'Dockerfile', key: 'docker' },
    { file: 'docker-compose.yml', key: 'docker-compose' },
    { file: 'Makefile', key: 'make' },
    { file: '.gitignore', key: 'git' },
  ];
  for (const c of checks) {
    if (await fileExists(path.join(workspaceRoot, c.file))) indicators[c.key] = true;
  }

  // Read package.json for scripts
  let scripts = {};
  let projectName = path.basename(workspaceRoot);
  try {
    const pkg = JSON.parse(await readText(path.join(workspaceRoot, 'package.json')));
    scripts = pkg.scripts ?? {};
    projectName = pkg.name ?? projectName;
  } catch { /* no package.json */ }

  // Scan top-level directories
  let dirs = [];
  try {
    const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
    dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map(e => e.name);
  } catch { /* empty */ }

  // Generate .bitaagent.md
  const stack = Object.keys(indicators).join(', ') || 'desconocido';
  const scriptLines = Object.entries(scripts).map(([k, v]) => `- \`npm run ${k}\` → ${v}`).join('\n');
  const dirLines = dirs.map(d => `- \`${d}/\``).join('\n');

  const content = `# Proyecto: ${projectName}\n\n## Stack detectado\n${stack}\n\n## Estructura principal\n${dirLines || '(vacío)'}\n\n## Comandos disponibles\n${scriptLines || '(sin scripts)'}\n\n## Convenciones\n- (agrega notas específicas del proyecto aquí)\n`;

  const mdPath = path.join(workspaceRoot, '.bitaagent.md');
  const existed = await fileExists(mdPath);
  await writeText(mdPath, content);
  await appendLog(logFilePath, { action: 'initProjectContext', path: mdPath, existed });
  return { path: mdPath, existed, content };
}

// ── Cargar rules del proyecto (.bitaagent.md) ──
async function loadProjectRules() {
  // Search current workspace, then up to 3 parent directories
  let dir = workspaceRoot;
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(dir, '.bitaagent.md');
    if (await fileExists(candidate)) {
      try {
        const content = await readText(candidate);
        return content.slice(0, 4000); // limit to avoid blowing context
      } catch { return ''; }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return '';
}

// Memory tool exports for agent
export { memoryStore, memoryRecall, memoryForget, memoryGetAll };

export function getModePrompt(modeName = 'debugger') {
  const mode = config.modes[modeName] ?? config.modes.debugger;
  return mode.systemPrompt;
}

function hasConfiguredApiKey(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function hasGithubTokenConfigured() {
  const t = config.github?.token ?? config.github?.accessToken;
  if (hasConfiguredApiKey(t)) return true;
  return Boolean(process.env.GITHUB_TOKEN || process.env.BITALCER_GITHUB_TOKEN);
}

export function getAgentConfig() {
  const ak = config.apiKeys ?? {};
  return {
    workspaceRoot,
    lastWorkspacePersistFile: getLastWorkspaceFilePath(),
    defaultModel: config.ollama.defaultModel,
    maxIterations: config.agent.maxIterations,
    previewChanges: config.agent.previewChanges,
    allowList: config.commands.allowList,
    blockList: config.commands.blockList,
    exampleCommands: config.commands.exampleCommands ?? [],
    shellGuidanceLines: config.commands.shellGuidanceLines ?? [],
    modes: Object.keys(config.modes),
    rag: getIndexStats(),
    semanticIndex: getSemanticIndexStatus(config.agent),
    remoteCodeSearch: {
      enabled: config.agent?.remoteCodeSearch?.enabled === true,
      githubTokenPresent: hasGithubTokenConfigured(),
      githubRepo:
        typeof config.github?.repo === 'string' && config.github.repo.includes('/')
          ? config.github.repo
          : null
    },
    lsp: {
      defaultServer: config.agent?.lspDefaultServer ?? 'typescript',
      toolTimeoutMs: config.agent?.lspToolTimeoutMs ?? null,
      configuredServers: (() => {
        const m = config.ide?.lspServers;
        if (!m || typeof m !== 'object') return [];
        return Object.keys(m).filter((k) => typeof m[k]?.command === 'string');
      })()
    },
    mcp: getMcpCapabilitiesSlice(config.mcp, workspaceRoot, agentRoot),
    tuning: {
      autoCorrectAttempts: config.agent.autoCorrectAttempts,
      modelRequestTimeoutMs: config.agent.modelRequestTimeoutMs,
      modelRequestRetries: config.agent.modelRequestRetries,
      maxContextDocs: config.agent.maxContextDocs,
      maxContextSnippetChars: config.agent.maxContextSnippetChars,
      ragSearchSnippetChars: config.agent.ragSearchSnippetChars ?? null,
      readFileTranscriptMaxChars: config.agent.readFileTranscriptMaxChars ?? null,
      readFileTranscriptMaxCharsCloudApi: config.agent.readFileTranscriptMaxCharsCloudApi ?? null,
      fetchUrlMaxChars: config.agent.fetchUrlMaxChars ?? null,
      prefetchUrlInjectMaxChars: config.agent.prefetchUrlInjectMaxChars ?? null,
      webRichSearchMaxApiCallsPerTask: config.agent.webRichSearchMaxApiCallsPerTask ?? null,
      webRichSearchMaxChainFetchesPerTask: config.agent.webRichSearchMaxChainFetchesPerTask ?? null,
      preferDirectAnswers: config.agent.preferDirectAnswers,
      cloudMaxOutputTokens: config.agent.cloudMaxOutputTokens ?? null,
      maxIterationsWithPlanCap: config.agent.maxIterationsWithPlanCap ?? null,
      subagents: config.agent.subagents ?? null,
      localServerRestart: {
        toolAvailable: canRestartBitAlcerFromConfig(config),
        listenHost: String(process.env.HOST || config.server?.host || '127.0.0.1'),
        allowLocalServerRestart: config.agent?.allowLocalServerRestart !== false
      }
    },
    projectProfiles: Object.keys(getProjectProfiles()),
    remote: {
      enabled: config.remote?.enabled ?? false,
      readOnly: config.remote?.readOnly ?? true,
      allowedCommands: config.remote?.allowedCommands ?? []
    },
    apiKeys: {
      openai: hasConfiguredApiKey(ak.openai) ? '••••' : '',
      anthropic: hasConfiguredApiKey(ak.anthropic) ? '••••' : '',
      google: hasConfiguredApiKey(ak.google) ? '••••' : '',
      deepseek: hasConfiguredApiKey(ak.deepseek) ? '••••' : ''
    },
    /** Presencia real de clave (evita depender solo del texto enmascarado en el cliente). */
    apiKeysPresent: {
      openai: hasConfiguredApiKey(ak.openai),
      anthropic: hasConfiguredApiKey(ak.anthropic),
      google: hasConfiguredApiKey(ak.google),
      deepseek: hasConfiguredApiKey(ak.deepseek)
    }
  };
}

const UI_SETTINGS_FILE = path.join(configDir, 'ui-settings.json');

function getModelUiOverride(model) {
  const m = String(model ?? '').trim();
  const map = config.agent?.modelUiOverrides;
  if (!map || typeof map !== 'object') return {};
  if (m && typeof map[m] === 'object' && map[m] !== null && !Array.isArray(map[m])) return { ...map[m] };
  if (typeof map['*'] === 'object' && map['*'] !== null && !Array.isArray(map['*'])) return { ...map['*'] };
  return {};
}

function resolvedCloudMaxOutputTokensForModel(model) {
  const ov = getModelUiOverride(model);
  const ovn = Number(ov.cloudMaxOutputTokens);
  const base = Number(config.agent?.cloudMaxOutputTokens) || 50_000;
  const raw = Number.isFinite(ovn) && ovn > 0 ? ovn : base;
  return Math.min(131072, Math.max(1024, Math.floor(raw)));
}

function clampIntUi(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampNumUi(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Valores actuales para el panel de ajustes (GET /v1/config/settings).
 * No incluye secretos; `modelUiOverrides` permite tope de iteraciones / tokens por id de modelo.
 */
export function getSettingsPanelPayload() {
  const a = config.agent ?? {};
  const o = config.ollama ?? {};
  return {
    defaultModel: o.defaultModel ?? '',
    ollamaOptions: { ...(o.options ?? {}) },
    agent: {
      maxIterations: a.maxIterations,
      maxIterationsConstruction: a.maxIterationsConstruction,
      maxIterationsWithPlanCap: a.maxIterationsWithPlanCap,
      maxIterationsByMode: { ...(a.maxIterationsByMode ?? {}) },
      cloudMaxOutputTokens: a.cloudMaxOutputTokens,
      modelRequestTimeoutMs: a.modelRequestTimeoutMs,
      cloudRequestTimeoutMs: a.cloudRequestTimeoutMs,
      modelRequestRetries: a.modelRequestRetries,
      compactionThresholdTokens: a.compactionThresholdTokens,
      compactionKeepRecent: a.compactionKeepRecent,
      autoCorrectAttempts: a.autoCorrectAttempts,
      shellCommandTimeoutMs: a.shellCommandTimeoutMs,
      enablePlanning: !!a.enablePlanning,
      preferDirectAnswers: !!a.preferDirectAnswers,
      nativeToolCalling: !!a.nativeToolCalling,
      previewChanges: !!a.previewChanges,
      maxContextDocs: a.maxContextDocs,
      maxContextSnippetChars: a.maxContextSnippetChars,
      listDirectoryMaxEntries: a.listDirectoryMaxEntries,
      readFileTranscriptMaxChars: a.readFileTranscriptMaxChars,
      readFileTranscriptMaxCharsCloudApi: a.readFileTranscriptMaxCharsCloudApi,
      doomLoopThreshold: a.doomLoopThreshold,
      doomLoopAbortThreshold: a.doomLoopAbortThreshold,
      nativeToolCallingMaxRounds: a.nativeToolCallingMaxRounds,
      planToolGuardMinSteps: a.planToolGuardMinSteps ?? 3
    },
    modelUiOverrides: typeof a.modelUiOverrides === 'object' && a.modelUiOverrides !== null ? { ...a.modelUiOverrides } : {},
    modes: Object.keys(config.modes ?? {})
  };
}

function sanitizeModelUiOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  const allowedOv = new Set(['maxIterations', 'cloudMaxOutputTokens', 'num_predict', 'num_ctx']);
  for (const [k, v] of Object.entries(raw)) {
    const key = String(k ?? '').trim().slice(0, 160);
    if (!key) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const inner = {};
    for (const [ik, iv] of Object.entries(v)) {
      if (!allowedOv.has(ik)) continue;
      if (ik === 'maxIterations') {
        const x = clampIntUi(iv, 1, 120, -1);
        if (x >= 1) inner.maxIterations = x;
      } else if (ik === 'cloudMaxOutputTokens') {
        const x = clampIntUi(iv, 1024, 131072, -1);
        if (x >= 1024) inner.cloudMaxOutputTokens = x;
      } else if (ik === 'num_predict') {
        const x = clampIntUi(iv, 64, 131072, -1);
        if (x >= 64) inner.num_predict = x;
      } else if (ik === 'num_ctx') {
        const x = clampIntUi(iv, 256, 131072, -1);
        if (x >= 256) inner.num_ctx = x;
      }
    }
    if (Object.keys(inner).length) out[key] = inner;
  }
  return out;
}

/**
 * Aplica ajustes desde el playground y persiste en `config/ui-settings.json` (merge al arranque).
 */
export async function applySettingsPanelPatch(body) {
  if (!body || typeof body !== 'object') throw new Error('Cuerpo JSON inválido');
  const b = body;

  if (typeof b.defaultModel === 'string' && b.defaultModel.trim()) {
    config.ollama.defaultModel = b.defaultModel.trim().slice(0, 200);
  }

  if (b.ollamaOptions && typeof b.ollamaOptions === 'object' && !Array.isArray(b.ollamaOptions)) {
    if (!config.ollama.options) config.ollama.options = {};
    const oo = b.ollamaOptions;
    if (oo.temperature != null) config.ollama.options.temperature = clampNumUi(oo.temperature, 0, 2, 0.2);
    if (oo.top_p != null) config.ollama.options.top_p = clampNumUi(oo.top_p, 0, 1, 0.9);
    if (oo.num_ctx != null) config.ollama.options.num_ctx = clampIntUi(oo.num_ctx, 512, 131072, 8192);
    if (oo.num_predict != null) config.ollama.options.num_predict = clampIntUi(oo.num_predict, 64, 131072, 2048);
  }

  if (b.agent && typeof b.agent === 'object' && !Array.isArray(b.agent)) {
    const a = b.agent;
    if (a.maxIterations != null) config.agent.maxIterations = clampIntUi(a.maxIterations, 1, 80, config.agent.maxIterations);
    if (a.maxIterationsConstruction != null) {
      config.agent.maxIterationsConstruction = clampIntUi(a.maxIterationsConstruction, 1, 120, config.agent.maxIterationsConstruction);
    }
    if (a.maxIterationsWithPlanCap != null) {
      config.agent.maxIterationsWithPlanCap = clampIntUi(a.maxIterationsWithPlanCap, 5, 120, config.agent.maxIterationsWithPlanCap);
    }
    if (a.cloudMaxOutputTokens != null) {
      config.agent.cloudMaxOutputTokens = clampIntUi(a.cloudMaxOutputTokens, 1024, 131072, config.agent.cloudMaxOutputTokens);
    }
    if (a.modelRequestTimeoutMs != null) {
      config.agent.modelRequestTimeoutMs = clampIntUi(a.modelRequestTimeoutMs, 10_000, 3_600_000, config.agent.modelRequestTimeoutMs);
    }
    if (a.cloudRequestTimeoutMs != null) {
      config.agent.cloudRequestTimeoutMs = clampIntUi(a.cloudRequestTimeoutMs, 30_000, 3_600_000, config.agent.cloudRequestTimeoutMs);
    }
    if (a.modelRequestRetries != null) {
      config.agent.modelRequestRetries = clampIntUi(a.modelRequestRetries, 0, 8, config.agent.modelRequestRetries);
    }
    if (a.compactionThresholdTokens != null) {
      config.agent.compactionThresholdTokens = clampIntUi(a.compactionThresholdTokens, 1000, 200_000, config.agent.compactionThresholdTokens);
    }
    if (a.compactionKeepRecent != null) {
      config.agent.compactionKeepRecent = clampIntUi(a.compactionKeepRecent, 1, 50, config.agent.compactionKeepRecent);
    }
    if (a.autoCorrectAttempts != null) {
      config.agent.autoCorrectAttempts = clampIntUi(a.autoCorrectAttempts, 0, 8, config.agent.autoCorrectAttempts);
    }
    if (a.shellCommandTimeoutMs != null) {
      config.agent.shellCommandTimeoutMs = clampIntUi(a.shellCommandTimeoutMs, 5000, 600_000, config.agent.shellCommandTimeoutMs);
    }
    if (typeof a.enablePlanning === 'boolean') config.agent.enablePlanning = a.enablePlanning;
    if (typeof a.preferDirectAnswers === 'boolean') config.agent.preferDirectAnswers = a.preferDirectAnswers;
    if (typeof a.nativeToolCalling === 'boolean') config.agent.nativeToolCalling = a.nativeToolCalling;
    if (typeof a.previewChanges === 'boolean') config.agent.previewChanges = a.previewChanges;
    if (a.maxContextDocs != null) config.agent.maxContextDocs = clampIntUi(a.maxContextDocs, 1, 40, config.agent.maxContextDocs);
    if (a.maxContextSnippetChars != null) {
      config.agent.maxContextSnippetChars = clampIntUi(a.maxContextSnippetChars, 200, 32_000, config.agent.maxContextSnippetChars);
    }
    if (a.listDirectoryMaxEntries != null) {
      config.agent.listDirectoryMaxEntries = clampIntUi(a.listDirectoryMaxEntries, 16, 500, config.agent.listDirectoryMaxEntries);
    }
    if (a.readFileTranscriptMaxChars != null) {
      config.agent.readFileTranscriptMaxChars = clampIntUi(a.readFileTranscriptMaxChars, 1000, 200_000, config.agent.readFileTranscriptMaxChars);
    }
    if (a.readFileTranscriptMaxCharsCloudApi != null) {
      config.agent.readFileTranscriptMaxCharsCloudApi = clampIntUi(
        a.readFileTranscriptMaxCharsCloudApi,
        2000,
        250_000,
        config.agent.readFileTranscriptMaxCharsCloudApi
      );
    }
    if (a.doomLoopThreshold != null) config.agent.doomLoopThreshold = clampIntUi(a.doomLoopThreshold, 1, 30, config.agent.doomLoopThreshold);
    if (a.doomLoopAbortThreshold != null) {
      config.agent.doomLoopAbortThreshold = clampIntUi(a.doomLoopAbortThreshold, 1, 40, config.agent.doomLoopAbortThreshold);
    }
    if (a.nativeToolCallingMaxRounds != null) {
      config.agent.nativeToolCallingMaxRounds = clampIntUi(a.nativeToolCallingMaxRounds, 1, 80, config.agent.nativeToolCallingMaxRounds);
    }
    if (a.planToolGuardMinSteps != null) {
      config.agent.planToolGuardMinSteps = clampIntUi(a.planToolGuardMinSteps, 2, 24, config.agent.planToolGuardMinSteps ?? 3);
    }
    if (a.maxIterationsByMode && typeof a.maxIterationsByMode === 'object' && !Array.isArray(a.maxIterationsByMode)) {
      if (!config.agent.maxIterationsByMode) config.agent.maxIterationsByMode = {};
      for (const [mode, val] of Object.entries(a.maxIterationsByMode)) {
        const mk = String(mode ?? '').trim().slice(0, 80);
        if (!mk) continue;
        if (val == null) {
          delete config.agent.maxIterationsByMode[mk];
        } else {
          config.agent.maxIterationsByMode[mk] = clampIntUi(val, 1, 100, config.agent.maxIterationsByMode[mk] ?? 10);
        }
      }
    }
  }

  if (b.modelUiOverrides !== undefined) {
    config.agent.modelUiOverrides = sanitizeModelUiOverrides(b.modelUiOverrides);
  }

  const shellMs = Number(config.agent?.shellCommandTimeoutMs);
  if (Number.isFinite(shellMs) && shellMs > 0) {
    setShellCommandTimeoutMs(shellMs);
  }

  const persist = {
    ollama: {
      defaultModel: config.ollama.defaultModel,
      options: { ...(config.ollama.options ?? {}) }
    },
    agent: {
      maxIterations: config.agent.maxIterations,
      maxIterationsConstruction: config.agent.maxIterationsConstruction,
      maxIterationsWithPlanCap: config.agent.maxIterationsWithPlanCap,
      maxIterationsByMode: { ...(config.agent.maxIterationsByMode ?? {}) },
      cloudMaxOutputTokens: config.agent.cloudMaxOutputTokens,
      modelRequestTimeoutMs: config.agent.modelRequestTimeoutMs,
      cloudRequestTimeoutMs: config.agent.cloudRequestTimeoutMs,
      modelRequestRetries: config.agent.modelRequestRetries,
      compactionThresholdTokens: config.agent.compactionThresholdTokens,
      compactionKeepRecent: config.agent.compactionKeepRecent,
      autoCorrectAttempts: config.agent.autoCorrectAttempts,
      shellCommandTimeoutMs: config.agent.shellCommandTimeoutMs,
      enablePlanning: !!config.agent.enablePlanning,
      preferDirectAnswers: !!config.agent.preferDirectAnswers,
      nativeToolCalling: !!config.agent.nativeToolCalling,
      previewChanges: !!config.agent.previewChanges,
      maxContextDocs: config.agent.maxContextDocs,
      maxContextSnippetChars: config.agent.maxContextSnippetChars,
      listDirectoryMaxEntries: config.agent.listDirectoryMaxEntries,
      readFileTranscriptMaxChars: config.agent.readFileTranscriptMaxChars,
      readFileTranscriptMaxCharsCloudApi: config.agent.readFileTranscriptMaxCharsCloudApi,
      doomLoopThreshold: config.agent.doomLoopThreshold,
      doomLoopAbortThreshold: config.agent.doomLoopAbortThreshold,
      nativeToolCallingMaxRounds: config.agent.nativeToolCallingMaxRounds,
      planToolGuardMinSteps: config.agent.planToolGuardMinSteps ?? 3,
      modelUiOverrides: { ...(config.agent.modelUiOverrides ?? {}) }
    }
  };
  await writeText(UI_SETTINGS_FILE, `${JSON.stringify(persist, null, 2)}\n`);
  await appendLog(logFilePath, { action: 'uiSettingsSaved', path: 'config/ui-settings.json' });
}

/** Nombres de herramientas del runtime (mantener alineado con executeTool y server.js /v1/capabilities). */
export const AGENT_RUNTIME_TOOL_NAMES = [
  'readFile', 'listDirectory', 'searchCode', 'searchProjectContext', 'searchCodebase', 'rebuildSemanticIndex',
  'rebuildExternalDocsIndex', 'searchExternalDocs',
  'lspDefinition', 'lspReferences', 'lspWorkspaceSymbol',
  'getProjectProfile', 'createProjectPlan',
  'createProjectScaffold', 'validateProject', 'saveRemoteAccessConfig', 'runRemoteReadOnly', 'runRemoteCommand', 'runRemoteCopy',
  'runCommand', 'fetchUrl', 'webSearch', 'writeFile', 'gitStatus', 'gitDiff', 'gitLog', 'gitAdd', 'gitCommit',
  'memoryStore', 'memoryRecall', 'memoryForget', 'learningStore', 'learningSearch', 'readPdf', 'initProjectContext', 'readLints',
  'scanHeaders', 'scanCookies', 'scanSSL', 'scanCORS', 'scanDNS', 'scanTech', 'scanDirectories', 'crawlSite',
  'scanForms', 'scanXSS', 'scanSQLi', 'scanOpenRedirect', 'scanPorts', 'securityScan', 'scanWithZAP', 'deepEndpointScan',
  'analyzeSourceSecurity', 'findDatabaseConfigs', 'findDBEndpoints', 'findHardcodedSecrets', 'findInsecureFunctions',
  'findSQLInjectionPatterns', 'findXSSPatterns', 'findAuthIssues', 'createAuthSession', 'authenticatedRequest',
  'authenticatedScan', 'checkAuthStatus', 'destroySession', 'listAuthSessions',
  'subagentCreate', 'subagentExecute', 'subagentList', 'subagentKill',
  'getAgentCapabilities',
  'listMcpTools', 'mcpInvoke',
  'saveWorkspaceMcpCredentials', 'getWorkspaceMcpCredentialsStatus',
  'restartLocalServer'
];

function buildAgentCapabilitiesPayload(detail = 'standard') {
  const d = String(detail || 'standard').toLowerCase() === 'full' ? 'full' : 'standard';
  const snap = getAgentConfig();
  const allowFull = Array.isArray(config.commands?.allowList) ? config.commands.allowList : [];
  const blockFull = Array.isArray(config.commands?.blockList) ? config.commands.blockList : [];
  const cmdExamples = config.commands?.exampleCommands ?? [];
  const shellLines = config.commands?.shellGuidanceLines ?? [];
  const perm = config.permissions ?? {};
  const nmapPath = resolveNmapExecutable();
  const tools = AGENT_RUNTIME_TOOL_NAMES.map((name) => ({
    name,
    permission: perm[name] ?? 'allow'
  }));
  return {
    kind: 'agent-capabilities-snapshot',
    version: 1,
    detail: d,
    workspaceRoot: snap.workspaceRoot,
    defaultModel: snap.defaultModel,
    modes: snap.modes,
    projectProfiles: snap.projectProfiles,
    tools,
    agentRuntime: {
      preferDirectAnswers: config.agent.preferDirectAnswers === true,
      enablePlanning: config.agent.enablePlanning !== false
    },
    remote: snap.remote,
    commands: {
      allowList: d === 'full' ? allowFull : allowFull.slice(0, 50),
      allowListTruncated: d !== 'full' && allowFull.length > 50,
      allowListTotal: allowFull.length,
      blockList: d === 'full' ? blockFull : blockFull.slice(0, 40),
      blockListTruncated: d !== 'full' && blockFull.length > 40,
      blockListTotal: blockFull.length,
      exampleCommandsPreview: d === 'full' ? cmdExamples : cmdExamples.slice(0, 20),
      shellGuidanceLines: shellLines
    },
    extensionPoints: {
      executeToolSwitch: 'ai-agent/agent.js → executeTool() y toolLabel()',
      serverCapabilities: 'ai-agent/server.js → GET /v1/capabilities (tools)',
      policyConfig: 'ai-agent/config/default.json → permissions, commands, modes',
      playgroundModes: 'ai-agent/public/playground.html → selector de modo'
    },
    hostIntegrations: {
      nmap: {
        installed: Boolean(nmapPath),
        executable: nmapPath,
        scanPorts: 'La herramienta scanPorts() usa Nmap (-oG) cuando encuentra el binario; si no, sondas TCP con Node.'
      }
    },
    semanticIndex: getSemanticIndexStatus(config.agent),
    remoteCodeSearch: {
      enabled: config.agent?.remoteCodeSearch?.enabled === true,
      githubTokenPresent: hasGithubTokenConfigured(),
      githubRepoConfigured: Boolean(
        typeof config.github?.repo === 'string' && config.github.repo.includes('/')
      )
    },
    lsp: {
      defaultServer: config.agent?.lspDefaultServer ?? 'typescript',
      toolTimeoutMs: config.agent?.lspToolTimeoutMs ?? null,
      configuredServers: (() => {
        const m = config.ide?.lspServers;
        if (!m || typeof m !== 'object') return [];
        return Object.keys(m).filter((k) => typeof m[k]?.command === 'string');
      })()
    },
    mcp: getMcpCapabilitiesSlice(config.mcp, workspaceRoot, agentRoot),
    externalDocsRag: getExternalDocsStatus(config, agentRoot, workspaceRoot),
    workflowSelfExtend: [
      '1) getAgentCapabilities({detail:"standard"}) — inventario de tools y políticas.',
      '2) readFile de archivos del propio agente bajo el workspace (p. ej. ai-agent/agent.js, config/default.json).',
      '3) writeFile con cambios mínimos y revisables; evita refactors masivos.',
      '4) runCommand solo si el prefijo está en allowList (p. ej. npm test).',
      '5) MCP: listMcpTools / mcpInvoke con allowlist por servidor (config.mcp + mcp.json del workspace); no se loguean valores de env sensibles. Credenciales por workspace: saveWorkspaceMcpCredentials({serverId,env,disabled?}) o panel «MCP credenciales» en playground + POST /v1/config/mcp-workspace.',
      '6) Tras tocar agent.js o server.js: en localhost (127.0.0.1) puedes usar restartLocalServer({exitDelayMs?}); si escucha en 0.0.0.0 o allowLocalServerRestart=false, indica reinicio manual al usuario.',
      '7) Documentación externa indexada: con externalDocsRag.enabled y agent.semanticIndex.enabled, rebuildExternalDocsIndex() y luego searchExternalDocs({query}) para no reinyectar HTML gigante en cada prompt; claves SerpAPI/Google/Bing en config.webSearch para webSearch enriquecido.'
    ]
  };
}

export async function getAgentCapabilitiesTool(args = {}) {
  const detail = args.detail ?? args.level ?? 'standard';
  await appendLog(logFilePath, { action: 'getAgentCapabilities', detail: String(detail).slice(0, 24) });
  return buildAgentCapabilitiesPayload(detail);
}

export async function updateApiKeys(keys) {
  if (!config.apiKeys) config.apiKeys = {};
  if (keys.openai !== undefined) config.apiKeys.openai = keys.openai;
  if (keys.anthropic !== undefined) config.apiKeys.anthropic = keys.anthropic;
  if (keys.google !== undefined) config.apiKeys.google = keys.google;
  if (keys.deepseek !== undefined) config.apiKeys.deepseek = keys.deepseek;
  mergeApiKeysFromEnv();
  /** Secrets: solo remote.local.json (gitignored); nunca plaintext en default.json */
  const secretsPath = path.join(configDir, 'remote.local.json');
  let persistOk = true;
  try {
    let local = {};
    try {
      local = JSON.parse(await readText(secretsPath));
    } catch { /* nuevo o inválido */ }
    if (!local.apiKeys || typeof local.apiKeys !== 'object') local.apiKeys = {};
    const fields = API_KEY_FIELDS;
    for (const f of fields) {
      if (keys[f] !== undefined) local.apiKeys[f] = keys[f];
    }
    await writeText(secretsPath, `${JSON.stringify(local, null, 2)}\n`);
  } catch (e) {
    persistOk = false;
    await appendLog(logFilePath, { action: 'updateApiKeysPersistError', error: String(e?.message || e).slice(0, 240) });
  }
  return { ok: true, persisted: persistOk };
}

/**
 * Aplica objeto apiKeys (p. ej. desde remote.local.json) sobre config en memoria.
 * Exportado para sincronización explícita desde server.js ante discrepancias.
 */
export function hydrateApiKeysFromRemoteLocalJsonObject(apiKeysObj) {
  if (!apiKeysObj || typeof apiKeysObj !== 'object') {
    mergeApiKeysFromEnv();
    return;
  }
  if (!config.apiKeys) config.apiKeys = {};
  for (const f of API_KEY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(apiKeysObj, f)) {
      const v = apiKeysObj[f];
      config.apiKeys[f] = v == null ? '' : String(v).trim();
    }
  }
  mergeApiKeysFromEnv();
}

/**
 * Re-lee apiKeys desde config/remote.local.json sobre el proceso actual.
 */
export async function refreshApiKeysFromDisk() {
  const secretsPath = path.join(configDir, 'remote.local.json');
  try {
    const raw = await readText(secretsPath);
    const j = JSON.parse(raw);
    hydrateApiKeysFromRemoteLocalJsonObject(j?.apiKeys ?? {});
    if (j.remote && typeof j.remote === 'object') {
      config.remote = {
        ...(config.remote ?? {}),
        ...j.remote,
        auth: { ...(config.remote?.auth ?? {}), ...(j.remote.auth ?? {}) }
      };
    }
  } catch {
    mergeApiKeysFromEnv();
  }
}

/**
 * Consulta el saldo de cuenta DeepSeek (`GET https://api.deepseek.com/user/balance`).
 * Usa la misma `apiKeys.deepseek` que el resto del agente; no expone la clave.
 * @returns {Promise<{ok:true,is_available:boolean,balance_infos:{currency:string,total_balance:string,granted_balance:string,topped_up_balance:string}[]}|{ok:false,code:string,message:string,status?:number}>}
 */
export async function fetchDeepSeekUserBalance() {
  await refreshApiKeysFromDisk();
  const key = String(config.apiKeys?.deepseek ?? '').trim();
  if (!key) {
    return { ok: false, code: 'no_key', message: 'DeepSeek API key no configurada' };
  }
  const ac = new AbortController();
  const tid = setTimeout(() => ac.abort(), 15000);
  try {
    const res = await fetch('https://api.deepseek.com/user/balance', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json'
      },
      signal: ac.signal
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (!res.ok) {
      const msg =
        (body && (body.error?.message || body.message)) || text.slice(0, 320) || `HTTP ${res.status}`;
      return { ok: false, code: 'http_error', status: res.status, message: String(msg) };
    }
    const infos = Array.isArray(body?.balance_infos) ? body.balance_infos : [];
    return {
      ok: true,
      is_available: !!body?.is_available,
      balance_infos: infos.map((b) => ({
        currency: String(b?.currency ?? ''),
        total_balance: String(b?.total_balance ?? ''),
        granted_balance: String(b?.granted_balance ?? ''),
        topped_up_balance: String(b?.topped_up_balance ?? '')
      }))
    };
  } catch (e) {
    const aborted = e?.name === 'AbortError';
    return {
      ok: false,
      code: aborted ? 'timeout' : 'network',
      message: e instanceof Error ? e.message : String(e)
    };
  } finally {
    clearTimeout(tid);
  }
}
// The model produces a structured JSON plan before executing any tools.
// This drives the Work Plan Bar dynamically and primes the execution transcript.

const PLANNING_PROMPT = `Eres un planificador de tareas de IA. Tu único trabajo es analizar la tarea del usuario y producir un plan de ejecución paso a paso ANTES de empezar.

REGLAS:
1. NO ejecutes ninguna herramienta todavía.
2. Responde SOLO con un JSON válido, sin bloque de código markdown.
3. El JSON debe tener exactamente esta forma:
{"analysis":"breve análisis de lo que se pide (1-2 frases)","complexity":"simple|medium|complex","risks":["riesgo 1","riesgo 2"],"steps":[{"id":1,"label":"descripción concisa del paso","tool":"writeFile|readFile|getAgentCapabilities|readLints|fetchUrl|webSearch|searchExternalDocs|rebuildExternalDocsIndex|runCommand|null","why":"justificación breve"}],"estimatedFiles":["archivo1.html","archivo2.css"]}

Hasta 15 pasos como máximo absoluto (estilo VS Code / Copilot: usa solo los que la tarea requiera; tareas simples pueden tener 3–5 pasos). Agrupa lecturas o análisis relacionados en un mismo paso cuando no pierdas claridad: cada paso del plan suele consumir al menos una iteración del agente. Sé concreto y accionable.`;

async function generatePlan(task, model, systemPrompt) {
  const isCloudModel = typeof model === 'string' && model.includes(':cloud');
  const planSystemPrompt = isCloudModel
    ? `${systemPrompt}\n\n${PLANNING_PROMPT}`
    : `Eres un asistente de planificación. Analiza la tarea y genera un plan.\n\n${PLANNING_PROMPT}`;
  const taskSlice = isCloudModel ? 3000 : 2000;
  const raw = await callOllama([{ role: 'user', content: `Tarea a planificar:\n${task.slice(0, taskSlice)}` }], model, planSystemPrompt);
  try {
    // El modelo a veces envuelve en ```json ... ```, limpiar
    const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const plan = JSON.parse(jsonStr);
    if (!Array.isArray(plan.steps) || plan.steps.length === 0) throw new Error('no steps');
    return plan;
  } catch {
    return null; // Si falla el parsing, continuar sin plan
  }
}

// ─────────────────────────────────────────────────────────────────────────────

function buildRepoContextSection(task) {
  const maxDocs = config.agent.maxContextDocs ?? 3;
  const maxChars = config.agent.maxContextSnippetChars ?? 2000;
  const ragSnippetChars = Math.min(
    12_000,
    Math.max(200, Number(config.agent.ragSearchSnippetChars ?? maxChars))
  );
  const ragContext = searchContext(task, maxDocs, { maxSnippetChars: ragSnippetChars });
  if (ragContext.length === 0) {
    return '';
  }

  return `\n\nContexto breve del repositorio:\n${ragContext
    .map((doc) => {
      const relativePath = path.relative(workspaceRoot, doc.path) || doc.path;
      return `// ${relativePath}\n${doc.snippet.slice(0, maxChars)}`;
    })
    .join('\n---\n')}`;
}

function isSmallModel(model) {
  const patterns = config.ollama.smallModelPatterns ?? ['1.5b', '2b', '3b', '4b'];
  const lower = (model ?? '').toLowerCase();
  return patterns.some(p => lower.includes(p));
}

function buildCompactModelInstructions(mode, systemPrompt, task, opts = {}) {
  const base = systemPrompt ?? getModePrompt(mode);
  // Detect creation vs analysis vs general — minimal rules
  const isCreation = /\bcrea\b|\bgenera\b|\bconstruye\b|\bescribe?\s+(?:un|el)/i.test(task)
    && /\.html|\.css|\.js|archivo|carpeta|proyecto/i.test(task);
  const rules = isCreation
    ? 'Crea archivos con writeFile(path,content). Contenido COMPLETO, no abreviado. Tras el último archivo pon done=true y en `final` incluye ## Resumen con viñetas (qué archivos creaste y qué hace el proyecto).'
    : 'Responde en español. Usa herramientas si es necesario, si no pon tool=null, done=true, final=respuesta. Al cerrar con done=true, empieza `final` con ## Resumen (3-6 viñetas: acciones, archivos/herramientas clave, resultado).';
  const localHint =
    ' Tienes acceso al workspace vía readFile/writeFile/runCommand; no digas que no puedes acceder al disco. Droplet: saveRemoteAccessConfig({remote}), runRemoteReadOnly({command}), runRemoteCommand({command}), runRemoteCopy({direction,localPath,remotePath}) cuando remote esté configurado; runCommand admite prefijos ssh/scp/sftp si están en allowList.';
  const native = opts?.nativeToolCalling === true;
  const tail = native
    ? `\n[MODO FUNCTION CALLING] Usa execute_agent_tool({toolName, arguments}) o finish_task({finalMessage}). No uses el JSON legacy thought/tool/args.${buildRunCommandShellGuidance()}`
    : `\nResponde SOLO JSON: {"thought":"...","tool":"nombre"|null,"args":{},"done":true|false,"final":"..."}${buildRunCommandShellGuidance()}`;
  return `${base}\n${rules}${localHint}\nHerramientas: readFile(path), listDirectory(path?), writeFile(path,content), runCommand(command,cwd), saveRemoteAccessConfig(remote), runRemoteReadOnly({command}), runRemoteCommand({command}), runRemoteCopy({direction,localPath,remotePath}), fetchUrl(url), webSearch(query), searchExternalDocs(query,topK?), rebuildExternalDocsIndex(), getAgentCapabilities({detail}), readLints({paths?,path?}), memoryStore(key,value,tags?), memoryRecall(query), learningStore({text|summary, tags?, kind?, importance?}), learningSearch({query, topK?}), securityScan(url,{scope:"quick"|"standard"|"full"}), scanHeaders(url), scanSSL(hostname), scanPorts(hostname), analyzeSourceSecurity(path?), findDatabaseConfigs(path?), findDBEndpoints(path?), findHardcodedSecrets(path?), createAuthSession(loginUrl,credentials), authenticatedScan(sessionId,url,{scope?}), checkAuthStatus(sessionId), restartLocalServer({exitDelayMs?}).${tail}`;
}

function buildModelInstructions(mode, systemPrompt, task, opts = {}) {
  const hasWebContent = task.includes('[Contenido real extraído de');
  const wantsMoreHttpInteractions =
    /\bpost\b|\bregistr(ar|arte|amos)?\b|\bcrear\s+cuenta\b|\busuario\s+de\s+prueba\b|\bsign\s*[- ]?up\b|\bend\s*points?\b|\bapi\b[^\n]{0,50}públic/i.test(task);

  // Detecta creación de archivos/proyectos (no debe confundirse con análisis)
  const hasCreationRequest = /\bcrea\b|\bcrea(?:r|ndo)?\b|genera(?:r|ndo)?|construye|construye?|escribe?\s+(?:un|el|una|los|las)\s+(?:archivo|web|página|proyecto|sitio|landing|app)|nueva\s+carpeta|nuevo\s+proyecto|nueva\s+web|crea\s+(?:una?|el|los)\s+/i.test(task)
    && /carpeta|directorio|archivo|\.html|\.css|\.js|proyecto|web|sitio|landing|app/i.test(task);

  // Solo es análisis si NO hay intención de crear archivos
  const hasAnalysisRequest = !hasCreationRequest && /analiz|\bresume?\b|\bcompara\b|\bexplica\b|\bdescribe\b|detalla|\blista\b|\bmuestra\b|\bdame\b|\bcuáles\b|\bqué\s+es\b/i.test(task);

  let responseRules;

  if (hasCreationRequest) {
    // Prompt específico para creación/construcción de proyectos
    const pathMatch = task.match(/[a-zA-Z]:\\[^\n"']+|\/(?:home|Users|var|opt|srv)[^\n"']+/);
    const targetPath = pathMatch ? pathMatch[0] : null;
    responseRules = [
      'Tu tarea es CREAR ARCHIVOS. Usa la herramienta writeFile para cada archivo del proyecto.',
      targetPath
        ? `Escribe los archivos EN LA RUTA EXACTA especificada: ${targetPath}. Concatena el nombre de archivo al final de la ruta.`
        : 'Escribe los archivos en la ruta exacta que el usuario especificó.',
      'Estrategia: un writeFile por archivo. Tras escribir el último archivo, pon done=true; en `final` incluye primero ## Resumen (viñetas: archivos creados o modificados, propósito, cómo probarlo) y luego detalle si hace falta.',
      'El contenido de cada archivo debe estar COMPLETO (no abreviado, no "... resto del código ..."). HTML completo, CSS completo, JS completo.',
      'Si la URL de referencia dio error 404, crea igual el proyecto siguiendo los mejores estándares web.',
      'Si el sitio tiene interactividad o lógica JavaScript, DEBES crear también el archivo app.js (o el nombre apropiado) con el código completo ANTES de marcar done=true.',
      'No digas "no puedo" ni des solo texto — escribe los archivos reales.'
    ].join(' ');
  } else if (hasWebContent && wantsMoreHttpInteractions) {
    responseRules = [
      'El HTML de la URL principal YA está cargado arriba: NO repitas GET a esa misma URL.',
      'Usa herramienta fetchUrl sólo contra rutas NUEVAS (p. ej. registro/signup encontrado en enlaces). Admite POST: args opcionales method, body, contentType (un intento benigno máximo donde aplique).',
      'Si el flujo tiene CAPTCHA, OTP fuerte de email/SMS sin API de prueba, indícalo y termina sin insistir.',
      'Responde en español con una respuesta DETALLADA.',
      'Usa Markdown: ## para secciones principales, **negrita** para puntos clave.',
      'Termina con ## 💡 Conclusión con un resumen breve.'
    ].join(' ');
  } else if (hasWebContent || hasAnalysisRequest) {
    responseRules = [
      hasWebContent
        ? 'El contenido de la web YA está inyectado arriba. NO uses fetchUrl ni ninguna herramienta adicional. Responde DIRECTAMENTE: tool=null, done=true, final=respuesta completa.'
        : 'Si el usuario pide consultar una web o URL, usa fetchUrl con la URL completa incluyendo https://',
      'Responde en español con una respuesta DETALLADA y COMPLETA de mínimo 400 palabras.',
      'Usa Markdown: ## para secciones principales, **negrita** para puntos clave.',
      'Añade íconos Unicode al inicio de cada sección (ej: 🌐 🔒 ⚡ 📊 ✅ ❌ 💡 🛡️ 🚀 🔹).',
      'Si hay datos comparables, usa una tabla Markdown con cabeceras | Col | Col |.',
      'Empieza la respuesta con ## Resumen (4-8 viñetas con hallazgos clave) y termina con ## 💡 Conclusión (2-3 frases ejecutivas).',
      'No inventes datos que no estén en el contenido proporcionado.'
    ].join(' ');
  } else {
    const learningRules = mode === 'agent-learning' ? [
      'MODO AUTOAPRENDIZAJE (meta): ante una capacidad ausente o error "Unsupported tool", primero getAgentCapabilities({detail:"standard"}) o detail:"full"; luego readFile de ai-agent/agent.js, ai-agent/server.js o ai-agent/config/default.json según extensionPoints del snapshot; después writeFile con parches pequeños. No inventes APIs nuevas sin cablearlas en executeTool y permisos.'
    ] : [];
    responseRules = [
      'Responde en español de forma clara y útil.',
      'Usa Markdown cuando mejore la legibilidad (listas, negrita, bloques de código).',
      'Cuando cierres con done=true, el campo `final` DEBE empezar con una sección `## Resumen` (viñetas) con lo hecho, herramientas o archivos relevantes y el resultado; después el detalle.',
      'NO digas que careces de acceso al PC, terminal o disco: este agente SÍ ejecuta readFile, writeFile, searchCode, searchCodebase y runCommand sobre el workspace configurado (el usuario aprueba write/run si aplica). Para un servidor remoto (droplet/VPS) configurado en remote: usa runRemoteReadOnly / runRemoteCommand / runRemoteCopy o saveRemoteAccessConfig; no digas que falta ssh en allowList sin haber llamado a getAgentCapabilities.',
      ...learningRules,
      'Si la tarea es sencilla, responde directo con tool=null, done=true y final completo.',
      'Si necesitas modificar archivos existentes, léelos primero con readFile.',
      'readFile(path) lee el archivo completo en disco; en el transcript del agente el contenido se acota (p. ej. ~20k caracteres). Si no ves el final del archivo, usa searchCodebase (RAG + grep + embeddings opcionales + GitHub Code Search si está configurado en config), o searchCode / searchProjectContext para acotar antes de editar.',
      'Archivos grandes: si writeFile sería enorme en una sola respuesta JSON, divide en módulos más pequeños o varias llamadas writeFile secuenciales (cada una con contenido completo pero acotado).',
      'Si el usuario pide consultar una web o URL, usa fetchUrl con la URL completa incluyendo https://',
      'MCP: el playground puede enviar restricciones por sesión (servidores permitidos, solo lectura). Si listMcpTools devuelve pocos servidores, el usuario limitó el trust en la pestaña MCP. Credenciales WhatsApp (Cloud): saveWorkspaceMcpCredentials({serverId:"whatsapp-cloud",env:{WA_ACCESS_TOKEN,WA_PHONE_NUMBER_ID},disabled:false}) escribe/merge en mcp.json del workspace; getWorkspaceMcpCredentialsStatus solo muestra máscaras (sin secretos).',
      'Aprendizaje episódico (workspace): learningStore({text o summary, tags?, kind?, importance?}) guarda lecciones y preferencias; learningSearch({query, topK?}) recupera situaciones similares antes de repetir errores. memoryStore/memoryRecall siguen para hechos cortos clave-valor.',
    'Subagentes (opcional): subagentCreate({name,role,instructions}) registra un especialista; subagentExecute({name|id,task,...}) lanza un runAgentTask hijo acotado (mismas herramientas salvo permisos). subagentList / subagentKill gestionan el ciclo de vida. No anides subagentes: por defecto maxDepth=1 (el hijo no puede crear más hijos).'
    ].join(' ');
  }

  const native = opts?.nativeToolCalling === true;
  const toolsLine =
    'readFile(path), listDirectory(path?), writeFile(path,content), searchCode(query), runCommand(command,cwd), searchProjectContext(query), searchCodebase(query,topK?), rebuildSemanticIndex(), rebuildExternalDocsIndex(), searchExternalDocs(query,topK?), lspDefinition(path,line?,character?,server?), lspReferences(path,line?,character?,server?), lspWorkspaceSymbol(query,server?), saveRemoteAccessConfig(remote), runRemoteReadOnly({command}), runRemoteCommand({command}), runRemoteCopy({direction,localPath,remotePath}), fetchUrl(url opcional objeto {method,body,contentType,headers}), webSearch(query), getAgentCapabilities({detail}), listMcpTools({refresh?,serverId?}), mcpInvoke({serverId,tool,arguments}), saveWorkspaceMcpCredentials({serverId,env,disabled?}), getWorkspaceMcpCredentialsStatus({serverId?}), restartLocalServer({exitDelayMs?}), gitStatus(), gitDiff(file?), gitLog(n?), gitAdd(files), gitCommit(message), memoryStore(key,value,tags?), memoryRecall(query), memoryForget(idOrKey), learningStore({text|summary, tags?, kind?, importance?}), learningSearch({query, topK?}), readPdf(path), initProjectContext(), readLints({paths?,path?}), scanHeaders(url), scanCookies(url), scanSSL(hostname,port?), scanCORS(url), scanDNS(hostname), scanTech(url), scanDirectories(url), crawlSite(url,options?), scanForms(url), scanXSS(url,params?), scanSQLi(url,params?), scanOpenRedirect(url), scanPorts(hostname,ports?), securityScan(url,{scope:"quick"|"standard"|"full"}), scanWithZAP(url,{zapUrl?,apiKey?,scanType?}), deepEndpointScan(url), analyzeSourceSecurity(path?), findDatabaseConfigs(path?), findDBEndpoints(path?), findHardcodedSecrets(path?), findInsecureFunctions(path?), findSQLInjectionPatterns(path?), findXSSPatterns(path?), findAuthIssues(path?), createAuthSession(loginUrl,credentials,options?), authenticatedRequest(sessionId,url,options?), authenticatedScan(sessionId,url,{scope?}), checkAuthStatus(sessionId), destroySession(sessionId), listAuthSessions(), subagentCreate({name,role,instructions,id?}), subagentExecute({name|id,task,mode?,model?,maxIterations?}), subagentList(), subagentKill({name|id})';
  const tail = native
    ? `\n[MODO FUNCTION CALLING — DeepSeek/OpenAI] Usa las funciones del proveedor: execute_agent_tool({ toolName, arguments }) o finish_task({ finalMessage }). No escribas bloques \\\`\\\`\\\`json\\\`\\\`\\\` con thought/tool/args. Para cerrar la tarea usa finish_task con Markdown completo (empieza con ## Resumen).${buildRunCommandShellGuidance()}${buildRepoContextSection(task)}`
    : `\nResponde SOLO con un bloque \`\`\`json\`\`\` exactamente asi: {\"thought\":\"...\",\"tool\":\"writeFile\"|null,\"args\":{},\"done\":true|false,\"final\":\"...\"}. Si escribes un archivo PON el contenido COMPLETO en args.content. Si no necesitas herramienta: tool=null, done=true, final=respuesta completa en Markdown.${buildRunCommandShellGuidance()}${buildRepoContextSection(task)}`;
  return `${systemPrompt ?? getModePrompt(mode)}\n\n${responseRules}\nHerramientas disponibles: ${toolsLine}.${tail}`;
}

/**
 * Peticiones que implican leer/escribir en el workspace local: no deben ir por
 * runDirectAnswerTask (sin JSON de herramientas), o el modelo niega acceso como si fuera chat web.
 */
function heuristicNeedsFilesystemTools(text) {
  const s = String(text || '').toLowerCase();
  if (!s.trim()) return false;
  if (/[a-z]:\\[^\n]+|[a-z]:\/[^\n]+/i.test(s)) return true;
  if (/\bps\s+[a-z]:\\/i.test(s)) return true;
  if (/\\users\\|\/users\/|onedrive|escritorio|\\proyecto|\/proyecto/.test(s)) return true;
  if (/repositorio\s+local|archivos?\s+del\s+proyecto|código\s+en\s+disco|carpeta\s+del\s+proyecto/.test(s)) return true;
  if (/dentro\s+del\s+repositorio|en\s+el\s+repositorio|en\s+este\s+repo/.test(s)) return true;
  if (/writefile|readfile|searchcode|searchcodebase|rebuildsemanticindex|lspdefinition|lspreferences|lspworkspacesymbol|runcommand|mcpinvoke|listmcptools|\bmcp\b/.test(s)) return true;
  if (/\.md\s+en|archivo\s+\.md|informe.*\.md|markdown\s+en/.test(s)) return true;
  if (/\banaliza\b[^\n]{0,120}\b(ruta|carpeta|directorio|proyecto|repositorio|workspace|archivo|código)\b/.test(s)) return true;
  if (/\brevisa\b[^\n]{0,120}\b(ruta|carpeta|directorio|proyecto|repositorio)\b/.test(s)) return true;
  if (/\binforme\b[^\n]{0,80}\b(md|markdown|archivo)\b/.test(s)) return true;
  if (/\bdroplet\b|\bvps\b|digitalocean|runremote|saveremote|sshhostalias/.test(s)) return true;
  if (/\b(implementa|implementar|implementaci[oó]n)\b[^\n]{0,160}\b(fase\s*\d+|ahora mismo|ya mismo|en el repo|en disco|workspace)\b/i.test(s)) {
    return true;
  }
  if (/\b(fase\s*\d+)\b[^\n]{0,120}\b(implementa|implementar|aplica|añade|agrega|caching|rate\s*limit|cluster)\b/i.test(s)) {
    return true;
  }
  if (
    /\b(accede|acceder|conecta|conectarte|conéctate|entra|ssh)\b[^\n]{0,100}\b(droplet|servidor|vps|host)\b/.test(s)
  ) {
    return true;
  }
  if (
    /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(s) &&
    /(ssh|scp|sftp|droplet|servidor|vps|root@|contraseñ|password|clave\s+pem|privatekey)/.test(s)
  ) {
    return true;
  }
  return false;
}

/**
 * Integraciones MCP / Telegram / WhatsApp: prompts cortos no deben ir a respuesta directa
 * sin bucle de herramientas (el modelo negaría invocar mcpInvoke o listMcpTools).
 */
function heuristicNeedsMcpOrIntegration(text) {
  const s = String(text || '').toLowerCase();
  if (!s.trim()) return false;
  if (
    /\btelegram\b|@rt_|whatsapp|mcpinvoke|listmcptools|\bmcp\.json\b|servidor\s+mcp|credenciales?\s+mcp/.test(s)
  ) {
    return true;
  }
  if (/último\s+mensaje|ultimo\s+mensaje|mensajes?\s+del\s+canal|canal\s+de\s+telegram/.test(s)) {
    return true;
  }
  if (/\bmcp\b/.test(s) && /\b(telegram|error|fallo|falla|conectar|no\s+funciona|invocar|herramienta)\b/.test(s)) {
    return true;
  }
  return false;
}

/** Marca que el usuario confirmó en el playground: fuerza bucle con herramientas y dispara episodio de aprendizaje. */
export const TOOL_MODE_CONFIRM_MARKER =
  '[Prioridad del usuario: ejecutar con herramientas del agente — readFile, writeFile, runCommand.]';

const TOOL_MODE_CONFIRM_PREFIX = '[Prioridad del usuario: ejecutar con herramientas del agente';

function taskHasToolModeConfirmMarker(task) {
  return String(task || '').includes(TOOL_MODE_CONFIRM_PREFIX);
}

function techThreadContextBlob(task, history) {
  const h = Array.isArray(history) ? history : [];
  return `${String(task || '')}\n${h.slice(-14).map((m) => String(m.content || '')).join('\n')}`.toLowerCase();
}

function deriveToolActivationKeywordsFromContext(task, history) {
  const stop = new Set([
    'que', 'para', 'con', 'una', 'this', 'that', 'with', 'from', 'your', 'los', 'las', 'del', 'por', 'esta',
    'como', 'cuando', 'sobre', 'haber', 'todo', 'todos', 'solo', 'cada', 'mismo', 'esta', 'este', 'estos',
    'user', 'assistant', 'null', 'true', 'false'
  ]);
  const raw = [String(task || ''), ...(Array.isArray(history) ? history.slice(-6) : []).map((m) => String(m.content || ''))].join(' ');
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúñü\-_.\/]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !stop.has(w));
  const uniq = [...new Set(words)];
  const out = [];
  for (const w of uniq) {
    if (/^[a-z0-9][\w.-]*$/.test(w) || w.includes('/') || w.includes('.')) out.push(w);
    if (out.length >= 10) break;
  }
  const extra = [];
  if (/subagent|plan|fase|implement|archivo|c[oó]digo|config|agent\.js|ai-agent|tests?|refactor/i.test(raw)) {
    extra.push('writeFile', 'readFile', 'getAgentCapabilities');
  }
  return [...new Set([...extra, ...out])].slice(0, 12);
}

function shouldOfferToolModeConfirmation(task, history, subagentDepth) {
  if (subagentDepth > 0) return false;
  if (config.agent?.toolModeConfirm?.enabled === false) return false;
  if (!config.agent.preferDirectAnswers) return false;
  const blob = techThreadContextBlob(task, history);
  if (blob.length < 50) return false;
  if (taskHasToolModeConfirmMarker(task)) return false;
  const tech =
    /\[plan generado\]|plan de trabajo|plan de subagent|ai-agent|agent\.js|workspace|repositorio|subagent|subagente|fase\s+\d|cerrar fase|writefile|readfile|herramientas del agente|config\/default|execute_tool|runcommand|pull request|commit\b|npm test|eslint/i.test(
      blob
    );
  if (!tech) return false;
  return shouldUseDirectAnswer(task, history);
}

async function maybeRecordToolModeConfirmLearning(task, history) {
  if (!taskHasToolModeConfirmMarker(task)) return;
  if (!isAgentLearningEnabled(config) || config.agent?.toolModeConfirm?.learnOnConfirm === false) return;
  const marker = TOOL_MODE_CONFIRM_MARKER;
  const base = String(task).split(marker)[0].trim();
  if (base.length < 12) return;
  const kws = deriveToolActivationKeywordsFromContext(base, history);
  try {
    await appendLearningEpisode(
      {
        text: `[ROUTING: AGENT_LOOP]\nUsuario confirmó ejecución con herramientas (playground). Palabras clave: ${kws.join(', ')}\n---\n${base.slice(0, 3500)}`,
        tags: ['forceAgentLoop', 'tool_mode_confirm'],
        kind: 'routing',
        importance: 7,
        source: 'tool_mode_confirm'
      },
      config
    );
    await appendLog(logFilePath, {
      action: 'toolModeConfirmLearning',
      keywords: kws.slice(0, 12),
      baseLen: base.length
    }).catch(() => {});
  } catch {
    /* no bloquear */
  }
}

/**
 * Respuestas cortas de continuación ("sí hazlo", "ok adelante") tras un hilo técnico
 * no deben ir a runDirectAnswerTask: el `task` del servidor es solo el último mensaje
 * y el modo directo no emite progreso ni ejecuta herramientas (el modelo puede inventar tablas de archivos).
 */
function shortFollowUpShouldUseAgentLoop(task, history) {
  if (!Array.isArray(history) || history.length === 0) return false;
  const normalized = task.toLowerCase().trim();
  const segments = normalized.split(/\n\n+/).filter((s) => s.trim());
  const lastSegment = (segments.pop() ?? normalized).replace(/^user:\s*/i, '').trim();
  if (lastSegment.length >= 120) return false;

  const blob = history
    .slice(-12)
    .map((m) => String(m.content ?? '').toLowerCase())
    .join('\n');
  const techContext = /agent\.js|writefile|readfile|runcommand|searchcode|ruta\s|c:\\|\/users\/|onedrive|repositorio|workspace|proyecto|implement|aprendizaje|learning|herramienta|truncad|modifica el|código fuente|\.js\b|\.json\b|extiende el agente|agent-learning|getagentcapabilities|confirmar escritura|keep\b|undo\b|droplet|runremote|saveremote|ssh\s+root@|remote\.local|telegram|mcpinvoke|listmcptools|\bmcp\b|whatsapp/i.test(blob);
  const affirm = /^(s[ií]\b|sí\s+haz|si\s+haz|^ok\b|^vale\b|adelante|perfecto|claro|hazlo|haz tú|haz tu|contin[uú]a\b|sigue\b|procede|aplica|ejecuta|genial|exacto|correcto|de acuerdo)\b/i.test(lastSegment);

  return techContext && affirm;
}

function shouldUseDirectAnswer(task, history = []) {
  if (!config.agent.preferDirectAnswers) {
    return false;
  }

  const normalized = task.toLowerCase().trim();

  if (shortFollowUpShouldUseAgentLoop(task, history)) {
    return false;
  }

  if (heuristicNeedsFilesystemTools(task)) {
    return false;
  }

  if (heuristicNeedsMcpOrIntegration(task)) {
    return false;
  }

  const requiresTools = [
    'implementa',
    'implementar',
    'implementación',
    'implementacion',
    'lee el archivo',
    'readfile',
    'searchcode',
    'searchcodebase',
    'rebuildsemanticindex',
    'índice semántico',
    'embeddings',
    'lspdefinition',
    'lspreferences',
    'lspworkspacesymbol',
    'referencias del símbolo',
    'ir a definición',
    'busca en el repo',
    'ejecuta',
    'runcommand',
    'writefile',
    'modifica el archivo',
    'revisa los archivos',
    'revisa el proyecto',
    'busca bugs',
    'analiza el repo',
    'analiza la ruta',
    'analiza esta ruta',
    'analiza el proyecto',
    'ps c:',
    'archivos del proyecto',
    'en el repositorio',
    'dentro del repositorio',
    'getagentcapabilities',
    'modo agent-learning',
    'autoaprendizaje',
    'extiende el agente',
    'nueva herramienta del agente',
    'crea el archivo',
    'crea un archivo',
    'genera el archivo',
    'escribe el archivo',
    'escribe un archivo',
    'crea la carpeta',
    'crea los archivos',
    'genera los archivos',
    'abre el link',
    'consulta el link',
    'consulta la url',
    'lee la url',
    'fetchurl',
    'consulta la web',
    'consulta la página',
    'consulta la pagina',
    'visita la web',
    'visita el sitio',
    'abre la web',
    'busca en la web',
    'busca en internet',
    'investiga en la web',
    'investigar en la web',
    'investiga en internet',
    'investigar en internet',
    'busca en google',
    'busca sobre',
    'busca informacion',
    'busca información',
    'websearch',
    'http://',
    'https://',
    'droplet',
    'digitalocean',
    'runremote',
    'runremotereadonly',
    'runremotecommand',
    'runremotecopy',
    'saveremoteaccessconfig',
    'servidor remoto',
    'ssh root@',
    'mcpinvoke',
    'listmcptools',
    'readlints',
    'eslint',
    'modificar el código',
    'modificar en el código',
    'código del agente',
    'codigo del agente',
    'subagentes',
    'subagente',
    'searchexternaldocs',
    'rebuildexternaldocsindex'
  ];

  if (requiresTools.some((pattern) => normalized.includes(pattern))) {
    return false;
  }

  // Check only the last user message for length — Cline sends full history on each request
  const segments = normalized.split(/\n\n+/).filter((s) => s.trim());
  const lastSegment = (segments.pop() ?? normalized).replace(/^user:\s*/i, '').trim();
  if (lastSegment.length < 120) {
    return true;
  }

  /** Tabla/comparativa + evidencia externa o cambios en repo → no forzar respuesta directa (sin prefetchUrls ni tools). */
  if (
    /investiga(?:r)?\s+en\s+(la\s+)?(web|internet)/i.test(normalized) ||
    (/(tabla comparativa|tabla de comparaci[oó]n|cuadro comparativo|\bcomparativa\b)/.test(normalized) &&
      (/\b(vs\s*code|vscode|codex|cursor|github\s+copilot|network\s*space)\b/i.test(normalized) ||
        /\b(modificar|repositorio|agent\.js|c[oó]digo\s+fuente|este\s+agente)\b/i.test(normalized) ||
        /\b(subagentes?|mcp|herramientas\s+del\s+agente)\b/i.test(normalized)))
  ) {
    return false;
  }

  const directPatterns = [
    'landing page',
    'landing-page',
    'arquitectura',
    'estructura de secciones',
    'copy',
    'paleta',
    'tipografia',
    'html inicial',
    'css inicial',
    'js minimo',
    'usa el perfil',
    'propuesta completa',
    'explica',
    'que es',
    'como funciona',
    'cuales son',
    'dame un ejemplo',
    'escribe un',
    // Tareas analíticas/comparativas — van al path directo sin JSON wrapper
    'tabla comparativa',
    'tabla de comparacion',
    'tabla de comparación',
    'compara ',
    'comparativa',
    'lista los',
    'lista las',
    'lista de',
    'lugares turisticos',
    'lugares turísticos',
    'sitios turisticos',
    'sitios turísticos',
    'destinos turisticos',
    'destinos turísticos',
    'cuadro comparativo',
    'diferencia entre',
    'diferencias entre',
    'ventajas y desventajas',
    'pros y contras',
    'ranking de',
    'mejores lugares',
    'mejores opciones',
    'mejores destinos',
    'resumen de',
    'resume ',
    'dame informacion',
    'dame información',
    'habla sobre',
    'cuéntame sobre',
    'cuentame sobre'
  ];

  return directPatterns.some((pattern) => normalized.includes(pattern));
}

async function runDirectAnswerTask(task, mode, selectedModel, systemPrompt, history = [], images = [], emit) {
  const isAnalytical = /tabla|comparativ|compara|lista\s+los|lista\s+las|lugares|turistic|turístic|analiz|resume|explica|describe|detalla|muestra|¿cuáles|cuales son|diferencia|ventajas|beneficios|pros|contras|ranking|mejores|peores|tipos de/i.test(task);

  let learnCtx = '';
  if (isAgentLearningEnabled(config)) {
    try {
      learnCtx = await buildLearningContextForPrompt(task, config);
    } catch {
      learnCtx = '';
    }
  }

  const directPrompt = isAnalytical
    ? `${systemPrompt ?? getModePrompt(mode)}${learnCtx}\n\nResponde en español. REGLAS: (1) Solo incluye informacion del tema pedido, no agregues paises ni lugares no mencionados. (2) Usa ## Seccion con emojis. (3) Incluye tabla Markdown | Col | Col |. (4) Lista items con - 🔹. (5) Termina con ## 💡 Conclusion. (6) No repitas filas. Sé completo y concreto.${buildRepoContextSection(task)}`
    : `${systemPrompt ?? getModePrompt(mode)}${learnCtx}\n\nResponde en español de forma directa y útil. Usa Markdown cuando mejore la legibilidad. Si piden código, entrega el código completo. Si piden arquitectura o landing page, entrega una propuesta concreta y accionable.${buildRepoContextSection(task)}`;

  // Incluir historial previo para que el modelo tenga contexto de la conversación
  // Si hay imágenes, se adjuntan al mensaje actual para Ollama vision
  const currentMsg = images.length > 0
    ? { role: 'user', content: task, images }
    : { role: 'user', content: task };
  const messages = [...history, currentMsg];

  let rawReply;
  if (typeof emit === 'function') {
    let lastEmitAt = 0;
    let chars = 0;
    const throttleMs = 4000;
    rawReply = await callOllama(messages, selectedModel, directPrompt, {
      onToken: (token) => {
        chars += token.length;
        const now = Date.now();
        if (lastEmitAt === 0) {
          lastEmitAt = now;
          emit('thinking', {
            message:
              'Recibiendo salida del modelo (modo respuesta directa: sin bucle de herramientas readFile/webSearch/runCommand).'
          });
          return;
        }
        if (now - lastEmitAt >= throttleMs) {
          lastEmitAt = now;
          emit('thinking', { message: `Respuesta directa: ~${chars} caracteres recibidos…` });
        }
      },
      onReasoning: (frag) => {
        if (frag) emit({ type: 'reasoning_delta', text: String(frag) });
      }
    });
  } else {
    rawReply = await callOllama(messages, selectedModel, directPrompt);
  }
  await appendLog(logFilePath, { action: 'directAnswer', mode, model: selectedModel, analytical: isAnalytical, preview: rawReply.slice(0, 200) });
  return {
    status: 'completed',
    final: normalizeChatFinal(rawReply),
    attempts: 0,
    transcript: [{ role: 'user', content: task }]
  };
}

function explainModelFetchFailure(error) {
  if (!(error instanceof Error)) return String(error);
  if (error.name === 'AbortError' || /aborted|timeout/i.test(error.message)) {
    return 'Tiempo de espera agotado al contactar el proveedor del modelo. Si usas deepseek-reasoner, las respuestas suelen tardar varios minutos: prueba aumentar agent.modelRequestTimeoutMs en config o usar deepseek-chat para tareas cortas.';
  }
  const c = /** @type {{ code?: string; message?: string } | undefined} */ (error.cause);
  const causeCode = c?.code ? String(c.code) : '';
  const causeMsg = c?.message ? String(c.message) : '';
  if (error.message && error.message !== 'fetch failed') {
    return [error.message, causeCode && `(${causeCode})`, causeMsg && causeMsg !== error.message ? causeMsg : '']
      .filter(Boolean)
      .join(' ');
  }
  return [
    'Fallo de red al llamar al modelo (fetch).',
    causeCode && `code: ${causeCode}`,
    causeMsg && causeMsg,
    'Comprueba Internet, firewall/VPN, que api.deepseek.com sea accesible, y certificados SSL en redes corporativas (NODE_EXTRA_CA_CERTS).'
  ]
    .filter(Boolean)
    .join(' ');
}

async function callOllama(messages, model, systemPrompt, { onToken, onReasoning, sessionId } = {}) {
  const provider = detectProvider(model);
  const isCloud = typeof model === 'string' && model.includes(':cloud');
  const isVendor = ['openai', 'anthropic', 'google', 'deepseek'].includes(provider);
  let timeoutMs = isCloud
    ? (config.agent.cloudRequestTimeoutMs ?? 90000)
    : (config.agent.modelRequestTimeoutMs ?? 300000);
  if (isVendor) {
    timeoutMs = Math.max(timeoutMs, config.agent.cloudRequestTimeoutMs ?? 420000);
  }
  if (provider === 'deepseek' && String(model).toLowerCase().includes('reasoner')) {
    timeoutMs = Math.max(timeoutMs, 900000);
  }
  let retries = isCloud ? 0 : (config.agent.modelRequestRetries ?? 2);
  if (isVendor) retries = Math.max(retries, 2);
  const useStream = typeof onToken === 'function';
  let lastError;

  function formatVendorApiError(prov, status, bodyText) {
    const raw = String(bodyText || '');
    try {
      const j = JSON.parse(raw);
      const m = j?.error?.message ?? j?.message ?? '';
      if (status === 402 && m) {
        return `${prov}: saldo o facturación insuficiente (${status}). ${m}`;
      }
      if (m) return `${prov} request failed: ${status} — ${m}`;
    } catch { /* not JSON */ }
    return `${prov} request failed: ${status} ${raw.slice(0, 400)}`;
  }

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;

    try {
      const reqOptions = buildProviderRequest(provider, {
        model,
        messages,
        systemPrompt,
        stream: useStream,
        options: (() => {
          const baseO = { ...(config.ollama.options ?? {}) };
          const ov = getModelUiOverride(model);
          if (Number.isFinite(Number(ov.num_predict))) {
            baseO.num_predict = Math.min(131072, Math.max(64, Math.floor(Number(ov.num_predict))));
          }
          if (Number.isFinite(Number(ov.num_ctx))) {
            baseO.num_ctx = Math.min(131072, Math.max(256, Math.floor(Number(ov.num_ctx))));
          }
          if (!isCloud) return baseO;
          const cap = resolvedCloudMaxOutputTokensForModel(model);
          const np = Math.max(Number(baseO.num_predict) || 0, cap);
          return { ...baseO, num_predict: np || cap };
        })(),
        config
      });

      response = await fetch(reqOptions.url, {
        method: 'POST',
        headers: reqOptions.headers,
        signal: controller.signal,
        body: reqOptions.body
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(formatVendorApiError(provider, response.status, errorText));
      }

      if (useStream) {
        // Streaming mode — read tokens and forward via callback
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let fullContent = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop();
          for (const line of lines) {
            const chunk = parseStreamChunk(provider, line);
            if (!chunk) continue;
            if (chunk.reasoning && typeof onReasoning === 'function') {
              onReasoning(chunk.reasoning);
            }
            if (chunk.token) {
              fullContent += chunk.token;
              onToken(chunk.token);
            }
            if (chunk.done) break;
          }
        }

        // Record token usage (estimated for streaming)
        const usage = {
          prompt_tokens: estimateMessagesTokens(messages),
          completion_tokens: estimateTokens(fullContent),
          total_tokens: estimateMessagesTokens(messages) + estimateTokens(fullContent)
        };
        if (sessionId) tokenTracker.record(sessionId, usage);

        return fullContent;
      }

      // Non-streaming mode
      const data = await response.json();
      const parsed = parseProviderResponse(provider, data);
      const reasoningNs = parsed?.message && typeof parsed.message.reasoning_content === 'string'
        ? parsed.message.reasoning_content
        : '';
      if (reasoningNs && typeof onReasoning === 'function') {
        onReasoning(reasoningNs);
      }

      // Record token usage
      if (sessionId) tokenTracker.record(sessionId, parsed.usage);

      return parsed.content;
    } catch (error) {
      lastError = error;
      const origMsg = error instanceof Error ? error.message : String(error);
      const friendly = explainModelFetchFailure(error);
      await appendLog(logFilePath, {
        action: 'modelRetry',
        provider,
        attempt,
        retries,
        error: friendly.slice(0, 400)
      });

      const isConfigError = origMsg.includes('API key not configured') || origMsg.includes('not configured');
      if (isConfigError || attempt >= retries) {
        throw new Error(friendly);
      }

      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error(explainModelFetchFailure(lastError ?? new Error('Unknown model request error')));
}

/**
 * Progreso visible en el playground (SSE) mientras el modelo genera: inicio + deltas por streaming + fin.
 * Estilo «subproceso en vivo» similar a chats que muestran actividad del LLM, no solo puntos suspensivos.
 */
function attachModelStreamProgress(emit, model) {
  if (typeof emit !== 'function') {
    return {
      emitStart() {},
      onToken: undefined,
      end() {}
    };
  }
  const label = String(model || 'modelo').slice(0, 56);
  let chars = 0;
  let lastEmitAt = 0;
  let started = false;
  let sawToken = false;
  const push = (phase, extra = {}) => {
    emit('agent_status', {
      phase,
      model: label,
      chars,
      ...extra
    });
  };
  return {
    emitStart() {
      if (started) return;
      started = true;
      push('start', {
        message: `Llamando al modelo «${label}»…`
      });
    },
    onToken(tok) {
      const t = String(tok ?? '');
      chars += t.length;
      sawToken = true;
      const now = Date.now();
      if (chars < 64 && now - lastEmitAt < 2000) return;
      if (now - lastEmitAt < 750 && chars < 400) return;
      lastEmitAt = now;
      push('delta', {
        message: `Generando respuesta… ~${chars} caracteres`
      });
    },
    end() {
      if (!started) return;
      push('end', {
        streamed: sawToken,
        message: sawToken
          ? `Respuesta del modelo lista (~${chars} caracteres)`
          : chars > 0
            ? `Respuesta lista (~${chars} caracteres, sin streaming de tokens)`
            : 'Respuesta del modelo lista'
      });
    }
  };
}

async function callOllamaWithAgentStreamUi(messages, model, systemPrompt, emit, opts = {}) {
  const h = attachModelStreamProgress(emit, model);
  try {
    h.emitStart();
    return await callOllamaWithFailover(messages, model, systemPrompt, emit, {
      ...opts,
      onToken: h.onToken,
      onReasoning:
        typeof emit === 'function'
          ? (frag) => {
              if (frag) emit({ type: 'reasoning_delta', text: String(frag) });
            }
          : undefined
    });
  } finally {
    h.end();
  }
}

async function callOllamaWithFailover(messages, model, systemPrompt, emitSSE, { onToken, onReasoning, sessionId } = {}) {
  try {
    return await callOllama(messages, model, systemPrompt, { onToken, onReasoning, sessionId });
  } catch (primaryError) {
    // Rutas Ollama Cloud (:cloud): no degradar silenciosamente a modelos locales del config —
    // el usuario debe ver el fallo explícito, no parecer que sigue usando cloud.
    const isCloudRoute = typeof model === 'string' && model.includes(':cloud');
    if (isCloudRoute) throw primaryError;
    // No degradar llamadas OpenAI / Anthropic / Google / DeepSeek a modelos Ollama locales.
    if (detectProvider(model) !== 'ollama') throw primaryError;
    const fallbacks = config.ollama.fallbackModels ?? [];
    for (const fb of fallbacks) {
      if (fb === model) continue;
      try {
        if (emitSSE) emitSSE({ type: 'model_fallback', from: model, to: fb });
        await appendLog(logFilePath, { action: 'modelFallback', from: model, to: fb });
        return await callOllama(messages, fb, systemPrompt, { onToken, onReasoning, sessionId });
      } catch (_) { /* try next */ }
    }
    throw primaryError;
  }
}

/**
 * Extrae el primer objeto JSON completo del texto usando bracket-matching.
 * A diferencia de regex, no se rompe cuando el campo "final" contiene backticks interiores.
 */
function extractJsonObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (escape) { escape = false; continue; }
    if (c === '\\' && inString) { escape = true; continue; }
    if (c === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  return null;
}

/** Quita un único bloque ```json … ``` que envuelve toda la respuesta. */
function stripOuterMarkdownFence(text) {
  const s = String(text ?? '').trim();
  const m = s.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```\s*$/i);
  return m ? m[1].trim() : s;
}

/**
 * Texto listo para el chat: si el modelo devolvió ```json { "final": "…" } ``` o JSON con saltos
 * inválidos en strings, extrae `final` para que el playground no muestre un bloque de código.
 */
function normalizeChatFinal(value) {
  if (typeof value !== 'string') return value;
  const origTrim = value.trim();
  const defenced = stripOuterMarkdownFence(value).trim();
  if (!defenced) return value;
  const hadWrappingFence = /^```(?:json)?\s/i.test(origTrim) && /```\s*$/i.test(origTrim);
  const looksAgentDirective = /"final"\s*:/i.test(defenced)
    && /"(?:tool|done|thought)"\s*:/i.test(defenced);
  if (!looksAgentDirective && !hadWrappingFence) return defenced;
  const rawJson = extractJsonObject(defenced);
  if (!rawJson) return defenced;
  const parsed = tryParseDirectiveJson(rawJson);
  if (parsed && typeof parsed.final === 'string' && parsed.final.trim()) return parsed.final;
  return defenced;
}

function sanitizeJsonForParse(raw) {
  if (!raw) return raw;

  let out = '';
  let inString = false;
  let escape = false;

  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];

    if (escape) {
      out += c;
      escape = false;
      continue;
    }

    if (c === '\\') {
      out += c;
      escape = inString;
      continue;
    }

    if (c === '"') {
      out += c;
      inString = !inString;
      continue;
    }

    // Algunos modelos devuelven strings JSON con newlines/tabs literales,
    // lo que rompe JSON.parse. Los escapamos solo dentro de strings.
    if (inString) {
      if (c === '\n') { out += '\\n'; continue; }
      if (c === '\r') { out += '\\r'; continue; }
      if (c === '\t') { out += '\\t'; continue; }
    }

    out += c;
  }

  return out;
}

function tryParseDirectiveJson(raw) {
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    // 1) Reintento escapando control chars inválidos dentro de strings.
    const sanitized = sanitizeJsonForParse(raw);
    try {
      return JSON.parse(sanitized);
    } catch {
      // 2) Reintento simple para trailing commas comunes en salidas LLM.
      const noTrailingCommas = sanitized.replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(noTrailingCommas);
      } catch {
        return null;
      }
    }
  }
}

function normalizeToolName(tool) {
  if (tool === undefined || tool === null) return null;
  if (typeof tool !== 'string') return tool;
  const lower = tool.trim().toLowerCase();
  if (lower === 'null' || lower === 'none' || lower === '') return null;
  return tool;
}

function parseToolDirective(text) {
  const finish = (parsed) => {
    if (!parsed) return null;
    parsed.tool = normalizeToolName(parsed.tool);
    return parsed;
  };

  // Estrategia 1: regex rápida para bloque ```json … ``` sin backticks internos
  const match = text.match(/```json\s*([\s\S]*?)```/i);
  if (match) {
    const parsed = tryParseDirectiveJson(match[1]);
    if (parsed && (parsed.tool !== undefined || parsed.tool === null || 'done' in parsed || parsed.final)) {
      return finish(parsed);
    }
  }

  // Estrategia 2: bracket-matching — funciona aunque "final" contenga ```código```
  const raw = extractJsonObject(text);
  if (raw) {
    const parsed = tryParseDirectiveJson(raw);
    if (!parsed) return null;
    if (!parsed.tool && !('done' in parsed) && !parsed.final) {
      return null;
    }
    return finish(parsed);
  }

  return null;
}

function toolLabel(tool, args) {
  args = args || {};
  const p = (args.path || '').split(/[\\/]/).pop();
  switch (tool) {
    case 'readFile':               return 'Leyendo ' + (p || args.path || '');
    case 'listDirectory':          return 'Listando directorio: ' + String(args.path || args.dir || '.').slice(0, 80);
    case 'writeFile':              return 'Escribiendo ' + (p || args.path || '');
    case 'searchCode':             return 'Buscando en código: "' + String(args.query || '').slice(0, 50) + '"';
    case 'searchProjectContext':   return 'Consultando contexto: "' + String(args.query || '').slice(0, 50) + '"';
    case 'searchCodebase':           return 'Búsqueda codebase: "' + String(args.query || '').slice(0, 50) + '"';
    case 'rebuildSemanticIndex':   return 'Reconstruyendo índice semántico (embeddings)';
    case 'rebuildExternalDocsIndex':
      return 'Reconstruyendo índice de documentación externa (embeddings)';
    case 'searchExternalDocs':
      return 'Docs externas: "' + String(args.query || args.q || '').slice(0, 50) + '"';
    case 'lspDefinition':          return 'LSP definición: ' + String(args.path || '').split(/[\\/]/).pop();
    case 'lspReferences':          return 'LSP referencias: ' + String(args.path || '').split(/[\\/]/).pop();
    case 'lspWorkspaceSymbol':     return 'LSP símbolo workspace: "' + String(args.query || '').slice(0, 40) + '"';
    case 'runCommand':             return 'Ejecutando: ' + String(args.command || '').slice(0, 60);
    case 'runRemoteCommand':       return 'Comando remoto: ' + String(args.command || '').slice(0, 60);
    case 'runRemoteReadOnly':      return 'Lectura remota: ' + String(args.command || '').slice(0, 60);
    case 'runRemoteCopy':          return `SCP ${String(args.direction || '')}: ${String(args.localPath || '').slice(0, 40)}`;
    case 'getProjectProfile':      return 'Perfil: ' + (args.name || '');
    case 'createProjectPlan':      return 'Creando plan de proyecto';
    case 'createProjectScaffold':  return 'Generando estructura de proyecto';
    case 'validateProject':        return 'Validando proyecto';
    case 'saveRemoteAccessConfig': return 'Guardando config remota';
    case 'fetchUrl':               return 'Consultando URL: ' + String(args.url || '').slice(0, 80);
    case 'webSearch':              return '🔎 Buscando: "' + String(args.query || '').slice(0, 60) + '"';
    case 'gitStatus':              return 'Git status';
    case 'gitDiff':                return 'Git diff';
    case 'gitLog':                 return 'Git log';
    case 'gitAdd':                 return 'Git add: ' + String(args.files || '').slice(0, 60);
    case 'gitCommit':              return 'Git commit: ' + String(args.message || '').slice(0, 60);
    case 'memoryStore':            return 'Guardando en memoria: ' + String(args.key || '').slice(0, 40);
    case 'memoryRecall':           return 'Recordando: "' + String(args.query || '').slice(0, 40) + '"';
    case 'memoryForget':           return 'Olvidando: ' + String(args.key || args.id || '').slice(0, 40);
    case 'learningStore':          return 'Aprendizaje: guardar lección';
    case 'learningSearch':         return 'Aprendizaje: buscar "' + String(args.query || '').slice(0, 48) + '"';
    case 'readPdf':                return 'Leyendo PDF: ' + (p || args.path || '');
    case 'initProjectContext':     return 'Inicializando contexto de proyecto';
    case 'readLints':
      return `Lint: ${Array.isArray(args.paths) && args.paths.length ? args.paths.length + ' rutas' : args.path ? String(args.path).slice(0, 48) : 'workspace'}`;
    case 'scanHeaders':            return '🛡️ Escaneando headers: ' + String(args.url || '').slice(0, 60);
    case 'scanCookies':            return '🍪 Escaneando cookies: ' + String(args.url || '').slice(0, 60);
    case 'scanSSL':                return '🔒 Escaneando SSL/TLS: ' + String(args.hostname || '').slice(0, 60);
    case 'scanCORS':               return '🌐 Escaneando CORS: ' + String(args.url || '').slice(0, 60);
    case 'scanDNS':                return '📡 Escaneando DNS: ' + String(args.hostname || '').slice(0, 60);
    case 'scanTech':               return '🔍 Detectando tecnologías: ' + String(args.url || '').slice(0, 60);
    case 'scanDirectories':        return '📂 Enumerando directorios: ' + String(args.url || '').slice(0, 60);
    case 'crawlSite':              return '🕷️ Crawling sitio: ' + String(args.url || '').slice(0, 60);
    case 'scanForms':              return '📝 Escaneando formularios: ' + String(args.url || '').slice(0, 60);
    case 'scanXSS':                return '⚡ Detectando XSS: ' + String(args.url || '').slice(0, 60);
    case 'scanSQLi':               return '💉 Detectando SQLi: ' + String(args.url || '').slice(0, 60);
    case 'scanOpenRedirect':       return '↗️ Detectando open redirects: ' + String(args.url || '').slice(0, 60);
    case 'scanPorts':              return '🔌 Escaneando puertos: ' + String(args.hostname || '').slice(0, 60);
    case 'securityScan':           return '🛡️ Escaneo de seguridad completo: ' + String(args.url || '').slice(0, 60);
    case 'scanWithZAP':            return '🐝 OWASP ZAP scan: ' + String(args.url || '').slice(0, 60);
    case 'deepEndpointScan':       return '🔎 Descubrimiento profundo de endpoints: ' + String(args.url || '').slice(0, 60);
    case 'analyzeSourceSecurity':  return '🔬 Auditoría de seguridad del código fuente';
    case 'findDatabaseConfigs':    return '🗄️ Buscando configs de base de datos';
    case 'findDBEndpoints':        return '🔗 Buscando endpoints que consultan la BD';
    case 'findHardcodedSecrets':   return '🔑 Buscando secrets hardcodeados';
    case 'findInsecureFunctions':  return '⚠️ Buscando funciones inseguras';
    case 'findSQLInjectionPatterns': return '💉 Buscando patrones de SQLi en código';
    case 'findXSSPatterns':        return '⚡ Buscando patrones de XSS en código';
    case 'findAuthIssues':         return '🔐 Buscando problemas de autenticación';
    case 'createAuthSession':      return '🔑 Iniciando sesión autenticada: ' + String(args.loginUrl || '').slice(0, 60);
    case 'authenticatedRequest':   return '🌐 Request autenticado: ' + String(args.url || '').slice(0, 60);
    case 'authenticatedScan':      return '🛡️ Escaneo autenticado: ' + String(args.url || '').slice(0, 60);
    case 'checkAuthStatus':        return '🔍 Verificando sesión: ' + String(args.sessionId || '').slice(0, 30);
    case 'destroySession':         return '🚪 Cerrando sesión: ' + String(args.sessionId || '').slice(0, 30);
    case 'listAuthSessions':       return '📋 Listando sesiones autenticadas';
    case 'getAgentCapabilities':   return '🔧 Capacidades del agente (snapshot)';
    case 'listMcpTools':           return '🔌 MCP: listar herramientas' + (args.serverId ? ` (${args.serverId})` : '');
    case 'mcpInvoke':              return `🔌 MCP ${String(args.serverId || '')}: ${String(args.tool || '').slice(0, 48)}`;
    case 'saveWorkspaceMcpCredentials':
      return `🔐 MCP workspace: ${String(args.serverId || '')} (credenciales)`;
    case 'getWorkspaceMcpCredentialsStatus':
      return `🔐 Estado credenciales MCP: ${String(args.serverId || 'whatsapp-cloud')}`;
    case 'restartLocalServer':
      return '🔁 Reiniciar servidor BitALCER (solo localhost)';
    case 'subagentCreate':
      return `🧩 Subagente: crear «${String(args.name || args.id || '').slice(0, 40)}»`;
    case 'subagentExecute':
      return `🧩 Subagente: ejecutar «${String(args.name || args.id || '').slice(0, 40)}»`;
    case 'subagentList':
      return '🧩 Subagente: listar activos';
    case 'subagentKill':
      return `🧩 Subagente: finalizar «${String(args.name || args.id || '').slice(0, 40)}»`;
    default: return tool;
  }
}

function extractRequiredFileNames(task, isWebReplicationTask) {
  const required = new Set();
  // Skip technology/platform names that look like files
  const techNames = new Set(['node.js', 'react.js', 'vue.js', 'angular.js', 'express.js', 'next.js', 'nuxt.js', 'three.js', 'd3.js', 'p5.js', 'backbone.js', 'ember.js', 'svelte.js']);
  const re = /([A-Za-z0-9 _./\\-]+\.(?:html|css|js))/gi;
  let m;
  while ((m = re.exec(task || '')) !== null) {
    const token = String(m[1] || '').trim();
    if (!token || /^https?:\/\//i.test(token)) continue;
    const base = token.split(/[\\/]/).pop().toLowerCase();
    if (base && !techNames.has(base)) required.add(base);
  }

  // Fallback sensato para tareas de replicación web aunque no detallen nombres.
  if (required.size === 0 && isWebReplicationTask) {
    required.add('index.html');
    required.add('styles.css');
  }

  return Array.from(required);
}

/** Args mostrados en SSE / modal de permisos (no exponer secretos MCP). */
function sanitizeArgsForUi(tool, args) {
  if (
    (tool === 'subagentCreate' || tool === 'subagentExecute') &&
    args &&
    typeof args === 'object'
  ) {
    const o = { ...args };
    if (typeof o.instructions === 'string' && o.instructions.length > 400) {
      o.instructions = `${o.instructions.slice(0, 400)}…`;
    }
    if (typeof o.task === 'string' && o.task.length > 500) {
      o.task = `${o.task.slice(0, 500)}…`;
    }
    return o;
  }
  if (tool !== 'saveWorkspaceMcpCredentials' || !args || typeof args !== 'object') return args;
  const env = args.env && typeof args.env === 'object' ? args.env : {};
  const masked = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const s = v.trim();
    masked[k] = s.length > 10 ? `***${s.slice(-4)}` : '***';
  }
  return { ...args, env: masked };
}

function coerceStringArg(v, fallback = '') {
  if (v == null) return fallback;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    if (typeof v.pattern === 'string') return v.pattern;
    if (typeof v.query === 'string') return v.query;
    if (typeof v.text === 'string') return v.text;
    try {
      const s = JSON.stringify(v);
      return s.slice(0, 500);
    } catch {
      return fallback;
    }
  }
  return String(v);
}

const MAX_TOOL_RESULT_TRANSCRIPT_CHARS = 28_000;
/** Sobre JSON completo del tool result cuando el modelo es cloud/API (readFile grandes). */
const MAX_TOOL_RESULT_TRANSCRIPT_CHARS_REMOTE = 62_000;

/**
 * Texto y etiquetas de plan para la UI cuando se alcanza el tope de iteraciones (reanudar sin perder el hilo).
 */
function buildMaxStepsContinuationPayload(transcript, agentPlan, opts = {}) {
  const maxLines = Math.min(56, Math.max(10, Number(opts.maxLines) || 36));
  const maxLineChars = Math.min(400, Math.max(80, Number(opts.maxLineChars) || 220));
  const maxDigest = Math.min(16_000, Math.max(2000, Number(opts.maxDigest) || 12_000));
  const planStepLabels = Array.isArray(agentPlan?.steps)
    ? agentPlan.steps
        .map((s) => {
          if (typeof s?.label === 'string') return s.label.trim();
          if (typeof s?.title === 'string') return s.title.trim();
          return String(s ?? '').trim();
        })
        .filter(Boolean)
    : [];
  const lines = [];
  const msgs = Array.isArray(transcript) ? transcript.slice(-maxLines) : [];
  for (const m of msgs) {
    const role =
      m.role === 'assistant' ? 'Asistente' : m.role === 'user' ? 'Usuario' : m.role === 'system' ? 'Sistema' : String(m.role || '?');
    const raw = String(m.content ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!raw) continue;
    const short = raw.length > maxLineChars ? `${raw.slice(0, maxLineChars)}…` : raw;
    lines.push(`· ${role}: ${short}`);
  }
  let digestText = lines.join('\n');
  if (planStepLabels.length) {
    const head = `--- Plan del agente ---\n${planStepLabels.map((l, i) => `${i + 1}. ${l}`).join('\n')}\n\n--- Avance (últimos mensajes del agente) ---\n`;
    digestText = head + digestText;
  }
  if (digestText.length > maxDigest) digestText = digestText.slice(-maxDigest);
  return { planStepLabels, digestText };
}

/** Evita meter archivos enteros en el transcript (rompe el contexto y el siguiente JSON del modelo). */
function compactToolResultForTranscript(tool, toolResult, modelForLimits = '') {
  const remote = modelForLimits && usesExpandedCloudApiLimits(modelForLimits);
  const MAX = remote ? MAX_TOOL_RESULT_TRANSCRIPT_CHARS_REMOTE : MAX_TOOL_RESULT_TRANSCRIPT_CHARS;
  try {
    let s;
    if (tool === 'readFile' && toolResult && typeof toolResult.content === 'string') {
      const readCfgLocal = Number(config.agent.readFileTranscriptMaxChars);
      const readCfgRemote = Number(config.agent.readFileTranscriptMaxCharsCloudApi);
      const readCfg = remote
        ? (Number.isFinite(readCfgRemote) && readCfgRemote > 0 ? readCfgRemote : 50_000)
        : readCfgLocal;
      const lim = Math.max(
        8000,
        Math.min(
          Number.isFinite(readCfg) && readCfg > 0 ? readCfg : (remote ? 50_000 : 18_000),
          MAX - 6000
        )
      );
      const c = toolResult.content;
      s = JSON.stringify({
        path: toolResult.path,
        fromPendingWrite: toolResult.fromPendingWrite,
        content: c.length > lim ? `${c.slice(0, lim)}\n...[contenido truncado para el transcript; el archivo en disco está completo]` : c,
        transcriptTruncated: c.length > lim,
        totalChars: c.length
      });
    } else if (tool === 'writeFile' && toolResult && typeof toolResult === 'object') {
      const p = toolResult.preview;
      const slim = {
        ...toolResult,
        diff: undefined,
        preview: p
          ? {
              filePath: p.filePath,
              exists: p.exists,
              changed: p.changed,
              linesAdded: p.linesAdded,
              linesRemoved: p.linesRemoved,
              totalLinesNew: p.totalLinesNew,
              previousSize: p.previousSize,
              nextSize: p.nextSize,
              oldPreview: typeof p.oldPreview === 'string' ? p.oldPreview.slice(0, 500) : p.oldPreview,
              newPreview: typeof p.newPreview === 'string' ? p.newPreview.slice(0, 500) : p.newPreview
            }
          : undefined
      };
      s = JSON.stringify(slim);
    } else if (
      (tool === 'lspDefinition' || tool === 'lspReferences' || tool === 'lspWorkspaceSymbol') &&
      toolResult &&
      typeof toolResult === 'object'
    ) {
      const cap = 45;
      const slim = { ...toolResult };
      if (Array.isArray(slim.locations)) {
        slim.locations = slim.locations.slice(0, cap);
        if (toolResult.locations?.length > cap) slim.locationsTruncated = true;
      }
      if (Array.isArray(slim.symbols)) {
        slim.symbols = slim.symbols.slice(0, cap);
        if (toolResult.symbols?.length > cap) slim.symbolsTruncated = true;
      }
      s = JSON.stringify(slim);
    } else if (tool === 'listDirectory' && toolResult && typeof toolResult === 'object' && Array.isArray(toolResult.entries)) {
      const cap = 120;
      const ent = toolResult.entries.slice(0, cap);
      s = JSON.stringify({
        path: toolResult.path,
        truncated: toolResult.truncated,
        entries: ent,
        entriesTruncated: toolResult.entries.length > cap,
        totalListed: toolResult.totalListed
      });
    } else if (
      (tool === 'saveWorkspaceMcpCredentials' || tool === 'getWorkspaceMcpCredentialsStatus') &&
      toolResult &&
      typeof toolResult === 'object'
    ) {
      s = JSON.stringify(toolResult);
    } else if (tool === 'readLints' && toolResult && typeof toolResult === 'object') {
      const cap = 40;
      const slim = { ...toolResult };
      if (slim.eslint && Array.isArray(slim.eslint.diagnostics)) {
        const d = slim.eslint.diagnostics;
        slim.eslint = { ...slim.eslint, diagnostics: d.slice(0, cap), transcriptDiagnosticsTruncated: d.length > cap };
      }
      if (slim.tsc && typeof slim.tsc === 'object') {
        const t = { ...slim.tsc };
        if (Array.isArray(t.diagnostics)) {
          const d = t.diagnostics;
          t.diagnostics = d.slice(0, cap);
          t.transcriptDiagnosticsTruncated = d.length > cap;
        }
        if (typeof t.rawTail === 'string') t.rawTail = t.rawTail.slice(0, 2000);
        slim.tsc = t;
      }
      s = JSON.stringify(slim);
    } else if (tool === 'searchExternalDocs' && toolResult && typeof toolResult === 'object') {
      const cap = 8;
      const slim = {
        ...toolResult,
        hits: Array.isArray(toolResult.hits) ? toolResult.hits.slice(0, cap) : toolResult.hits
      };
      if (Array.isArray(toolResult.hits) && toolResult.hits.length > cap) slim.hitsTruncated = true;
      if (typeof slim.content === 'string') slim.content = slim.content.slice(0, 12000);
      s = JSON.stringify(slim);
    } else if (tool === 'listMcpTools' && toolResult && typeof toolResult === 'object' && Array.isArray(toolResult.servers)) {
      const capTools = 40;
      const slim = {
        enabled: toolResult.enabled,
        message: toolResult.message,
        servers: toolResult.servers.map((sv) => {
          if (!sv || typeof sv !== 'object' || !Array.isArray(sv.tools)) return sv;
          const tools = sv.tools.slice(0, capTools).map((t) => {
            if (!t || typeof t !== 'object') return t;
            return {
              name: t.name,
              description: typeof t.description === 'string' ? t.description.slice(0, 200) : t.description
            };
          });
          return {
            ...sv,
            tools,
            toolsTruncated: sv.tools.length > capTools,
            toolsTotal: sv.tools.length
          };
        })
      };
      s = JSON.stringify(slim);
    } else if (
      (tool === 'subagentExecute' ||
        tool === 'subagentCreate' ||
        tool === 'subagentList' ||
        tool === 'subagentKill') &&
      toolResult &&
      typeof toolResult === 'object'
    ) {
      const maxR = usesExpandedCloudApiLimits(modelForLimits)
        ? Math.max(2000, Math.min(250_000, Number(config.agent.subagents?.maxResultCharsCloudApi) || 50_000))
        : Math.max(2000, Math.min(100_000, Number(config.agent.subagents?.maxResultChars) || 12_000));
      const slim = { ...toolResult };
      if (typeof slim.final === 'string' && slim.final.length > maxR) {
        slim.final = `${slim.final.slice(0, maxR)}\n…[truncado resultado subagente]`;
        slim.resultTruncated = true;
      }
      s = JSON.stringify(slim);
    } else {
      s = JSON.stringify(toolResult ?? null);
    }
    if (s.length > MAX) return `${s.slice(0, MAX)}\n...[tool result truncado para contexto]`;
    return s;
  } catch {
    return String(toolResult).slice(0, MAX);
  }
}

async function executeTool(toolCall) {
  if (!toolCall.args || typeof toolCall.args !== 'object' || Array.isArray(toolCall.args)) {
    toolCall.args = {};
  }
  switch (toolCall.tool) {
    case 'readFile':
      return readFileTool(toolCall.args.path, { session: toolCall._writeSession });
    case 'listDirectory':
      return listDirectoryTool(toolCall.args?.path ?? toolCall.args?.dir ?? '.');
    case 'searchCode':
      return searchCodeTool(coerceStringArg(toolCall.args.query ?? toolCall.args.pattern, ''));
    case 'searchProjectContext':
      return searchProjectContext(coerceStringArg(toolCall.args.query ?? toolCall.args.pattern, ''), toolCall.args.topK);
    case 'searchCodebase':
      return searchCodebaseTool(
        coerceStringArg(toolCall.args.query ?? toolCall.args.pattern, ''),
        toolCall.args.topK
      );
    case 'rebuildSemanticIndex':
      return rebuildSemanticIndexTool(toolCall._emit);
    case 'rebuildExternalDocsIndex':
      return rebuildExternalDocsIndexTool(toolCall._emit);
    case 'searchExternalDocs':
      return searchExternalDocsTool(toolCall.args ?? {});
    case 'lspDefinition':
      return lspDefinitionTool(toolCall.args ?? {});
    case 'lspReferences':
      return lspReferencesTool(toolCall.args ?? {});
    case 'lspWorkspaceSymbol':
      return lspWorkspaceSymbolTool(toolCall.args ?? {});
    case 'getProjectProfile':
      return getProjectProfile(toolCall.args.name);
    case 'createProjectPlan':
      return createProjectPlan(toolCall.args.profileName, toolCall.args.task);
    case 'createProjectScaffold':
      return createProjectScaffoldTool(toolCall.args.profileName, toolCall.args.projectName, toolCall.args.targetPath);
    case 'validateProject':
      return validateProjectTool(toolCall.args.targetPath);
    case 'saveRemoteAccessConfig':
      return saveRemoteAccessConfigTool(toolCall.args.remote);
    case 'runRemoteReadOnly':
      return runRemoteReadOnlyTool(toolCall.args.command);
    case 'runRemoteCommand':
      return runRemoteCommandTool(toolCall.args.command);
    case 'runRemoteCopy':
      return runRemoteCopyTool(toolCall.args ?? {});
    case 'runCommand':
      return runCommandTool(toolCall.args.command, { cwd: toolCall.args.cwd });
    case 'fetchUrl':
      return fetchUrlTool(toolCall.args.url, {
        method: toolCall.args.method,
        body: toolCall.args.body,
        contentType: toolCall.args.contentType,
        headers: toolCall.args.headers
      });
    case 'webSearch':
      return webSearchTool(coerceStringArg(toolCall.args.query, ''), { quotas: toolCall._taskQuotas });
    case 'writeFile':
      return writeFileTool(toolCall.args.path, toolCall.args.content, {
        previewOnly: toolCall.args.previewOnly,
        emit: toolCall._emit,
        session: toolCall._writeSession
      });
    case 'gitStatus':
      return gitStatusTool();
    case 'gitDiff':
      return gitDiffTool(toolCall.args.file);
    case 'gitLog':
      return gitLogTool(toolCall.args.count);
    case 'gitAdd':
      return gitAddTool(toolCall.args.files);
    case 'gitCommit':
      return gitCommitTool(toolCall.args.message);
    case 'memoryStore':
      return memoryStore(toolCall.args.key, toolCall.args.value, toolCall.args.tags);
    case 'memoryRecall':
      return memoryRecall(coerceStringArg(toolCall.args.query, ''));
    case 'memoryForget':
      return memoryForget(toolCall.args.key ?? toolCall.args.id);
    case 'learningStore': {
      const text =
        coerceStringArg(toolCall.args.text, '') ||
        coerceStringArg(toolCall.args.summary, '');
      return appendLearningEpisode(
        {
          text,
          tags: toolCall.args.tags,
          kind: toolCall.args.kind,
          importance: toolCall.args.importance,
          sessionId: toolCall._parentRunContext?.sessionId,
          source: 'tool'
        },
        config
      );
    }
    case 'learningSearch': {
      const raw = await searchLearningEpisodes(
        coerceStringArg(toolCall.args.query, ''),
        config,
        Number(toolCall.args.topK) > 0 ? Math.floor(Number(toolCall.args.topK)) : 8
      );
      const episodes = Array.isArray(raw.episodes)
        ? raw.episodes.map(({ vec: _v, ...rest }) => rest)
        : [];
      return { ...raw, episodes };
    }
    case 'readPdf':
      return readPdfTool(toolCall.args.path);
    case 'initProjectContext':
      return initProjectContext();
    case 'readLints':
      return readLintsTool(toolCall.args ?? {});
    case 'scanHeaders':
      return scanHeadersTool(toolCall.args.url);
    case 'scanCookies':
      return scanCookiesTool(toolCall.args.url);
    case 'scanSSL':
      return scanSSLTool(toolCall.args.hostname, toolCall.args.port);
    case 'scanCORS':
      return scanCORSTool(toolCall.args.url);
    case 'scanDNS':
      return scanDNSTool(toolCall.args.hostname);
    case 'scanTech':
      return scanTechTool(toolCall.args.url);
    case 'scanDirectories':
      return scanDirectoriesTool(toolCall.args.url);
    case 'crawlSite':
      return crawlSiteTool(toolCall.args.url, toolCall.args.options);
    case 'scanForms':
      return scanFormsTool(toolCall.args.url);
    case 'scanXSS':
      return scanXSSTool(toolCall.args.url, toolCall.args.params);
    case 'scanSQLi':
      return scanSQLiTool(toolCall.args.url, toolCall.args.params);
    case 'scanOpenRedirect':
      return scanOpenRedirectTool(toolCall.args.url);
    case 'scanPorts':
      return scanPortsTool(toolCall.args.hostname, toolCall.args.ports);
    case 'securityScan':
      toolCall.args = toolCall.args || {};
      toolCall.args._emit = toolCall._emit;
      return securityScanTool(toolCall.args.url, toolCall.args);
    case 'scanWithZAP':
      return scanWithZAPTool(toolCall.args.url, toolCall.args);
    case 'deepEndpointScan':
      return deepEndpointScanTool(toolCall.args.url);
    case 'analyzeSourceSecurity':
      return analyzeSourceSecurityTool(toolCall.args.path);
    case 'findDatabaseConfigs':
      return findDatabaseConfigsTool(toolCall.args.path);
    case 'findDBEndpoints':
      return findDBEndpointsTool(toolCall.args.path);
    case 'findHardcodedSecrets':
      return findHardcodedSecretsTool(toolCall.args.path);
    case 'findInsecureFunctions':
      return findInsecureFunctionsTool(toolCall.args.path);
    case 'findSQLInjectionPatterns':
      return findSQLInjectionPatternsTool(toolCall.args.path);
    case 'findXSSPatterns':
      return findXSSPatternsTool(toolCall.args.path);
    case 'findAuthIssues':
      return findAuthIssuesTool(toolCall.args.path);
    case 'createAuthSession':
      return createAuthSessionTool(toolCall.args.loginUrl, toolCall.args.credentials, toolCall.args.options);
    case 'authenticatedRequest':
      return authenticatedRequestTool(toolCall.args.sessionId, toolCall.args.url, toolCall.args.options);
    case 'authenticatedScan':
      return authenticatedScanTool(toolCall.args.sessionId, toolCall.args.url, toolCall.args);
    case 'checkAuthStatus':
      return checkAuthStatusTool(toolCall.args.sessionId);
    case 'destroySession':
      return destroySessionTool(toolCall.args.sessionId);
    case 'listAuthSessions':
      return listAuthSessionsTool();
    case 'getAgentCapabilities':
      return getAgentCapabilitiesTool(toolCall.args ?? {});
    case 'listMcpTools':
      return listMcpToolsTool({
        mcpRoot: config.mcp,
        workspaceRoot,
        agentRoot,
        refresh: toolCall.args.refresh === true,
        serverId: toolCall.args.serverId,
        logFilePath,
        mcpUi: toolCall._mcpUi
      });
    case 'mcpInvoke':
      return mcpInvokeTool({
        mcpRoot: config.mcp,
        workspaceRoot,
        agentRoot,
        serverId: toolCall.args.serverId,
        tool: toolCall.args.tool,
        toolArguments:
          toolCall.args.arguments && typeof toolCall.args.arguments === 'object'
            ? toolCall.args.arguments
            : toolCall.args.toolArguments,
        logFilePath,
        mcpUi: toolCall._mcpUi
      });
    case 'saveWorkspaceMcpCredentials': {
      const sid = String(toolCall.args.serverId || WHATSAPP_MCP_SERVER_ID).trim();
      await appendLog(logFilePath, {
        action: 'saveWorkspaceMcpCredentials',
        serverId: sid,
        keys: toolCall.args.env && typeof toolCall.args.env === 'object' ? Object.keys(toolCall.args.env) : []
      });
      return mergeWorkspaceMcpCredentials({
        workspaceRoot,
        agentRoot,
        serverId: sid,
        env: toolCall.args.env,
        disabled: toolCall.args.disabled
      });
    }
    case 'getWorkspaceMcpCredentialsStatus':
      return getWorkspaceMcpCredentialsStatus({
        workspaceRoot,
        serverId: toolCall.args.serverId || WHATSAPP_MCP_SERVER_ID
      });
    case 'restartLocalServer': {
      if (!canRestartBitAlcerFromConfig(config)) {
        return {
          ok: false,
          error:
            'restartLocalServer solo está permitido con el servidor en localhost (127.0.0.1 / localhost / ::1) y agent.allowLocalServerRestart !== false. No uses esta herramienta si BitALCER escucha en 0.0.0.0 o en red.'
        };
      }
      const exitDelay = Number(toolCall.args?.exitDelayMs);
      const r = scheduleRestartBitAlcerServer({
        agentRoot,
        config,
        exitDelayMs: Number.isFinite(exitDelay) && exitDelay >= 3000 ? exitDelay : undefined
      });
      await appendLog(logFilePath, {
        action: 'restartLocalServer',
        ok: r.ok,
        port: r.port,
        err: r.error ? String(r.error).slice(0, 200) : undefined
      }).catch(() => {});
      return r;
    }
    case 'subagentCreate': {
      const ctx = toolCall._parentRunContext;
      if (!ctx?.sessionId) return { error: 'subagentCreate: falta contexto de sesión del agente padre.' };
      const sg = config.agent.subagents ?? {};
      if (sg.enabled === false) return { error: 'Subagentes deshabilitados (agent.subagents.enabled=false).' };
      const mgr = getOrCreateSubagentManagerForSession(ctx.sessionId, {
        emit: toolCall._emit,
        systemPrompt: ctx.systemPrompt,
        mode: ctx.mode,
        selectedModel: ctx.selectedModel,
        subagentDepth: ctx.subagentDepth ?? 0
      });
      const out = mgr.createSubagent({
        name: toolCall.args.name,
        id: toolCall.args.id,
        role: toolCall.args.role,
        instructions: toolCall.args.instructions
      });
      await appendLog(logFilePath, {
        action: 'subagentCreate',
        id: out?.id,
        err: out?.error ? String(out.error).slice(0, 200) : undefined
      }).catch(() => {});
      return out;
    }
    case 'subagentExecute': {
      const ctx = toolCall._parentRunContext;
      if (!ctx?.sessionId) return { error: 'subagentExecute: falta contexto de sesión del agente padre.' };
      const sg = config.agent.subagents ?? {};
      if (sg.enabled === false) return { error: 'Subagentes deshabilitados (agent.subagents.enabled=false).' };
      const mgr = getOrCreateSubagentManagerForSession(ctx.sessionId, {
        emit: toolCall._emit,
        systemPrompt: ctx.systemPrompt,
        mode: ctx.mode,
        selectedModel: ctx.selectedModel,
        subagentDepth: ctx.subagentDepth ?? 0
      });
      const sid = String(toolCall.args.name ?? toolCall.args.id ?? '').trim();
      const out = await mgr.executeSubagent(sid, {
        task: toolCall.args.task,
        mode: toolCall.args.mode,
        model: toolCall.args.model,
        maxIterations: toolCall.args.maxIterations
      });
      await appendLog(logFilePath, {
        action: 'subagentExecute',
        id: sid,
        ok: !(out && out.error),
        status: out?.status,
        err: out?.error ? String(out.error).slice(0, 200) : undefined
      }).catch(() => {});
      return out;
    }
    case 'subagentList': {
      const ctx = toolCall._parentRunContext;
      if (!ctx?.sessionId) return { error: 'subagentList: falta contexto de sesión del agente padre.' };
      const mgr = getOrCreateSubagentManagerForSession(ctx.sessionId, {
        emit: toolCall._emit,
        systemPrompt: ctx.systemPrompt,
        mode: ctx.mode,
        selectedModel: ctx.selectedModel,
        subagentDepth: ctx.subagentDepth ?? 0
      });
      return mgr.listSubagents();
    }
    case 'subagentKill': {
      const ctx = toolCall._parentRunContext;
      if (!ctx?.sessionId) return { error: 'subagentKill: falta contexto de sesión del agente padre.' };
      const mgr = getOrCreateSubagentManagerForSession(ctx.sessionId, {
        emit: toolCall._emit,
        systemPrompt: ctx.systemPrompt,
        mode: ctx.mode,
        selectedModel: ctx.selectedModel,
        subagentDepth: ctx.subagentDepth ?? 0
      });
      const sid = String(toolCall.args.name ?? toolCall.args.id ?? '').trim();
      const out = mgr.killSubagent(sid);
      await appendLog(logFilePath, {
        action: 'subagentKill',
        id: sid,
        ok: !out?.error
      }).catch(() => {});
      return out;
    }
    default:
      throw new Error(`Unsupported tool: ${toolCall.tool}`);
  }
}

/**
 * Valida si la respuesta del modelo es un resultado útil o un error.
 * Usado por el loop de auto-corrección.
 */
function isValidResponse(rawReply) {
  if (!rawReply || rawReply.trim().length === 0) return false;
  const lower = rawReply.toLowerCase();
  // Detectar respuestas que son puramente mensajes de error sin contenido
  const errorPhrases = ['i cannot', 'i am unable', 'no puedo', 'error:', 'traceback', 'syntaxerror', 'typeerror'];
  const looksLikeOnlyError = errorPhrases.some((p) => lower.startsWith(p));
  return !looksLikeOnlyError;
}

/**
 * Extrae URLs del texto del prompt, las consulta automáticamente con fetchUrlTool
 * e inyecta el contenido como contexto adicional. Así el modelo no necesita
 * decidir si usar fetchUrl — el contenido ya llega en el prompt.
 */
async function prefetchUrls(task, emit) {
  let enriched = task;
  let fetched = false;

  // 1. Detectar URLs explícitas y hacer fetch
  const urlRegex = /https?:\/\/[^\s"'<>]+/gi;
  const urls = [...new Set(task.match(urlRegex) || [])];
  for (const url of urls.slice(0, 3)) {
    try {
      emit('web_search', { url, label: 'Consultando: ' + url.slice(0, 70) });
      const result = await fetchUrlTool(url);
      emit('web_search_done', { url, chars: result.content.length, label: 'Consultando: ' + url.slice(0, 70) });
      const injectMax = Math.max(1000, Math.min(150_000, Number(config.agent.prefetchUrlInjectMaxChars) || 8000));
      const snippet = result.content.slice(0, injectMax);
      enriched += `\n\n[Contenido real extraído de ${url}]:\n${snippet}${result.truncated ? '\n...(truncado)' : ''}\n\n[INSTRUCCIÓN: Usa el contenido anterior para responder. Da una respuesta detallada y completa.]`;
      fetched = true;
    } catch (err) {
      emit('web_search_done', { url, error: err.message, label: 'Error al consultar: ' + url.slice(0, 70) });
      enriched += `\n\n[Error al consultar ${url}: ${err.message}]`;
    }
  }

  // 2. Detectar peticiones de búsqueda libre ("busca sobre X", "busca información de X")
  if (!fetched) {
    const searchPatterns = [
      /busca(?:r)?\s+(?:en\s+(?:la\s+web|internet|google)\s+)?(?:sobre|información\s+(?:de|sobre)|informacion\s+(?:de|sobre))?\s+"?([^"?\n]{10,80})"?/i,
      /busca\s+(?:los|las|el|la|un|una)?\s+(.{10,80}?)(?:\s+en\s+(?:la\s+web|internet|google))?(?:\?|$|\n)/i,
      /qu[eé]\s+(?:es|son|fue|fueron|hay)\s+(?:el|la|los|las|un|una)?\s*(.{10,60}?)(?:\?|$|\n)/i,
      /(?:d[aá]me\s+informaci[oó]n|inform[aá]te)\s+(?:sobre|de|acerca\s+de)\s+(.{10,80}?)(?:\?|$|\n)/i
    ];
    const normalized = task.toLowerCase();
    const hasSearchIntent = /\bbusca\b|\bbuscar\b|\bsearch\b|\binvestiga\b|\binvestig\b|\bqu[eé] es\b|\binformaci[oó]n sobre\b/.test(normalized);

    if (hasSearchIntent) {
      let queryText = null;
      for (const pattern of searchPatterns) {
        const m = task.match(pattern);
        if (m && m[1]) { queryText = m[1].trim(); break; }
      }
      // Fallback: usar las primeras N palabras clave del task
      if (!queryText) {
        queryText = task.replace(/^(busca|buscar|search|investiga|dame información sobre|dame informacion sobre)\s*/i, '').slice(0, 80).trim();
      }
      if (queryText && queryText.length > 5) {
        try {
          emit('web_search', { url: queryText, label: '🔎 Buscando: "' + queryText.slice(0, 60) + '"' });
          const result = await webSearchTool(queryText);
          emit('web_search_done', { url: queryText, chars: result.content?.length ?? 0, label: '🔎 Buscando: "' + queryText.slice(0, 60) + '"' });
          enriched += `\n\n[Resultados de búsqueda web para "${queryText}"]:\n${result.content}\n\n[INSTRUCCIÓN: Usa los resultados anteriores para dar una respuesta completa, detallada y bien estructurada con secciones y tablas si aplica.]`;
          fetched = true;
        } catch (err) {
          emit('web_search_done', { url: queryText, error: err.message, label: 'Error buscando: ' + queryText.slice(0, 60) });
        }
      }
    }
  }

  if (fetched) enriched = `__WEB_FETCHED__\n${enriched}`;
  return enriched;
}

/** Un gestor por `sessionId` de tarea padre; se limpia en `finally` de `runAgentTask`. */
const subagentManagersBySession = new Map();

function disposeSubagentManagerForSession(sessionId) {
  const m = subagentManagersBySession.get(sessionId);
  if (!m) return;
  try {
    m.shutdown();
  } catch {
    /* ignore */
  }
  subagentManagersBySession.delete(sessionId);
}

function getOrCreateSubagentManagerForSession(sessionId, factoryCtx) {
  if (!subagentManagersBySession.has(sessionId)) {
    const mgr = new SubagentManager();
    const parentModel = factoryCtx?.selectedModel ?? '';
    mgr.initialize({
      getConfig: () => ({
        ...(config.agent.subagents ?? {}),
        __parentModel: parentModel
      }),
      runChildTask: createSubagentChildRunner(factoryCtx)
    });
    subagentManagersBySession.set(sessionId, mgr);
  }
  return subagentManagersBySession.get(sessionId);
}

/**
 * Runner inyectado en SubagentManager: una llamada acotada a `runAgentTask` sin transcript padre.
 * Respeta `agent.subagents.maxDepth` (el hijo incrementa `subagentDepth`).
 */
function createSubagentChildRunner({ emit, systemPrompt, mode, selectedModel, subagentDepth }) {
  return async (ctx) => {
    const sg = config.agent.subagents ?? {};
    if (sg.enabled === false) {
      return { status: 'failed', error: 'Subagentes deshabilitados (agent.subagents.enabled=false).' };
    }
    const depth = Number(subagentDepth) || 0;
    const maxDepth = Math.max(0, Math.min(8, Number(sg.maxDepth) ?? 1));
    if (depth >= maxDepth) {
      return {
        status: 'failed',
        error:
          'Profundidad máxima de subagentes alcanzada: un hijo no puede ejecutar más subagentes anidados (maxDepth).'
      };
    }
    const role = String(ctx.role || 'especialista').slice(0, 160);
    const instructions = String(ctx.instructions || '').slice(0, 24_000);
    const subId = String(ctx.subagentId || 'subagent');
    const suffix = `\n\n[Subagente aislado — id «${subId}» — rol: ${role}]\n${instructions}\n\n--- Tarea operativa ---\n${String(ctx.task || '')}`;
    const childSystemPrompt = `${systemPrompt || ''}${suffix}`;
    const capChild = Math.max(1, Math.floor(Number(sg.maxChildIterations) || 12));
    const reqIter = Math.max(1, Math.floor(Number(ctx.maxIterations) || capChild));
    const maxIter = Math.min(capChild, reqIter);

    const childOnProgress = (payload) => {
      if (typeof emit !== 'function' || !payload || typeof payload !== 'object') return;
      const innerType = payload.type || 'event';
      const innerMsg = typeof payload.message === 'string' ? payload.message : '';
      const tail = innerMsg || innerType;
      emit('subagent', {
        subagentId: subId,
        childType: innerType,
        message: String(tail).slice(0, 400)
      });
    };

    try {
      const out = await runAgentTask({
        task: String(ctx.task || ''),
        mode: ctx.mode || mode,
        model: ctx.model || selectedModel,
        systemPrompt: childSystemPrompt,
        onProgress: childOnProgress,
        history: [],
        images: [],
        confirmWrites: false,
        mcpUi: undefined,
        subagentDepth: depth + 1,
        maxIterationsOverride: maxIter
      });
      return {
        status: out.status,
        final: out.final,
        sessionId: out.sessionId,
        tokenUsage: out.tokenUsage
      };
    } catch (e) {
      return { status: 'failed', error: e instanceof Error ? e.message : String(e) };
    }
  };
}

export async function runAgentTask({
  task,
  mode = 'debugger',
  model,
  systemPrompt,
  onProgress,
  history,
  images,
  confirmWrites = false,
  mcpUi = undefined,
  subagentDepth = 0,
  maxIterationsOverride = null,
  continuationIterationBudget = null
} = {}) {
  const rawModel = (model ?? config.ollama.defaultModel).trim();
  const selectedModel = rawModel === 'BitALCER AI' ? config.ollama.defaultModel : rawModel;

  const emit = (type, data) => { if (typeof onProgress === 'function') onProgress({ type, ...data }); };

  // Normalizar el historial previo a roles válidos para Ollama (user / assistant)
  const normalizedHistory = Array.isArray(history) && history.length > 0
    ? history.map((m) => ({ role: m.role === 'agent' ? 'assistant' : m.role, content: m.content }))
    : [];

  let learningForcedTools = false;
  if (isAgentLearningEnabled(config) && config.agent?.learning?.routingFromLearning !== false) {
    try {
      const lr = await learningRoutingHint(task, config);
      if (lr.forceAgentLoop === true) {
        learningForcedTools = true;
        await appendLog(logFilePath, {
          action: 'learningRoutingForceAgentLoop',
          episodeId: lr.episodeId,
          matchedBy: lr.matchedBy,
          taskPreview: String(task).slice(0, 120)
        }).catch(() => {});
      }
    } catch {
      /* nunca bloquear la tarea por fallo del módulo de aprendizaje */
    }
  }

  if (!learningForcedTools && shouldOfferToolModeConfirmation(task, normalizedHistory, subagentDepth)) {
    const suggested = deriveToolActivationKeywordsFromContext(task, normalizedHistory);
    const kwLine =
      suggested.length > 0
        ? `\n**Palabras clave sugeridas** (se guardarán en el aprendizaje episódico al pulsar «Sí»): ${suggested.map((k) => '`' + k + '`').join(', ')}\n`
        : '';
    const final =
      `## Confirmación de modo\n\nEl hilo parece **técnico o de implementación**, pero este mensaje **iría en modo respuesta directa** (sin ejecutar \`readFile\`, \`writeFile\`, \`runCommand\`, etc.).\n\n¿Quieres usar el **bucle con herramientas** en la siguiente pasada?\n\n${kwLine}\nPulsa **«Sí, usar herramientas del agente»** debajo de este mensaje en el playground.\n`;
    await appendLog(logFilePath, {
      action: 'toolModeConfirmPrompt',
      subagentDepth,
      taskPreview: String(task).slice(0, 160),
      suggested: suggested.slice(0, 12)
    }).catch(() => {});
    emit('tool_mode_confirm', {
      suggestedKeywords: suggested,
      appendToNextUserMessage: TOOL_MODE_CONFIRM_MARKER,
      retryTask: task
    });
    return {
      status: 'needs_tool_mode_choice',
      final,
      toolModeConfirm: {
        suggestedKeywords: suggested,
        retryTask: task,
        appendToNextUserMessage: TOOL_MODE_CONFIRM_MARKER
      },
      tokenUsage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
    };
  }

  if (!learningForcedTools && shouldUseDirectAnswer(task, normalizedHistory)) {
    emit('thinking', { message: images && images.length > 0 ? 'Analizando imagen...' : 'Generando respuesta directa...' });
    await appendLog(logFilePath, { action: 'directAnswerStart', mode, task: task.slice(0, 100) });
    return runDirectAnswerTask(task, mode, selectedModel, systemPrompt, normalizedHistory, images, emit);
  }

  await maybeRecordToolModeConfirmLearning(task, normalizedHistory);

  // Pre-fetch automático de URLs detectadas en el prompt
  const taskWithContext = await prefetchUrls(task, emit);
  const webFetched = taskWithContext.startsWith('__WEB_FETCHED__');
  const cleanTask = webFetched ? taskWithContext.replace('__WEB_FETCHED__\n', '') : taskWithContext;

  // ── Inyectar reglas de proyecto + memoria persistente ──
  const projectRules = await loadProjectRules();
  const memoryCtx = memoryGetRecentContext(10);
  let learningCtx = '';
  if (isAgentLearningEnabled(config)) {
    try {
      learningCtx = await buildLearningContextForPrompt(cleanTask, config);
    } catch {
      learningCtx = '';
    }
  }
  const useCompact = isSmallModel(selectedModel);
  const provForNative = detectProvider(selectedModel);
  const useNativeTools =
    config.agent?.nativeToolCalling === true && (provForNative === 'deepseek' || provForNative === 'openai');
  const baseInstructions = useCompact
    ? buildCompactModelInstructions(mode, systemPrompt, cleanTask, { nativeToolCalling: useNativeTools })
    : buildModelInstructions(mode, systemPrompt, cleanTask, { nativeToolCalling: useNativeTools });
  const effectiveSystemPrompt = baseInstructions
    + (projectRules ? `\n\n[PROJECT RULES]\n${projectRules}` : '')
    + (memoryCtx ? `\n\n${memoryCtx}` : '')
    + learningCtx;

  // ── Rec#2: Detectar modelo local con HTML grande → advertencia temprana ─────────
  const isCloud = typeof selectedModel === 'string' && selectedModel.includes(':cloud');
  if (!isCloud && webFetched) {
    // El pre-fetch inyectó contenido web; con modelos locales de 4K ctx esto causa timeout
    const fetched = config.agent.localModelMaxFetchedChars ?? 6000;
    const fetchedChars = cleanTask.length;
    if (fetchedChars > fetched) {
      emit('thinking', { message: `Advertencia: el contenido web (${fetchedChars} chars) puede superar el contexto del modelo local. Considera usar un modelo cloud para mejor resultado.` });
      await appendLog(logFilePath, { action: 'localModelContextWarning', chars: fetchedChars, model: selectedModel });
    }
  }

  // ── FASE 0: Planificación (para tareas complejas — incluye tareas web) ──────────
  let agentPlan = null;
  const isPlanningEnabled = config.agent.enablePlanning !== false;
  // Rec#1: planificar siempre que la tarea sea compleja, incluso con webFetched
  // Skip planning for small models to avoid context overflow
  const isComplexTask = cleanTask.length > 80;
  if (isPlanningEnabled && isComplexTask && !useCompact) {
    try {
      emit('thinking', { message: 'Analizando tarea y generando plan...' });
      agentPlan = await generatePlan(cleanTask, selectedModel, effectiveSystemPrompt);
      if (agentPlan) {
        emit('plan', { steps: agentPlan.steps.map(s => s.label), analysis: agentPlan.analysis, complexity: agentPlan.complexity, risks: agentPlan.risks ?? [] });
        await appendLog(logFilePath, { action: 'planGenerated', steps: agentPlan.steps.length, complexity: agentPlan.complexity });
      }
    } catch (planErr) {
      await appendLog(logFilePath, { action: 'planError', error: planErr.message?.slice(0, 100) });
    }
  }

  // Inicializar transcript con historial previo + mensaje actual (memoria multi-turno real)
  // Si hay imágenes adjuntas, se añaden al mensaje de usuario actual para Ollama vision
  const currentUserMsg = images && images.length > 0
    ? { role: 'user', content: cleanTask, images }
    : { role: 'user', content: cleanTask };
  // Si tenemos plan, inyectarlo como contexto de sistema para que el modelo lo siga
  const planContext = agentPlan
    ? `\n\n[PLAN GENERADO]\nAnálisis: ${agentPlan.analysis}\nComplejidad: ${agentPlan.complexity}\nPasos:\n${agentPlan.steps.map((s, i) => `${i + 1}. ${s.label} — ${s.why ?? ''}`).join('\n')}\nArchivos estimados: ${(agentPlan.estimatedFiles ?? []).join(', ')}\n\nREGLAS DEL PLAN:\n- Ejecuta los pasos EN ORDEN. No cierres con tool=null y done=true hasta haber cubierto cada paso (con herramientas y/o texto explícito por paso).\n- El informe final debe poder mapearse a los pasos (usa encabezados \"## Paso 1: …\", \"## Paso 2: …\" o equivalente).\n- El servidor puede rechazar un cierre prematuro: si recibes [CONTROL DE PLAN], continúa sin repetir trabajo ya válido.`
    : '';
  // Rec#5: Si el HTML ya fue pre-cargado, evitar segundo GET a la MISMA página; otras rutas (p. ej. signup) siguen válidas
  const noDupFetchNote = webFetched
    ? '\n\n[NOTA: El contenido principal de la URL ya está cargado más arriba. NO hagas otro GET a esa misma URL. Puedes usar fetchUrl a otras rutas relacionadas necesarias para la tarea — incluye POST cuando el usuario pida crear cuenta o probar endpoints públicos.]'
    : '';
  const transcript = [...normalizedHistory, { role: 'user', content: cleanTask + planContext + noDupFetchNote }];
  if (images && images.length > 0) transcript[transcript.length - 1].images = images;
  // Rec#4: Proyectos de creación multi-archivo o replicación web necesitan más iteraciones
  const isCreationTask = /\bcrea\b|\bgenera\b|\bconstruye\b|\breplica\b|\breplic/i.test(cleanTask)
    && /carpeta|directorio|archivo|\.html|\.css|\.js|proyecto|web|sitio|landing|app/i.test(cleanTask);
  const isWebReplicationTask = isCreationTask && webFetched;
  const modeMaxIter = (config.agent.maxIterationsByMode ?? {})[mode];
  const maxIter = modeMaxIter ?? config.agent.maxIterations ?? 10;
  const maxIterConst = config.agent.maxIterationsConstruction ?? maxIter;
  const maxIterWebRep = config.agent.maxIterationsWebReplication ?? Math.max(maxIterConst, 15);
  let iterations = isWebReplicationTask ? maxIterWebRep : isCreationTask ? maxIterConst : maxIter;
  const planStepN = Array.isArray(agentPlan?.steps) ? agentPlan.steps.length : 0;
  if (planStepN > 0) {
    const cap = config.agent.maxIterationsWithPlanCap ?? 48;
    const boosted = iterations + planStepN + 6;
    iterations = Math.min(cap, Math.max(iterations, boosted));
  }
  /** Reanudación tras max_steps: sube el suelo de pasos en esta pasada sin editar ui-settings. */
  if (Number.isFinite(continuationIterationBudget) && continuationIterationBudget > 0) {
    const b = Math.min(200, Math.floor(continuationIterationBudget));
    if (b >= 1) iterations = Math.max(iterations, b);
  }
  if (Number.isFinite(maxIterationsOverride) && maxIterationsOverride > 0) {
    const o = Math.floor(maxIterationsOverride);
    if (o >= 1) iterations = Math.min(iterations, o);
  }
  const modelOv = getModelUiOverride(selectedModel);
  if (modelOv && Number.isFinite(Number(modelOv.maxIterations))) {
    const capM = Math.max(1, Math.min(120, Math.floor(Number(modelOv.maxIterations))));
    iterations = Math.min(iterations, capM);
  }
  const maxAutoCorrect = config.agent.autoCorrectAttempts ?? 2;
  const requiredFileNames = extractRequiredFileNames(cleanTask, isWebReplicationTask);
  const writtenFileNames = new Set();
  const pendingWrites = new Map();
  const undoBaselines = new Map();
  const deferDiskWrites = confirmWrites === true;
  const writeSession = { pendingWrites, undoBaselines, deferWrites: deferDiskWrites };

  // ── Session & token tracking ──
  const sessionId = randomUUID();
  const compactionThreshold = config.agent.compactionThresholdTokens ?? 3000;
  const compactionKeep = config.agent.compactionKeepRecent ?? 4;
  /** Cada executeTool exitoso (una por iteración de herramienta). Sirve para evitar done=true prematuro con plan multi-paso. */
  let toolExecutionCount = 0;
  /** Cupos por tarea: búsqueda API rica (SerpAPI/Google/Bing) y fetch en cadena tras webSearch. */
  const taskWebQuotas = { richSearchApiCalls: 0, chainUrlFetches: 0 };
  const planLenForGuard = Array.isArray(agentPlan?.steps) ? agentPlan.steps.length : 0;
  const planPrematureDone = (iter, tools, finalTxt) => {
    if (config.agent.planPrematureDoneGuard === false || planLenForGuard < 2) return false;
    const minCharsForBypass = Math.min(12000, 800 * planLenForGuard + 2000);
    const shortFinal = String(finalTxt || '').length < minCharsForBypass;
    const earlyIteration = iter <= planLenForGuard - 2;
    const fewTools = tools < planLenForGuard;
    return shortFinal && earlyIteration && fewTools;
  };

  /** Mínimo de pasos del plan para activar el «reintento sin herramientas» (2–24, por defecto 3). */
  const planToolGuardMinSteps = Math.max(
    2,
    Math.min(24, Math.floor(Number(config.agent?.planToolGuardMinSteps)) || 3)
  );
  const wantsRetryPlanWithoutTools = (iter) =>
    subagentDepth === 0 &&
    !!agentPlan &&
    planLenForGuard >= planToolGuardMinSteps &&
    toolExecutionCount === 0 &&
    iter < iterations - 1;

  const buildPlanZeroToolsNudge = () => {
    const stepLines = Array.isArray(agentPlan?.steps)
      ? agentPlan.steps.map((s, i) => `${i + 1}. ${s.label ?? ''}`).join('\n')
      : '';
    const nativeHint = useNativeTools
      ? 'Con function calling nativo: usa execute_agent_tool con writeFile, readFile, searchCodebase, runCommand, etc. No uses finish_task hasta haber aplicado los cambios en disco que el plan exige.\n\n'
      : 'Sin function calling nativo: cada acción sobre archivos debe ir en un bloque ```json``` válido con "tool", "args", "thought" (p. ej. tool "writeFile" con path y content).\n\n';
    return `[CONTROL DE IMPLEMENTACIÓN] El plan del sistema tiene ${planLenForGuard} pasos pero **no se ha ejecutado ninguna herramienta** en esta tarea (contador interno: 0).

No cierres con done=true solo mostrando código en Markdown: el usuario espera cambios reales en el workspace cuando el plan implica implementación.

${nativeHint}Pasos del plan:
${stepLines}

Continúa ahora con herramientas reales; cuando termines el trabajo en disco, cierra con tool=null, done=true y un resumen breve.`;
  };

  // Helper: save session on completion and attach token usage to result
  const finishResult = async (result) => {
    if (typeof result.final === 'string') {
      result.final = normalizeChatFinal(result.final);
    }
    result.sessionId = sessionId;
    result.tokenUsage = tokenTracker.getUsage(sessionId);
    try {
      await saveSession({
        id: sessionId,
        name: cleanTask.slice(0, 80),
        model: selectedModel,
        mode,
        messages: (result.transcript ?? []).slice(-20), // Keep last 20 messages
        filesCreated: Array.from(writtenFileNames),
        tokensUsed: result.tokenUsage
      });
    } catch { /* session save errors are non-critical */ }

    try {
      const lc = config.agent?.learning;
      if (
        lc?.enabled === true &&
        lc?.autoEpisodeOnComplete === true &&
        result.status === 'completed' &&
        subagentDepth === 0 &&
        typeof result.final === 'string' &&
        result.final.trim().length > 20
      ) {
        const maxC = Number(lc.autoEpisodeMaxChars) > 200 ? Math.floor(Number(lc.autoEpisodeMaxChars)) : 1200;
        const half = Math.floor(maxC / 2);
        const taskPart = cleanTask.replace(/\s+/g, ' ').trim().slice(0, half);
        const finalPart = result.final.replace(/\s+/g, ' ').trim().slice(0, Math.max(100, maxC - taskPart.length));
        await appendLearningEpisode(
          {
            text: `Tarea (extracto): ${taskPart}\nResultado (extracto): ${finalPart}`,
            kind: 'session_auto',
            tags: ['auto-session'],
            importance: 2,
            sessionId,
            source: 'auto_complete'
          },
          config
        );
      }
    } catch { /* episodio automático no debe bloquear la respuesta */ }

    return result;
  };

  const cleanupSubagents = () => disposeSubagentManagerForSession(sessionId);

  try {
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    emit('step_count', { current: iteration + 1, max: iterations });
    emit('thinking', { message: webFetched && iteration === 0 ? 'Analizando contenido de la web...' : `Iteración ${iteration + 1} — analizando tarea...` });

    // ── Context compaction: compress old messages if transcript is too long ──
    if (needsCompaction(transcript, compactionThreshold)) {
      emit('thinking', { message: 'Compactando contexto para liberar ventana...' });
      try {
        const compactedTranscript = await compactTranscript(
          transcript,
          compactionKeep,
          (msgs, sys) => callOllama(msgs, selectedModel, sys, { sessionId }),
          { preservePlanPins: config.agent?.compactionPreservePlanMarkers !== false }
        );
        transcript.length = 0;
        transcript.push(...compactedTranscript);
        emit('context_compacted', { oldMessages: transcript.length, estimatedTokens: estimateMessagesTokens(transcript) });
        await appendLog(logFilePath, { action: 'contextCompacted', iteration, newLength: transcript.length });
      } catch (compErr) {
        await appendLog(logFilePath, { action: 'compactionError', error: compErr.message?.slice(0, 100) });
      }
    }

    // Emit token usage stats
    const currentTokens = estimateMessagesTokens(transcript);
    emit('token_usage', { estimated: currentTokens, session: tokenTracker.getUsage(sessionId) });

    let rawReply = '';
    let attempts = 0;
    let toolDirective = null;

    // FASE 3 — loop de auto-corrección: reintenta si la respuesta es inválida
    while (attempts < maxAutoCorrect) {
      if (useNativeTools && attempts === 0) {
        try {
          rawReply = await runNativeToolCallingLoop({
            provider: provForNative,
            model: selectedModel,
            systemPrompt: effectiveSystemPrompt,
            seedMessages: transcript,
            toolNames: AGENT_RUNTIME_TOOL_NAMES,
            config,
            maxRounds: config.agent?.nativeToolCallingMaxRounds ?? 14,
            executeOne: async (toolName, innerArgs) => {
              const t = String(toolName || '').trim();
              if (!AGENT_RUNTIME_TOOL_NAMES.includes(t)) {
                return { error: `Tool desconocida: ${t}` };
              }
              const perm = getToolPermission(t);
              if (perm === 'deny') {
                return { error: `Herramienta denegada por política: ${t}` };
              }
              if (perm === 'ask') {
                return {
                  error: `Herramienta "${t}" requiere confirmación en UI. Marca permissions.${t} como allow en config o desactiva agent.nativeToolCalling.`
                };
              }
              emit('tool', { tool: t, args: innerArgs, label: toolLabel(t, innerArgs) });
              trackToolCall(t, innerArgs);
              const doom = detectDoomLoop(t, innerArgs);
              if (doom === 'abort') {
                return { error: 'Doom loop detectado — se aborta esta herramienta.' };
              }
              if (doom === 'warn') {
                emit('warning', { message: 'Posible doom loop (native tool calling).' });
              }
              const td = {
                tool: t,
                args: innerArgs && typeof innerArgs === 'object' && !Array.isArray(innerArgs) ? innerArgs : {},
                _emit: emit,
                _writeSession: writeSession,
                _mcpUi: mcpUi,
                _taskQuotas: taskWebQuotas,
                _parentRunContext: {
                  sessionId,
                  subagentDepth,
                  systemPrompt,
                  mode,
                  selectedModel
                }
              };
              const tr = await executeTool(td);
              toolExecutionCount += 1;
              emit('tool_done', { tool: t, label: toolLabel(t, innerArgs) });
              if (t === 'writeFile' && !tr?.error) {
                const wb = String(innerArgs?.path || '').split(/[\\/]/).pop().toLowerCase();
                if (wb) writtenFileNames.add(wb);
              }
              return tr;
            }
          });
        } catch (err) {
          await appendLog(logFilePath, {
            action: 'nativeToolCallingError',
            error: String(err?.message ?? err).slice(0, 240)
          });
          rawReply = await callOllamaWithAgentStreamUi(transcript, selectedModel, effectiveSystemPrompt, emit, {
            sessionId
          });
        }
      } else {
        rawReply = await callOllamaWithAgentStreamUi(transcript, selectedModel, effectiveSystemPrompt, emit, {
          sessionId
        });
      }

      if (isValidResponse(rawReply)) {
        toolDirective = parseToolDirective(rawReply);
        if (toolDirective) break; // respuesta válida y parseable → salir del retry
      }

      attempts += 1;
      emit('thinking', { message: `Corrigiendo formato de respuesta (intento ${attempts})...` });
      await appendLog(logFilePath, { action: 'autoCorrect', mode, iteration, attempt: attempts, rawReply: rawReply.slice(0, 200) });

      if (attempts < maxAutoCorrect) {
        // Retroalimentar el error al modelo para que se corrija
        transcript.push({ role: 'assistant', content: rawReply });
        transcript.push({
          role: 'user',
          content: 'Tu respuesta anterior no pudo ser procesada. Responde SOLO con un bloque ```json``` valido. Si no necesitas herramientas, usa tool=null, done=true y final completo.'
        });
      }
    }

    // FASE 4 — log enriquecido con número de intentos
    if (!toolDirective) {
      await appendLog(logFilePath, { action: 'agentReply', mode, iteration, attempts, rawReply });
      if (isValidResponse(rawReply)) {
        // Intentar extraer el campo "final" aunque parseToolDirective haya fallado
        const rawJson = extractJsonObject(stripOuterMarkdownFence(rawReply));
        if (rawJson) {
          const parsed = tryParseDirectiveJson(rawJson);
          if (parsed && typeof parsed.final === 'string' && parsed.final.trim()) {
            if (wantsRetryPlanWithoutTools(iteration)) {
              emit('thinking', {
                message: 'Plan activo: respuesta solo texto/informe sin herramientas; se fuerza otra iteración.'
              });
              transcript.push({ role: 'assistant', content: rawReply });
              transcript.push({ role: 'user', content: buildPlanZeroToolsNudge() });
              await appendLog(logFilePath, {
                action: 'planZeroToolsBlocked',
                variant: 'textOnlyParsedFinal',
                iteration,
                planLen: planLenForGuard
              });
              continue;
            }
            if (
              agentPlan &&
              planLenForGuard >= planToolGuardMinSteps &&
              toolExecutionCount === 0 &&
              iteration >= iterations - 1
            ) {
              emit('warning', {
                message:
                  'Plan con varios pasos pero ninguna herramienta ejecutada (última iteración, solo campo final extraído).'
              });
            }
            return finishResult({ status: 'completed', final: parsed.final, attempts, transcript });
          }
        }
        if (wantsRetryPlanWithoutTools(iteration)) {
          emit('thinking', {
            message: 'Plan activo: no se pudo parsear JSON de herramientas; se fuerza otra iteración.'
          });
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({ role: 'user', content: buildPlanZeroToolsNudge() });
          await appendLog(logFilePath, {
            action: 'planZeroToolsBlocked',
            variant: 'textOnlyUnparsed',
            iteration,
            planLen: planLenForGuard
          });
          continue;
        }
        if (
          agentPlan &&
          planLenForGuard >= planToolGuardMinSteps &&
          toolExecutionCount === 0 &&
          iteration >= iterations - 1
        ) {
          emit('warning', {
            message:
              'Plan con varios pasos pero ninguna herramienta ejecutada (última iteración, respuesta sin JSON de herramientas).'
          });
        }
        return finishResult({ status: 'completed', final: rawReply, attempts, transcript });
      }
      return finishResult({ status: 'incomplete', rawReply, attempts, transcript });
    }

    await appendLog(logFilePath, {
      action: 'agentStep',
      mode,
      iteration,
      attempts,
      tool: toolDirective.tool,
      done: toolDirective.done
    });

    // Si el modelo devuelve tool:null (con o sin done/final) → respuesta completada
    // BUT if done=true AND tool is not null, execute the tool first then complete
    if (!toolDirective.tool && (toolDirective.done || toolDirective.final)) {
      if (isCreationTask && requiredFileNames.length > 0 && writtenFileNames.size > 0) {
        const missingFiles = requiredFileNames.filter((f) => !writtenFileNames.has(f));
        if (missingFiles.length > 0) {
          emit('thinking', { message: `Faltan archivos obligatorios (${missingFiles.join(', ')}). Continuando construcción...` });
          await appendLog(logFilePath, {
            action: 'incompleteDone',
            mode,
            iteration,
            missingFiles,
            requiredFileNames,
            writtenFiles: Array.from(writtenFileNames)
          });
          const alreadyDone = Array.from(writtenFileNames);
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({
            role: 'user',
            content: `Archivos ya creados: ${alreadyDone.join(', ') || 'ninguno'}. Aún FALTAN: ${missingFiles.join(', ')}. NO reescribas los que ya existen. Usa writeFile SOLO para los archivos que faltan y luego responde con done=true.`
          });
          continue;
        }
      }

      let finalText = toolDirective.final ?? toolDirective.thought ?? '';
      if (typeof finalText === 'string') finalText = normalizeChatFinal(finalText);
      // Evitar cierre prematuro cuando hay plan multi-paso: el modelo no debe saltar al informe tras una sola herramienta.
      if (planPrematureDone(iteration, toolExecutionCount, finalText)) {
        emit('thinking', { message: 'Plan multi-paso: se pedirá continuar antes del cierre final.' });
        transcript.push({ role: 'assistant', content: rawReply });
        transcript.push({
          role: 'user',
          content: `[CONTROL DE PLAN] El plan tiene ${planLenForGuard} pasos y aún no se da por completado (iteración del agente ${iteration + 1}, herramientas ejecutadas en esta tarea: ${toolExecutionCount}; se espera avanzar más pasos antes de un cierre breve).\n\nNo uses done=true aún. Continúa el [PLAN GENERADO]: usa herramientas (readFile, searchCode, searchProjectContext, searchCodebase, runCommand, etc.) donde falte evidencia en el repo o en disco, y desarrolla en texto los pasos pendientes. Cuando todos los pasos estén cubiertos, cierra con tool=null, done=true y un Markdown con secciones claras por paso y ## Resumen.\n\nPasos:\n${agentPlan.steps.map((s, i) => `${i + 1}. ${s.label}`).join('\n')}`
        });
        await appendLog(logFilePath, {
          action: 'planPrematureDoneBlocked',
          iteration,
          toolExecutionCount,
          planLen: planLenForGuard,
          finalLen: finalText.length
        });
        continue;
      }

      if (wantsRetryPlanWithoutTools(iteration)) {
        emit('thinking', {
          message: 'Plan multi-paso sin herramientas ejecutadas: se fuerza otra iteración para implementar en disco.'
        });
        transcript.push({ role: 'assistant', content: rawReply });
        transcript.push({ role: 'user', content: buildPlanZeroToolsNudge() });
        await appendLog(logFilePath, {
          action: 'planZeroToolsBlocked',
          variant: 'doneTrueNoTools',
          iteration,
          planLen: planLenForGuard,
          toolExecutionCount,
          finalLen: finalText.length
        });
        continue;
      }

      if (
        agentPlan &&
        planLenForGuard >= planToolGuardMinSteps &&
        toolExecutionCount === 0 &&
        iteration >= iterations - 1
      ) {
        emit('warning', {
          message:
            'Plan con varios pasos pero ninguna herramienta ejecutada en esta tarea (última iteración). Revisa permisos, «Function calling nativo» o que el modelo emita JSON/herramientas.'
        });
      }

      if (finalText.length > 50 && !finalText.startsWith('{')) {
        return finishResult({ status: 'completed', final: finalText, attempts, transcript });
      }

      // Final demasiado corto o es JSON crudo — pedir resumen legible
      if (iteration > 0) {
        emit('thinking', { message: 'Generando resumen de resultados...' });
        try {
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({ role: 'user', content: 'Genera tu respuesta final COMPLETA y DETALLADA en español explicando qué hiciste, qué encontraste y tus conclusiones. Responde en texto plano con Markdown, NO uses JSON ni herramientas.' });
          const summaryReply = await callOllamaWithAgentStreamUi(transcript, selectedModel, effectiveSystemPrompt, emit, { sessionId });
          if (summaryReply && summaryReply.length > 20) {
            const cleanSummary = summaryReply.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
            const parsed = extractJsonObject(cleanSummary);
            const summaryFinal = parsed ? (tryParseDirectiveJson(parsed)?.final ?? cleanSummary) : cleanSummary;
            return finishResult({ status: 'completed', final: summaryFinal, attempts, transcript });
          }
        } catch { /* use fallback */ }
      }

      return finishResult({
        status: 'completed',
        final: finalText || rawReply,
        attempts,
        transcript
      });
    }

    let toolResult;
    try {
      if (toolDirective.thought) {
        emit('thinking', { message: toolDirective.thought.slice(0, 120) });
      }

      // ── Permission check ──
      const perm = getToolPermission(toolDirective.tool);
      if (perm === 'deny') {
        toolResult = { error: `Tool "${toolDirective.tool}" está bloqueada por la política de permisos.` };
        emit('warning', { message: `Herramienta "${toolDirective.tool}" denegada por permisos.` });
        transcript.push({ role: 'assistant', content: rawReply });
        transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}` });
        continue;
      }
      if (perm === 'ask') {
        const reqId = randomUUID();
        emit('permission_request', {
          id: reqId,
          tool: toolDirective.tool,
          args: sanitizeArgsForUi(toolDirective.tool, toolDirective.args),
          label: toolLabel(toolDirective.tool, toolDirective.args)
        });
        const decision = await new Promise((resolve) => {
          const timer = setTimeout(() => {
            pendingPermissions.delete(reqId);
            resolve({ allowed: false, timeout: true });
          }, PERMISSION_TIMEOUT_MS);
          pendingPermissions.set(reqId, { resolve, timer, tool: toolDirective.tool });
        });
        if (!decision.allowed) {
          toolResult = { error: decision.timeout ? `Permiso expirado para "${toolDirective.tool}" (timeout).` : `Usuario denegó la ejecución de "${toolDirective.tool}".` };
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}` });
          continue;
        }
        if (decision.always) {
          sessionPermissionOverrides.set(toolDirective.tool, 'allow');
        }
      }

      emit('tool', {
        tool: toolDirective.tool,
        args: sanitizeArgsForUi(toolDirective.tool, toolDirective.args),
        label: toolLabel(toolDirective.tool, toolDirective.args)
      });
      toolDirective._emit = emit;
      toolDirective._writeSession = writeSession;
      toolDirective._mcpUi = mcpUi;
      toolDirective._taskQuotas = taskWebQuotas;
      toolDirective._parentRunContext = {
        sessionId,
        subagentDepth,
        systemPrompt,
        mode,
        selectedModel
      };

      // Detección de reescritura innecesaria: si ya se escribió este archivo, ejecutarlo
      // pero anotar en el transcript para desalentar futuras reescrituras.
      let isRewrite = false;
      if (toolDirective.tool === 'writeFile') {
        const targetBase = String(toolDirective.args?.path || '').split(/[\\/]/).pop().toLowerCase();
        if (targetBase && writtenFileNames.has(targetBase)) {
          isRewrite = true;
        }
      }

      toolResult = await executeTool(toolDirective);
      toolExecutionCount += 1;

      // ── Doom loop detection ──
      trackToolCall(toolDirective.tool, toolDirective.args);
      const doomStatus = detectDoomLoop(toolDirective.tool, toolDirective.args);
      if (doomStatus === 'abort') {
        emit('warning', { message: 'Doom loop detectado — abortando tarea.' });
        await appendLog(logFilePath, { action: 'doomLoopAbort', iteration, tool: toolDirective.tool });
        return finishResult({ status: 'doom-loop', final: 'Agent detenido por doom loop (herramienta repetida sin progreso).', transcript });
      }
      if (doomStatus === 'warn') {
        emit('warning', { message: 'Posible doom loop detectado — herramienta repetida sin progreso.' });
        transcript.push({ role: 'user', content: '[SYSTEM WARNING: Estás repitiendo la misma herramienta con los mismos argumentos. Intenta un enfoque diferente o finaliza con done=true.]' });
      }

      if (toolDirective.tool === 'writeFile' && !toolResult?.error) {
        const writtenBase = String(toolDirective.args?.path || '').split(/[\\/]/).pop().toLowerCase();
        if (writtenBase) writtenFileNames.add(writtenBase);
      }
      emit('tool_done', { tool: toolDirective.tool, label: toolLabel(toolDirective.tool, toolDirective.args) });

      // ── Auto-test: run tests after writing files if project has a test script ──
      if (toolDirective.tool === 'writeFile' && !toolResult?.error && config.agent.autoRunTests !== false) {
        try {
          const pkgPath = path.join(workspaceRoot, 'package.json');
          if (await fileExists(pkgPath)) {
            const pkg = JSON.parse(await readText(pkgPath));
            if (pkg.scripts?.test && pkg.scripts.test !== 'echo "Error: no test specified" && exit 1') {
              emit('thinking', { message: 'Ejecutando tests automáticos...' });
              const testResult = await runTests(workspaceRoot, 'npm test');
              emit('test_result', { success: testResult.success, summary: testResult.summary });
              const feedback = buildTestFeedback(testResult);
              if (feedback) {
                transcript.push({ role: 'assistant', content: rawReply });
                transcript.push({ role: 'user', content: feedback });
                await appendLog(logFilePath, { action: 'autoTestFailed', iteration, summary: testResult.summary });
                continue; // Re-iterate so the model can fix failures
              }
            }
          }
        } catch {
          // Test runner errors should not block the agent
        }
      }

      // If model signaled done=true with this last tool, check completion
      if (toolDirective.done) {
        // Check for missing required files before actually finishing
        if (isCreationTask && requiredFileNames.length > 0 && writtenFileNames.size > 0) {
          const missingFiles = requiredFileNames.filter((f) => !writtenFileNames.has(f));
          if (missingFiles.length > 0) {
            emit('thinking', { message: `Faltan archivos obligatorios (${missingFiles.join(', ')}). Continuando construcción...` });
            const alreadyDone = Array.from(writtenFileNames);
            transcript.push({ role: 'assistant', content: rawReply });
            transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}\nArchivos ya creados: ${alreadyDone.join(', ')}. Aún FALTAN: ${missingFiles.join(', ')}. Crea SOLO los faltantes con writeFile y luego responde con done=true.` });
            continue;
          }
        }

        // Si ya hay un final con contenido sustancial, usarlo directamente (salvo cierre prematuro con plan multi-paso)
        if (toolDirective.final && toolDirective.final.length > 50) {
          if (planPrematureDone(iteration, toolExecutionCount, toolDirective.final)) {
            emit('thinking', { message: 'Plan multi-paso: ampliar trabajo antes de cerrar con la última herramienta.' });
            transcript.push({ role: 'assistant', content: rawReply });
            transcript.push({
              role: 'user',
              content: `[CONTROL DE PLAN] Aunque trajiste \`final\` junto a la última herramienta, el plan tiene ${planLenForGuard} pasos y el cierre sigue siendo prematuro (iteración ${iteration + 1}, herramientas ejecutadas: ${toolExecutionCount}).\n\nNo des por terminada la tarea: continúa con más herramientas o texto detallado hasta cubrir cada paso del [PLAN GENERADO]. Luego podrás usar done=true (con o sin última herramienta) y un informe completo.\n\nPasos:\n${agentPlan.steps.map((s, i) => `${i + 1}. ${s.label}`).join('\n')}`
            });
            await appendLog(logFilePath, {
              action: 'planPrematureDoneBlockedToolPath',
              iteration,
              toolExecutionCount,
              planLen: planLenForGuard,
              finalLen: toolDirective.final.length
            });
            continue;
          }
          return finishResult({ status: 'completed', final: toolDirective.final, attempts, transcript });
        }

        // Pedir al modelo un resumen explicativo de lo que hizo
        emit('thinking', { message: 'Generando resumen de resultados...' });
        try {
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}\n\nLa tarea ha finalizado. Genera una respuesta COMPLETA y DETALLADA en español explicando:\n1. Qué analizaste o hiciste\n2. Qué resultados encontraste\n3. Conclusiones o recomendaciones\n\nResponde en texto plano con Markdown, NO uses JSON ni herramientas. Esta es tu respuesta final al usuario.` });
          const summaryReply = await callOllamaWithAgentStreamUi(transcript, selectedModel, effectiveSystemPrompt, emit, { sessionId });
          if (summaryReply && summaryReply.length > 20) {
            const cleanSummary = summaryReply.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
            const parsed = extractJsonObject(cleanSummary);
            const finalText2 = parsed ? (tryParseDirectiveJson(parsed)?.final ?? cleanSummary) : cleanSummary;
            return finishResult({ status: 'completed', final: finalText2, attempts, transcript });
          }
        } catch {
          // Si falla el resumen, usar lo que tengamos
        }

        return finishResult({
          status: 'completed',
          final: toolDirective.final ?? toolDirective.thought ?? rawReply,
          attempts,
          transcript
        });
      }

      if (isRewrite) {
        const alreadyDone = Array.from(writtenFileNames);
        const missingNow = requiredFileNames.filter((f) => !writtenFileNames.has(f));
        if (missingNow.length > 0) {
          const rewriteNote = `[NOTA: Reescribiste un archivo que ya existía. Archivos listos: ${alreadyDone.join(', ')}. Faltan: ${missingNow.join(', ')}. Crea SOLO los faltantes, no reescribas los existentes.]`;
          transcript.push({ role: 'assistant', content: rawReply });
          transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}\n\n${rewriteNote}` });
          continue;
        }
      }
    } catch (toolError) {
      const errMsg = toolError instanceof Error ? toolError.message : String(toolError);
      toolResult = { error: errMsg };
      await appendLog(logFilePath, { action: 'toolError', mode, iteration, error: errMsg });
    }
    transcript.push({ role: 'assistant', content: rawReply });
    transcript.push({ role: 'user', content: `Tool result: ${compactToolResultForTranscript(toolDirective.tool, toolResult, selectedModel)}` });
  }

  const maxStepsUiPayload = buildMaxStepsContinuationPayload(transcript, agentPlan);
  emit('max_steps', { iterations, ...maxStepsUiPayload });
  const onMaxSteps = config.agent.onMaxStepsReached ?? 'stop';
  const maxStepsFinalHint = `Se alcanzó el límite de ${iterations} pasos del agente en esta ronda. Usa el botón **Continuar** bajo este mensaje para seguir con memoria del trabajo, o sube el techo en **Ajustes del agente** (campo «Techo con plan activo»).`;
  if (onMaxSteps === 'summarize') {
    try {
      const summaryPrompt = 'Resume brevemente qué se logró y qué queda pendiente. No uses herramientas.';
      transcript.push({ role: 'user', content: summaryPrompt });
      const summary = await callOllamaWithAgentStreamUi(transcript, selectedModel, effectiveSystemPrompt, emit);
      return finishResult({
        status: 'max-iterations',
        final: summary ? `${summary}\n\n${maxStepsFinalHint}` : maxStepsFinalHint,
        transcript
      });
    } catch (_) { /* fall through */ }
  }

  return finishResult({
    status: 'max-iterations',
    final: maxStepsFinalHint,
    transcript
  });
  } finally {
    cleanupSubagents();
  }
}

// ── Re-exports for server.js access ──
export {
  tokenTracker,
  estimateTokens,
  estimateMessagesTokens,
  saveSession, loadSession, listSessions, deleteSession, updateSession,
  startWatcher, stopWatcher, isWatcherActive,
  runTests, buildTestFeedback
};

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const task = process.argv.slice(2).join(' ').trim();
  if (!task) {
    console.error('Usage: node agent.js "describe the task"');
    process.exit(1);
  }

  const result = await runAgentTask({ task });
  console.log(JSON.stringify(result, null, 2));
}