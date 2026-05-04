import http from 'node:http';
import { attachIdeWebSocketGateway } from './lib/ide-ws-gateway.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { spawn } from 'node:child_process';
import {
  getAgentConfig,
  getModePrompt,
  getProjectProfiles,
  getSettingsPanelPayload,
  applySettingsPanelPatch,
  getWorkspaceRoot,
  runAgentTask,
  setWorkspaceRoot,
  resolvePermission,
  memoryGetAll,
  memoryForget,
  initProjectContext,
  rebuildSemanticIndexTool,
  tokenTracker,
  listSessions,
  loadSession,
  deleteSession,
  isWatcherActive,
  updateApiKeys,
  refreshApiKeysFromDisk,
  hydrateApiKeysFromRemoteLocalJsonObject,
  fetchDeepSeekUserBalance,
  AGENT_RUNTIME_TOOL_NAMES
} from './agent.js';
import { appendLog, loadAgentConfig, readText, resolveFrom, writeText, searchFiles } from './lib.js';
import { initOrchestrator, handle as orchestratorHandle, handleSimpleChat, getOrchestratorStatus } from './orchestrator.js';
import { initTeacherProfiles } from './teacher-profile.js';
import { initMetrics, getAggregateMetrics, getRecentRequests } from './metrics.js';
import { searchContext as codeRagSearch, getIndexStats as codeRagStats } from './rag.js';
import { gitSpawn, gitStatusSnapshot, gitInsideWorkTree, safeGitRelativePath } from './lib/git-ws-api.js';
import { generateUnifiedDiff } from './compaction.js';
import { generateImageWithDallE, isValidImagePrompt } from './image-generator.js';
import {
  defaultBootstrapListingPath,
  isAllowedBootstrapListing,
  listBootstrapShortcuts,
  toRealPathSafe
} from './lib/workspace-user-state.js';
import { reloadMcpServers } from './lib/mcp-client/index.js';
import {
  mergeWorkspaceMcpCredentials,
  getWorkspaceMcpCredentialsStatus
} from './lib/mcp-workspace-credentials.js';
import {
  buildWslSpawnForTelegramMcp,
  isTelegramMcpWslEnabled,
  wslTelegramProbe
} from './lib/wsl-telegram-mcp.js';

const UNDO_PREVIEW_MAX_DIFF = 120_000;

const agentRoot = path.dirname(fileURLToPath(import.meta.url));
/** CLI del MCP Telegram (copia local parcheada; no usar npx sin parche). */
const TELEGRAM_MCP_CLI_JS = path.join(agentRoot, 'node_modules', '@overpod', 'mcp-telegram', 'dist', 'cli.js');
const config = await loadAgentConfig(path.join(agentRoot, 'config'));
const logPath = resolveFrom(agentRoot, config.agent.logFile);

// Multi-level undo/redo stack
const undoStack = [];
const redoStack = [];
const MAX_UNDO_LEVELS = 20;
const TELEGRAM_LOGIN_MAX_LINES = 220;

const telegramQrLogin = {
  proc: null,
  status: 'idle',
  startedAt: 0,
  endedAt: 0,
  exitCode: null,
  lines: [],
  error: ''
};

