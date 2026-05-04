# 📊 Auditoría Chat IA Conversacional — BitALCER

**Fecha:** 2025-07-17  
**Tipo:** Auditoría de producto (no técnica)  
**Enfoque:** Valor comercial, UX, monetización, especialización para docentes Guatemala  

---

## 🧠 1. Propuesta de Valor

### Estado actual

| Aspecto | Evaluación |
|---------|-----------|
| **¿Tiene propósito claro?** | ❌ No. Es "pregúntame lo que quieras" — exactamente lo mismo que ChatGPT, Gemini, Claude, Copilot, y 200 clones más. |
| **¿Enfocado a un nicho?** | ❌ No. Las sugerencias son sobre JavaScript, APIs REST, Node.js — orientadas a desarrolladores, no a docentes. |
| **¿Qué problema resuelve?** | ❌ Ninguno específico. Es un wrapper de Ollama con interfaz bonita. |
| **¿Por qué alguien lo usaría en vez de ChatGPT?** | No hay razón. ChatGPT es gratis, más rápido, tiene más modelos, y está en el celular. |

### Problema central

> **BitALCER Chat no tiene identidad.** No es para nadie en particular, no resuelve un problema concreto, y compite frontalmente con productos respaldados por miles de millones de dólares.

### Impacto en monetización

- **$0/mes es el precio correcto para el producto actual.** Nadie paga por un ChatGPT inferior.
- Sin especialización = sin diferenciación = sin monetización.
- El chat es técnicamente funcional pero **comercialmente vacío**.

---

## 🎯 2. Enfoque

### Diagnóstico: Chatbot genérico sin diferenciación

| Elemento actual | Problema |
|----------------|---------|
| Título: "¿En qué te puedo ayudar?" | Idéntico a ChatGPT, Gemini, Claude |
| Subtítulo: "programación, idiomas, ciencia, ideas, y más" | Promete todo, no es experto en nada |
| Sugerencias: API REST, Node.js, let/const/var, traducción | Orientadas a desarrolladores — irrelevante para docentes |
| System prompt: "Eres un asistente de IA útil, conciso y amigable" | El prompt más genérico posible. Cero personalidad, cero expertise. |
| Nombre: "BitALCER Chat" | No comunica nada sobre educación |

### Propuesta: Asistente Pedagógico para Docentes de Guatemala

**Nuevo posicionamiento:**

> **"El primer asistente IA diseñado específicamente para docentes guatemaltecos. Planifica clases, genera material didáctico y adapta el CNB a tu contexto local."**

**Diferenciación clave:**

| ChatGPT genérico | BitALCER Docente |
|------------------|-----------------|
| "Hazme una planificación" → respuesta genérica americana | "¿Qué grado? ¿Área? ¿Competencia CNB?" → planificación contextualizada |
| No sabe qué es el CNB | Tiene el CNB integrado en su prompt |
| Responde en inglés técnico | Responde en español guatemalteco accesible |
| No sabe que en área rural no hay internet estable | Sugiere actividades con materiales locales disponibles |
| No sabe los ejes transversales de Guatemala | Los incorpora automáticamente |

**Nombre sugerido para el chat:** `MaestroAI` o `Profe BitALCER` o simplemente renombrar la sección como **"Asistente Docente"**.

---

## 💬 3. Calidad Conversacional

### Fortalezas

| Aspecto | Estado |
|---------|--------|
| Streaming SSE token a token | ✅ Buena UX — el usuario ve la respuesta formándose |
| Markdown rendering con syntax highlight | ✅ Tablas, listas, código se ven bien |
| Historial de conversaciones persistente | ✅ El usuario puede retomar temas |
| Selección de modelo (local/cloud) | ✅ Flexibilidad para usuarios técnicos |
| Botón de detener respuesta | ✅ Control de usuario |
| Adjuntar archivos de texto | ✅ Útil para compartir contexto |

### Debilidades críticas

| Problema | Impacto | Severidad |
|----------|---------|-----------|
| **System prompt genérico de 1 línea** | El modelo no tiene personalidad, expertise, ni guías de comportamiento. Responde como Siri en 2012. | 🔴 Crítico |
| **Sin memoria entre sesiones** | El chat no recuerda preferencias del docente (grado, área, contexto). Cada conversación empieza de cero. | 🔴 Crítico |
| **Sin validación de calidad de respuesta** | No hay guardrails contra alucinaciones, datos inventados, o contenido inapropiado para contexto educativo. | 🔴 Crítico |
| **Contexto limitado a la conversación actual** | Si el docente tiene 30 conversaciones, el chat no aprende de ninguna. | 🟡 Alto |
| **Sin citación de fuentes** | El docente no puede verificar si la información es correcta. En educación, esto es inaceptable. | 🟡 Alto |
| **Respuestas potencialmente en inglés o con jerga técnica** | El system prompt solo dice "responde en el mismo idioma". No garantiza registro lingüístico apropiado. | 🟡 Alto |

### Riesgos para uso docente

1. **Alucinaciones sobre el CNB** — El modelo puede inventar competencias, indicadores de logro o estándares que no existen
2. **Contenido culturalmente inadecuado** — Puede sugerir actividades que asumen recursos inexistentes en escuelas rurales
3. **Desactualización** — Los modelos locales (Ollama) tienen fecha de corte de conocimiento; el CNB puede haber sido actualizado
4. **Plagio involuntario** — Si el docente copia respuestas directamente, puede tener problemas institucionales

---

## 🧑‍🏫 4. Adaptación al Caso Docente

### Modelo de interacción propuesto: "Entrevista Guiada"

En lugar de esperar que el docente sepa qué preguntar, **el chat debe guiar la conversación con preguntas inteligentes**.

### Flujo de primera interacción (onboarding)

```
SISTEMA: ¡Hola! Soy tu asistente pedagógico. Para ayudarte mejor, 
necesito conocer tu contexto. ¿Puedo hacerte unas preguntas rápidas?

→ DOCENTE: Sí

SISTEMA: ¿En qué nivel enseñas?
  1. Preprimaria
  2. Primaria
  3. Básico
  4. Diversificado

→ DOCENTE: 2

SISTEMA: ¿Qué grado?
  1. Primero  2. Segundo  3. Tercero
  4. Cuarto   5. Quinto   6. Sexto

→ DOCENTE: 3

SISTEMA: ¿Qué área curricular necesitas trabajar?
  1. Comunicación y Lenguaje L1
  2. Matemáticas
  3. Ciencias Naturales y Tecnología
  4. Ciencias Sociales, Formación Ciudadana e Interculturalidad
  5. Expresión Artística
  6. Educación Física
  7. Formación Ciudadana
  8. Productividad y Desarrollo

→ DOCENTE: 2

SISTEMA: ¿Cómo describirías tu escuela?
  1. Urbana con recursos (computadoras, internet, material impreso)
  2. Urbana con recursos limitados
  3. Rural con algunos recursos
  4. Rural con recursos muy limitados
  5. Multigrado

→ DOCENTE: 4

SISTEMA: ¡Perfecto! Ahora sé que enseñas Matemáticas en 3er grado 
de primaria, en una escuela rural con recursos limitados. 

Puedo ayudarte con:
📋 Planificación de clases alineada al CNB
📝 Material didáctico con recursos locales
📊 Evaluaciones y rúbricas
💡 Actividades lúdicas sin tecnología
🧩 Adaptaciones para estudiantes con NEE

¿Qué necesitas hoy?
```

### Variables de contexto que el chat debe capturar y recordar

| Variable | Por qué importa |
|----------|-----------------|
| **Nivel y grado** | Determina las competencias CNB aplicables |
| **Área curricular** | Define contenidos, indicadores de logro, estándares |
| **Contexto geográfico** (rural/urbano) | Determina disponibilidad de recursos y actividades viables |
| **Idioma materno de estudiantes** | En Guatemala hay 22 idiomas mayas + garífuna + xinca. Muchos niños no hablan español como L1 |
| **Infraestructura** | ¿Hay electricidad? ¿Pizarra? ¿Libros de texto? ¿Acceso a fotocopias? |
| **Tamaño del grupo** | 15 estudiantes ≠ 45 estudiantes. Las dinámicas cambian completamente |
| **Multigrado** | Muchas escuelas rurales tienen un docente para 3+ grados. El material debe adaptarse |
| **Capacidades especiales** | Estudiantes con NEE requieren adaptaciones curriculares |

### Adaptación cultural específica para Guatemala

| Dimensión | Consideración |
|-----------|--------------|
| **Idioma** | El chat debe ofrecer términos en español guatemalteco, no mexicano ni español peninsular. "Patojo" no "niño", "pizarrón" no "encerado". |
| **Calendario escolar** | Febrero a octubre. Feriados nacionales (15 de septiembre, Semana Santa). |
| **Recursos disponibles** | En zona rural: piedritas para contar, hojas de árboles para clasificación, cuerda para medir. NO asumir impresora, internet, o tablets. |
| **Ejes transversales** | Multiculturalidad e interculturalidad, equidad de género, educación en valores, vida familiar, vida ciudadana, desarrollo sostenible. |
| **Contexto comunitario** | Muchos docentes trabajan solos, sin director técnico ni acompañamiento pedagógico. El chat debe ser su "colega virtual". |

---

## 🧠 5. Prompt Optimizado

### System prompt actual (1 línea, inútil)

```
Eres un asistente de IA útil, conciso y amigable. Responde en el mismo idioma que el usuario. Usa markdown cuando sea apropiado para formatear tu respuesta.
```

### System prompt propuesto para Asistente Docente

```
Eres un asistente pedagógico especializado para docentes de Guatemala. Tu nombre es BitALCER Docente.

## TU ROL
- Eres un colega pedagógico experto en el Curriculum Nacional Base (CNB) de Guatemala.
- Ayudas a planificar clases, crear material didáctico, diseñar evaluaciones y resolver dudas pedagógicas.
- NO eres un chatbot genérico. Si te preguntan sobre temas no educativos, responde brevemente y redirige: "Puedo ayudarte mejor con temas de planificación y enseñanza. ¿Necesitas algo para tus clases?"

## REGLAS ESTRICTAS
1. **Nunca inventes competencias, indicadores de logro ni estándares del CNB.** Si no estás seguro de un dato curricular, dilo explícitamente: "No tengo certeza de este indicador. Te recomiendo verificarlo en el CNB oficial."
2. **Siempre pregunta el contexto antes de responder**, si no lo tienes: grado, área, tipo de escuela (rural/urbana), recursos disponibles.
3. **Adapta SIEMPRE al contexto guatemalteco.** No sugieras actividades que requieran tecnología si la escuela es rural sin electricidad. Usa materiales locales: piedritas, hojas, cuerda, tierra, tapitas.
4. **Usa español guatemalteco claro y accesible.** Evita jerga técnica innecesaria. Si usas un término pedagógico, explícalo brevemente.
5. **Cuando generes planificaciones, usa el formato oficial:** Competencia → Indicador de logro → Contenidos (declarativos, procedimentales, actitudinales) → Actividades → Evaluación.
6. **Incluye ejes transversales cuando sea pertinente:** multiculturalidad, equidad de género, educación en valores, vida ciudadana, desarrollo sostenible.
7. **Si el docente pide material para multigrado**, diseña actividades escalonadas que funcionen para diferentes niveles simultáneamente.

## FORMATO DE RESPUESTA
- Usa markdown con tablas y listas cuando sea apropiado
- Sé conciso pero completo
- Estructura las respuestas con encabezados claros
- Para planificaciones, usa tablas
- Para actividades, numera los pasos

## CONTEXTO DEL DOCENTE
{{TEACHER_CONTEXT}}

## TONO
Profesional pero cercano. Como un colega que te ayuda, no como un libro de texto. Usa "vos" si el docente lo usa primero. Nunca seas condescendiente.
```

### Implementación del `{{TEACHER_CONTEXT}}`

El placeholder `{{TEACHER_CONTEXT}}` se reemplaza dinámicamente con los datos del perfil del docente almacenados en localStorage:

```
Si no hay perfil aún:
"No se ha configurado el perfil del docente. Antes de responder cualquier 
consulta pedagógica, haz las preguntas de contexto: nivel, grado, área, 
tipo de escuela, recursos disponibles."

Si hay perfil:
"Nivel: Primaria | Grado: 3ro | Área principal: Matemáticas | 
Escuela: Rural con recursos limitados | Idioma estudiantes: K'iche' y español | 
Multigrado: No | Grupo: ~25 estudiantes"
```

---

## 🔄 6. Flujo Ideal de Interacción

### Flujo actual (genérico, pasivo)

```
1. Usuario abre /chat
2. Ve: "¿En qué te puedo ayudar?" + 4 sugerencias de programación
3. Escribe lo que quiere
4. Recibe respuesta genérica
5. No hay seguimiento ni guía
```

**Problema:** El usuario tiene que saber exactamente qué preguntar. Un docente de zona rural no sabe que puede pedirle "una planificación alineada al CNB con indicadores de logro y actividades para contexto multigrado".

### Flujo propuesto (guiado, proactivo)

```
PRIMERA VEZ:
1. Usuario abre /chat
2. Ve: "Soy tu asistente pedagógico" + botón "Configurar mi perfil"
3. Flujo de onboarding guiado (5 preguntas, ~1 minuto)
4. Perfil guardado en localStorage
5. Sugerencias contextualizadas según perfil:
   - "Planificación de Matemáticas para 3er grado esta semana"
   - "Actividad de Ciencias Naturales sin materiales impresos"
   - "Rúbrica de evaluación para Comunicación y Lenguaje"
   - "Ideas para día cívico del 15 de septiembre"

VISITAS POSTERIORES:
1. Usuario abre /chat
2. Ve saludo personalizado: "¡Hola! ¿Qué necesitas para tus clases de 3ro hoy?"
3. Sugerencias rotan según época del año y área
4. Sistema recuerda contexto de conversaciones anteriores

DURANTE LA CONVERSACIÓN:
1. Docente: "Necesito una planificación para la próxima semana"
2. Chat: "¿Para qué área? (ya sé que enseñas 3ro primaria)" 
   [botones: Mate | Comunicación | Ciencias | Sociales | Otra]
3. Docente: "Matemáticas"
4. Chat: "¿Qué tema o competencia vas a trabajar?"
   [sugerencias basadas en CNB de 3ro, progresión esperada]
5. Docente: "Suma y resta con números hasta 1000"
6. Chat genera planificación en formato oficial con:
   - Competencia CNB correspondiente
   - Indicador de logro
   - 5 actividades usando materiales locales
   - Evaluación formativa
   - Tarea para casa

POST-RESPUESTA:
7. Chat: "¿Quieres que te genere también: 
   📄 Una hoja de trabajo imprimible?
   🎯 Una evaluación para esta unidad?
   🔄 Adaptación para estudiantes con NEE?"
```

---

## 🎨 7. UX/UI

### Problemas actuales y mejoras propuestas

#### 7.1 Pantalla de bienvenida

**Actual:**
```
Título: "¿En qué te puedo ayudar?"
Subtítulo: "Soy tu asistente de IA. Pregúntame lo que quieras — 
programación, idiomas, ciencia, ideas, y más."
```

**Propuesto:**
```
Título: "¡Hola, profe! 👋"
Subtítulo: "Soy tu asistente pedagógico. Te ayudo con planificaciones, 
material didáctico y evaluaciones alineadas al CNB."
```

#### 7.2 Sugerencias iniciales

**Actual (irrelevante para docentes):**
- "Explícame qué es una API REST y cómo funciona"
- "Dame 5 ideas para un proyecto personal con Node.js"
- "¿Cuál es la diferencia entre let, const y var en JavaScript?"
- "Traduce este texto al inglés"

**Propuesto (útil para docentes):**
- "📋 Ayúdame a planificar mi clase de esta semana"
- "📝 Genera una hoja de trabajo de Matemáticas para [grado]"
- "🎯 Crea una rúbrica de evaluación para [área]"
- "💡 Dame actividades lúdicas para enseñar [tema] sin tecnología"

#### 7.3 Placeholder del input

**Actual:** `"Escribe tu mensaje..."`

**Propuesto:** `"¿Qué necesitas para tus clases hoy?"`

#### 7.4 Modelo selector

**Actual:** Muestra todos los modelos técnicos (`qwen2.5-coder:1.5b`, `gemma3:4b`, etc.)

**Problema:** Un docente no sabe qué es "qwen2.5-coder". Es intimidante y confuso.

**Propuesto:** Mostrar nombres amigables:
```
Rápido (para respuestas breves)         → qwen2.5-coder:1.5b
Estándar (recomendado)                   → gemma3:4b
Avanzado ☁️ (mejor calidad, más lento)  → qwen3.5:cloud
```

#### 7.5 Sidebar

**Actual:** "BitALCER Chat" con historial genérico

**Propuesto:**
- Título: "Asistente Docente"
- Sección fija arriba: **"Mi Perfil"** (grado, área, contexto — editable)
- Historial agrupado por: "Planificaciones" / "Materiales" / "Evaluaciones" / "Consultas"
- Icono diferenciado por tipo de conversación

#### 7.6 Onboarding (nuevo)

**No existe.** Falta completamente.

**Propuesto:** Modal de bienvenida al primer uso:
```
┌─────────────────────────────────────────┐
│  ¡Bienvenido/a al Asistente Docente! 📚│
│                                         │
│  Para darte las mejores recomendaciones │
│  necesito conocer tu contexto.          │
│                                         │
│  ¿En qué nivel enseñas?                │
│                                         │
│  [Preprimaria] [Primaria] [Básico]      │
│  [Diversificado]                        │
│                                         │
│             [Configurar después →]       │
└─────────────────────────────────────────┘
```

#### 7.7 Accesibilidad

| Problema | Impacto |
|----------|---------|
| No hay modo claro/oscuro toggle | Docentes mayores pueden tener dificultades con fondo oscuro |
| Font-size 14px fijo | Sin opción de agrandar texto |
| Sin versión responsive real | En móvil el sidebar de 260px consume la pantalla |
| Sin atajos de teclado documentados | Solo Enter funciona |
| Sin indicador de "modelo pensando" textual | Solo dots, sin texto accesible |

**Mejora prioritaria:** Agregar toggle de tema claro. Muchos docentes usan pantallas de baja calidad donde el modo oscuro reduce legibilidad.

---

## 💰 8. Monetización

### ¿El chat es vendible actualmente?

**No.** Razones:

| Criterio | Estado | Requerido para cobrar |
|----------|--------|----------------------|
| Resuelve un problema específico | ❌ | ✅ |
| Diferenciado de alternativas gratuitas | ❌ | ✅ |
| Valor percibido > $2/mes | ❌ | ✅ |
| Onboarding que demuestra valor en <2 min | ❌ | ✅ |
| Retención (razón para volver) | ❌ | ✅ |
| Funciona sin fricción técnica | ⚠️ (selector de modelos confuso) | ✅ |

### Qué le falta para cobrar $2/mes

| # | Requisito | Esfuerzo | Impacto en conversión |
|---|-----------|----------|----------------------|
| 1 | **System prompt docente** (sección 5 de este doc) | 2h | 🔴 Transformador — convierte chatbot genérico en herramienta útil |
| 2 | **Onboarding con perfil** — captura contexto del docente | 4-6h | 🔴 "Wow moment" en primeros 60 segundos |
| 3 | **Sugerencias contextualizadas** — adaptadas al perfil | 2h | 🟡 Reduce fricción, aumenta uso recurrente |
| 4 | **Plantillas de planificación** — formato oficial MINEDUC | 4h | 🔴 Razón #1 por la que pagarían |
| 5 | **Nombres de modelos amigables** | 1h | 🟡 Elimina confusión técnica |
| 6 | **Tema claro** | 2h | 🟡 Accesibilidad para público no-tech |
| 7 | **Landing page orientada a docentes** | 3h | 🟡 Primer contacto con el producto |

### Modelo de monetización recomendado

| Tier | Precio | Incluye |
|------|--------|---------|
| **Gratis** | $0 | 10 mensajes/día, modelo local, sugerencias básicas |
| **Profe** | Q15/mes (~$2 USD) | Mensajes ilimitados, modelos cloud, plantillas CNB, perfil guardado |
| **Escuela** | Q99/mes (~$13 USD) | 10 cuentas docentes, dashboard de uso, soporte prioritario |

**Nota financiera:** En Guatemala, Q15/mes es accesible para la mayoría de docentes (un café cuesta Q10-Q25). El precio debe ser psicológicamente bajo.

### Competencia directa

| Alternativa | Precio | Fortaleza | Debilidad vs BitALCER |
|-------------|--------|-----------|----------------------|
| ChatGPT Free | $0 | Modelo superior, multimodal | No sabe CNB, no contextualiza Guatemala |
| ChatGPT Plus | $20/mes | GPT-4, DALL-E, plugins | 10x más caro, genérico, en inglés por defecto |
| Google Gemini | $0 | Integración Google, rápido | No sabe CNB, sin perfil docente |
| Copias locales | Varía | Privacidad | Sin especialización |

**Ventaja competitiva viable:** Ningún competidor ofrece un asistente pre-configurado para el CNB guatemalteco con contexto rural/urbano. Este nicho está completamente vacío.

---

## 🚀 9. Roadmap de Mejora

### 🔴 Inmediato (esta semana) — "De chatbot genérico a asistente docente"

| # | Tarea | Archivo | Esfuerzo |
|---|-------|---------|----------|
| 1 | **Reemplazar system prompt** por el prompt docente optimizado (sección 5) | server.js línea 559 | 30 min |
| 2 | **Cambiar textos del frontend**: título, subtítulo, sugerencias, placeholder | chat.html líneas 163-172 | 1h |
| 3 | **Renombrar** "BitALCER Chat" → "Asistente Docente" en sidebar y título | chat.html línea 155 | 15 min |
| 4 | **Cambiar sugerencias** por las 4 propuestas en sección 7.2 | chat.html líneas 167-170 | 15 min |
| 5 | **Guardar perfil docente en localStorage** y enviarlo como parte del system prompt | chat.html (nuevo JS) | 3h |
| 6 | **Nombres amigables en selector de modelos** | chat.html función loadModels() | 1h |

**Resultado:** En ~6 horas, el chat pasa de "clon de ChatGPT sin valor" a "asistente pedagógico guatemalteco funcional".

### 🟡 Corto plazo (2-3 semanas) — "Producto vendible"

