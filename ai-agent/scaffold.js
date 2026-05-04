import fs from 'node:fs/promises';
import path from 'node:path';
import { readJson, writeText, fileExists, runShellCommand } from './lib.js';

async function collectFiles(rootDir, predicate, acc = []) {
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const absolutePath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(absolutePath, predicate, acc);
      continue;
    }
    if (predicate(absolutePath)) {
      acc.push(absolutePath);
    }
  }
  return acc;
}

function normalizeName(name) {
  return (name || 'app')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'app';
}

function buildLandingPageFiles(projectName) {
  return {
    'index.html': `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${projectName}</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <header class="site-header">
    <div class="brand">${projectName}</div>
    <nav>
      <a href="#beneficios">Beneficios</a>
      <a href="#faq">FAQ</a>
      <a href="#contacto">Contacto</a>
    </nav>
  </header>
  <main>
    <section class="hero">
      <div>
        <p class="eyebrow">BitALCER</p>
        <h1>Automatiza desarrollo local con un agente IA bajo tu control.</h1>
        <p class="lede">Frontend, backend y contexto del repositorio desde una sola interfaz local.</p>
        <div class="cta-row">
          <a class="btn primary" href="#contacto">Solicitar demo</a>
          <a class="btn secondary" href="#beneficios">Ver beneficios</a>
        </div>
      </div>
    </section>
    <section id="beneficios" class="section cards">
      <article><h2>Codigo con contexto</h2><p>El agente entiende tu repositorio, estructura y restricciones.</p></article>
      <article><h2>Coste local</h2><p>Corre sobre Ollama y reduce dependencia de APIs externas.</p></article>
      <article><h2>Control operativo</h2><p>Logs, allowlist y modo preview antes de aplicar cambios.</p></article>
    </section>
    <section id="faq" class="section faq">
      <h2>Preguntas frecuentes</h2>
      <details open><summary>¿Puede generar frontend y backend?</summary><p>Si. Puede generar ambos y proponer esquema de base de datos.</p></details>
      <details><summary>¿Reemplaza a un equipo senior?</summary><p>No. Acelera trabajo tecnico, pero requiere supervision.</p></details>
    </section>
    <section id="contacto" class="section contact">
      <h2>Contacto</h2>
      <form id="contact-form">
        <input type="text" placeholder="Nombre" required>
        <input type="email" placeholder="Correo" required>
        <textarea placeholder="Cuéntanos tu necesidad" required></textarea>
        <button type="submit">Enviar</button>
      </form>
    </section>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    'styles.css': `:root {
  --bg: #f4efe7;
  --fg: #172033;
  --accent: #0f766e;
  --accent-2: #d97706;
}
body { margin: 0; font-family: Georgia, serif; color: var(--fg); background: radial-gradient(circle at top, #fff8ef, var(--bg) 60%); }
.site-header, .section, .hero { max-width: 1100px; margin: 0 auto; padding: 24px; }
.site-header { display: flex; justify-content: space-between; align-items: center; }
nav { display: flex; gap: 16px; }
a { color: inherit; text-decoration: none; }
.hero { min-height: 48vh; display: grid; align-items: center; }
.eyebrow { text-transform: uppercase; letter-spacing: .14em; color: var(--accent); }
h1 { font-size: clamp(2.8rem, 6vw, 4.8rem); line-height: 1; max-width: 10ch; }
.lede { max-width: 60ch; font-size: 1.1rem; }
.cta-row { display: flex; gap: 12px; margin-top: 20px; }
.btn, button { border: 0; padding: 12px 18px; border-radius: 999px; cursor: pointer; }
.btn.primary, button { background: var(--accent); color: white; }
.btn.secondary { background: white; border: 1px solid rgba(0,0,0,.15); }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
.cards article, .faq details, .contact form { background: rgba(255,255,255,.7); border: 1px solid rgba(0,0,0,.08); border-radius: 18px; padding: 18px; }
.contact form { display: grid; gap: 12px; }
input, textarea { width: 100%; padding: 12px; border-radius: 12px; border: 1px solid rgba(0,0,0,.15); }
`,
    'app.js': `document.getElementById('contact-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  alert('Formulario de demostración enviado.');
});
`
  };
}

function buildNodeApiFiles(projectName) {
  return {
    'package.json': JSON.stringify({
      name: normalizeName(projectName),
      private: true,
      type: 'module',
      scripts: {
        start: 'node src/server.js',
        check: 'node --check src/server.js'
      }
    }, null, 2),
    'src/server.js': `import http from 'node:http';

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: '${projectName}' }));
    return;
  }

  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(3001, '127.0.0.1', () => {
  console.log('API listening on http://127.0.0.1:3001');
});
`
  };
}

function buildFullstackFiles(projectName) {
  return {
    'README.md': `# ${projectName}

