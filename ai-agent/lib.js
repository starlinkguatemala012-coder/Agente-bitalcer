import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const textDecoder = new TextDecoder('utf-8');

export async function readJson(filePath) {
  const content = await fs.readFile(filePath, 'utf8');
  return JSON.parse(content);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepMerge(baseValue, overrideValue) {
  if (Array.isArray(baseValue) || Array.isArray(overrideValue)) {
    return overrideValue ?? baseValue;
  }

  if (!isPlainObject(baseValue) || !isPlainObject(overrideValue)) {
    return overrideValue ?? baseValue;
  }

  const merged = { ...baseValue };
  for (const [key, value] of Object.entries(overrideValue)) {
    merged[key] = key in baseValue ? deepMerge(baseValue[key], value) : value;
  }
  return merged;
}

export async function loadAgentConfig(configDir) {
  const defaultConfigPath = path.join(configDir, 'default.json');
  const localConfigPath = path.join(configDir, 'remote.local.json');
  const uiSettingsPath = path.join(configDir, 'ui-settings.json');
  const defaultConfig = await readJson(defaultConfigPath);

  let merged;
  try {
    const localConfig = await readJson(localConfigPath);
    merged = deepMerge(defaultConfig, localConfig);
  } catch {
    merged = defaultConfig;
  }
  try {
    const ui = await readJson(uiSettingsPath);
    merged = deepMerge(merged, ui);
  } catch {
    /* ui-settings.json opcional (panel Ajustes del playground) */
  }
  return merged;
}

export function resolveFrom(baseDir, targetPath) {
  return path.resolve(baseDir, targetPath);
}

export async function ensureFile(filePath, fallbackContent = '') {
  try {
    await fs.access(filePath);
  } catch {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, fallbackContent, 'utf8');
  }
}

export async function appendLog(filePath, entry) {
  await ensureFile(filePath, '');
  const line = JSON.stringify({ timestamp: new Date().toISOString(), ...entry });
  await fs.appendFile(filePath, `${line}\n`, 'utf8');
}

export async function readText(filePath) {
  return fs.readFile(filePath, 'utf8');
}

export async function writeText(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

export async function searchFiles(rootDir, query, options = {}) {
  const q = String(query ?? '');
  const matches = [];
  const maxResults = options.maxResults ?? 50;
  const ignoreDirs = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'vendor/bin']);

  const useRegex = options.regex === true;
  const caseSensitive = options.caseSensitive === true;

  /** @type {RegExp|null} */
  let lineRe = null;
  /** @type {string} */
  let needle = '';
  if (useRegex) {
    try {
      lineRe = new RegExp(q, caseSensitive ? 'm' : 'im');
    } catch {
      return [];
    }
  } else {
    needle = caseSensitive ? q : q.toLowerCase();
    if (!needle && !useRegex) {
      return [];
    }
  }

  function lineMatches(line) {
    if (lineRe) return lineRe.test(line);
    return (caseSensitive ? line : line.toLowerCase()).includes(needle);
  }

  async function walk(currentDir) {
    if (matches.length >= maxResults) {
      return;
    }

    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (matches.length >= maxResults) {
        return;
      }

      const absolutePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!ignoreDirs.has(entry.name)) {
          await walk(absolutePath);
        }
        continue;
      }

      try {
        const buffer = await fs.readFile(absolutePath);
        const content = textDecoder.decode(buffer);
        const lines = content.split(/\r?\n/);
        lines.forEach((line, index) => {
          if (matches.length >= maxResults) {
            return;
          }

          if (lineMatches(line)) {
            matches.push({
              file: absolutePath,
              line: index + 1,
              preview: line.trim()
            });
          }
        });
      } catch {
        // Skip unreadable or binary files.
      }
    }
  }

  await walk(rootDir);
  return matches;
}

const SHELL_TIMEOUT_MS = 120000; // 2 minutes max per command (override via setShellCommandTimeoutMs)
const SHELL_MAX_OUTPUT_BYTES = 5 * 1024 * 1024; // 5MB max stdout/stderr

/** Límite efectivo para runShellCommand cuando options.timeout no se pasa. */
let activeShellTimeoutMs = SHELL_TIMEOUT_MS;

/**
 * Ajusta el timeout por defecto de comandos shell (runCommand, SSH remoto, etc.).
 * @param {number} ms entre 5000 y 3_600_000; valores fuera de rango se ignoran.
 */
export function setShellCommandTimeoutMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return;
  if (n < 5000 || n > 3_600_000) return;
  activeShellTimeoutMs = n;
}

export function getShellCommandTimeoutMs() {
  return activeShellTimeoutMs;
}

/** Directorios extra al inicio de PATH (Windows): portables BitALCER-bin, OpenSSL, Nmap, Go si existen. */
function windowsPathPrefix() {
  if (process.platform !== 'win32') return '';
  const dirs = [];
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const b = path.join(local, 'BitALCER-bin');
    if (existsSync(b)) dirs.push(b);
  }
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  for (const d of [
    path.join(pf, 'OpenSSL-Win64', 'bin'),
    path.join(pf, 'Nmap'),
    path.join(pf86, 'Nmap'),
    path.join(pf, 'Go', 'bin'),
    path.join(pf, 'ZAP', 'Zed Attack Proxy'),
    path.join(pf86, 'OWASP', 'Zed Attack Proxy'),
    path.join(pf, 'OWASP', 'Zed Attack Proxy'),
    path.join(pf, 'BurpSuiteCommunity'),
    'C:\\metasploit-framework\\bin'
  ]) {
    if (existsSync(d)) dirs.push(d);
  }
  return dirs.join(path.delimiter);
}

export function runShellCommand(command, cwd, options = {}) {
  const timeoutMs = options.timeout ?? activeShellTimeoutMs;
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (result) => {
      if (resolved) return;
      resolved = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const prepend = windowsPathPrefix();
    const env =
      prepend.length > 0
        ? { ...process.env, PATH: `${prepend}${path.delimiter}${process.env.PATH || ''}` }
        : process.env;

    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      env
    });

    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;

    child.stdout.on('data', (chunk) => {
      const str = chunk.toString();
      stdoutBytes += chunk.length;
      if (stdoutBytes <= SHELL_MAX_OUTPUT_BYTES) stdout += str;
    });

    child.stderr.on('data', (chunk) => {
      const str = chunk.toString();
      stderrBytes += chunk.length;
      if (stderrBytes <= SHELL_MAX_OUTPUT_BYTES) stderr += str;
    });

    child.on('close', (code) => {
      const truncated = stdoutBytes > SHELL_MAX_OUTPUT_BYTES || stderrBytes > SHELL_MAX_OUTPUT_BYTES;
      finish({ code: code ?? 1, stdout, stderr, truncated });
    });

    child.on('error', (err) => {
      finish({ code: 1, stdout, stderr: stderr + '\n' + (err.message || String(err)), error: true });
    });

    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch { /* already exited */ }
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* already exited */ }
      }, 5000);
      finish({ code: 1, stdout, stderr: stderr + '\n[TIMEOUT] Command killed after ' + (timeoutMs / 1000) + 's', timeout: true });
    }, timeoutMs);
  });
}

export async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}