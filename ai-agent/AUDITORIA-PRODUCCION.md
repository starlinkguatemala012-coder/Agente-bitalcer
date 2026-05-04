# 🔍 Auditoría de Producción — BitALCER AI Agent

**Fecha:** 2025-07-17  
**Versión analizada:** Código fuente actual (23 archivos, ~300 KB)  
**Auditor:** Análisis automatizado profundo (lectura completa de todos los módulos)  
**Alcance:** Capacidad funcional, precisión, autonomía, escalabilidad, arquitectura, riesgos, oportunidades de mejora, madurez y recomendaciones.

---

## 1. Resumen Ejecutivo

BitALCER AI es un agente de codificación autónomo construido como un servidor HTTP monolítico en Node.js v22 ESM, sin dependencias npm externas. Integra 20 herramientas expuestas al LLM, un sistema de permisos configurable, soporte multi-proveedor (Ollama, OpenAI, Anthropic, Google), streaming SSE con 17 tipos de evento, sistema undo/redo de 20 niveles, y dos interfaces frontend (playground completo + chat simple).

**Veredicto general:** El proyecto demuestra una ambición arquitectónica notable y una capacidad funcional amplia para un prototipo avanzado. Sin embargo, **no está listo para producción** debido a vulnerabilidades de seguridad críticas (path traversal, XSS, inyección de comandos, CORS abierto), ausencia total de autenticación/autorización, limitaciones de escalabilidad inherentes al diseño monolítico single-process, y carencia de observabilidad, monitoreo y pruebas automatizadas.

**Nivel de madurez actual:** **Prototipo Avanzado / Pre-MVP** (ver sección 8 para clasificación detallada).

---

## 2. Capacidad Funcional

### 2.1 Inventario de herramientas (20 tools)

| # | Herramienta | Nivel | Observaciones |
|---|------------|-------|---------------|
| 1 | `readFile` | ✅ Funcional | Lee archivos del workspace. Filtra archivos protegidos (.env, .key, .pem). |
| 2 | `writeFile` | ✅ Funcional | Escribe con `mkdir -p` implícito. Guarda `previousContent` para undo. |
| 3 | `searchCode` | ⚠️ Limitado | Regex sobre archivos; sin fuzzy matching. Máx 50 resultados, 4 niveles de profundidad. |
| 4 | `searchProjectContext` | ⚠️ Limitado | RAG basado en TF-IDF naive. Tokenización `/[a-z0-9_]{3,}/g` pierde términos cortos. Máx 3 docs × 350 chars. |
| 5 | `runCommand` | ✅ Funcional | Allowlist + blocklist configurable. Timeout 300s local / 90s cloud. |
| 6 | `runRemoteReadOnly` | ⚠️ Limitado | SSH vía `spawn('ssh')`. Sin reconexión, sin pool de conexiones. |
| 7 | `runRemoteCommand` | ⚠️ Limitado | Mismo problema que remoteReadOnly + contraseña potencialmente en memoria. |
| 8 | `fetchUrl` | ✅ Funcional | Validación de protocolo (http/https). Límite 12000 chars para modelos locales. |
| 9 | `webSearch` | ⚠️ Limitado | DuckDuckGo HTML scraping → Wikipedia fallback. Frágil ante cambios de DOM. |
| 10 | `getProjectProfile` | ✅ Funcional | 3 perfiles hardcodeados (landing, node-api, fullstack). |
| 11 | `createProjectPlan` | ✅ Funcional | Fase 0 de planificación. Solo se activa si tarea >80 chars y modelo no-small. |
| 12 | `createProjectScaffold` | ⚠️ Limitado | Solo 3 templates. XSS en `<title>${projectName}</title>`. Sin .gitignore generado. |
| 13 | `validateProject` | ✅ Funcional | `node --check` + package.json validation. Inyección de shell posible vía nombre de archivo. |
| 14 | `saveRemoteAccessConfig` | ✅ Funcional | Guarda config SSH en disco. |
| 15 | `gitStatus/Diff/Log` | ✅ Funcional | Wrappers directos sobre `git`. Permiso "allow" por defecto. |
| 16 | `gitAdd/Commit` | ✅ Funcional | Permiso "ask" por defecto. Sin firma GPG ni hooks. |
| 17 | `memoryStore/Recall/Forget` | ⚠️ Limitado | JSON plano en disco. Máx 200 facts. Búsqueda por substring naive. Sin TTL. |
| 18 | `readPdf` | ✅ Funcional | Extracción básica de texto. Límite 50000 chars. |
| 19 | `initProjectContext` | ✅ Funcional | Indexa workspace para RAG. Máx 500 docs × 2000 chars. |

