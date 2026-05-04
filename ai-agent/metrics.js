// ─── Metrics Collector — Métricas y Observabilidad ───────────────────────────
// Registra métricas por request en JSONL y proporciona agregaciones básicas.
// Archivo: data/metrics/YYYY-MM-DD.jsonl (rotación diaria, retención configurable).

import fs from 'node:fs/promises';
import path from 'node:path';

let metricsDir = '';
let retentionDays = 30;
let enabled = true;

// ─── Inicialización ──────────────────────────────────────────────────────────

export async function initMetrics(dir, options = {}) {
  metricsDir = dir;
  retentionDays = options.retentionDays ?? 30;
  enabled = options.enabled !== false;
  if (enabled) {
    await fs.mkdir(metricsDir, { recursive: true });
    await rotateOldFiles();
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function todayFileName() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}.jsonl`;
}

function todayFilePath() {
  return path.join(metricsDir, todayFileName());
}

function dateFromFileName(name) {
  const match = name.match(/^(\d{4}-\d{2}-\d{2})\.jsonl$/);
  if (!match) return null;
  return new Date(match[1] + 'T00:00:00Z');
}

// ─── Rotación de archivos antiguos ───────────────────────────────────────────

async function rotateOldFiles() {
  if (!metricsDir) return;
  try {
    const entries = await fs.readdir(metricsDir);
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    for (const entry of entries) {
      const d = dateFromFileName(entry);
      if (d && d.getTime() < cutoff) {
        try {
          await fs.unlink(path.join(metricsDir, entry));
        } catch { /* ignore */ }
      }
    }
  } catch { /* directory may not exist yet */ }
}

// ─── Registro de métricas por request ────────────────────────────────────────

/**
 * @param {RequestMetrics} metrics
 */
export async function recordRequest(metrics) {
  if (!enabled || !metricsDir) return;
  const entry = {
    ...metrics,
    timestamp: metrics.timestamp || new Date().toISOString()
  };
  const line = JSON.stringify(entry) + '\n';
  const fp = todayFilePath();
  try {
    await fs.appendFile(fp, line, 'utf8');
  } catch {
    // If directory disappeared, recreate
    await fs.mkdir(metricsDir, { recursive: true });
    await fs.appendFile(fp, line, 'utf8');
  }
}

/**
 * Crea un objeto RequestMetrics a partir de datos parciales.
 */
export function createRequestMetrics({
  requestId,
  sessionId,
  intencionDetectada,
  routingEngines,
  routingConfidence,
  cacheHit,
  latenciaTotal,
  latenciaRouter,
  latenciaRAGEduc,
  latenciaCodeRAG,
  latenciaLLM,
  tokensContexto,
  tokensRespuesta,
  tokensTotal,
  validacionOK,
  alertas,
  fallbackUsado,
  motorFallback,
  mode
}) {
  return {
    requestId: requestId || '',
    timestamp: new Date().toISOString(),
    sessionId: sessionId || '',
    intencionDetectada: intencionDetectada || 'unknown',
    routingEngines: routingEngines || [],
    routingConfidence: routingConfidence ?? 0,
    cacheHit: cacheHit ?? false,
    latenciaTotal: latenciaTotal ?? 0,
    latenciaRouter: latenciaRouter ?? 0,
    latenciaRAGEduc: latenciaRAGEduc ?? null,
    latenciaCodeRAG: latenciaCodeRAG ?? null,
    latenciaLLM: latenciaLLM ?? null,
    tokensContexto: tokensContexto ?? 0,
    tokensRespuesta: tokensRespuesta ?? 0,
    tokensTotal: tokensTotal ?? 0,
    validacionOK: validacionOK ?? true,
    alertas: alertas || [],
    fallbackUsado: fallbackUsado ?? false,
    motorFallback: motorFallback ?? null,
    mode: mode || null
  };
}

// ─── Lectura de métricas ─────────────────────────────────────────────────────

async function readMetricsFile(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const lines = raw.trim().split('\n').filter(Boolean);
    const entries = [];
    for (const line of lines) {
      try { entries.push(JSON.parse(line)); } catch { /* skip malformed */ }
    }
    return entries;
  } catch {
    return [];
  }
}

async function readMetricsForPeriod(days) {
  if (!metricsDir) return [];
  const all = [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  try {
    const entries = await fs.readdir(metricsDir);
    for (const entry of entries) {
      const d = dateFromFileName(entry);
      if (d && d.getTime() >= cutoff) {
        const records = await readMetricsFile(path.join(metricsDir, entry));
        all.push(...records);
      }
    }
  } catch { /* no dir */ }
  return all;
}

// ─── Agregaciones ────────────────────────────────────────────────────────────

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil(p / 100 * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

export async function getAggregateMetrics(periodDays = 1) {
  const records = await readMetricsForPeriod(periodDays);
  if (records.length === 0) {
    return {
      periodo: periodDays <= 1 ? '24h' : periodDays <= 7 ? '7d' : `${periodDays}d`,
      totalRequests: 0,
      requestsPorIntencion: {},
      latenciaP50: 0,
      latenciaP95: 0,
      latenciaP99: 0,
      tasaFallback: 0,
      tasaValidacionOK: 0,
      tasaCacheHit: 0,
      tokensPromedio: 0,
      tokensTotales: 0,
      distribucionMotores: {},
      routingConfidenceProm: 0
    };
  }

  // Requests por intención
  const requestsPorIntencion = {};
  const distribucionMotores = {};
  let totalLatency = [];
  let totalTokens = 0;
  let totalFallback = 0;
  let totalValid = 0;
  let totalCacheHit = 0;
  let totalConfidence = 0;

  for (const r of records) {
    // Intención
    const intent = r.intencionDetectada || 'unknown';
    requestsPorIntencion[intent] = (requestsPorIntencion[intent] || 0) + 1;

    // Motores
    if (r.routingEngines) {
      for (const eng of r.routingEngines) {
        distribucionMotores[eng] = (distribucionMotores[eng] || 0) + 1;
      }
    }

    // Latencia
    if (typeof r.latenciaTotal === 'number') totalLatency.push(r.latenciaTotal);

    // Tokens
    totalTokens += r.tokensTotal ?? 0;

    // Fallback
    if (r.fallbackUsado) totalFallback++;

    // Validación
    if (r.validacionOK) totalValid++;

    // Cache
    if (r.cacheHit) totalCacheHit++;

    // Confidence
    totalConfidence += r.routingConfidence ?? 0;
  }

  totalLatency.sort((a, b) => a - b);

  const total = records.length;

  return {
    periodo: periodDays <= 1 ? '24h' : periodDays <= 7 ? '7d' : `${periodDays}d`,
    totalRequests: total,
    requestsPorIntencion,
    latenciaP50: percentile(totalLatency, 50),
    latenciaP95: percentile(totalLatency, 95),
    latenciaP99: percentile(totalLatency, 99),
    tasaFallback: total > 0 ? +(totalFallback / total * 100).toFixed(1) : 0,
    tasaValidacionOK: total > 0 ? +(totalValid / total * 100).toFixed(1) : 0,
    tasaCacheHit: total > 0 ? +(totalCacheHit / total * 100).toFixed(1) : 0,
    tokensPromedio: total > 0 ? Math.round(totalTokens / total) : 0,
    tokensTotales: totalTokens,
    distribucionMotores,
    routingConfidenceProm: total > 0 ? +(totalConfidence / total).toFixed(3) : 0
  };
}

// ─── Últimos N requests ──────────────────────────────────────────────────────

export async function getRecentRequests(count = 10) {
  const records = await readMetricsForPeriod(1);
  return records.slice(-count);
}

// ─── Log de warning interno ──────────────────────────────────────────────────

export async function logWarning(type, data) {
  if (!enabled || !metricsDir) return;
  const entry = {
    type: 'warning',
    warningType: type,
    timestamp: new Date().toISOString(),
    ...data
  };
  const line = JSON.stringify(entry) + '\n';
  try {
    await fs.appendFile(todayFilePath(), line, 'utf8');
  } catch { /* ignore */ }
}
