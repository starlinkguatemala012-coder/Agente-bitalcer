// ─── Teacher Profile — Perfil Adaptativo del Docente ─────────────────────────
// Detecta patrones de uso (grado frecuente, área frecuente, tipo de consultas)
// y persiste en JSON por sesión. Usado por el orquestador para enriquecer queries.

import fs from 'node:fs/promises';
import path from 'node:path';

let profilesDir = '';

// ─── Inicialización ──────────────────────────────────────────────────────────

export async function initTeacherProfiles(dir) {
  profilesDir = dir;
  await fs.mkdir(profilesDir, { recursive: true });
}

// ─── Estructura por defecto ──────────────────────────────────────────────────

function createDefaultProfile(sessionId) {
  return {
    sessionId,
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
    gradoFrecuente: null,
    areaFrecuente: null,
    nivelFrecuente: null,
    consultasPorArea: {},
    consultasPorGrado: {},
    consultasPorTipo: {},
    prefiereEjemplos: false,
    prefiereDetalle: 'conciso',
    totalConsultas: 0,
    totalSesiones: 1,
    promedioTurnosSesion: 0
  };
}

// ─── Persistencia ────────────────────────────────────────────────────────────

function profilePath(sessionId) {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(profilesDir, `${safeId}.json`);
}

export async function loadProfile(sessionId) {
  if (!profilesDir) return createDefaultProfile(sessionId);
  try {
    const raw = await fs.readFile(profilePath(sessionId), 'utf8');
    return JSON.parse(raw);
  } catch {
    return createDefaultProfile(sessionId);
  }
}

export async function saveProfile(profile) {
  if (!profilesDir) return;
  const fp = profilePath(profile.sessionId);
  await fs.mkdir(path.dirname(fp), { recursive: true });
  await fs.writeFile(fp, JSON.stringify(profile, null, 2), 'utf8');
}

export async function deleteProfile(sessionId) {
  try {
    await fs.unlink(profilePath(sessionId));
    return true;
  } catch {
    return false;
  }
}

export async function listProfiles() {
  if (!profilesDir) return [];
  try {
    const entries = await fs.readdir(profilesDir);
    const profiles = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(profilesDir, entry), 'utf8');
        const p = JSON.parse(raw);
        profiles.push({
          sessionId: p.sessionId,
          gradoFrecuente: p.gradoFrecuente,
          areaFrecuente: p.areaFrecuente,
          totalConsultas: p.totalConsultas,
          lastActiveAt: p.lastActiveAt
        });
      } catch { /* skip corrupt */ }
    }
    return profiles;
  } catch {
    return [];
  }
}

// ─── Detección de entidades CNB ──────────────────────────────────────────────

const GRADO_PATTERNS = [
  { pattern: /\b(?:primero|1ro|1er|primer)\s*(?:de\s+)?primaria\b/i, grado: '1ro-primaria', nivel: 'primaria' },
  { pattern: /\b(?:segundo|2do|2ndo)\s*(?:de\s+)?primaria\b/i, grado: '2do-primaria', nivel: 'primaria' },
  { pattern: /\b(?:tercero|3ro|3er|tercer)\s*(?:de\s+)?primaria\b/i, grado: '3ro-primaria', nivel: 'primaria' },
  { pattern: /\b(?:cuarto|4to)\s*(?:de\s+)?primaria\b/i, grado: '4to-primaria', nivel: 'primaria' },
  { pattern: /\b(?:quinto|5to)\s*(?:de\s+)?primaria\b/i, grado: '5to-primaria', nivel: 'primaria' },
  { pattern: /\b(?:sexto|6to)\s*(?:de\s+)?primaria\b/i, grado: '6to-primaria', nivel: 'primaria' },
  { pattern: /\b(?:primero|1ro|1er|primer)\s*(?:de\s+)?b[aá]sico\b/i, grado: '1ro-basico', nivel: 'basico' },
  { pattern: /\b(?:segundo|2do)\s*(?:de\s+)?b[aá]sico\b/i, grado: '2do-basico', nivel: 'basico' },
  { pattern: /\b(?:tercero|3ro|3er|tercer)\s*(?:de\s+)?b[aá]sico\b/i, grado: '3ro-basico', nivel: 'basico' },
  { pattern: /\bpreprimaria\b/i, grado: 'preprimaria', nivel: 'preprimaria' },
  { pattern: /\binicial\b/i, grado: 'inicial', nivel: 'inicial' }
];