### 2.2 Funcionalidades del servidor (32 rutas HTTP)

| Categoría | Rutas | Estado |
|-----------|-------|--------|
| Chat con agente | `POST /v1/chat/completions` | ✅ SSE streaming + non-streaming |
| Chat simple | `POST /v1/chat/simple` | ✅ Proxy directo a Ollama |
| Explorador de archivos | `GET /v1/files/list`, `/read`, `/search` | 🔴 Path traversal sin validar |
| Gestión de sesiones | `GET/DELETE /v1/sessions/*` | ✅ CRUD en disco |
| Undo/Redo | `POST /v1/undo`, `/v1/redo`, `GET /v1/undo/stack` | ✅ 20 niveles, en memoria |
| Permisos | `POST /v1/permission/respond` | ⚠️ Sin timeout (espera infinita) |
| Memoria | `GET/DELETE /v1/memory/*` | ✅ Funcional |
| Configuración | `POST /v1/config/workspace`, `/apikeys`, `GET /v1/config/browse-dir` | ⚠️ Sin autenticación |
| Modelos | `GET /v1/models` | ✅ Local + cloud |
| Estado | `GET /health`, `/v1/status`, `/v1/capabilities` | ✅ Funcional |
| Comandos | `GET/POST/DELETE /v1/commands` | ✅ Slash commands CRUD |
| Log | `GET /v1/agent/log` | ✅ Últimas N entradas |
| Frontend | `GET /`, `/playground`, `/chat` | ✅ Archivos estáticos |

### 2.3 Capacidades del loop de agente

| Capacidad | Estado | Detalle |
|-----------|--------|---------|
| Planificación (Fase 0) | ✅ | Genera plan antes de ejecutar si tarea >80 chars |
| Ejecución iterativa | ✅ | Hasta 16 iteraciones (modo builder) |
| Auto-corrección | ⚠️ | 1 reintento configurable. Sin análisis de causa raíz. |
| Detección doom-loop | ✅ | Threshold 3 repeticiones → abort a 4 |
| Compactación de contexto | ⚠️ | Resumen LLM con fallback a truncación de 100 chars (muy destructivo) |
| Continuación forzada | ✅ | Para tareas de creación que terminan prematuramente |
| Fallback de modelos | ✅ | Array configurable de modelos alternativos |
| Adaptación a modelos pequeños | ✅ | Prompt compacto para modelos <4B |
| Soporte multi-proveedor | ✅ | Ollama, OpenAI, Anthropic, Google Gemini |
| Imágenes adjuntas | ✅ | Base64 al modelo (visión) |

---

## 3. Precisión

### 3.1 Estimación de token

- **Método:** `Math.ceil(text.length / 3.5)` — heurística de caracteres
- **Precisión estimada:** ±20-30% vs tiktoken real
- **Impacto:** La compactación puede activarse demasiado pronto o tarde. El dashboard muestra cifras inexactas.
- **Riesgo:** Bajo para operación local; alto si se usa para facturación o límites de costo en APIs de pago.

### 3.2 RAG / Búsqueda de contexto

- **Algoritmo:** TF-IDF simplificado con tokenización regex
- **Recall estimado:** ~40-60% para queries bien formadas
- **Problemas:**
  - Tokenización `/[a-z0-9_]{3,}/g` ignorar términos <3 chars y camelCase
  - Score bonus de +2 por substring es arbitrario
  - Máximo 3 documentos × 350 chars = 1050 chars de contexto (muy poco para proyectos grandes)
  - Truncación a 2000 chars/doc puede cortar funciones a la mitad

### 3.3 Detección de frameworks de test

- **Método:** Regex sobre stdout/stderr de `npm test`
- **Frameworks detectados:** Jest, Mocha, node:test
- **Precisión:** Frágil ante versiones nuevas que cambien formato de salida
- **Limitación:** Solo detecta `npm test`; ignora yarn, pnpm, vitest, playwright

