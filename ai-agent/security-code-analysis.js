// ─── Security Code Analysis Module ───────────────────────────────────────────
// Analiza código fuente local para encontrar vulnerabilidades de seguridad,
// configuraciones de base de datos, endpoints, secrets hardcodeados, y
// patrones de código inseguro.
//
// Exports:
//   analyzeSourceSecurity(basePath)     → auditoría completa de seguridad del código
//   findDatabaseConfigs(basePath)       → encuentra archivos de config de BD
//   findDBEndpoints(basePath)           → encuentra endpoints que consultan la BD
//   findHardcodedSecrets(basePath)      → detecta secrets hardcodeados
//   findInsecureFunctions(basePath)     → detecta funciones peligrosas
//   findSQLInjectionPatterns(basePath)  → detecta código vulnerable a SQLi
//   findXSSPatterns(basePath)           → detecta código vulnerable a XSS
//   findAuthIssues(basePath)            → detecta problemas de autenticación

import fs from 'node:fs/promises';
import path from 'node:path';

const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.svn', 'vendor', 'dist', 'build', '.next',
  '__pycache__', '.venv', 'venv', 'env', '.tox', 'coverage',
  '.idea', '.vscode', 'bower_components', 'jspm_packages'
]);

const CODE_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs',
  '.php', '.py', '.rb', '.java', '.cs', '.go',
  '.html', '.htm', '.ejs', '.hbs', '.pug', '.twig', '.blade.php',
  '.sql', '.graphql', '.gql',
  '.json', '.yml', '.yaml', '.xml', '.toml', '.ini', '.cfg',
  '.env', '.conf', '.config', '.properties',
  '.sh', '.bash', '.bat', '.ps1',
  '.htaccess', '.nginx', '.dockerfile'
]);

function finding(analyzer, severity, title, description, file = null, line = null, evidence = null, remediation = null, reference = null) {
  return { analyzer, severity, title, description, file, line, evidence, remediation, reference, timestamp: new Date().toISOString() };
}

async function walkFiles(basePath, maxFiles = 2000) {
  const files = [];
  async function walk(dir, depth = 0) {
    if (depth > 8 || files.length >= maxFiles) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (entry.name.startsWith('.') && entry.isDirectory()) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORE_DIRS.has(entry.name)) await walk(fullPath, depth + 1);
      } else {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext) || entry.name.startsWith('.env')) {
          files.push({ path: fullPath, name: entry.name, ext });
        }
      }
    }
  }
  await walk(basePath);
  return files;
}