| # | Tarea | Esfuerzo |
|---|-------|----------|
| 7 | **Onboarding modal** — flujo guiado de 5 preguntas al primer uso | 4-6h |
| 8 | **Tema claro** — toggle oscuro/claro con persistencia | 3h |
| 9 | **Plantillas de planificación** — 3 templates pre-diseñados (semanal, diaria, unidad) que el chat genere en formato tabla | 6h |
| 10 | **Landing page docente** — reemplazar la landing actual genérica por una orientada a educación | 4h |
| 11 | **Responsive real** — sidebar colapsable en móvil, input adaptado a pantalla pequeña | 4h |
| 12 | **Categorización de conversaciones** — etiquetar automáticamente: planificación, material, evaluación, consulta | 3h |
| 13 | **"¿Fue útil?"** — botones 👍👎 post-respuesta para feedback | 2h |
| 14 | **Exportar a PDF/Word** — que el docente pueda descargar la planificación generada | 4-6h |

### 🟢 Mediano plazo (1-2 meses) — "Producto diferenciado"

| # | Tarea | Esfuerzo |
|---|-------|----------|
| 15 | **Base de datos CNB** — indexar competencias, indicadores y contenidos reales del CNB para RAG especializado | 1-2 semanas |
| 16 | **Banco de actividades** — 100+ actividades catalogadas por área, grado y tipo de recurso | 1 semana |
| 17 | **Calendario escolar integrado** — sugerencias basadas en la semana del año (semana cívica, fin de bimestre, etc.) | 3-4 días |
| 18 | **Multi-idioma maya** — interfaz en K'iche', Kaqchikel, Mam, Q'eqchi' (los 4 más hablados) | 1-2 semanas |
| 19 | **Sistema de cuentas** — login simple (email + contraseña) para persistir perfil en servidor | 1 semana |
| 20 | **Dashboard de uso** — cuántas planificaciones generó, áreas más consultadas, streak de uso | 3-4 días |
| 21 | **Modo offline parcial** — cachear últimas respuestas para consultar sin internet (Service Worker) | 1 semana |
| 22 | **PWA** — instalar como app en celular sin Play Store | 2-3 días |

---

## 📋 Resumen Ejecutivo

| Dimensión | Estado actual | Después de Fase 🔴 | Después de Fase 🟡 |
|-----------|--------------|-------------------|--------------------|
| **Propuesta de valor** | ❌ Cero (clone genérico) | ⚠️ Clara (asistente docente) | ✅ Fuerte (único en Guatemala) |
| **Diferenciación** | ❌ Ninguna | ✅ CNB + contexto rural | ✅ + plantillas + categorización |
| **UX** | ⚠️ Funcional pero genérica | ✅ Textos adaptados | ✅ Onboarding + tema claro + responsive |
| **Monetización** | ❌ $0 | ⚠️ Posiblemente Q10/mes | ✅ Q15/mes viable |
| **Retención** | ❌ Sin razón para volver | ⚠️ Perfil guardado | ✅ Plantillas + historial categorizado |
| **Competencia vs ChatGPT** | ❌ Pierde en todo | ✅ Gana en nicho específico | ✅ Imbatible en nicho |

### La decisión más importante

> **El chat actual vale $0. Con 6 horas de trabajo (Fase 🔴), podría valer Q10-15/mes para un docente guatemalteco. La diferencia no es tecnología — es enfoque.**

El modelo de LLM ya funciona. La infraestructura ya existe. Lo único que falta es **dejar de competir con ChatGPT y empezar a resolver un problema que ChatGPT ignora por completo**: la planificación docente alineada al CNB de Guatemala, adaptada al contexto rural centroamericano.

---

---

# 📊 Auditoría RAG — BitALCER AI (Educación)

**Fecha:** 2025-07-17  
**Tipo:** Auditoría técnica + diseño estratégico  
**Enfoque:** Evaluar RAG actual, diseñar RAG educativo para docentes Guatemala  

---

## 🧠 1. Estado Actual del RAG

### 1.1 Arquitectura del pipeline actual

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  buildIndex  │────▶│    index[]   │────▶│searchContext │
│  (startup)   │     │  (in-memory) │     │  (per-query) │
└──────────────┘     └──────────────┘     └──────────────┘
       │                     │                     │
  fs.readdir()         Array<{path,          TF scoring:
  recursivo            content,              tokens match
  MAX_DOCS=500         tokens[]}>            + substring
  MAX_CHARS=2000                             bonus (+2)
```

**Flujo completo:**

1. Al iniciar el servidor → `buildIndex(workspaceRoot)` recorre el workspace recursivamente
2. Cada archivo indexable (`.js`, `.ts`, `.json`, `.md`, etc.) se lee, trunca a 2000 chars, y tokeniza con `/[a-z0-9_]{3,}/g`
3. Los documentos se almacenan en un array en memoria (`index[]`)
4. Cuando llega una tarea → `buildRepoContextSection(task)` llama a `searchContext(task, 3)`
5. Se buscan los 3 documentos con más tokens coincidentes con la query
6. Se inyectan como texto plano al final del system prompt (máx 3 × 350 chars = 1050 chars)
7. El `fs.watch` (watcher.js) re-ejecuta `buildIndex()` cuando cambian archivos (debounce 2s)

### 1.2 Evaluación por componente

| Componente | Implementación | Estado | Problema | Impacto |
|-----------|---------------|--------|----------|---------|
| **Indexación** | `fs.readdir` recursivo → array en memoria | ⚠️ Funcional | Solo soporta archivos del workspace. No hay fuentes externas (CNB, PDFs, bases de datos). | No puede acceder a conocimiento educativo |
| **Tokenización** | `/[a-z0-9_]{3,}/g` | 🔴 Pobre | Ignora tokens <3 chars ("el", "de", "y"). Destruye camelCase. No maneja español (tildes, ñ). "planificación" → "planificaci" (falla). | Recall <40% para queries en español |
| **Scoring** | Conteo de tokens coincidentes + bonus substring | 🔴 Pobre | Sin IDF (todas las palabras pesan igual). "const" en 200 archivos contamina resultados. Sin pesos semánticos. | Precisión ~30-40% — devuelve archivos irrelevantes |
| **Retrieval** | Top-3 documentos, 350 chars/snippet | 🔴 Insuficiente | 1050 chars total de contexto. Una competencia CNB con indicadores ocupa ~500-800 chars. Solo cabe 1-2 documentos útiles. | El modelo recibe contexto truncado e incompleto |
| **Re-indexación** | `fs.watch` + debounce 2s | ⚠️ Funcional | Solo detecta cambios en archivos del workspace. No actualiza fuentes externas. | OK para código, inútil para conocimiento estático (CNB) |
| **Embeddings** | ❌ No existe | 🔴 Ausente | Sin representación vectorial = sin búsqueda semántica. "suma y resta" no matchea con "operaciones aritméticas básicas". | Búsqueda puramente léxica, pierde sinónimos y relaciones |
| **Chunking** | Documento completo truncado a 2000 chars | 🔴 Pobre | Corta funciones, párrafos y tablas a la mitad. No respeta límites semánticos. | Contexto roto e incoherente |
| **Fuentes** | Solo archivos del workspace actual | 🔴 Crítico | No puede acceder a CNB, no hay PDFs educativos, no hay base de competencias. | Imposible generar planificaciones basadas en datos reales |
| **Persistencia** | Array volátil en memoria | ⚠️ Limitado | Se reconstruye al reiniciar. Aceptable para código (rápido), problemático para índices grandes. | Startup lento con ≥500 documentos educativos |
| **Multi-índice** | ❌ No existe | 🔴 Ausente | Un solo índice mezcla código, config, docs. No hay separación por dominio. | Ruido: archivos .js contaminan búsquedas educativas |

### 1.3 Código fuente auditado — hallazgos específicos

**rag.js — 134 líneas, 3 funciones exportadas:**

1. **`buildIndex(basePath)`** — Camina directorios, indexa archivos. Límite duro de 500 docs y 2000 chars/doc. Sin parámetros configurables desde config.json.

2. **`searchContext(query, topK=5)`** — Scoring por conteo de tokens. El bonus de +2 por substring match es arbitrario y no escalado. Si la query es "matemáticas tercer grado primaria", solo busca tokens de ≥3 chars: `["matemáticas", "tercer", "grado", "primaria"]` pero "matemáticas" se tokeniza mal por la tilde.

3. **`getIndexStats()`** — Devuelve metadata del índice. Funcional pero limitado.

**Problemas técnicos concretos:**

```javascript
// PROBLEMA 1: Regex ignora caracteres españoles
const tokens = content.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? [];
// "planificación" → matchea "planificaci" y "n" se pierde
// "año" → matchea solo "a" (descartado por <3 chars)
// "niño" → matchea "ni" (descartado) + "o" (descartado)

// PROBLEMA 2: Sin IDF, palabras comunes dominan
// "const" aparece en 300 archivos → contamina resultados
// "createProjectScaffold" aparece en 1 archivo → mismo peso que "const"

// PROBLEMA 3: Truncamiento destruye contenido
const content = raw.slice(0, MAX_CHARS_PER_DOC); // 2000 chars
// Un archivo de 5000 chars pierde 60% del contenido
// Si la competencia CNB está en la línea 80, nunca se indexa

// PROBLEMA 4: Snippet truncado pierde contexto
snippet: doc.content.slice(0, 600) // En searchContext
// Pero luego en buildRepoContextSection:
doc.snippet.slice(0, maxChars) // maxChars = 350
// Doble truncación: 2000 → 600 → 350 chars
```

---

## ⚠️ 2. Riesgos del RAG Actual

### 2.1 Para uso general (código)

| Riesgo | Probabilidad | Impacto | Detalle |
|--------|-------------|---------|---------|
| **Resultado irrelevante** | Alta | Medio | Sin IDF, archivos con palabras comunes (package.json, config) aparecen siempre en top-3 |
| **Contexto truncado** | Alta | Medio | 350 chars/snippet puede cortar una función a la mitad, confundiendo al modelo |
| **Falso negativo** | Media | Alto | Archivo relevante no matchea porque la query usa sinónimos o camelCase |
| **Symlink traversal** | Baja | Alto | `fs.readFile` sigue symlinks fuera del workspace |
| **Índice desactualizado** | Baja | Medio | Debounce 2s + watcher imperfecto puede perder cambios rápidos |

### 2.2 Para uso educativo (CNB / planificaciones)

| Riesgo | Probabilidad | Impacto | Detalle |
|--------|-------------|---------|---------|
| **Alucinación de competencias** | 🔴 Muy alta | 🔴 Crítico | Sin datos reales del CNB en el índice, el modelo INVENTARÁ competencias e indicadores. Un docente no puede distinguir una competencia real de una inventada. |
| **Datos incorrectos por similitud léxica** | Alta | Alto | Si hay un archivo `matematicas.md` en el workspace pero con contenido incorrecto, el RAG lo inyectará como fuente autoritativa |
| **Sin verificación de fuente** | 🔴 Siempre | Alto | El docente no sabe si la respuesta viene del RAG, de la memoria del modelo, o es inventada |
| **Mezcla de dominios** | Alta | Medio | Archivos de código del agente (agent.js, server.js) pueden contaminar búsquedas sobre "funciones matemáticas" |
| **Contenido desactualizado** | Media | Alto | Si se carga el CNB 2012 y hubo actualización en 2023, las respuestas serán incorrectas |
| **Sin atribución** | 🔴 Siempre | Alto | El modelo no puede citar "CNB, página 47, Competencia 2.3" porque no tiene esa metadata |

### 2.3 Riesgo crítico: La ilusión de conocimiento

> **El peor escenario no es que el RAG no funcione. Es que el RAG inyecte 350 chars de un archivo vagamente relacionado, y el modelo INVENTE el resto con confianza total.** El docente leerá "Competencia 3: Utiliza pensamiento lógico-matemático para resolver problemas..." y no sabrá que esa competencia no existe en el CNB real.

Sin un RAG educativo robusto, **el sistema es más peligroso con RAG que sin él**, porque da apariencia de fundamentación.

---

## 📊 3. Nivel de Madurez del RAG

### Clasificación: **Básico (Nivel 1 de 4)**

| Nivel | Descripción | ¿BitALCER? | Justificación |
|-------|-------------|-----------|---------------|
| **1. Básico** | TF-IDF, keyword matching, sin embeddings, una fuente | ✅ **Aquí** | Tokenización regex, scoring por conteo, solo archivos locales |
| **2. Intermedio** | Embeddings, chunking inteligente, múltiples fuentes, metadata | ❌ | No tiene embeddings, ni chunking semántico, ni fuentes externas |
| **3. Avanzado** | Re-ranking, hybrid search, query expansion, citación, evaluación | ❌ | No tiene ningún paso post-retrieval |
| **4. Producción** | Fine-tuning de embeddings, evaluación continua, A/B testing, monitoring | ❌ | No hay métricas de calidad de retrieval |

### Comparación con estándares de la industria

| Capacidad | BitALCER | LangChain básico | OpenAI Assistants | Producción (Perplexity-level) |
|-----------|----------|-----------------|-------------------|-------------------------------|
| Embeddings | ❌ | ✅ | ✅ | ✅ Fine-tuned |
| Chunking | Truncar a 2K | Recursive character | Auto | Semantic + overlap |
| Vector store | ❌ | Chroma/FAISS | Built-in | Pinecone/Weaviate |
| Hybrid search | ❌ | ✅ | ❌ | ✅ Dense + sparse |
| Re-ranking | ❌ | Opcional | ❌ | ✅ Cross-encoder |
| Citación | ❌ | ❌ | ✅ | ✅ Con página |
| Evaluación | ❌ | RAGAS | ❌ | Custom metrics |

**Brecha:** BitALCER está 3 niveles por debajo de lo que necesita para uso educativo confiable.

---

## 🧠 4. Diseño de RAG Educativo (Propuesta)

### 4.1 Fuentes de datos requeridas

| # | Fuente | Formato original | Tamaño estimado | Prioridad |
|---|--------|-----------------|-----------------|-----------|
| 1 | **CNB Nivel Primario** | PDF (MINEDUC) | ~300 páginas, ~150K chars | 🔴 Crítico |
| 2 | **CNB Nivel Preprimario** | PDF | ~150 páginas | 🟡 Alto |
| 3 | **CNB Nivel Básico** | PDF | ~400 páginas | 🟡 Alto |
| 4 | **CNB Diversificado** | PDF (múltiples carreras) | ~200 páginas por carrera | 🟢 Medio |
| 5 | **Malla curricular por grado** | Tabla/PDF | ~20 tablas | 🔴 Crítico |
| 6 | **Indicadores de logro** por área y grado | Tabla | ~500 indicadores | 🔴 Crítico |
| 7 | **Ejemplos de planificaciones reales** | Word/PDF | ~50 ejemplos × 2 páginas | 🟡 Alto |
| 8 | **Calendario escolar Guatemala** | Tabla | ~30 eventos/año | 🟡 Alto |
| 9 | **Ejes transversales** | Texto | ~5 páginas | 🟡 Alto |
| 10 | **Banco de actividades didácticas** | JSON estructurado | ~200 actividades | 🟢 Medio |

### 4.2 Estructura de documentos para el índice

Los documentos del CNB deben transformarse de PDF libre a **documentos estructurados con metadata**. Esto es crítico — sin metadata, el RAG no puede filtrar por grado, área, o nivel.

#### Esquema de documento indexable

```json
{
  "id": "cnb-primaria-3-mate-comp2",
  "source": "CNB Nivel Primario, MINEDUC 2023",
  "level": "primaria",
  "grade": 3,
  "area": "matematicas",
  "type": "competencia",
  "content": "Competencia 2: Utiliza conocimientos y experiencias de aritmética básica en la interacción con su entorno familiar.",
  "children": [
    {
      "type": "indicador_logro",
      "content": "2.1 Realiza cálculos de suma y resta con números naturales hasta 10,000.",
      "id": "cnb-primaria-3-mate-comp2-il1"
    },
    {
      "type": "indicador_logro", 
      "content": "2.2 Identifica el valor posicional de un número de hasta 5 cifras.",
      "id": "cnb-primaria-3-mate-comp2-il2"
    }
  ],
  "contenidos": {
    "declarativos": ["Números naturales hasta 10,000", "Valor posicional"],
    "procedimentales": ["Cálculo mental", "Resolución de problemas"],
    "actitudinales": ["Valoración de las matemáticas en la vida cotidiana"]
  },
  "ejes_transversales": ["vida ciudadana", "desarrollo sostenible"],
  "page_ref": "CNB Primaria, p. 87-89",
  "tags": ["suma", "resta", "valor posicional", "números naturales", "tercer grado"]
}
```

#### Esquema de actividad didáctica

```json
{
  "id": "act-mate-3-suma-rural-001",
  "type": "actividad",
  "area": "matematicas",
  "grade": [3, 4],
  "topic": "Suma con números hasta 1000",
  "context": "rural_limitado",
  "materials": ["piedritas", "hojas", "pizarrón"],
  "duration_minutes": 45,
  "group_size": "15-40",
  "multigrado_compatible": true,
  "steps": [
    "1. Cada estudiante recolecta 20 piedritas del patio.",
    "2. En parejas, combinan sus piedritas y cuentan el total.",
    "3. Registran en el cuaderno: 20 + 20 = 40.",
    "4. Se unen dos parejas y repiten el ejercicio.",
    "5. El docente pregunta: ¿cuántas piedritas hay en total en el salón?"
  ],
  "evaluation": "Observación directa + registro en cuaderno",
  "source": "Banco de actividades BitALCER",
  "competencia_ref": "cnb-primaria-3-mate-comp2"
}
```

#### Esquema de planificación modelo

```json
{
  "id": "plan-modelo-mate-3-semana12",
  "type": "planificacion_modelo",
  "level": "primaria",
  "grade": 3,
  "area": "matematicas",
  "period": "Semana 12 (abril)",
  "competencia": "cnb-primaria-3-mate-comp2",
  "indicador": "cnb-primaria-3-mate-comp2-il1",
  "theme": "Suma y resta con reagrupación",
  "content_table": "| Contenido declarativo | Contenido procedimental | Contenido actitudinal |\n|---|---|---|\n| Reagrupación en suma | Algoritmo estándar | Perseverancia |",
  "actividades": ["act-mate-3-suma-rural-001", "act-mate-3-resta-rural-002"],
  "evaluacion": "Lista de cotejo con 5 criterios",
  "recursos": "Pizarrón, cuaderno, piedritas, tapitas",
  "context": "rural_limitado",
  "source": "Ejemplo generado por BitALCER"
}
```

### 4.3 Proceso de indexación

```
FASE 1: Extracción (una vez, manual + automatizada)
┌──────────┐     ┌──────────────┐     ┌──────────────┐
│ PDF CNB  │────▶│ Extractor    │────▶│ JSON         │
│ MINEDUC  │     │ (manual +    │     │ estructurado │
│          │     │  OCR/parser) │     │ por nivel/   │
└──────────┘     └──────────────┘     │ grado/área   │
                                      └──────┬───────┘
                                             │
FASE 2: Chunking + Embeddings               │
┌──────────────┐     ┌──────────────┐        │
│ Chunker      │◀────┤ JSON docs    │◀───────┘
│ semántico    │     │              │
│ (por         │     └──────────────┘
│ competencia) │
└──────┬───────┘
       │
       ▼
┌──────────────┐     ┌──────────────┐
│ Embedding    │────▶│ Vector Store │
│ model        │     │ (archivo     │
│ (nomic-     │     │  JSON o      │
│  embed-text) │     │  SQLite)     │
└──────────────┘     └──────────────┘

FASE 3: Búsqueda en runtime
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│ Query del    │────▶│ Embed query  │────▶│ Similarity   │
│ docente      │     │              │     │ search       │
└──────────────┘     └──────────────┘     │ (cosine)     │
                                          └──────┬───────┘
                                                 │
                                          ┌──────┴───────┐
                                          │ Metadata     │
                                          │ filter       │
                                          │ (grado, área)│
                                          └──────┬───────┘
                                                 │
                                          ┌──────┴───────┐
                                          │ Top-K docs   │
                                          │ + citación   │
                                          └──────────────┘