Proyecto fullstack base con frontend estatico, API Node.js y esquema SQL inicial.
`,
    'apps/web/index.html': buildLandingPageFiles(projectName)['index.html'],
    'apps/web/styles.css': buildLandingPageFiles(projectName)['styles.css'],
    'apps/web/app.js': buildLandingPageFiles(projectName)['app.js'],
    'apps/api/package.json': JSON.stringify({
      name: `${normalizeName(projectName)}-api`,
      private: true,
      type: 'module',
      scripts: {
        start: 'node src/server.js',
        check: 'node --check src/server.js'
      }
    }, null, 2),
    'apps/api/src/server.js': `import http from 'node:http';

const routes = {
  '/health': () => ({ ok: true, service: '${projectName}-api' }),
  '/api/products': () => ([{ id: 1, name: 'Plan Base', price: 49 }])
};

const server = http.createServer((req, res) => {
  const handler = routes[req.url];
  if (!handler) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(handler()));
});

server.listen(3002, '127.0.0.1', () => {
  console.log('Fullstack API listening on http://127.0.0.1:3002');
});
`,
    'database/schema.sql': `create table if not exists leads (
  id serial primary key,
  name varchar(120) not null,
  email varchar(180) not null,
  message text not null,
  created_at timestamptz not null default now()
);
`
  };
}

function getScaffoldFiles(profileName, projectName) {
  switch (profileName) {
    case 'landing-page':
      return buildLandingPageFiles(projectName);
    case 'node-api':
      return buildNodeApiFiles(projectName);
    case 'fullstack-web':
      return buildFullstackFiles(projectName);
    default:
      return null;
  }
}

export async function createProjectScaffold(workspaceRoot, profileName, projectName, targetPath = 'scaffold-output') {
  const safeName = normalizeName(projectName);
  const files = getScaffoldFiles(profileName, projectName);
  if (!files) {
    throw new Error(`Unsupported scaffold profile: ${profileName}`);
  }

  const outputRoot = path.resolve(workspaceRoot, targetPath, safeName);
  const createdFiles = [];
  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = path.join(outputRoot, relativePath);
    await writeText(absolutePath, content);
    createdFiles.push(absolutePath);
  }

  return {
    profile: profileName,
    projectName: safeName,
    outputRoot,
    files: createdFiles
  };
}

export async function validateProjectScaffold(outputRoot) {
  const result = {
    root: outputRoot,
    exists: await fileExists(outputRoot),
    jsChecks: [],
    packageJsonChecks: [],
    ok: true
  };

  if (!result.exists) {
    return { ...result, ok: false, error: 'Scaffold root does not exist' };
  }

  const jsFiles = await collectFiles(outputRoot, (filePath) => filePath.endsWith('.js'));
  for (const filePath of jsFiles) {
    const check = await runShellCommand(`node --check "${filePath}"`, outputRoot);
    result.jsChecks.push({ file: filePath, code: check.code, stderr: check.stderr.trim() });
    if (check.code !== 0) result.ok = false;
  }

  const packageCandidates = ['package.json', 'apps/api/package.json'];
  for (const relativePath of packageCandidates) {
    const absolutePath = path.join(outputRoot, relativePath);
    if (await fileExists(absolutePath)) {
      try {
        const parsed = await readJson(absolutePath);
        result.packageJsonChecks.push({ file: absolutePath, valid: true, name: parsed.name ?? null });
      } catch (error) {
        result.packageJsonChecks.push({ file: absolutePath, valid: false, error: error instanceof Error ? error.message : String(error) });
        result.ok = false;
      }
    }
  }

  return result;
}
