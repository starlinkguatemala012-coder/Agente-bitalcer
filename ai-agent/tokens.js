// ─── Token Counter & Usage Tracker ───────────────────────────────────────────
// Estimates token counts and tracks cumulative usage per session.

/**
 * Estimate number of tokens in a text string.
 * Uses ~3.5 characters per token heuristic (works reasonably for English/Spanish).
 * More accurate counting would require a real tokenizer (tiktoken, etc.) but we
 * keep zero npm deps.
 */
export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5);
}

/**
 * Estimate total tokens in a messages array.
 */
export function estimateMessagesTokens(messages) {
  if (!messages || !Array.isArray(messages)) return 0;
  let total = 0;
  for (const msg of messages) {
    // 4 tokens overhead per message (role, formatting)
    total += 4;
    if (typeof msg.content === 'string') {
      total += estimateTokens(msg.content);
    }
  }
  return total;
}

/**
 * In-memory session token tracker.
 */
const MAX_TRACKED_SESSIONS = 200;

class TokenTracker {
  constructor() {
    /** @type {Map<string, {prompt: number, completion: number, total: number, calls: number, lastUsed: number}>} */
    this.sessions = new Map();
  }

  _evictIfNeeded() {
    if (this.sessions.size <= MAX_TRACKED_SESSIONS) return;
    let oldestKey = null;
    let oldestTime = Infinity;
    for (const [key, val] of this.sessions) {
      if (val.lastUsed < oldestTime) {
        oldestTime = val.lastUsed;
        oldestKey = key;
      }
    }
    if (oldestKey) this.sessions.delete(oldestKey);
  }

  /**
   * Record token usage for a session.
   * @param {string} sessionId
   * @param {{prompt_tokens: number, completion_tokens: number, total_tokens: number}} usage
   */
  record(sessionId, usage) {
    const existing = this.sessions.get(sessionId) ?? { prompt: 0, completion: 0, total: 0, calls: 0, lastUsed: 0 };
    existing.prompt += usage.prompt_tokens ?? 0;
    existing.completion += usage.completion_tokens ?? 0;
    existing.total += usage.total_tokens ?? 0;
    existing.calls += 1;
    existing.lastUsed = Date.now();
    this.sessions.set(sessionId, existing);
    this._evictIfNeeded();
  }

  /**
   * Get usage stats for a specific session.
   */
  getUsage(sessionId) {
    return this.sessions.get(sessionId) ?? { prompt: 0, completion: 0, total: 0, calls: 0, lastUsed: 0 };
  }

  /**
   * Get aggregate usage across ALL sessions.
   */
  getTotalUsage() {
    let prompt = 0, completion = 0, total = 0, calls = 0;
    for (const u of this.sessions.values()) {
      prompt += u.prompt;
      completion += u.completion;
      total += u.total;
      calls += u.calls;
    }
    return { prompt, completion, total, calls };
  }

  /**
   * Reset usage for a session.
   */
  reset(sessionId) {
    this.sessions.delete(sessionId);
  }
}

// Singleton instance
export const tokenTracker = new TokenTracker();