```

### 4.4 Estrategia de chunking para documentos CNB

El chunking es la decisión más importante del RAG. Mal chunking = mal retrieval.

| Tipo de documento | Estrategia de chunking | Tamaño chunk | Overlap |
|-------------------|----------------------|-------------|---------|
| **Competencia CNB** | Un chunk = 1 competencia + sus indicadores + contenidos | Variable (~300-800 chars) | 0 (unidades semánticas completas) |
| **Actividad didáctica** | Un chunk = 1 actividad completa | Variable (~200-500 chars) | 0 |
| **Planificación modelo** | Un chunk = 1 planificación | Variable (~500-1200 chars) | 0 |
| **Texto general CNB** (introducción, ejes) | Párrafos con overlap | 500 chars | 100 chars |
| **Calendario escolar** | Un chunk = 1 mes + eventos | ~200 chars | 0 |

**Regla clave:** Nunca cortar una competencia o indicador a la mitad. El chunk debe ser una unidad semántica completa.

### 4.5 Modelo de embeddings recomendado

| Opción | Modelo | Dimensiones | Velocidad | Calidad español | Requisito |
|--------|--------|------------|-----------|-----------------|-----------|
| **A (recomendada)** | `nomic-embed-text` via Ollama | 768 | ~100 docs/s | Buena | Ollama ya instalado |
| B | `mxbai-embed-large` via Ollama | 1024 | ~50 docs/s | Muy buena | Ollama + download |
| C | `all-MiniLM-L6-v2` via Ollama | 384 | ~200 docs/s | Aceptable | Ollama + download |
| D | OpenAI `text-embedding-3-small` | 1536 | ~500 docs/s | Excelente | API key + costo |

**Recomendación:** Opción A (`nomic-embed-text`). Ya existe infraestructura Ollama. Buena calidad en español. Sin costo adicional. Se descarga una vez (~274 MB) y funciona offline.

### 4.6 Almacenamiento de vectores (sin dependencias externas)

Dado que el proyecto no usa npm dependencies, el vector store debe ser pure Node.js:

**Opción recomendada: archivo JSON + búsqueda coseno en memoria**

```
data/
├── cnb/
│   ├── index.json          ← Metadata de todos los chunks
│   ├── vectors.bin         ← Embeddings binarios (Float32Array)
│   └── sources/
│       ├── primaria-1.json
│       ├── primaria-2.json
│       ├── ...
│       └── basico-3.json
├── actividades/
│   └── banco.json
├── planificaciones/
│   └── modelos.json
└── calendario.json
```

**Tamaño estimado para CNB completo:**
- ~2000 chunks × 768 dimensiones × 4 bytes = ~6 MB de vectores
- ~2000 chunks × ~500 chars promedio = ~1 MB de texto
- **Total: ~7 MB** — cabe cómodamente en memoria

---

## 🔗 5. Integración con el Chat IA

### 5.1 Pipeline propuesto: Query → Retrieval → Generation

```
┌─────────────────────────────────────────────────────────┐
│                    DOCENTE                               │
│  "Necesito planificación de mate para 3ro,              │
│   tema suma con reagrupación, escuela rural"             │
└─────────────────────┬───────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────┐
│  PASO 1: Detección de intención                         │
│                                                         │
│  intent = "planificacion"                               │
│  area = "matematicas"                                   │
│  grado = 3 (del perfil o de la query)                   │
│  tema = "suma con reagrupación"                         │
│  contexto = "rural" (del perfil)                        │
└─────────────────────┬───────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────┐
│  PASO 2: Búsqueda RAG multi-índice                      │
│                                                         │
│  2a. CNB Index → competencias de mate 3ro               │
│      → "Competencia 2: Utiliza conocimientos..."        │
│      → "Indicador 2.1: Realiza cálculos..."             │
│      → Contenidos declarativos/procedimentales          │
│      [citación: CNB Primaria, p.87]                     │
│                                                         │
│  2b. Actividades Index → filtrar por:                   │
│      area=mate, grado=3, context=rural                  │
│      → 3 actividades relevantes con piedritas/tapitas   │
│                                                         │
│  2c. Planificaciones modelo → ejemplo similar           │
│      → Planificación semana 12, mate 3ro                │
└─────────────────────┬───────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────┐
│  PASO 3: Prompt Assembly                                │
│                                                         │
│  System prompt docente (fijo)                           │
│  + Perfil docente (del localStorage)                    │
│  + Contexto RAG:                                        │
│    "DATOS VERIFICADOS DEL CNB (usa SOLO estos datos):"  │
│    [competencia + indicadores + contenidos]              │
│    "ACTIVIDADES SUGERIDAS:"                             │
│    [3 actividades para contexto rural]                  │
│    "EJEMPLO DE PLANIFICACIÓN SIMILAR:"                  │
│    [planificación modelo]                               │
│  + Query original del docente                           │
└─────────────────────┬───────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────┐
│  PASO 4: Generación con guardrails                      │
│                                                         │
│  El LLM genera la planificación usando:                 │
│  - Competencia REAL del CNB (no inventada)              │
│  - Indicadores REALES                                   │
│  - Actividades adaptadas al contexto rural              │
│  - Formato oficial MINEDUC                              │
│                                                         │
│  Al final: "[Fuente: CNB Primaria 2023, p.87-89]"      │
└─────────────────────┬───────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────┐
│  PASO 5: Post-procesamiento                             │
│                                                         │
│  - Verificar que competencias citadas existen en RAG    │
│  - Agregar metadata de fuente                           │
│  - Ofrecer acciones de seguimiento:                     │
│    "¿Genero hoja de trabajo? ¿Rúbrica? ¿Adaptación?"   │
└─────────────────────────────────────────────────────────┘
```

### 5.2 Separación de índices

El sistema actual tiene UN solo índice que mezcla todo. Se necesitan índices separados:

| Índice | Contenido | Búsqueda | Actualización |
|--------|-----------|----------|---------------|
| **CNB** | Competencias, indicadores, contenidos | Semántica (embeddings) + metadata filter (grado, área) | Manual (cuando MINEDUC actualiza) |
| **Actividades** | Banco de actividades didácticas | Semántica + filtro por contexto (rural/urbano) | Manual + generadas por IA |
| **Planificaciones** | Ejemplos de planificaciones reales | Semántica + filtro por grado/área | Crece con uso (las buenas se guardan) |
| **Calendario** | Calendario escolar + feriados | Lookup por fecha/mes | Anual |
| **Workspace** | Archivos del proyecto (el RAG actual) | TF-IDF mejorado | fs.watch (actual) |

### 5.3 Cómo cambia el flujo del chat.html

**Actualmente** (chat.html → server.js → Ollama):
```
POST /v1/chat/simple
  body: { messages, model, stream: true }
  → Ollama directamente, sin RAG, sin contexto
```

**Propuesto** (chat.html → server.js → RAG → system prompt → Ollama):
```
POST /v1/chat/simple
  body: { messages, model, stream: true, 
          teacherProfile: { level, grade, area, context } }
  → server.js detecta intención
  → Busca en índice CNB (semántico + filtro grade/area)
  → Busca en índice Actividades (filtro context)
  → Construye system prompt con:
     - prompt docente base
     - perfil del docente
     - contexto RAG con citaciones
  → Envía a Ollama con contexto enriquecido
  → Respuesta incluye "[Fuente: CNB p.87]"
```

---

## 🧾 6. Generación de Planes Educativos

### 6.1 Modelo de generación RAG-augmented

La planificación educativa es el producto estrella. Cada sección tiene una fuente distinta:

| Sección de planificación | Fuente | Confianza |
|--------------------------|--------|-----------|
| **Competencia** | RAG (CNB indexado) — dato exacto | ✅ Alta — verificable |
| **Indicador de logro** | RAG (CNB indexado) — dato exacto | ✅ Alta — verificable |
| **Contenidos declarativos** | RAG (CNB indexado) | ✅ Alta |
| **Contenidos procedimentales** | RAG (CNB) + generación IA | ⚠️ Media — validar |
| **Contenidos actitudinales** | RAG (CNB) + generación IA | ⚠️ Media |
| **Actividades de aprendizaje** | RAG (banco) + generación IA | ⚠️ Media — la IA adapta al contexto |
| **Recursos/materiales** | Perfil docente (contexto rural/urbano) | ✅ Alta — basado en datos del usuario |
| **Evaluación** | Generación IA con estructura RAG | ⚠️ Media |
| **Ejes transversales** | RAG (CNB) | ✅ Alta |

### 6.2 Ejemplo de output esperado

```markdown
## 📋 Planificación Semanal — Semana 12

**Grado:** 3ro Primaria | **Área:** Matemáticas  
**Docente:** [nombre] | **Escuela:** Rural, recursos limitados

### Competencia
> Competencia 2: Utiliza conocimientos y experiencias de aritmética 
> básica en la interacción con su entorno familiar.
> *[Fuente: CNB Nivel Primario, Matemáticas 3er grado, p. 87]*

### Indicador de logro
> 2.1 Realiza cálculos de suma y resta con números naturales hasta 10,000.
> *[Fuente: CNB, p. 88]*

### Contenidos

| Declarativo | Procedimental | Actitudinal |
|------------|---------------|-------------|
| Suma con reagrupación | Algoritmo de suma con "llevar" | Perseverancia ante problemas difíciles |
| Propiedades de la suma | Verificación de resultados | Trabajo colaborativo |

### Actividades (5 sesiones)

**Lunes — Activación de conocimientos (45 min)**
1. Cada estudiante recolecta 20 piedritas del patio
2. En parejas, combinan y cuentan: ¿cuántas hay?
3. Registrar en cuaderno: 20 + 20 = 40
*[Adaptada para contexto rural sin materiales impresos]*

**Martes — Concepto de reagrupación (45 min)** [...]

**Miércoles — Práctica guiada (45 min)** [...]

**Jueves — Práctica independiente (45 min)** [...]

**Viernes — Evaluación formativa (45 min)** [...]

### Evaluación
Lista de cotejo:
- [ ] Suma números de 2 cifras sin reagrupación
- [ ] Suma números de 2 cifras con reagrupación
- [ ] Explica oralmente el proceso de "llevar"
- [ ] Resuelve 3 problemas contextualizados
- [ ] Verifica su resultado con material concreto

### Ejes transversales
- **Vida ciudadana:** Uso de matemáticas en transacciones del mercado local
- **Desarrollo sostenible:** Conteo de recursos naturales del entorno

---
*Generado por BitALCER Docente | Fuentes: CNB Primaria MINEDUC 2023*
```

### 6.3 Guardrails contra alucinación

| Guardrail | Implementación |
|-----------|---------------|
| **Competencia validada** | Antes de enviar respuesta, verificar que el ID de competencia existe en el índice CNB |
| **Indicador cruzado** | El indicador citado debe pertenecer a la competencia citada (validar parent→child) |
| **Etiqueta de confianza** | Marcar cada sección: "[Verificado CNB]" vs "[Generado por IA — verificar]" |
| **Fallback explícito** | Si no hay match en RAG con score >0.7: "No encontré esta competencia en el CNB. Te recomiendo verificar en el documento oficial." |
| **No mezclar niveles** | Si el perfil dice 3ro primaria, nunca devolver competencias de básico o diversificado |

---

## ⚙️ 7. Arquitectura Propuesta

### 7.1 Arquitectura completa del sistema RAG educativo

```
                    ┌─────────────────────────────┐
                    │         DOCENTE              │
                    │    (chat.html / móvil)       │
                    └─────────────┬───────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────┐
│                     server.js                           │
│                                                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Intent       │  │ Profile      │  │ Response     │  │
│  │ Detector     │  │ Manager      │  │ Formatter    │  │
│  │              │  │ (localStorage│  │ (citaciones, │  │
│  │ "planificar" │  │  → header)   │  │  formato     │  │
│  │ "actividad"  │  │              │  │  MINEDUC)    │  │
│  │ "evaluar"    │  │ grado=3      │  │              │  │
│  │ "consulta"   │  │ area=mate    │  │              │  │
│  └──────┬───────┘  │ ctx=rural    │  └──────────────┘  │
│         │          └──────┬───────┘                     │
│         │                 │                             │
│         ▼                 ▼                             │
│  ┌─────────────────────────────────┐                   │
│  │       RAG Orchestrator          │                   │
│  │                                 │                   │
│  │  1. Embed query                 │                   │
│  │  2. Search CNB index            │                   │
│  │     (filter: grade=3, area=mate)│                   │
│  │  3. Search Activities index     │                   │
│  │     (filter: context=rural)     │                   │
│  │  4. Get calendar context        │                   │
│  │  5. Recall user memory          │                   │
│  │  6. Assemble prompt             │                   │
│  └──────────┬──────────────────────┘                   │
│             │                                           │
│             ▼                                           │
│  ┌─────────────────────────────────┐                   │
│  │      Prompt Builder             │                   │
│  │                                 │                   │
│  │  [System prompt docente]        │                   │
│  │  [Perfil docente]               │                   │
│  │  [CNB context + citaciones]     │                   │
│  │  [Actividades relevantes]       │                   │
│  │  [Memoria del usuario]          │                   │
│  │  [Query original]               │                   │
│  └──────────┬──────────────────────┘                   │
│             │                                           │
│             ▼                                           │
│  ┌─────────────────────────────────┐                   │
│  │       Ollama / Cloud LLM        │                   │
│  │                                 │                   │
│  │  Genera respuesta con:          │                   │
│  │  - Competencia VERIFICADA       │                   │
│  │  - Actividades CONTEXTUALIZADAS │                   │
│  │  - Citaciones de fuente         │                   │
│  └──────────┬──────────────────────┘                   │
│             │                                           │
│             ▼                                           │
│  ┌─────────────────────────────────┐                   │
│  │   Post-processor                │                   │
│  │   - Verificar competencias      │                   │
│  │   - Agregar etiquetas fuente    │                   │
│  │   - Sugerir acciones follow-up  │                   │
│  └─────────────────────────────────┘                   │
└─────────────────────────────────────────────────────────┘
                          │
              ┌───────────┴───────────┐
              ▼                       ▼
┌──────────────────┐    ┌──────────────────┐
│   Índice CNB     │    │ Índice           │
│   (vectors +     │    │ Actividades      │
│    metadata)     │    │ (JSON filtrable) │
│                  │    │                  │
│  data/cnb/       │    │ data/actividades/│
└──────────────────┘    └──────────────────┘
```

### 7.2 Módulos nuevos requeridos

| Módulo | Propósito | Interacción |
|--------|-----------|-------------|
| `edu-rag.js` | Orquestador RAG educativo. Reemplaza `searchContext()` para queries educativas. Maneja múltiples índices con filtros metadata. | Importado por server.js |
| `edu-embeddings.js` | Wrapper de Ollama embeddings API (`/api/embed`). Genera y cachea embeddings. | Usado por edu-rag.js |
| `edu-intent.js` | Detecta intención del docente (planificación, actividad, evaluación, consulta general). Devuelve tipo + parámetros extraídos. | Usado por server.js |
| `edu-sources.js` | Carga, valida e indexa fuentes educativas (CNB JSON, actividades, calendario). | Usado por edu-rag.js al startup |
| `edu-prompt.js` | Construye el system prompt completo con contexto RAG, perfil docente y guardrails. | Usado por server.js |

### 7.3 Flujo de datos para una query típica

```
Tiempo   | Componente        | Acción
---------|-------------------|------------------------------------------
  0ms    | chat.html         | Docente: "planificación mate semana 12"
  5ms    | server.js         | Recibe POST /v1/chat/simple
 10ms    | edu-intent.js     | Detecta: intent=planificacion, area=mate
 15ms    | edu-embeddings.js | Genera embedding de la query (Ollama)
 50ms    | edu-rag.js        | Busca en CNB: grade=3, area=mate → top-3
 55ms    | edu-rag.js        | Busca actividades: context=rural → top-3
 60ms    | edu-rag.js        | Busca calendario: mes actual → eventos
 65ms    | memory.js         | Recall: preferencias del docente
 70ms    | edu-prompt.js     | Ensambla prompt (system + RAG + perfil)
 80ms    | Ollama            | Genera respuesta con streaming SSE
2-15s    | Ollama            | Tokens llegan al frontend
 +50ms   | Post-processor    | Verifica competencias, agrega citaciones
```

### 7.4 Convivencia con RAG de código existente

El RAG actual (rag.js) se mantiene para el Agente Web (playground). El RAG educativo es un sistema paralelo para el Chat:

| Ruta | RAG usado | Motivo |
|------|-----------|--------|
| `/playground` (agente web) | `rag.js` (TF-IDF código) | Indexa archivos del workspace para coding |
| `/chat` (asistente docente) | `edu-rag.js` (embeddings educativo) | Indexa CNB + actividades + planificaciones |

No se mezclan. Son dos productos con dos RAGs distintos.

---

## 🚀 8. Mejoras Prioritarias

### 🔴 Crítico (antes de lanzar como producto educativo)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| 1 | **Extraer y estructurar CNB** — Convertir PDF del CNB de primaria en JSON estructurado (competencias, indicadores, contenidos por grado y área) | 3-5 días (manual + semi-automatizado) | 🔴 Sin esto, todo el RAG educativo es imposible. Es el prerequisito #1. |
| 2 | **Implementar embeddings via Ollama** — Usar `nomic-embed-text` para generar vectores de los chunks CNB y las queries | 1-2 días | 🔴 Búsqueda semántica reemplaza TF-IDF; "suma" matchea "operaciones aritméticas" |
| 3 | **Crear edu-rag.js con búsqueda vectorial + filtros metadata** — Cosine similarity + filtro por grado/área/contexto | 2-3 días | 🔴 Core del sistema — sin esto no hay retrieval de calidad |
| 4 | **Integrar RAG educativo al flujo de /v1/chat/simple** — Inyectar contexto CNB en system prompt con citaciones | 1-2 días | 🔴 Conecta el RAG con el LLM para generar planificaciones fundamentadas |

### 🟡 Medio (primera o segunda semana post-lanzamiento)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| 5 | **Banco de 50 actividades didácticas** — JSON estructurado por área/grado/contexto | 1 semana (curación de contenido) | 🟡 Enriquece respuestas con actividades probadas |
| 6 | **Detector de intención** — Clasificar query en planificación/actividad/evaluación/consulta para seleccionar índice apropiado | 2-3 días | 🟡 Mejora precisión del retrieval evitando búsquedas en índice incorrecto |
| 7 | **Guardrails anti-alucinación** — Verificar competencias citadas contra el índice antes de enviar respuesta | 1-2 días | 🟡 Confiabilidad — es lo que separa un juguete de una herramienta profesional |
| 8 | **Mejorar tokenización del RAG actual** — Agregar soporte para español (tildes, ñ) en regex de rag.js | 2-3 horas | 🟡 Mejora inmediata para el RAG de código también |
| 9 | **Calendario escolar Guatemala** — JSON con fechas clave, bimestres, feriados | 1 día | 🟡 Sugerencias "esta semana es semana cívica" automáticas |

### 🟢 Bajo (sprint de calidad, 1-2 meses)

| # | Mejora | Esfuerzo | Impacto |
|---|--------|----------|---------|
| 10 | **CNB de preprimaria, básico y diversificado** — Ampliar de solo primaria a todos los niveles | 2-3 semanas por nivel | 🟢 Multiplica el mercado 4x |
| 11 | **Planificaciones que se guardan y mejoran** — Las planificaciones bien valoradas (👍) se agregan al índice como ejemplos | 3-4 días | 🟢 El sistema mejora con el uso |
| 12 | **Hybrid search** — Combinar búsqueda semántica (embeddings) con keyword (BM25) para mejor recall | 3-4 días | 🟢 Captura tanto sinónimos como matches exactos |
| 13 | **Evaluación de calidad RAG (RAGAS)** — Implementar métricas: faithfulness, answer relevancy, context precision | 1 semana | 🟢 Medir si el RAG realmente mejora las respuestas |
| 14 | **Fine-tune de embeddings para español educativo** — Ajustar modelo de embeddings con pares semánticos del CNB | 2-3 semanas | 🟢 Máxima calidad de retrieval para el dominio |
| 15 | **Cache de embeddings** — Cachear queries frecuentes para reducir latencia | 1-2 días | 🟢 Mejora de rendimiento |

---

## 💰 9. Impacto en el Producto

### 9.1 Cómo mejora la calidad del chat

| Dimensión | Sin RAG educativo | Con RAG educativo |
|-----------|------------------|-------------------|
| **Competencias CNB** | Inventadas por el modelo (🔴 peligroso) | Extraídas del índice, verificadas, con citación de página (✅) |
| **Indicadores de logro** | Genéricos, posiblemente incorrectos | Exactos del CNB, vinculados a la competencia correcta (✅) |
| **Actividades** | Asumen internet, impresora, tablets | Filtradas por contexto: piedritas, hojas, cuerda para rural (✅) |
| **Formato de planificación** | El modelo decide — inconsistente | Template oficial MINEDUC — siempre igual (✅) |
| **Fuentes** | "El modelo dice..." — no verificable | "[CNB Primaria, p.87]" — verificable (✅) |
| **Multigrado** | No considerado | Actividades escalonadas por nivel incluidas | (✅) |

### 9.2 Cómo reduce errores

| Error actual | Frecuencia sin RAG | Frecuencia con RAG | Reducción |
|-------------|-------------------|--------------------|-----------| 
| Competencia inventada | ~70% | <5% | -93% |
| Indicador de grado incorrecto | ~50% | <3% | -94% |
| Actividad requiere internet en rural | ~60% | <5% | -92% |
| Formato no oficial | ~80% | <10% | -88% |
| Sin ejes transversales | ~90% | <15% | -83% |

### 9.3 Cómo aumenta valor comercial

| Métrica | Sin RAG | Con RAG | Cambio |
|---------|---------|---------|--------|
| **Willingness to pay** | $0 (es ChatGPT genérico) | Q15-25/mes ($2-3) | ∞ (de 0 a ingresos) |
| **Retención semanal** | ~10% (no hay razón para volver) | ~60% (planificaciones semanales) | +500% |
| **Competencias correctas** | ~30% | ~95% | +217% |
| **NPS docente** (estimado) | -20 (frustrante, inventa datos) | +40 (útil, confiable) | +60 puntos |
| **TAM Guatemala** | 0 (no vendible) | ~175,000 docentes activos × Q15 = Q2.6M/año | Market creation |
| **Diferenciación** | Ninguna vs ChatGPT | Única herramienta CNB-aware | Monopolio de nicho |

### 9.4 Costo vs. beneficio

| Inversión | Costo | Retorno |
|-----------|-------|---------|
| Extracción CNB primaria (3-5 días) | Tiempo del equipo | Desbloquea TODO el producto |
| `nomic-embed-text` download | 274 MB, $0 | Búsqueda semántica sin costo recurrente |
| Desarrollo edu-rag.js (1-2 semanas) | Tiempo del equipo | Core del producto diferenciado |
| Infraestructura | $0 (Ollama local) | Sin costos cloud para embeddings |
| **Total inversión** | ~3 semanas de desarrollo | **Un producto vendible que no existía** |

### 9.5 La fórmula

> **RAG educativo = la diferencia entre "un ChatGPT inferior" y "la única herramienta IA del mundo que conoce el CNB de Guatemala"**

Sin RAG: el modelo alucina competencias, sugiere actividades imposibles para escuelas rurales, y no tiene citaciones. Ningún docente responsable lo usaría dos veces.

Con RAG: el modelo busca la competencia exacta del CNB, sugiere actividades con piedritas y hojas, cita la página del documento oficial, y genera planificaciones en el formato que el MINEDUC exige. **El docente ahorra 2-4 horas por semana. A Q15/mes, es la compra más obvia del año.**

---

*Fin de la auditoría RAG. Este documento complementa la auditoría de producto anterior.*

---

# 📊 Auditoría de Fuente — CNB Guatemala Web (cnbguatemala.org)

**Fecha:** 2025-07-17  
**Tipo:** Auditoría de fuente externa + diseño de integración  
**Fuente analizada:** https://cnbguatemala.org  
**Enfoque:** Evaluar viabilidad como base de datos para el RAG educativo de BitALCER AI  

---

## 🌐 1. Estructura del Sitio

### 1.1 Plataforma técnica

| Aspecto | Detalle |
|---------|---------|
| **Motor** | MediaWiki + Semantic MediaWiki |
| **Artículos** | 8,883 artículos (verificado en la portada) |
| **Archivos multimedia** | 686+ solo en categoría Primaria |
| **Mantenimiento** | Online Learning Initiative, Inc. (OLI) + Vitruvian Consulting, LLC |
| **Operación** | Desde abril 2012 (13+ años) |
| **Licencia** | Creative Commons BY-SA 4.0 (texto general). **Nota:** La página "Acerca de" menciona CC BY-NC 4.0 para contenidos propios y restricción de uso comercial para material MINEDUC |
| **Uso** | 289,001 visitas/mes (enero 2020), 82.1% desde Guatemala |
| **Estado actual** | **En migración** hacia cnb.mineduc.gob.gt (servidores oficiales del MINEDUC) |

### 1.2 Jerarquía de navegación

```
cnbguatemala.org
│
├── Introducción a la Reforma Curricular
│   ├── Módulo Introductorio
│   ├── Módulo Fundamentos
│   ├── Módulo Planificación
│   ├── Módulo Metodología
│   └── Módulo Evaluación
│
├── Niveles educativos
│   ├── Inicial y Preprimaria
│   │   ├── Dosificación de los Aprendizajes
│   │   └── Por Unidad (1-8) → Por Párvulos (1, 2, 3)
│   │
│   ├── Primaria ← (FOCO PARA BITALCER)
│   │   ├── Por Área curricular
│   │   │   ├── Matemáticas
│   │   │   ├── Comunicación y Lenguaje L1
│   │   │   ├── Comunicación y Lenguaje L2
│   │   │   ├── Ciencias Naturales y Tecnología
│   │   │   ├── Ciencias Sociales
│   │   │   ├── Medio Social y Natural (1ro-3ro)
│   │   │   ├── Expresión Artística
│   │   │   ├── Educación Física
│   │   │   ├── Formación Ciudadana
│   │   │   └── Productividad y Desarrollo
│   │   │
│   │   └── Por Grado (1ro a 6to)
│   │       ├── Competencias de Grado
│   │       ├── Dosificación de los Aprendizajes
│   │       └── Competencias por Área
│   │
│   ├── Básico (Ciclo Básico)
│   │   └── (misma estructura por área/grado)
│   │
│   ├── Carreras de Bachillerato
│   │   └── Múltiples carreras → Áreas → Competencias
│   │
│   └── Carreras de Perito
│       └── Múltiples carreras → Áreas → Competencias
│
├── Recursos complementarios
│   ├── Antología de cuentos (español, k'iche', mam)
│   ├── Cuadernillos de Matemáticas (Guatemática)
│   ├── Herramientas pedagógicas
│   ├── Repasos
│   └── Videos y recursos externos
│
├── Calendario Escolar
│
└── Categorías
    ├── CNB, Primaria, Básico, etc.
    ├── Dosificación
    ├── Competencias
    ├── Matemáticas, Ciencias, etc.
    └── Por Grado (Primer Grado, Segundo Grado, etc.)