function stripAnsi(s) {
  return String(s || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function pushTelegramLoginLines(chunk) {
  const clean = stripAnsi(chunk);
  const rows = clean.split(/\r?\n/).map((l) => l.replace(/\s+$/g, '')).filter(Boolean);
  if (!rows.length) return;
  telegramQrLogin.lines.push(...rows);
  if (telegramQrLogin.lines.length > TELEGRAM_LOGIN_MAX_LINES) {
    telegramQrLogin.lines.splice(0, telegramQrLogin.lines.length - TELEGRAM_LOGIN_MAX_LINES);
  }
  const body = rows.join('\n');
  if (/Waiting for scan/i.test(body)) telegramQrLogin.status = 'waiting_scan';
  if (/login successful|authenticated|Session saved|logged in/i.test(body)) telegramQrLogin.status = 'linked';
  if (/Error:/i.test(body)) telegramQrLogin.status = 'error';
}

function getTelegramLoginSnapshot() {
  return {
    running: !!telegramQrLogin.proc,
    status: telegramQrLogin.status,
    startedAt: telegramQrLogin.startedAt || null,
    endedAt: telegramQrLogin.endedAt || null,
    exitCode: telegramQrLogin.exitCode,
    error: telegramQrLogin.error || '',
    output: telegramQrLogin.lines.slice(-140).join('\n')
  };
}

function stopTelegramLogin(reason = 'stopped') {
  const p = telegramQrLogin.proc;
  telegramQrLogin.proc = null;
  telegramQrLogin.endedAt = Date.now();
  telegramQrLogin.status = reason;
  if (!p) return;
  try {
    p.kill('SIGTERM');
  } catch {
    /* noop */
  }
}

/** Carga tardía de PTY antes de listen (IDE terminal) */
/** @type {typeof import('node-pty').default | null} */
let idePtyModule = null;

function isPathSafe(requestedPath, allowedRoot) {
  const resolved = path.resolve(requestedPath);
  const root = path.resolve(allowedRoot);
  return resolved === root || resolved.startsWith(root + path.sep);
}

/** pathname sin ?query ni #fragment — para rutas GET de páginas estáticas. */
function pathnameOnly(url) {
  let p = decodeURIComponent(String(url || '').split('?')[0].split('#')[0]);
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Authorization, Content-Type, x-api-key'
};

function jsonResponse(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    ...extraHeaders,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function htmlResponse(res, filePath) {
  const body = await readText(filePath);
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleChatCompletions(req, res) {
  const rawBody = await readRequestBody(req);
  const payload = JSON.parse(rawBody || '{}');
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const systemMessage = messages.find((entry) => entry.role === 'system')?.content;
  const userMessages = messages.filter((entry) => entry.role !== 'system');
  const mode = payload.metadata?.mode ?? 'debugger';
  // Map display name 'BitALCER AI' to the actual Ollama model (trim guards against whitespace/tab from Cline)
  const requestedModel = (payload.model ?? config.ollama.defaultModel).trim();
  const model = (requestedModel === 'BitALCER AI' || requestedModel === 'bitalcer ai') ? config.ollama.defaultModel : requestedModel;
  const useStream = payload.stream === true;
  // Separar el último mensaje del usuario (tarea actual) del historial previo de la conversación
  const lastUserIdx = userMessages.reduce((best, m, i) => m.role === 'user' ? i : best, -1);
  const task = lastUserIdx >= 0 ? userMessages[lastUserIdx].content : userMessages.map((e) => `${e.role}: ${e.content}`).join('\n\n');
  const history = lastUserIdx > 0 ? userMessages.slice(0, lastUserIdx) : [];
  // Extraer imágenes adjuntas al último mensaje (base64 raw, sin prefijo data URI)
  const images = Array.isArray(userMessages[lastUserIdx]?.images) ? userMessages[lastUserIdx].images : [];
  const confirmWrites = payload.metadata?.confirmWrites === true;
  const mcpUi = payload.metadata?.mcp && typeof payload.metadata.mcp === 'object' ? payload.metadata.mcp : undefined;
  const maxIterationsOverrideRaw = payload.metadata?.maxIterationsOverride;
  const maxIterationsOverride = (() => {
    const n =
      typeof maxIterationsOverrideRaw === 'number'
        ? maxIterationsOverrideRaw
        : parseInt(String(maxIterationsOverrideRaw ?? ''), 10);
    return Number.isFinite(n) && n >= 1 && n <= 200 ? Math.floor(n) : null;
  })();
  const continuationBudgetRaw = payload.metadata?.continuationIterationBudget;
  const continuationIterationBudget = (() => {
    const n =
      typeof continuationBudgetRaw === 'number'
        ? continuationBudgetRaw
        : parseInt(String(continuationBudgetRaw ?? ''), 10);
    return Number.isFinite(n) && n >= 1 && n <= 200 ? Math.floor(n) : null;
  })();

  if (!task.trim()) {
    jsonResponse(res, 400, { error: 'messages are required' });
    return;
  }

  // Streaming path — handled separately with immediate headers + keepalive
  if (useStream) {
    // Send headers immediately so Cline doesn't time out while waiting for Ollama
    res.writeHead(200, {
      ...CORS_HEADERS,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      'connection': 'keep-alive'
    });
    // SSE keepalive every 5s while the model is thinking
    const keepAlive = setInterval(() => { res.write(': ping\n\n'); }, 5000);

    // Emit agent progress steps as SSE events so the UI can show them in real time
    const requestId = randomUUID();
    const fileChanges = [];
    const sendProgress = (data) => {
      // file_written: acumular para undo; quitar previousContent y newContent del SSE (grandes)
      if (data.type === 'file_written') {
        const rec = {
          path: data.path,
          previousContent: data.previousContent ?? '',
          newContent: data.newContent ?? '',
          pendingCommit: data.pendingCommit === true
        };
        if (rec.pendingCommit) {
          const rp = path.resolve(rec.path);
          const idx = fileChanges.findIndex((f) => path.resolve(f.path) === rp && f.pendingCommit);
          if (idx >= 0) {
            fileChanges[idx] = {
              path: rec.path,
              previousContent: fileChanges[idx].previousContent,
              newContent: rec.newContent,
              pendingCommit: true
            };
          } else {
            fileChanges.push(rec);
          }
        } else {
          fileChanges.push({
            path: rec.path,
            previousContent: rec.previousContent,
            newContent: '',
            pendingCommit: false
          });
        }
        const { previousContent: _pc, newContent: _nc, ...safeData } = data;
        res.write(`event: progress\ndata: ${JSON.stringify(safeData)}\n\n`);
        return;
      }
      res.write(`event: progress\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let result;
    try {
      result = await runAgentTask({
        task, mode, model, history, images,
        systemPrompt: systemMessage ?? getModePrompt(mode),
        onProgress: sendProgress,
        confirmWrites,
        mcpUi,
        maxIterationsOverride,
        continuationIterationBudget
      });
    } catch (agentErr) {
      clearInterval(keepAlive);
      const errText = agentErr instanceof Error ? agentErr.message : String(agentErr);
      await appendLog(logPath, { action: 'agentError', model, mode, error: errText.slice(0, 300) });
      res.write(`event: progress\ndata: ${JSON.stringify({ type: 'agent_error', message: errText })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    clearInterval(keepAlive);

    const id2 = `chatcmpl-${randomUUID()}`;
    const created2 = Math.floor(Date.now() / 1000);
    const content = result.final ?? result.rawReply ?? 'No final response available.';
    const finishReason =
      result.status === 'completed' || result.status === 'needs_tool_mode_choice' ? 'stop' : 'length';

    // Guardar undo stack si hubo cambios
    if (fileChanges.length > 0) {
      undoStack.push({ requestId: id2, fileChanges, timestamp: Date.now() });
      redoStack.length = 0; // clear redo on new changes
      while (undoStack.length > MAX_UNDO_LEVELS) undoStack.shift();
    }

    await appendLog(logPath, { action: 'chatCompletion', id: id2, model, mode, stream: true, status: result.status });

    const firstChunk  = { id: id2, object: 'chat.completion.chunk', created: created2, model,
      choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] };
    const contentChunk = { id: id2, object: 'chat.completion.chunk', created: created2, model,
      choices: [{ index: 0, delta: { content }, finish_reason: null }] };
    const finalChunk  = { id: id2, object: 'chat.completion.chunk', created: created2, model,
      choices: [{ index: 0, delta: {}, finish_reason: finishReason }] };

    // Enviar resumen de cambios de archivos con el requestId para Keep/Undo
    if (fileChanges.length > 0) {
      const summaryEvent = {
        type: 'files_summary',
        requestId: id2,
        pendingCommit: fileChanges.some((f) => f.pendingCommit),
        files: fileChanges.map((f) => ({
          path: f.path,
          relativePath: path.basename(f.path)
        }))
      };
      res.write(`event: progress\ndata: ${JSON.stringify(summaryEvent)}\n\n`);
    }
    res.write(`data: ${JSON.stringify(firstChunk)}\n\n`);
    res.write(`data: ${JSON.stringify(contentChunk)}\n\n`);
    res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }

  // Non-streaming path
  const result = await runAgentTask({
    task,
    mode,
    model,
    history,
    images,
    confirmWrites,
    systemPrompt: systemMessage ?? getModePrompt(mode),
    mcpUi,
    maxIterationsOverride,
    continuationIterationBudget
  });
  const id = `chatcmpl-${randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const content = result.final ?? result.rawReply ?? 'No final response available.';
  const finishReason =
    result.status === 'completed' || result.status === 'needs_tool_mode_choice' ? 'stop' : 'length';
  await appendLog(logPath, { action: 'chatCompletion', id, model, mode, stream: false, status: result.status });

  jsonResponse(res, 200, {
    id,
    object: 'chat.completion',
    created,
    model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content,
          tool_calls: []
        },
        finish_reason: finishReason
      }
    ],
    usage: result.tokenUsage ?? {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0
    },
    metadata: {
      agentStatus: result.status,
      sessionId: result.sessionId ?? null,
      toolModeConfirm: result.toolModeConfirm ?? null
    }
  });
}

const server = http.createServer(async (req, res) => {
  try {
    // CORS preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    if (req.method === 'GET' && pathnameOnly(req.url) === '/') {
      await htmlResponse(res, path.join(agentRoot, 'public', 'index.html'));
      return;
    }

    if (req.method === 'GET' && pathnameOnly(req.url) === '/playground') {
      await htmlResponse(res, path.join(agentRoot, 'public', 'playground.html'));
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const pathname = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
      if (pathname === '/playground-lsp.bundle.js') {
        const fp = path.join(agentRoot, 'public', 'playground-lsp.bundle.js');
        if (!isPathSafe(fp, path.join(agentRoot, 'public'))) {
          jsonResponse(res, 400, { error: 'bad path' });
          return;
        }
        try {
          const stat = await fs.stat(fp);
          res.writeHead(200, {
            ...CORS_HEADERS,
            'content-type': 'application/javascript; charset=utf-8',
            'cache-control': 'public, max-age=120',
            'content-length': stat.size
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const buf = await fs.readFile(fp);
          res.end(buf);
        } catch {
          jsonResponse(res, 404, { error: 'bundle missing; run npm run build:lsp-client' });
        }
        return;
      }
    }

    if (req.method === 'GET' && pathnameOnly(req.url) === '/chat') {
      await htmlResponse(res, path.join(agentRoot, 'public', 'chat.html'));
      return;
    }

    if (req.method === 'GET' && pathnameOnly(req.url) === '/health') {
      await refreshApiKeysFromDisk();
      jsonResponse(res, 200, {
        ok: true,
        service: 'bitalcer-ai-agent',
        config: getAgentConfig()
      });
      return;
    }

    /** Ajustes del agente (playground): límites, timeouts, overrides — persiste `config/ui-settings.json`. */
    if (req.method === 'GET' && pathnameOnly(req.url) === '/v1/config/settings') {
      try {
        jsonResponse(res, 200, getSettingsPanelPayload());
      } catch (e) {
        jsonResponse(res, 500, { error: String(e?.message || e) });
      }
      return;
    }
    if (req.method === 'POST' && pathnameOnly(req.url) === '/v1/config/settings') {
      try {
        const rawBody = await readRequestBody(req);
        const body = JSON.parse(rawBody || '{}');
        await applySettingsPanelPatch(body);
        jsonResponse(res, 200, { ok: true, settings: getSettingsPanelPayload() });
      } catch (e) {
        jsonResponse(res, 400, { error: String(e?.message || e) });
      }
      return;
    }

    // ─── Generación de imágenes con DALL-E ───────────────────────────────
    if (req.method === 'POST' && req.url === '/api/generate-image') {
      try {
        await refreshApiKeysFromDisk();
        const config = getAgentConfig();
        const openaiApiKey = config?.apiKeys?.openai;

        if (!openaiApiKey) {
          jsonResponse(res, 400, {
            error: 'OpenAI API key not configured',
            message: 'Add apiKeys.openai to config for image generation'
          });
          return;
        }

        const rawBody = await readRequestBody(req);
        const payload = JSON.parse(rawBody || '{}');
        const prompt = payload.prompt;
        const size = payload.size || '1024x1024';
        const quality = payload.quality || 'standard';
        const style = payload.style || 'vivid';

        if (!prompt || !isValidImagePrompt(prompt)) {
          jsonResponse(res, 400, {
            error: 'Invalid prompt',
            message: 'Prompt must be between 5 and 4000 characters'
          });
          return;
        }

        console.log(`[ImageGenerator] Generating image: "${prompt.substring(0, 50)}..."`);

        const result = await generateImageWithDallE(prompt, openaiApiKey, {
          size,
          quality,
          style
        });

        jsonResponse(res, 200, {
          success: true,
          data: result,
          timestamp: new Date().toISOString()
        });
        return;
      } catch (error) {
        console.error('[ImageGenerator] Error:', error);
        jsonResponse(res, 500, {
          error: error.message || 'Failed to generate image',
          details: error.toString()
        });
        return;
      }
    }

    if (req.method === 'GET' && req.url === '/v1/models') {
      await refreshApiKeysFromDisk();
      // Refuerzo: algunos despliegues pueden quedar sin hidratar; releer el mismo archivo que usa agent.js.
      try {
        const raw = await readText(path.join(agentRoot, 'config', 'remote.local.json'));
        const jloc = JSON.parse(raw);
        hydrateApiKeysFromRemoteLocalJsonObject(jloc?.apiKeys ?? {});
      } catch (_) { /* sin archivo local */ }

      // Rutas Ollama Cloud (tag con ":cloud"): no están en /api/tags hasta usarse el primer turno.
      const OLLAMA_CLOUD_ROUTES = [
        'kimi-k2.5:cloud',
        'gemini-3-flash-preview:cloud',
        'glm-5.1:cloud',
        'glm-5:cloud',
        'qwen3.5:cloud',
        'deepseek-v3.2:cloud',
        'minimax-m2.7:cloud',
        'nemotron-3-super:cloud'
      ];
      // Modelos grandes con sufijo "-cloud" (no ":cloud"): el frontend los agrupa en Local — sugieren si no salen en /api/tags
      const OLLAMA_LOCAL_CLOUD_PRESETS = [
        'gemma4:31b-cloud',
        'qwen3.5:397b-cloud'
      ];

      const seenIds = new Set();
      /** @type {Array<{ id: string, object: string, created: number, owned_by: string }>} */
      const data = [];

      /** @param {{ id: string, object?: string, created?: number, owned_by?: string }} m */
      const pushUnique = (m) => {
        if (!m?.id || seenIds.has(m.id)) return;
        seenIds.add(m.id);
        data.push({
          id: m.id,
          object: m.object ?? 'model',
          created: m.created ?? Math.floor(Date.now() / 1000),
          owned_by: m.owned_by ?? 'ollama-local'
        });
      };

      // Modelos instalados en Ollama (locales por defecto)
      try {
        const ollamaBase = config.ollama.baseUrl.replace('/api', '');
        const resp = await fetch(`${ollamaBase}/api/tags`, {
          signal: AbortSignal.timeout(5000)
        });
        if (resp.ok) {
          const body = await resp.json();
          for (const m of body.models || []) {
            pushUnique({
              id: m.name,
              object: 'model',
              created: Math.floor(Date.now() / 1000),
              owned_by: 'ollama-local'
            });
          }
        }
      } catch { /* sin conexión a Ollama */ }

      if (!seenIds.has(config.ollama.defaultModel)) {
        pushUnique({
          id: config.ollama.defaultModel,
          object: 'model',
          created: Math.floor(Date.now() / 1000),
          owned_by: 'ollama-local'
        });
      }

      for (const id of OLLAMA_LOCAL_CLOUD_PRESETS) {
        pushUnique({
          id,
          object: 'model',
          created: Math.floor(Date.now() / 1000),
          owned_by: 'ollama-local'
        });
      }

      for (const id of OLLAMA_CLOUD_ROUTES) {
        pushUnique({
          id,
          object: 'model',
          created: Math.floor(Date.now() / 1000),
          owned_by: 'ollama-cloud'
        });
      }

      const ac = getAgentConfig();
      const present = ac.apiKeysPresent ?? {};
      const keys = ac.apiKeys ?? {};
      /** Si hay clave (booleano API o marcador ••••), mostrar rutas REST del proveedor */
      const hasDeepSeek = present.deepseek === true || !!(keys.deepseek && String(keys.deepseek).trim());
      const hasOpenai = present.openai === true || !!(keys.openai && String(keys.openai).trim());
      const hasAnthropic = present.anthropic === true || !!(keys.anthropic && String(keys.anthropic).trim());
      const hasGoogle = present.google === true || !!(keys.google && String(keys.google).trim());

      /** Claves directas a API del proveedor (no Ollama Cloud) */
      const VENDOR_MODELS = {
        deepseek: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-coder'],
        openai: ['gpt-4o-mini', 'gpt-4o'],
        anthropic: ['claude-3-5-haiku-20241022', 'claude-3-5-sonnet-20241022'],
        google: ['gemini-2.0-flash', 'gemini-1.5-pro']
      };

      if (hasDeepSeek) {
        for (const id of VENDOR_MODELS.deepseek) {
          pushUnique({
            id,
            object: 'model',
            created: Math.floor(Date.now() / 1000),
            owned_by: 'deepseek-api'
          });
        }
      }
      if (hasOpenai) {
        for (const id of VENDOR_MODELS.openai) {
          pushUnique({
            id,
            object: 'model',
            created: Math.floor(Date.now() / 1000),
            owned_by: 'openai-api'
          });
        }
      }
      if (hasAnthropic) {
        for (const id of VENDOR_MODELS.anthropic) {
          pushUnique({
            id,
            object: 'model',
            created: Math.floor(Date.now() / 1000),
            owned_by: 'anthropic-api'
          });
        }
      }
      if (hasGoogle) {
        for (const id of VENDOR_MODELS.google) {
          pushUnique({
            id,
            object: 'model',
            created: Math.floor(Date.now() / 1000),
            owned_by: 'google-api'
          });
        }
      }

      jsonResponse(res, 200, { object: 'list', data }, { 'cache-control': 'no-store' });
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/capabilities') {
      await refreshApiKeysFromDisk();
      jsonResponse(res, 200, {
        ok: true,
        model: config.ollama.defaultModel,
        config: getAgentConfig(),
        /** Misma carga que GET /v1/config/settings (p. ej. fallback si el proxy normaliza la ruta). */
        settings: getSettingsPanelPayload(),
        tools: [...AGENT_RUNTIME_TOOL_NAMES],
        projectProfiles: getProjectProfiles()
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      await handleChatCompletions(req, res);
      return;
    }

    // Lista archivos y carpetas del workspace
    if (req.method === 'GET' && req.url.startsWith('/v1/files/list')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const reqPath = urlObj.searchParams.get('path') || getWorkspaceRoot();
      const absPath = path.resolve(reqPath);
      if (!isPathSafe(absPath, getWorkspaceRoot())) {
        jsonResponse(res, 403, { error: 'Acceso denegado: ruta fuera del workspace' });
        return;
      }
      const langMap = { js:'javascript', ts:'typescript', jsx:'javascript', tsx:'typescript', html:'html', css:'css', json:'json', md:'markdown', py:'python', sh:'bash', bat:'batch', sql:'sql', yml:'yaml', yaml:'yaml', txt:'text' };
      try {
        const entries = await fs.readdir(absPath, { withFileTypes: true });
        const dirs = [], files = [];
        for (const e of entries) {
          if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'logs') continue;
          const full = path.join(absPath, e.name);
          if (e.isDirectory()) {
            dirs.push({ name: e.name, path: full, type: 'dir' });
          } else {
            const ext = path.extname(e.name).slice(1).toLowerCase();
            let size = 0;
            try { size = (await fs.stat(full)).size; } catch {}
            files.push({ name: e.name, path: full, type: 'file', ext, lang: langMap[ext] ?? 'text', size });
          }
        }
        const parent = path.dirname(absPath);
        jsonResponse(res, 200, { current: absPath, parent: parent !== absPath ? parent : null, dirs: dirs.sort((a,b)=>a.name.localeCompare(b.name)), files: files.sort((a,b)=>a.name.localeCompare(b.name)) });
      } catch { jsonResponse(res, 400, { error: 'No se puede leer esa carpeta' }); }
      return;
    }

    // Lee contenido de un archivo
    if (req.method === 'GET' && req.url.startsWith('/v1/files/read')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const filePath = urlObj.searchParams.get('path');
      if (!filePath) { jsonResponse(res, 400, { error: 'path required' }); return; }
      const absPath = path.resolve(filePath);
      if (!isPathSafe(absPath, getWorkspaceRoot())) {
        jsonResponse(res, 403, { error: 'Acceso denegado: ruta fuera del workspace' });
        return;
      }
      const langMap = { js:'javascript', ts:'typescript', jsx:'javascript', tsx:'typescript', html:'html', css:'css', json:'json', md:'markdown', py:'python', sh:'bash', bat:'batch', sql:'sql', yml:'yaml', yaml:'yaml', txt:'text' };
      try {
        const content = await fs.readFile(absPath, 'utf8');
        const ext = path.extname(absPath).slice(1).toLowerCase();
        jsonResponse(res, 200, { path: absPath, content, lang: langMap[ext] ?? 'text', lines: content.split('\n').length, size: Buffer.byteLength(content) });
      } catch { jsonResponse(res, 404, { error: 'No se puede leer el archivo' }); }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/files/write') {
      const body = JSON.parse(await readRequestBody(req) || '{}');
      const filePath = body.path;
      const content = typeof body.content === 'string' ? body.content : '';
      if (!filePath) {
        jsonResponse(res, 400, { error: 'path is required' });
        return;
      }
      const absPath = path.resolve(filePath);
      if (!isPathSafe(absPath, getWorkspaceRoot())) {
        jsonResponse(res, 403, { error: 'Acceso denegado: ruta fuera del workspace' });
        return;
      }
      const nbytes = Buffer.byteLength(content, 'utf8');
      const maxWrite = 5 * 1024 * 1024;
      if (nbytes > maxWrite) {
        jsonResponse(res, 413, { error: `Contenido demasiado grande (max ${maxWrite} bytes)` });
        return;
      }
      try {
        await fs.mkdir(path.dirname(absPath), { recursive: true });
        await fs.writeFile(absPath, content, 'utf8');
        await appendLog(logPath, { action: 'ideWriteFile', path: absPath, bytes: nbytes });
        jsonResponse(res, 200, { ok: true, path: absPath });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'Write failed' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/files/delete') {
      let body;
      try {
        body = JSON.parse(await readRequestBody(req) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const filePath = body.path;
      const recursiveDir = body.recursive === true;
      if (!filePath) {
        jsonResponse(res, 400, { error: 'path es obligatorio' });
        return;
      }
      const ws = getWorkspaceRoot();
      const absPath = path.resolve(filePath);
      if (!isPathSafe(absPath, ws)) {
        jsonResponse(res, 403, { error: 'Ruta fuera del workspace' });
        return;
      }
      if (absPath === path.resolve(ws)) {
        jsonResponse(res, 400, { error: 'No se puede eliminar la raíz del workspace' });
        return;
      }
      try {
        const st = await fs.stat(absPath);
        if (st.isDirectory()) {
          if (!recursiveDir) {
            jsonResponse(res, 400, { error: 'Es un directorio: indica recursive: true para borrarlo' });
            return;
          }
          await fs.rm(absPath, { recursive: true, force: true });
        } else {
          await fs.unlink(absPath);
        }
        await appendLog(logPath, { action: 'ideDeleteFile', path: absPath, recursiveDir });
        jsonResponse(res, 200, { ok: true, path: absPath });
      } catch (e) {
        jsonResponse(res, 400, { error: e instanceof Error ? e.message : 'No se pudo eliminar' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/files/rename') {
      let body;
      try {
        body = JSON.parse(await readRequestBody(req) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const fromRaw = body.from;
      const toRaw = body.to;
      if (!fromRaw || !toRaw) {
        jsonResponse(res, 400, { error: 'from y to son obligatorios' });
        return;
      }
      const ws = getWorkspaceRoot();
      const absFrom = path.resolve(fromRaw);
      const absTo = path.resolve(toRaw);
      if (!isPathSafe(absFrom, ws) || !isPathSafe(absTo, ws)) {
        jsonResponse(res, 403, { error: 'Ruta fuera del workspace' });
        return;
      }
      try {
        await fs.mkdir(path.dirname(absTo), { recursive: true });
        await fs.rename(absFrom, absTo);
        await appendLog(logPath, { action: 'ideRenameFile', from: absFrom, to: absTo });
        jsonResponse(res, 200, { ok: true, from: absFrom, to: absTo });
      } catch (e) {
        jsonResponse(res, 400, { error: e instanceof Error ? e.message : 'No se pudo renombrar' });
      }
      return;
    }

    /** Búsqueda de texto en archivos del workspace (equivalente lectura Ctrl+Shift+F) */
    if (req.method === 'GET' && req.url.startsWith('/v1/workspace/search')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const q = urlObj.searchParams.get('q') || '';
      if (!q.trim() || q.length < 2) {
        jsonResponse(res, 200, { results: [], error: q.length ? null : 'Mínimo 2 caracteres' });
        return;
      }
      if (String(q).includes('..')) {
        jsonResponse(res, 400, { error: 'Query inválida' });
        return;
      }
      const useRegex = urlObj.searchParams.get('regex') === '1';
      const caseSensitive = urlObj.searchParams.get('case') === 'sensitive';
      const limitRaw = Number.parseInt(urlObj.searchParams.get('limit') || '80', 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, limitRaw)) : 80;
      const ws = getWorkspaceRoot();
      try {
        const rawMatches = await searchFiles(ws, q, {
          regex: useRegex,
          caseSensitive,
          maxResults: limit
        });
        const results = rawMatches.map((m) => ({
          file: path.relative(ws, m.file).replace(/\\/g, '/'),
          line: m.line,
          excerpt: (m.preview ?? '').slice(0, 400)
        }));
        jsonResponse(res, 200, { ok: true, results, truncated: rawMatches.length >= limit });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'search failed' });
      }
      return;
    }

    // ─── Git (SCM playground): solo dentro del workspace actual ───
    if (req.method === 'GET' && req.url.startsWith('/v1/git/status')) {
      try {
        const snap = await gitStatusSnapshot(getWorkspaceRoot());
        jsonResponse(res, 200, { ok: true, ...snap });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git status failed' });
      }
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/v1/git/diff')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const relParam = urlObj.searchParams.get('path');
      const cached = urlObj.searchParams.get('cached') === '1' || urlObj.searchParams.get('staged') === '1';
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      const args = ['diff'];
      if (cached) args.push('--cached');
      args.push('--');
      if (relParam && relParam.trim()) {
        const rel = safeGitRelativePath(cwd, relParam.trim());
        if (!rel) {
          jsonResponse(res, 403, { error: 'Ruta fuera del workspace o inválida' });
          return;
        }
        args.push(rel);
      }
      try {
        const r = await gitSpawn(cwd, args);
        jsonResponse(res, 200, {
          ok: r.code === 0,
          code: r.code,
          stdout: r.stdout,
          stderr: r.stderr,
          truncated: r.truncated
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git diff failed' });
      }
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/v1/git/log')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const nRaw = Number.parseInt(urlObj.searchParams.get('n') || '30', 10);
      const n = Number.isFinite(nRaw) ? Math.min(100, Math.max(1, nRaw)) : 30;
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      try {
        const r = await gitSpawn(cwd, ['log', '--oneline', '-n', String(n)]);
        jsonResponse(res, 200, {
          ok: r.code === 0,
          stdout: r.stdout,
          stderr: r.stderr,
          truncated: r.truncated,
          entries: String(r.stdout)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git log failed' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/git/add') {
      let body;
      try {
        body = JSON.parse((await readRequestBody(req)) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const all = body.all === true;
      const files = Array.isArray(body.files) ? body.files : [];
      if (!all && files.length === 0) {
        jsonResponse(res, 400, { error: 'Indica files: [] o all: true' });
        return;
      }
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      const args = ['add', '--'];
      if (all) {
        args.push('.');
      } else {
        for (const f of files) {
          const rel = safeGitRelativePath(cwd, f);
          if (!rel) {
            jsonResponse(res, 403, { error: `Ruta no permitida: ${f}` });
            return;
          }
          args.push(rel);
        }
      }
      try {
        const r = await gitSpawn(cwd, args);
        await appendLog(logPath, { action: 'gitRest', verb: 'add', code: r.code });
        jsonResponse(res, r.code === 0 ? 200 : 400, {
          ok: r.code === 0,
          code: r.code,
          stderr: r.stderr,
          truncated: r.truncated
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git add failed' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/git/commit') {
      let body;
      try {
        body = JSON.parse((await readRequestBody(req)) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        jsonResponse(res, 400, { error: 'message es obligatorio' });
        return;
      }
      if (message.length > 8192) {
        jsonResponse(res, 400, { error: 'Mensaje demasiado largo (max 8192 caracteres)' });
        return;
      }
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      try {
        const r = await gitSpawn(cwd, ['commit', '-m', message]);
        await appendLog(logPath, { action: 'gitRest', verb: 'commit', code: r.code });
        jsonResponse(res, r.code === 0 ? 200 : 400, {
          ok: r.code === 0,
          code: r.code,
          stdout: r.stdout,
          stderr: r.stderr,
          truncated: r.truncated
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git commit failed' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/git/pull') {
      let body = {};
      try {
        body = JSON.parse((await readRequestBody(req)) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      const remote = typeof body.remote === 'string' && body.remote.trim() ? body.remote.trim() : '';
      const branch = typeof body.branch === 'string' && body.branch.trim() ? body.branch.trim() : '';
      const useRebase = body.rebase === true;
      const args = ['pull'];
      if (useRebase) args.push('--rebase');
      args.push('--no-edit');
      if (remote && branch) {
        args.push(remote, branch);
      }
      try {
        const r = await gitSpawn(cwd, args);
        await appendLog(logPath, { action: 'gitRest', verb: 'pull', code: r.code });
        jsonResponse(res, r.code === 0 ? 200 : 400, {
          ok: r.code === 0,
          code: r.code,
          stdout: r.stdout,
          stderr: r.stderr,
          truncated: r.truncated
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git pull failed' });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/git/push') {
      let body = {};
      try {
        body = JSON.parse((await readRequestBody(req)) || '{}');
      } catch {
        jsonResponse(res, 400, { error: 'JSON inválido' });
        return;
      }
      const cwd = getWorkspaceRoot();
      if (!(await gitInsideWorkTree(cwd))) {
        jsonResponse(res, 400, { error: 'El workspace no es un repositorio Git' });
        return;
      }
      const remote = typeof body.remote === 'string' && body.remote.trim() ? body.remote.trim() : '';
      const branch = typeof body.branch === 'string' && body.branch.trim() ? body.branch.trim() : '';
      const setUpstream = body.setUpstream === true || body.upstream === true;
      let args = ['push'];
      if (setUpstream && remote) {
        args = branch ? ['push', '-u', remote, branch] : ['push', '-u', remote, 'HEAD'];
      } else if (remote && branch) {
        args = ['push', remote, branch];
      } else if (remote) {
        args = ['push', remote, 'HEAD'];
      }
      try {
        const r = await gitSpawn(cwd, args);
        await appendLog(logPath, { action: 'gitRest', verb: 'push', code: r.code });
        jsonResponse(res, r.code === 0 ? 200 : 400, {
          ok: r.code === 0,
          code: r.code,
          stdout: r.stdout,
          stderr: r.stderr,
          truncated: r.truncated,
          argv: args
        });
      } catch (e) {
        jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'git push failed' });
      }
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/ide/meta') {
      const ic = config.ide && typeof config.ide === 'object' ? config.ide : {};
      const lspMap = typeof ic.lspServers === 'object' && ic.lspServers ? ic.lspServers : {};
      const lspConfigured = Object.keys(lspMap).filter((id) => typeof lspMap[id]?.command === 'string');
      const dapMap = typeof ic.dapAdapters === 'object' && ic.dapAdapters ? ic.dapAdapters : {};
      const dapPresets = [...new Set([...Object.keys(dapMap), 'mock'])];
      jsonResponse(res, 200, {
        ok: true,
        playgroundIde: true,
        websocket: {
          terminal: '/v1/ws/terminal',
          lsp: '/v1/ws/lsp',
          lspQuery: '?server=typescript',
          lspConfiguredServers: lspConfigured,
          dap: '/v1/ws/dap',
          dapQuery: '?preset=mock',
          dapPresets
        },
        terminalWsPath: '/v1/ws/terminal',
        ptyLoaded: !!idePtyModule,
        lsp: {
          embeddedMonaco: ['typescript', 'javascript', 'css', 'html', 'json', 'markdown'],
          bridgeNote: 'Cada mensaje WebSocket ↔ un mensaje JSON-RPC (con Content-Length hacia el hijo STDIO del language server).',
          fullServerNote: 'Conecta vscode-ws-jsonrpc / monaco-languageclient al mismo host que este playground.',
          spec: 'https://microsoft.github.io/language-server-protocol/'
        },
        dap: {
          bridgeNote: 'Mismo formato de encabezado Content-Length contra el adaptador; preset mock incluido con el agente.',
          note: 'Añade adaptadores reales en config ide.dapAdapters.',
          spec: 'https://microsoft.github.io/debug-adapter-protocol/',
          implementationsList: 'https://microsoft.github.io/debug-adapter-protocol/implementors/adapters/'
        },
        extensionHostNote: 'Extensiones en proceso hijo con API acotada; manifiesto opcional: config/ide-extensions.json → GET /v1/ide/extensions'
      }, { 'cache-control': 'no-store' });
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/ide/extensions') {
      const builtins = [
        { id: 'bitalcer-agent-tools', name: 'Herramientas del agente', version: '0.1.0', kind: 'core', isolation: 'proceso servidor (BitALCER agent)' },
        { id: 'slot-lsp', name: 'Language Server (LSP)', version: '0', kind: 'language', isolation: 'proceso hijo recomendado' },
        { id: 'slot-dap', name: 'Debug Adapter (DAP)', version: '0', kind: 'debug', isolation: 'proceso hijo recomendado' }
      ];
      let userExt = [];
      try {
        const raw = await readText(path.join(agentRoot, 'config', 'ide-extensions.json'));
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.extensions)) userExt = parsed.extensions;
      } catch (_) { /* archivo opcional */ }
      jsonResponse(res, 200, { extensions: [...builtins, ...userExt] }, { 'cache-control': 'no-store' });
      return;
    }

    // Log de acciones del agente
    if (req.method === 'GET' && req.url.startsWith('/v1/agent/log')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const limit = parseInt(urlObj.searchParams.get('limit') ?? '50', 10);
      try {
        const raw = await fs.readFile(resolveFrom(agentRoot, config.agent.logFile), 'utf8');
        const lines = raw.trim().split('\n').filter(Boolean);
        const entries = lines.slice(-limit).map(l => { try { return JSON.parse(l); } catch { return { raw: l }; } });
        jsonResponse(res, 200, { entries: entries.reverse() });
      } catch { jsonResponse(res, 200, { entries: [] }); }
      return;
    }

    // Explorador bootstrap: permite elegir proyecto fuera del workspace actual (solo localhost recomendado)
    if (req.method === 'GET' && req.url.startsWith('/v1/config/browse-shortcuts')) {
      try {
        const shortcuts = await listBootstrapShortcuts();
        jsonResponse(res, 200, { shortcuts });
      } catch {
        jsonResponse(res, 200, { shortcuts: [] });
      }
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/v1/config/browse-any')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const qp = urlObj.searchParams.get('path');
      let absPath;
      if (qp == null || String(qp).trim() === '') {
        absPath = defaultBootstrapListingPath();
      } else {
        absPath = path.resolve(String(qp).trim());
      }
      if (!(await isAllowedBootstrapListing(absPath))) {
        jsonResponse(res, 403, { error: 'Ruta no permitida para explorar (fuera del ámbito de carpetas disponibles).' });
        return;
      }
      const listAbs = await toRealPathSafe(absPath);
      try {
        const entries = await fs.readdir(listAbs, { withFileTypes: true });
        const dirs = entries
          .filter(e => e.isDirectory() && !e.name.startsWith('.'))
          .map(e => ({ name: e.name, path: path.join(listAbs, e.name) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const parentRaw = path.dirname(listAbs);
        let parentEntry = parentRaw !== listAbs ? parentRaw : null;
        if (parentEntry && !(await isAllowedBootstrapListing(parentEntry))) {
          parentEntry = null;
        }
        jsonResponse(res, 200, {
          current: listAbs,
          parent: parentEntry,
          dirs
        });
      } catch {
        jsonResponse(res, 400, { error: 'No se puede leer esa carpeta' });
      }
      return;
    }

    // Explorador de directorios: lista subdirectorios de un path dado
    if (req.method === 'GET' && req.url.startsWith('/v1/config/browse-dir')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const reqPath = urlObj.searchParams.get('path') || getWorkspaceRoot();
      const absPath = path.resolve(reqPath);
      if (!isPathSafe(absPath, getWorkspaceRoot())) {
        jsonResponse(res, 403, { error: 'Acceso denegado: ruta fuera del workspace' });
        return;
      }
      try {
        const entries = await fs.readdir(absPath, { withFileTypes: true });
        const dirs = entries
          .filter(e => e.isDirectory() && !e.name.startsWith('.'))
          .map(e => ({ name: e.name, path: path.join(absPath, e.name) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const parent = path.dirname(absPath);
        jsonResponse(res, 200, {
          current: absPath,
          parent: parent !== absPath ? parent : null,
          dirs
        });
      } catch {
        jsonResponse(res, 400, { error: 'No se puede leer esa carpeta' });
      }
      return;
    }

    // Actualiza el workspace root del agente en runtime
    if (req.method === 'POST' && req.url === '/v1/config/workspace') {
      const body = JSON.parse(await readRequestBody(req) || '{}');
      if (!body.path) {
        jsonResponse(res, 400, { error: 'path is required' });
        return;
      }
      try {
        const absPath = path.resolve(String(body.path).trim());
        const st = await fs.stat(absPath);
        if (!st.isDirectory()) {
          jsonResponse(res, 400, { error: 'La ruta no es un directorio' });
          return;
        }
        const newRoot = await setWorkspaceRoot(absPath);
        jsonResponse(res, 200, { ok: true, workspaceRoot: newRoot });
      } catch {
        jsonResponse(res, 400, { error: 'No existe o no es accesible la carpeta indicada.' });
      }
      return;
    }

    /** Confirmar escrituras pendientes (confirmWrites / F2b) — aplica newContent en disco sin quitar la entrada del undo stack */
    if (req.method === 'POST' && req.url === '/v1/keep') {
      try {
        const body = JSON.parse(await readRequestBody(req) || '{}');
        const requestId = body.requestId;
        if (!requestId) {
          jsonResponse(res, 400, { error: 'requestId requerido' });
          return;
        }
        const entry = undoStack.find((e) => e.requestId === requestId);
        if (!entry) {
          jsonResponse(res, 404, { error: 'No hay revisión pendiente para ese requestId' });
          return;
        }
        const applies = entry.fileChanges.filter((fc) => fc.pendingCommit && fc.newContent != null);
        if (applies.length === 0) {
          jsonResponse(res, 200, { ok: true, applied: [], noop: true });
          return;
        }
        const applied = [];
        for (const fc of applies) {
          const abs = path.resolve(fc.path);
          // No exigir isPathSafe aquí: el lote proviene del mismo proceso (herramienta writeFile) y puede
          // incluir rutas absolutas fuera del workspaceRoot actual (p. ej. carpeta que el usuario indicó).
          const belongs = entry.fileChanges.some((x) => path.resolve(x.path) === abs);
          if (!belongs) {
            jsonResponse(res, 400, { error: 'Ruta no pertenece a este lote de cambios' });
            return;
          }
          try {
            await writeText(abs, fc.newContent);
            applied.push(abs);
          } catch (e) {
            jsonResponse(res, 500, { error: e instanceof Error ? e.message : 'Error al guardar' });
            return;
          }
        }
        for (const fc of entry.fileChanges) {
          delete fc.newContent;
          fc.pendingCommit = false;
        }
        await appendLog(logPath, { action: 'keepCommit', requestId, files: applied.length });
        jsonResponse(res, 200, { ok: true, applied });
      } catch (e) {
        jsonResponse(res, 400, { error: e instanceof Error ? e.message : 'JSON inválido' });
      }
      return;
    }

    // Revertir cambios — Multi-level Undo
    if (req.method === 'POST' && req.url === '/v1/undo') {
      const body = JSON.parse(await readRequestBody(req) || '{}');
      const { requestId: undoReqId, files: clientFiles } = body;
      // Pop from undo stack or use client-provided data
      let entry;
      if (undoReqId) {
        const idx = undoStack.findIndex(e => e.requestId === undoReqId);
        if (idx >= 0) entry = undoStack.splice(idx, 1)[0];
      } else if (clientFiles?.length) {
        entry = { requestId: 'client', fileChanges: clientFiles, timestamp: Date.now() };
      } else if (undoStack.length > 0) {
        entry = undoStack.pop();
      }
      if (!entry) {
        jsonResponse(res, 400, { error: 'Nada que revertir' });
        return;
      }
      const reverted = [];
      const currentContents = [];
      for (const item of entry.fileChanges) {
        try {
          let forwardContent = '';
          try {
            forwardContent = await readText(item.path);
          } catch {
            /* archivo ausente */
          }
          if (item.pendingCommit && item.newContent != null) {
            forwardContent = item.newContent;
          }
          currentContents.push({ path: item.path, previousContent: forwardContent });
          await writeText(item.path, item.previousContent ?? '');
          reverted.push(item.path);
        } catch (e) {
          await appendLog(logPath, { action: 'undoError', path: item.path, error: e.message });
        }
      }
      redoStack.push({ requestId: entry.requestId, fileChanges: currentContents, timestamp: Date.now() });
      await appendLog(logPath, { action: 'undo', reverted });
      jsonResponse(res, 200, { ok: true, reverted, undoLevels: undoStack.length, redoLevels: redoStack.length });
      return;
    }

    // Redo — reapply previously undone changes
    if (req.method === 'POST' && req.url === '/v1/redo') {
      if (redoStack.length === 0) {
        jsonResponse(res, 400, { error: 'Nada que rehacer' });
        return;
      }
      const entry = redoStack.pop();
      const redone = [];
      const prevContents = [];
      for (const item of entry.fileChanges) {
        try {
          let current = '';
          try { current = await readText(item.path); } catch {}
          prevContents.push({ path: item.path, previousContent: current });
          await writeText(item.path, item.previousContent ?? '');
          redone.push(item.path);
        } catch (e) {
          await appendLog(logPath, { action: 'redoError', path: item.path, error: e.message });
        }
      }
      undoStack.push({ requestId: entry.requestId, fileChanges: prevContents, timestamp: Date.now() });
      await appendLog(logPath, { action: 'redo', redone });
      jsonResponse(res, 200, { ok: true, redone, undoLevels: undoStack.length, redoLevels: redoStack.length });
      return;
    }

    // Undo stack info
    if (req.method === 'GET' && req.url === '/v1/undo/stack') {
      jsonResponse(res, 200, {
        undoLevels: undoStack.length,
        redoLevels: redoStack.length,
        entries: undoStack.map(e => ({ requestId: e.requestId, files: e.fileChanges.length, timestamp: e.timestamp })).reverse()
      });
      return;
    }

    /** Diff antes/después para la barra Keep/Undo (solo si el request sigue en undoStack) */
    if (req.method === 'GET' && req.url.startsWith('/v1/undo/preview')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const requestId = urlObj.searchParams.get('requestId');
      const filePath = urlObj.searchParams.get('path');
      if (!requestId || !filePath) {
        jsonResponse(res, 400, { error: 'requestId y path son obligatorios' });
        return;
      }
      const entry = undoStack.find((e) => e.requestId === requestId);
      if (!entry) {
        jsonResponse(res, 404, { error: 'No hay revisión pendiente para ese requestId' });
        return;
      }
      const absPath = path.resolve(filePath);
      const item = entry.fileChanges.find((fc) => path.resolve(fc.path) === absPath);
      if (!item) {
        jsonResponse(res, 404, { error: 'Archivo no forma parte de este lote' });
        return;
      }
      let current = '';
      if (item.pendingCommit && item.newContent != null) {
        current = item.newContent;
      } else {
        try {
          current = await readText(absPath);
        } catch {
          /* nuevo o borrado parcial */
        }
      }
      const before = item.previousContent ?? '';
      const rel = path.relative(getWorkspaceRoot(), absPath).replace(/\\/g, '/') || path.basename(absPath);
      let diff = generateUnifiedDiff(before, current, rel);
      let truncated = false;
      if (diff.length > UNDO_PREVIEW_MAX_DIFF) {
        diff = diff.slice(0, UNDO_PREVIEW_MAX_DIFF) + '\n\n... [diff truncado]';
        truncated = true;
      }
      jsonResponse(res, 200, {
        ok: true,
        path: absPath,
        relativePath: rel,
        truncated,
        diff
      });
      return;
    }

    // Permission response from frontend
    if (req.method === 'POST' && req.url === '/v1/permission/respond') {
      const body = JSON.parse(await readRequestBody(req) || '{}');
      const { id, decision } = body;
      if (!id || !decision) {
        jsonResponse(res, 400, { error: 'id and decision required' });
        return;
      }
      resolvePermission(id, decision);
      jsonResponse(res, 200, { ok: true });
      return;
    }

    // Memory endpoints
    if (req.method === 'GET' && req.url === '/v1/memory') {
      jsonResponse(res, 200, { facts: memoryGetAll() });
      return;
    }
    if (req.method === 'DELETE' && req.url.startsWith('/v1/memory/')) {
      const id = decodeURIComponent(req.url.split('/v1/memory/')[1]);
      if (!id) { jsonResponse(res, 400, { error: 'id required' }); return; }
      const result = memoryForget(id);
      jsonResponse(res, 200, result);
      return;
    }

    // Init project context
    if (req.method === 'POST' && req.url === '/v1/init') {
      try {
        const result = await initProjectContext();
        jsonResponse(res, 200, result);
      } catch (e) {
        jsonResponse(res, 500, { error: e.message });
      }
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/semantic-index/rebuild') {
      try {
        const result = await rebuildSemanticIndexTool();
        jsonResponse(res, result.ok ? 200 : 500, result);
      } catch (e) {
        jsonResponse(res, 500, { ok: false, error: e.message });
      }
      return;
    }

    {
      const p = pathnameOnly(req.url);
      if (req.method === 'POST' && (p === '/v1/mcp/reload' || p === '/api/mcp/reload')) {
        try {
          const result = await reloadMcpServers({
            mcpRoot: config.mcp,
            workspaceRoot: getWorkspaceRoot(),
            agentRoot,
            logFilePath: logPath
          });
          jsonResponse(res, 200, { ok: true, reloaded: true, ...result });
        } catch (e) {
          jsonResponse(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
        }
        return;
      }
    }

    if (req.method === 'GET' && pathnameOnly(req.url).startsWith('/v1/config/mcp-workspace')) {
      try {
        const urlObj = new URL(req.url, 'http://localhost');
        const serverId = urlObj.searchParams.get('serverId') || 'whatsapp-cloud';
        const ws = getWorkspaceRoot();
        const snap = await getWorkspaceMcpCredentialsStatus({ workspaceRoot: ws, serverId });
        jsonResponse(res, 200, { ok: true, ...snap }, { 'cache-control': 'no-store' });
      } catch (e) {
        jsonResponse(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      return;
    }

    if (req.method === 'POST' && pathnameOnly(req.url) === '/v1/config/mcp-workspace') {
      let body;
      try {
        body = JSON.parse((await readRequestBody(req)) || '{}');
      } catch {
        jsonResponse(res, 400, { ok: false, error: 'JSON inválido' });
        return;
      }
      const serverId = typeof body.serverId === 'string' && body.serverId.trim() ? body.serverId.trim() : 'whatsapp-cloud';
      const ws = path.resolve(getWorkspaceRoot());
      const mcpAbs = path.join(ws, 'mcp.json');
      if (!isPathSafe(mcpAbs, ws)) {
        jsonResponse(res, 403, { ok: false, error: 'Workspace inválido' });
        return;
      }
      try {
        const merged = await mergeWorkspaceMcpCredentials({
          workspaceRoot: ws,
          agentRoot,
          serverId,
          env: body.env && typeof body.env === 'object' ? body.env : {},
          disabled: body.disabled
        });
        // No bloquear la UI esperando recarga MCP completa (puede tardar por auth/timeout de proveedores).
        const reloadTask = reloadMcpServers({
          mcpRoot: config.mcp,
          workspaceRoot: ws,
          agentRoot,
          logFilePath: logPath
        })
          .then((reloaded) => {
            const srv = Array.isArray(reloaded?.servers) ? reloaded.servers : [];
            return {
              ok: true,
              serverCount: srv.length,
              servers: srv.map((s) => ({
                id: s.id,
                toolCount: Array.isArray(s.tools) ? s.tools.length : 0,
                error: s.error ? String(s.error).slice(0, 200) : undefined
              }))
            };
          })
          .catch((reErr) => ({
            ok: false,
            error: reErr instanceof Error ? reErr.message : String(reErr)
          }));
        let mcpReloadSummary = { queued: true };
        try {
          mcpReloadSummary = await Promise.race([
            reloadTask,
            new Promise((resolve) => setTimeout(() => resolve({ queued: true, timeoutMs: 1800 }), 1800))
          ]);
        } catch {
          mcpReloadSummary = { queued: true };
        }
        await appendLog(logPath, {
          action: 'mcpWorkspaceCredentialsHttp',
          serverId,
          keys: body.env && typeof body.env === 'object' ? Object.keys(body.env) : []
        });
        jsonResponse(res, 200, { ok: true, ...merged, mcpReload: mcpReloadSummary });
      } catch (e) {
        jsonResponse(res, 400, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      return;
    }

    if (req.method === 'GET' && pathnameOnly(req.url) === '/v1/config/mcp-telegram-login/status') {
      jsonResponse(res, 200, { ok: true, ...getTelegramLoginSnapshot() }, { 'cache-control': 'no-store' });
      return;
    }

    if (req.method === 'POST' && pathnameOnly(req.url) === '/v1/config/mcp-telegram-login/stop') {
      stopTelegramLogin('stopped');
      await appendLog(logPath, { action: 'telegramQrLoginStop' }).catch(() => {});
      jsonResponse(res, 200, { ok: true, ...getTelegramLoginSnapshot() });
      return;
    }

    if (req.method === 'POST' && pathnameOnly(req.url) === '/v1/config/mcp-telegram-login/start') {
      if (telegramQrLogin.proc) {
        jsonResponse(res, 200, { ok: true, alreadyRunning: true, ...getTelegramLoginSnapshot() });
        return;
      }
      const ws = path.resolve(getWorkspaceRoot());
      const mcpPath = path.join(ws, 'mcp.json');
      let apiId = '';
      let apiHash = '';
      let wslDistro = '';
      try {
        const raw = await readText(mcpPath);
        const j = JSON.parse(raw);
        apiId = String(j?.mcpServers?.['telegram-local']?.env?.TELEGRAM_API_ID || '').trim();
        apiHash = String(j?.mcpServers?.['telegram-local']?.env?.TELEGRAM_API_HASH || '').trim();
        wslDistro = String(j?.mcpServers?.['telegram-local']?.wslDistro || '').trim();
      } catch {
        /* ignore */
      }
      if (!apiId || !apiHash) {
        jsonResponse(res, 400, {
          ok: false,
          error: 'Faltan TELEGRAM_API_ID/TELEGRAM_API_HASH en mcp.json (telegram-local).'
        });
        return;
      }
      telegramQrLogin.status = 'starting';
      telegramQrLogin.startedAt = Date.now();
      telegramQrLogin.endedAt = 0;
      telegramQrLogin.exitCode = null;
      telegramQrLogin.lines = [];
      telegramQrLogin.error = '';
      /** @type {import('child_process').ChildProcessWithoutNullStreams} */
      let child;
      if (process.platform === 'win32' && isTelegramMcpWslEnabled()) {
        if (!wslTelegramProbe()) {
          telegramQrLogin.status = 'error';
          telegramQrLogin.error =
            'WSL2 no responde (wsl.exe). Instala o repara WSL para el login QR de Telegram en Windows.';
          jsonResponse(res, 503, {
            ok: false,
            error: telegramQrLogin.error,
            ...getTelegramLoginSnapshot()
          });
          return;
        }
        const wsl = buildWslSpawnForTelegramMcp({
          workspaceRootWin: ws,
          command: 'node',
          args: [
            path.relative(ws, TELEGRAM_MCP_CLI_JS).split(path.sep).join('/'),
            'login'
          ],
          env: { TELEGRAM_API_ID: apiId, TELEGRAM_API_HASH: apiHash },
          wslDistro
        });
        child = spawn(wsl.file, wsl.args, {
          cwd: ws,
          shell: false,
          windowsHide: true,
          env: { ...process.env },
          stdio: ['ignore', 'pipe', 'pipe']
        });
        child.on('close', () => {
          try {
            wsl.cleanup();
          } catch {
            /* noop */
          }
        });
      } else {
        const nodeCmd = process.execPath;
        child = spawn(nodeCmd, [TELEGRAM_MCP_CLI_JS, 'login'], {
          cwd: ws,
          shell: false,
          windowsHide: true,
          env: { ...process.env, TELEGRAM_API_ID: apiId, TELEGRAM_API_HASH: apiHash },
          stdio: ['ignore', 'pipe', 'pipe']
        });
      }
      telegramQrLogin.proc = child;
      child.stdout.on('data', (buf) => pushTelegramLoginLines(String(buf || '')));
      child.stderr.on('data', (buf) => pushTelegramLoginLines(String(buf || '')));
      child.on('error', (err) => {
        telegramQrLogin.error = err instanceof Error ? err.message : String(err);
        telegramQrLogin.status = 'error';
      });
      child.on('close', (code) => {
        telegramQrLogin.proc = null;
        telegramQrLogin.endedAt = Date.now();
        telegramQrLogin.exitCode = typeof code === 'number' ? code : null;
        if (telegramQrLogin.status !== 'linked' && telegramQrLogin.status !== 'error' && telegramQrLogin.status !== 'stopped') {
          telegramQrLogin.status = code === 0 ? 'finished' : 'error';
        }
      });
      await appendLog(logPath, { action: 'telegramQrLoginStart', cwd: ws }).catch(() => {});
      jsonResponse(res, 200, { ok: true, started: true, ...getTelegramLoginSnapshot() });
      return;
    }

    // Slash commands CRUD
    if (req.method === 'GET' && req.url === '/v1/commands') {
      try {
        const cmdPath = path.join(agentRoot, 'data', 'commands.json');
        const raw = await readText(cmdPath);
        jsonResponse(res, 200, JSON.parse(raw));
      } catch { jsonResponse(res, 200, []); }
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/commands') {
      const body = JSON.parse(await readRequestBody(req) || '{}');
      if (!body.name || !body.prompt) {
        jsonResponse(res, 400, { error: 'name and prompt required' });
        return;
      }
      const cmdPath = path.join(agentRoot, 'data', 'commands.json');
      let cmds = [];
      try { cmds = JSON.parse(await readText(cmdPath)); } catch {}
      const idx = cmds.findIndex(c => c.name === body.name);
      if (idx >= 0) cmds[idx] = body; else cmds.push(body);
      await writeText(cmdPath, JSON.stringify(cmds, null, 2));
      jsonResponse(res, 200, { ok: true, commands: cmds });
      return;
    }
    if (req.method === 'DELETE' && req.url.startsWith('/v1/commands/')) {
      const name = decodeURIComponent(req.url.split('/v1/commands/')[1]);
      const cmdPath = path.join(agentRoot, 'data', 'commands.json');
      let cmds = [];
      try { cmds = JSON.parse(await readText(cmdPath)); } catch {}
      cmds = cmds.filter(c => c.name !== name);
      await writeText(cmdPath, JSON.stringify(cmds, null, 2));
      jsonResponse(res, 200, { ok: true, commands: cmds });
      return;
    }

    // Fuzzy file search for @ references (confined to workspace)
    if (req.method === 'GET' && req.url.startsWith('/v1/files/search')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const q = (urlObj.searchParams.get('q') || '').toLowerCase();
      const maxDepthRaw = Number.parseInt(urlObj.searchParams.get('maxDepth') || '8', 10);
      const maxDepth = Number.isFinite(maxDepthRaw) ? Math.min(16, Math.max(1, maxDepthRaw)) : 8;
      const limitRaw = Number.parseInt(urlObj.searchParams.get('limit') || '40', 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(120, Math.max(1, limitRaw)) : 40;
      if (!q || q.length < 1) { jsonResponse(res, 200, { files: [] }); return; }
      if (q.includes('..')) { jsonResponse(res, 400, { error: 'Query inválida' }); return; }
      const ws = getWorkspaceRoot();
      const results = [];
      async function walk(dir, depth = 0) {
        if (depth > maxDepth || results.length >= limit) return;
        try {
          const entries = await fs.readdir(dir, { withFileTypes: true });
          for (const e of entries) {
            if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'logs') continue;
            const full = path.join(dir, e.name);
            const rel = path.relative(ws, full).replace(/\\/g, '/');
            if (e.isDirectory()) { await walk(full, depth + 1); if (results.length >= limit) return; }
            else if (rel.toLowerCase().includes(q) || e.name.toLowerCase().includes(q)) {
              results.push({ name: e.name, path: rel });
              if (results.length >= limit) return;
            }
          }
        } catch {}
      }
      await walk(ws);
      jsonResponse(res, 200, { files: results });
      return;
    }

    // ──────────── Simple Chat (no tools, no agent loop) ────────────
    if (req.method === 'POST' && req.url === '/v1/chat/simple') {
      const rawBody = await readRequestBody(req);
      const payload = JSON.parse(rawBody || '{}');
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      const requestedModel = (payload.model ?? config.ollama.defaultModel).trim();
      const model = (requestedModel === 'BitALCER AI' || requestedModel === 'bitalcer ai') ? config.ollama.defaultModel : requestedModel;
      const useStream = payload.stream === true;
      const systemContent = payload.system ?? 'Eres un asistente de IA útil, conciso y amigable. Responde en el mismo idioma que el usuario. Usa markdown cuando sea apropiado para formatear tu respuesta.';

      if (messages.length === 0) {
        jsonResponse(res, 400, { error: 'messages are required' });
        return;
      }

      // Build Ollama messages (keep existing system messages or prepend default)
      const hasSystem = messages.some(m => m.role === 'system');
      const ollamaMessages = hasSystem ? messages : [{ role: 'system', content: systemContent }, ...messages];

      const isCloud = model.includes(':cloud');
      const timeoutMs = isCloud ? (config.agent.cloudRequestTimeoutMs ?? 90000) : (config.agent.modelRequestTimeoutMs ?? 300000);

      if (useStream) {
        // SSE streaming — forward Ollama stream token by token
        res.writeHead(200, {
          ...CORS_HEADERS,
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          'connection': 'keep-alive'
        });
        const keepAlive = setInterval(() => { res.write(': ping\n\n'); }, 5000);
        const id = `chatcmpl-${randomUUID()}`;
        const created = Math.floor(Date.now() / 1000);

        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);

          const ollamaResp = await fetch(`${config.ollama.baseUrl}/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              model,
              stream: true,
              options: isCloud ? {} : (config.ollama.options ?? {}),
              messages: ollamaMessages
            })
          });
          clearTimeout(timeout);

          if (!ollamaResp.ok) {
            const errText = await ollamaResp.text();
            throw new Error(`Ollama ${ollamaResp.status}: ${errText}`);
          }

          // First chunk: role
          res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })}\n\n`);

          // Stream tokens from Ollama NDJSON
          const reader = ollamaResp.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const obj = JSON.parse(line);
                const token = obj.message?.content;
                if (token) {
                  res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: token }, finish_reason: null }] })}\n\n`);
                }
                if (obj.done) {
                  res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
                }
              } catch { /* skip malformed */ }
            }
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
        } finally {
          clearInterval(keepAlive);
          res.write('data: [DONE]\n\n');
          res.end();
        }
        return;
      }

      // Non-streaming path
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        const ollamaResp = await fetch(`${config.ollama.baseUrl}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            stream: false,
            options: isCloud ? {} : (config.ollama.options ?? {}),
            messages: ollamaMessages
          })
        });
        clearTimeout(timeout);
        if (!ollamaResp.ok) {
          const errText = await ollamaResp.text();
          throw new Error(`Ollama ${ollamaResp.status}: ${errText}`);
        }
        const data = await ollamaResp.json();
        const content = data.message?.content ?? '';
        jsonResponse(res, 200, {
          id: `chatcmpl-${randomUUID()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        jsonResponse(res, 502, { error: errMsg });
      }
      return;
    }

    // ──────────── Session Management ────────────
    if (req.method === 'GET' && req.url === '/v1/sessions') {
      try {
        const sessions = await listSessions();
        jsonResponse(res, 200, { sessions });
      } catch (e) {
        jsonResponse(res, 500, { error: e.message });
      }
      return;
    }

    if (req.method === 'GET' && req.url.startsWith('/v1/sessions/')) {
      const id = decodeURIComponent(req.url.split('/v1/sessions/')[1]);
      if (!id) { jsonResponse(res, 400, { error: 'id required' }); return; }
      try {
        const session = await loadSession(id);
        if (!session) { jsonResponse(res, 404, { error: 'Session not found' }); return; }
        jsonResponse(res, 200, session);
      } catch (e) {
        jsonResponse(res, 500, { error: e.message });
      }
      return;
    }

    if (req.method === 'DELETE' && req.url.startsWith('/v1/sessions/')) {
      const id = decodeURIComponent(req.url.split('/v1/sessions/')[1]);
      if (!id) { jsonResponse(res, 400, { error: 'id required' }); return; }
      try {
        const ok = await deleteSession(id);
        jsonResponse(res, 200, { ok, id });
      } catch (e) {
        jsonResponse(res, 500, { error: e.message });
      }
      return;
    }

    // ──────────── Token Usage Stats ────────────
    if (req.method === 'GET' && req.url === '/v1/tokens/usage') {
      jsonResponse(res, 200, {
        total: tokenTracker.getTotalUsage(),
        sessions: Object.fromEntries(tokenTracker.sessions)
      });
      return;
    }

    // ──────────── System Status (extended health) ────────────
    // ─── API Keys ───
    if (req.method === 'POST' && req.url === '/v1/config/apikeys') {
      const body = await readRequestBody(req);
      const data = JSON.parse(body);
      const result = await updateApiKeys(data);
      if (result.persisted) {
        await refreshApiKeysFromDisk();
      }
      jsonResponse(res, 200, result);
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/status') {
      await refreshApiKeysFromDisk();
      jsonResponse(res, 200, {
        ok: true,
        fileWatcher: isWatcherActive(),
        tokenUsage: tokenTracker.getTotalUsage(),
        undoLevels: undoStack.length,
        redoLevels: redoStack.length,
        config: getAgentConfig(),
        orchestrator: getOrchestratorStatus()
      }, { 'cache-control': 'no-store' });
      return;
    }

    if (req.method === 'GET' && req.url === '/v1/billing/deepseek-balance') {
      try {
        const result = await fetchDeepSeekUserBalance();
        const status = result.ok ? 200 : result.code === 'no_key' ? 400 : 502;
        jsonResponse(res, status, result, { 'cache-control': 'no-store' });
      } catch (e) {
        jsonResponse(res, 500, {
          ok: false,
          code: 'server',
          message: e instanceof Error ? e.message : 'unknown'
        });
      }
      return;
    }

    // ──────────── Orchestrator Educativo ────────────
    if (req.method === 'POST' && req.url === '/v1/chat/educativo') {
      const rawBody = await readRequestBody(req);
      const payload = JSON.parse(rawBody || '{}');
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      const lastUser = messages.filter(m => m.role === 'user').pop();
      const mensaje = lastUser?.content || '';
      const historial = messages.filter(m => m.role !== 'system').slice(0, -1);
      const requestedModel = (payload.model ?? config.ollama.defaultModel).trim();
      const model = (requestedModel === 'BitALCER AI' || requestedModel === 'bitalcer ai') ? config.ollama.defaultModel : requestedModel;
      const useStream = payload.stream === true;
      const sessionId = payload.sessionId || payload.metadata?.sessionId || `ses_${randomUUID().slice(0, 12)}`;
      const mode = payload.metadata?.mode || null;

      if (!mensaje.trim()) {
        jsonResponse(res, 400, { error: 'messages are required' });
        return;
      }

      try {
        const result = await orchestratorHandle({
          mensaje,
          sessionId,
          historial,
          model,
          stream: useStream,
          mode
        });

        if (result.stream && result.body) {
          // Streaming SSE
          res.writeHead(200, {
            ...CORS_HEADERS,
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache',
            'connection': 'keep-alive'
          });
          const keepAlive = setInterval(() => { res.write(': ping\n\n'); }, 5000);
          const id = `chatcmpl-${randomUUID()}`;
          const created = Math.floor(Date.now() / 1000);

          // First chunk
          res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] })}\n\n`);

          const reader = result.body.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              const lines = buf.split('\n');
              buf = lines.pop();
              for (const line of lines) {
                if (!line.trim()) continue;
                try {
                  const obj = JSON.parse(line);
                  const token = obj.message?.content;
                  if (token) {
                    res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: token }, finish_reason: null }] })}\n\n`);
                  }
                  if (obj.done) {
                    res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
                  }
                } catch { /* skip malformed */ }
              }
            }
          } catch (streamErr) {
            res.write(`data: ${JSON.stringify({ error: streamErr.message })}\n\n`);
          } finally {
            clearInterval(keepAlive);
            // Metadata event
            if (result.metadata) {
              res.write(`event: metadata\ndata: ${JSON.stringify(result.metadata)}\n\n`);
            }
            res.write('data: [DONE]\n\n');
            res.end();
          }
          return;
        }

        // Non-streaming
        const id = `chatcmpl-${randomUUID()}`;
        jsonResponse(res, 200, {
          id,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: 'assistant', content: result.content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: result.metadata?.tokens?.contexto ?? 0, completion_tokens: result.metadata?.tokens?.respuesta ?? 0, total_tokens: result.metadata?.tokens?.total ?? 0 },
          metadata: result.metadata
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await appendLog(logPath, { action: 'orchestratorError', error: errMsg.slice(0, 300) });
        jsonResponse(res, 500, { error: errMsg });
      }
      return;
    }

    // ──────────── Metrics Endpoints ────────────
    if (req.method === 'GET' && req.url.startsWith('/api/metrics')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const period = urlObj.searchParams.get('period') || '24h';
      const periodDays = period === '7d' ? 7 : period === '30d' ? 30 : 1;

      if (req.url.includes('/live')) {
        const recent = await getRecentRequests(10);
        jsonResponse(res, 200, recent);
      } else {
        const metrics = await getAggregateMetrics(periodDays);
        jsonResponse(res, 200, metrics);
      }
      return;
    }

    // ──────────── Orchestrator Status ────────────
    if (req.method === 'GET' && req.url === '/api/orchestrator/status') {
      jsonResponse(res, 200, getOrchestratorStatus());
      return;
    }

    jsonResponse(res, 404, { error: 'Not found' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown server error';
    const normalizedMessage = message === 'fetch failed'
      ? `Fallo de red (fetch): no se pudo contactar al proveedor del modelo. Si usas API (p. ej. DeepSeek), revisa Internet, firewall y clave. Si usas modelos locales, que Ollama esté activo en ${config.ollama.baseUrl}.`
      : message;
    await appendLog(logPath, {
      action: 'serverError',
      error: normalizedMessage
    });
    jsonResponse(res, 500, {
      error: normalizedMessage
    });
  }
});

