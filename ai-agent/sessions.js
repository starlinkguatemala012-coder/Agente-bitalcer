// ─── Session Management ──────────────────────────────────────────────────────
// Save and load complete conversation sessions to disk.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

let sessionsDir = '';

export async function initSessions(dir) {
  sessionsDir = dir;
  await fs.mkdir(sessionsDir, { recursive: true });
}

export async function saveSession({ name, model, mode, messages, filesCreated, tokensUsed }) {
  const id = `ses_${randomUUID().slice(0, 12)}`;
  const session = {
    id,
    name: name || `Sesión ${new Date().toLocaleString('es')}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    model: model || 'unknown',
    mode: mode || 'debugger',
    messages: messages || [],
    filesCreated: filesCreated || [],
    tokensUsed: tokensUsed ?? 0
  };
  const filePath = path.join(sessionsDir, `${id}.json`);
  await fs.writeFile(filePath, JSON.stringify(session, null, 2), 'utf8');
  return session;
}

export async function updateSession(id, updates) {
  const filePath = path.join(sessionsDir, `${id}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const session = JSON.parse(raw);
    Object.assign(session, updates, { updatedAt: new Date().toISOString() });
    await fs.writeFile(filePath, JSON.stringify(session, null, 2), 'utf8');
    return session;
  } catch {
    return null;
  }
}

export async function loadSession(id) {
  const filePath = path.join(sessionsDir, `${id}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function listSessions() {
  try {
    const entries = await fs.readdir(sessionsDir);
    const sessions = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(sessionsDir, entry), 'utf8');
        const s = JSON.parse(raw);
        sessions.push({
          id: s.id,
          name: s.name,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          model: s.model,
          mode: s.mode,
          messageCount: s.messages?.length ?? 0,
          filesCreated: s.filesCreated?.length ?? 0,
          tokensUsed: s.tokensUsed ?? 0
        });
      } catch { /* skip corrupt file */ }
    }
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

export async function deleteSession(id) {
  const filePath = path.join(sessionsDir, `${id}.json`);
  try {
    await fs.unlink(filePath);
    return { deleted: true, id };
  } catch {
    return { deleted: false, reason: 'not found' };
  }
}
