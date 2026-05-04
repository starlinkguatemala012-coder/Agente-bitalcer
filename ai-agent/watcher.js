// ─── File Watcher ────────────────────────────────────────────────────────────
// Watches the workspace directory for changes and triggers RAG re-indexing.

import fs from 'node:fs';
import path from 'node:path';
import { buildIndex } from './rag.js';

/** @type {fs.FSWatcher | null} */
let watcher = null;
let debounceTimer = null;
let watchRoot = '';
let onChangeCallback = null;

const IGNORE_DIRS = new Set(['node_modules', '.git', 'logs', 'data', '__pycache__', 'dist', 'build']);
const WATCH_EXTS = new Set(['.js', '.ts', '.jsx', '.tsx', '.html', '.css', '.json', '.md', '.py', '.sql', '.yml', '.yaml']);

/**
 * Start watching the workspace for file changes.
 * @param {string} root       Workspace root directory
 * @param {object} [options]
 * @param {number} [options.debounceMs=2000]  Debounce interval
 * @param {Function} [options.onChange]        Callback on re-index: (stats) => void
 */
export function startWatcher(root, options = {}) {
  if (watcher) stopWatcher();

  watchRoot = root;
  const debounceMs = options.debounceMs ?? 2000;
  onChangeCallback = options.onChange ?? null;

  try {
    watcher = fs.watch(root, { recursive: true }, (eventType, filename) => {
      if (!filename) return;

      // Ignore directories and non-code files
      const ext = path.extname(filename).toLowerCase();
      if (!WATCH_EXTS.has(ext)) return;

      // Ignore common non-project directories
      const parts = filename.split(/[\\/]/);
      if (parts.some(p => IGNORE_DIRS.has(p))) return;

      // Debounce: wait for a burst of changes to settle
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        try {
          const docs = await buildIndex(watchRoot);
          if (onChangeCallback) {
            onChangeCallback({ docs, changedFile: filename, eventType });
          }
        } catch {
          // Silently ignore re-index errors
        }
      }, debounceMs);
    });

    watcher.on('error', () => {
      // Watcher error — silently stop
      stopWatcher();
    });
  } catch {
    // fs.watch not supported or permission error — degrade gracefully
    watcher = null;
  }
}

/**
 * Stop watching.
 */
export function stopWatcher() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (watcher) {
    watcher.close();
    watcher = null;
  }
}

/**
 * Check whether the watcher is currently active.
 */
export function isWatcherActive() {
  return watcher !== null;
}