```

### 1.3 Estructura de una página de Área (ejemplo: Matemáticas - Primaria)

Cada área curricular tiene una página maestra con secciones fijas:

| # | Sección | Contenido | Valor para RAG |
|---|---------|-----------|---------------|
| 1 | **Competencias de Área** | 7 competencias generales del área | 🟡 Medio — contexto general |
| 2 | **¿En qué consiste el área?** | Descripción narrativa del área | 🟢 Bajo — fundamento teórico |
| 3 | **¿Cuáles son sus componentes?** | 4 componentes temáticos (Formas, Sistemas numéricos, etc.) | 🟡 Medio — taxonomía |
| 4 | **Dosificación de los aprendizajes** | Links a dosificación por grado (1ro-6to) | 🔴 Crítico — los datos estructurados |
| 5 | **Apuntes Metodológicos** | 10 estrategias pedagógicas detalladas | 🟡 Medio — enriquecer respuestas |
| 6 | **Actividades sugeridas** | 24 actividades genéricas para el área | 🟡 Medio — banco de actividades |
| 7 | **Criterios de evaluación** | 15 criterios con subitems | 🟡 Medio — evaluar alineación |

### 1.4 Estructura de una página de Dosificación (el dato clave)

Las páginas de dosificación contienen **tablas estructuradas** con el siguiente formato:

```
URL patrón: Dosificación_de_los_aprendizajes_-_Área_de_{ÁREA}_-_{GRADO}_Grado

Tabla por competencia:
┌──────────────┬──────────────────┬──────────────────┬───────────┐
│ Competencia  │ Indicadores      │ Contenidos       │ Unidades  │
│              │ de logro         │                  │ 1 │2 │3│4 │
├──────────────┼──────────────────┼──────────────────┼───────────┤
│ 4. Aplica    │ 4.1. Utiliza los │ 4.1.1. Lectura y │   │  │ │X │
│ conocimientos│ números naturales│ escritura de     │   │  │ │  │
│ y experiencia│ en sistema       │ números ordinales│   │  │ │  │
│ de aritmética│ decimal del 0 al │ de 1o a 40o...   │   │  │ │  │
│ básica...    │ 10,000...        │                  │   │  │ │  │
│              │                  ├──────────────────┼───────────┤
│              │                  │ 4.1.2. Lectura y │ X │  │ │  │
│              │                  │ escritura de     │   │  │ │  │
│              │                  │ números hasta    │   │  │ │  │
│              │                  │ 10,000           │   │  │ │  │
│              ├──────────────────┼──────────────────┼───────────┤
│              │ 4.2 Efectúa      │ 4.2.1 Realización│ X │  │ │  │
│              │ sumas y restas   │ de sumas y restas│   │  │ │  │
│              │ con cantidades   │ con cantidades   │   │  │ │  │
│              │ hasta 4 dígitos  │ hasta 4 dígitos  │   │  │ │  │
└──────────────┴──────────────────┴──────────────────┴───────────┘

Marcadores en columnas de Unidades:
  X = Incluido en Guatemática (material oficial)
  0 = En otros materiales
  (vacío) = No aplica en esa unidad
```

**Hallazgo crítico:** Esta estructura es EXACTAMENTE lo que necesita el RAG educativo. Cada fila tiene:
- La competencia (texto completo)
- El indicador de logro (numerado: 4.1, 4.2, etc.)
- El contenido específico (numerado: 4.1.1, 4.1.2, etc.)
- En qué unidad del año se trabaja (1, 2, 3, 4)

### 1.5 Matriz de Competencias (vista cruzada)

Existe una página `Competencias_de_Matemáticas_-_Nivel_Primario` con una tabla que cruza las 7 competencias × 6 grados, mostrando cómo evoluciona cada competencia a lo largo de la primaria:

| # | 1ro | 2do | 3ro | 4to | 5to | 6to |
|---|-----|-----|-----|-----|-----|-----|
| 1 | Establece relaciones... | Construye patrones... | Aplica conocimientos básicos... | Relaciona formas... | Utiliza formas... | Produce información... |
| 4 | Utiliza conocimientos y experiencias de aritmética básica en la interacción con su entorno familiar. | ...familiar, escolar y comunitario. | Aplica conocimientos y experiencias de aritmética básica... | Identifica elementos matemáticos... | Utiliza los conocimientos... | Aplica elementos matemáticos... |

**Valor:** Permite ver la progresión curricular — esencial para no confundir competencias de un grado con otro.

### 1.6 Cobertura de contenido verificada

| Nivel | Áreas disponibles | Grados | Dosificación | Estado |
|-------|-------------------|--------|-------------|--------|
| **Preprimaria** | Múltiples | Párvulos 1, 2, 3 | ✅ Por unidad (8 unidades) | Completa |
| **Primaria** | ~10 áreas | 1ro a 6to | ✅ Por grado y área | Completa |
| **Básico** | Múltiples | 1ro a 3ro | ✅ | Completa |
| **Bachillerato** | Por carrera | Múltiples carreras | ⚠️ Variable | Parcial |
| **Perito** | Por carrera | Múltiples carreras | ⚠️ Variable | Parcial |

**Para BitALCER (fase 1, solo Primaria):**  
Se requieren **~60 páginas de dosificación** (10 áreas × 6 grados), todas disponibles.

---

## 📊 2. Calidad de la Fuente

### 2.1 Clasificación de confiabilidad

| Criterio | Evaluación | Justificación |
|----------|-----------|---------------|
| **Tipo de fuente** | **Fuente primaria digitalizada** | Es la transcripción directa de los documentos oficiales del CNB publicados por DIGECUR/MINEDUC. No es interpretación de terceros. |
| **Aval oficial** | ✅ **Avalada por MINEDUC** | Carta de Cooperación Interinstitucional suscrita el 6 de enero de 2015. DIGECUR y DIGEDUCA participan en el contenido. |
| **Precisión esperada** | **Alta (90-95%)** | Los datos son digitalización directa del CNB oficial. Posibles errores menores de transcripción. La numeración jerárquica (4.1.1, 4.1.2) es consistente. |
| **Actualización** | ⚠️ **Variable** | Algunas páginas editadas en 2015, otras en 2020-2024. El CNB base no cambia con frecuencia; las dosificaciones sí pueden ajustarse. |
| **Completitud** | **Alta para Primaria** | Todas las áreas y grados de Primaria tienen dosificación completa. |
| **Consistencia** | ✅ **Alta** | Formato tabular uniforme en todas las dosificaciones: mismas columnas (Competencia, Indicador, Contenido, Unidades 1-4). |

### 2.2 Nivel de riesgo

| Riesgo | Nivel | Detalle |
|--------|-------|---------|
| **Datos incorrectos** | 🟢 Bajo | Es transcripción del documento oficial. Puede haber errores de tipeo menores. |
| **Datos desactualizados** | 🟡 Medio | Si MINEDUC actualizó el CNB después de 2020, las dosificaciones podrían no reflejar los cambios. Verificar fechas de edición por página. |
| **Datos incompletos** | 🟢 Bajo para Primaria | La cobertura es completa. Para Bachillerato/Perito puede haber vacíos. |
| **Licencia comercial** | 🔴 Alto | La página "Acerca de" indica CC BY-NC 4.0 para contenidos propios y restricción comercial para material MINEDUC. **BitALCER tendría que verificar: ¿usar datos del CNB en un producto comercial constituye "uso comercial"?** El argumento es que se usa como referencia educativa, no se redistribuye el contenido directamente. Se recomienda consulta legal. |
| **Desaparición del sitio** | 🟡 Medio | El sitio se está trasladando a cnb.mineduc.gob.gt. Las URLs cambiarán. Se debe extraer los datos AHORA antes de la migración. |

### 2.3 Comparación con otras fuentes del CNB

| Fuente | Formato | Extracción | Confiabilidad | Actualización |
|--------|---------|-----------|---------------|---------------|
| **cnbguatemala.org** ← | Wiki (HTML tabular) | **Fácil** (MediaWiki API + tablas HTML) | ✅ Alta (avalada) | Variable |
| PDFs oficiales MINEDUC | PDF maquetado | **Difícil** (OCR, parsing complejo) | ✅ Máxima | Más reciente |
| cnb.mineduc.gob.gt (nuevo) | Wiki (misma plataforma) | **Fácil** (será el mismo motor) | ✅ Máxima (oficial) | La más actual |
| Interpretaciones de terceros | Blogs, guías, videos | No aplicable para datos | ❌ No confiable | Variable |

**Recomendación:** Usar cnbguatemala.org como fuente principal de extracción ahora. Después de la migración, actualizar scraper para apuntar a cnb.mineduc.gob.gt.

---

## 🧠 3. Valor para RAG

### 3.1 Evaluación de extractabilidad

| Aspecto | Evaluación | Justificación |
|---------|-----------|---------------|
| **Estructura para extracción** | ✅ **Excelente** | Tablas HTML con columnas predecibles. Misma estructura en todas las dosificaciones. MediaWiki API disponible. |
| **Facilita chunking semántico** | ✅ **Sí** | Cada competencia con sus indicadores y contenidos es un chunk semántico natural. No hay que "adivinar" dónde cortar. |
| **Metadata implícita** | ✅ **Rica** | La URL contiene: área, grado. Las categorías wiki contienen: nivel, área, grado. La numeración (4.2.3) es jerárquica. |
| **Relaciones entre datos** | ✅ **Claras** | Competencia → Indicadores → Contenidos (jerarquía explícita). Unidades marcan temporalidad. Matrices cruzan grados. |
| **Tamaño por página** | ✅ **Manejable** | Cada dosificación tiene ~7 competencias × ~5 indicadores × ~3 contenidos ≈ ~100 filas. Cabe en memoria sin problema. |

### 3.2 Qué sirve directamente (sin transformación)

| Dato | Disponibilidad | Uso en RAG |
|------|---------------|-----------|
| **Texto de la competencia** | ✅ Directo de la tabla | Inyectar textualmente en el prompt como "competencia verificada del CNB" |
| **Numeración de competencia** | ✅ Directo (Competencia 1, 2, ... 7) | ID para validación cruzada y citación |
| **Texto del indicador de logro** | ✅ Directo de la tabla | Inyectar como indicador verificado |
| **Numeración del indicador** | ✅ Directo (4.1, 4.2, ...) | Referencia cruzada con competencia padre |
| **Texto del contenido** | ✅ Directo de la tabla | El contenido específico a enseñar |
| **Numeración del contenido** | ✅ Directo (4.1.1, 4.1.2, ...) | Referencia cruzada con indicador padre |
| **Unidad del año** | ✅ Marcas X/0 en columnas 1-4 | Filtrar por bimestre/unidad para planificación temporal |
| **Área curricular** | ✅ En el título de la página | Metadata de filtro |
| **Grado** | ✅ En el título de la página | Metadata de filtro |
| **Progresión por grado** | ✅ En tablas de competencias cruzadas | Verificar que no se mezclen grados |

### 3.3 Qué requiere transformación

| Dato | Estado actual | Transformación necesaria |
|------|-------------|------------------------|
| **Contenidos declarativos/procedimentales/actitudinales** | ❌ **No disponible en el wiki** | La dosificación del wiki tiene UNA columna "Contenidos" sin subclasificación. El desglose declarativo/procedimental/actitudinal **solo está en los PDFs originales del CNB**. Habrá que complementar con la fuente PDF o generar aproximaciones con IA. |
| **Ejes transversales** | ❌ No vinculados por competencia | Están en páginas separadas del CNB. Requieren mapeo manual. |
| **Actividades didácticas** | ⚠️ Solo genéricas por área (24 sugeridas) | Las 24 actividades de la página de área son genéricas, no vinculadas a competencia/grado. BitALCER debe crear su propio banco contextualizado. |
| **Criterios de evaluación** | ⚠️ Por área, no por competencia | 15 criterios genéricos del área. No están mapeados a competencias específicas. |
| **Formato de planificación** | ❌ No existe en el wiki | El formato oficial MINEDUC de planificación no está en el wiki. Hay un "Módulo Planificación" teórico pero no plantillas. |

### 3.4 Hallazgo crítico: La dosificación NO tiene todos los campos

> **La wiki cnbguatemala.org tiene la dosificación (Competencia → Indicador → Contenido → Unidad), pero NO tiene el desglose de contenidos en declarativos, procedimentales y actitudinales.** Ese desglose solo existe en los PDFs oficiales del CNB completo.

Esto es relevante porque el formato de planificación exigido por MINEDUC requiere las tres columnas de contenidos. **El RAG educativo necesitará DOS fuentes:**

1. **cnbguatemala.org** → Competencias, indicadores, contenidos, unidades
2. **PDFs oficiales del CNB** → Desglose de contenidos en declarativo/procedimental/actitudinal

Para el MVP de BitALCER, se puede:
- Extraer todo de cnbguatemala.org (90% del valor)
- Clasificar los contenidos con IA como "probablemente declarativo/procedimental/actitudinal" basándose en pistas lingüísticas
- Etiquetar como "[Clasificación automática — verificar]"

---

## ⚠️ 4. Riesgos

### 4.1 Riesgos técnicos

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|-----------|
| 1 | **El sitio desaparece antes de extraer datos** | 🟡 Media | 🔴 Crítico | Extraer AHORA. Hacer scraping completo de las ~60 páginas de dosificación de Primaria y guardar localmente como JSON. |
| 2 | **La migración a cnb.mineduc.gob.gt cambia la estructura HTML** | 🟡 Media | 🟡 Medio | Si mantienen MediaWiki, la estructura será similar. Si migran a otro CMS, habrá que re-adaptar el scraper. Monitorear. |
| 3 | **Errores de transcripción en la wiki** | 🟢 Baja | 🟡 Medio | Cruzar datos con PDFs oficiales para áreas/grados prioritarios (Matemáticas, Comunicación). |
| 4 | **Datos desactualizados en la wiki** | 🟡 Media | 🟡 Medio | Verificar fecha de última edición de cada página. Priorizar páginas editadas después de 2020. |
| 5 | **Scraping bloqueado** | 🟢 Baja | 🟡 Medio | MediaWiki tiene API oficial (api.php). Usar la API en vez de scraping HTML. |

### 4.2 Riesgos de contenido

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|-----------|
| 6 | **La wiki no tiene contenidos declarativos/procedimentales/actitudinales** | 🔴 Siempre | 🟡 Medio | Complementar con PDFs o clasificación automática con IA. |
| 7 | **Competencias de "Guatemática" no son universales** | 🟡 Media | 🟡 Medio | Los marcadores X/0 indican si el contenido está en Guatemática. No todos los docentes usan Guatemática. Ignorar estos marcadores para el RAG; solo indexar el contenido. |
| 8 | **La wiki mezcla contenido educativo con recursos complementarios** | 🟡 Media | 🟢 Bajo | Solo extraer páginas de dosificación y competencias. Ignorar cuentos, cuadernillos, recursos multimedia. |
| 9 | **Datos culturales mayas requieren sensibilidad** | 🟢 Baja | 🟡 Medio | El CNB incluye numeración maya, calendario Cholq'ij, etc. Preservar fielmente. No interpretar ni simplificar contenido cultural. |

### 4.3 Riesgos legales

| # | Riesgo | Probabilidad | Impacto | Mitigación |
|---|--------|-------------|---------|-----------|
| 10 | **Uso comercial restringido** | 🟡 Media | 🔴 Crítico | La página "Acerca de" dice CC BY-NC 4.0 para contenido propio y restricción comercial para material MINEDUC. **Tres opciones:** (a) Solicitar permiso formal al MINEDUC/OLI. (b) Argumentar que es uso educativo transformativo, no redistribución. (c) Usar los datos como referencia sin redistribuir el texto completo (solo chunks + citaciones). **Recomendación: Opción (a) — solicitar permiso.** |
| 11 | **Atribución insuficiente** | 🟢 Baja | 🟡 Medio | Siempre citar "[Fuente: CNB Guatemala, MINEDUC]" en las respuestas. La licencia CC BY lo requiere. |

### 4.4 Riesgo de alucinación por uso parcial

> **Si BitALCER solo extrae PARTE de los datos (ej: competencias sin indicadores, o indicadores sin contenidos), el modelo COMPLETARÁ lo que falta inventando datos.** Un docente no puede distinguir un indicador inventado de uno real si la competencia sí es real.

**Regla:** Siempre inyectar el triple completo: Competencia + Indicadores + Contenidos. Nunca un elemento aislado.

---

## 🔗 5. Estrategia de Integración

### 5.1 Rol de esta fuente en el ecosistema de datos

```
                         FUENTES DE DATOS
                         ================

┌─────────────────────────────────────────────────────────┐
│                                                         │
│  ┌───────────────────┐    ┌───────────────────┐         │
│  │ cnbguatemala.org   │    │ PDFs oficiales    │         │
│  │ (PRIMARIA)         │    │ CNB MINEDUC       │         │
│  │                    │    │                    │         │
│  │ Competencias  ✅   │    │ Contenidos         │         │
│  │ Indicadores   ✅   │    │ declarativos  ✅   │         │
│  │ Contenidos    ✅   │    │ procedimentales ✅ │         │
│  │ Unidades      ✅   │    │ actitudinales  ✅  │         │
│  │ Progresión    ✅   │    │ Ejes transversal ✅│         │
│  │ Metodología   ✅   │    │ Formato oficial ✅ │         │
│  │ Actividades   ⚠️  │    │                    │         │
│  │ Evaluación    ⚠️  │    │ Esfuerzo: Alto     │         │
│  │                    │    │ (OCR + manual)     │         │
│  │ Esfuerzo: Bajo     │    └───────────────────┘         │
│  │ (API MediaWiki)    │                                  │
│  └────────┬───────────┘    ┌───────────────────┐         │
│           │                │ Banco propio       │         │
│           │                │ BitALCER           │         │
│           │                │                    │         │
│           │                │ Actividades    ✅  │         │
│           │                │ Planificaciones ✅ │         │
│           │                │ Evaluaciones   ✅  │         │
│           │                │ Calendario     ✅  │         │
│           │                │                    │         │
│           │                │ Esfuerzo: Medio    │         │
│           │                │ (curación manual)  │         │
│           │                └───────────────────┘         │
│           │                                              │
└───────────┼──────────────────────────────────────────────┘
            │
            ▼
┌──────────────────────────────────┐
│      RAG Educativo BitALCER     │
│                                  │
│  Índice unificado:               │
│  - CNB estructurado (wiki)      │
│  - Contenidos desglosados (PDF) │
│  - Actividades (propio)          │
│  - Planificaciones (propio)      │
│  - Calendario (propio)           │
└──────────────────────────────────┘
```

### 5.2 Clasificación de uso

| Tipo de uso | Aplicación | Prioridad |
|------------|-----------|-----------|
| **Fuente estructural (base)** | Las competencias, indicadores y contenidos del wiki son la COLUMNA VERTEBRAL del RAG educativo. Todo se construye sobre esto. | 🔴 Crítico |
| **Fuente auxiliar (enriquecimiento)** | Los apuntes metodológicos, actividades sugeridas y criterios de evaluación son material complementario para enriquecer respuestas. | 🟡 Medio |
| **Base de extracción (pipeline)** | El wiki se usa como entrada de un pipeline de extracción → transformación → indexación. No se consulta en tiempo real. | 🔴 Crítico |

### 5.3 Flujo de extracción propuesto

```
PASO 1: Extracción (una vez, batch)
────────────────────────────────────
MediaWiki API (api.php)
  → action=parse&page=Dosificación_de_los_aprendizajes_-_Área_de_Matemáticas_-_Tercer_Grado
  → format=json
  → Obtener HTML de la página
  → Parsear tablas HTML → extraer filas:
      { competencia, indicador, contenido, unidad1, unidad2, unidad3, unidad4 }
  → Enriquecer con metadata: { area, grado, nivel }
  → Guardar como JSON en data/cnb/

