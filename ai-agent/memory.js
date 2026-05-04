import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

let memoryFilePath = '';
let facts = [];

export async function initMemory(filePath) {
  memoryFilePath = filePath;
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const data = JSON.parse(raw);
    facts = Array.isArray(data.facts) ? data.facts : [];
  } catch {
    facts = [];
  }
}

async function persist() {
  const dir = path.dirname(memoryFilePath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(memoryFilePath, JSON.stringify({ facts }, null, 2), 'utf8');
}

export async function memoryStore(key, value, tags = []) {
  const existing = facts.find(f => f.key === key);
  if (existing) {
    existing.value = value;
    existing.tags = tags;
    existing.updatedAt = new Date().toISOString();
  } else {
    facts.push({
      id: randomUUID(),
      key,
      value,
      tags: Array.isArray(tags) ? tags : [],
      createdAt: new Date().toISOString()
    });
  }
  // Enforce max
  if (facts.length > 200) facts.splice(0, facts.length - 200);
  await persist();
  return { stored: true, key, totalFacts: facts.length };
}

export async function memoryRecall(query) {
  if (!query) return facts.slice(-10);
  const lower = query.toLowerCase();
  const tokens = lower.split(/\s+/).filter(Boolean);
  const scored = facts.map(f => {
    const text = `${f.key} ${f.value} ${(f.tags || []).join(' ')}`.toLowerCase();
    const score = tokens.reduce((s, t) => s + (text.includes(t) ? 1 : 0), 0);
    return { fact: f, score };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, 10).map(r => r.fact);
}

export async function memoryForget(idOrKey) {
  const before = facts.length;
  facts = facts.filter(f => f.id !== idOrKey && f.key !== idOrKey);
  if (facts.length < before) {
    await persist();
    return { forgotten: true, remaining: facts.length };
  }
  return { forgotten: false, reason: 'not found' };
}

export function memoryGetAll() {
  return facts;
}

export function memoryGetRecentContext(count = 10) {
  const recent = facts.slice(-count);
  if (recent.length === 0) return '';
  return '\n<memory>\n' + recent.map(f => `- ${f.key}: ${f.value}`).join('\n') + '\n</memory>';
}
