# Plan de Mejoras — BitALCER AI Agent
## Integración de features de ZeroClaw + OpenCode

> **Estado**: Plan aprobado, sin implementar  
> **Fecha**: 11 de abril de 2026  
> **Archivos afectados**: `agent.js`, `server.js`, `lib.js`, `config/default.json`, `public/playground.html`, `public/chat.html`  
> **Dependencias externas nuevas**: 0 (se mantiene Node.js puro)

---

## Índice

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Inventario actual del proyecto](#2-inventario-actual)
3. [Fases de implementación](#3-fases-de-implementación)
4. [Fase 1 — Seguridad y protección](#fase-1--seguridad-y-protección)
5. [Fase 2 — Persistencia y memoria](#fase-2--persistencia-y-memoria)
6. [Fase 3 — Control del agente](#fase-3--control-del-agente)
7. [Fase 4 — Contexto inteligente](#fase-4--contexto-inteligente)
8. [Fase 5 — Herramientas nuevas](#fase-5--herramientas-nuevas)
9. [Fase 6 — UX del frontend](#fase-6--ux-del-frontend)
10. [Fase 7 — Extensibilidad](#fase-7--extensibilidad)
11. [Diagrama de dependencias](#8-diagrama-de-dependencias)
12. [Checklist general](#9-checklist-general)

---

## 1. Resumen ejecutivo

16 mejoras identificadas de los repositorios **ZeroClaw** (Rust agent) y **OpenCode** (TypeScript agent), adaptadas al stack de BitALCER (Node.js puro, sin npm deps, Ollama, SSE streaming, web UI).

| Origen | Cant. | Prioridad alta | Prioridad media | Prioridad baja |
|--------|-------|----------------|-----------------|----------------|
| ZeroClaw | 6 | 3 | 1 | 2 |
| OpenCode | 10 | 5 | 4 | 1 |
| **Total** | **16** | **8** | **5** | **3** |

**Nota**: Las mejoras #4 (ZeroClaw: modo supervisado) y #7 (OpenCode: permisos) se fusionan en una sola implementación.

---

## 2. Inventario actual

### Archivos del proyecto
```
ai-agent/
├── agent.js          ← 21 tools, runAgentTask(), callOllama()
├── server.js         ← 14 rutas HTTP, SSE streaming
├── lib.js            ← Utilidades compartidas
├── rag.js            ← Indexador RAG in-memory (TF scoring)
├── scaffold.js       ← Generador de proyectos
├── config/
│   ├── default.json  ← Config principal (Ollama, server, agent)
│   └── remote.local.json
├── logs/
│   ├── agent-actions.log   ← JSON-lines
│   └── install-log.json
└── public/
    ├── index.html    ← Landing (selector chat/playground)
    ├── chat.html     ← Chat simple (no tools)
    └── playground.html ← Playground completo (agent + tools)
```

### Persistencia actual
| Almacén | Ubicación | Formato |
|---------|-----------|---------|
| Historial chat | `localStorage` (navegador) | JSON array |
| Log de acciones | `logs/agent-actions.log` | JSON-lines |
| Config | `config/default.json` | JSON |
| RAG index | Memoria RAM | In-memory TF |

### Limitaciones actuales
- No hay BD ni persistencia server-side de conversaciones
- No hay sistema de permisos (todo se ejecuta sin confirmación)
- No hay protección de archivos sensibles (.env, .key)
- No hay detección de loops infinitos
- Solo 1 nivel de undo
- No hay memoria entre sesiones
- Búsqueda web limitada a Wikipedia
- No hay contexto per-project (rules/instructions)

---

## 3. Fases de implementación

```
Fase 1 ─ Seguridad y protección ──────── (semana 1)
  ├─ #7  Sistema de permisos (ask/allow/deny)     ← fusiona #4
  ├─ #12 Protección de archivos sensibles
  └─ #9  Doom loop detection

Fase 2 ─ Persistencia y memoria ──────── (semana 2)
  ├─ #1  Memoria persistente entre sesiones
  └─ #14 Context compaction automático

Fase 3 ─ Control del agente ──────────── (semana 2-3)
  ├─ #2  Failover de modelos
  ├─ #13 Max steps configurable
  └─ #15 Multi-level undo/redo

Fase 4 ─ Contexto inteligente ─────────── (semana 3)
  ├─ #8  /init — auto-contexto del proyecto
  └─ #11 Rules por proyecto (.bitaagent.md)

Fase 5 ─ Herramientas nuevas ─────────── (semana 3-4)
  ├─ #3  Búsqueda web real (DuckDuckGo)
  ├─ #5  Git integrado (status/diff/add/commit)
  └─ #6  Lectura de PDFs

Fase 6 ─ UX del frontend ─────────────── (semana 4)
  ├─ #10 Comandos /slash personalizables
  └─ #16 @ file inline references

Fase 7 ─ Extensibilidad ──────────────── (semana 5)
  └─ Arquitectura para custom tools futuros
```

---

## Fase 1 — Seguridad y protección

> **Objetivo**: Evitar que el agente ejecute acciones destructivas sin supervisión.  
> **Prioridad**: ALTA — debe ir primero porque protege el sistema.

---

### Mejora #7+#4 — Sistema de permisos (ask/allow/deny)

**Origen**: OpenCode (permissions) + ZeroClaw (modo supervisado)

#### Backend (`agent.js`)

1. **Crear mapa de permisos por herramienta** en `config/default.json`:
```json
{
  "permissions": {
    "readFileTool": "allow",
    "searchCodeTool": "allow",
    "searchProjectContext": "allow",
    "writeFileTool": "ask",
    "runCommandTool": "ask",
    "runRemoteCommandTool": "ask",
    "runRemoteReadOnlyTool": "allow",
    "fetchUrlTool": "allow",
    "webSearchTool": "allow",
    "createProjectScaffoldTool": "ask"
  }
}
```

2. **Modificar `runAgentTask()`** — Antes de ejecutar cada tool call:
   - Leer permiso del config
   - Si `"allow"` → ejecutar directamente (como ahora)
   - Si `"ask"` → emitir evento SSE `type: "permission_request"` con `{tool, args, requestId}`
   - Si `"deny"` → skip y devolver mensaje "Tool deshabilitada"
   - Esperar respuesta del frontend vía nuevo endpoint

3. **Nuevo endpoint `POST /v1/permission/respond`**:
```
Body: { requestId: string, action: "allow_once" | "allow_always" | "deny" }
```
   - `allow_once` → ejecutar esta vez
   - `allow_always` → cambiar permiso en memoria a `"allow"` por el resto de la sesión
   - `deny` → retornar error al agente

4. **Mecanismo de espera**: Usar `Promise` + `Map<requestId, {resolve, reject}>` para pausar el agent loop hasta que el frontend responda.

#### Frontend (`playground.html` + `chat.html`)

5. **Modal de confirmación** — Al recibir SSE `type: "permission_request"`:
   - Mostrar modal con: nombre del tool, argumentos (truncados), 3 botones
   - Botones: "Permitir una vez" / "Permitir siempre" / "Denegar"
   - Enviar `POST /v1/permission/respond` con la respuesta
   - Timeout de 60s → auto-deny

6. **CSS del modal**:
   - Overlay semi-transparente
   - Card centrada con icono de candado 🔒
   - Código/args en `<pre>` con scroll

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `config/default.json` | Agregar sección `permissions` |
| `agent.js` | Lógica de permisos en `runAgentTask()`, mapa de Promises |
| `server.js` | Nuevo endpoint `POST /v1/permission/respond` |
| `playground.html` | Modal de confirmación + handler SSE |
| `chat.html` | Modal de confirmación (solo si se usa modo agente) |

---

### Mejora #12 — Protección de archivos sensibles

**Origen**: OpenCode (read deny for .env)

#### Backend (`agent.js`)

1. **Lista de patrones bloqueados** en `config/default.json`:
```json
{
  "protectedFiles": [
    "*.env",
    "*.env.*",
    "*.key",
    "*.pem",
    "*.p12",
    "*id_rsa*",
    "*credentials*",
    "*.secret"
  ],
  "protectedExceptions": [
    "*.env.example",
    "*.env.sample"
  ]
}
```

2. **Guard en `readFileTool()`**: Antes de leer, verificar si el path coincide con algún patrón protegido. Si coincide y no está en excepciones → retornar error "Archivo protegido. Requiere confirmación explícita."

3. **Guard en `writeFileTool()`**: Mismo check — no permitir sobrescribir `.env` sin confirmación.

4. **Guard en `searchCodeTool()`**: Excluir archivos protegidos de resultados de búsqueda.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `config/default.json` | Agregar `protectedFiles` y `protectedExceptions` |
| `agent.js` | Guards en `readFileTool`, `writeFileTool`, `searchCodeTool` |

---

### Mejora #9 — Doom loop detection

**Origen**: OpenCode (doom_loop permission)

#### Backend (`agent.js`)

1. **Tracker de llamadas recientes** — Array circular de las últimas 10 tool calls: `{tool, argsHash, timestamp}`

2. **Detección**: Si la misma combinación `tool + argsHash` aparece 3 veces consecutivas:
   - Emitir SSE `type: "warning"` con mensaje "Loop detectado: {tool} se invocó 3 veces con los mismos argumentos"
   - Inyectar mensaje de sistema al agente: "STOP: Has invocado {tool} 3 veces con los mismos argumentos. Cambia de enfoque o resuelve de otra manera."
   - Si se repite una 4ta vez → abortar el task con `status: "doom_loop"`

3. **Configuración** en `config/default.json`:
```json
{
  "agent": {
    "doomLoopThreshold": 3,
    "doomLoopAbortThreshold": 4
  }
}
```

#### Frontend (`playground.html`)

4. **Indicador visual** — Al recibir SSE `type: "warning"`:
   - Mostrar banner amarillo/naranja sobre el chat: "⚠️ Loop detectado..."
   - El banner desaparece al recibir siguiente mensaje normal

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `config/default.json` | Agregar thresholds de doom loop |
| `agent.js` | Tracker de tool calls + lógica de detección en `runAgentTask()` |
| `playground.html` | Banner de warning |

---

## Fase 2 — Persistencia y memoria

> **Objetivo**: Que el agente recuerde información entre sesiones y maneje contexto largo.

---

### Mejora #1 — Memoria persistente entre sesiones

**Origen**: ZeroClaw (memory store/recall/forget)

#### Backend — Nuevo archivo: `memory.js`

1. **Almacenamiento**: Archivo JSON `data/memory.json`
```json
{
  "facts": [
    {
      "id": "uuid",
      "key": "preferencia_usuario",
      "value": "Prefiere código con comentarios en español",
      "tags": ["preferencia", "estilo"],
      "createdAt": "2026-04-11T...",
      "source": "session-abc"
    }
  ]
}
```

2. **3 nuevos tools para el agente**:
   - `memoryStore(key, value, tags?)` — Guardar un hecho
   - `memoryRecall(query)` — Buscar hechos por keyword/tag (fuzzy match)
   - `memoryForget(id | key)` — Eliminar un hecho

3. **Auto-inyección**: Al inicio de `runAgentTask()`, cargar los últimos N hechos relevantes al task y agregarlos al system prompt como bloque `<memory>`.

#### Backend (`server.js`)

4. **Nuevos endpoints**:
   - `GET /v1/memory` — Listar todos los hechos (para UI de gestión)
   - `DELETE /v1/memory/:id` — Eliminar un hecho desde la UI

#### Backend — Nuevo directorio: `data/`

5. **Crear directorio `data/`** para persistencia:
   - `data/memory.json` — Hechos del agente
   - `data/sessions/` — (futuro: historial de sesiones server-side)
   - Agregar `data/` a `.gitignore`

#### Frontend (`playground.html`)

6. **Panel de memoria** — Nueva pestaña en sidebar ("Memoria"):
   - Lista de hechos con key/value
   - Botón eliminar por hecho
   - Badge con contador de hechos guardados

#### Archivos modificados / nuevos
| Archivo | Acción |
|---------|--------|
| `memory.js` | **NUEVO** — Módulo de persistencia de memoria |
| `data/memory.json` | **NUEVO** — Store de hechos |
| `agent.js` | Registrar 3 nuevos tools, inyectar memoria en system prompt |
| `server.js` | 2 nuevos endpoints (GET, DELETE) |
| `playground.html` | Pestaña "Memoria" en sidebar |
| `config/default.json` | Agregar `memory.maxFacts: 100`, `memory.autoInjectCount: 10` |

---

### Mejora #14 — Context compaction automático

**Origen**: OpenCode (compaction agent)

#### Backend (`agent.js`)

1. **Contador de tokens estimado**: Función `estimateTokens(messages)` — contar caracteres / 4 como aproximación.

2. **Umbral configurable** en `config/default.json`:
```json
{
  "agent": {
    "compactionThresholdTokens": 3000,
    "compactionKeepRecent": 4
  }
}
```

3. **Lógica de compaction** en `runAgentTask()`:
   - Antes de cada iteración, si `estimateTokens(history) > threshold`:
     - Tomar todos los mensajes excepto los últimos N
     - Enviar a Ollama con prompt: "Resume esta conversación en máximo 200 palabras, conservando: archivos modificados, decisiones tomadas, errores encontrados, estado actual del trabajo."
     - Reemplazar mensajes antiguos con un solo mensaje de resumen
     - Emitir SSE `type: "compaction"` con `{removedCount, summaryLength}`

4. **Preservar siempre**: El system prompt y el último mensaje del usuario nunca se compactan.

#### Frontend (`playground.html`)

5. **Indicador sutil**: Al recibir SSE `type: "compaction"`, mostrar nota gris: "Contexto compactado (N mensajes → resumen)"

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `config/default.json` | Agregar thresholds de compaction |
| `agent.js` | `estimateTokens()`, lógica de compaction en loop principal |
| `playground.html` | Indicador de compaction |

---

## Fase 3 — Control del agente

> **Objetivo**: Más robustez y control sobre el comportamiento del agente.

---

### Mejora #2 — Failover de modelos

**Origen**: ZeroClaw (auto-retry with different model)

#### Backend (`agent.js`)

1. **Modificar `callOllama()`**:
   - Si Ollama retorna error (timeout, 500, modelo no encontrado), intentar con el siguiente modelo en `fallbackModels`
   - Emitir SSE `type: "model_fallback"` con `{failedModel, newModel, reason}`
   - Máximo 2 reintentos (3 modelos total)

2. **Verificación previa**: Al inicio de `runAgentTask()`, hacer ping a Ollama con `POST /api/generate` con prompt vacío para verificar que el modelo está disponible. Si falla, saltar directo al fallback.

3. **Config** ya existe parcialmente:
```json
{
  "ollama": {
    "fallbackModels": ["deepseek-coder:6.7b", "llama3"]
  }
}
```

#### Frontend (`playground.html` + `chat.html`)

4. **Notificación**: Al recibir SSE `type: "model_fallback"`, mostrar banner info azul: "Modelo {X} no disponible, usando {Y}"

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Try/catch + retry en `callOllama()`, ping previo |
| `playground.html` | Banner de fallback |
| `chat.html` | Banner de fallback |

---

### Mejora #13 — Max steps configurable

**Origen**: OpenCode (steps per agent)

#### Backend (`agent.js`)

1. **Config** ya existe parcialmente (`maxIterations: 10`). Agregar override por modo:
```json
{
  "agent": {
    "maxIterations": 10,
    "maxIterationsByMode": {
      "debugger": 8,
      "auditor": 6,
      "builder": 16,
      "refactor": 12
    },
    "onMaxStepsReached": "summarize"
  }
}
```

2. **Comportamiento al alcanzar límite**: En vez de abortar, inyectar prompt: "Has alcanzado el límite de {N} iteraciones. Resume el trabajo realizado y lista las tareas pendientes." → Forzar respuesta de texto sin tools.

3. **Emitir SSE** `type: "max_steps"` con `{current, limit, mode}`

#### Frontend (`playground.html`)

4. **Indicador**: Mostrar "Paso X/N" en el status bar junto al modelo.

5. **Control en UI**: Dropdown o input numérico en settings para cambiar `maxIterations` por sesión.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `config/default.json` | Agregar `maxIterationsByMode`, `onMaxStepsReached` |
| `agent.js` | Lógica de límite dinámico + prompt de resumen |
| `playground.html` | Indicador "Paso X/N", control en settings |

---

### Mejora #15 — Multi-level undo/redo

**Origen**: OpenCode (/undo /redo multi-level)

#### Backend (`server.js` + `agent.js`)

1. **Stack de cambios** — Reemplazar el undo actual (que solo guarda el último estado) por un stack:
```javascript
// En memoria del servidor
const undoStack = []; // Array de { files: [{path, oldContent, newContent}], timestamp, taskId }
const redoStack = [];
const MAX_UNDO_LEVELS = 20;
```

2. **En `writeFileTool()`**: Antes de escribir, push al `undoStack` con `{path, oldContent: fs.readFile(path), newContent: content}`.

3. **Endpoint `POST /v1/undo`** — Modificar:
   - Pop del `undoStack`, restaurar archivos, push al `redoStack`
   - Retornar `{level: undoStack.length, files: [paths]}`

4. **Nuevo endpoint `POST /v1/redo`**:
   - Pop del `redoStack`, re-aplicar cambios, push al `undoStack`
   - Retornar `{level: undoStack.length, files: [paths]}`

5. **Endpoint `GET /v1/undo/stack`**:
   - Retornar lista de niveles con metadata: `[{level, timestamp, files, taskSnippet}]`

#### Frontend (`playground.html`)

6. **Botones Undo/Redo** en keep-undo-bar: "↩ Deshacer (3)" / "↪ Rehacer (1)" con contadores.

7. **Lista desplegable**: Al hacer hover/click en "Deshacer", mostrar lista de cambios disponibles con timestamp y archivos.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Push a undoStack en `writeFileTool()` |
| `server.js` | Modificar `POST /v1/undo`, nuevo `POST /v1/redo`, nuevo `GET /v1/undo/stack` |
| `playground.html` | Botones undo/redo con contadores, lista desplegable |

---

## Fase 4 — Contexto inteligente

> **Objetivo**: Que el agente entienda mejor cada proyecto sin instrucciones manuales.

---

### Mejora #8 — `/init` — Auto-contexto del proyecto

**Origen**: OpenCode (/init → AGENTS.md)

#### Backend (`agent.js`)

1. **Nuevo tool `initProjectContext()`**:
   - Escanear workspace: `package.json`, `composer.json`, `Dockerfile`, `Makefile`, directorios principales
   - Detectar stack: lenguajes, frameworks, build tools
   - Generar `{workspace}/.bitaagent.md` con:
     ```markdown
     # Proyecto: {nombre}
     ## Stack detectado
     - Lenguaje: JavaScript/TypeScript
     - Framework: React + Express
     - Build: npm run build
     - Test: npm test
     ## Estructura
     - src/ — Código fuente
     - public/ — Assets estáticos
     - tests/ — Tests unitarios
     ## Convenciones
     - (el agente las puede llenar después)
     ```
   - Si `.bitaagent.md` ya existe, mejorarlo en vez de reemplazarlo

2. **Endpoint activable desde UI**: `POST /v1/init` → invoca `initProjectContext()`

#### Frontend (`playground.html`)

3. **Botón "/init"** en toolbar o como slash command en el textarea.

4. **Notificación**: "Archivo .bitaagent.md generado con contexto del proyecto."

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Nuevo tool `initProjectContext()` |
| `server.js` | Nuevo endpoint `POST /v1/init` |
| `playground.html` | Botón o slash command `/init` |

---

### Mejora #11 — Rules por proyecto (.bitaagent.md)

**Origen**: OpenCode (AGENTS.md rules system)

#### Backend (`agent.js`)

1. **Carga automática**: Al inicio de `runAgentTask()`, buscar `.bitaagent.md` en la raíz del workspace. Si existe:
   - Leer contenido
   - Inyectar como parte del system prompt (antes del prompt de modo)
   - Formato: `<project_rules>\n{contenido}\n</project_rules>`

2. **Búsqueda recursiva hacia arriba**: Si no está en la raíz, buscar en directorios padre (hasta 3 niveles arriba). Primer match gana.

3. **Hot reload**: Si el archivo cambia mientras el servidor está corriendo, recargar al siguiente request.

4. **Precedencia de prompts** (orden de inyección):
   ```
   1. Project rules (.bitaagent.md)
   2. Mode prompt (debugger, auditor, etc.)
   3. Custom systemPrompt (del frontend)
   4. Memory facts (auto-inyectados)
   5. User message
   ```

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Carga de `.bitaagent.md` en `buildModelInstructions()` |

---

## Fase 5 — Herramientas nuevas

> **Objetivo**: Expandir las capacidades del agente con tools que cubren gaps reales.

---

### Mejora #3 — Búsqueda web real (DuckDuckGo)

**Origen**: ZeroClaw + OpenCode (websearch)

#### Backend (`agent.js`)

1. **Reemplazar/complementar `webSearchTool()`**:
   - Actualmente: solo Wikipedia API
   - Nuevo: DuckDuckGo HTML search (no requiere API key)
   - URL: `https://html.duckduckgo.com/html/?q={query}`
   - Parsear resultados: extraer títulos, URLs, snippets del HTML
   - Retornar top 5 resultados con snippet

2. **Fallback chain**: DuckDuckGo → Wikipedia (si DDG falla o no hay resultados)

3. **Opción alternativa**: SearXNG si el usuario levanta instancia propia (configurable en `config/default.json`):
```json
{
  "webSearch": {
    "engine": "duckduckgo",
    "searxngUrl": null,
    "maxResults": 5
  }
}
```

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Reescribir `webSearchTool()` con DuckDuckGo + fallback |
| `config/default.json` | Agregar sección `webSearch` |

---

### Mejora #5 — Git integrado

**Origen**: ZeroClaw (git tools)

#### Backend (`agent.js`)

1. **5 nuevos tools de Git** (usan `runCommandTool` internamente con allowList extendido):

| Tool | Comando | Permiso default |
|------|---------|-----------------|
| `gitStatusTool()` | `git status --porcelain` | allow |
| `gitDiffTool(file?)` | `git diff [file]` | allow |
| `gitLogTool(n?)` | `git log --oneline -n {n}` | allow |
| `gitAddTool(files)` | `git add {files}` | ask |
| `gitCommitTool(message)` | `git commit -m "{message}"` | ask |

2. **No incluir**: `git push`, `git reset --hard`, `git checkout` — demasiado destructivos.

3. **Validación**: Verificar que el workspace es un repo git antes de ejecutar.

4. **Agregar a `commands.allowList`**:
```json
["git status", "git diff", "git log", "git add", "git commit"]
```

#### Frontend (`playground.html`)

5. **Indicador git** en status bar: Mostrar branch actual y si hay cambios sin commit.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | 5 nuevos tools de git |
| `config/default.json` | Extender `commands.allowList`, agregar permisos git |
| `playground.html` | Indicador git en status bar |

---

### Mejora #6 — Lectura de PDFs

**Origen**: ZeroClaw (PDF reading)

#### Backend (`agent.js`)

1. **Nuevo tool `readPdfTool(targetPath)`**:
   - Leer archivo PDF como buffer
   - Extraer texto con parser básico sin dependencias externas:
     - Opción A: Parsear streams de texto del PDF (BT...ET blocks) — funcional para PDFs con texto
     - Opción B: Si el PDF no tiene texto extraíble, retornar "PDF sin texto extraíble (posiblemente escaneado)"
   - Retornar `{path, pages, text, truncated}`
   - Límite: 50KB de texto extraído

2. **Integración con file attachment**: Si el usuario adjunta un PDF en el frontend, reconocerlo por extensión y usar `readPdfTool` automáticamente.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Nuevo tool `readPdfTool()` con parser básico |
| `playground.html` | Soporte en file attachment para .pdf |
| `chat.html` | Soporte en file attachment para .pdf |

---

## Fase 6 — UX del frontend

> **Objetivo**: Mejorar la experiencia del usuario en la interfaz web.

---

### Mejora #10 — Comandos `/slash` personalizables

**Origen**: OpenCode (custom commands)

#### Backend (`server.js` + nuevo archivo)

1. **Store de comandos**: `data/commands.json`
```json
{
  "commands": [
    {
      "name": "test",
      "description": "Ejecutar tests del proyecto",
      "template": "Ejecuta los tests del proyecto y muestra los resultados. Si hay fallos, sugiere fixes.",
      "agent": "builder",
      "model": null
    },
    {
      "name": "review",
      "description": "Revisar código reciente",
      "template": "Revisa los cambios recientes en el código:\n!git diff HEAD~3\n\nSugiere mejoras.",
      "agent": "auditor"
    }
  ]
}
```

2. **Endpoints**:
   - `GET /v1/commands` — Listar comandos disponibles
   - `POST /v1/commands` — Crear/actualizar comando
   - `DELETE /v1/commands/:name` — Eliminar comando

3. **Ejecución**: Cuando el frontend envía un mensaje que empieza con `/`, interceptar:
   - Buscar en commands.json
   - Sustituir `$ARGUMENTS`, `$1`, `$2`
   - Enviar el template expandido como task al agente

#### Frontend (`playground.html`)

4. **Autocompletado de `/`**: Al escribir `/` en el textarea:
   - Mostrar dropdown con comandos disponibles (nombre + descripción)
   - Al seleccionar, reemplazar el texto del textarea con el comando
   - Si tiene `$ARGUMENTS`, dejar cursor después del nombre

5. **Modal de gestión**: Botón ⚙️ para crear/editar/eliminar comandos:
   - Form: nombre, descripción, template (textarea grande), modo del agente
   - Preview del template expandido

#### Archivos modificados / nuevos
| Archivo | Acción |
|---------|--------|
| `data/commands.json` | **NUEVO** — Store de comandos personalizados |
| `server.js` | 3 nuevos endpoints CRUD de commands |
| `playground.html` | Autocompletado `/`, modal de gestión |

---

### Mejora #16 — `@` file inline references

**Origen**: OpenCode (@ file fuzzy search)

#### Backend (`server.js`)

1. **Nuevo endpoint `GET /v1/files/search?q=...`**:
   - Buscar archivos por nombre (fuzzy matching)
   - Retornar top 10 matches: `{path, name, size, score}`
   - Usar el file listing existente + filtrado por substring/fuzzy

#### Frontend (`playground.html` + `chat.html`)

2. **Trigger `@`**: Al escribir `@` en el textarea:
   - Mostrar dropdown flotante con fuzzy search de archivos
   - Filtrar en tiempo real conforme se escribe
   - Al seleccionar archivo:
     - Insertar `@filename` en el textarea (visible al usuario)
     - Guardar referencia interna: `{type: "file_ref", path: "src/index.js"}`
   - Al enviar mensaje: leer contenidos de archivos referenciados e inyectar en el task (como ya se hace con file attachment)

3. **Chip visual**: Mostrar archivos referenciados como chips removibles (reutilizar CSS de file attachment chips).

4. **Keyboard**: Escape cierra el dropdown. Enter/Click selecciona. Arrow keys navegan.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `server.js` | Nuevo endpoint `GET /v1/files/search?q=...` |
| `playground.html` | Handler de `@`, dropdown fuzzy, chips |
| `chat.html` | Handler de `@`, dropdown fuzzy, chips |

---

## Fase 7 — Extensibilidad

> **Objetivo**: Preparar la arquitectura para agregar tools fácilmente en el futuro.

---

### Registro dinámico de tools

#### Backend (`agent.js`)

1. **Refactorizar tools como módulo**: Crear un `Map<string, ToolDefinition>` con metadata:
```javascript
const toolRegistry = new Map();

function registerTool(name, { description, parameters, execute, permission }) {
  toolRegistry.set(name, { description, parameters, execute, permission });
}

// Registrar tools built-in
registerTool('readFile', {
  description: 'Read a file from the workspace',
  parameters: { targetPath: { type: 'string', required: true } },
  execute: readFileTool,
  permission: 'allow'
});
```

2. **`/v1/capabilities`** — Generar dinámicamente la lista de tools desde `toolRegistry`.

3. **Tool call dispatch** — En `runAgentTask()`, resolver tools por nombre desde el registry en vez de `if/else` o `switch`.

4. **Beneficio futuro**: Agregar un tool nuevo = 1 archivo + 1 llamada a `registerTool()`.

#### Archivos modificados
| Archivo | Cambio |
|---------|--------|
| `agent.js` | Refactorizar tools a registry pattern |

---

## 8. Diagrama de dependencias

```
Fase 1 (Seguridad)
  └──→ Fase 2 (Persistencia)   ← necesita permisos para memory tools
        └──→ Fase 4 (Contexto) ← necesita persistencia para .bitaagent.md
  └──→ Fase 3 (Control)        ← independiente de Fase 2
        └──→ Fase 5 (Tools)    ← necesita max steps y failover
              └──→ Fase 6 (UX) ← necesita tools registrados
                    └──→ Fase 7 (Extensibilidad) ← refactor final
```

Fases paralelas posibles:
- Fase 2 y Fase 3 pueden desarrollarse en paralelo
- Fase 5 y Fase 6 pueden desarrollarse en paralelo (una vez Fase 3 esté lista)

---

## 9. Checklist general

### Archivos nuevos a crear
- [ ] `memory.js` — Módulo de memoria persistente
- [ ] `data/memory.json` — Store de hechos
- [ ] `data/commands.json` — Comandos personalizados
- [ ] `data/` directorio + `.gitignore`

### Archivos a modificar
- [ ] `config/default.json` — 8 secciones nuevas (permissions, protectedFiles, webSearch, memory, compaction, doomLoop, maxIterationsByMode, onMaxStepsReached)
- [ ] `agent.js` — ~12 cambios (permisos, doom loop, compaction, memory tools, git tools, PDF tool, init tool, rules loading, failover, registry refactor, protected files)
- [ ] `server.js` — ~8 endpoints nuevos (permission respond, memory CRUD, undo stack, redo, init, commands CRUD, file search)
- [ ] `playground.html` — ~10 cambios UI (modal permisos, warning banner, memoria tab, paso X/N, undo/redo multi, git indicator, / autocompletado, @ references, compaction indicator, /init button)
- [ ] `chat.html` — ~4 cambios UI (modal permisos, fallback banner, @ references, PDF support)

### Resumen cuantitativo
| Métrica | Actual | Después |
|---------|--------|---------|
| Tools del agente | 21 | ~30 |
| Endpoints HTTP | 14 | ~22 |
| Archivos JS | 5 | 6 |
| Archivos de datos | 2 | 4 |
| Config sections | 5 | 13 |
| SSE event types | ~5 | ~11 |

### Nuevos SSE event types
| Tipo | Fase | Propósito |
|------|------|-----------|
| `permission_request` | 1 | Solicitar aprobación al usuario |
| `warning` | 1 | Doom loop, archivos protegidos |
| `model_fallback` | 3 | Notificar cambio de modelo |
| `compaction` | 2 | Contexto compactado |
| `max_steps` | 3 | Límite de iteraciones alcanzado |
| `memory_saved` | 2 | Hecho guardado en memoria |

---

> **Siguiente paso**: Confirmar priorización y comenzar implementación por Fase 1 (Seguridad).
