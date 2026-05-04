/**
 * RAG — Repository-Aware Grounding
 *
 * Construye un índice en memoria del workspace y permite búsqueda
 * por relevancia textual simple. Sin dependencias externas.
 *
 * API:
 *   buildIndex(basePath, options) → número de documentos indexados
 *   searchContext(query, topK?, { maxSnippetChars? })   → array de { path, snippet, score }
 *   getIndexStats()               → { docs, totalChars, builtAt }
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Extensiones que aportan contexto semántico útil al modelo
const INDEXABLE_EXTENSIONS = new Set(['.js', '.ts', '.mjs', '.cjs', '.json', '.md', '.php', '.sql', '.sh', '.env.example', '.yml', '.yaml']);

// Directorios que no aportan contexto del proyecto
const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', 'coverage', '__pycache__', '.venv']);

// Máximo de chars por documento en índice (trade-off: más texto = mejor readFile "semántico" vía RAG, más RAM al indexar)
const MAX_CHARS_PER_DOC = Number(process.env.BITALCER_RAG_MAX_CHARS_PER_DOC) || 6000;
// Máximo total de documentos en índice
const MAX_DOCS = 500;

/** @type {Array<{path: string, content: string, tokens: string[]}>} */
let index = [];
let indexStats = { docs: 0, totalChars: 0, builtAt: null };

/**
 * Camina recursivamente el directorio y acumula documentos en `index`.
 */
async function walk(dir) {
  if (index.length >= MAX_DOCS) return;

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return; // Directorio no accesible — saltar sin crashear
  }

  for (const entry of entries) {
    if (index.length >= MAX_DOCS) break;

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        await walk(fullPath);
      }
      continue;
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (!INDEXABLE_EXTENSIONS.has(ext)) continue;

    let raw;
    try {
      raw = await fs.readFile(fullPath, 'utf8');
    } catch {
      continue; // Archivo binario o sin permisos — saltar
    }

    const content = raw.slice(0, MAX_CHARS_PER_DOC);
    // Tokenizar de forma simple: palabras en minúscula (letras, números, _)
    const tokens = content.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [];

    index.push({ path: fullPath, content, tokens });
    indexStats.totalChars += content.length;
  }
}

/**
 * Construye (o reconstruye) el índice del directorio base.
 * @param {string} basePath  Directorio raíz a indexar
 * @param {{verbose?: boolean}} [options]
 * @returns {number} Número de documentos indexados
 */
export async function buildIndex(basePath, options = {}) {
  index = [];
  indexStats = { docs: 0, totalChars: 0, builtAt: null };

  await walk(basePath);

  indexStats.docs = index.length;
  indexStats.builtAt = new Date().toISOString();

  if (options.verbose) {
    console.log(`[RAG] Índice construido: ${indexStats.docs} documentos, ${indexStats.totalChars} chars — ${indexStats.builtAt}`);
  }

  return indexStats.docs;
}

/**
 * Busca documentos relevantes para la consulta usando TF simple.
 *
 * Puntuación = número de tokens de la query que aparecen en el documento.
 * Devuelve un snippet del inicio del documento más relevante (longitud vía `options.maxSnippetChars`, por defecto ~1800).
 *
 * @param {string} query
 * @param {number} [topK=5]
 * @param {{ maxSnippetChars?: number }} [options] — fragmento devuelto por hit (por defecto 1800; no supera el contenido indexado del doc)
 * @returns {Array<{path: string, score: number, snippet: string}>}
 */
export function searchContext(query, topK = 5, options = {}) {
  if (index.length === 0) return [];

  const rawCap = Number(options.maxSnippetChars);
  const maxSnippetChars = Math.min(
    MAX_CHARS_PER_DOC,
    Math.max(200, Number.isFinite(rawCap) && rawCap > 0 ? rawCap : 1800)
  );

  const queryTokens = query.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [];
  if (queryTokens.length === 0) return [];

  const querySet = new Set(queryTokens);

  const scored = index.map((doc) => {
    // Coincidencias exactas de tokens de la query en el documento
    let score = 0;
    for (const qt of querySet) {
      if (doc.tokens.includes(qt)) score += 1;
    }
    // Bonus: substring directo (captura frases compuestas)
    if (score > 0 && doc.content.toLowerCase().includes(query.toLowerCase())) {
      score += 2;
    }
    return { path: doc.path, score, snippet: doc.content.slice(0, maxSnippetChars) };
  });

  return scored
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

/**
 * Retorna estadísticas del índice actual.
 */
export function getIndexStats() {
  return { ...indexStats };
}

/**
 * Copia superficial del índice en RAM (path + contenido indexado) para pipelines externos (p. ej. embeddings).
 * @returns {Array<{ path: string, content: string }>}
 */
export function getIndexDocuments() {
  return index.map((d) => ({ path: d.path, content: d.content }));
}

/**
 * Huella del contenido indexado para invalidar caché de embeddings cuando cambia el RAG sin reconstruir.
 * @param {Array<{ path: string, content: string }>} docs
 */
export function computeIndexFingerprint(docs) {
  const h = createHash('sha256');
  for (const d of [...docs].sort((a, b) => a.path.localeCompare(b.path))) {
    h.update(d.path);
    h.update('\0');
    h.update(String(d.content?.length ?? 0));
    h.update('\0');
    h.update(String(d.content ?? '').slice(0, 200));
    h.update('\n');
  }
  return h.digest('hex');
}