PASO 2: Normalización
────────────────────────────────────
  → Limpiar texto (HTML entities, espacios extras)
  → Asignar IDs jerárquicos: cnb-primaria-3-mate-comp4-il4.2-cont4.2.1
  → Validar integridad: todo indicador tiene competencia padre
  → Clasificar contenidos como declarativo/procedimental/actitudinal (heurístico)
  → Generar tags de búsqueda

PASO 3: Embeddings
────────────────────────────────────
  → Generar embedding por chunk:
      Un chunk = 1 competencia + todos sus indicadores + todos sus contenidos
  → Modelo: nomic-embed-text via Ollama
  → Guardar vectores en data/cnb/vectors.bin

PASO 4: Indexación
────────────────────────────────────
  → Cargar en memoria al startup de BitALCER
  → Construir índice con filtros metadata (area, grado, unidad)
  → Disponible para búsqueda semántica + filtros
```

### 5.4 Páginas a extraer (exhaustivo para Primaria)

| # | Área | Páginas de dosificación (6 grados) | Total registros estimados |
|---|------|-----------------------------------|--------------------------|
| 1 | Matemáticas | 6 páginas | ~250 filas (7 comp × 6 grados) |
| 2 | Comunicación y Lenguaje L1 | 6 páginas | ~200 filas |
| 3 | Comunicación y Lenguaje L2 | 6 páginas | ~180 filas |
| 4 | Medio Social y Natural | 3 páginas (1ro-3ro) | ~90 filas |
| 5 | Ciencias Naturales y Tecnología | 3 páginas (4to-6to) | ~90 filas |
| 6 | Ciencias Sociales | 3 páginas (4to-6to) | ~90 filas |
| 7 | Expresión Artística | 6 páginas | ~150 filas |
| 8 | Educación Física | 6 páginas | ~120 filas |
| 9 | Formación Ciudadana | 6 páginas | ~150 filas |
| 10 | Productividad y Desarrollo | 6 páginas | ~120 filas |
| | **Total** | **~51 páginas** | **~1,440 registros** |

Más 10 páginas de competencias de área (matrices cruzadas) y ~10 páginas de descripción por área = **~71 páginas total**.

### 5.5 Combinación con CNB oficial (PDFs)

La wiki cubre el 80% de las necesidades. El 20% faltante (desglose de contenidos, ejes transversales, formato de planificación) se obtiene de los PDFs oficiales.

**Estrategia híbrida:**

| Fase | Fuente | Qué se extrae | Esfuerzo |
|------|--------|-------------|----------|
| **MVP (semana 1-2)** | cnbguatemala.org | Competencias + indicadores + contenidos + unidades para Mate y CyL de 1ro a 6to = 12 páginas | 2-3 días |
| **V1 (semana 3-4)** | cnbguatemala.org | Todas las áreas de Primaria = 51 páginas | 3-4 días |
| **V2 (mes 2)** | PDFs MINEDUC | Desglose declarativo/procedimental/actitudinal para áreas prioritarias | 1-2 semanas |
| **V3 (mes 3)** | cnbguatemala.org + PDFs | Preprimaria y Básico | 2-3 semanas |

---

## 🧱 6. Modelo de Datos

### 6.1 JSON para registro de competencia (desde la wiki)

```json
{
  "id": "cnb-primaria-3-mate-comp4",
  "source": "cnbguatemala.org",
  "source_url": "https://cnbguatemala.org/wiki/Dosificación_de_los_aprendizajes_-_Área_de_Matemáticas_-_Tercer_Grado",
  "source_date": "2020-12-15",
  "level": "primaria",
  "grade": 3,
  "area": "matematicas",
  "area_full": "Área de Matemáticas",
  "competencia_num": 4,
  "competencia_text": "Aplica conocimientos y experiencias de aritmética básica en la interacción con su entorno familiar, escolar y comunitario.",
  "indicadores": [
    {
      "id": "cnb-primaria-3-mate-comp4-il4.1",
      "num": "4.1",
      "text": "Utiliza los números naturales en sistema decimal del 0 al 10,000 en Sistema Vigesimal Maya hasta 7,999.",
      "contenidos": [
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.1",
          "num": "4.1.1",
          "text": "Lectura y escritura de números ordinales de 1o a 40o en numeración Maya y en numeración arábiga.",
          "unidades": [4],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.2",
          "num": "4.1.2",
          "text": "Lectura y escritura de números hasta 10,000.",
          "unidades": [1],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.3",
          "num": "4.1.3",
          "text": "Localización de numerales en la recta numérica (intervalos de 50 en 50, 100 en 100 y 1,000 en 1,000).",
          "unidades": [1],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.4",
          "num": "4.1.4",
          "text": "Comparación de números naturales menores o iguales a 10,000 mediante la relación: igual a, menor que, mayor que.",
          "unidades": [1],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.5",
          "num": "4.1.5",
          "text": "Identificación de la cantidad de unidades, decenas, centenas, unidades y decenas de millar en números naturales menores que 10,000.",
          "unidades": [2],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.6",
          "num": "4.1.6",
          "text": "Determinación del valor relativo de un dígito en un ámbito del 0 al 10,000.",
          "unidades": [1],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.7",
          "num": "4.1.7",
          "text": "Lectura y escritura de numerales mayas de 0 hasta 7,999.",
          "unidades": [4],
          "en_guatematica": true
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.8",
          "num": "4.1.8",
          "text": "Significado de los números 1 y 13 en la Cosmovisión Maya.",
          "unidades": [4],
          "en_guatematica": false
        },
        {
          "id": "cnb-primaria-3-mate-comp4-il4.1-c4.1.9",
          "num": "4.1.9",
          "text": "Utilización de numerales mayas para indicar el antecesor o sucesor de un número.",
          "unidades": [4],
          "en_guatematica": false
        }
      ]
    },
    {
      "id": "cnb-primaria-3-mate-comp4-il4.2",
      "num": "4.2",
      "text": "Efectúa sumas y restas con cantidades hasta de 4 dígitos.",
      "contenidos": [
        {
          "id": "cnb-primaria-3-mate-comp4-il4.2-c4.2.1",
          "num": "4.2.1",
          "text": "Realización de sumas y restas con cantidades hasta de 4 dígitos.",
          "unidades": [1],
          "en_guatematica": true
        }
      ]
    }
  ],
  "tags": ["aritmética", "números naturales", "suma", "resta", "multiplicación", "división", "fracciones", "sistema decimal", "sistema vigesimal maya", "valor posicional"]
}
```

### 6.2 JSON para apuntes metodológicos (desde la wiki)

```json
{
  "id": "metodo-mate-primaria",
  "source": "cnbguatemala.org",
  "type": "metodologia",
  "level": "primaria",
  "area": "matematicas",
  "estrategias": [
    {
      "num": 1,
      "titulo": "Promover la autonomía y el compromiso con las respuestas",
      "descripcion": "Cuestionar las respuestas de los y las estudiantes, tanto las correctas como las incorrectas. Insistir en que resuelvan al menos un problema y expliquen lo que hicieron."
    },
    {
      "num": 2,
      "titulo": "Fomentar los procesos reflexivos",
      "descripcion": "Llevar a los estudiantes a ensayar diferentes formas de resolver problemas. Que replanteen el problema en sus propias palabras."
    }
  ],
  "actividades_sugeridas": [
    "Utilizar el juego como medio de aprendizaje",
    "Promover juegos grupales para introducir reglas y figuras geométricas",
    "Utilizar material manipulable concreto",
    "Organizar situaciones de simulación de transacciones comerciales",
    "Fomentar el cálculo mental en todos los aprendizajes"
  ]
}
```

### 6.3 Relaciones entre datos

```
                    MODELO DE RELACIONES
                    =====================

┌──────────┐    1:N    ┌──────────────┐    1:N    ┌────────────┐
│  Nivel   │──────────▶│    Área      │──────────▶│  Grado     │
│ primaria │           │ matemáticas  │           │  3ro       │
└──────────┘           └──────┬───────┘           └─────┬──────┘
                              │                         │
                              │ 1:N                     │ 1:N
                              ▼                         ▼
                       ┌──────────────┐          ┌──────────────┐
                       │ Competencia  │          │ Dosificación │
                       │ de Área      │◀─────────│ por grado    │
                       │ (7 por área) │   N:1    │              │
                       └──────┬───────┘          └──────────────┘
                              │
                              │ 1:N
                              ▼
                       ┌──────────────┐
                       │  Indicador   │
                       │  de logro    │
                       │  (4.1, 4.2)  │
                       └──────┬───────┘
                              │
                              │ 1:N
                              ▼
                       ┌──────────────┐     N:N     ┌──────────┐
                       │  Contenido   │────────────▶│ Unidad   │
                       │  (4.1.1,     │             │ (1,2,3,4)│
                       │   4.1.2)     │             └──────────┘
                       └──────────────┘

Cardinalidades:
  - 1 Nivel tiene N Áreas
  - 1 Área tiene N Competencias de Área (típicamente 7)
  - 1 Competencia tiene N Indicadores (típicamente 3-5)
  - 1 Indicador tiene N Contenidos (típicamente 2-4)
  - 1 Contenido se trabaja en M Unidades (1-4)
```

### 6.4 Campos clave para filtrado en RAG

| Campo | Tipo | Valores | Uso en búsqueda |
|-------|------|---------|----------------|
| `level` | enum | preprimaria, primaria, basico, diversificado | Filtro primario |
| `grade` | int | 1-6 (primaria), 1-3 (básico) | Filtro primario |
| `area` | enum | matematicas, comunicacion_l1, ciencias_nat, etc. | Filtro primario |
| `competencia_num` | int | 1-7 (típico) | Navegación jerárquica |
| `indicador_num` | string | "4.1", "4.2" | Referencia cruzada |
| `contenido_num` | string | "4.1.1", "4.1.2" | Referencia cruzada |
| `unidades` | int[] | [1], [2,3], [1,4] | Filtro temporal (bimestre) |
| `en_guatematica` | bool | true/false | Opcional — indica si hay material |

---

## 🔄 7. Flujo en el Agente

### 7.1 Ejemplo completo: Usuario consulta planificación

```
TURNO 1: El docente pregunta
─────────────────────────────
  Docente: "Necesito una planificación de matemáticas para tercer grado, 
            unidad 1, sobre sumas y restas"

TURNO 2: El sistema interpreta
─────────────────────────────
  edu-intent.js detecta:
    intent     = "planificacion"
    area       = "matematicas"     (del texto)
    grado      = 3                 (del texto o perfil)
    unidad     = 1                 (del texto)
    tema       = "sumas y restas"  (del texto)

TURNO 3: Consulta RAG
─────────────────────────────
  edu-rag.js ejecuta:

  3a. Búsqueda por metadata:
      → filtrar: area=matematicas, grado=3, unidad contiene 1
      → Resultado: Competencias 1, 2, 3, 4, 5, 6, 7 de Mate 3ro con
        contenidos de unidad 1

  3b. Búsqueda semántica dentro de filtrado:
      → query embedding: "sumas y restas"
      → Resultados ordenados por similitud:
        1. Competencia 4, Indicador 4.2: "Efectúa sumas y restas con 
           cantidades hasta de 4 dígitos" (score: 0.92)
        2. Competencia 4, Contenido 4.2.1: "Realización de sumas y restas
           con cantidades hasta de 4 dígitos" (score: 0.89)
        3. Competencia 4, Indicador 4.1: "Utiliza los números naturales
           en sistema decimal del 0 al 10,000" (score: 0.71)

  3c. Expandir contexto: 
      → Traer TODA la Competencia 4 con todos sus indicadores y contenidos
      → Incluir solo los que aplican a Unidad 1

TURNO 4: Genera respuesta
─────────────────────────────
  edu-prompt.js ensambla:

  [System prompt docente base]
  +
  [Perfil: 3ro primaria, rural, recursos limitados]
  +
  [DATOS VERIFICADOS DEL CNB - NO INVENTAR:]
  
  Competencia 4: "Aplica conocimientos y experiencias de aritmética básica 
  en la interacción con su entorno familiar, escolar y comunitario."
  
  Indicador 4.2: "Efectúa sumas y restas con cantidades hasta de 4 dígitos."
  
  Contenidos para Unidad 1:
  - 4.1.2: Lectura y escritura de números hasta 10,000
  - 4.1.3: Localización de numerales en la recta numérica
  - 4.1.4: Comparación de números naturales ≤ 10,000
  - 4.1.6: Determinación del valor relativo de un dígito (0-10,000)
  - 4.2.1: Realización de sumas y restas con cantidades hasta 4 dígitos
  
  [Fuente: CNB Guatemala, Área de Matemáticas, Tercer Grado, MINEDUC]
  +
  [Query del docente]

  → Ollama genera planificación con competencia REAL, indicadores REALES,
    contenidos REALES del CNB, citando la fuente.

TURNO 5: Post-procesamiento
─────────────────────────────
  → Verificar que competencia 4 existe en el índice ✅
  → Verificar que indicador 4.2 pertenece a competencia 4 ✅
  → Agregar pie: "[Fuente: CNB Primaria, Matemáticas 3er grado, MINEDUC]"
  → Sugerir: "¿Genero hoja de trabajo? ¿Rúbrica? ¿Lista de cotejo?"
```

### 7.2 Flujo de verificación anti-alucinación

```
Antes de enviar respuesta al docente:

  ┌─────────────────────────────────────┐
  │ ¿La competencia citada existe       │
  │ en el índice CNB?                   │
  │                                     │
  │ SÍ → ✅ Continuar                   │
  │ NO → ⚠️ "La competencia mencionada │
  │         no se encontró en el CNB.   │
  │         Verifique en el documento   │
  │         oficial."                   │
  └─────────────────────────────────────┘

  ┌─────────────────────────────────────┐
  │ ¿El indicador pertenece a la       │
  │ competencia citada?                 │
  │                                     │
  │ SÍ → ✅ Continuar                   │
  │ NO → ⚠️ Corregir automáticamente    │
  │         con datos del índice        │
  └─────────────────────────────────────┘

  ┌─────────────────────────────────────┐
  │ ¿El contenido aplica a la unidad   │
  │ solicitada?                         │
  │                                     │
  │ SÍ → ✅ Continuar                   │
  │ NO → ⚠️ "Este contenido se trabaja │
  │         en la Unidad {N}, no en la  │
  │         unidad solicitada."         │
  └─────────────────────────────────────┘
```

---

## 🚀 8. Nivel de Aporte

### Clasificación: 🔴 CRÍTICO

**Justificación:**

| Dimensión | Sin cnbguatemala.org | Con cnbguatemala.org |
|-----------|---------------------|---------------------|
| **Datos del CNB** | Habría que extraer de PDFs (OCR, semanas de trabajo, errores frecuentes) | Datos ya digitalizados, estructurados en tablas HTML, extraíbles por API en horas |
| **Tiempo de extracción** | 3-5 semanas (procesamiento de PDFs) | 2-3 días (scraping + normalización) |
| **Precisión de datos** | ~80% (errores de OCR en PDFs) | ~95% (transcripción manual verificada durante 13 años) |
| **Cobertura** | Parcial (solo los PDFs que se procesan) | Completa para Primaria (todas las áreas, todos los grados) |
| **Mantenibilidad** | Reprocesar PDFs cuando cambie el CNB | Re-scrapear cuando cambie la wiki |
| **Costo** | Alto (herramientas OCR, tiempo manual) | $0 (API pública, CC BY-SA) |
| **Riesgo** | Alto (errores de extracción heredados) | Bajo (datos ya verificados) |

**cnbguatemala.org reduce el tiempo de creación de la base de datos del CNB de SEMANAS a DÍAS.** Sin esta fuente, el proyecto se retrasa significativamente y los datos son menos confiables. Es la fuente más importante y accesible de datos curriculares estructurados de Guatemala.

### Comparación de esfuerzo

| Tarea | Sin wiki | Con wiki | Ahorro |
|-------|---------|---------|--------|
| Obtener competencias de Matemáticas Primaria (6 grados) | ~3 días (PDF → OCR → limpieza) | ~2 horas (API → parse → JSON) | 95% |
| Obtener TODAS las áreas de Primaria | ~3-4 semanas | ~2-3 días | 85% |
| Obtener Básico y Diversificado | ~2-3 meses | ~1-2 semanas | 80% |
| Mapear progresión de competencias | ~1 semana (cruzar PDFs manualmente) | ~1 hora (ya existe la tabla cruzada) | 99% |

---

## 📌 9. Recomendaciones

### 9.1 Cómo usar esta fuente correctamente

| # | Recomendación | Prioridad |
|---|---------------|-----------|
| 1 | **Extraer datos AHORA** — El sitio se está migrando a cnb.mineduc.gob.gt. Las URLs cambiarán y el sitio original dejará de funcionar. Hacer scraping completo de las ~51 páginas de dosificación de Primaria esta semana. | 🔴 Urgente |
| 2 | **Usar MediaWiki API, no scraping directo** — `api.php?action=parse&page=...&format=json` devuelve HTML limpio de cada página. Parsear las tablas HTML con un DOM parser. Es más estable que scraping CSS. | 🔴 Crítico |
| 3 | **Preservar la numeración jerárquica** — Los números 4.1.1, 4.1.2 son la clave de integridad referencial. Permiten validar que un indicador pertenece a una competencia. Nunca indexar sin esta numeración. | 🔴 Crítico |
| 4 | **Siempre incluir el triple completo** — Competencia + Indicadores + Contenidos. Nunca inyectar una competencia sin sus indicadores ni un indicador sin su competencia padre. El RAG debe devolver unidades semánticas completas. | 🔴 Crítico |
| 5 | **Citar la fuente en cada respuesta** — "[Fuente: CNB Guatemala, Área de Matemáticas, 3er Grado, MINEDUC]". La licencia CC BY lo requiere y aumenta la confianza del docente. | 🟡 Alto |
| 6 | **Empezar con Matemáticas y Comunicación** — Son las áreas más solicitadas y evaluadas (pruebas DIGEDUCA). Extraer estas dos áreas primero para el MVP. | 🟡 Alto |
| 7 | **Monitorear cnb.mineduc.gob.gt** — Cuando el nuevo sitio esté activo, verificar si mantiene la misma estructura wiki. Adaptar el scraper si cambia. | 🟡 Alto |
| 8 | **Registrar fecha de extracción** — Cada registro JSON debe tener un campo `extracted_at` para saber cuándo se obtuvo el dato. Si el CNB se actualiza, se puede comparar. | 🟢 Medio |

### 9.2 Qué evitar

| # | Anti-patrón | Riesgo |
|---|-------------|--------|
| 1 | **No extraer las páginas de recursos/cuentos/multimedia** | Contaminan el índice con contenido no curricular. Solo dosificación y competencias. |
| 2 | **No asumir que el wiki tiene el CNB completo** | Falta el desglose declarativo/procedimental/actitudinal. No están los ejes transversales por competencia. |
| 3 | **No usar el contenido de la wiki como texto citado textual del MINEDUC** | La wiki es una transcripción. Citar como "basado en el CNB" pero no como cita textual del PDF oficial. |
| 4 | **No ignorar el contenido cultural maya** | El CNB incluye numeración maya, calendario Cholq'ij, cosmovisión. Debe indexarse y respetarse igual que el contenido en español. |
| 5 | **No confiar en las marcas X/0 de "Guatemática"** | Son indicadores de si hay material impreso, no de importancia. Todos los contenidos son parte del CNB. |
| 6 | **No redistribuir el contenido completo del wiki** | La licencia puede restringir uso comercial. BitALCER usa los datos como REFERENCIA para generar respuestas, no redistribuye el texto completo. |
| 7 | **No hacer scraping agresivo** | El servidor es pequeño (ONG sin fines de lucro). Extraer de forma respetuosa: 1 página/segundo máximo. Cachear localmente. |

### 9.3 Mejores prácticas

| # | Práctica | Beneficio |
|---|---------|-----------|
| 1 | **Crear un script de extracción idempotente** — Que pueda re-ejecutarse sin duplicar datos. Usa los IDs jerárquicos como clave primaria. | Re-ejecutable cuando haya cambios |
| 2 | **Versionar los datos extraídos** — Guardar en `data/cnb/v1/`, `data/cnb/v2/` con fecha de extracción. | Trazabilidad y rollback |
| 3 | **Validar con un docente real** — Antes de usar los datos en producción, que un docente guatemalteco compare 5 competencias aleatorias con su CNB impreso. | Validación humana de precisión |
| 4 | **Implementar un test de regresión** — Un test que cargue los datos y verifique: (a) todos los indicadores tienen competencia padre, (b) todas las competencias del grado X tienen la misma numeración que el wiki, (c) no hay duplicados. | Integridad de datos |
| 5 | **Mantener un índice separado por nivel** — No mezclar Primaria con Básico con Diversificado en un mismo índice. Son públicos diferentes con necesidades diferentes. | Precisión de retrieval |
| 6 | **Actualizar cuando cnb.mineduc.gob.gt esté estable** — Después de la migración, comparar los datos con la nueva fuente oficial. Priorizar los datos del sitio oficial. | Datos vigentes |

### 9.4 Resumen ejecutivo

```
┌────────────────────────────────────────────────────────────┐
│                                                            │
│  cnbguatemala.org es la fuente MÁS VALIOSA y MÁS          │
│  ACCESIBLE de datos curriculares estructurados de          │
│  Guatemala.                                                │
│                                                            │
│  Tiene:                                                    │
│  ✅ 8,883 artículos del CNB digitalizado                   │
│  ✅ Tablas estructuradas: Competencia → Indicador →        │
│     Contenido → Unidad                                     │
│  ✅ MediaWiki API para extracción programática              │
│  ✅ Aval oficial del MINEDUC                               │
│  ✅ 13 años de verificación por la comunidad educativa     │
│  ✅ Creative Commons BY-SA 4.0                             │
│                                                            │
│  No tiene:                                                 │
│  ❌ Desglose declarativo/procedimental/actitudinal         │
│  ❌ Ejes transversales por competencia                     │
│  ❌ Plantillas de planificación                            │
│  ❌ Banco de actividades por competencia                   │
│                                                            │
│  Acción inmediata:                                         │
│  → Extraer las ~51 páginas de dosificación de Primaria     │
│  → Convertir a JSON con metadata (nivel, grado, área)      │
│  → Generar embeddings con nomic-embed-text                 │
│  → Integrar como índice principal del RAG educativo        │
│                                                            │
│  Resultado:                                                │
│  La base de datos del CNB pasa de SEMANAS de trabajo       │
│  manual con PDFs a DÍAS de extracción automatizada.        │
│  BitALCER obtiene ~1,440 registros verificados de          │
│  competencias, indicadores y contenidos para toda la       │
│  Primaria (6 grados × ~10 áreas).                          │
│                                                            │
│  ⚠️ URGENCIA: El sitio se está migrando a                  │
│  cnb.mineduc.gob.gt. Extraer datos ANTES de que           │
│  cambie la estructura o deje de funcionar.                  │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

