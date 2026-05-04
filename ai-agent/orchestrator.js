// ─── Orquestador Global BitALCER ─────────────────────────────────────────────
// Coordina RAG Educativo + Code-RAG + LLM General con routing inteligente,
// gestión de contexto, anti-alucinación cross-module y circuit breaker.
//
// Contratos:
//   RoutingDecision { engines[], priority, mergeMode, confidence }
//   EngineResult    { source, content, citations[], confidence, tokensCost, latencyMs }

import { randomUUID } from 'node:crypto';
import { estimateTokens, estimateMessagesTokens } from './tokens.js';
import { memoryRecall } from './memory.js';
import {
  loadProfile, updateProfile, enrichQueryWithProfile, detectEntidades
} from './teacher-profile.js';
import {
  recordRequest, createRequestMetrics, logWarning
} from './metrics.js';

// ─── Lazy imports (los módulos pueden no existir aún) ────────────────────────

let cnbRag = null;
let codeRag = null;
let providers = null;
let config = null;

// ─── Inicialización ──────────────────────────────────────────────────────────

export async function initOrchestrator(deps) {
  config = deps.config;
  providers = deps.providers;

  // Code-RAG (rag.js) — siempre disponible
  try {
    codeRag = deps.codeRag || null;
  } catch { codeRag = null; }

  // CNB-RAG (cnb-rag.js) — puede no existir aún
  try {
    cnbRag = deps.cnbRag || null;
  } catch { cnbRag = null; }

  console.log('[Orchestrator] Inicializado',
    `cnb-rag: ${cnbRag ? 'OK' : 'NO DISPONIBLE'}`,
    `code-rag: ${codeRag ? 'OK' : 'NO DISPONIBLE'}`
  );
}

// ─── Configuración del orquestador ───────────────────────────────────────────