const AREA_PATTERNS = [
  { pattern: /\bmatem[aá]ticas?\b/i, area: 'matematicas' },
  { pattern: /\bcomunicaci[oó]n\s*y\s*lenguaje\b/i, area: 'comunicacion-y-lenguaje' },
  { pattern: /\bcomunicaci[oó]n\b/i, area: 'comunicacion-y-lenguaje' },
  { pattern: /\bciencias?\s*(?:naturales?|nat)\b/i, area: 'ciencias-naturales' },
  { pattern: /\bciencias?\s*(?:sociales?|soc)\b/i, area: 'ciencias-sociales' },
  { pattern: /\bmedio\s*social\s*y\s*natural\b/i, area: 'medio-social-y-natural' },
  { pattern: /\bexpresi[oó]n\s*art[ií]stica\b/i, area: 'expresion-artistica' },
  { pattern: /\beducaci[oó]n\s*f[ií]sica\b/i, area: 'educacion-fisica' },
  { pattern: /\bformaci[oó]n\s*ciudadana\b/i, area: 'formacion-ciudadana' },
  { pattern: /\bproductividad\b/i, area: 'productividad-y-desarrollo' }
];

export function detectEntidades(texto) {
  const result = { grado: null, area: null, nivel: null };
  if (!texto) return result;

  for (const { pattern, grado, nivel } of GRADO_PATTERNS) {
    if (pattern.test(texto)) {
      result.grado = grado;
      result.nivel = nivel;
      break;
    }
  }

  for (const { pattern, area } of AREA_PATTERNS) {
    if (pattern.test(texto)) {
      result.area = area;
      break;
    }
  }

  return result;
}

// ─── Moda estadística ────────────────────────────────────────────────────────

function modoEstadistico(mapa) {
  let maxKey = null;
  let maxVal = 0;
  for (const [key, val] of Object.entries(mapa)) {
    if (val > maxVal) {
      maxVal = val;
      maxKey = key;
    }
  }
  return maxKey;
}

// ─── Actualización del perfil ────────────────────────────────────────────────

export async function updateProfile(profile, mensaje, routing) {
  profile.lastActiveAt = new Date().toISOString();
  profile.totalConsultas++;

  const entidades = detectEntidades(mensaje);

  if (entidades.grado) {
    profile.consultasPorGrado[entidades.grado] = (profile.consultasPorGrado[entidades.grado] || 0) + 1;
    profile.gradoFrecuente = modoEstadistico(profile.consultasPorGrado);
  }

  if (entidades.area) {
    profile.consultasPorArea[entidades.area] = (profile.consultasPorArea[entidades.area] || 0) + 1;
    profile.areaFrecuente = modoEstadistico(profile.consultasPorArea);
  }

  if (entidades.nivel) {
    profile.nivelFrecuente = entidades.nivel;
  }

  // Tipo de consulta
  if (routing && routing.engines) {
    for (const engine of routing.engines) {
      profile.consultasPorTipo[engine] = (profile.consultasPorTipo[engine] || 0) + 1;
    }
  }

  // Detectar preferencia de ejemplos
  if (/\bejemplo|ejemplo|muéstrame|enséñame|dame un caso\b/i.test(mensaje)) {
    profile.prefiereEjemplos = true;
  }

  // Detectar preferencia de detalle
  if (/\bdetall|explica\s+a\s+fondo|profundiz/i.test(mensaje)) {
    profile.prefiereDetalle = 'detallado';
  }

  await saveProfile(profile);
  return profile;
}

// ─── Enriquecimiento de query con perfil ─────────────────────────────────────

export function enrichQueryWithProfile(query, profile) {
  if (!profile) return { query, enriched: false };

  const entidades = detectEntidades(query);
  let enrichedQuery = query;
  let enriched = false;

  // Si no especifica grado, usar el frecuente
  if (!entidades.grado && profile.gradoFrecuente) {
    enrichedQuery += ` [contexto: ${profile.gradoFrecuente}]`;
    enriched = true;
  }

  // Si no especifica área, usar la frecuente
  if (!entidades.area && profile.areaFrecuente) {
    enrichedQuery += ` [área: ${profile.areaFrecuente}]`;
    enriched = true;
  }

  return { query: enrichedQuery, enriched };
}