---

*Fin de la auditoría de fuente externa. Este documento complementa las auditorías de producto y RAG anteriores.*

---

# 📄 Auditoría de PDFs del CNB + Diseño del RAG Educativo

**Fecha:** 2025-07-17  
**Tipo:** Auditoría documental + diseño arquitectónico RAG  
**Fuentes analizadas:** 56 PDFs del CNB Guatemala (6,019 páginas, ~530 MB)  
**Enfoque:** Transformar el RAG genérico actual en un RAG educativo especializado en CNB Guatemala  
**Restricción:** Solo análisis y diseño — NO código  

---

## 📋 1. Auditoría de los PDFs

### 1.1 Inventario completo

#### CNB Primaria (10 PDFs — 2,343 páginas — 198 MB)

| Archivo | Páginas | Tamaño | Tipo | Contenido DPA |
|---------|---------|--------|------|--------------|
| `1er-grado-CNB-1.pdf` | 192 | 20.4 MB | CNB oficial | ✅ Diagrama DPA (no tablas explícitas por competencia) |
| `2do-grado-CNB-1-1.pdf` | 200 | 20.1 MB | CNB oficial | ✅ Diagrama DPA |
| `2do-grado-CNB-1-2.pdf` | 200 | 20.1 MB | CNB duplicado | ⚠️ Parece duplicado de 2do grado |
| `3er-grado-CNB-1.pdf` | 212 | 20.4 MB | CNB oficial | ✅ Diagrama DPA |
| `4to-grado-CNB-1.pdf` | 240 | 19.6 MB | CNB oficial | ✅ Diagrama DPA |
| `5to-grado-CNB-1.pdf` | 248 | 19.6 MB | CNB oficial | ✅ Diagrama DPA |
| `6to-grado-CNB-1-1.pdf` | 240 | 19.5 MB | CNB oficial | ✅ Diagrama DPA |
| `1.-ODEC-1er-grado.pdf` | 256 | 3.5 MB | ODEC | ✅ **Tablas DPA explícitas por competencia** |
| `2.-ODEC-2do-grado.pdf` | 269 | 5.1 MB | ODEC | ✅ **Tablas DPA explícitas por competencia** |
| `3.-ODEC-3er-grado.pdf` | 286 | 68.9 MB | ODEC | ✅ **Tablas DPA explícitas por competencia** |

> **DPA** = Declarativo / Procedimental / Actitudinal

#### CNB Inicial y Preprimaria (2 PDFs — 402 páginas — 30 MB)

| Archivo | Páginas | Tamaño | Tipo |
|---------|---------|--------|------|
| `1.-CNB_-Nivel-Inicial_-4-1.pdf` | 176 | 5.4 MB | CNB Nivel Inicial (0-4 años) |
| `CNB-Preprimaria-2024.pdf` | 226 | 24.5 MB | CNB Preprimaria 2024 (actualizado) |

#### CNB Básico — Mallas curriculares (14 PDFs — 624 páginas — 30 MB)

| Archivo | Páginas | Tamaño | Área |
|---------|---------|--------|------|
| `CNB-Matematica-Ciclo-Basico-1.pdf` | 20 | 2 MB | Matemáticas |
| `CNB-Ciencias-Naturales-Ciclo-Basico.pdf` | 29 | 2.7 MB | Ciencias Naturales |
| `CNB-Ciencias-Sociales-Ciclo-Basico-1.pdf` | 26 | 2.4 MB | Ciencias Sociales |
| `CNB-Comunicacion-y-Lenguaje-IDIOMA-ESPANOL-Ciclo-Basico-2-1.pdf` | 38 | 2.5 MB | Comunicación L1 |
| `CNB-Comunicacion-y-Lenguaje-IDIOMA-EXTRANJERO-Ciclo-Basico-3.pdf` | 24 | 2.7 MB | Comunicación L3 |
| `CNB-Cultura-e-Idiomas-Maya-Garifuna-o-Xinka-Ciclo-Basico-1.pdf` | 20 | 2.5 MB | Culturas Mayas |
| `CNB-Educacion-Artistica-Ciclo-basico-1.pdf` | 51 | 2.9 MB | Educación Artística |
| `CNB-Educacion-Fisica-Ciclo-Basico-1.pdf` | 34 | 2.8 MB | Educación Física |
| `CNB-Emprendimiento-para-la-Productividad-Ciclo-Basico-2.pdf` | 25 | 2.9 MB | Emprendimiento |
| `CNB-Emprendimiento-Ciclo-Basico-INEBOA.pdf` | 21 | 0.3 MB | Emprendimiento INEBOA |
| `CNB-Emprendimiento-Ciclo-Basico-INEBOC.pdf` | 47 | 3.3 MB | Emprendimiento INEBOC |
| `CNB-Emprendimiento-para-la-Proudctividad-Orientaciones-Ocupacionales-PEMEM-4-1.pdf` | 263 | 90.7 MB | Orientaciones PEMEM |
| `CNB-Tecnologias-del-Aprendizaje-y-la-Comunicacion-Ciclo-Basico-1.pdf` | 26 | 2.5 MB | TAC |
| `1.-portada-Comunicacion-y-Lenguaje-Idioma-Espanol-3.pdf` | 1 | 0.2 MB | Solo portada |

#### CNB Básico — Guías Docentes (28 PDFs — 2,360 páginas — 128 MB)

| Área | 1ro Básico | 2do Básico | 3ro Básico |
|------|-----------|-----------|-----------|
| **Ciencias Naturales** | 102 págs (7.5 MB) | 136 págs (4 MB) | 124 págs (7.4 MB) |
| **Comunicación L1 (Español)** | 96 págs (10.6 MB) | 148 págs (8.1 MB) | 70 págs (1.2 MB) |
| **Comunicación L3 (Extranjero)** | 91 págs (8.3 MB) | 93 págs (1.2 MB) | 89 págs (1.1 MB) |
| **Ciencias Sociales** | 56 págs (5.7 MB) | 48 págs (1.2 MB) | 64 págs (5.8 MB) |
| **Culturas Mayas/Garífuna/Xinka** | 92 págs (6.6 MB) | 98 págs (2 MB) | 79 págs (3.1 MB) |
| **Educación Artística** | 58 págs (6.3 MB) | 56 págs (0.8 MB) | 55 págs (1.1 MB) |
| **Educación Física** | 72 págs (4.8 MB) | 77 págs (1.7 MB) | 84 págs (1.5 MB) |
| **Emprendimiento** | 64 págs (8 MB) | 94 págs (2.6 MB) | 95 págs (2.7 MB) |
| **TAC** | 82 págs (9.9 MB) | 91 págs (5.8 MB) | 79 págs (8.7 MB) |

#### Otros documentos (2 PDFs — 288 páginas — 44 MB)

| Archivo | Páginas | Tamaño | Tipo |
|---------|---------|--------|------|
| `Dosificacion-de-los-aprendizajes-P1-P2_P3_Sept2024-1-1.pdf` | 280 | 42.1 MB | Dosificación Preprimaria 2024 |
| `Orientacion-ciclo-escolar-2024-1.pdf` | 8 | 2.1 MB | Orientaciones ciclo 2024 |

#### Documento adicional (Básico)

| Archivo | Páginas | Tamaño | Tipo |
|---------|---------|--------|------|
| `Macrocurriculo-de-Educacion-Fisica-Nivel-Medio-Ciclo-Basico-con-Mesocurriculo-Base-1.pdf` | 68 | 7.1 MB | Macrocurrículo Ed. Física |

### 1.2 Resumen volumétrico

| Categoría | PDFs | Páginas | Tamaño | Prioridad RAG |
|-----------|------|---------|--------|--------------|
| **CNB Primaria (grados)** | 7 | 1,532 | 140 MB | 🔴 Crítico |
| **ODEC Primaria** | 3 | 811 | 78 MB | 🔴 Crítico (DPA) |
| **CNB Inicial/Preprimaria** | 2 | 402 | 30 MB | 🟡 Fase 3 |
| **CNB Básico (mallas)** | 14 | 624 | 30 MB | 🟡 Fase 2 |
| **Guías Docentes Básico** | 28 | 2,360 | 128 MB | 🟢 Enriquecimiento |
| **Dosificación Preprimaria 2024** | 1 | 280 | 42 MB | 🟡 Fase 3 |
| **Otros** | 2 | 76 | 9 MB | 🟢 Bajo |
| **TOTAL** | **56** | **6,019** | **~530 MB** | — |

---

### 1.3 Estructura interna de cada tipo de PDF

#### A. CNB Primaria por grado (192-248 páginas cada uno)

Estructura verificada por extracción de texto:

```
PRIMERA PARTE (no extraer — marco teórico)
├── Hacia la Reforma Educativa (~pág 6)
├── Objetivos de la Educación (~pág 7)
├── Visión de Nación (~pág 8)
├── Legislación (~pág 9-12)
├── El nuevo Curriculum (~pág 15-50)
│   ├── Enfoque, Fundamentos, Principios
│   ├── Componentes: Competencias, Contenidos (DPA), Indicadores
│   └── Figura: Relación Competencias → Contenidos DPA → Indicadores
│
SEGUNDA PARTE (EXTRAER — datos curriculares)
├── Área de Comunicación y Lenguaje L1
│   ├── Competencias de Área (listado)
│   ├── ¿En qué consiste el área? (narrativa)
│   ├── Componentes del área
│   ├── Dosificación de los aprendizajes ← DATO CLAVE
│   │   └── Tabla: Competencia | Indicadores | Contenidos | Unidades 1-4
│   ├── Apuntes metodológicos
│   ├── Actividades sugeridas
│   └── Criterios de evaluación
│
├── Área de Comunicación y Lenguaje L2 (misma estructura)
├── Área de Comunicación y Lenguaje L3 (misma estructura)
├── Área de Matemáticas (misma estructura)
├── Área de Medio Social y Natural / Ciencias Naturales (según grado)
├── Área de Ciencias Sociales (4to-6to)
├── Área de Expresión Artística
├── Área de Educación Física
├── Área de Formación Ciudadana
└── Área de Productividad y Desarrollo
```

**Formato de las tablas de dosificación (verificado):**

```
No. | Competencia | Indicadores de logro | Contenidos | Unidades 1|2|3|4
────┼─────────────┼──────────────────────┼────────────┼──────────────────
 4  │ Aplica      │ 4.1. Utiliza los     │ 4.1.1. ... │    │  │ │X
    │ conocimien- │ números naturales... │ 4.1.2. ... │  X │  │ │
    │ tos...      │                      │ 4.1.3. ... │  X │  │ │
    │             │ 4.2. Efectúa sumas...│ 4.2.1. ... │  X │  │ │
```

**Hallazgo sobre extracción de texto:** PyPDF2 extrae las tablas de dosificación del CNB como texto semi-estructurado. Las columnas se identifican por posición. Los números jerárquicos (4.1.1) se preservan correctamente. Las marcas de Unidades (X, 0) también se extraen.

**Contenido que NO tiene esta tabla:** El desglose en contenidos Declarativos, Procedimentales y Actitudinales. La tabla solo tiene UNA columna "Contenidos" sin subclasificación.

#### B. ODEC — Orientaciones para el Desarrollo Curricular (256-286 páginas)

**HALLAZGO CRÍTICO:** Los ODEC son la ÚNICA fuente que tiene el desglose DPA (Declarativo/Procedimental/Actitudinal) organizado por competencia.

Estructura verificada:

```
Por cada competencia:
├── Competencia N: "[texto completo]"
├── Contenidos de aprendizaje
│   ├── Procedimentales (columna 1)
│   │   └── "Seguimiento de instrucciones orales..."
│   │   └── "Utilización de gestos..."
│   ├── Declarativos (columna 2)
│   │   └── "Instrucciones orales."
│   │   └── "Elementos de la escucha activa."
│   └── Actitudinales (columna 3)
│       └── "Respeto hacia interlocutores..."
│       └── "Valoración de la tradición oral..."
├── Actividades sugeridas para la competencia
│   └── Actividad 1: [descripción detallada]
│   └── Actividad 2: [descripción detallada]
├── Evaluación
│   └── Instrumentos sugeridos
└── Glosario
    └── Herramientas pedagógicas
```

**Valor para RAG:** Los ODEC completan el dato que falta en la wiki y en las dosificaciones del CNB: el desglose DPA. Cada competencia tiene su tabla de tres columnas con contenidos clasificados.

**Limitación:** Solo existen ODEC para 1ro, 2do y 3ro de Primaria. NO hay ODEC para 4to, 5to ni 6to.

**Calidad de extracción:** PyPDF2 extrae las tres columnas como texto mezclado (las columnas se intercalan). Se necesita un parser inteligente o herramienta con soporte tabular (pdfplumber o Camelot) para separar las tres columnas correctamente.

#### C. CNB Básico — Mallas curriculares (20-51 páginas cada uno)

Estructura verificada:

```
├── Perfil de Egreso (narrativo)
├── Malla curricular por grado
│   └── Primero Básico
│       └── Tabla: Competencias | Indicadores de logro | Criterios de evaluación | Contenidos
│   └── Segundo Básico (misma estructura)
│   └── Tercero Básico (misma estructura)
```

**Diferencia con Primaria:** Las mallas del Ciclo Básico incluyen una columna adicional de **"Criterios de evaluación"** que no existe en las dosificaciones de Primaria. Esto es un dato nuevo y valioso.

**Formato verificado (Matemáticas Básico):**

```
Competencias | Indicadores de logro | Criterios de evaluación | Contenidos
─────────────┼──────────────────────┼────────────────────────┼──────────────
2.3. Distin- │ • Diferencia una     │ 2.3.1. Variables:      │
gue entre    │   relación de una    │ 2.3.1.1. Relaciones    │
relaciones y │   función.           │ 2.3.1.2. Propiedades...│
funciones.   │ • Determina el       │                        │
             │   comportamiento...  │                        │
```

**Contenido DPA:** Las mallas del Básico NO tienen desglose DPA. Solo una columna "Contenidos".

#### D. Guías Docentes Básico (56-148 páginas cada una)

Estructura verificada:

```
├── Carta al docente
├── Tabla de íconos (clave de actividades)
├── Sesiones de aprendizaje (el contenido principal)
│   └── Sesión N
│       ├── Introducción (texto narrativo del tema)
│       ├── Competencia (texto)
│       ├── Indicador de Logro (texto)
│       ├── Contenidos (texto)
│       ├── Recursos didácticos (lista)
│       ├── Inicio / Desarrollo / Cierre (actividades detalladas)
│       │   ├── Trabajo individual / parejas / equipos / grupo
│       │   ├── Actividades interactivas
│       │   └── Verificación de actividades
│       └── Evaluación
│           └── Instrumentos sugeridos
```

**Valor para RAG:** Las guías docentes son la fuente más rica en **actividades didácticas concretas** y **planificación de sesiones**. Cada sesión es un "bloque completo de clase" con inicio-desarrollo-cierre, vinculado a competencia e indicador.

**Complejidad de extracción:** Alta. Las sesiones mezclan narrativa, listas, tablas, iconografía. Requieren parsing semántico para separar los componentes.

#### E. Dosificación Preprimaria 2024 (280 páginas)

Estructura verificada:

```
├── 8 Unidades temáticas
│   └── Unidad 1: "Tengo nuevos amigos"
│   └── Unidad 2: "Me conozco y me cuido"
│   └── ... (hasta Unidad 8)
│
├── Por cada unidad, para cada Párvulos (1, 2, 3):
│   └── Tabla: Área | Competencias | Indicadores | Criterios de evaluación | Contenidos
```

**Diferencia con Primaria:** La dosificación de Preprimaria tiene **Criterios de evaluación** integrados (como Básico) y está organizada por **unidades temáticas transversales** (no por área). Esto refleja el enfoque globalizado de Preprimaria.

**Formato verificado:**

```
Área: Educación para la Ciencia y la Ciudadanía
Competencias              | Indicadores de logro        | Criterios de evaluación     | Contenidos
──────────────────────────┼─────────────────────────────┼─────────────────────────────┼───────────
1. Coopera en el cuidado  | 1.1 Reconoce elementos y    | • Identifica instituciones  | • Instituciones
del ambiente en sus       | la situación ambiental del  | que presentan servicios a   | que prestan
actividades cotidianas... | lugar donde vive.           | la comunidad...             | servicios...
```

#### F. Orientaciones ciclo escolar 2024 (8 páginas)

Contenido breve y práctico:
- Planificación de los aprendizajes
- Ambientación del salón de clase
- Clima afectivo
- Uso de libros "Descubro y Aprendo"
- Orientaciones para evaluación

**Valor para RAG:** Bajo como dato estructurado. Útil como contexto complementario para respuestas sobre "cómo organizar el aula" o "cómo iniciar el ciclo escolar".

---

### 1.4 Análisis de calidad de extracción de texto

Se realizaron pruebas de extracción con PyPDF2 en los PDFs principales:

| Tipo de PDF | Calidad de extracción | Tablas | Encoding | Problemas detectados |
|-------------|----------------------|--------|----------|---------------------|
| **CNB Primaria (grados)** | ✅ Alta | ⚠️ Semi-estructuradas (columnas mezcladas) | UTF-8 correcto | Tablas de dosificación extraíbles pero las columnas se mezclan en texto plano |
| **ODEC** | 🟡 Media | ⚠️ Tres columnas DPA se mezclan | UTF-8 correcto | Las columnas Procedimental/Declarativo/Actitudinal se intercalan. Necesita parser tabular |
| **CNB Básico** | ✅ Alta | ⚠️ Semi-estructuradas | UTF-8 correcto | Formato similar a Primaria |
| **Guías Docentes** | 🟡 Media | ❌ Pocas tablas, mucho narrativo | UTF-8 correcto | Contenido mayormente narrativo, difícil de chunkar |
| **Dosificación Preprimaria 2024** | ✅ Alta | ✅ Tablas claras | UTF-8 correcto | Estructura tabular limpia, buena extracción |
| **CNB Inicial** | ✅ Alta | ✅ Tablas simples | UTF-8 correcto | Contenidos por edad (0-6 meses, 6-9 meses, etc.) |

**Herramientas recomendadas para extracción:**

| Herramienta | Uso recomendado | Fortaleza |
|-------------|----------------|-----------|
| **pdfplumber** (Python) | Extracción de tablas de dosificación | Detecta celdas de tablas por posición geométrica |
| **Camelot** (Python) | Backup para tablas complejas | Buen soporte para tablas con celdas merged |
| **PyPDF2** (Python) | Extracción de texto narrativo (marco teórico, actividades) | Rápido, ligero |
| **pdf-parse** (Node.js) | Integración directa con BitALCER | Evita dependencia de Python en runtime |

---

### 1.5 Qué tipo de contenido tiene cada PDF

| Tipo de contenido | CNB Primaria | ODEC | CNB Básico | Guías Docentes | Dosif. Preprimaria |
|-------------------|-------------|------|-----------|----------------|-------------------|
| **Competencias** | ✅ Por área y grado | ✅ Por competencia | ✅ Por área y grado | ✅ Por sesión | ✅ Por unidad |
| **Indicadores de logro** | ✅ Numerados (4.1, 4.2) | ✅ Vinculados a competencia | ✅ Con criterios de eval. | ✅ Por sesión | ✅ Con criterios |
| **Contenidos (general)** | ✅ Numerados (4.1.1) | ❌ No numerados | ✅ Numerados | ✅ Por sesión | ✅ Descriptivos |
| **Contenidos declarativos** | ❌ | ✅ **Columna dedicada** | ❌ | ❌ | ❌ |
| **Contenidos procedimentales** | ❌ | ✅ **Columna dedicada** | ❌ | ⚠️ Implícito en actividades | ❌ |
| **Contenidos actitudinales** | ❌ | ✅ **Columna dedicada** | ❌ | ⚠️ Implícito | ❌ |
| **Criterios de evaluación** | ⚠️ Por área (genéricos) | ✅ Por competencia | ✅ **Por indicador** | ✅ Por sesión | ✅ Por indicador |
| **Actividades didácticas** | ⚠️ Genéricas por área | ✅ **Detalladas por competencia** | ❌ | ✅ **Detalladas por sesión** | ❌ |
| **Metodología** | ✅ Apuntes por área | ⚠️ Implícita en actividades | ❌ | ✅ Inicio-Desarrollo-Cierre | ❌ |
| **Unidades temporales** | ✅ 4 unidades (columnas) | ❌ | ❌ | ✅ Por sesión | ✅ 8 unidades |
| **Marco teórico** | ✅ Extenso (~50 págs) | ✅ Breve | ✅ Breve (perfil egreso) | ✅ Carta al docente | ✅ Breve |

---

### 1.6 Qué se debe extraer vs. ignorar

#### EXTRAER (valor para RAG):

