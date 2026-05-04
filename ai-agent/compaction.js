// ─── Context Compaction ──────────────────────────────────────────────────────
// Compresses long conversation transcripts to stay within context window limits.
// Uses the LLM itself to summarise old messages while keeping recent ones intact.

import { estimateMessagesTokens } from './tokens.js';

/**
 * Check whether a transcript needs compaction.
 * @param {Array} messages   The current transcript
 * @param {number} threshold Max estimated tokens before triggering compaction
 * @returns {boolean}
 */
export function needsCompaction(messages, threshold) {
  if (!messages || messages.length <= 4) return false;
  return estimateMessagesTokens(messages) > threshold;
}

/** Marcadores de plan / guardas del agente: no deben resumirse si se pide preservación. */
const PLAN_PIN_SUBSTRINGS = ['[PLAN GENERADO]', '[CONTROL DE PLAN]'];

function messageTextForPin(m) {
  const c = m?.content;
  if (typeof c === 'string') return c;
  if (c == null) return '';
  try {
    return JSON.stringify(c);
  } catch {
    return '';
  }
}

export function isPlanPinnedMessage(m) {
  const t = messageTextForPin(m);
  return PLAN_PIN_SUBSTRINGS.some((s) => t.includes(s));
}

/**
 * Compact a transcript by summarising old messages and keeping the most recent ones.
 *
 * @param {Array}    messages        Full conversation transcript
 * @param {number}   keepRecent      Number of recent messages to keep verbatim
 * @param {Function} callModel       async (messages, system) => string — wrapper to call the LLM
 * @param {{ preservePlanPins?: boolean }} [options] Si preservePlanPins (default true), no resume mensajes con [PLAN GENERADO] / [CONTROL DE PLAN].
 * @returns {Promise<Array>}         A shorter transcript that preserves meaning
 */
export async function compactTranscript(messages, keepRecent, callModel, options = {}) {
  const preservePlanPins = options.preservePlanPins !== false;
  if (!messages || messages.length <= keepRecent) return messages;

  const oldMessages = messages.slice(0, messages.length - keepRecent);
  const recentMessages = messages.slice(messages.length - keepRecent);

  let pinned = [];
  let oldForSummary = oldMessages;
  if (preservePlanPins) {
    pinned = oldMessages.filter(isPlanPinnedMessage);
    oldForSummary = oldMessages.filter((m) => !pinned.includes(m));
    if (oldForSummary.length === 0 && pinned.length > 2) {
      const keep = pinned.slice(-2);
      oldForSummary = pinned.slice(0, pinned.length - 2);
      pinned = keep;
    }
  }

  if (oldForSummary.length === 0) {
    return [...pinned, ...recentMessages];
  }

  // Build a summary of old messages using the LLM
  const summaryPrompt = 'Resume la siguiente conversación en un solo mensaje conciso que preserve todos los hechos clave, decisiones tomadas, archivos creados/modificados y errores encontrados. No uses herramientas. Responde en texto plano, no JSON.';

  const summaryInput = oldForSummary.map((m) => `[${m.role}]: ${m.content?.slice(0, 500)}`).join('\n');

  let summary;
  try {
    summary = await callModel([{ role: 'user', content: summaryInput }], summaryPrompt);
  } catch {
    // If summarisation fails, do a simple truncation instead
    summary = oldForSummary.map((m) => `[${m.role}]: ${m.content?.slice(0, 100)}`).join('\n');
  }

  // Build compacted transcript: optional pinned plan/control + summary context + recent messages
  return [
    ...pinned,
    { role: 'user', content: `[CONTEXTO RESUMIDO DE LA CONVERSACIÓN ANTERIOR]\n${summary}` },
    { role: 'assistant', content: 'Entendido, tengo el contexto de la conversación anterior.' },
    ...recentMessages
  ];
}

/**
 * Generate a unified diff between two text strings.
 * Pure implementation without external dependencies.
 * @param {string} oldText
 * @param {string} newText
 * @param {string} [fileName]
 * @returns {string} Unified diff output
 */
export function generateUnifiedDiff(oldText, newText, fileName = 'file') {
  const oldLines = (oldText || '').split('\n');
  const newLines = (newText || '').split('\n');

  if (oldText === newText) return '(sin cambios)';

  const hunks = [];
  let i = 0, j = 0;

  while (i < oldLines.length || j < newLines.length) {
    // Skip matching lines
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      i++; j++;
      continue;
    }

    // Start of a difference — collect context
    const hunkStartOld = Math.max(0, i - 3);
    const hunkStartNew = Math.max(0, j - 3);
    const contextBefore = [];
    for (let c = hunkStartOld; c < i; c++) {
      contextBefore.push(` ${oldLines[c]}`);
    }

    const changes = [];
    // Collect changed lines
    while (i < oldLines.length && j < newLines.length && oldLines[i] !== newLines[j]) {
      changes.push(`-${oldLines[i]}`);
      i++;
      const lookAhead = Math.min(i + 3, oldLines.length);
      // Check if old line matches any upcoming new line
      let matched = false;
      for (let k = j; k < Math.min(j + 3, newLines.length); k++) {
        if (oldLines[i - 1] === newLines[k]) { matched = true; break; }
      }
      if (!matched && j < newLines.length) {
        changes.push(`+${newLines[j]}`);
        j++;
      }
    }

    // Remaining removals
    while (i < oldLines.length && (j >= newLines.length || oldLines[i] !== newLines[j])) {
      changes.push(`-${oldLines[i]}`);
      i++;
    }

    // Remaining additions
    while (j < newLines.length && (i >= oldLines.length || oldLines[i] !== newLines[j])) {
      changes.push(`+${newLines[j]}`);
      j++;
    }

    // Context after
    const contextAfter = [];
    const afterEnd = Math.min(i + 3, oldLines.length);
    for (let c = i; c < afterEnd; c++) {
      contextAfter.push(` ${oldLines[c]}`);
    }

    if (changes.length > 0) {
      hunks.push({
        oldStart: hunkStartOld + 1,
        newStart: hunkStartNew + 1,
        lines: [...contextBefore, ...changes, ...contextAfter]
      });
    }
  }

  if (hunks.length === 0) return '(sin cambios significativos)';

  const header = `--- a/${fileName}\n+++ b/${fileName}`;
  const hunkTexts = hunks.map(h => {
    const oldCount = h.lines.filter(l => l.startsWith(' ') || l.startsWith('-')).length;
    const newCount = h.lines.filter(l => l.startsWith(' ') || l.startsWith('+')).length;
    return `@@ -${h.oldStart},${oldCount} +${h.newStart},${newCount} @@\n${h.lines.join('\n')}`;
  });

  return `${header}\n${hunkTexts.join('\n')}`;
}
