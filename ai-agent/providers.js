// ─── Multi-Provider Adapter ──────────────────────────────────────────────────
// Unified interface for Ollama, OpenAI, Anthropic, Google AI, and DeepSeek providers.

/**
 * Detect which provider to use based on model name.
 * Convention:
 *   - Anything with ":cloud" → ollama (Ollama cloud / proxy routes, no supplier API key in this agent)
 *   - ":" en el nombre (salvo ":cloud") → ollama (modelos locales tipo deepseek-coder:7b)
 *   - "deepseek-*" sin tag local → DeepSeek API (deepseek-chat, deepseek-reasoner, deepseek-coder, ...)
 *   - "gpt-*" or "o1-*" → openai (solo si llamas API directamente, sin sufijo :cloud)
 *   - "claude-*" → anthropic
 *   - "gemini-*" → google (solo llamada directa; con ":cloud" se fuerza arriba a ollama)
 *   - anything else → ollama (local)
 */
export function detectProvider(model) {
  if (!model || typeof model !== 'string') return 'ollama';
  const lower = model.toLowerCase();
  if (lower.includes(':cloud')) return 'ollama';
  if (model.includes(':')) return 'ollama';
  if (lower.startsWith('deepseek-')) return 'deepseek';
  if (lower.startsWith('gpt-') || lower.startsWith('o1-') || lower.startsWith('o3-')) return 'openai';
  if (lower.startsWith('claude-')) return 'anthropic';
  if (lower.startsWith('gemini-')) return 'google';
  return 'ollama';
}

/**
 * Transcript / salida ampliada: APIs de proveedor (OpenAI, Anthropic, Google, DeepSeek)
 * y modelos servidos por Ollama Cloud (`:cloud`). Excluye Ollama local (`modelo:tag` sin :cloud).
 */
export function usesExpandedCloudApiLimits(model) {
  const m = String(model ?? '');
  if (m.includes(':cloud')) return true;
  const p = detectProvider(m);
  return p === 'openai' || p === 'anthropic' || p === 'google' || p === 'deepseek';
}

/**
 * Build a fetch request for the given provider.
 * Returns { url, headers, body } ready for fetch().
 */
/** Mínimo razonable de tokens de salida para APIs cloud (writeFile JSON grande). */
function resolveVendorMaxTokens(config, options, floor) {
  const floorN = Number(floor) > 0 ? Number(floor) : 8192;
  const cfg = Number(config?.agent?.cloudMaxOutputTokens);
  const opt = Number(options?.num_predict);
  const a = Number.isFinite(cfg) && cfg > 0 ? cfg : 0;
  const b = Number.isFinite(opt) && opt > 0 ? opt : 0;
  return Math.max(floorN, a, b);
}