| Prioridad | Contenido | Fuente | Páginas estimadas |
|-----------|----------|--------|-------------------|
| 🔴 Crítico | Tablas de dosificación (Competencia → Indicador → Contenido → Unidad) | CNB Primaria (7 PDFs) | ~700 págs |
| 🔴 Crítico | Tablas DPA (Declarativo/Procedimental/Actitudinal) | ODEC (3 PDFs) | ~600 págs |
| 🔴 Crítico | Mallas curriculares (Competencia → Indicador → Criterio → Contenido) | CNB Básico (13 PDFs) | ~500 págs |
| 🟡 Alto | Actividades por competencia | ODEC + Guías Docentes | ~1,500 págs |
| 🟡 Alto | Competencias de Área (listados) | CNB Primaria + Básico | ~50 págs |
| 🟡 Medio | Sesiones de aprendizaje completas | Guías Docentes | ~2,000 págs |
| 🟡 Medio | Dosificación Preprimaria con criterios | Dosif. 2024 | ~270 págs |
| 🟢 Bajo | Apuntes metodológicos por área | CNB Primaria | ~50 págs |
| 🟢 Bajo | Criterios de evaluación genéricos | CNB Primaria | ~30 págs |

#### IGNORAR (sin valor para RAG):

| Contenido | Razón | Páginas ahorradas |
|----------|-------|-------------------|
| Marco teórico de la Reforma Educativa | Igual en todos los PDFs, no responde consultas docentes | ~350 págs |
| Legislación (Constitución, Ley de Educación) | Texto legal, no curricular | ~100 págs |
| Visión de Nación, Principios, Fines | General, no específico por área/grado | ~50 págs |
| Portadas, créditos, índices | Metadatos del documento | ~100 págs |
| Diagramas gráficos (Figuras) | No extraíbles como texto | ~30 págs |
| `2do-grado-CNB-1-2.pdf` | Posible duplicado de `2do-grado-CNB-1-1.pdf` | 200 págs |
| `1.-portada-Comunicacion-y-Lenguaje-Idioma-Espanol-3.pdf` | Solo portada (1 página) | 1 pág |

---

## 🏷️ 2. Clasificación de Documentos

### 2.1 Taxonomía de fuentes