### 3.4 Búsqueda web

- **Motor:** DuckDuckGo HTML scraping
- **Fallback:** Wikipedia
- **Precisión:** Impredecible — depende de que DuckDuckGo no cambie su DOM
- **Sin API key** = sin garantía de estabilidad

---

## 4. Autonomía

### Clasificación: **Nivel 2 — Semi-autónomo con supervisión**

| Nivel | Descripción | ¿Aplica? |
|-------|-------------|----------|
| **Nivel 1** | Solo responde preguntas, no ejecuta acciones | ❌ |
| **Nivel 2** | Ejecuta acciones con confirmación humana para operaciones sensibles | ✅ **Este nivel** |
| **Nivel 3** | Ejecuta la mayoría de acciones sin intervención, solo pide confirmación para destructivas | ❌ (el sistema de permisos bloquea demasiadas operaciones) |
| **Nivel 4** | Completamente autónomo con auto-verificación | ❌ |

**Justificación del Nivel 2:**
- El sistema de permisos requiere aprobación humana para `writeFile`, `runCommand`, `gitAdd`, `gitCommit`, `createProjectScaffold`, `initProjectContext`, `runRemoteCommand`
- **No hay timeout en el modal de permisos** → el agente se queda esperando indefinidamente si el usuario no responde
- La planificación (Fase 0) es opcional y no vinculante — el agente puede desviarse del plan
- No hay auto-verificación post-ejecución (no ejecuta tests después de escribir código)
- No hay rollback automático ante fallos

**Para alcanzar Nivel 3 se necesitaría:**
1. Timeout de permisos con auto-deny (30s)
2. Auto-verificación: ejecutar `npm test` o `node --check` después de writeFile
3. Rollback automático si la verificación falla
4. Reducir permisos "ask" a solo operaciones verdaderamente destructivas

---

## 5. Escalabilidad

### 5.1 Cuellos de botella identificados

| Componente | Límite actual | Impacto a 10 usuarios | Impacto a 1000 usuarios |
|-----------|---------------|----------------------|------------------------|
| **Proceso Node.js** | Single-thread, single-process | ⚠️ Requests serializados si hay I/O bloqueante | 🔴 Inaceptable |
| **Índice RAG** | 500 docs × 2000 chars en memoria | ⚠️ ~1 MB/workspace, aceptable | 🔴 500 MB si cada usuario tiene workspace |
| **Token tracker** | `Map` en memoria sin límite | ✅ Pequeño | 🔴 Memory leak si no se limpia |
| **Undo stack** | Array en memoria, máx 20 | ✅ ~100 KB | 🔴 Sin aislamiento por usuario |
| **Sesiones** | Archivos JSON individuales en disco | ✅ Funcional | 🔴 Miles de archivos = degradación de FS |
| **Watcher** | Un solo `fs.watch` singleton | ✅ OK | 🔴 Un watcher para todo el servidor |
| **Memoria (facts)** | Array en memoria, máx 200 | ✅ OK | 🔴 Compartido entre todos los usuarios |
| **Ollama** | Una instancia local | ⚠️ Cola natural | 🔴 Necesita cluster/load balancer |
| **CORS** | `*` (cualquier origen) | ⚠️ Riesgo | 🔴 Cualquier sitio web puede atacar |

### 5.2 Ausencias críticas para escalar

- ❌ **Sin multi-tenancy** — Todo estado (RAG, memoria, watcher, undo, tokens) es global/compartido
- ❌ **Sin connection pooling** — Cada request abre fetch nuevo a Ollama
- ❌ **Sin queue de tareas** — Requests largos (agente iterando 16 veces) bloquean el thread
- ❌ **Sin health checks automatizados** — Si Ollama cae, el servidor sigue aceptando requests
- ❌ **Sin métricas** — No hay Prometheus, StatsD, ni logging estructurado
- ❌ **Sin graceful shutdown** — `SIGTERM` mata conexiones SSE abiertas sin aviso

### 5.3 Arquitectura actual vs. requerida para producción