// ─── Orchestrator Initialization ───────────────────────────────────────────
async function initOrchestratorSystem() {
  try {
    // Teacher profiles
    const profilesDir = resolveFrom(agentRoot, config.orchestrator?.teacherProfile?.persistPath || 'data/profiles');
    await initTeacherProfiles(profilesDir);

    // Metrics
    const metricsDir = resolveFrom(agentRoot, config.orchestrator?.metrics?.persistPath || 'data/metrics');
    await initMetrics(metricsDir, {
      retentionDays: config.orchestrator?.metrics?.retentionDays ?? 30,
      enabled: config.orchestrator?.metrics?.enabled !== false
    });

    // CNB-RAG (puede no existir aún)
    let cnbRag = null;
    try {
      cnbRag = await import('./cnb-rag.js');
    } catch {
      console.log('[Orchestrator] cnb-rag.js no disponible — RAG educativo deshabilitado');
    }

    // Orchestrator
    await initOrchestrator({
      config,
      providers: null,
      codeRag: { searchContext: codeRagSearch, getIndexStats: codeRagStats },
      cnbRag
    });

    console.log('[Orchestrator] Sistema inicializado');
  } catch (err) {
    console.error('[Orchestrator] Error de inicialización:', err.message);
  }
}

await initOrchestratorSystem();

try {
  idePtyModule = (await import('node-pty')).default;
} catch (e) {
  const msg = e instanceof Error ? e.message : String(e);
  console.warn('[IDE] Terminal PTY no disponible:', msg);
}

attachIdeWebSocketGateway(server, {
  idePtyModule,
  getWorkspaceRoot,
  agentRoot,
  ideConfig: config.ide && typeof config.ide === 'object' ? config.ide : {}
});

const listenPort = Number(process.env.PORT) || config.server.port;
const listenHost = process.env.HOST || config.server.host;
server.listen(listenPort, listenHost, () => {
  console.log(`AI agent server listening on http://${listenHost}:${listenPort}`);
});