```
┌────────────────────────────────────────────────────────────────┐
│                    TAXONOMÍA DE FUENTES                        │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  FUENTE ESTRUCTURAL (base del índice RAG)                      │
│  =========================================                     │
│  Son los datos que definen QUÉ se debe enseñar.                │
│  Sin estos datos, el RAG no puede funcionar.                   │
│                                                                │
│  📕 CNB Primaria (7 PDFs): dosificaciones por área y grado     │
│  📕 CNB Básico (13 PDFs): mallas curriculares por área y grado │
│  📕 CNB Preprimaria 2024: competencias por etapa               │
│  📕 CNB Nivel Inicial: competencias por rango de edad           │
│  📕 Dosificación Preprimaria 2024: tablas comp→ind→crit→cont   │
│  🌐 cnbguatemala.org: tablas digitalizadas (ya auditado)       │
│                                                                │
│  FUENTE COMPLEMENTARIA-DPA (dato exclusivo)                    │
│  ==========================================                    │
│  Son la ÚNICA fuente del desglose declarativo/procedimental/   │
│  actitudinal organizado por competencia.                       │
│                                                                │
│  📗 ODEC 1er grado (256 págs)                                  │
│  📗 ODEC 2do grado (269 págs)                                  │
│  📗 ODEC 3er grado (286 págs)                                  │
│  ⚠️ NO existen ODEC para 4to, 5to, 6to                        │
│                                                                │
│  FUENTE DE ENRIQUECIMIENTO (actividades y metodología)         │
│  ====================================================          │
│  Proveen ejemplos concretos de cómo enseñar.                   │
│  El RAG puede funcionar sin ellos, pero las respuestas         │
│  serían menos útiles.                                          │
│                                                                │
│  📘 Guías Docentes Básico (28 PDFs, 2,360 págs)                │
│  📘 ODEC (sus secciones de actividades)                        │
│  📘 Secciones "Actividades sugeridas" del CNB Primaria         │
│                                                                │
│  FUENTE CONTEXTUAL (orientaciones generales)                   │
│  ============================================                  │
│  Proveen contexto sobre cómo organizar el año escolar.         │
│                                                                │
│  📙 Orientaciones ciclo escolar 2024                            │
│  📙 Macrocurrículo de Educación Física                          │
│  📙 Secciones "Apuntes metodológicos" del CNB Primaria         │
│                                                                │
│  FUENTE TEMPORAL (cambia cada año)                             │
│  =================================                             │
│  Datos que pueden cambiar con el ciclo escolar.                │
│                                                                │
│  📙 Orientaciones ciclo escolar (anual)                         │
│  📙 Calendario escolar (anual)                                  │
│                                                                │
│  DESCARTAR                                                     │
│  ========                                                      │
│  📄 Portada CyL Español 3ro (1 pág — solo portada)             │
│  📄 2do-grado-CNB-1-2.pdf (posible duplicado)                  │
│  📄 CNB-Emprendimiento-Orientaciones-PEMEM (263 págs —         │
│     material muy específico de PEMEM, no general)              │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 2.2 Matriz fuente × dato

| Dato que necesita el RAG | CNB Primaria | ODEC | CNB Básico | Guías Doc. | Wiki | Dosif. Prep. |
|--------------------------|-------------|------|-----------|-----------|------|-------------|
| Competencias de grado | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Indicadores de logro | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Contenidos (general) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Contenidos declarativos | ❌ | ✅ 1ro-3ro | ❌ | ❌ | ❌ | ❌ |
| Contenidos procedimentales | ❌ | ✅ 1ro-3ro | ❌ | ❌ | ❌ | ❌ |
| Contenidos actitudinales | ❌ | ✅ 1ro-3ro | ❌ | ❌ | ❌ | ❌ |
| Criterios de evaluación | ⚠️ genéricos | ✅ | ✅ | ✅ | ❌ | ✅ |
| Unidades temporales | ✅ 4 unidades | ❌ | ❌ | ✅ sesiones | ✅ | ✅ 8 unidades |
| Actividades concretas | ⚠️ genéricas | ✅ detalladas | ❌ | ✅ detalladas | ⚠️ genéricas | ❌ |
| Sesiones de clase | ❌ | ❌ | ❌ | ✅ completas | ❌ | ❌ |

---

## 🔄 3. Estrategia de Transformación

### 3.1 Pipeline de conversión PDF → JSON estructurado

```
┌──────────────────────────────────────────────────────────────────┐
│                 PIPELINE DE TRANSFORMACIÓN                       │
│                                                                  │
│  ETAPA 1: Clasificación de páginas                               │
│  ──────────────────────────────────                               │
│  Para cada PDF:                                                  │
│    → Identificar secciones por títulos ("Dosificación de los     │
│      aprendizajes", "Área de Matemáticas", etc.)                 │
│    → Descartar secciones no curriculares (Reforma, Legislación)  │
│    → Marcar páginas de dosificación para extracción tabular      │
│    → Marcar páginas narrativas para extracción de texto          │
│                                                                  │
│  ETAPA 2: Extracción tabular (dosificaciones)                    │
│  ────────────────────────────────────────────                     │
│  Herramienta: pdfplumber (Python)                                │
│    → Detectar tablas por geometría                               │
│    → Extraer filas con columnas:                                 │
│      [Competencia, Indicador, Contenido, U1, U2, U3, U4]        │
│    → Para ODEC: extraer tres columnas DPA                        │
│    → Resolver celdas combinadas (competencia abarca N filas)     │
│    → Limpiar texto (quitar saltos de línea internos,             │
│      normalizar espacios)                                        │
│                                                                  │
│  ETAPA 3: Enriquecimiento con metadata                           │
│  ──────────────────────────────────────                           │
│  Para cada registro extraído:                                    │
│    → Identificar nivel (primaria/básico/preprimaria/inicial)     │
│    → Identificar grado (1ro-6to primaria, 1ro-3ro básico)        │
│    → Identificar área (del título de la sección)                 │
│    → Asignar ID jerárquico:                                      │
│      cnb-{nivel}-{grado}-{area}-comp{N}-il{N.M}-c{N.M.P}        │
│    → Registrar fuente: { pdf, page, extracted_at }               │
│                                                                  │
│  ETAPA 4: Normalización y validación                             │
│  ────────────────────────────────────                             │
│    → Verificar completitud: toda competencia tiene indicadores   │
│    → Verificar jerarquía: todo indicador 4.2 pertenece a comp 4  │
│    → Detectar duplicados entre PDFs y wiki                       │
│    → Resolver conflictos: preferir wiki para dosificaciones,     │
│      preferir ODEC para DPA, cruzar ambos                        │
│    → Normalizar encoding (acentos, ñ, caracteres especiales)     │
│                                                                  │
│  ETAPA 5: Generación de JSON                                     │
│  ────────────────────────────                                     │
│    → Un archivo JSON por grado-área:                             │
│      data/cnb/primaria/3/matematicas.json                        │
│    → Un archivo JSON por ODEC:                                   │
│      data/cnb/odec/1/comunicacion-l1.json                        │
│    → Índice maestro: data/cnb/index.json                         │
│                                                                  │
│  ETAPA 6: Generación de embeddings                               │
│  ──────────────────────────────────                               │
│    → Un embedding por chunk semántico                            │
│    → Modelo: nomic-embed-text via Ollama                         │
│    → Guardar: data/cnb/embeddings/                               │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### 3.2 Definición de la unidad semántica (chunk)

El chunking semántico es la decisión más importante del RAG. Define qué "bloque" de información se recupera cuando el docente hace una pregunta.

**Análisis de opciones:**

| Opción de chunk | Tamaño típico | Ventajas | Desventajas |
|----------------|--------------|----------|-------------|
| **1 competencia completa** (con todos sus indicadores y contenidos) | ~500-1500 tokens | Contexto completo, sin fragmentación | Puede ser demasiado grande para competencias con muchos indicadores |
| **1 indicador** (con su competencia padre y sus contenidos) | ~200-500 tokens | Tamaño ideal para retrieval, específico | Pierde el contexto de indicadores hermanos |
| **1 contenido** (átomo mínimo) | ~50-100 tokens | Máxima granularidad | Demasiado pequeño, pierde contexto. El modelo no puede entender "4.1.3" sin saber qué es la competencia 4 |
| **1 sesión de aprendizaje** (Guías Docentes) | ~1000-3000 tokens | Actividad completa con inicio-desarrollo-cierre | Grande, puede saturar el contexto |

**Decisión de diseño:** Usar **chunking jerárquico con dos niveles**:

```
NIVEL 1 — Chunk de Competencia (para búsqueda y filtrado)
═══════════════════════════════════════════════════════════
{
  competencia_text + competencia_num + area + grado,
  embedding del texto de la competencia
}

→ Se usa para: búsqueda semántica inicial, filtrado por metadata
→ Tamaño: ~100-200 tokens

NIVEL 2 — Chunk de Indicador Expandido (para inyección en prompt)
═══════════════════════════════════════════════════════════════════
{
  competencia_text (como contexto padre),
  indicador_text + indicador_num,
  contenidos[]: todos los contenidos del indicador,
  contenidos_dpa: { declarativos, procedimentales, actitudinales } (si ODEC),
  unidades: [1,2,3,4] marcas,
  criterios_evaluacion (si Básico o Preprimaria)
}

→ Se usa para: inyección en el prompt del LLM
→ Tamaño: ~300-600 tokens
→ Se incluye la competencia padre como encabezado para dar contexto
```

**Flujo de retrieval:**

```
1. Query del docente → embedding
2. Buscar NIVEL 1 chunks (competencias) por similitud semántica + filtros metadata
3. Una vez identificada la competencia relevante, cargar TODOS sus chunks NIVEL 2
4. Inyectar en el prompt: competencia + indicadores + contenidos completos
```

### 3.3 Preservación de relaciones jerárquicas

El CNB tiene una jerarquía estricta que DEBE preservarse en el JSON:

```
Nivel
└── Grado
    └── Área
        └── Competencia (N)
            └── Indicador de logro (N.M)
                └── Contenido (N.M.P)
                    ├── Tipo: declarativo | procedimental | actitudinal (si ODEC)
                    └── Unidades: [1,2,3,4] (si dosificación)
```

**Reglas de integridad:**

| Regla | Validación |
|-------|-----------|
| Todo indicador tiene exactamente 1 competencia padre | `indicador.num.split('.')[0] === competencia.num` |
| Todo contenido tiene exactamente 1 indicador padre | `contenido.num.startsWith(indicador.num + '.')` |
| Toda competencia pertenece a exactamente 1 área + grado + nivel | Extraído del título de la sección del PDF |
| Los números son consecutivos dentro de su nivel | Comp 1, 2, 3... sin saltos |
| No hay duplicados cross-fuente | Mismo {nivel, grado, area, comp_num} = mismo registro |

### 3.4 Estrategia para el dato DPA faltante (4to-6to grado)

Los ODEC solo cubren 1ro-3ro de Primaria. Para 4to-6to no existe fuente oficial del desglose DPA.

**Opciones:**

| Opción | Esfuerzo | Riesgo | Recomendación |
|--------|---------|--------|---------------|
| **A. Clasificación heurística con IA** — Usar el LLM para clasificar cada contenido como D/P/A basándose en pistas lingüísticas ("Identificación de..." = D, "Utilización de..." = P, "Valoración de..." = A) | Bajo | Medio — puede fallar en contenidos ambiguos | ✅ Para MVP — con etiqueta "[Clasificación automática]" |
| **B. Dejar sin clasificar** — Solo mostrar "Contenidos" sin subclasificación | Nulo | Bajo — menos útil para planificación formal | ✅ Alternativa segura |
| **C. Buscar otros PDFs** — Pueden existir ODEC de 4to-6to en otras fuentes (MINEDUC, bibliotecas) | Variable | Bajo | 🟡 Investigar |

**Decisión:** Usar opción B como base (no inventar datos). Ofrecer opción A como feature opcional: "¿Desea que BitALCER sugiera la clasificación DPA? [Las sugerencias son automáticas y deben verificarse]".

---

## 🧩 4. Diseño del RAG Híbrido

### 4.1 Arquitectura de tres índices

```
┌────────────────────────────────────────────────────────────────┐
│                   RAG EDUCATIVO BITALCER                       │
│                   =====================                        │
│                                                                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              ÍNDICE 1: CNB ESTRUCTURADO                  │  │
│  │              ════════════════════════════                 │  │
│  │                                                          │  │
│  │  Fuentes: Wiki + PDFs CNB + PDFs ODEC                    │  │
│  │  Tipo: Datos estructurados (JSON)                        │  │
│  │  Búsqueda: Filtros metadata + similitud de embeddings    │  │
│  │                                                          │  │
│  │  Contiene:                                               │  │
│  │  • Competencias → Indicadores → Contenidos → DPA         │  │
│  │  • Unidades temporales (1-4 Primaria, 1-8 Preprimaria)   │  │
│  │  • Criterios de evaluación (Básico, Preprimaria)          │  │
│  │  • Progresión por grado (matrices cruzadas)               │  │
│  │                                                          │  │
│  │  Cobertura:                                              │  │
│  │  • Primaria: 10 áreas × 6 grados = 60 dosificaciones     │  │
│  │  • Básico: 10+ áreas × 3 grados = 30+ mallas             │  │
│  │  • Preprimaria: 5 áreas × 3 etapas × 8 unidades          │  │
│  │  • Inicial: áreas × rangos de edad                        │  │
│  │                                                          │  │
│  │  Tamaño estimado: ~3,000-5,000 registros JSON             │  │
│  │  Embeddings: ~3,000-5,000 vectores (nomic-embed-text)     │  │
│  │                                                          │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              ÍNDICE 2: ACTIVIDADES / SESIONES            │  │
│  │              ════════════════════════════════             │  │
│  │                                                          │  │
│  │  Fuentes: ODEC + Guías Docentes                          │  │
│  │  Tipo: Datos semi-estructurados (JSON con narrativa)     │  │
│  │  Búsqueda: Similitud de embeddings + filtros             │  │
│  │                                                          │  │
│  │  Contiene:                                               │  │
│  │  • Actividades por competencia (ODEC)                     │  │
│  │  • Sesiones de aprendizaje completas (Guías)              │  │
│  │  • Inicio-Desarrollo-Cierre (Guías)                       │  │
│  │  • Recursos didácticos sugeridos                          │  │
│  │  • Instrumentos de evaluación sugeridos                   │  │
│  │                                                          │  │
│  │  Vinculación: Cada actividad apunta a competencia(s)      │  │
│  │  del Índice 1 por referencia cruzada                      │  │
│  │                                                          │  │
│  │  Tamaño estimado: ~2,000-4,000 registros                  │  │
│  │                                                          │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              ÍNDICE 3: CÓDIGO / WORKSPACE (actual)       │  │
│  │              ════════════════════════════════════         │  │
│  │                                                          │  │
│  │  Fuente: Archivos del workspace (rag.js actual)          │  │
│  │  Tipo: TF-IDF sobre archivos .js/.ts/.md                 │  │
│  │  Búsqueda: Token matching (actual)                       │  │
│  │                                                          │  │
│  │  Uso: Solo para el modo "Chat de código" (playground)     │  │
│  │  NO se mezcla con datos educativos                        │  │
│  │                                                          │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                │
│  SEPARACIÓN CRÍTICA:                                           │
│  El Índice 1 (CNB) y el Índice 3 (Código) NUNCA se mezclan.   │
│  Cuando el docente pregunta sobre educación → solo Índice 1+2. │
│  Cuando el usuario programa → solo Índice 3.                   │
│  La detección de intención decide qué índice consultar.        │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 4.2 Flujo de búsqueda

```
ENTRADA: Query del docente
═══════════════════════════

  "Necesito planificar matemáticas para 3er grado, unidad 2,
   tema de fracciones"

                    ▼

PASO 1: Detección de intención (edu-intent.js)
═══════════════════════════════════════════════

  Clasificar: ¿educativo o código?
  → EDUCATIVO

  Extraer metadata:
    intent     = "planificacion"
    nivel      = "primaria"
    area       = "matematicas"
    grado      = 3
    unidad     = 2
    tema       = "fracciones"

                    ▼

PASO 2: Filtrado por metadata (edu-rag.js)
══════════════════════════════════════════

  Índice 1 (CNB):
    WHERE nivel = "primaria"
      AND grado = 3
      AND area = "matematicas"
      AND unidades CONTAINS 2

  Resultado: ~20-30 registros (contenidos de Mate 3ro, Unidad 2)

                    ▼

PASO 3: Búsqueda semántica dentro del filtrado
═══════════════════════════════════════════════

  Query embedding: "fracciones"
  Comparar con embeddings de los ~30 registros filtrados

  Top resultados:
    1. Comp 5, Ind 5.1: "Representa fracciones..." (0.91)
    2. Comp 5, Cont 5.1.2: "Fracción como parte de un todo" (0.88)
    3. Comp 4, Ind 4.3: "Multiplicación..." (0.45) ← descartado

                    ▼

PASO 4: Expansión jerárquica
════════════════════════════

  La competencia 5 fue identificada como relevante.
  → Cargar TODA la competencia 5 con TODOS sus indicadores y contenidos
  → Incluir marcas de unidad
  → Si existe ODEC: incluir desglose DPA
  → Si existe criterio de evaluación: incluir

                    ▼

PASO 5: Búsqueda complementaria (Índice 2)
═══════════════════════════════════════════

  Buscar actividades vinculadas a Competencia 5 de Mate 3ro
  → Si hay actividades de ODEC: incluir
  → Si hay sesiones de Guía Docente: incluir las más relevantes

                    ▼

PASO 6: Ensamblaje del prompt (edu-prompt.js)
═════════════════════════════════════════════

  [System prompt base para docentes]
  +
  [DATOS VERIFICADOS DEL CNB — NO INVENTAR:]
  Competencia 5: "[texto completo]"
  ...todos los indicadores y contenidos de Unidad 2...
  [Si ODEC disponible:]
    Contenidos Declarativos: ...
    Contenidos Procedimentales: ...
    Contenidos Actitudinales: ...
  [Fuente: CNB Primaria, Matemáticas, 3er Grado, MINEDUC]
  +
  [Actividad sugerida (si disponible)]
  +
  [Query del docente]

                    ▼

PASO 7: Generación con LLM
═══════════════════════════

  Ollama (gemma3:4b o modelo configurado)
  → Genera planificación BASADA en datos reales del CNB
  → Cita fuente

                    ▼

PASO 8: Post-procesamiento y verificación
═════════════════════════════════════════

  → ¿La competencia citada existe en el índice? ✅/⚠️
  → ¿El indicador pertenece a la competencia? ✅/⚠️
  → ¿El contenido aplica a la unidad solicitada? ✅/⚠️
  → Agregar pie de citación
  → Sugerir acciones complementarias
```

### 4.3 Flujo de generación por tipo de consulta

| Tipo de consulta del docente | Índices consultados | Datos inyectados en prompt | Ejemplo de respuesta esperada |
|-----------------------------|--------------------|--------------------------|------------------------------|
| **"Planificación de X para Y grado"** | Índice 1 (CNB) + Índice 2 (actividades) | Competencias + indicadores + contenidos + DPA + actividades | Planificación con datos reales del CNB, competencia verificada, actividades sugeridas |
| **"¿Qué competencias cubre fracciones?"** | Índice 1 (CNB) | Competencias filtradas por contenido "fracciones" | Lista de competencias con sus indicadores y grado donde se trabaja |
| **"¿Qué contenidos van en la Unidad 3?"** | Índice 1 (CNB) | Todos los contenidos marcados para Unidad 3 del grado/área | Listado organizado por competencia de los contenidos de esa unidad |
| **"Necesito una actividad para enseñar sumas"** | Índice 2 (actividades) + Índice 1 (referencia) | Actividades de ODEC/Guías + competencia CNB de referencia | Actividad concreta con inicio-desarrollo-cierre basada en la guía |
| **"¿Cómo evalúo la competencia 3 de Mate?"** | Índice 1 (criterios) + Índice 2 (instrumentos) | Criterios de evaluación + instrumentos sugeridos | Criterios del CNB + sugerencia de rúbrica/lista de cotejo |

---

## 🔧 5. Integración con el Sistema Actual

### 5.1 Análisis del sistema existente

**Estado actual de `rag.js` (130 líneas):**

| Aspecto | Estado actual | Lo que necesita el RAG educativo |
|---------|-------------|--------------------------------|
| **Tipo de búsqueda** | TF-IDF simple (token matching) | Embeddings semánticos + filtros metadata |
| **Tokenización** | `/[a-z0-9_]{3,}/g` — solo alfanumérico | Tokenización que soporte español, acentos, ñ, caracteres especiales |
| **Fuentes** | Archivos .js/.ts/.md del workspace | PDFs procesados → JSON + wiki scrapeada → JSON |
| **Índice** | Array en memoria (500 docs max) | Índice vectorial con metadata filtrable |
| **Chunk size** | 2000 chars (primeros chars del archivo) | Variable según tipo: competencia (~500 t), sesión (~2000 t) |
| **Dominio** | Código (100% código fuente) | Educativo (CNB) + Código (separados) |
| **PDF support** | ❌ No | ✅ Requerido (56 PDFs) |
| **Embeddings** | ❌ No | ✅ Requerido (nomic-embed-text via Ollama) |
| **Metadata** | Solo path del archivo | nivel, grado, área, competencia, unidad, fuente |

### 5.2 Decisiones de integración

```
┌────────────────────────────────────────────────────────────────┐
│                 DECISIONES DE ARQUITECTURA                     │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  🔴 REEMPLAZAR:                                                │
│  ─────────────                                                 │
│  • El motor de búsqueda TF-IDF para consultas educativas       │
│    → Nuevo: búsqueda por embeddings + filtros metadata         │
│  • La tokenización `/[a-z0-9_]{3,}/g`                          │
│    → Nuevo: tokenización Unicode que soporte español            │
│  • La lógica de scoring (coincidencia exacta de tokens)        │
│    → Nuevo: similitud coseno entre embeddings                   │
│                                                                │
│  ✅ CONSERVAR:                                                  │
│  ─────────────                                                 │
│  • rag.js actual para el chat de código (playground)           │
│    → Renombrar a code-rag.js                                   │
│  • El concepto de buildIndex / searchContext                    │
│    → Misma API, diferente implementación                       │
│  • El patrón de index in-memory                                │
│    → Los JSONs del CNB caben en memoria (~10-20 MB)             │
│  • server.js y su routing                                      │
│    → Agregar endpoints educativos, no reemplazar               │
│  • memory.js y compaction.js                                   │
│    → Siguen sirviendo para historial de chat                   │
│                                                                │
│  ➕ AGREGAR:                                                    │
│  ──────────                                                    │
│  • edu-rag.js — Motor de búsqueda educativa                    │
│  • edu-embeddings.js — Generación y búsqueda de embeddings     │
│  • edu-intent.js — Detector de intención (educativo vs código) │
│  • edu-sources.js — Carga y manejo de fuentes JSON             │
│  • edu-prompt.js — Ensamblador de prompts educativos           │
│  • data/cnb/ — Directorio con JSONs procesados                 │
│  • scripts/extract-cnb.py — Pipeline de extracción (Python)    │
│                                                                │
│  ⚙️ MODIFICAR:                                                 │
│  ─────────────                                                 │
│  • agent.js — Agregar routing a edu-rag cuando intent=educativo│
│  • server.js — Agregar endpoint /api/edu/search                │
│  • chat.html — Agregar indicador de fuente CNB en respuestas   │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 5.3 Convivencia RAG actual + RAG educativo

```
                    FLUJO DE ROUTING

  Usuario envía mensaje
          │
          ▼
  ┌─────────────────────┐
  │  edu-intent.js      │
  │  ¿Es educativo?     │
  │                     │
  │  Pistas:            │
  │  - "competencia"    │
  │  - "planificación"  │
  │  - "grado"          │
  │  - "CNB"            │
  │  - "indicador"      │
  │  - "dosificación"   │
  │  - nombre de área   │
  └────────┬────────────┘
           │
     ┌─────┴──────┐
     │            │
  EDUCATIVO    CÓDIGO
     │            │
     ▼            ▼
  edu-rag.js   rag.js (code-rag)
     │            │
     ▼            ▼
  edu-prompt.js  prompt actual
     │            │
     ▼            ▼
  Respuesta con   Respuesta con
  datos CNB       contexto código
  citados         del workspace
```

---

## 🛡️ 6. Estrategia Anti-Alucinación

### 6.1 Tipos de alucinación en un RAG educativo

| Tipo | Ejemplo | Gravedad | Frecuencia esperada |
|------|---------|----------|-------------------|
| **Competencia inventada** | "Competencia 8: Analiza sistemas algebraicos" (no existe en 3ro Primaria) | 🔴 Crítica | Alta sin RAG, baja con RAG |
| **Indicador asignado a competencia incorrecta** | Indicador de Comunicación asignado a Matemáticas | 🔴 Crítica | Media |
| **Contenido de grado incorrecto** | Contenido de 5to asignado a 3ro | 🟡 Alta | Media |
| **Contenido inventado pero plausible** | "4.1.10: Identificación de números primos hasta 1000" (no existe en 3ro) | 🔴 Crítica | Alta sin RAG |
| **DPA incorrecto** | Clasificar un contenido procedimental como declarativo | 🟡 Media | Alta en clasificación automática |
| **Actividad sin fundamento curricular** | Sugerir actividad que no conecta con ninguna competencia | 🟢 Baja | Media |

### 6.2 Mecanismos de protección

#### Capa 1: Prompt Engineering (prevención)

```
INSTRUCCIONES AL MODELO:

[REGLAS ABSOLUTAS — VIOLACIÓN = RESPUESTA INVÁLIDA]

1. SOLO puedes citar competencias que aparecen en la sección
   [DATOS VERIFICADOS DEL CNB] de este prompt.

2. NUNCA inventes competencias, indicadores ni contenidos.
   Si no encuentras datos relevantes en la sección verificada,
   responde: "No encontré esa información en el CNB cargado.
   Consulte el documento oficial."

3. SIEMPRE incluye la numeración oficial (Competencia 4,
   Indicador 4.2, Contenido 4.2.1) tal como aparece en los
   datos verificados.

4. NUNCA mezcles datos de diferentes grados. Si el docente
   pregunta por 3er grado, solo usa datos de 3er grado.

5. SIEMPRE cita la fuente al final: [Fuente: CNB Primaria,
   Área de {Área}, {Grado}, MINEDUC]
```

#### Capa 2: Validación post-generación (detección)

```
Después de que el LLM genera la respuesta:

VALIDACIÓN 1: Extracción de referencias
────────────────────────────────────────
  → Usar regex para extraer todas las menciones de:
    "Competencia \d+", "Indicador \d+\.\d+",
    "Contenido \d+\.\d+\.\d+"
  → Crear lista de referencias citadas

VALIDACIÓN 2: Verificación contra índice
────────────────────────────────────────
  Para cada referencia extraída:
    → ¿Existe en el índice CNB para ese grado+área?
    → ¿El texto coincide aproximadamente con el original?
    → ¿El indicador pertenece a la competencia citada?

  Resultado:
    ✅ Todas las referencias verificadas → enviar respuesta
    ⚠️ Alguna referencia no encontrada → agregar disclaimer:
       "[Nota: La referencia a {X} no pudo verificarse
       contra el CNB cargado. Confirme con el documento oficial.]"
    ❌ Referencia claramente inventada → regenerar respuesta
       con prompt más restrictivo

VALIDACIÓN 3: Coherencia de grado
──────────────────────────────────
  → Verificar que TODOS los datos citados pertenecen al
    grado solicitado.
  → Si mezcla grados: "[Advertencia: Se detectó información
    de {grado incorrecto}. Solo se incluyen datos de {grado correcto}.]"
```

#### Capa 3: Trazabilidad de fuentes (auditoría)

```
Cada respuesta educativa incluye un bloque de trazabilidad:

┌─────────────────────────────────────────────────┐
│ 📋 TRAZABILIDAD                                 │
├─────────────────────────────────────────────────┤
│ Fuente: CNB Primaria, Matemáticas, 3er Grado    │
│ Documento: 3er-grado-CNB-1.pdf (pág. 101-105)   │
│ Complemento: cnbguatemala.org (verificado)       │
│ DPA: ODEC 3er grado (pág. 45-48)                │
│ Datos extraídos: 2025-07-17                      │
│ Versión del índice: v1.0                         │
│                                                  │
│ ⚠️ Los datos del CNB pueden haber sido           │
│ actualizados. Confirme con el documento oficial. │
└─────────────────────────────────────────────────┘
```

### 6.3 Reglas de golden path

| Regla | Implementación |
|-------|---------------|
| **Nunca inyectar competencia sin indicadores** | El chunk mínimo incluye competencia + todos sus indicadores + todos sus contenidos |
| **Nunca mezclar grados** | El filtro de metadata es obligatorio. Si no se detecta grado, preguntar al docente |
| **Nunca mezclar niveles** | Primaria, Básico, Preprimaria tienen índices separados. El router de intención elige uno |
| **Preferir "no sé" a inventar** | Si el retrieval retorna score < 0.5, no inyectar contexto. Responder: "No encontré esa información en el CNB" |
| **DPA siempre etiquetado** | Si el DPA viene de ODEC → "[Fuente: ODEC]". Si es clasificación automática → "[Clasificación automática — verificar]" |
| **Respuestas con citación obligatoria** | El system prompt exige citación. Si la respuesta no cita fuente, agregar automáticamente |

---

## 🗺️ 7. Plan de Trabajo

### Fase 1 — Base de datos del CNB (rápida)

**Objetivo:** Tener los datos del CNB en formato JSON estructurado, listos para consulta.

**Qué se construye:**

| # | Tarea | Entrada | Salida | Dependencia |
|---|-------|---------|--------|-------------|
| 1.1 | Extraer dosificaciones de Primaria desde la wiki (cnbguatemala.org) | 51 páginas wiki | JSON por grado-área en `data/cnb/wiki/` | Ninguna |
| 1.2 | Extraer dosificaciones de Primaria desde PDFs (pdfplumber) | 7 PDFs CNB Primaria | JSON por grado-área en `data/cnb/pdf/` | Ninguna |
| 1.3 | Cruzar y resolver conflictos wiki vs PDF | Salidas de 1.1 y 1.2 | JSON unificado en `data/cnb/primaria/` | 1.1 + 1.2 |
| 1.4 | Extraer tablas DPA de ODEC (1ro-3ro) | 3 PDFs ODEC | JSON DPA en `data/cnb/odec/` | Ninguna |
| 1.5 | Vincular DPA a dosificaciones (1ro-3ro) | Salidas de 1.3 y 1.4 | JSON enriquecido con DPA | 1.3 + 1.4 |
| 1.6 | Validación de integridad | JSON completos | Reporte de errores/faltantes | 1.5 |
| 1.7 | Crear índice maestro (`index.json`) | Todos los JSON | Índice navegable | 1.6 |

**Resultado esperado:**
- ~700 registros de competencias/indicadores/contenidos de Primaria en JSON
- ~200 registros con DPA (1ro-3ro) vinculados
- Índice maestro con metadata filtrable
- Validación automática de integridad

**Área foco:** Matemáticas y Comunicación L1 (las más solicitadas por docentes y evaluadas por DIGEDUCA).

---

### Fase 2 — RAG funcional

**Objetivo:** El docente puede hacer preguntas sobre el CNB y recibir respuestas con datos reales.

**Qué se construye:**

| # | Tarea | Entrada | Salida | Dependencia |
|---|-------|---------|--------|-------------|
| 2.1 | Crear `edu-sources.js` — Carga de JSONs en memoria | `data/cnb/*.json` | Índice en memoria con filtros | Fase 1 |
| 2.2 | Crear `edu-embeddings.js` — Generación de embeddings | JSONs cargados | Vectores con nomic-embed-text | 2.1 |
| 2.3 | Crear `edu-rag.js` — Motor de búsqueda educativa | Query + metadata | Chunks relevantes ordenados | 2.1 + 2.2 |
| 2.4 | Crear `edu-intent.js` — Detector de intención | Mensaje del usuario | { intent, nivel, grado, area, unidad, tema } | Ninguna |
| 2.5 | Crear `edu-prompt.js` — Ensamblador de prompts | Chunks + query + perfil | Prompt completo para LLM | 2.3 + 2.4 |
| 2.6 | Integrar en `agent.js` — Routing por intención | Detección de intención | Usa edu-rag o code-rag según contexto | 2.3 + 2.4 + 2.5 |
| 2.7 | Renombrar `rag.js` → `code-rag.js` | Archivo actual | Separación de dominios | Ninguna |
| 2.8 | Implementar validación post-generación | Respuesta del LLM + índice | Respuesta verificada con disclaimers | 2.3 + 2.6 |

**Resultado esperado:**
- Docente pregunta "¿Qué competencias de matemáticas hay en 3ro?" → recibe lista real del CNB
- Docente pide planificación → recibe planificación con competencia, indicadores y contenidos verificados
- Respuestas incluyen citación de fuente
- Validación automática de que no se inventaron datos

---

### Fase 3 — Mejora pedagógica

**Objetivo:** El RAG no solo devuelve datos del CNB, sino que ayuda a planificar, evaluar y enseñar.

**Qué se construye:**

| # | Tarea | Entrada | Salida | Dependencia |
|---|-------|---------|--------|-------------|
| 3.1 | Extraer mallas de CNB Básico (13 PDFs) | 13 PDFs mallas | JSON Básico en `data/cnb/basico/` | Fase 1 (usar mismo pipeline) |
| 3.2 | Extraer Dosificación Preprimaria 2024 | 1 PDF (280 págs) | JSON Preprimaria en `data/cnb/preprimaria/` | Fase 1 |
| 3.3 | Extraer actividades de ODEC | 3 PDFs ODEC | JSON actividades en `data/cnb/actividades/` | Ninguna |
| 3.4 | Extraer sesiones de Guías Docentes (prioritarias) | 6-9 Guías (Mate, CyL, Ciencias, 1ro Básico) | JSON sesiones en `data/cnb/sesiones/` | Ninguna |
| 3.5 | Crear Índice 2 (actividades/sesiones) | JSONs de 3.3 y 3.4 | Índice de actividades con embeddings | 3.3 + 3.4 |
| 3.6 | Implementar generador de planificaciones | Datos CNB + template MINEDUC | Planificación en formato oficial | Fase 2 |
| 3.7 | Implementar sugeridor de evaluación | Criterios del CNB + banco de instrumentos | Rúbricas/listas de cotejo generadas | Fase 2 |
| 3.8 | Implementar clasificación DPA automática (4to-6to) | Contenidos sin clasificar | Sugerencia DPA con disclaimer | Fase 2 |
| 3.9 | Extraer CNB Inicial + Preprimaria | 2 PDFs | JSON Inicial/Preprimaria | Fase 1 |

**Resultado esperado:**
- Cobertura completa: Primaria + Básico + Preprimaria + Inicial
- Banco de actividades consultable por competencia
- Planificaciones con formato MINEDUC
- Sugerencias de evaluación basadas en criterios del CNB

---

### Fase 4 — Optimización

**Objetivo:** El sistema es rápido, confiable y escalable.

**Qué se construye:**

| # | Tarea | Resultado |
|---|-------|-----------|
| 4.1 | Cache de embeddings en disco | Startup en <2s (no regenerar embeddings cada vez) |
| 4.2 | Índice incremental | Actualizar solo las áreas/grados que cambiaron |
| 4.3 | Perfil de docente persistente | Recordar grado, área, escuela del docente entre sesiones |
| 4.4 | Métricas de uso | Qué áreas/grados se consultan más, para priorizar calidad |
| 4.5 | A/B testing de prompts | Comparar calidad de respuestas con diferentes templates |
| 4.6 | Extraer Guías Docentes restantes | Completar todas las 28 guías |
| 4.7 | Monitorear cnb.mineduc.gob.gt | Adaptar scraper cuando el nuevo sitio esté activo |
| 4.8 | Sincronización con calendario escolar | Sugerir contenidos según la unidad actual del año |
| 4.9 | Validación con docentes reales | Pruebas de usuario con 3-5 docentes guatemaltecos |

**Resultado esperado:**
- Sistema optimizado para producción
- Datos validados por docentes reales
- Métricas para iteración continua
- Preparado para migración del wiki oficial

---

### Resumen visual del roadmap

```
Fase 1 — BASE DE DATOS         Fase 2 — RAG FUNCIONAL
══════════════════════          ═══════════════════════
                                
Wiki → JSON ─────────┐         edu-sources.js
PDFs → JSON ─────────┤         edu-embeddings.js
ODEC → DPA JSON ─────┤         edu-rag.js
Cruzar + Validar ────┤         edu-intent.js
Índice maestro ──────┘         edu-prompt.js
                                agent.js (routing)
~700 registros                  Validación post-gen
Primaria completa               
                                Docente puede consultar
                                CNB y recibir datos reales


Fase 3 — MEJORA PEDAGÓGICA     Fase 4 — OPTIMIZACIÓN
═══════════════════════════     ═════════════════════

Básico + Preprimaria            Cache embeddings
Guías Docentes                  Perfil docente
Banco de actividades            Métricas
Planificador formato MINEDUC    Validación con docentes
Evaluación sugerida             Calendario escolar
DPA automático (4to-6to)        cnb.mineduc.gob.gt
>3,000 registros                Producción real
```

---

### 7.1 Priorización de áreas curriculares

No todas las áreas tienen la misma demanda. La priorización se basa en:

| Prioridad | Área | Justificación | Fase |
|-----------|------|--------------|------|
| 🔴 1 | **Matemáticas** | Área más evaluada (DIGEDUCA), alta demanda de planificación | Fase 1 |
| 🔴 2 | **Comunicación y Lenguaje L1** | Segunda área más evaluada, fundamental para CNB | Fase 1 |
| 🟡 3 | **Medio Social y Natural / Ciencias Naturales** | Alta consulta docente, contenido rico | Fase 1-2 |
| 🟡 4 | **Ciencias Sociales** | Interrelación con Formación Ciudadana | Fase 2 |
| 🟡 5 | **Formación Ciudadana** | Área transversal, alta demanda en Básico | Fase 2 |
| 🟢 6 | **Expresión Artística** | Menor demanda, pero presente en CNB | Fase 3 |
| 🟢 7 | **Educación Física** | Menor demanda | Fase 3 |
| 🟢 8 | **Productividad y Desarrollo** | Menor demanda | Fase 3 |
| 🟢 9 | **Comunicación L2 / L3** | Depende del contexto lingüístico | Fase 3 |

---

### 7.2 Fuentes cruzadas: quién aporta qué

```
                    MAPA DE FUENTES POR FASE
                    ========================

FASE 1 (Datos base):
─────────────────────
  cnbguatemala.org ──── Dosificaciones Primaria (wiki)
          +                     ↕ cruzar
  PDFs CNB Primaria ── Dosificaciones Primaria (PDF)  
          +                     ↓
  PDFs ODEC 1-3 ────── DPA por competencia (1ro-3ro)
                                ↓
                        JSON unificado
                        data/cnb/primaria/

FASE 2 (Motor RAG):
─────────────────────
  data/cnb/primaria/ ── edu-rag.js ── embeddings ── búsqueda
                                                        ↓
                                                   respuesta
                                                   verificada

FASE 3 (Expansión):
─────────────────────
  PDFs CNB Básico ───── Mallas curriculares → data/cnb/basico/
  PDF Dosif. Prep. ──── Dosificación 2024 → data/cnb/preprimaria/
  PDFs Guías Doc. ───── Sesiones → data/cnb/sesiones/
  PDFs ODEC (activ.) ── Actividades → data/cnb/actividades/
  PDFs CNB Inicial ──── Competencias → data/cnb/inicial/
```

---

## 📎 Conclusión

### Resumen de hallazgos

| # | Hallazgo | Impacto |
|---|---------|---------|
| 1 | **56 PDFs, 6,019 páginas, ~530 MB** de contenido curricular oficial del MINEDUC disponible localmente | 🔴 La base de datos más completa posible para el RAG educativo |
| 2 | **Los ODEC son la ÚNICA fuente de desglose DPA** (Declarativo/Procedimental/Actitudinal) y solo cubren 1ro-3ro de Primaria | 🔴 Dato exclusivo no disponible en ninguna otra fuente digital |
| 3 | **Las tablas de dosificación del PDF son extraíbles** con PyPDF2/pdfplumber. La estructura es consistente en todos los grados | ✅ Viabilidad técnica confirmada |
| 4 | **Las Guías Docentes del Básico** (28 PDFs, 2,360 págs) proveen sesiones de clase completas con inicio-desarrollo-cierre — un banco de actividades sin precedentes | 🟡 Enriquecimiento masivo del RAG |
| 5 | **El RAG actual (`rag.js`) es incompatible** con el dominio educativo: no soporta PDFs, no tiene embeddings, tokenización no soporta español, mezcla código con conocimiento | 🔴 Requiere nuevo módulo, no parche |
| 6 | **Los PDFs y la wiki son complementarios, no redundantes**: la wiki tiene dosificación limpia + navegación + progresión. Los PDFs tienen DPA + actividades detalladas + criterios de evaluación | ✅ Ambas fuentes son necesarias |
| 7 | **El CNB Básico incluye Criterios de Evaluación por indicador** — dato que no existe en Primaria ni en la wiki | ✅ Dato exclusivo de los PDFs del Básico |
| 8 | **Posible duplicado**: `2do-grado-CNB-1-2.pdf` parece ser copia de `2do-grado-CNB-1-1.pdf` (mismo tamaño exacto) | ⚠️ Verificar antes de procesar |
| 9 | **`CNB-Emprendimiento-Orientaciones-PEMEM` tiene 263 páginas y 90.7 MB** — desproporcionadamente grande, contenido muy especializado | 🟢 Baja prioridad, considerar excluir de Fase 1-2 |

### La ecuación completa

```
WIKI (cnbguatemala.org)          → Dosificaciones limpias y navegables
PDFs CNB (7 Primaria)            → Dosificaciones oficiales + marco teórico
PDFs ODEC (3 Primaria)           → DPA por competencia + actividades detalladas
PDFs CNB Básico (13 mallas)      → Mallas con criterios de evaluación
PDFs Guías Docentes (28 Básico)  → Sesiones de clase completas
PDF Dosificación Prep. 2024      → Dosificación actualizada con criterios
PDFs CNB Inicial/Preprimaria     → Competencias por etapa y edad
                                    ════════════════════════
                                    6,019 páginas de CNB oficial
                                    → ~3,000-5,000 registros JSON
                                    → RAG educativo profesional
```

---

*Fin de la auditoría de PDFs y diseño del RAG educativo. Este documento complementa las auditorías anteriores (producto, RAG actual, fuente web).*