```
ACTUAL (1 usuario local):
┌─────────────────────────────┐
│     Node.js (single)        │
│  ┌─────┐ ┌─────┐ ┌──────┐  │
│  │Agent│ │RAG  │ │Memory│  │     ┌────────┐
│  │Loop │ │Index│ │Store │  │────▶│ Ollama │
│  └─────┘ └─────┘ └──────┘  │     └────────┘
│  ┌─────┐ ┌─────┐ ┌──────┐  │
│  │Undo │ │Token│ │Watch │  │
│  │Stack│ │Track│ │ FS   │  │
│  └─────┘ └─────┘ └──────┘  │
└─────────────────────────────┘

REQUERIDO (N usuarios):
┌──────────┐     ┌──────────┐     ┌──────────┐
│ Nginx/LB │────▶│ Worker 1 │────▶│ Redis    │
│ + Auth   │     │ Worker 2 │     │ (state)  │
│ + Rate   │     │ Worker N │     └──────────┘
│   Limit  │     └──────────┘          │
└──────────┘          │          ┌──────────┐
                      └─────────▶│ Ollama   │
                                 │ Cluster  │
                                 └──────────┘
```

---

## 6. Arquitectura

### 6.1 Diseño actual

| Aspecto | Implementación | Evaluación |
|---------|---------------|------------|
| **Patrón** | Monolito single-process | ⚠️ Simple pero no escalable |
| **Dependencias** | Cero npm (solo Node.js built-in) | ✅ Mínima superficie de ataque, pero reinventa la rueda |
| **Módulos** | 15 archivos JS con responsabilidades claras | ✅ Buena separación |
| **Estado** | Todo en memoria (RAG, tokens, undo, watcher) | 🔴 Se pierde al reiniciar |
| **Persistencia** | JSON en disco (sesiones, memoria, config) | ⚠️ Sin transaccionalidad |
| **Streaming** | SSE con keepalive cada 5s | ✅ Robusto para uso local |
| **Multi-proveedor** | 4 proveedores via `providers.js` | ✅ Extensible |
| **Frontend** | HTML/CSS/JS puro, sin framework | ✅ Simple, pero 90KB en un solo archivo |

### 6.2 Diseño multi-agente

**No implementado.** El sistema opera como un solo agente con un loop iterativo. No hay:
- Delegación de sub-tareas a agentes especializados
- Comunicación inter-agente
- Orquestación de múltiples loops en paralelo
- Especialización por dominio (un agente para código, otro para tests, otro para docs)

### 6.3 RAG

| Aspecto | Estado |
|---------|--------|
| Indexación | TF-IDF simplificado, construido al inicio |
| Re-indexación | Via `fs.watch` con debounce 2s |
| Embeddings | ❌ No usa embeddings — solo frecuencia de tokens |
| Vector store | ❌ No existe |
| Chunking | Documento completo truncado a 2000 chars |
| Retrieval | Top-3 por score, máx 350 chars/snippet |
| Calidad | Baja para proyectos >500 archivos o búsquedas semánticas |

### 6.4 Sistema de memoria

| Aspecto | Estado |
|---------|--------|
| Almacenamiento | JSON plano en disco (`data/memory.json`) |
| Capacidad | 200 facts máximo |
| Búsqueda | Substring matching (case-insensitive) |
| Estructura | `{id, key, value, tags, createdAt}` |
| TTL | ❌ Sin expiración |
| Deduplicación | Parcial (actualiza por key, pero permite conceptos duplicados) |
| Seguridad | 🔴 Sin cifrado, sin control de acceso |

### 6.5 Diagrama de flujo del agente

```
┌──────────────┐
│  User Task   │
└──────┬───────┘
       │
       ▼
┌──────────────┐    ¿Tarea >80 chars
│  Setup       │───  Y modelo capaz?
│  (config,    │         │
│   context)   │    ┌────┴────┐
└──────┬───────┘    │ Fase 0  │
       │            │Planning │
       │            └────┬────┘
       ▼                 │
┌──────────────┐◀────────┘
│  Main Loop   │
│  (iter 1..N) │
│              │
│  ┌────────┐  │
│  │ LLM    │  │    ┌──────────────┐
│  │ Call   ├──┼───▶│ Tool Engine  │
│  └────────┘  │    │ (20 tools)   │
│              │    └──────┬───────┘
│  ┌────────┐  │           │
│  │Compact?│  │    ┌──────┴───────┐
│  │>3000tok│  │    │  Permission  │
│  └────────┘  │    │  Gate        │
│              │    │  (ask/allow/ │
│  ┌────────┐  │    │   deny)      │
│  │Doom    │  │    └──────────────┘
│  │Loop?   │  │
│  └────────┘  │
└──────┬───────┘
       │
       ▼
┌──────────────┐
│ Session Save │
│ (last 20 msg)│
└──────────────┘
```