function getOrchestratorConfig() {
  const oc = config?.orchestrator || {};
  return {
    router: {
      version: oc.router?.version || 'v1',
      llmAssistThreshold: oc.router?.llmAssistThreshold ?? 0.6,
      defaultEngine: oc.router?.defaultEngine || 'llm-general'
    },
    context: {
      maxTokens: oc.context?.maxTokens ?? 4096,
      systemPromptTokens: oc.context?.systemPromptTokens ?? 300,
      responseHeadroom: oc.context?.responseHeadroom ?? 1500,
      maxHistoryTurns: oc.context?.maxHistoryTurns ?? 10,
      cacheStaleTurns: oc.context?.cacheStaleTurns ?? 3
    },
    fallback: {
      circuitBreakerThreshold: oc.fallback?.circuitBreakerThreshold ?? 3,
      circuitBreakerResetMs: oc.fallback?.circuitBreakerResetMs ?? 30000,
      minConfidence: oc.fallback?.minConfidence ?? 0.3
    },
    concurrency: {
      maxConcurrentLLM: oc.concurrency?.maxConcurrentLLM ?? 5,
      maxQueue: oc.concurrency?.maxQueue ?? 10,
      rateLimitPerMinute: oc.concurrency?.rateLimitPerMinute ?? 30
    },
    strictMode: oc.strictMode ?? false
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// CIRCUIT BREAKER — Por motor
// ═════════════════════════════════════════════════════════════════════════════

const circuitBreakers = {};

function getCircuitBreaker(engine) {
  if (!circuitBreakers[engine]) {
    circuitBreakers[engine] = {
      engine,
      state: 'closed', // closed | open | half-open
      failureCount: 0,
      failureThreshold: getOrchestratorConfig().fallback.circuitBreakerThreshold,
      resetTimeMs: getOrchestratorConfig().fallback.circuitBreakerResetMs,
      lastFailureAt: 0
    };
  }
  return circuitBreakers[engine];
}

function checkCircuit(engine) {
  const breaker = getCircuitBreaker(engine);
  if (breaker.state === 'open') {
    if (Date.now() - breaker.lastFailureAt > breaker.resetTimeMs) {
      breaker.state = 'half-open';
      return 'ALLOW'; // intento de prueba
    }
    return 'BLOCK';
  }
  return 'ALLOW'; // closed o half-open
}

function registerFailure(engine) {
  const breaker = getCircuitBreaker(engine);
  breaker.failureCount++;
  breaker.lastFailureAt = Date.now();
  if (breaker.failureCount >= breaker.failureThreshold) {
    breaker.state = 'open';
    console.log(`[CircuitBreaker] ${engine} → OPEN (${breaker.failureCount} fallos)`);
  }
}

function registerSuccess(engine) {
  const breaker = getCircuitBreaker(engine);
  breaker.failureCount = 0;
  breaker.state = 'closed';
}

export function getCircuitBreakerStates() {
  return { ...circuitBreakers };
}

// ═════════════════════════════════════════════════════════════════════════════
// CONCURRENCY CONTROL — Semáforo para LLM
// ═════════════════════════════════════════════════════════════════════════════

class Semaphore {
  constructor(max) {
    this.max = max;
    this.current = 0;
    this.queue = [];
  }
  async acquire() {
    if (this.current < this.max) {
      this.current++;
      return;
    }
    return new Promise((resolve, reject) => {
      const maxQueue = getOrchestratorConfig().concurrency.maxQueue;
      if (this.queue.length >= maxQueue) {
        reject(new Error('TOO_MANY_REQUESTS'));
        return;
      }
      this.queue.push(resolve);
    });
  }
  release() {
    this.current--;
    if (this.queue.length > 0) {
      this.current++;
      const next = this.queue.shift();
      next();
    }
  }
}

const llmSemaphore = new Semaphore(5);

// Rate limiter simple
const rateWindow = { timestamps: [], windowMs: 60000 };

function checkRateLimit() {
  const now = Date.now();
  const limit = getOrchestratorConfig().concurrency.rateLimitPerMinute;
  rateWindow.timestamps = rateWindow.timestamps.filter(t => now - t < rateWindow.windowMs);
  if (rateWindow.timestamps.length >= limit) {
    return false;
  }
  rateWindow.timestamps.push(now);
  return true;
}

// ═════════════════════════════════════════════════════════════════════════════
// CONTEXT CACHE — Por sesión
// ═════════════════════════════════════════════════════════════════════════════

const contextCache = new Map();
const MAX_CACHE_ENTRIES = 50;

function getCacheKey(sessionId) {
  return sessionId;
}

function getCachedContext(sessionId, mensaje) {
  const entry = contextCache.get(getCacheKey(sessionId));
  if (!entry) return null;

  const oc = getOrchestratorConfig();

  // Invalidar si demasiados turnos
  if (entry.turnsSinceRAG >= oc.context.cacheStaleTurns) return null;

  // Invalidar si cambio de grado o área
  const newEntidades = detectEntidades(mensaje);
  const oldEntidades = detectEntidades(entry.lastQuery);

  if (newEntidades.grado && oldEntidades.grado && newEntidades.grado !== oldEntidades.grado) return null;
  if (newEntidades.area && oldEntidades.area && newEntidades.area !== oldEntidades.area) return null;

  // Invalidar si baja similitud (heurística simple por tokens compartidos)
  const newTokens = new Set(mensaje.toLowerCase().split(/\s+/).filter(t => t.length > 2));
  const oldTokens = new Set(entry.lastQuery.toLowerCase().split(/\s+/).filter(t => t.length > 2));
  let shared = 0;
  for (const t of newTokens) { if (oldTokens.has(t)) shared++; }
  const similarity = oldTokens.size > 0 ? shared / oldTokens.size : 0;
  if (similarity < 0.3) return null;

  // Cache hit
  entry.turnsSinceRAG++;
  return entry;
}

function setCachedContext(sessionId, query, cnbContext, codeContext, routing) {
  // Evict si hace falta
  if (contextCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = contextCache.keys().next().value;
    contextCache.delete(oldestKey);
  }

  contextCache.set(getCacheKey(sessionId), {
    sessionId,
    lastQuery: query,
    lastRouting: routing,
    lastCnbContext: cnbContext,
    lastCodeContext: codeContext,
    turnsSinceRAG: 0,
    cachedAt: Date.now()
  });
}

export function invalidateCache(sessionId) {
  contextCache.delete(getCacheKey(sessionId));
}

// ═════════════════════════════════════════════════════════════════════════════
// ROUTER INTELIGENTE
// ═════════════════════════════════════════════════════════════════════════════

// Keywords CNB
const CNB_KEYWORDS = new Set([
  'competencia', 'competencias', 'indicador', 'indicadores', 'logro', 'logros',
  'cnb', 'currículo', 'curriculo', 'curricular', 'curriculares',
  'área', 'area', 'áreas', 'areas',
  'malla', 'dosificación', 'dosificacion', 'planificación', 'planificacion',
  'secuencia', 'didáctica', 'didactica', 'evaluación', 'evaluacion',
  'estándar', 'estandar', 'contenido', 'contenidos', 'declarativo',
  'procedimental', 'actitudinal', 'eje', 'transversal',
  'primaria', 'básico', 'basico', 'preprimaria', 'grado',
  'matemáticas', 'matematicas', 'comunicación', 'comunicacion',
  'ciencias', 'naturales', 'sociales', 'formación', 'formacion',
  'ciudadana', 'expresión', 'expresion', 'artística', 'artistica',
  'productividad', 'educación', 'educacion', 'física', 'fisica'
]);

const SECURITY_KEYWORDS = new Set([
  'vulnerabilidad', 'vulnerabilidades', 'seguridad', 'security',
  'escaneo', 'escanear', 'scan', 'scanner', 'pentest', 'pentesting',
  'xss', 'sqli', 'sql injection', 'inyección', 'inyeccion',
  'csrf', 'cors', 'ssl', 'tls', 'certificado', 'https',
  'headers', 'cabeceras', 'cookies', 'puertos', 'ports',
  'firewall', 'waf', 'owasp', 'cve', 'exploit',
  'malware', 'phishing', 'brute force', 'fuerza bruta',
  'hacking', 'hackear', 'hackeo', 'ciberseguridad'
]);

const CODE_KEYWORDS = new Set([
  'código', 'codigo', 'code', 'función', 'funcion', 'function',
  'variable', 'clase', 'class', 'error', 'bug', 'debug',
  'html', 'css', 'javascript', 'js', 'python', 'php', 'sql',
  'app', 'aplicación', 'aplicacion', 'programa', 'programar',
  'archivo', 'file', 'carpeta', 'proyecto', 'npm', 'node',
  'react', 'api', 'endpoint', 'servidor', 'server',
  'database', 'base de datos', 'import', 'export', 'módulo', 'modulo',
  'instalar', 'ejecutar', 'compilar', 'deploy', 'repositorio', 'git'
]);

const GREETINGS = new Set([
  'hola', 'hello', 'hi', 'hey', 'buenos días', 'buenos dias',
  'buenas tardes', 'buenas noches', 'gracias', 'thanks', 'adiós',
  'adios', 'bye', 'chao', 'saludos'
]);

const META_KEYWORDS = new Set([
  'modelo', 'modelos', 'versión', 'version', 'sistema', 'configuración',
  'configuracion', 'capacidades', 'herramientas', 'tools', 'quién eres',
  'quien eres', 'qué puedes', 'que puedes'
]);

// Patterns para intenciones específicas
const PLANIFICACION_PATTERNS = [
  /\bplanific/i, /\bsecuencia\s+did[aá]ctica/i, /\bdosific/i,
  /\bplan\s+de\s+clase/i, /\bunidad\s+did[aá]ctica/i
];

const EVALUACION_PATTERNS = [
  /\beval[uú]a/i, /\brúbrica|rubrica/i, /\bindicador.*logro/i,
  /\bqu[eé]\s+(?:indicadores?|criterios?)\s+(?:evalúo|evaluo|uso|aplico)/i
];

const CODE_GEN_PATTERNS = [
  /\bcrea(?:me)?\s+(?:una?\s+)?(?:app|aplicaci|programa|juego|p[aá]gina)/i,
  /\bhazme\s+/i, /\bgenera\s+(?:un\s+)?c[oó]digo/i,
  /\bdesarrolla/i, /\bconstruye/i
];

const CODE_DEBUG_PATTERNS = [
  /\berror\s+en\s+l[ií]nea/i, /\bda\s+error/i, /\bno\s+funciona/i,
  /\bdebug/i, /\bcorrige/i, /\bfix/i, /\barregl/i
];

const CODE_EXPLAIN_PATTERNS = [
  /\bexplica\s+(?:qu[eé]\s+hace|este|esta|el)\s+/i, /\bqu[eé]\s+hace\s+est/i,
  /\bc[oó]mo\s+funciona\s+est/i
];

/**
 * @param {string} mensaje
 * @param {Array} historial
 * @param {object} perfil
 * @returns {RoutingDecision}
 */
function clasificarIntencion(mensaje, historial = [], perfil = null) {
  const lower = mensaje.toLowerCase().trim();
  const tokens = lower.split(/\s+/).filter(t => t.length > 1);

  // Saludos directos
  for (const tok of tokens) {
    if (GREETINGS.has(tok)) {
      // Solo si es un mensaje corto
      if (tokens.length <= 4) {
        return { engines: ['llm-general'], priority: 'llm-general', mergeMode: 'single', confidence: 0.95, intencion: 'saludo-casual' };
      }
    }
  }

  // Meta-sistema
  for (const tok of tokens) {
    if (META_KEYWORDS.has(tok)) {
      if (tokens.length <= 8) {
        return { engines: ['llm-general'], priority: 'llm-general', mergeMode: 'single', confidence: 0.9, intencion: 'meta-sistema' };
      }
    }
  }

  // Contar señales
  let senalesCnb = 0;
  let senalesCodigo = 0;
  let senalesGeneral = 0;

  for (const tok of tokens) {
    if (CNB_KEYWORDS.has(tok)) senalesCnb++;
    if (CODE_KEYWORDS.has(tok)) senalesCodigo++;
  }

  // Patterns específicos
  let intencion = 'unknown';

  // Planificación
  for (const p of PLANIFICACION_PATTERNS) {
    if (p.test(mensaje)) { senalesCnb += 3; intencion = 'cnb-planificacion'; break; }
  }

  // Evaluación
  if (intencion === 'unknown') {
    for (const p of EVALUACION_PATTERNS) {
      if (p.test(mensaje)) { senalesCnb += 3; intencion = 'cnb-evaluacion'; break; }
    }
  }

  // Code gen
  for (const p of CODE_GEN_PATTERNS) {
    if (p.test(mensaje)) { senalesCodigo += 3; if (intencion === 'unknown') intencion = 'codigo-generar'; break; }
  }

  // Code debug
  for (const p of CODE_DEBUG_PATTERNS) {
    if (p.test(mensaje)) { senalesCodigo += 3; if (intencion === 'unknown') intencion = 'codigo-debug'; break; }
  }

  // Code explain
  for (const p of CODE_EXPLAIN_PATTERNS) {
    if (p.test(mensaje)) { senalesCodigo += 2; if (intencion === 'unknown') intencion = 'codigo-explicar'; break; }
  }

  // Ajuste por perfil
  if (perfil && perfil.areaFrecuente) {
    const entidades = detectEntidades(mensaje);
    if (entidades.area === perfil.areaFrecuente) {
      senalesCnb += 1;
    }
  }

  const total = senalesCnb + senalesCodigo + senalesGeneral;

  // Sin señales
  if (total === 0) {
    return {
      engines: ['llm-general'],
      priority: 'llm-general',
      mergeMode: 'single',
      confidence: 0.3,
      intencion: 'pedagogico-general'
    };
  }

  // Mixto: ambos altos
  if (senalesCnb > 0 && senalesCodigo > 0) {
    // Generar código educativo
    if (intencion === 'codigo-generar') {
      return {
        engines: ['rag-educativo', 'code-rag'],
        priority: 'rag-educativo',
        mergeMode: 'sequential',
        confidence: Math.min(0.9, 0.5 + (senalesCnb + senalesCodigo) * 0.05),
        intencion: 'codigo-generar'
      };
    }
    return {
      engines: ['rag-educativo', 'llm-general'],
      priority: 'rag-educativo',
      mergeMode: 'sequential',
      confidence: Math.min(0.85, 0.5 + total * 0.05),
      intencion: intencion === 'unknown' ? 'mixto' : intencion
    };
  }

  // Predomina CNB
  if (senalesCnb >= senalesCodigo && senalesCnb >= senalesGeneral) {
    if (intencion === 'cnb-planificacion') {
      return {
        engines: ['rag-educativo', 'llm-general'],
        priority: 'rag-educativo',
        mergeMode: 'sequential',
        confidence: Math.min(0.9, 0.6 + senalesCnb * 0.05),
        intencion
      };
    }
    if (intencion === 'cnb-evaluacion') {
      return {
        engines: ['rag-educativo'],
        priority: 'rag-educativo',
        mergeMode: 'single',
        confidence: Math.min(0.95, 0.7 + senalesCnb * 0.05),
        intencion
      };
    }
    return {
      engines: ['rag-educativo'],
      priority: 'rag-educativo',
      mergeMode: 'single',
      confidence: Math.min(0.9, 0.6 + senalesCnb * 0.05),
      intencion: intencion === 'unknown' ? 'cnb-consulta' : intencion
    };
  }

  // Predomina código
  if (senalesCodigo > senalesCnb) {
    if (intencion === 'codigo-debug') {
      return {
        engines: ['code-rag'],
        priority: 'code-rag',
        mergeMode: 'single',
        confidence: Math.min(0.9, 0.6 + senalesCodigo * 0.05),
        intencion
      };
    }
    if (intencion === 'codigo-explicar') {
      return {
        engines: ['code-rag', 'llm-general'],
        priority: 'code-rag',
        mergeMode: 'sequential',
        confidence: Math.min(0.85, 0.5 + senalesCodigo * 0.05),
        intencion
      };
    }
    return {
      engines: ['code-rag'],
      priority: 'code-rag',
      mergeMode: 'single',
      confidence: Math.min(0.85, 0.5 + senalesCodigo * 0.05),
      intencion: intencion === 'unknown' ? 'codigo-generar' : intencion
    };
  }

  // Default
  return {
    engines: ['llm-general'],
    priority: 'llm-general',
    mergeMode: 'single',
    confidence: 0.4,
    intencion: 'pedagogico-general'
  };
}

/**
 * Router v2: si la confianza heurística es baja, usa LLM para desambiguar.
 */
async function clasificarConLLM(mensaje, resultadoHeuristico) {
  const oc = getOrchestratorConfig();
  if (oc.router.version !== 'v2') return resultadoHeuristico;
  if (resultadoHeuristico.confidence >= oc.router.llmAssistThreshold) return resultadoHeuristico;

  // Circuit breaker para LLM
  if (checkCircuit('llm-general') === 'BLOCK') return resultadoHeuristico;

  try {
    const prompt = `Clasifica la intención del usuario en EXACTAMENTE una o más de estas categorías:
cnb-consulta, cnb-planificacion, cnb-evaluacion, codigo-generar, codigo-debug, codigo-explicar, pedagogico-general, meta-sistema, saludo-casual.
Responde SOLO con el nombre de la intención. Si hay varias, sepáralas con coma.
Mensaje: "${mensaje.slice(0, 300)}"`;

    const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
    const model = config?.ollama?.defaultModel ?? 'qwen2.5-coder:1.5b';

    const resp = await fetch(`${baseUrl}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        model,
        stream: false,
        options: { temperature: 0.0, num_predict: 30 },
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!resp.ok) throw new Error(`Ollama ${resp.status}`);
    const data = await resp.json();
    const respText = (data.message?.content ?? '').trim().toLowerCase();

    // Parsear intenciones
    const intentMap = {
      'cnb-consulta':       { engines: ['rag-educativo'], priority: 'rag-educativo', mergeMode: 'single' },
      'cnb-planificacion':  { engines: ['rag-educativo', 'llm-general'], priority: 'rag-educativo', mergeMode: 'sequential' },
      'cnb-evaluacion':     { engines: ['rag-educativo'], priority: 'rag-educativo', mergeMode: 'single' },
      'codigo-generar':     { engines: ['code-rag', 'rag-educativo'], priority: 'code-rag', mergeMode: 'sequential' },
      'codigo-debug':       { engines: ['code-rag'], priority: 'code-rag', mergeMode: 'single' },
      'codigo-explicar':    { engines: ['code-rag', 'llm-general'], priority: 'code-rag', mergeMode: 'sequential' },
      'pedagogico-general': { engines: ['llm-general', 'rag-educativo'], priority: 'llm-general', mergeMode: 'fallback' },
      'meta-sistema':       { engines: ['llm-general'], priority: 'llm-general', mergeMode: 'single' },
      'saludo-casual':      { engines: ['llm-general'], priority: 'llm-general', mergeMode: 'single' }
    };

    const intenciones = respText.split(',').map(s => s.trim()).filter(s => intentMap[s]);

    if (intenciones.length > 0) {
      const primary = intentMap[intenciones[0]];
      const allEngines = new Set();
      for (const i of intenciones) {
        for (const e of intentMap[i].engines) allEngines.add(e);
      }
      registerSuccess('llm-general');
      return {
        engines: [...allEngines],
        priority: primary.priority,
        mergeMode: intenciones.length > 1 ? 'sequential' : primary.mergeMode,
        confidence: 0.8,
        intencion: intenciones[0]
      };
    }

    return resultadoHeuristico;
  } catch (err) {
    registerFailure('llm-general');
    console.log(`[Router] LLM-assist falló: ${err.message}`);
    return resultadoHeuristico;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// EJECUCIÓN DE MOTORES
// ═════════════════════════════════════════════════════════════════════════════

async function ejecutarRAGEducativo(query) {
  if (!cnbRag) return null;
  if (checkCircuit('rag-educativo') === 'BLOCK') return null;

  const start = Date.now();
  try {
    // cnb-rag.js debe exportar: buscar(query, options) → { results, citations, confidence }
    let result;
    if (typeof cnbRag.buscar === 'function') {
      result = await cnbRag.buscar(query, { maxResultados: 5 });
    } else if (typeof cnbRag.search === 'function') {
      result = await cnbRag.search(query, 5);
    } else if (typeof cnbRag.searchContext === 'function') {
      const raw = cnbRag.searchContext(query, 5);
      result = {
        results: raw,
        citations: raw.map(r => ({ id: r.id || r.path, text: r.snippet || r.content })),
        confidence: raw.length > 0 ? 0.7 : 0.0
      };
    } else {
      return null;
    }

    const latencyMs = Date.now() - start;
    const content = formatCnbResults(result);
    const confidence = result.confidence ?? (result.results?.length > 0 ? 0.7 : 0.0);

    registerSuccess('rag-educativo');

    return {
      source: 'rag-educativo',
      content,
      citations: result.citations || [],
      confidence,
      tokensCost: estimateTokens(content),
      latencyMs
    };
  } catch (err) {
    registerFailure('rag-educativo');
    console.error(`[Engine] RAG Educativo error: ${err.message}`);
    return null;
  }
}

function formatCnbResults(result) {
  if (!result || !result.results || result.results.length === 0) return '';

  const lines = [];
  for (const r of result.results) {
    if (r.competencia || r.indicador || r.contenido) {
      // Formato estructurado CNB
      if (r.id) lines.push(`[ID: ${r.id}]`);
      if (r.competencia) lines.push(`Competencia: ${r.competencia}`);
      if (r.indicador) lines.push(`Indicador de logro: ${r.indicador}`);
      if (r.contenido) lines.push(`Contenido: ${r.contenido}`);
      if (r.tipo) lines.push(`Tipo: ${r.tipo}`);
      lines.push('---');
    } else if (r.snippet || r.content) {
      // Formato genérico
      if (r.path || r.id) lines.push(`[${r.path || r.id}]`);
      lines.push(r.snippet || r.content);
      lines.push('---');
    }
  }
  return lines.join('\n');
}

async function ejecutarCodeRAG(query) {
  if (!codeRag) return null;
  if (checkCircuit('code-rag') === 'BLOCK') return null;

  const start = Date.now();
  try {
    let results;
    if (typeof codeRag.searchContext === 'function') {
      results = codeRag.searchContext(query, 5);
    } else if (typeof codeRag.search === 'function') {
      results = await codeRag.search(query, 5);
    } else {
      return null;
    }

    const latencyMs = Date.now() - start;
    const content = results.map(r => {
      const header = r.path ? `[${r.path}]` : '';
      return `${header}\n${r.snippet || r.content || ''}`;
    }).join('\n---\n');

    registerSuccess('code-rag');

    return {
      source: 'code-rag',
      content,
      citations: results.map(r => ({ path: r.path, score: r.score })),
      confidence: results.length > 0 ? 0.7 : 0.0,
      tokensCost: estimateTokens(content),
      latencyMs
    };
  } catch (err) {
    registerFailure('code-rag');
    console.error(`[Engine] Code-RAG error: ${err.message}`);
    return null;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// CONTEXT ASSEMBLER — Ensamblador de contexto estructurado
// ═════════════════════════════════════════════════════════════════════════════

function buildSystemPrompt(routing, perfil) {
  let base = `Eres BitALCER, un asistente educativo para docentes guatemaltecos.
Tu conocimiento del CNB (Currículo Nacional Base) proviene exclusivamente del contexto proporcionado.
Si la información no está en el contexto, indícalo claramente.`;

  if (routing.engines.includes('rag-educativo')) {
    base += `

INSTRUCCIONES CNB:
- Cita competencias e indicadores exactamente como aparecen en el contexto.
- Incluye el ID del CNB cuando refieras una competencia (ej: cnb-pri-3-mat-comp1).
- No inventes competencias ni indicadores que no estén en el contexto.
- Si el contexto es insuficiente, sugiere al docente reformular la consulta.`;
  }

  if (routing.engines.includes('code-rag')) {
    base += `

INSTRUCCIONES CÓDIGO:
- Genera código funcional, bien comentado y educativo.
- Si hay contexto CNB disponible, alinea el código a las competencias indicadas.
- Usa español para comentarios y variables descriptivas.`;
  }

  if (perfil && perfil.gradoFrecuente) {
    base += `\nContexto del docente: trabaja frecuentemente con ${perfil.gradoFrecuente}.`;
  }
  if (perfil && perfil.areaFrecuente) {
    base += ` Área: ${perfil.areaFrecuente}.`;
  }

  return base;
}

function assembleStructuredContext(cnbResult, codeResult, memoryFacts, routing) {
  const sections = [];

  if (cnbResult && cnbResult.content) {
    sections.push(`[CNB_CONTEXT]\n${cnbResult.content}\n[/CNB_CONTEXT]`);
  }

  if (codeResult && codeResult.content) {
    sections.push(`[CODE_CONTEXT]\n${codeResult.content}\n[/CODE_CONTEXT]`);
  }

  if (memoryFacts && memoryFacts.length > 0) {
    const memStr = memoryFacts.map(f => `- ${f.key}: ${f.value}`).join('\n');
    sections.push(`[MEMORY_CONTEXT]\n${memStr}\n[/MEMORY_CONTEXT]`);
  }

  // Instrucciones según modo
  const instructions = [];
  if (routing.engines.includes('rag-educativo') && cnbResult && cnbResult.content) {
    instructions.push('- Basa tu respuesta EXCLUSIVAMENTE en el contexto CNB proporcionado arriba.');
    instructions.push('- Cita los IDs de competencia/indicador cuando los refieras.');
  }
  if (routing.engines.includes('code-rag') && codeResult && codeResult.content) {
    instructions.push('- Usa el contexto de código como referencia para generar o explicar código.');
  }
  if (!cnbResult?.content && !codeResult?.content) {
    instructions.push('- No hay contexto específico disponible. Responde con tu conocimiento general.');
    instructions.push('- Aclara que la información no proviene de la base de datos del CNB.');
  }

  if (instructions.length > 0) {
    sections.push(`[INSTRUCTIONS]\n${instructions.join('\n')}\n[/INSTRUCTIONS]`);
  }

  return sections.join('\n\n');
}

// ═════════════════════════════════════════════════════════════════════════════
// HISTORY MANAGEMENT — Compresión de historial
// ═════════════════════════════════════════════════════════════════════════════

function compressHistory(historial, maxTokens) {
  if (!historial || historial.length === 0) return [];

  const totalTokens = estimateMessagesTokens(historial);
  if (totalTokens <= maxTokens) return historial;

  // Sliding window: mantener los últimos turnos que quepan
  const window = [];
  let accumulated = 0;

  for (let i = historial.length - 1; i >= 0; i--) {
    const cost = estimateTokens(historial[i].content || '') + 4;
    if (accumulated + cost > maxTokens) break;
    window.unshift(historial[i]);
    accumulated += cost;
  }

  // Siempre preservar primer mensaje si hay espacio
  if (window.length > 0 && window[0] !== historial[0]) {
    const firstCost = estimateTokens(historial[0].content || '') + 4;
    if (accumulated + firstCost <= maxTokens) {
      window.unshift(historial[0]);
    }
  }

  return window;
}

// ═════════════════════════════════════════════════════════════════════════════
// ANTI-ALUCINACIÓN CROSS-MODULE
// ═════════════════════════════════════════════════════════════════════════════

function validateCrossModule(respuesta, cnbResult, routing) {
  const alertas = [];

  // Regla 1: Routing incluyó RAG Educativo pero contexto vacío
  if (routing.engines.includes('rag-educativo') && (!cnbResult || !cnbResult.content)) {
    alertas.push({
      tipo: 'sin-contexto-cnb',
      accion: 'disclaimer',
      mensaje: 'No se encontró información específica del CNB para esta consulta.'
    });
  }

  // Regla 2: Contexto CNB existe pero respuesta no lo referencia
  if (cnbResult && cnbResult.citations && cnbResult.citations.length > 0) {
    const idsDisponibles = cnbResult.citations.map(c => c.id).filter(Boolean);
    const idsCitados = [...(respuesta.matchAll(/cnb-[a-z]+-\d+-[a-z]+-comp\d+(?:-il\d+(?:-c\d+)?)?/gi) || [])].map(m => m[0]);

    if (idsCitados.length === 0 && routing.priority === 'rag-educativo' && idsDisponibles.length > 0) {
      alertas.push({
        tipo: 'respuesta-sin-citas',
        accion: 'warning',
        mensaje: 'La respuesta no referencia las competencias del CNB proporcionadas.'
      });
    }

    // IDs fantasma
    const idsSet = new Set(idsDisponibles);
    const fantasmas = idsCitados.filter(id => !idsSet.has(id));
    if (fantasmas.length > 0) {
      alertas.push({
        tipo: 'cita-fantasma',
        accion: 'eliminar',
        mensaje: 'Se detectaron referencias a IDs del CNB no proporcionados en el contexto.',
        idsFantasma: fantasmas
      });
    }
  }

  // Regla 3: Coherencia de grado (no implementable sin parseo profundo, se deja como warning)

  // Regla 4: LLM-general pero respuesta afirma datos del CNB
  if (routing.engines.length === 1 && routing.engines[0] === 'llm-general') {
    const patronesCnb = /\bcompetencia\s+\d|indicador\s+de\s+logro|según\s+el\s+cnb|el\s+cnb\s+establece/i;
    if (patronesCnb.test(respuesta)) {
      alertas.push({
        tipo: 'afirmacion-cnb-sin-rag',
        accion: 'disclaimer-fuerte',
        mensaje: 'Esta respuesta incluye afirmaciones sobre el CNB que no fueron verificadas contra la base de datos oficial.'
      });
    }
  }

  return {
    valido: alertas.filter(a => a.accion === 'disclaimer-fuerte').length === 0,
    alertas,
    requiereDisclaimer: alertas.some(a => a.accion.startsWith('disclaimer'))
  };
}

function applyValidation(respuesta, validacion) {
  let result = respuesta;

  for (const alerta of validacion.alertas) {
    switch (alerta.accion) {
      case 'disclaimer':
        result += `\n\n⚠️ ${alerta.mensaje}`;
        break;
      case 'disclaimer-fuerte':
        result = `⚠️ ${alerta.mensaje}\n\n${result}`;
        break;
      case 'warning':
        logWarning(alerta.tipo, { mensaje: alerta.mensaje });
        break;
      case 'eliminar':
        if (alerta.idsFantasma) {
          for (const id of alerta.idsFantasma) {
            result = result.replaceAll(id, '[referencia no verificada]');
          }
        }
        break;
    }
  }

  return result;
}

// ═════════════════════════════════════════════════════════════════════════════
// RESPONSE QUALITY SCORING — GlobalResponseScore
// ═════════════════════════════════════════════════════════════════════════════

function scoreResponse(respuesta, cnbResult, routing) {
  const score = {
    groundingScore: 1.0,
    coherenceScore: 1.0,
    citationCoverage: 1.0
  };

  // Grounding: ¿respuesta basada en contexto?
  if (routing.engines.includes('rag-educativo')) {
    if (!cnbResult || !cnbResult.content) {
      score.groundingScore = 0.2; // Sin contexto CNB, grounding muy bajo
    } else if (cnbResult.confidence < 0.3) {
      score.groundingScore = 0.4;
    } else if (cnbResult.confidence < 0.6) {
      score.groundingScore = 0.6;
    } else {
      score.groundingScore = 0.9;
    }
  }

  // Coherence: longitud razonable
  if (respuesta.length < 50) {
    score.coherenceScore = 0.5;
  } else if (respuesta.length > 10000) {
    score.coherenceScore = 0.7; // Demasiado largo puede ser incoherente
  }

  // Citation coverage
  if (cnbResult && cnbResult.citations && cnbResult.citations.length > 0) {
    const idsDisponibles = cnbResult.citations.map(c => c.id).filter(Boolean);
    if (idsDisponibles.length > 0) {
      const idsCitados = [...(respuesta.matchAll(/cnb-[a-z]+-\d+-[a-z]+-comp\d+/gi) || [])].map(m => m[0]);
      const citedSet = new Set(idsCitados);
      let covered = 0;
      for (const id of idsDisponibles) {
        if (citedSet.has(id)) covered++;
      }
      score.citationCoverage = idsDisponibles.length > 0 ? covered / idsDisponibles.length : 1.0;
    }
  }

  return score;
}

// ═════════════════════════════════════════════════════════════════════════════
// RESULTADO OK — Verificación de resultado de motor
// ═════════════════════════════════════════════════════════════════════════════

function resultadoOk(engineResult) {
  if (!engineResult) return false;
  if (engineResult === 'ERROR') return false;
  if (!engineResult.content || engineResult.content.length < 20) return false;
  if (engineResult.source === 'rag-educativo' && engineResult.confidence < getOrchestratorConfig().fallback.minConfidence) return false;
  return true;
}

// ═════════════════════════════════════════════════════════════════════════════
// LLM EXECUTION — Llamada al LLM
// ═════════════════════════════════════════════════════════════════════════════

async function callLLM(messages, options = {}) {
  const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
  const model = options.model || config?.ollama?.defaultModel || 'qwen2.5-coder:1.5b';
  const isCloud = model.includes(':cloud');
  const timeoutMs = isCloud ? 90000 : (config?.agent?.modelRequestTimeoutMs ?? 300000);
  const ollamaOptions = isCloud ? {} : (config?.ollama?.options ?? {});

  const stream = options.stream ?? false;

  if (stream) {
    // SSE streaming — retorna un async generator
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const resp = await fetch(`${baseUrl}/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: true,
        options: ollamaOptions,
        messages
      })
    });

    clearTimeout(timeout);
    if (!resp.ok) throw new Error(`Ollama ${resp.status}: ${await resp.text()}`);

    return {
      stream: true,
      body: resp.body,
      model
    };
  }

  // Non-streaming
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const resp = await fetch(`${baseUrl}/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: controller.signal,
    body: JSON.stringify({
      model,
      stream: false,
      options: ollamaOptions,
      messages
    })
  });

  clearTimeout(timeout);
  if (!resp.ok) throw new Error(`Ollama ${resp.status}: ${await resp.text()}`);

  const data = await resp.json();
  return {
    stream: false,
    content: data.message?.content ?? '',
    model,
    usage: {
      prompt_tokens: data.prompt_eval_count ?? 0,
      completion_tokens: data.eval_count ?? 0,
      total_tokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0)
    }
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// HANDLE — Punto de entrada principal del orquestador
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Orquesta una consulta completa.
 *
 * @param {object} request
 * @param {string} request.mensaje - Texto del usuario
 * @param {string} [request.sessionId] - ID de sesión
 * @param {Array}  [request.historial] - Mensajes previos [{role, content}]
 * @param {string} [request.model] - Modelo a usar
 * @param {boolean} [request.stream] - Si streaming SSE
 * @param {string} [request.mode] - "strict" para strict mode
 * @returns {object} { content, metadata, stream? }
 */
export async function handle(request) {
  const requestId = randomUUID();
  const startTime = Date.now();
  const oc = getOrchestratorConfig();
  const isStrict = request.mode === 'strict' || oc.strictMode;

  // Rate limit
  if (!checkRateLimit()) {
    return {
      content: 'Demasiadas solicitudes. Intenta de nuevo en unos segundos.',
      metadata: { error: 'RATE_LIMIT', requestId }
    };
  }

  const sessionId = request.sessionId || 'default';
  const mensaje = request.mensaje || '';
  const historial = request.historial || [];

  if (!mensaje.trim()) {
    return {
      content: 'Por favor, escribe tu consulta.',
      metadata: { requestId }
    };
  }

  // ── 1. Cargar perfil docente ─────────────────────────────────────────────
  let perfil = null;
  try {
    perfil = await loadProfile(sessionId);
  } catch { /* ignore */ }

  // ── 2. Memory recall ─────────────────────────────────────────────────────
  let memoryFacts = [];
  try {
    memoryFacts = await memoryRecall(mensaje);
    if (!Array.isArray(memoryFacts)) memoryFacts = [];
    memoryFacts = memoryFacts.slice(0, 3);
  } catch { /* ignore */ }

  // ── 3. Router ────────────────────────────────────────────────────────────
  const routerStart = Date.now();
  let routing = clasificarIntencion(mensaje, historial, perfil);
  routing = await clasificarConLLM(mensaje, routing);
  const routerLatency = Date.now() - routerStart;

  // ── 4. Cache check ───────────────────────────────────────────────────────
  let cnbResult = null;
  let codeResult = null;
  let cacheHit = false;

  const cached = getCachedContext(sessionId, mensaje);
  if (cached) {
    cnbResult = cached.lastCnbContext;
    codeResult = cached.lastCodeContext;
    cacheHit = true;
  }

  // ── 5. Ejecutar motores ──────────────────────────────────────────────────
  let ragEducLatency = null;
  let codeRagLatency = null;
  let fallbackUsado = false;
  let motorFallback = null;

  if (!cacheHit) {
    if (routing.mergeMode === 'parallel') {
      // Ejecución paralela
      const promises = [];
      if (routing.engines.includes('rag-educativo')) {
        const enriched = enrichQueryWithProfile(mensaje, perfil);
        promises.push(ejecutarRAGEducativo(enriched.query).then(r => { cnbResult = r; }));
      }
      if (routing.engines.includes('code-rag')) {
        promises.push(ejecutarCodeRAG(mensaje).then(r => { codeResult = r; }));
      }
      await Promise.all(promises);
    } else {
      // Ejecución sequential o single
      if (routing.engines.includes('rag-educativo')) {
        const enriched = enrichQueryWithProfile(mensaje, perfil);
        cnbResult = await ejecutarRAGEducativo(enriched.query);
        ragEducLatency = cnbResult?.latencyMs ?? null;
      }
      if (routing.engines.includes('code-rag')) {
        codeResult = await ejecutarCodeRAG(mensaje);
        codeRagLatency = codeResult?.latencyMs ?? null;
      }
    }

    // Actualizar cache
    setCachedContext(sessionId, mensaje, cnbResult, codeResult, routing);

    // ── Fallback ───────────────────────────────────────────────────────────
    if (routing.mergeMode === 'fallback') {
      const primaryEngine = routing.engines[0];
      const primaryResult = primaryEngine === 'rag-educativo' ? cnbResult : codeResult;
      if (!resultadoOk(primaryResult) && routing.engines.length > 1) {
        const fallbackEngine = routing.engines[1];
        if (fallbackEngine === 'rag-educativo' && !cnbResult) {
          const enriched = enrichQueryWithProfile(mensaje, perfil);
          cnbResult = await ejecutarRAGEducativo(enriched.query);
        } else if (fallbackEngine === 'code-rag' && !codeResult) {
          codeResult = await ejecutarCodeRAG(mensaje);
        }
        fallbackUsado = true;
        motorFallback = fallbackEngine;
      }
    }

    // Si el motor principal falló y no es llm-general, hacer fallback global
    if (routing.priority === 'rag-educativo' && !resultadoOk(cnbResult) && !routing.engines.includes('llm-general')) {
      fallbackUsado = true;
      motorFallback = 'llm-general';
    }
    if (routing.priority === 'code-rag' && !resultadoOk(codeResult) && !routing.engines.includes('llm-general')) {
      fallbackUsado = true;
      motorFallback = 'llm-general';
    }
  }

  // ── STRICT MODE: Si no hay contexto RAG, rechazar ────────────────────────
  if (isStrict && routing.engines.includes('rag-educativo')) {
    if (!resultadoOk(cnbResult)) {
      const strictResponse = '⛔ Modo estricto: No se encontró información verificada del CNB para esta consulta. Reformula tu pregunta especificando grado, área y tema.';
      // Métricas
      await recordMetrics(requestId, sessionId, routing, cacheHit, startTime, routerLatency, ragEducLatency, codeRagLatency, null, 0, 0, false, [], fallbackUsado, motorFallback, request.mode);
      if (perfil) await updateProfile(perfil, mensaje, routing).catch(() => {});
      return {
        content: strictResponse,
        metadata: { requestId, routing, strictMode: true, rejected: true }
      };
    }
  }

  // ── 6. Decidir si necesita LLM ───────────────────────────────────────────
  // Modo híbrido: si la respuesta puede salir directo del RAG, no usar LLM
  let directResponse = null;
  if (routing.priority === 'rag-educativo' && resultadoOk(cnbResult) && cnbResult.confidence >= 0.85) {
    // Consulta simple de datos: ¿se puede responder directamente?
    if (routing.intencion === 'cnb-consulta' || routing.intencion === 'cnb-evaluacion') {
      if (cnbResult.content.length > 100 && cnbResult.content.length < 3000) {
        directResponse = `Según el CNB:\n\n${cnbResult.content}`;
        if (cnbResult.citations && cnbResult.citations.length > 0) {
          const citas = cnbResult.citations.slice(0, 5).map(c => c.id).filter(Boolean).join(', ');
          if (citas) directResponse += `\n\n📋 Fuentes: ${citas}`;
        }
      }
    }
  }

  let respuestaFinal = '';
  let llmLatency = null;
  let tokensContexto = 0;
  let tokensRespuesta = 0;

  if (directResponse) {
    // Respuesta directa sin LLM
    respuestaFinal = directResponse;
    tokensRespuesta = estimateTokens(directResponse);
  } else {
    // ── 7. Ensamblar contexto ──────────────────────────────────────────────
    const systemPrompt = buildSystemPrompt(routing, perfil);
    const structuredContext = assembleStructuredContext(cnbResult, codeResult, memoryFacts, routing);

    // Token budget
    const maxTokens = oc.context.maxTokens;
    const systemCost = estimateTokens(systemPrompt);
    const contextCost = estimateTokens(structuredContext);
    const headroom = oc.context.responseHeadroom;
    const availableForHistory = Math.max(0, maxTokens - systemCost - contextCost - headroom - 100);

    const compressedHistory = compressHistory(historial, availableForHistory);

    // Construir mensajes
    const messages = [];
    messages.push({ role: 'system', content: systemPrompt });

    if (structuredContext) {
      messages.push({ role: 'system', content: structuredContext });
    }

    // Historial
    for (const msg of compressedHistory) {
      messages.push({ role: msg.role, content: msg.content });
    }

    // Mensaje del usuario
    messages.push({ role: 'user', content: mensaje });

    tokensContexto = estimateMessagesTokens(messages);

    // Verificar budget
    if (tokensContexto > (maxTokens - 200)) {
      // Comprimir más agresivamente
      const extraTrim = compressHistory(compressedHistory, Math.floor(availableForHistory * 0.5));
      messages.length = 0;
      messages.push({ role: 'system', content: systemPrompt });
      if (structuredContext) messages.push({ role: 'system', content: structuredContext });
      for (const msg of extraTrim) messages.push({ role: msg.role, content: msg.content });
      messages.push({ role: 'user', content: mensaje });
      tokensContexto = estimateMessagesTokens(messages);
    }

    // ── 8. Llamar al LLM ─────────────────────────────────────────────────
    if (checkCircuit('llm-general') === 'BLOCK') {
      respuestaFinal = '⚠️ El servicio de IA no está disponible temporalmente. Intenta de nuevo en unos segundos.';
    } else {
      try {
        await llmSemaphore.acquire();
        const llmStart = Date.now();
        try {
          if (request.stream) {
            // Streaming response
            const streamResult = await callLLM(messages, {
              model: request.model,
              stream: true
            });
            llmLatency = Date.now() - llmStart;
            registerSuccess('llm-general');
            llmSemaphore.release();

            // Para streaming, retornamos directamente el stream
            // La validación se hará en el post-processing del caller
            await recordMetrics(requestId, sessionId, routing, cacheHit, startTime, routerLatency, ragEducLatency, codeRagLatency, llmLatency, tokensContexto, 0, true, [], fallbackUsado, motorFallback, request.mode);
            if (perfil) await updateProfile(perfil, mensaje, routing).catch(() => {});

            return {
              stream: true,
              body: streamResult.body,
              model: streamResult.model,
              metadata: {
                requestId,
                routing,
                cacheHit,
                cnbConfidence: cnbResult?.confidence ?? null,
                fallbackUsado,
                tokensContexto,
                directResponse: false
              }
            };
          }

          // Non-streaming
          const llmResult = await callLLM(messages, { model: request.model });
          llmLatency = Date.now() - llmStart;
          respuestaFinal = llmResult.content;
          tokensRespuesta = estimateTokens(respuestaFinal);
          registerSuccess('llm-general');
        } finally {
          if (!request.stream) llmSemaphore.release();
        }
      } catch (err) {
        llmSemaphore.release();
        registerFailure('llm-general');
        console.error(`[Orchestrator] LLM error: ${err.message}`);
        respuestaFinal = `⚠️ Error al generar respuesta: ${err.message}`;
      }
    }
  }

  // ── 9. Validación cross-module ───────────────────────────────────────────
  const validacion = validateCrossModule(respuestaFinal, cnbResult, routing);
  respuestaFinal = applyValidation(respuestaFinal, validacion);

  // ── 10. Quality scoring ──────────────────────────────────────────────────
  const qualityScore = scoreResponse(respuestaFinal, cnbResult, routing);

  // Si grounding muy bajo en strict mode, disclaimers adicionales
  if (qualityScore.groundingScore < 0.3 && routing.engines.includes('rag-educativo')) {
    if (!respuestaFinal.includes('⚠️')) {
      respuestaFinal += '\n\n⚠️ La información proporcionada podría no estar basada en fuentes verificadas del CNB.';
    }
  }

  // ── 11. Actualizar perfil + métricas ─────────────────────────────────────
  if (perfil) {
    await updateProfile(perfil, mensaje, routing).catch(() => {});
  }

  await recordMetrics(
    requestId, sessionId, routing, cacheHit, startTime, routerLatency,
    ragEducLatency, codeRagLatency, llmLatency, tokensContexto,
    tokensRespuesta, validacion.valido, validacion.alertas.map(a => a.tipo),
    fallbackUsado, motorFallback, request.mode
  );

  // ── 12. Retornar ────────────────────────────────────────────────────────
  return {
    content: respuestaFinal,
    metadata: {
      requestId,
      routing,
      cacheHit,
      cnbConfidence: cnbResult?.confidence ?? null,
      codeConfidence: codeResult?.confidence ?? null,
      qualityScore,
      validacion: {
        valido: validacion.valido,
        alertas: validacion.alertas.length
      },
      fallbackUsado,
      motorFallback,
      directResponse: !!directResponse,
      latencia: {
        total: Date.now() - startTime,
        router: routerLatency,
        ragEducativo: ragEducLatency,
        codeRag: codeRagLatency,
        llm: llmLatency
      },
      tokens: {
        contexto: tokensContexto,
        respuesta: tokensRespuesta,
        total: tokensContexto + tokensRespuesta
      }
    }
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// HANDLE para streaming SSE (wrapper para server.js)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Handle para el endpoint de chat simple (/v1/chat/simple).
 * Detecta si la consulta es educativa y enriquece con contexto CNB.
 */
export async function handleSimpleChat(request) {
  return handle(request);
}

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS INTERNOS
// ═════════════════════════════════════════════════════════════════════════════

async function recordMetrics(requestId, sessionId, routing, cacheHit, startTime, routerLatency, ragEducLatency, codeRagLatency, llmLatency, tokensContexto, tokensRespuesta, validacionOK, alertas, fallbackUsado, motorFallback, mode) {
  try {
    await recordRequest(createRequestMetrics({
      requestId,
      sessionId,
      intencionDetectada: routing.intencion || 'unknown',
      routingEngines: routing.engines,
      routingConfidence: routing.confidence,
      cacheHit,
      latenciaTotal: Date.now() - startTime,
      latenciaRouter: routerLatency,
      latenciaRAGEduc: ragEducLatency,
      latenciaCodeRAG: codeRagLatency,
      latenciaLLM: llmLatency,
      tokensContexto,
      tokensRespuesta,
      tokensTotal: tokensContexto + tokensRespuesta,
      validacionOK,
      alertas,
      fallbackUsado,
      motorFallback,
      mode
    }));
  } catch { /* metrics should never break the request */ }
}

// ═════════════════════════════════════════════════════════════════════════════
// EXPORTS PARA TESTING / HEALTH
// ═════════════════════════════════════════════════════════════════════════════

export function getOrchestratorStatus() {
  return {
    cnbRagAvailable: !!cnbRag,
    codeRagAvailable: !!codeRag,
    circuitBreakers: getCircuitBreakerStates(),
    cacheSize: contextCache.size,
    llmSemaphore: { current: llmSemaphore.current, max: llmSemaphore.max, queued: llmSemaphore.queue.length },
    rateWindow: { current: rateWindow.timestamps.length, max: getOrchestratorConfig().concurrency.rateLimitPerMinute }
  };
}

export { clasificarIntencion as _clasificarIntencion };
export { validateCrossModule as _validateCrossModule };
export { scoreResponse as _scoreResponse };
export { buildSystemPrompt as _buildSystemPrompt };
export { assembleStructuredContext as _assembleStructuredContext };
