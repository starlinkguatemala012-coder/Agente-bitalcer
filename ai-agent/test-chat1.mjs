// Chat 1: Create login plan with memory
const body = JSON.stringify({
  model: 'gemma3:4b',
  stream: true,
  metadata: { mode: 'builder' },
  messages: [{
    role: 'user',
    content: `Crea un archivo login-project/PLAN-LOGIN.md con un plan de trabajo para un login web.

El proyecto tendra 3 archivos: app.js (Node.js), index.html (formulario responsive), styles.css (dark theme).

En el plan incluye: arquitectura, estructura de archivos, pasos de implementacion numerados y medidas de seguridad.

Luego usa memoryStore con key "login-plan" y value "Plan creado en login-project/PLAN-LOGIN.md" para recordar.`
  }]
});

console.log('=== CHAT 1: Creando plan de login ===');
console.log('Modelo: gemma3:4b | Modo: builder\n');
const t0 = Date.now();

const resp = await fetch('http://127.0.0.1:3000/v1/chat/completions', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body
});

const reader = resp.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
let finalText = '';
const events = [];

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split('\n');
  buffer = lines.pop();
  for (const line of lines) {
    if (!line.trim() || line.startsWith('event:') || line.startsWith(': ping')) continue;
    if (line.startsWith('data: ')) {
      const raw = line.slice(6).trim();
      if (raw === '[DONE]') continue;
      try {
        const obj = JSON.parse(raw);
        if (obj.type && obj.type !== 'chat.completion.chunk') {
          events.push(obj);
          const t = obj.type;
          if (t === 'thinking') console.log(`[THINK] ${obj.message}`);
          else if (t === 'tool') console.log(`[TOOL]  ${obj.label}`);
          else if (t === 'tool_done') console.log(`[DONE]  ${obj.label} ✔`);
          else if (t === 'web_search') console.log(`[WEB]   ${obj.label}`);
          else if (t === 'web_search_done') console.log(`[WEB✔]  ${obj.label}`);
          else if (t === 'file_written') console.log(`[FILE]  ${(obj.path||'').split(/[\\/]/).pop()}`);
          else if (t === 'plan') console.log(`[PLAN]  ${obj.steps?.length||0} pasos - ${obj.complexity}`);
          else if (t === 'step_count') console.log(`[STEP]  ${obj.current}/${obj.max}`);
          else if (t === 'warning') console.log(`[WARN]  ${obj.message}`);
          else if (t === 'model_fallback') console.log(`[FALL]  ${obj.from} → ${obj.to}`);
          else if (t === 'permission_request') console.log(`[PERM]  ${obj.label}`);
          else if (t === 'files_summary') console.log(`[SUMM]  ${obj.files?.length||0} archivos`);
          else console.log(`[${t}]`);
        } else {
          const delta = obj.choices?.[0]?.delta?.content;
          if (delta) finalText += delta;
        }
      } catch {}
    }
  }
}

const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n=== RESPUESTA (${elapsed}s) ===`);
console.log(finalText.slice(0, 3000));
console.log('\n=== EVENTOS SSE ===');
const counts = {};
for (const e of events) counts[e.type] = (counts[e.type] || 0) + 1;
console.log('Total:', events.length);
for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