---

## 7. Riesgos

### 7.1 Riesgos Críticos (Bloqueantes para producción)

| # | Riesgo | Módulo | Severidad | Probabilidad | Impacto |
|---|--------|--------|-----------|-------------|---------|
| R1 | **Path Traversal** — `/v1/files/read?path=../../.env` permite leer cualquier archivo del sistema | server.js | 🔴 Crítico | Alta | Fuga de secretos, credenciales, claves SSH |
| R2 | **XSS en markdown** — `marked.parse()` sin sanitización permite `<script>` en respuestas del agente | playground.html, chat.html | 🔴 Crítico | Media | Robo de sesión, keylogging, CSRF |
| R3 | **CORS `*`** — Cualquier sitio web puede hacer requests a la API del agente | server.js:23 | 🔴 Crítico | Alta | Ataque remoto via navegador del usuario |
| R4 | **Inyección de comandos** — `allowList` usa `startsWith()`, bypasseable con `npm test; rm -rf /` | agent.js | 🔴 Crítico | Media | Ejecución arbitraria de código |
| R5 | **Shell injection en scaffold** — `node --check "${filePath}"` con interpolación de string | scaffold.js | 🔴 Crítico | Baja | RCE vía nombre de archivo malicioso |
| R6 | **Sin autenticación** — Toda la API es pública, sin tokens, sin API keys, sin sesiones | server.js | 🔴 Crítico | Alta (en red) | Control total del agente por atacante |
| R7 | **`runShellCommand` con `shell: true`** — Toda ejecución pasa por shell del OS | lib.js | 🔴 Crítico | Media | Inyección si input no sanitizado |

### 7.2 Riesgos Altos

| # | Riesgo | Módulo | Impacto |
|---|--------|--------|---------|
| R8 | **Permiso sin timeout** — El agente espera indefinidamente respuesta del usuario | agent.js | Bloqueo permanente del loop |
| R9 | **API keys en plaintext** — Config JSON almacena keys de OpenAI/Anthropic/Google sin cifrar | config/default.json | Exposición de credenciales |
| R10 | **No rate limiting** — Sin límite de requests por IP/usuario | server.js | DDoS, abuso de API de pago |
| R11 | **Symlink traversal en RAG** — `fs.readFile` sigue symlinks fuera del workspace | rag.js | Indexación de archivos externos |
| R12 | **URL injection en Google API** — Nombre de modelo concatenado en URL sin encoding | providers.js | Request a endpoint malicioso |
| R13 | **Prototype pollution en `deepMerge`** — No valida `__proto__` ni `constructor` | lib.js | Inyección de propiedades |
| R14 | **Sesiones sin validación de ID** — Path traversal posible: `updateSession('../../../etc/passwd', ...)` | sessions.js | Escritura fuera del directorio |

### 7.3 Riesgos Medios

| # | Riesgo | Módulo | Impacto |
|---|--------|--------|---------|
| R15 | **Regex injection** — `new RegExp(userPattern)` sin escape en searchCode | agent.js | ReDoS, crash |
| R16 | **Memory leak en tokenTracker** — Map sin límite de tamaño ni cleanup | tokens.js | OOM eventual |
| R17 | **Race condition en watcher** — Callback puede ejecutarse después de `stopWatcher()` | watcher.js | Reindex en momento incorrecto |
| R18 | **Undo stack en memoria** — Se pierde al reiniciar; sin aislamiento multi-usuario | server.js | Pérdida de historial |
| R19 | **Compactación destructiva** — Fallback trunca mensajes a 100 chars | compaction.js | Pérdida de contexto crítico |

---

## 8. Oportunidades de Mejora