async function readFileSafe(filePath, maxSize = 512000) {
  try {
    const stat = await fs.stat(filePath);
    if (stat.size > maxSize) return null;
    return await fs.readFile(filePath, 'utf8');
  } catch { return null; }
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: Database Configurations
// ═════════════════════════════════════════════════════════════════════════════

const DB_CONFIG_FILES = [
  'config.php', 'database.php', 'db.php', 'connection.php', 'connect.php',
  'settings.php', 'wp-config.php', 'configuration.php', 'LocalSettings.php',
  'config.py', 'settings.py', 'database.py', 'db.py', 'local_settings.py',
  'config.js', 'database.js', 'db.js', 'knexfile.js', 'ormconfig.js', 'datasource.js',
  'config.ts', 'database.ts', 'db.ts', 'ormconfig.ts', 'datasource.ts',
  'database.yml', 'database.yaml', 'db.yaml',
  'application.properties', 'application.yml', 'persistence.xml', 'hibernate.cfg.xml',
  'appsettings.json', 'web.config', 'app.config', 'connectionStrings.config',
  'config.json', 'default.json', 'production.json', 'development.json',
  '.env', '.env.local', '.env.production', '.env.development', '.env.staging',
  'docker-compose.yml', 'docker-compose.yaml',
  'schema.sql', 'migrations', 'schema.prisma', 'schema.graphql'
];

const DB_CONNECTION_PATTERNS = [
  { pattern: /(?:mysql|mysqli|pdo).*(?:connect|new|createConnection)\s*\(/gi, type: 'MySQL connection', lang: 'PHP' },
  { pattern: /DB_HOST\s*[=:]\s*['"]([^'"]+)['"]/gi, type: 'DB_HOST variable', lang: 'any' },
  { pattern: /DB_NAME\s*[=:]\s*['"]([^'"]+)['"]/gi, type: 'DB_NAME variable', lang: 'any' },
  { pattern: /DB_USER(?:NAME)?\s*[=:]\s*['"]([^'"]+)['"]/gi, type: 'DB_USER variable', lang: 'any' },
  { pattern: /DB_PASS(?:WORD)?\s*[=:]\s*['"]([^'"]+)['"]/gi, type: 'DB_PASSWORD variable', lang: 'any' },
  { pattern: /DATABASE_URL\s*[=:]\s*['"]([^'"]+)['"]/gi, type: 'DATABASE_URL', lang: 'any' },
  { pattern: /(?:postgres|postgresql|pg):\/\/[^\s'"]+/gi, type: 'PostgreSQL connection string', lang: 'any' },
  { pattern: /mysql:\/\/[^\s'"]+/gi, type: 'MySQL connection string', lang: 'any' },
  { pattern: /mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, type: 'MongoDB connection string', lang: 'any' },
  { pattern: /redis:\/\/[^\s'"]+/gi, type: 'Redis connection string', lang: 'any' },
  { pattern: /sqlite:(?:\/\/)?[^\s'"]+/gi, type: 'SQLite connection', lang: 'any' },
  { pattern: /Server\s*=\s*[^;]+;\s*Database\s*=\s*[^;]+/gi, type: 'MSSQL connection string', lang: 'any' },
  { pattern: /jdbc:[a-z]+:\/\/[^\s'"]+/gi, type: 'JDBC connection string', lang: 'Java' },
  { pattern: /Data Source\s*=\s*[^;]+/gi, type: '.NET connection string', lang: '.NET' },
  { pattern: /(?:createPool|createConnection|Sequelize|Knex|TypeORM|Prisma|mongoose\.connect)\s*\(/gi, type: 'ORM/DB library init', lang: 'JS/TS' },
  { pattern: /DATABASES\s*=\s*\{/gi, type: 'Django DATABASES config', lang: 'Python' },
  { pattern: /(?:sqlalchemy|create_engine)\s*\(/gi, type: 'SQLAlchemy engine', lang: 'Python' },
  { pattern: /ActiveRecord::Base\.establish_connection/gi, type: 'Rails DB connection', lang: 'Ruby' }
];

export async function findDatabaseConfigs(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const configs = [];

  for (const file of files) {
    const basename = file.name.toLowerCase();
    const isConfigFile = DB_CONFIG_FILES.some(cf => basename === cf.toLowerCase() || basename.endsWith(cf.toLowerCase()));

    if (!isConfigFile) continue;

    const content = await readFileSafe(file.path);
    if (!content) continue;

    const relPath = path.relative(basePath, file.path);
    const matches = [];

    for (const { pattern, type, lang } of DB_CONNECTION_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(content)) !== null) {
        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';
        // Mask sensitive values in evidence
        const masked = lineContent.replace(/(password|pass|pwd|secret|key)\s*[=:]\s*['"]([^'"]{3})[^'"]*['"]/gi, '$1=***MASKED***');
        matches.push({ type, lang, line: lineNum, evidence: masked.slice(0, 200) });
      }
    }

    if (matches.length > 0) {
      configs.push({ file: relPath, matches });
      const hasCredentials = matches.some(m => /PASSWORD|PASS|USER|credential/i.test(m.type));
      findings.push(finding(
        'db-config', hasCredentials ? 'high' : 'medium',
        `Configuración de BD encontrada: ${relPath}`,
        `Archivo contiene ${matches.length} referencia(s) a base de datos${hasCredentials ? ' incluyendo credenciales' : ''}.`,
        relPath, matches[0].line,
        matches.map(m => `${m.type} (línea ${m.line})`).join(', '),
        hasCredentials ? 'Mover credenciales a variables de entorno. No commitear archivos con secrets.' : 'Verificar que las credenciales no estén hardcodeadas.',
        'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/02-Configuration_and_Deployment_Management_Testing/13-Test_for_Default_Credentials'
      ));
    }
  }

  return { analyzer: 'db-config', target: basePath, configsFound: configs.length, configs, findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: Database Endpoints / Routes
// ═════════════════════════════════════════════════════════════════════════════

const ENDPOINT_PATTERNS = [
  // Express.js / Node.js
  { pattern: /(?:app|router)\.(get|post|put|patch|delete|all)\s*\(\s*['"]([^'"]+)['"]/gi, type: 'Express route', extract: (m) => ({ method: m[1].toUpperCase(), path: m[2] }) },
  // PHP Laravel
  { pattern: /Route::(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi, type: 'Laravel route', extract: (m) => ({ method: m[1].toUpperCase(), path: m[2] }) },
  // Python Flask/FastAPI
  { pattern: /@(?:app|router)\.(get|post|put|patch|delete|route)\s*\(\s*['"]([^'"]+)['"]/gi, type: 'Flask/FastAPI route', extract: (m) => ({ method: m[1].toUpperCase(), path: m[2] }) },
  // Django URLs
  { pattern: /path\s*\(\s*['"]([^'"]+)['"],\s*(\w+)/gi, type: 'Django URL', extract: (m) => ({ method: 'ANY', path: m[1], handler: m[2] }) },
  // Java Spring
  { pattern: /@(?:Get|Post|Put|Delete|Request)Mapping\s*\(\s*(?:value\s*=\s*)?['"]([^'"]+)['"]/gi, type: 'Spring mapping', extract: (m) => ({ method: 'ANY', path: m[1] }) },
  // .NET
  { pattern: /\[Http(Get|Post|Put|Delete)\s*\(\s*['"]([^'"]+)['"]\s*\)\]/gi, type: '.NET route', extract: (m) => ({ method: m[1].toUpperCase(), path: m[2] }) },
  // Generic API paths
  { pattern: /['"]\/api\/[^'"]+['"]/gi, type: 'API path reference', extract: (m) => ({ method: 'UNKNOWN', path: m[0].replace(/['"]/g, '') }) }
];

const SQL_QUERY_PATTERNS = [
  /(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\s+/i,
  /\.query\s*\(/i,
  /\.execute\s*\(/i,
  /\.raw\s*\(/i,
  /DB::(?:select|insert|update|delete|statement|raw)\s*\(/i,
  /\$(?:wpdb|pdo|db|conn|mysqli)\s*->/i,
  /cursor\.execute\s*\(/i,
  /\.findOne|\.findMany|\.findAll|\.create|\.update|\.destroy/i,
  /\.where\s*\(|\.join\s*\(|\.from\s*\(/i,
  /ActiveRecord|\.find_by|\.where\(/i
];

export async function findDBEndpoints(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const endpoints = [];

  for (const file of files) {
    if (!/\.(js|ts|jsx|tsx|php|py|rb|java|cs|go)$/i.test(file.ext)) continue;
    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);
    const lines = content.split('\n');

    // Find route definitions
    const fileEndpoints = [];
    for (const { pattern, type, extract } of ENDPOINT_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(content)) !== null) {
        const lineNum = content.slice(0, m.index).split('\n').length;
        const endpoint = extract(m);
        fileEndpoints.push({ ...endpoint, type, line: lineNum, file: relPath });
      }
    }

    // For each endpoint, check if nearby code has SQL queries
    for (const ep of fileEndpoints) {
      const startLine = Math.max(0, ep.line - 2);
      const endLine = Math.min(lines.length, ep.line + 50);
      const block = lines.slice(startLine, endLine).join('\n');

      const hasSQL = SQL_QUERY_PATTERNS.some(p => p.test(block));
      ep.interactsWithDB = hasSQL;

      if (hasSQL) {
        // Check for unsafe SQL patterns (string concatenation)
        const unsafeSQL = /(?:query|execute|raw)\s*\([^)]*[`'"]\s*\+|\$\{|%s|\.format\(|f['"].*\{/i.test(block);
        ep.unsafeSQL = unsafeSQL;
        if (unsafeSQL) {
          findings.push(finding(
            'db-endpoints', 'critical',
            `Endpoint con SQL inseguro: ${ep.method} ${ep.path}`,
            'El endpoint construye consultas SQL concatenando strings, haciéndolo vulnerable a SQL injection.',
            relPath, ep.line,
            `${ep.method} ${ep.path} en ${relPath}:${ep.line}`,
            'Usar consultas parametrizadas (prepared statements) en lugar de concatenación de strings.',
            'https://owasp.org/www-community/attacks/SQL_Injection'
          ));
        }
      }
      endpoints.push(ep);
    }
  }

  const dbEndpoints = endpoints.filter(e => e.interactsWithDB);
  return {
    analyzer: 'db-endpoints',
    target: basePath,
    totalEndpoints: endpoints.length,
    dbEndpoints: dbEndpoints.length,
    endpoints: endpoints.slice(0, 200),
    findings
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: Hardcoded Secrets
// ═════════════════════════════════════════════════════════════════════════════

const SECRET_PATTERNS = [
  { pattern: /(?:password|passwd|pwd)\s*[=:]\s*['"]([^'"]{4,})['"]/gi, type: 'Hardcoded password' },
  { pattern: /(?:api[_-]?key|apikey)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'API key' },
  { pattern: /(?:secret[_-]?key|app[_-]?secret|client[_-]?secret)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'Secret key' },
  { pattern: /(?:access[_-]?token|auth[_-]?token|bearer)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'Access token' },
  { pattern: /(?:private[_-]?key)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'Private key reference' },
  { pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/gi, type: 'Private key embedded' },
  { pattern: /(?:aws[_-]?access[_-]?key[_-]?id)\s*[=:]\s*['"]([A-Z0-9]{16,})['"]/gi, type: 'AWS Access Key' },
  { pattern: /(?:aws[_-]?secret[_-]?access[_-]?key)\s*[=:]\s*['"]([^'"]{20,})['"]/gi, type: 'AWS Secret Key' },
  { pattern: /AKIA[0-9A-Z]{16}/g, type: 'AWS Access Key ID' },
  { pattern: /(?:sk|pk)[-_](?:live|test)[-_][0-9a-zA-Z]{20,}/g, type: 'Stripe API key' },
  { pattern: /ghp_[0-9a-zA-Z]{36}/g, type: 'GitHub personal token' },
  { pattern: /github_pat_[0-9a-zA-Z_]{20,}/g, type: 'GitHub fine-grained token' },
  { pattern: /glpat-[0-9a-zA-Z_-]{20}/g, type: 'GitLab personal token' },
  { pattern: /xox[bpors]-[0-9a-zA-Z-]{10,}/g, type: 'Slack token' },
  { pattern: /(?:smtp[_-]?password|mail[_-]?password|email[_-]?password)\s*[=:]\s*['"]([^'"]{4,})['"]/gi, type: 'SMTP/Email password' },
  { pattern: /(?:jwt[_-]?secret|token[_-]?secret)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'JWT/Token secret' },
  { pattern: /(?:encryption[_-]?key|cipher[_-]?key|crypto[_-]?key)\s*[=:]\s*['"]([^'"]{8,})['"]/gi, type: 'Encryption key' }
];

const SECRET_IGNORE_VALUES = new Set([
  'password', 'your_password', 'your-password', 'changeme', 'change_me',
  'example', 'placeholder', 'xxx', 'yyy', 'zzz', 'test', 'testing',
  'secret', 'your_secret', 'your-secret', 'none', 'null', 'undefined',
  'TODO', 'FIXME', 'CHANGETHIS', 'INSERT_HERE', 'REPLACE_ME',
  'process.env', 'os.environ', 'env(', 'getenv(', 'config('
]);

export async function findHardcodedSecrets(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const secrets = [];

  for (const file of files) {
    // Skip binary-like and known safe files
    if (/\.(lock|map|min\.|bundle\.)/.test(file.name)) continue;
    if (file.name === 'package-lock.json' || file.name === 'yarn.lock') continue;

    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);
    const isExample = /example|sample|template|\.example|\.sample/i.test(file.name);

    for (const { pattern, type } of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(content)) !== null) {
        const value = m[1] || m[0];
        // Filter out obvious placeholders
        if (SECRET_IGNORE_VALUES.has(value.toLowerCase())) continue;
        if (/^['"]\s*\+|process\.env|os\.environ|getenv|config\(/i.test(value)) continue;

        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';

        // Skip comments
        if (/^\s*(?:\/\/|#|\/\*|\*|<!--)/.test(lineContent)) continue;

        const masked = value.slice(0, 3) + '***' + value.slice(-2);
        secrets.push({ file: relPath, type, line: lineNum, masked });
        findings.push(finding(
          'secrets', isExample ? 'low' : 'critical',
          `${type} encontrado: ${relPath}`,
          `Se detectó un posible ${type.toLowerCase()} hardcodeado en el código fuente.`,
          relPath, lineNum,
          `Línea ${lineNum}: ${type} (valor: ${masked})`,
          'Mover el secret a variables de entorno (.env) o un gestor de secretos. Agregar el archivo a .gitignore. Rotar el secret si fue commiteado.',
          'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/02-Configuration_and_Deployment_Management_Testing/04-Review_Old_Backup_and_Unreferenced_Files_for_Sensitive_Information'
        ));
      }
    }
  }

  return { analyzer: 'secrets', target: basePath, secretsFound: secrets.length, secrets: secrets.slice(0, 100), findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: Insecure Functions
// ═════════════════════════════════════════════════════════════════════════════

const INSECURE_FUNCTIONS = [
  // JavaScript/Node.js
  { pattern: /\beval\s*\(/g, type: 'eval()', lang: 'JS', severity: 'high', desc: 'Ejecuta código arbitrario, vulnerable a inyección de código.' },
  { pattern: /new\s+Function\s*\(/g, type: 'new Function()', lang: 'JS', severity: 'high', desc: 'Ejecuta código dinámico, similar a eval().' },
  { pattern: /child_process\.exec\s*\(/g, type: 'child_process.exec()', lang: 'JS', severity: 'high', desc: 'Ejecución de comandos del sistema, vulnerable a command injection.' },
  { pattern: /\.innerHTML\s*=/g, type: 'innerHTML assignment', lang: 'JS', severity: 'medium', desc: 'Inserta HTML sin sanitizar, vulnerable a XSS.' },
  { pattern: /document\.write\s*\(/g, type: 'document.write()', lang: 'JS', severity: 'medium', desc: 'Escribe HTML sin sanitizar al DOM.' },
  { pattern: /\$\(.*\)\.html\s*\(/g, type: 'jQuery .html()', lang: 'JS', severity: 'medium', desc: 'Inserta HTML sin sanitizar via jQuery.' },
  // PHP
  { pattern: /\b(?:exec|system|passthru|shell_exec|popen|proc_open)\s*\(/g, type: 'Shell execution (PHP)', lang: 'PHP', severity: 'critical', desc: 'Ejecución de comandos del sistema.' },
  { pattern: /\beval\s*\(\s*\$/g, type: 'eval() con variable (PHP)', lang: 'PHP', severity: 'critical', desc: 'Ejecuta código PHP dinámico desde variable.' },
  { pattern: /\bunserialize\s*\(/g, type: 'unserialize() (PHP)', lang: 'PHP', severity: 'high', desc: 'Deserialización insegura, vulnerable a object injection.' },
  { pattern: /\bextract\s*\(\s*\$_(GET|POST|REQUEST)/g, type: 'extract() de superglobal', lang: 'PHP', severity: 'critical', desc: 'Extrae variables de entrada del usuario directamente al scope.' },
  { pattern: /\bmysql_query\s*\(/g, type: 'mysql_query() deprecated', lang: 'PHP', severity: 'high', desc: 'Función MySQL deprecated, sin soporte para prepared statements.' },
  // Python
  { pattern: /\bos\.system\s*\(/g, type: 'os.system()', lang: 'Python', severity: 'high', desc: 'Ejecución de comandos del sistema.' },
  { pattern: /\bsubprocess\.call\s*\([^)]*shell\s*=\s*True/g, type: 'subprocess con shell=True', lang: 'Python', severity: 'high', desc: 'Ejecución de shell, vulnerable a command injection.' },
  { pattern: /\bpickle\.loads?\s*\(/g, type: 'pickle.load()', lang: 'Python', severity: 'high', desc: 'Deserialización insegura, puede ejecutar código arbitrario.' },
  { pattern: /\byaml\.load\s*\([^)]*(?!Loader)/g, type: 'yaml.load() sin Loader', lang: 'Python', severity: 'medium', desc: 'YAML load sin safe loader puede ejecutar código.' },
  // General
  { pattern: /\bmd5\s*\(|MD5\(/g, type: 'MD5 hash', lang: 'any', severity: 'medium', desc: 'MD5 es criptográficamente roto, no usar para passwords ni seguridad.' },
  { pattern: /\bsha1\s*\(|SHA1\(/g, type: 'SHA1 hash', lang: 'any', severity: 'low', desc: 'SHA1 tiene colisiones conocidas, preferir SHA-256+.' },
  { pattern: /Math\.random\s*\(\)/g, type: 'Math.random()', lang: 'JS', severity: 'medium', desc: 'No es criptográficamente seguro. Usar crypto.randomBytes() para seguridad.' }
];

export async function findInsecureFunctions(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const occurrences = [];

  for (const file of files) {
    if (/\.(json|yml|yaml|xml|md|txt|css|svg|lock|map)$/i.test(file.ext)) continue;
    if (/\.min\./i.test(file.name)) continue;
    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);

    for (const func of INSECURE_FUNCTIONS) {
      func.pattern.lastIndex = 0;
      let m;
      while ((m = func.pattern.exec(content)) !== null) {
        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';
        if (/^\s*(?:\/\/|#|\/\*|\*|<!--)/.test(lineContent)) continue;

        occurrences.push({ file: relPath, function: func.type, lang: func.lang, line: lineNum });
        findings.push(finding(
          'insecure-functions', func.severity,
          `Función insegura: ${func.type} en ${relPath}`,
          func.desc,
          relPath, lineNum,
          `Línea ${lineNum}: ${lineContent.slice(0, 150)}`,
          `Reemplazar ${func.type} con una alternativa segura.`
        ));
      }
    }
  }

  return { analyzer: 'insecure-functions', target: basePath, issuesFound: occurrences.length, occurrences: occurrences.slice(0, 200), findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: SQL Injection Patterns in Code
// ═════════════════════════════════════════════════════════════════════════════

const SQLI_CODE_PATTERNS = [
  // String concatenation in SQL
  { pattern: /(?:query|execute|prepare|raw)\s*\(\s*['"`](?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP)[^'"]*['"`]\s*\+/gi, desc: 'Concatenación de string en query SQL', severity: 'critical' },
  { pattern: /(?:query|execute|prepare|raw)\s*\(\s*['"`](?:SELECT|INSERT|UPDATE|DELETE)[^'"]*\$\{/gi, desc: 'Template literal en query SQL', severity: 'critical' },
  // PHP specific
  { pattern: /\$(?:sql|query|stmt)\s*=\s*['"](?:SELECT|INSERT|UPDATE|DELETE)[^'"]*['"]?\s*\.\s*\$/gi, desc: 'Concatenación PHP en SQL', severity: 'critical' },
  { pattern: /mysql_query\s*\(\s*['"](?:SELECT|INSERT|UPDATE|DELETE)[^'"]*\$_/gi, desc: 'Input de usuario directo en mysql_query()', severity: 'critical' },
  { pattern: /\$_(GET|POST|REQUEST|COOKIE)\s*\[.*\].*(?:SELECT|INSERT|UPDATE|DELETE)/gi, desc: 'Superglobal PHP en consulta SQL', severity: 'critical' },
  // Python specific
  { pattern: /cursor\.execute\s*\(\s*(?:f['"]|['"].*%|['"].*\.format)/gi, desc: 'f-string o format en cursor.execute()', severity: 'critical' },
  // Ruby
  { pattern: /\.where\s*\(\s*['"].*#\{/gi, desc: 'Interpolación Ruby en where()', severity: 'high' },
  // General - String building with user input near SQL
  { pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\s+.*(?:req\.(?:body|params|query)|request\.(GET|POST|args|form))/gi, desc: 'Input de request en SQL', severity: 'critical' }
];

export async function findSQLInjectionPatterns(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const vulnerabilities = [];

  for (const file of files) {
    if (!/\.(js|ts|php|py|rb|java|cs|go)$/i.test(file.ext)) continue;
    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);

    for (const { pattern, desc, severity } of SQLI_CODE_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(content)) !== null) {
        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';
        if (/^\s*(?:\/\/|#|\/\*|\*|<!--)/.test(lineContent)) continue;

        vulnerabilities.push({ file: relPath, line: lineNum, description: desc, evidence: lineContent.slice(0, 200) });
        findings.push(finding(
          'sqli-code', severity,
          `SQL Injection en código: ${relPath}:${lineNum}`,
          desc,
          relPath, lineNum,
          lineContent.slice(0, 200),
          'Usar consultas parametrizadas (prepared statements). Nunca concatenar input del usuario en SQL.',
          'https://owasp.org/www-community/attacks/SQL_Injection'
        ));
      }
    }
  }

  return { analyzer: 'sqli-code', target: basePath, vulnerabilitiesFound: vulnerabilities.length, vulnerabilities: vulnerabilities.slice(0, 100), findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: XSS Patterns in Code
// ═════════════════════════════════════════════════════════════════════════════

const XSS_CODE_PATTERNS = [
  // Direct output of user input
  { pattern: /\.innerHTML\s*=\s*(?:req\.(?:body|params|query)|request\.|document\.location|window\.location|location\.search)/gi, desc: 'Input de usuario asignado a innerHTML', severity: 'high' },
  { pattern: /document\.write\s*\(.*(?:req\.|request\.|location\.|document\.cookie)/gi, desc: 'Input de usuario en document.write()', severity: 'high' },
  // PHP echo without escaping
  { pattern: /<\?=?\s*\$_(GET|POST|REQUEST|COOKIE)\s*\[/gi, desc: 'Output directo de superglobal PHP sin escape', severity: 'critical' },
  { pattern: /echo\s+\$_(GET|POST|REQUEST|COOKIE)\s*\[/gi, desc: 'Echo de superglobal PHP sin escape', severity: 'critical' },
  // Template engines without auto-escaping
  { pattern: /\{\{\{[^}]+\}\}\}/g, desc: 'Triple-mustache (unescaped output) en template', severity: 'medium' },
  { pattern: /\{!![^}]+!!\}/g, desc: 'Blade unescaped output {!! !!}', severity: 'medium' },
  { pattern: /\|\s*safe\s*[%}]/g, desc: 'Filtro |safe en template (desactiva auto-escape)', severity: 'medium' },
  { pattern: /dangerouslySetInnerHTML/g, desc: 'React dangerouslySetInnerHTML', severity: 'medium' },
  // jQuery DOM manipulation
  { pattern: /\$\(.*\)\.(html|append|prepend|after|before)\s*\(\s*(?:req|request|data|response|input|user)/gi, desc: 'jQuery DOM manipulation con datos dinámicos', severity: 'medium' },
  // Python
  { pattern: /\|safe\b/g, desc: 'Django |safe filter (bypass auto-escaping)', severity: 'medium' },
  { pattern: /Markup\s*\(/g, desc: 'Flask Markup() (bypass auto-escaping)', severity: 'medium' }
];

export async function findXSSPatterns(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const vulnerabilities = [];

  for (const file of files) {
    if (!/\.(js|ts|jsx|tsx|php|py|rb|html|htm|ejs|hbs|twig|blade\.php)$/i.test(file.ext) && !file.name.endsWith('.blade.php')) continue;
    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);

    for (const { pattern, desc, severity } of XSS_CODE_PATTERNS) {
      pattern.lastIndex = 0;
      let m;
      while ((m = pattern.exec(content)) !== null) {
        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';
        if (/^\s*(?:\/\/|#|\/\*|\*|<!--)/.test(lineContent)) continue;

        vulnerabilities.push({ file: relPath, line: lineNum, description: desc, evidence: lineContent.slice(0, 200) });
        findings.push(finding(
          'xss-code', severity,
          `Posible XSS en código: ${relPath}:${lineNum}`,
          desc,
          relPath, lineNum,
          lineContent.slice(0, 200),
          'Sanitizar y escapar toda salida de datos dinámicos. Usar funciones de escape del framework (htmlspecialchars, escape(), etc.).',
          'https://owasp.org/www-community/attacks/xss/'
        ));
      }
    }
  }

  return { analyzer: 'xss-code', target: basePath, vulnerabilitiesFound: vulnerabilities.length, vulnerabilities: vulnerabilities.slice(0, 100), findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FIND: Authentication Issues
// ═════════════════════════════════════════════════════════════════════════════

const AUTH_ISSUE_PATTERNS = [
  { pattern: /(?:password|contraseña)\s*(?:===?|==)\s*['"][^'"]+['"]/gi, type: 'Comparación de password con string literal', severity: 'critical' },
  { pattern: /(?:isAdmin|is_admin|role)\s*(?:===?|==)\s*['"](?:admin|root|true)['"]/gi, type: 'Verificación de rol por comparación de string', severity: 'medium' },
  { pattern: /(?:jwt|token)\.(?:decode|verify)\s*\([^)]*(?:algorithms?\s*[=:]\s*\[?\s*['"]none['"])/gi, type: 'JWT con algoritmo "none"', severity: 'critical' },
  { pattern: /verify\s*:\s*false|rejectUnauthorized\s*:\s*false/gi, type: 'Verificación TLS desactivada', severity: 'high' },
  { pattern: /CORS.*origin\s*:\s*(?:true|\*|['"]?\*['"]?)/gi, type: 'CORS permite todos los orígenes', severity: 'medium' },
  { pattern: /session.*(?:secure|httpOnly)\s*:\s*false/gi, type: 'Session cookie flags desactivados', severity: 'high' },
  { pattern: /bcrypt.*(?:saltRounds|cost)\s*[=:]\s*(\d+)/gi, type: 'Bcrypt cost factor', severity: 'low', validate: (m) => parseInt(m[1]) < 10 ? 'Cost factor muy bajo' : null },
  { pattern: /(?:disable|skip|bypass).*(?:auth|csrf|cors|security)/gi, type: 'Bypass de seguridad en código', severity: 'high' },
  { pattern: /TODO.*(?:auth|security|password|encrypt|hash)/gi, type: 'TODO de seguridad pendiente', severity: 'medium' }
];

export async function findAuthIssues(basePath) {
  const files = await walkFiles(basePath);
  const findings = [];
  const issues = [];

  for (const file of files) {
    if (/\.(json|yml|yaml|xml|md|txt|css|svg|lock|map|sql)$/i.test(file.ext)) continue;
    if (/\.min\./i.test(file.name)) continue;
    const content = await readFileSafe(file.path);
    if (!content) continue;
    const relPath = path.relative(basePath, file.path);

    for (const authPattern of AUTH_ISSUE_PATTERNS) {
      authPattern.pattern.lastIndex = 0;
      let m;
      while ((m = authPattern.pattern.exec(content)) !== null) {
        if (authPattern.validate) {
          const msg = authPattern.validate(m);
          if (!msg) continue;
        }
        const lineNum = content.slice(0, m.index).split('\n').length;
        const lineContent = content.split('\n')[lineNum - 1]?.trim() || '';
        if (/^\s*(?:\/\/|#|\/\*|\*|<!--)/.test(lineContent)) continue;

        issues.push({ file: relPath, type: authPattern.type, line: lineNum });
        findings.push(finding(
          'auth-issues', authPattern.severity,
          `Problema de autenticación: ${authPattern.type}`,
          `Detectado en ${relPath}:${lineNum}`,
          relPath, lineNum,
          lineContent.slice(0, 200),
          'Revisar y corregir la lógica de autenticación/autorización.'
        ));
      }
    }
  }

  return { analyzer: 'auth-issues', target: basePath, issuesFound: issues.length, issues: issues.slice(0, 100), findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// FULL: Source Security Analysis
// ═════════════════════════════════════════════════════════════════════════════

export async function analyzeSourceSecurity(basePath) {
  const startTime = Date.now();
  const results = {};
  const allFindings = [];
  const errors = [];

  const runAnalyzer = async (name, fn) => {
    try {
      const result = await fn();
      results[name] = result;
      if (result.findings) allFindings.push(...result.findings);
    } catch (err) {
      errors.push({ analyzer: name, error: err.message });
    }
  };

  await runAnalyzer('secrets', () => findHardcodedSecrets(basePath));
  await runAnalyzer('db-config', () => findDatabaseConfigs(basePath));
  await runAnalyzer('db-endpoints', () => findDBEndpoints(basePath));
  await runAnalyzer('sqli-code', () => findSQLInjectionPatterns(basePath));
  await runAnalyzer('xss-code', () => findXSSPatterns(basePath));
  await runAnalyzer('insecure-functions', () => findInsecureFunctions(basePath));
  await runAnalyzer('auth-issues', () => findAuthIssues(basePath));

  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  allFindings.sort((a, b) => (severityOrder[a.severity] ?? 5) - (severityOrder[b.severity] ?? 5));

  const summary = {
    critical: allFindings.filter(f => f.severity === 'critical').length,
    high: allFindings.filter(f => f.severity === 'high').length,
    medium: allFindings.filter(f => f.severity === 'medium').length,
    low: allFindings.filter(f => f.severity === 'low').length,
    info: allFindings.filter(f => f.severity === 'info').length,
    total: allFindings.length
  };

  return {
    analyzer: 'analyzeSourceSecurity',
    target: basePath,
    summary,
    findings: allFindings,
    results,
    errors,
    duration: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}