export function buildProviderRequest(provider, { model, messages, systemPrompt, stream, options, config }) {
  const apiKeys = config?.apiKeys ?? {};

  switch (provider) {
    case 'openai': {
      const key = apiKeys.openai;
      if (!key) throw new Error('OpenAI API key not configured. Add apiKeys.openai to config.');
      const msgs = systemPrompt
        ? [{ role: 'system', content: systemPrompt }, ...messages]
        : messages;
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: {
          'content-type': 'application/json',
          'authorization': `Bearer ${key}`
        },
        body: JSON.stringify({
          model,
          stream: stream ?? false,
          messages: msgs,
          temperature: options?.temperature ?? 0.2,
          max_tokens: resolveVendorMaxTokens(config, options, 8192)
        })
      };
    }

    case 'deepseek': {
      const key = apiKeys.deepseek;
      if (!key) throw new Error('DeepSeek API key not configured. Add apiKeys.deepseek in Configurar API Keys o config.');
      const msgs = systemPrompt
        ? [{ role: 'system', content: systemPrompt }, ...messages]
        : messages;
      return {
        url: 'https://api.deepseek.com/v1/chat/completions',
        headers: {
          'content-type': 'application/json',
          'authorization': `Bearer ${key}`
        },
        body: JSON.stringify({
          model,
          stream: stream ?? false,
          messages: msgs,
          temperature: options?.temperature ?? 0.2,
          max_tokens: resolveVendorMaxTokens(config, options, 8192)
        })
      };
    }

    case 'anthropic': {
      const key = apiKeys.anthropic;
      if (!key) throw new Error('Anthropic API key not configured. Add apiKeys.anthropic to config.');
      // Anthropic uses a separate 'system' field, not in messages array
      const userMsgs = messages.filter(m => m.role !== 'system');
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model,
          system: systemPrompt || '',
          stream: stream ?? false,
          messages: userMsgs,
          max_tokens: resolveVendorMaxTokens(config, options, 8192),
          temperature: options?.temperature ?? 0.2
        })
      };
    }

    case 'google': {
      const key = apiKeys.google;
      if (!key) throw new Error('Google AI API key not configured. Add apiKeys.google to config.');
      // Gemini uses contents array with parts
      const contents = messages
        .filter(m => m.role !== 'system')
        .map(m => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }]
        }));
      const sseParam = stream ? '&alt=sse' : '';
      const action = stream ? 'streamGenerateContent' : 'generateContent';
      const safeModel = encodeURIComponent(model);
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:${action}?key=${key}${sseParam}`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents,
          systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
          generationConfig: {
            temperature: options?.temperature ?? 0.2,
            maxOutputTokens: resolveVendorMaxTokens(config, options, 8192)
          }
        })
      };
    }

    default: {
      // Ollama — local
      const baseUrl = config?.ollama?.baseUrl ?? 'http://127.0.0.1:11434/api';
      return {
        url: `${baseUrl}/chat`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: stream ?? false,
          options: options ?? {},
          messages: [
            { role: 'system', content: systemPrompt || '' },
            ...messages
          ]
        })
      };
    }
  }
}

/**
 * Parse a non-streaming response body into { content, usage }.
 */
export function parseProviderResponse(provider, data) {
  switch (provider) {
    case 'openai':
    case 'deepseek': {
      const message = data.choices?.[0]?.message ?? {};
      return {
        content: message.content ?? '',
        message,
        tool_calls: message.tool_calls ?? null,
        finish_reason: data.choices?.[0]?.finish_reason ?? null,
        usage: {
          prompt_tokens: data.usage?.prompt_tokens ?? 0,
          completion_tokens: data.usage?.completion_tokens ?? 0,
          total_tokens: data.usage?.total_tokens ?? 0
        }
      };
    }

    case 'anthropic':
      return {
        content: data.content?.[0]?.text ?? '',
        usage: {
          prompt_tokens: data.usage?.input_tokens ?? 0,
          completion_tokens: data.usage?.output_tokens ?? 0,
          total_tokens: (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0)
        }
      };

    case 'google': {
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const meta = data.usageMetadata ?? {};
      return {
        content: text,
        usage: {
          prompt_tokens: meta.promptTokenCount ?? 0,
          completion_tokens: meta.candidatesTokenCount ?? 0,
          total_tokens: meta.totalTokenCount ?? 0
        }
      };
    }

    default:
      // Ollama
      return {
        content: data.message?.content ?? '',
        usage: {
          prompt_tokens: data.prompt_eval_count ?? 0,
          completion_tokens: data.eval_count ?? 0,
          total_tokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0)
        }
      };
  }
}

/**
 * Extract a text token from a streaming chunk line (NDJSON or SSE).
 * Returns { token, done } or null if the line is not a content chunk.
 */
export function parseStreamChunk(provider, line) {
  if (!line || !line.trim()) return null;

  try {
    switch (provider) {
      case 'openai':
      case 'deepseek': {
        const cleaned = line.startsWith('data: ') ? line.slice(6).trim() : line.trim();
        if (cleaned === '[DONE]') return { token: '', reasoning: '', done: true };
        const obj = JSON.parse(cleaned);
        const d = obj.choices?.[0]?.delta ?? {};
        /** Cadena de razonamiento intermedio (p. ej. DeepSeek `deepseek-reasoner` en streaming). */
        const reasoning = typeof d.reasoning_content === 'string' ? d.reasoning_content : '';
        const token = typeof d.content === 'string' ? d.content : '';
        return {
          token,
          reasoning,
          done: obj.choices?.[0]?.finish_reason === 'stop'
        };
      }

      case 'anthropic': {
        const cleaned = line.startsWith('data: ') ? line.slice(6).trim() : line.trim();
        if (!cleaned || cleaned === '[DONE]') return { token: '', done: true };
        const obj = JSON.parse(cleaned);
        if (obj.type === 'content_block_delta') {
          return { token: obj.delta?.text ?? '', done: false };
        }
        if (obj.type === 'message_stop') return { token: '', done: true };
        return null;
      }

      case 'google': {
        const cleaned = line.startsWith('data: ') ? line.slice(6).trim() : line.trim();
        if (!cleaned) return null;
        const obj = JSON.parse(cleaned);
        const text = obj.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const done = obj.candidates?.[0]?.finishReason === 'STOP';
        return { token: text, done };
      }

      default: {
        // Ollama NDJSON
        const obj = JSON.parse(line.trim());
        return { token: obj.message?.content ?? '', done: obj.done ?? false };
      }
    }
  } catch {
    return null;
  }
}

/**
 * Chat completions sin stream, con soporte opcional de `tools` (OpenAI / DeepSeek).
 * @param {'openai'|'deepseek'} provider
 * @param {{ model: string, messages: Array<{role:string,content?:string|null,tool_calls?:object[],tool_call_id?:string}>, systemPrompt?: string, config: object, tools?: object[], tool_choice?: string }} opts
 */
export async function postChatCompletionsNonStream(provider, opts) {
  if (provider !== 'openai' && provider !== 'deepseek') {
    throw new Error('postChatCompletionsNonStream: solo openai o deepseek');
  }
  const apiKeys = opts.config?.apiKeys ?? {};
  const key = provider === 'openai' ? apiKeys.openai : apiKeys.deepseek;
  if (!key) {
    throw new Error(
      provider === 'openai'
        ? 'OpenAI API key not configured. Add apiKeys.openai to config.'
        : 'DeepSeek API key not configured. Add apiKeys.deepseek to config.'
    );
  }
  const url =
    provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://api.deepseek.com/v1/chat/completions';
  const msgs = opts.systemPrompt
    ? [{ role: 'system', content: opts.systemPrompt }, ...opts.messages]
    : opts.messages;
  const cloudMs = Number(opts.config?.agent?.cloudRequestTimeoutMs) > 0 ? Number(opts.config.agent.cloudRequestTimeoutMs) : 420_000;
  const timeoutMs = Math.max(60_000, cloudMs);
  const body = {
    model: opts.model,
    stream: false,
    messages: msgs,
    temperature: opts.config?.ollama?.options?.temperature ?? 0.2,
    max_tokens: resolveVendorMaxTokens(opts.config, {}, 8192)
  };
  if (Array.isArray(opts.tools) && opts.tools.length > 0) {
    body.tools = opts.tools;
    body.tool_choice = opts.tool_choice ?? 'auto';
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${key}`
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`${provider} chat ${res.status}: ${t.slice(0, 400)}`);
  }
  const data = await res.json();
  return parseProviderResponse(provider, data);
}