### 🔴 Prioridad Crítica (antes de cualquier despliegue)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| M1 | **Validar paths** — `path.relative()` check en todas las rutas de archivos | 2h | Elimina R1, R14 |
| M2 | **Sanitizar HTML** — DOMPurify en frontend o sanitización server-side | 1h | Elimina R2 |
| M3 | **Restringir CORS** — Cambiar `*` por `localhost` + variable de entorno | 15min | Elimina R3 |
| M4 | **Autenticación básica** — Bearer token o API key en header | 4h | Elimina R6 |
| M5 | **Escapar regex** — `escapeRegExp()` antes de `new RegExp()` | 30min | Elimina R15 |
| M6 | **Validar commands** — Exact match o regex estricto en lugar de `startsWith()` | 1h | Elimina R4 |
| M7 | **Shell injection fix** — `execFile` sin `shell: true` donde sea posible | 3h | Reduce R5, R7 |

### 🟡 Prioridad Alta (primera semana post-lanzamiento)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| M8 | **Permission timeout** — Auto-deny a 30s con SSE notification | 2h | Elimina R8 |
| M9 | **Rate limiting** — Token bucket por IP (100 req/min) | 3h | Elimina R10 |
| M10 | **API keys via env** — Cargar solo de variables de entorno, no de JSON | 2h | Reduce R9 |
| M11 | **deepMerge safe** — Filtrar `__proto__`, `constructor`, `prototype` | 30min | Elimina R13 |
| M12 | **Graceful shutdown** — `SIGTERM` handler que cierra SSE y persiste estado | 2h | Evita pérdida de datos |
| M13 | **CSP headers** — Content-Security-Policy para prevenir XSS residual | 1h | Defensa en profundidad |
| M14 | **Session ID validation** — UUID format check antes de construir path | 30min | Elimina R14 |

### 🟢 Prioridad Media (sprint de hardening, 2-4 semanas)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| M15 | **Tests automatizados** — Unit tests para cada módulo + integration tests para server | 2-3 días | Confianza en releases |
| M16 | **Logging estructurado** — JSON logs con request ID, timestamps, niveles | 1 día | Depuración en producción |
| M17 | **Embeddings reales** — Integrar modelo de embeddings para RAG de calidad | 2-3 días | Búsqueda semántica real |
| M18 | **Multi-tenancy** — Aislar estado por usuario/sesión | 1 semana | Requisito para multi-usuario |
| M19 | **Persistir undo stack** — SQLite o archivos para sobrevivir reinicios | 1 día | Continuidad operativa |
| M20 | **Worker threads** — Mover ejecución pesada a worker pool | 2-3 días | Mejor throughput |
| M21 | **Tiktoken real** — Reemplazar heurística con conteo exacto | 1 día | Precisión de costos |
| M22 | **Frontend modular** — Dividir playground.html (90KB) en componentes | 2-3 días | Mantenibilidad |
| M23 | **Auto-verificación** — Ejecutar tests después de writeFile | 1 día | Autonomía nivel 3 |
| M24 | **Retry con backoff** — Para llamadas a LLM y APIs externas | 4h | Resiliencia |

---

## 9. Nivel de Madurez

### Clasificación: **Prototipo Avanzado (Pre-MVP)**

| Dimensión | Nivel | Justificación |
|-----------|-------|---------------|
| **Funcionalidad** | MVP | 20 tools, multi-proveedor, SSE streaming, undo/redo, planificación — funciona |
| **Seguridad** | Prototipo | 7 vulnerabilidades críticas, sin autenticación, CORS abierto |
| **Escalabilidad** | Prototipo | Single-process, estado en memoria, sin multi-tenancy |
| **Observabilidad** | Prototipo | Solo log de acciones en archivo; sin métricas, alertas ni tracing |
| **Testing** | Prototipo | Zero tests automatizados; testrunner.js existe pero no se auto-testea |
| **Documentación** | MVP | AUDITORIA-AGENTE.md existe; PLAN-MEJORAS.md creado; código auto-documentado |
| **UX** | MVP | Frontend completo con 5 tabs, work plan, keep/undo bar, file chips |
| **Resiliencia** | Prototipo | Sin graceful shutdown, sin retry, sin circuit breaker |
| **Despliegue** | Prototipo | `node server.js` directo; sin Docker, sin CI/CD, sin rollback |

### Escala de madurez

```
[████████░░░░░░░░░░░░] ~40% hacia producción

Prototipo          MVP            Pre-prod         Producción
    ▲               ▲                                 
    │               │                                 
    └── Seguridad   └── Funcionalidad                 
        Escalabilidad   UX                            
        Testing         Documentación                 
        Observabilidad                                
        Resiliencia                                   
        Despliegue                                    
```

### Criterios para avanzar a MVP completo:
1. ✅ Resolver las 7 mejoras 🔴 críticas (M1-M7)
2. ✅ Implementar autenticación básica
3. ✅ Agregar tests para módulos core (agent.js, server.js, providers.js)

### Criterios para Pre-producción:
1. ✅ Todo lo anterior
2. ✅ Resolver mejoras 🟡 (M8-M14)
3. ✅ Logging estructurado + métricas básicas
4. ✅ Dockerizar con health checks
5. ✅ CI/CD pipeline con tests + lint

### Criterios para Producción:
1. ✅ Todo lo anterior
2. ✅ Multi-tenancy con aislamiento de estado
3. ✅ Rate limiting + circuit breaker
4. ✅ Embeddings reales para RAG
5. ✅ Monitoreo + alertas (Prometheus/Grafana o equivalente)
6. ✅ Audit logging para compliance
7. ✅ Penetration test

---

## 10. Recomendaciones Finales

### Fase 1 — Seguridad inmediata (1-2 días)

**No desplegar ni compartir la URL hasta completar estos items:**

1. **Path validation en server.js** — Agregar validación `path.relative(workspaceRoot, resolved)` en `/v1/files/read`, `/v1/files/list` y `/v1/config/browse-dir`
2. **CORS restrictivo** — Cambiar `'*'` por `'http://127.0.0.1:3000'`
3. **DOMPurify** — Agregar sanitización antes de `innerHTML` en ambos HTML
4. **Command exact match** — Reemplazar `startsWith()` por comparación exacta o regex anchored
5. **API key middleware** — Requerir header `x-api-key` en todas las rutas POST
6. **deep merge safe** — Filtrar keys peligrosas (`__proto__`, `constructor`)

### Fase 2 — Estabilidad (1 semana)

7. **Permission timeout** a 30 segundos
8. **Graceful shutdown** con `process.on('SIGTERM')`
9. **Rate limiter** básico (Map con timestamps por IP)
10. **Tests unitarios** para agent.js (tool execution), providers.js (request building), sessions.js (CRUD)
11. **CSP headers** en respuestas HTML

### Fase 3 — Calidad de producción (2-4 semanas)

12. **Dockerizar** con `Dockerfile` + `docker-compose.yml`
13. **Embeddings** para RAG (ej: `nomic-embed-text` via Ollama)
14. **Multi-tenancy** — Estado por sesión en lugar de global
15. **Logging JSON** con Winston o pino
16. **Frontend modular** — Separar playground.html en módulos ES
17. **CI/CD** con GitHub Actions (lint + test + build)

### Decisión estratégica clave

El proyecto tiene dos caminos posibles:

| Camino | Descripción | Recomendación |
|--------|-------------|---------------|
| **A — Herramienta personal** | Mantener single-user, local-only, sin multi-tenancy | Aplicar Fase 1 y 2. Suficiente para uso propio seguro. |
| **B — Producto SaaS** | Multi-usuario, cloud, escalable | Aplicar las 3 fases + rediseñar con microservicios, DB, auth OAuth, billing. Esfuerzo: 3-6 meses. |

**Recomendación:** Completar Fase 1 de inmediato (seguridad), Fase 2 antes de mostrar a terceros, y decidir entre camino A o B antes de invertir en Fase 3.

---

## Anexo A — Inventario de archivos

| Archivo | Tamaño | Propósito |
|---------|--------|-----------|
| `agent.js` | 80 KB | Motor principal del agente (20 tools, loop iterativo, prompts, seguridad) |
| `server.js` | 31.9 KB | Servidor HTTP (32 rutas, SSE, undo/redo, archivos estáticos) |
| `playground.html` | 89.9 KB | Frontend completo (5 tabs, work plan, file chips, SSE) |
| `chat.html` | 30.5 KB | Chat simple sin herramientas |
| `scaffold.js` | 9.4 KB | Generador de proyectos (3 templates) |
| `providers.js` | 7.4 KB | Adaptador multi-proveedor LLM |
| `config/default.json` | 5.5 KB | Configuración por defecto (80+ keys) |
| `compaction.js` | 5.3 KB | Compresión de contexto + diff |
| `rag.js` | 4.3 KB | Índice de búsqueda TF-IDF |
| `lib.js` | 4.2 KB | Utilidades (I/O, config, shell) |
| `index.html` | 3.2 KB | Página de inicio |
| `sessions.js` | 2.9 KB | Persistencia de sesiones |
| `testrunner.js` | 2.9 KB | Ejecutor de tests |
| `watcher.js` | 2.7 KB | File watcher para RAG |
| `tokens.js` | 2.5 KB | Estimación y tracking de tokens |
| `memory.js` | 2.3 KB | Store de hechos persistente |

## Anexo B — Límites hardcodeados

| Parámetro | Valor | Ubicación |
|-----------|-------|-----------|
| Compaction threshold | 3000 tokens | config.json |
| Max iterations (default) | 10 | config.json |
| Max iterations (builder) | 16 | config.json |
| Model timeout (local) | 600000 ms (10 min) | config.json |
| Model timeout (cloud) | 90000 ms | agent.js |
| Doom loop threshold | 3 repeticiones | config.json |
| Doom loop abort | 4 repeticiones | config.json |
| RAG max docs | 500 | rag.js |
| RAG max chars/doc | 2000 | rag.js |
| Context docs returned | 3 | config.json |
| Context snippet chars | 350 | config.json |
| URL content limit | 12000 chars (local) | agent.js |
| PDF content limit | 50000 chars | agent.js |
| Memory max facts | 200 | memory.js |
| Undo max levels | 20 | server.js |
| Session messages saved | 20 (últimos) | agent.js |
| File search max results | 50 | agent.js |
| File search depth | 4 niveles | agent.js |
| Test output cap | 8000 chars | testrunner.js |
| SSE keepalive | 5000 ms | server.js |
| Watcher debounce | 2000 ms | watcher.js |
| Web search results | 5 | config.json |
| Planning min task length | 80 chars | agent.js |
| Auto-correct attempts | 1 | config.json |
| Fuzzy file search max | 20 resultados | server.js |

## Anexo C — Resumen de vulnerabilidades de seguridad

| ID | Tipo | OWASP Top 10 | Módulo | Estado |
|----|------|-------------|--------|--------|
| R1 | Path Traversal | A01:2021 Broken Access Control | server.js | 🔴 Abierto |
| R2 | XSS | A03:2021 Injection | playground.html, chat.html | 🔴 Abierto |
| R3 | CORS Misconfiguration | A05:2021 Security Misconfiguration | server.js | 🔴 Abierto |
| R4 | Command Injection | A03:2021 Injection | agent.js | 🔴 Abierto |
| R5 | Shell Injection | A03:2021 Injection | scaffold.js | 🔴 Abierto |
| R6 | Missing Authentication | A07:2021 Auth Failures | server.js | 🔴 Abierto |
| R7 | OS Command Injection | A03:2021 Injection | lib.js | 🔴 Abierto |
| R8 | Infinite Wait | A04:2021 Insecure Design | agent.js | 🟡 Diseño |
| R9 | Sensitive Data Exposure | A02:2021 Cryptographic Failures | config/default.json | 🟡 Abierto |
| R10 | No Rate Limiting | A04:2021 Insecure Design | server.js | 🟡 Abierto |
| R11 | Symlink Traversal | A01:2021 Broken Access Control | rag.js | 🟡 Abierto |
| R12 | URL Injection | A03:2021 Injection | providers.js | 🟡 Abierto |
| R13 | Prototype Pollution | A03:2021 Injection | lib.js | 🟡 Abierto |
| R14 | Path Traversal (sessions) | A01:2021 Broken Access Control | sessions.js | 🟡 Abierto |

---

*Fin de la auditoría. Documento generado mediante análisis exhaustivo de los 23 archivos fuente del proyecto.*
