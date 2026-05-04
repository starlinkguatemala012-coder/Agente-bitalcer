// ─── Security Scanner Module ─────────────────────────────────────────────────
// Escáneres de seguridad web para BitALCER AI Agent.
// Implementado con módulos nativos de Node.js (zero external deps).
//
// Exports:
//   httpRequest(url, options)        → flexible HTTP client
//   scanHeaders(url)                 → HTTP security headers analysis
//   scanCookies(url)                 → cookie security flags analysis
//   scanSSL(hostname, port?)         → TLS/SSL certificate & protocol analysis
//   scanCORS(url)                    → CORS misconfiguration detection
//   scanDNS(hostname)                → DNS records & email security analysis
//   scanTech(url)                    → technology fingerprinting
//   scanDirectories(url, options?)   → common path enumeration
//   crawlSite(url, options?)         → internal link discovery
//   scanForms(url)                   → form security analysis
//   scanXSS(url, params?)            → reflected XSS detection
//   scanSQLi(url, params?)           → SQL injection detection
//   scanOpenRedirect(url)            → open redirect detection
//   scanPorts(hostname, ports?)      → TCP port scanning
//   securityScan(url, options?)      → orchestrated full scan

import https from 'node:https';
import http from 'node:http';
import tls from 'node:tls';
import net from 'node:net';
import dns from 'node:dns/promises';
import { URL } from 'node:url';
import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';

// ═════════════════════════════════════════════════════════════════════════════
// CONFIGURATION DEFAULTS
// ═════════════════════════════════════════════════════════════════════════════

const DEFAULTS = {
  requestDelayMs: 100,
  maxConcurrentRequests: 5,
  timeoutPerRequestMs: 10000,
  maxCrawlDepth: 3,
  maxCrawlPages: 50,
  maxRequestsPerScan: 500,
  userAgent: 'BitALCER-SecurityScanner/1.0 (authorized-scan)',
  blockedTargets: ['localhost', '127.0.0.1', '0.0.0.0', '::1'],
  blockedPatterns: [/\.local$/, /\.internal$/, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./]
};

let scannerConfig = { ...DEFAULTS };

export function configureScannerDefaults(cfg = {}) {
  scannerConfig = { ...DEFAULTS, ...cfg };
}

function isTargetBlocked(hostname) {
  const lower = hostname.toLowerCase();
  if (scannerConfig.blockedTargets.includes(lower)) return true;
  for (const p of scannerConfig.blockedPatterns) {
    if (p.test(lower)) return true;
  }
  return false;
}

function validateTarget(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error(`URL inválida: ${url}`); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Solo se permiten URLs http/https. Recibido: ${parsed.protocol}`);
  }
  if (isTargetBlocked(parsed.hostname)) {
    throw new Error(`Target bloqueado por política de seguridad: ${parsed.hostname}`);
  }
  return parsed;
}

function finding(scanner, severity, title, description, evidence = null, remediation = null, reference = null) {
  return {
    scanner,
    severity,
    title,
    description,
    evidence,
    remediation,
    reference,
    timestamp: new Date().toISOString()
  };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ═════════════════════════════════════════════════════════════════════════════
// HTTP REQUEST — Flexible HTTP client
// ═════════════════════════════════════════════════════════════════════════════

let requestCount = 0;
let lastRequestTime = 0;

async function throttle() {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < scannerConfig.requestDelayMs) {
    await sleep(scannerConfig.requestDelayMs - elapsed);
  }
  lastRequestTime = Date.now();
  requestCount++;
  if (requestCount > scannerConfig.maxRequestsPerScan) {
    throw new Error(`Límite de requests por escaneo alcanzado (${scannerConfig.maxRequestsPerScan})`);
  }
}

export function resetRequestCounter() { requestCount = 0; lastRequestTime = 0; }

export async function httpRequest(url, options = {}) {
  const parsed = validateTarget(url);
  await throttle();

  const method = (options.method || 'GET').toUpperCase();
  const timeout = options.timeout || scannerConfig.timeoutPerRequestMs;
  const followRedirects = options.followRedirects ?? false;
  const maxRedirects = options.maxRedirects ?? 3;

  const headers = {
    'user-agent': scannerConfig.userAgent,
    'accept': options.accept || '*/*',
    ...options.headers
  };

  const lib = parsed.protocol === 'https:' ? https : http;

  const makeRequest = (targetUrl, redirectsLeft) => {
    const target = new URL(targetUrl);
    if (isTargetBlocked(target.hostname)) {
      return Promise.reject(new Error(`Redirect bloqueado por política de seguridad: ${target.hostname}`));
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return Promise.reject(new Error(`Redirect a protocolo no permitido: ${target.protocol}`));
    }
    return new Promise((resolve, reject) => {
      const reqOptions = {
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: target.pathname + target.search,
        method,
        timeout,
        rejectUnauthorized: false,
        headers
      };

      const reqLib = target.protocol === 'https:' ? https : http;
      const startTime = Date.now();
      const req = reqLib.request(reqOptions, (res) => {
        if (followRedirects && [301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
          let redirectUrl = res.headers.location;
          if (redirectUrl.startsWith('/')) redirectUrl = `${target.protocol}//${target.host}${redirectUrl}`;
          else if (!redirectUrl.startsWith('http')) redirectUrl = `${target.protocol}//${target.host}${target.pathname.replace(/[^/]+$/, '')}${redirectUrl}`;
          makeRequest(redirectUrl, redirectsLeft - 1).then(resolve).catch(reject);
          return;
        }

        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            url: targetUrl,
            statusCode: res.statusCode,
            headers: res.headers,
            rawHeaders: res.rawHeaders,
            body: Buffer.concat(chunks).toString('utf8'),
            timing: Date.now() - startTime
          });
        });
        res.on('error', reject);
      });

      req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout (${timeout}ms)`)); });
      req.on('error', reject);

      if (options.body) req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
      req.end();
    });
  };

  return makeRequest(url, followRedirects ? maxRedirects : 0);
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: HTTP Security Headers
// ═════════════════════════════════════════════════════════════════════════════

const SECURITY_HEADERS = [
  {
    name: 'Strict-Transport-Security',
    severity: 'high',
    description: 'Protege contra ataques de downgrade de HTTPS a HTTP (HSTS).',
    remediation: 'Agregar header: Strict-Transport-Security: max-age=31536000; includeSubDomains; preload',
    reference: 'https://owasp.org/www-project-secure-headers/#strict-transport-security',
    validate: (val) => {
      if (!val) return { present: false };
      const maxAge = val.match(/max-age=(\d+)/i);
      const issues = [];
      if (maxAge && parseInt(maxAge[1]) < 31536000) issues.push('max-age menor a 1 año');
      if (!/includeSubDomains/i.test(val)) issues.push('falta includeSubDomains');
      return { present: true, value: val, issues };
    }
  },
  {
    name: 'Content-Security-Policy',
    severity: 'high',
    description: 'Previene XSS, clickjacking y otros ataques de inyección de contenido.',
    remediation: "Implementar CSP. Mínimo: Content-Security-Policy: default-src 'self'",
    reference: 'https://owasp.org/www-project-secure-headers/#content-security-policy',
    validate: (val) => {
      if (!val) return { present: false };
      const issues = [];
      if (/unsafe-inline/i.test(val)) issues.push("contiene 'unsafe-inline'");
      if (/unsafe-eval/i.test(val)) issues.push("contiene 'unsafe-eval'");
      if (/\*/i.test(val) && /default-src|script-src/.test(val)) issues.push('usa wildcard (*) en directivas críticas');
      return { present: true, value: val, issues };
    }
  },
  {
    name: 'X-Frame-Options',
    severity: 'medium',
    description: 'Protege contra clickjacking al controlar si el sitio puede ser embebido en iframes.',
    remediation: 'Agregar header: X-Frame-Options: DENY (o SAMEORIGIN)',
    reference: 'https://owasp.org/www-project-secure-headers/#x-frame-options',
    validate: (val) => {
      if (!val) return { present: false };
      const issues = [];
      if (!/^(DENY|SAMEORIGIN)$/i.test(val.trim())) issues.push(`valor inusual: ${val}`);
      return { present: true, value: val, issues };
    }
  },
  {
    name: 'X-Content-Type-Options',
    severity: 'medium',
    description: 'Previene MIME-sniffing que puede llevar a ataques XSS.',
    remediation: 'Agregar header: X-Content-Type-Options: nosniff',
    reference: 'https://owasp.org/www-project-secure-headers/#x-content-type-options',
    validate: (val) => {
      if (!val) return { present: false };
      return { present: true, value: val, issues: val.trim().toLowerCase() !== 'nosniff' ? ['valor incorrecto'] : [] };
    }
  },
  {
    name: 'Referrer-Policy',
    severity: 'low',
    description: 'Controla cuánta información del referrer se envía en las peticiones.',
    remediation: 'Agregar header: Referrer-Policy: strict-origin-when-cross-origin',
    reference: 'https://owasp.org/www-project-secure-headers/#referrer-policy',
    validate: (val) => ({ present: !!val, value: val, issues: [] })
  },
  {
    name: 'Permissions-Policy',
    severity: 'low',
    description: 'Controla qué APIs del navegador puede usar el sitio (cámara, micrófono, geolocation, etc.).',
    remediation: 'Agregar header: Permissions-Policy: camera=(), microphone=(), geolocation=()',
    reference: 'https://owasp.org/www-project-secure-headers/#permissions-policy',
    validate: (val) => ({ present: !!val, value: val, issues: [] })
  },
  {
    name: 'X-XSS-Protection',
    severity: 'info',
    description: 'Header legacy de protección XSS del navegador. Obsoleto pero su ausencia no es crítica.',
    remediation: 'Agregar header: X-XSS-Protection: 0 (desactivar filtro legacy que puede causar problemas)',
    reference: 'https://owasp.org/www-project-secure-headers/#x-xss-protection',
    validate: (val) => ({ present: !!val, value: val, issues: [] })
  }
];

const DANGEROUS_HEADERS = [
  { name: 'Server', description: 'Revela software del servidor', severity: 'low' },
  { name: 'X-Powered-By', description: 'Revela tecnología backend', severity: 'medium' },
  { name: 'X-AspNet-Version', description: 'Revela versión de ASP.NET', severity: 'medium' },
  { name: 'X-AspNetMvc-Version', description: 'Revela versión de ASP.NET MVC', severity: 'medium' }
];

export async function scanHeaders(url) {
  const parsed = validateTarget(url);
  const response = await httpRequest(url, { method: 'GET', followRedirects: true });
  const findings = [];
  const headers = response.headers;

  for (const hdr of SECURITY_HEADERS) {
    const val = headers[hdr.name.toLowerCase()] || null;
    const result = hdr.validate(val);

    if (!result.present) {
      findings.push(finding('headers', hdr.severity, `Header faltante: ${hdr.name}`, hdr.description, null, hdr.remediation, hdr.reference));
    } else if (result.issues && result.issues.length > 0) {
      findings.push(finding('headers', 'low', `Header ${hdr.name} con problemas`, `${hdr.description} Problemas: ${result.issues.join(', ')}`, `Valor actual: ${result.value}`, hdr.remediation, hdr.reference));
    }
  }

  for (const dh of DANGEROUS_HEADERS) {
    const val = headers[dh.name.toLowerCase()];
    if (val) {
      findings.push(finding('headers', dh.severity, `Header informativo expuesto: ${dh.name}`, dh.description, `${dh.name}: ${val}`, `Remover o enmascarar el header ${dh.name} en producción.`));
    }
  }

  return {
    scanner: 'headers',
    target: url,
    statusCode: response.statusCode,
    headersAnalyzed: Object.keys(headers).length,
    findings,
    raw: {
      securityHeaders: SECURITY_HEADERS.map(h => ({ name: h.name, value: headers[h.name.toLowerCase()] || null })),
      allHeaders: headers
    },
    timing: response.timing
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Cookies
// ═════════════════════════════════════════════════════════════════════════════

function parseCookies(headers) {
  const setCookies = headers['set-cookie'];
  if (!setCookies) return [];
  const list = Array.isArray(setCookies) ? setCookies : [setCookies];
  return list.map(raw => {
    const parts = raw.split(';').map(p => p.trim());
    const [nameVal, ...attrs] = parts;
    const eqIdx = nameVal.indexOf('=');
    const name = eqIdx >= 0 ? nameVal.slice(0, eqIdx) : nameVal;
    const value = eqIdx >= 0 ? nameVal.slice(eqIdx + 1) : '';
    const flags = {};
    for (const attr of attrs) {
      const lower = attr.toLowerCase();
      if (lower === 'httponly') flags.httpOnly = true;
      else if (lower === 'secure') flags.secure = true;
      else if (lower.startsWith('samesite=')) flags.sameSite = attr.split('=')[1];
      else if (lower.startsWith('path=')) flags.path = attr.split('=')[1];
      else if (lower.startsWith('domain=')) flags.domain = attr.split('=')[1];
      else if (lower.startsWith('max-age=')) flags.maxAge = parseInt(attr.split('=')[1]);
      else if (lower.startsWith('expires=')) flags.expires = attr.split('=')[1];
    }
    return { name, value: value.slice(0, 20) + (value.length > 20 ? '...' : ''), flags, raw };
  });
}

export async function scanCookies(url) {
  const parsed = validateTarget(url);
  const isHTTPS = parsed.protocol === 'https:';
  const response = await httpRequest(url, { method: 'GET', followRedirects: true });
  const cookies = parseCookies(response.headers);
  const findings = [];

  for (const cookie of cookies) {
    const f = cookie.flags;
    const isSensitive = /sess|token|auth|jwt|sid|login|user|csrf/i.test(cookie.name);

    if (!f.httpOnly && isSensitive) {
      findings.push(finding('cookies', 'high', `Cookie sensible sin HttpOnly: ${cookie.name}`, 'Cookie accesible via JavaScript, vulnerable a robo por XSS.', `Set-Cookie: ${cookie.name}=...`, `Agregar flag HttpOnly a la cookie ${cookie.name}.`, 'https://owasp.org/www-community/HttpOnly'));
    }

    if (!f.secure && isHTTPS) {
      findings.push(finding('cookies', 'medium', `Cookie sin flag Secure: ${cookie.name}`, 'Cookie puede ser enviada en conexiones HTTP inseguras.', null, `Agregar flag Secure a la cookie ${cookie.name}.`));
    }

    if (!f.sameSite && isSensitive) {
      findings.push(finding('cookies', 'medium', `Cookie sensible sin SameSite: ${cookie.name}`, 'Sin protección contra CSRF por atributo SameSite.', null, `Agregar SameSite=Lax o SameSite=Strict a la cookie ${cookie.name}.`, 'https://owasp.org/www-community/SameSite'));
    }
  }

  if (cookies.length === 0) {
    findings.push(finding('cookies', 'info', 'No se detectaron cookies', 'El servidor no estableció cookies en la respuesta inicial.'));
  }

  return { scanner: 'cookies', target: url, cookiesFound: cookies.length, cookies: cookies.map(c => ({ name: c.name, flags: c.flags })), findings, timing: response.timing };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: SSL/TLS
// ═════════════════════════════════════════════════════════════════════════════

export async function scanSSL(hostname, port = 443) {
  if (isTargetBlocked(hostname)) throw new Error(`Target bloqueado: ${hostname}`);

  const findings = [];

  const result = await new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: hostname,
      port,
      rejectUnauthorized: false,
      servername: hostname,
      timeout: scannerConfig.timeoutPerRequestMs
    }, () => {
      const cert = socket.getPeerCertificate(true);
      const protocol = socket.getProtocol();
      const cipher = socket.getCipherName ? socket.getCipherName() : (socket.getCipher?.()?.name || 'unknown');
      const authorized = socket.authorized;
      const authError = socket.authorizationError;

      socket.end();
      resolve({ cert, protocol, cipher, authorized, authError });
    });
    socket.on('timeout', () => { socket.destroy(); reject(new Error('TLS connection timeout')); });
    socket.on('error', reject);
  });

  const { cert, protocol, cipher, authorized, authError } = result;

  if (!authorized) {
    findings.push(finding('ssl', 'high', 'Certificado SSL no válido', `El certificado no pasó validación: ${authError}`, `Error: ${authError}`, 'Obtener un certificado válido de una CA reconocida (ej: Let\'s Encrypt).', 'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/09-Testing_for_Weak_Cryptography/01-Testing_for_Weak_Transport_Layer_Security'));
  }

  const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
  const now = new Date();
  if (validTo) {
    const daysLeft = Math.floor((validTo - now) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0) {
      findings.push(finding('ssl', 'critical', 'Certificado SSL expirado', `El certificado expiró hace ${Math.abs(daysLeft)} días.`, `Expiración: ${cert.valid_to}`, 'Renovar el certificado SSL inmediatamente.'));
    } else if (daysLeft < 30) {
      findings.push(finding('ssl', 'medium', 'Certificado SSL próximo a expirar', `El certificado expira en ${daysLeft} días.`, `Expiración: ${cert.valid_to}`, 'Renovar el certificado SSL antes de que expire.'));
    }
  }

  const weakProtocols = ['SSLv3', 'TLSv1', 'TLSv1.1'];
  if (weakProtocols.includes(protocol)) {
    findings.push(finding('ssl', 'high', `Protocolo TLS débil: ${protocol}`, 'Versiones antiguas de TLS tienen vulnerabilidades conocidas (POODLE, BEAST, etc.).', `Protocolo: ${protocol}`, 'Configurar el servidor para usar TLSv1.2 o TLSv1.3 como mínimo.', 'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/09-Testing_for_Weak_Cryptography/01-Testing_for_Weak_Transport_Layer_Security'));
  }

  const weakCiphers = ['RC4', 'DES', '3DES', 'NULL', 'EXPORT', 'anon'];
  if (weakCiphers.some(w => cipher.toUpperCase().includes(w))) {
    findings.push(finding('ssl', 'high', `Cipher suite débil: ${cipher}`, 'Cipher suites débiles pueden ser comprometidas.', `Cipher: ${cipher}`, 'Configurar cipher suites fuertes (AES-256-GCM, CHACHA20, etc.).'));
  }

  const issuer = cert.issuer ? (cert.issuer.O || cert.issuer.CN || JSON.stringify(cert.issuer)) : 'unknown';
  const subject = cert.subject ? (cert.subject.CN || JSON.stringify(cert.subject)) : 'unknown';
  const san = cert.subjectaltname || '';
  const sanList = san.split(',').map(s => s.trim().replace(/^DNS:/, '')).filter(Boolean);

  return {
    scanner: 'ssl',
    target: `${hostname}:${port}`,
    certificate: {
      subject,
      issuer,
      validFrom: cert.valid_from,
      validTo: cert.valid_to,
      serialNumber: cert.serialNumber,
      fingerprint256: cert.fingerprint256,
      san: sanList.slice(0, 10)
    },
    protocol,
    cipher,
    authorized,
    authError: authError || null,
    findings
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: CORS
// ═════════════════════════════════════════════════════════════════════════════

export async function scanCORS(url) {
  const parsed = validateTarget(url);
  const findings = [];
  const tests = [];

  const origins = [
    'https://evil.com',
    'https://attacker.example.com',
    'null',
    `https://sub.${parsed.hostname}`,
    parsed.origin
  ];

  for (const origin of origins) {
    try {
      const resp = await httpRequest(url, {
        method: 'OPTIONS',
        headers: { 'Origin': origin, 'Access-Control-Request-Method': 'GET' }
      });
      const acao = resp.headers['access-control-allow-origin'];
      const acac = resp.headers['access-control-allow-credentials'];
      tests.push({ origin, acao, acac, status: resp.statusCode });
    } catch {
      tests.push({ origin, error: true });
    }
  }

  const evilTest = tests.find(t => t.origin === 'https://evil.com');
  if (evilTest && evilTest.acao === 'https://evil.com') {
    findings.push(finding('cors', 'high', 'CORS refleja origen arbitrario', 'El servidor refleja cualquier Origin en Access-Control-Allow-Origin, permitiendo acceso desde dominios maliciosos.', `Origin: https://evil.com → ACAO: ${evilTest.acao}`, 'Configurar una whitelist estricta de orígenes permitidos.', 'https://owasp.org/www-community/attacks/CORS_OriginHeaderScrutiny'));
  }

  const wildcard = tests.find(t => t.acao === '*');
  if (wildcard) {
    const withCreds = tests.find(t => t.acao === '*' && t.acac === 'true');
    if (withCreds) {
      findings.push(finding('cors', 'critical', 'CORS wildcard con credentials', 'Access-Control-Allow-Origin: * combinado con Allow-Credentials: true es una misconfiguration severa.', 'ACAO: * + ACAC: true', 'No combinar wildcard con credentials. Usar orígenes específicos.'));
    } else {
      findings.push(finding('cors', 'info', 'CORS permite todos los orígenes (wildcard)', 'Access-Control-Allow-Origin: * — aceptable si la API es pública y no usa cookies/auth.', 'ACAO: *'));
    }
  }

  const nullTest = tests.find(t => t.origin === 'null');
  if (nullTest && nullTest.acao === 'null') {
    findings.push(finding('cors', 'medium', 'CORS acepta origen null', 'El origen "null" puede ser generado por sandboxed iframes y redirects, permitiendo ataques.', 'Origin: null → ACAO: null', 'No aceptar el origen "null" en la configuración CORS.'));
  }

  return { scanner: 'cors', target: url, tests, findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: DNS
// ═════════════════════════════════════════════════════════════════════════════

export async function scanDNS(hostname) {
  if (isTargetBlocked(hostname)) throw new Error(`Target bloqueado: ${hostname}`);
  const findings = [];
  const records = {};

  try { records.A = await dns.resolve4(hostname); } catch { records.A = []; }
  try { records.AAAA = await dns.resolve6(hostname); } catch { records.AAAA = []; }
  try { records.MX = await dns.resolveMx(hostname); } catch { records.MX = []; }
  try { records.NS = await dns.resolveNs(hostname); } catch { records.NS = []; }
  try { records.TXT = await dns.resolveTxt(hostname); } catch { records.TXT = []; }
  try { records.CNAME = await dns.resolveCname(hostname); } catch { records.CNAME = []; }

  const txtFlat = records.TXT.map(arr => arr.join('')).join(' ');

  const hasSPF = /v=spf1/i.test(txtFlat);
  const hasDKIM = records.TXT.some(arr => arr.join('').includes('v=DKIM1'));
  const hasDMARC = records.TXT.some(arr => arr.join('').includes('v=DMARC1'));

  if (!hasSPF && records.MX.length > 0) {
    findings.push(finding('dns', 'medium', 'Sin registro SPF', 'No se encontró un registro SPF. El dominio es vulnerable a spoofing de email.', null, 'Agregar registro TXT con política SPF: v=spf1 include:... -all', 'https://www.cloudflare.com/learning/dns/dns-records/dns-spf-record/'));
  }

  if (!hasDMARC && records.MX.length > 0) {
    try {
      const dmarcRecords = await dns.resolveTxt(`_dmarc.${hostname}`);
      const dmarcFlat = dmarcRecords.map(a => a.join('')).join(' ');
      if (/v=DMARC1/i.test(dmarcFlat)) {
        if (/p=none/i.test(dmarcFlat)) {
          findings.push(finding('dns', 'low', 'DMARC en modo monitor (p=none)', 'DMARC está configurado pero no rechaza emails fraudulentos.', `DMARC: ${dmarcFlat.slice(0, 200)}`, 'Cambiar la política DMARC a p=quarantine o p=reject.'));
        }
      } else {
        findings.push(finding('dns', 'medium', 'Sin registro DMARC', 'No se encontró DMARC. El dominio es vulnerable a spoofing de email.', null, 'Agregar registro TXT en _dmarc.dominio: v=DMARC1; p=reject; ...'));
      }
    } catch {
      findings.push(finding('dns', 'medium', 'Sin registro DMARC', 'No se encontró registro DMARC.', null, 'Agregar registro TXT en _dmarc.dominio: v=DMARC1; p=reject; ...'));
    }
  }

  if (records.NS.length === 1) {
    findings.push(finding('dns', 'medium', 'Solo 1 servidor NS', 'Tener un solo nameserver es un punto único de fallo.', `NS: ${records.NS[0]}`, 'Configurar al menos 2 nameservers.'));
  }

  return { scanner: 'dns', target: hostname, records: { A: records.A, AAAA: records.AAAA, MX: records.MX.map(m => ({ priority: m.priority, exchange: m.exchange })), NS: records.NS, CNAME: records.CNAME }, emailSecurity: { spf: hasSPF, dkim: hasDKIM, dmarc: hasDMARC }, findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Technology Detection
// ═════════════════════════════════════════════════════════════════════════════

const TECH_SIGNATURES = {
  servers: [
    { pattern: /apache/i, name: 'Apache', source: 'server-header' },
    { pattern: /nginx/i, name: 'Nginx', source: 'server-header' },
    { pattern: /Microsoft-IIS/i, name: 'Microsoft IIS', source: 'server-header' },
    { pattern: /LiteSpeed/i, name: 'LiteSpeed', source: 'server-header' },
    { pattern: /cloudflare/i, name: 'Cloudflare', source: 'server-header' },
    { pattern: /openresty/i, name: 'OpenResty', source: 'server-header' }
  ],
  frameworks: [
    { pattern: /X-Powered-By:\s*Express/i, name: 'Express.js', source: 'header' },
    { pattern: /X-Powered-By:\s*PHP/i, name: 'PHP', source: 'header' },
    { pattern: /X-Powered-By:\s*ASP\.NET/i, name: 'ASP.NET', source: 'header' },
    { pattern: /X-Powered-By:\s*Next\.js/i, name: 'Next.js', source: 'header' }
  ],
  htmlPatterns: [
    { pattern: /wp-content|wp-includes|wordpress/i, name: 'WordPress', source: 'html' },
    { pattern: /Joomla/i, name: 'Joomla', source: 'html' },
    { pattern: /Drupal/i, name: 'Drupal', source: 'html' },
    { pattern: /shopify/i, name: 'Shopify', source: 'html' },
    { pattern: /wix\.com/i, name: 'Wix', source: 'html' },
    { pattern: /squarespace/i, name: 'Squarespace', source: 'html' },
    { pattern: /__next/i, name: 'Next.js', source: 'html' },
    { pattern: /__nuxt/i, name: 'Nuxt.js', source: 'html' },
    { pattern: /react/i, name: 'React', source: 'html' },
    { pattern: /ng-version|angular/i, name: 'Angular', source: 'html' },
    { pattern: /vue\.js|vue\.min\.js|vue@/i, name: 'Vue.js', source: 'html' },
    { pattern: /jquery/i, name: 'jQuery', source: 'html' },
    { pattern: /bootstrap/i, name: 'Bootstrap', source: 'html' },
    { pattern: /tailwindcss|tailwind/i, name: 'Tailwind CSS', source: 'html' },
    { pattern: /laravel/i, name: 'Laravel', source: 'html' },
    { pattern: /django/i, name: 'Django', source: 'html' },
    { pattern: /ruby on rails|rails/i, name: 'Ruby on Rails', source: 'html' }
  ],
  cookies: [
    { pattern: /PHPSESSID/i, name: 'PHP', source: 'cookie' },
    { pattern: /JSESSIONID/i, name: 'Java', source: 'cookie' },
    { pattern: /ASP\.NET_SessionId/i, name: 'ASP.NET', source: 'cookie' },
    { pattern: /ci_session/i, name: 'CodeIgniter', source: 'cookie' },
    { pattern: /laravel_session/i, name: 'Laravel', source: 'cookie' },
    { pattern: /connect\.sid/i, name: 'Express.js', source: 'cookie' },
    { pattern: /wp-settings|wordpress/i, name: 'WordPress', source: 'cookie' }
  ],
  meta: [
    { pattern: /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i, name: null, source: 'meta-generator' }
  ]
};

export async function scanTech(url) {
  const parsed = validateTarget(url);
  const response = await httpRequest(url, { method: 'GET', followRedirects: true });
  const detected = new Map();
  const findings = [];

  const addTech = (name, source, detail = null) => {
    if (detected.has(name)) {
      detected.get(name).sources.push(source);
    } else {
      detected.set(name, { name, sources: [source], detail });
    }
  };

  const serverHeader = response.headers['server'] || '';
  for (const sig of TECH_SIGNATURES.servers) {
    if (sig.pattern.test(serverHeader)) addTech(sig.name, sig.source, serverHeader);
  }

  const rawHeaderStr = response.rawHeaders ? response.rawHeaders.join(' ') : '';
  for (const sig of TECH_SIGNATURES.frameworks) {
    if (sig.pattern.test(rawHeaderStr)) addTech(sig.name, sig.source);
  }
  const poweredBy = response.headers['x-powered-by'];
  if (poweredBy) addTech(poweredBy, 'x-powered-by');

  for (const sig of TECH_SIGNATURES.htmlPatterns) {
    if (sig.pattern.test(response.body)) addTech(sig.name, sig.source);
  }

  const cookieStr = (response.headers['set-cookie'] || '').toString();
  for (const sig of TECH_SIGNATURES.cookies) {
    if (sig.pattern.test(cookieStr)) addTech(sig.name, sig.source);
  }

  for (const sig of TECH_SIGNATURES.meta) {
    const match = response.body.match(sig.pattern);
    if (match) addTech(match[1] || 'Unknown Generator', sig.source, match[1]);
  }

  if (serverHeader) {
    findings.push(finding('tech', 'low', 'Tecnología del servidor expuesta', `El header Server revela: ${serverHeader}`, `Server: ${serverHeader}`, 'Considerar ocultar o minimizar el header Server en producción.'));
  }
  if (poweredBy) {
    findings.push(finding('tech', 'medium', 'Header X-Powered-By expuesto', `Revela tecnología: ${poweredBy}`, `X-Powered-By: ${poweredBy}`, 'Remover el header X-Powered-By en producción.'));
  }

  return { scanner: 'tech', target: url, technologies: [...detected.values()], findings, timing: response.timing };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Directory Enumeration
// ═════════════════════════════════════════════════════════════════════════════

const COMMON_PATHS = [
  { path: '/robots.txt', description: 'Archivo robots.txt', severity: 'info' },
  { path: '/sitemap.xml', description: 'Sitemap XML', severity: 'info' },
  { path: '/.env', description: 'Archivo de variables de entorno', severity: 'critical' },
  { path: '/.git/config', description: 'Repositorio Git expuesto', severity: 'critical' },
  { path: '/.git/HEAD', description: 'Repositorio Git expuesto', severity: 'critical' },
  { path: '/.svn/entries', description: 'Repositorio SVN expuesto', severity: 'high' },
  { path: '/.htaccess', description: 'Archivo de configuración Apache', severity: 'medium' },
  { path: '/web.config', description: 'Configuración IIS', severity: 'medium' },
  { path: '/wp-admin/', description: 'Panel admin WordPress', severity: 'info' },
  { path: '/wp-login.php', description: 'Login WordPress', severity: 'info' },
  { path: '/administrator/', description: 'Panel admin Joomla', severity: 'info' },
  { path: '/admin/', description: 'Panel de administración', severity: 'low' },
  { path: '/admin/login', description: 'Login admin', severity: 'low' },
  { path: '/login', description: 'Página de login', severity: 'info' },
  { path: '/api/', description: 'Directorio API', severity: 'info' },
  { path: '/api/v1/', description: 'API versión 1', severity: 'info' },
  { path: '/swagger/', description: 'Documentación Swagger', severity: 'medium' },
  { path: '/swagger/index.html', description: 'Swagger UI', severity: 'medium' },
  { path: '/api-docs', description: 'Documentación API', severity: 'medium' },
  { path: '/graphql', description: 'Endpoint GraphQL', severity: 'info' },
  { path: '/phpinfo.php', description: 'PHP Info expuesto', severity: 'high' },
  { path: '/info.php', description: 'PHP Info expuesto', severity: 'high' },
  { path: '/server-status', description: 'Apache server-status', severity: 'high' },
  { path: '/server-info', description: 'Apache server-info', severity: 'high' },
  { path: '/.DS_Store', description: 'Archivo macOS DS_Store', severity: 'low' },
  { path: '/backup/', description: 'Directorio de backups', severity: 'high' },
  { path: '/backups/', description: 'Directorio de backups', severity: 'high' },
  { path: '/db/', description: 'Directorio de base de datos', severity: 'high' },
  { path: '/database/', description: 'Directorio de base de datos', severity: 'high' },
  { path: '/dump.sql', description: 'Dump SQL', severity: 'critical' },
  { path: '/config.php', description: 'Archivo de configuración PHP', severity: 'high' },
  { path: '/config.json', description: 'Archivo de configuración JSON', severity: 'high' },
  { path: '/config.yml', description: 'Archivo de configuración YAML', severity: 'high' },
  { path: '/debug/', description: 'Directorio debug', severity: 'medium' },
  { path: '/test/', description: 'Directorio test', severity: 'low' },
  { path: '/temp/', description: 'Directorio temporal', severity: 'medium' },
  { path: '/tmp/', description: 'Directorio temporal', severity: 'medium' },
  { path: '/logs/', description: 'Directorio de logs', severity: 'high' },
  { path: '/log/', description: 'Directorio de logs', severity: 'high' },
  { path: '/console', description: 'Consola web', severity: 'high' },
  { path: '/elmah.axd', description: 'ELMAH error log (.NET)', severity: 'high' },
  { path: '/trace.axd', description: 'ASP.NET trace', severity: 'high' },
  { path: '/crossdomain.xml', description: 'Flash crossdomain policy', severity: 'low' },
  { path: '/clientaccesspolicy.xml', description: 'Silverlight access policy', severity: 'low' },
  { path: '/.well-known/security.txt', description: 'Security.txt', severity: 'info' },
  { path: '/security.txt', description: 'Security.txt', severity: 'info' }
];

export async function scanDirectories(url, options = {}) {
  const parsed = validateTarget(url);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const paths = options.paths || COMMON_PATHS;
  const maxConcurrent = options.concurrent || 5;
  const found = [];
  const findings = [];

  const checkPath = async (entry) => {
    try {
      const resp = await httpRequest(`${baseUrl}${entry.path}`, { method: 'HEAD', timeout: 5000 });
      if (resp.statusCode >= 200 && resp.statusCode < 400) {
        found.push({ path: entry.path, status: resp.statusCode, description: entry.description });
        if (entry.severity === 'critical' || entry.severity === 'high') {
          findings.push(finding('directories', entry.severity, `Ruta sensible accesible: ${entry.path}`, entry.description, `HTTP ${resp.statusCode} en ${baseUrl}${entry.path}`, `Restringir acceso a ${entry.path} o eliminarlo de producción.`));
        }
      } else if (resp.statusCode === 403) {
        found.push({ path: entry.path, status: 403, description: `${entry.description} (acceso denegado)` });
      }
    } catch { /* timeout or error = path doesn't exist/respond */ }
  };

  for (let i = 0; i < paths.length; i += maxConcurrent) {
    const batch = paths.slice(i, i + maxConcurrent);
    await Promise.all(batch.map(checkPath));
  }

  return { scanner: 'directories', target: baseUrl, pathsChecked: paths.length, found, findings };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Crawler
// ═════════════════════════════════════════════════════════════════════════════

export async function crawlSite(url, options = {}) {
  const parsed = validateTarget(url);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const maxDepth = options.maxDepth || scannerConfig.maxCrawlDepth;
  const maxPages = options.maxPages || scannerConfig.maxCrawlPages;

  const visited = new Set();
  const discovered = [];
  const forms = [];
  const parameters = new Set();
  const queue = [{ url: parsed.href, depth: 0 }];

  while (queue.length > 0 && visited.size < maxPages) {
    const { url: currentUrl, depth } = queue.shift();
    const normalizedUrl = currentUrl.split('#')[0].split('?')[0];
    if (visited.has(normalizedUrl)) continue;
    if (depth > maxDepth) continue;
    visited.add(normalizedUrl);

    try {
      const resp = await httpRequest(currentUrl, { method: 'GET', timeout: 8000 });
      if (resp.statusCode >= 400) continue;
      const contentType = resp.headers['content-type'] || '';
      if (!contentType.includes('text/html')) continue;

      discovered.push({ url: normalizedUrl, status: resp.statusCode, depth });

      // Extract query parameters from the URL
      try {
        const u = new URL(currentUrl);
        for (const [key] of u.searchParams) parameters.add(key);
      } catch { /* ignore */ }

      // Extract links
      const linkRegex = /href=["']([^"'#]+)/gi;
      let match;
      while ((match = linkRegex.exec(resp.body)) !== null) {
        let href = match[1].trim();
        if (href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
        if (href.startsWith('/')) href = `${baseUrl}${href}`;
        else if (!href.startsWith('http')) href = `${baseUrl}/${href}`;

        try {
          const linkParsed = new URL(href);
          if (linkParsed.hostname !== parsed.hostname) continue;
          for (const [key] of linkParsed.searchParams) parameters.add(key);
          const clean = href.split('#')[0];
          if (!visited.has(clean.split('?')[0])) {
            queue.push({ url: clean, depth: depth + 1 });
          }
        } catch { /* invalid URL */ }
      }

      // Extract forms
      const formRegex = /<form[^>]*>([\s\S]*?)<\/form>/gi;
      let formMatch;
      while ((formMatch = formRegex.exec(resp.body)) !== null) {
        const formTag = formMatch[0];
        const actionMatch = formTag.match(/action=["']([^"']*)/i);
        const methodMatch = formTag.match(/method=["']([^"']*)/i);
        const inputs = [];
        const inputRegex = /<input[^>]+/gi;
        let inputMatch;
        while ((inputMatch = inputRegex.exec(formTag)) !== null) {
          const nameMatch = inputMatch[0].match(/name=["']([^"']*)/i);
          const typeMatch = inputMatch[0].match(/type=["']([^"']*)/i);
          if (nameMatch) inputs.push({ name: nameMatch[1], type: typeMatch ? typeMatch[1] : 'text' });
        }
        const textareaRegex = /<textarea[^>]*name=["']([^"']*)/gi;
        let taMatch;
        while ((taMatch = textareaRegex.exec(formTag)) !== null) {
          inputs.push({ name: taMatch[1], type: 'textarea' });
        }
        forms.push({ page: normalizedUrl, action: actionMatch ? actionMatch[1] : '', method: (methodMatch ? methodMatch[1] : 'GET').toUpperCase(), inputs });
      }
    } catch { /* skip errored pages */ }
  }

  return {
    scanner: 'crawler',
    target: baseUrl,
    pagesDiscovered: discovered.length,
    formsFound: forms.length,
    parametersFound: [...parameters],
    pages: discovered,
    forms,
    maxDepthReached: Math.max(0, ...discovered.map(d => d.depth))
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Forms Security
// ═════════════════════════════════════════════════════════════════════════════

export async function scanForms(url) {
  const parsed = validateTarget(url);
  const response = await httpRequest(url, { method: 'GET', followRedirects: true });
  const findings = [];
  const isHTTPS = parsed.protocol === 'https:';

  const formRegex = /<form[^>]*>([\s\S]*?)<\/form>/gi;
  const formsList = [];
  let match;
  while ((match = formRegex.exec(response.body)) !== null) {
    const formHtml = match[0];
    const actionMatch = formHtml.match(/action=["']([^"']*)/i);
    const methodMatch = formHtml.match(/method=["']([^"']*)/i);
    const action = actionMatch ? actionMatch[1] : '';
    const method = (methodMatch ? methodMatch[1] : 'GET').toUpperCase();

    const inputs = [];
    const inputRegex = /<input[^>]+/gi;
    let inputMatch;
    while ((inputMatch = inputRegex.exec(formHtml)) !== null) {
      const nm = inputMatch[0].match(/name=["']([^"']*)/i);
      const tp = inputMatch[0].match(/type=["']([^"']*)/i);
      const ac = inputMatch[0].match(/autocomplete=["']([^"']*)/i);
      if (nm) inputs.push({ name: nm[1], type: tp ? tp[1] : 'text', autocomplete: ac ? ac[1] : null });
    }

    const hasCSRF = inputs.some(i => /csrf|token|_token|nonce|xsrf/i.test(i.name));
    const hasPassword = inputs.some(i => i.type === 'password');

    if (!hasCSRF && method === 'POST') {
      findings.push(finding('forms', 'high', 'Formulario POST sin token CSRF', `Formulario con action="${action}" no tiene campo de token CSRF.`, `Form: method=${method} action=${action}`, 'Implementar protección CSRF con tokens en todos los formularios POST.', 'https://owasp.org/www-community/attacks/csrf'));
    }

    if (hasPassword && method === 'GET') {
      findings.push(finding('forms', 'high', 'Formulario de login usa método GET', 'Las credenciales se envían en la URL, visibles en logs y historial del navegador.', `Form: method=GET con campo password`, 'Cambiar el método del formulario a POST.'));
    }

    if (hasPassword && action.startsWith('http:') && isHTTPS) {
      findings.push(finding('forms', 'high', 'Formulario de login envía a HTTP inseguro', 'El formulario está en HTTPS pero envía datos a HTTP, exponiendo credenciales.', `Action: ${action}`, 'Asegurar que el action del formulario use HTTPS.'));
    }

    if (hasPassword) {
      const pwInput = inputs.find(i => i.type === 'password');
      if (pwInput && pwInput.autocomplete !== 'off' && pwInput.autocomplete !== 'new-password') {
        findings.push(finding('forms', 'low', 'Campo password sin autocomplete=off', 'El navegador podría autocompletar o guardar la contraseña.', `Input: ${pwInput.name}`, 'Agregar autocomplete="off" o autocomplete="new-password" al campo.'));
      }
    }

    formsList.push({ action, method, inputs: inputs.length, hasCSRF, hasPassword });
  }

  if (formsList.length === 0) {
    findings.push(finding('forms', 'info', 'No se encontraron formularios', 'La página no contiene formularios HTML.'));
  }

  return { scanner: 'forms', target: url, formsFound: formsList.length, forms: formsList, findings, timing: response.timing };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: XSS Detection (Reflected)
// ═════════════════════════════════════════════════════════════════════════════

const XSS_PAYLOADS = [
  { payload: '<script>alert(1)</script>', label: 'basic-script' },
  { payload: '"><img src=x onerror=alert(1)>', label: 'img-onerror' },
  { payload: "'-alert(1)-'", label: 'single-quote-break' },
  { payload: '<svg onload=alert(1)>', label: 'svg-onload' },
  { payload: 'javascript:alert(1)', label: 'js-protocol' }
];

export async function scanXSS(url, params = []) {
  const parsed = validateTarget(url);
  const findings = [];
  const tested = [];

  // Gather parameters from URL + provided params
  const allParams = new Set(params);
  for (const [key] of parsed.searchParams) allParams.add(key);

  if (allParams.size === 0) {
    return { scanner: 'xss', target: url, message: 'No se encontraron parámetros para probar.', findings, tested };
  }

  for (const param of allParams) {
    for (const { payload, label } of XSS_PAYLOADS) {
      const testUrl = new URL(parsed.href);
      testUrl.searchParams.set(param, payload);

      try {
        const resp = await httpRequest(testUrl.href, { method: 'GET', timeout: 8000 });
        const reflected = resp.body.includes(payload);
        tested.push({ param, payload: label, reflected, status: resp.statusCode });

        if (reflected) {
          findings.push(finding('xss', 'high', `Posible XSS reflejado en parámetro: ${param}`, `El payload "${label}" se refleja sin sanitizar en la respuesta.`, `Parámetro: ${param}, Payload: ${payload}`, 'Implementar sanitización de entrada y encoding de salida. Usar Content-Security-Policy.', 'https://owasp.org/www-community/attacks/xss/'));
          break;
        }
      } catch { /* skip on error */ }
    }
  }

  return { scanner: 'xss', target: url, parametersChecked: allParams.size, findings, tested };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: SQL Injection Detection
// ═════════════════════════════════════════════════════════════════════════════

const SQLI_PAYLOADS = [
  { payload: "'", label: 'single-quote' },
  { payload: "' OR '1'='1", label: 'or-true' },
  { payload: "1' AND '1'='2", label: 'and-false' },
  { payload: "1; SELECT 1--", label: 'stacked-query' },
  { payload: "1 UNION SELECT NULL--", label: 'union-null' }
];

const SQL_ERROR_PATTERNS = [
  /SQL syntax.*MySQL/i,
  /Warning.*mysql_/i,
  /MySqlException/i,
  /valid MySQL result/i,
  /PostgreSQL.*ERROR/i,
  /pg_query\(\)/i,
  /pg_exec\(\)/i,
  /ORA-\d{5}/i,
  /Oracle.*Driver/i,
  /SQLite3?::query/i,
  /SQLite\/JDBCDriver/i,
  /Microsoft.*ODBC.*SQL Server/i,
  /SQLServer JDBC Driver/i,
  /Unclosed quotation mark/i,
  /mssql_query\(\)/i,
  /SQLSTATE\[\w+\]/i,
  /Syntax error.*in query expression/i,
  /Incorrect syntax near/i,
  /quoted string not properly terminated/i
];

export async function scanSQLi(url, params = []) {
  const parsed = validateTarget(url);
  const findings = [];
  const tested = [];

  const allParams = new Set(params);
  for (const [key] of parsed.searchParams) allParams.add(key);

  if (allParams.size === 0) {
    return { scanner: 'sqli', target: url, message: 'No se encontraron parámetros para probar.', findings, tested };
  }

  // Get baseline response for comparison
  let baselineLength = 0;
  try {
    const baseline = await httpRequest(url, { method: 'GET', timeout: 8000 });
    baselineLength = baseline.body.length;
  } catch { /* continue anyway */ }

  for (const param of allParams) {
    for (const { payload, label } of SQLI_PAYLOADS) {
      const testUrl = new URL(parsed.href);
      testUrl.searchParams.set(param, payload);

      try {
        const resp = await httpRequest(testUrl.href, { method: 'GET', timeout: 8000 });
        const body = resp.body;
        let sqlError = null;
        for (const pattern of SQL_ERROR_PATTERNS) {
          if (pattern.test(body)) { sqlError = pattern.source; break; }
        }

        const significantSizeChange = baselineLength > 0 && Math.abs(body.length - baselineLength) / baselineLength > 0.5;

        tested.push({ param, payload: label, sqlError: !!sqlError, status: resp.statusCode, significantSizeChange });

        if (sqlError) {
          findings.push(finding('sqli', 'critical', `Posible SQL injection en parámetro: ${param}`, `Se detectó un error SQL en la respuesta al inyectar "${label}".`, `Error pattern: ${sqlError}`, 'Usar consultas parametrizadas (prepared statements). Nunca concatenar entrada del usuario en queries SQL.', 'https://owasp.org/www-community/attacks/SQL_Injection'));
          break;
        }
      } catch { /* skip */ }
    }
  }

  return { scanner: 'sqli', target: url, parametersChecked: allParams.size, findings, tested };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Open Redirect
// ═════════════════════════════════════════════════════════════════════════════

const REDIRECT_PARAMS = ['redirect', 'url', 'next', 'return', 'returnUrl', 'return_url', 'goto', 'dest', 'destination', 'redir', 'redirect_uri', 'continue', 'target', 'link', 'to'];

export async function scanOpenRedirect(url) {
  const parsed = validateTarget(url);
  const findings = [];
  const tested = [];
  const evilUrl = 'https://evil.example.com/phishing';

  for (const param of REDIRECT_PARAMS) {
    const testUrl = new URL(parsed.href);
    testUrl.searchParams.set(param, evilUrl);

    try {
      const resp = await httpRequest(testUrl.href, { method: 'GET', followRedirects: false, timeout: 5000 });
      const location = resp.headers['location'] || '';
      const isRedirect = [301, 302, 303, 307, 308].includes(resp.statusCode);
      const redirectsToEvil = location.includes('evil.example.com');

      tested.push({ param, status: resp.statusCode, redirectsToEvil, location: isRedirect ? location.slice(0, 100) : null });

      if (isRedirect && redirectsToEvil) {
        findings.push(finding('open-redirect', 'medium', `Open redirect via parámetro: ${param}`, 'El servidor redirige a URLs externas sin validación, permitiendo ataques de phishing.', `${param}=${evilUrl} → Location: ${location.slice(0, 100)}`, 'Validar que las URLs de redirección sean internas o estén en una whitelist.', 'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/11-Client-side_Testing/04-Testing_for_Client-side_URL_Redirect'));
      }
    } catch { /* skip */ }
  }

  return { scanner: 'open-redirect', target: url, parametersChecked: REDIRECT_PARAMS.length, findings, tested };
}

// ═════════════════════════════════════════════════════════════════════════════
// SCAN: Port Scanner
// ═════════════════════════════════════════════════════════════════════════════

const DEFAULT_PORTS = [
  { port: 21, service: 'FTP' }, { port: 22, service: 'SSH' },
  { port: 23, service: 'Telnet' }, { port: 25, service: 'SMTP' },
  { port: 53, service: 'DNS' }, { port: 80, service: 'HTTP' },
  { port: 110, service: 'POP3' }, { port: 143, service: 'IMAP' },
  { port: 443, service: 'HTTPS' }, { port: 445, service: 'SMB' },
  { port: 993, service: 'IMAPS' }, { port: 995, service: 'POP3S' },
  { port: 1433, service: 'MSSQL' }, { port: 3306, service: 'MySQL' },
  { port: 3389, service: 'RDP' }, { port: 5432, service: 'PostgreSQL' },
  { port: 5900, service: 'VNC' }, { port: 6379, service: 'Redis' },
  { port: 8080, service: 'HTTP-Alt' }, { port: 8443, service: 'HTTPS-Alt' },
  { port: 27017, service: 'MongoDB' }, { port: 9200, service: 'Elasticsearch' }
];

function scanPort(hostname, port, timeout = 2000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeout);
    socket.on('connect', () => { socket.destroy(); resolve('open'); });
    socket.on('timeout', () => { socket.destroy(); resolve('filtered'); });
    socket.on('error', (err) => {
      socket.destroy();
      resolve(err.code === 'ECONNREFUSED' ? 'closed' : 'filtered');
    });
    socket.connect(port, hostname);
  });
}

/** Ruta a `nmap` / `nmap.exe` si existe en ubicaciones habituales (sin depender del PATH del proceso). */
export function resolveNmapExecutable() {
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    for (const p of [path.join(pf, 'Nmap', 'nmap.exe'), path.join(pf86, 'Nmap', 'nmap.exe')]) {
      if (existsSync(p)) return p;
    }
    return null;
  }
  for (const p of ['/usr/bin/nmap', '/usr/local/bin/nmap', '/bin/nmap', '/opt/homebrew/bin/nmap']) {
    if (existsSync(p)) return p;
  }
  return null;
}

/** Extrae estados tcp por puerto desde salida `-oG` (grepable). */
function parseNmapGrepableTcpStates(stdout) {
  const byPort = new Map();
  const re = /(\d+)\/(open|closed|filtered)\/tcp/gi;
  let m;
  while ((m = re.exec(stdout)) !== null) {
    byPort.set(parseInt(m[1], 10), m[2]);
  }
  return byPort;
}

function runNmapCapture(nmapExe, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(nmapExe, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
    });
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
      reject(new Error(`nmap timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ stdout, stderr });
    });
  });
}

async function scanPortsWithNmap(hostname, portList, nmapExe) {
  const portsCsv = portList.map((e) => (typeof e === 'number' ? e : e.port)).join(',');
  const timeoutMs = Math.min(180_000, 15_000 + portList.length * 800);
  const args = ['-Pn', '-n', '--host-timeout', '60s', '-oG', '-', '-p', portsCsv, hostname];
  const { stdout, stderr } = await runNmapCapture(nmapExe, args, timeoutMs);
  const tcpStates = parseNmapGrepableTcpStates(stdout);
  const results = portList.map((entry) => {
    const p = typeof entry === 'number' ? entry : entry.port;
    const svc = typeof entry === 'number' ? 'unknown' : (entry.service || 'unknown');
    const state = tcpStates.get(p) || 'filtered';
    return { port: p, service: svc, state };
  });
  return { stdout, stderr, results };
}

export async function scanPorts(hostname, ports = null) {
  if (isTargetBlocked(hostname)) throw new Error(`Target bloqueado: ${hostname}`);
  const portList = ports || DEFAULT_PORTS;
  const nmapExe = resolveNmapExecutable();
  if (nmapExe) {
    try {
      const { results, stderr, stdout } = await scanPortsWithNmap(hostname, portList, nmapExe);
      const findings = [];
      const riskyPorts = { 21: 'FTP sin cifrado', 23: 'Telnet sin cifrado', 445: 'SMB expuesto', 3306: 'MySQL expuesto', 5432: 'PostgreSQL expuesto', 6379: 'Redis expuesto (sin auth por defecto)', 27017: 'MongoDB expuesto', 9200: 'Elasticsearch expuesto', 5900: 'VNC expuesto', 3389: 'RDP expuesto' };
      const openPorts = results.filter((r) => r.state === 'open');
      for (const op of openPorts) {
        if (riskyPorts[op.port]) {
          findings.push(finding('ports', 'high', `Puerto riesgoso abierto: ${op.port} (${op.service})`, riskyPorts[op.port], `Puerto ${op.port} (${op.service}) está abierto`, `Cerrar el puerto ${op.port} o restringir acceso con firewall.`));
        }
      }
      return {
        scanner: 'ports',
        backend: 'nmap',
        nmapExecutable: nmapExe,
        target: hostname,
        portsScanned: results.length,
        openPorts: openPorts.length,
        results,
        findings,
        nmapStderr: stderr ? stderr.slice(0, 2000) : undefined,
        nmapStdoutSnippet: stdout.length > 4000 ? `${stdout.slice(0, 4000)}…` : stdout || undefined
      };
    } catch {
      /* continuar con sondas TCP en Node */
    }
  }

  const results = [];
  const findings = [];
  const maxConcurrent = 10;

  for (let i = 0; i < portList.length; i += maxConcurrent) {
    const batch = portList.slice(i, i + maxConcurrent);
    const batchResults = await Promise.all(
      batch.map(async (entry) => {
        const p = typeof entry === 'number' ? entry : entry.port;
        const svc = typeof entry === 'number' ? 'unknown' : (entry.service || 'unknown');
        const state = await scanPort(hostname, p);
        return { port: p, service: svc, state };
      })
    );
    results.push(...batchResults);
  }

  const openPorts = results.filter(r => r.state === 'open');

  const riskyPorts = { 21: 'FTP sin cifrado', 23: 'Telnet sin cifrado', 445: 'SMB expuesto', 3306: 'MySQL expuesto', 5432: 'PostgreSQL expuesto', 6379: 'Redis expuesto (sin auth por defecto)', 27017: 'MongoDB expuesto', 9200: 'Elasticsearch expuesto', 5900: 'VNC expuesto', 3389: 'RDP expuesto' };

  for (const op of openPorts) {
    if (riskyPorts[op.port]) {
      findings.push(finding('ports', 'high', `Puerto riesgoso abierto: ${op.port} (${op.service})`, riskyPorts[op.port], `Puerto ${op.port} (${op.service}) está abierto`, `Cerrar el puerto ${op.port} o restringir acceso con firewall.`));
    }
  }

  return {
    scanner: 'ports',
    backend: 'socket',
    target: hostname,
    portsScanned: results.length,
    openPorts: openPorts.length,
    results,
    findings
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// META-SCAN: Orchestrated full security scan
// ═════════════════════════════════════════════════════════════════════════════

export async function securityScan(url, options = {}) {
  const parsed = validateTarget(url);
  const scope = options.scope || 'standard';
  const emit = options.emit || (() => {});
  resetRequestCounter();

  const results = {};
  const allFindings = [];
  const startTime = Date.now();
  const errors = [];

  const runScanner = async (name, fn) => {
    emit('scanner_start', { scanner: name });
    try {
      const result = await fn();
      results[name] = result;
      if (result.findings) allFindings.push(...result.findings);
      emit('scanner_done', { scanner: name, findings: result.findings?.length || 0 });
    } catch (err) {
      errors.push({ scanner: name, error: err.message });
      emit('scanner_error', { scanner: name, error: err.message });
    }
  };

  // Quick scope: headers + SSL + cookies
  await runScanner('headers', () => scanHeaders(url));
  if (parsed.protocol === 'https:') {
    await runScanner('ssl', () => scanSSL(parsed.hostname, parseInt(parsed.port) || 443));
  }
  await runScanner('cookies', () => scanCookies(url));

  if (scope === 'quick') {
    return buildScanResult(url, scope, results, allFindings, errors, startTime);
  }

  // Standard scope: + tech + directories + DNS + CORS
  await runScanner('tech', () => scanTech(url));
  await runScanner('directories', () => scanDirectories(url));
  await runScanner('dns', () => scanDNS(parsed.hostname));
  await runScanner('cors', () => scanCORS(url));

  if (scope === 'standard') {
    return buildScanResult(url, scope, results, allFindings, errors, startTime);
  }

  // Full scope: + crawl + forms + XSS + SQLi + open redirect + ports
  await runScanner('crawler', () => crawlSite(url));

  const crawlResult = results.crawler;
  const discoveredForms = crawlResult?.forms || [];
  const discoveredParams = crawlResult?.parametersFound || [];

  await runScanner('forms', () => scanForms(url));

  if (discoveredParams.length > 0) {
    await runScanner('xss', () => scanXSS(url, discoveredParams));
    await runScanner('sqli', () => scanSQLi(url, discoveredParams));
  }

  await runScanner('open-redirect', () => scanOpenRedirect(url));
  await runScanner('ports', () => scanPorts(parsed.hostname));

  return buildScanResult(url, scope, results, allFindings, errors, startTime);
}

// ═════════════════════════════════════════════════════════════════════════════
// OWASP ZAP Integration (local API if available)
// ═════════════════════════════════════════════════════════════════════════════

export async function scanWithZAP(url, options = {}) {
  const zapBase = options.zapUrl || 'http://127.0.0.1:8080';
  const apiKey = options.apiKey || '';
  const scanType = options.scanType || 'spider+active';

  const findings = [];

  const zapFetch = async (endpoint, params = {}) => {
    const qs = new URLSearchParams({ ...params, apikey: apiKey }).toString();
    const resp = await fetch(`${zapBase}${endpoint}?${qs}`, { signal: AbortSignal.timeout(30000) });
    if (!resp.ok) throw new Error(`ZAP API error: ${resp.status}`);
    return resp.json();
  };

  // Check ZAP is running
  try {
    const version = await zapFetch('/JSON/core/view/version/');
    if (!version?.version) throw new Error('ZAP no respondió correctamente');
  } catch (err) {
    return {
      scanner: 'zap',
      target: url,
      available: false,
      error: `OWASP ZAP no está disponible en ${zapBase}. Instrucciones: (1) Descargar de https://www.zaproxy.org/ (2) Iniciar ZAP (3) Habilitar API en Opciones > API (4) Reintentar.`,
      findings: [finding('zap', 'info', 'OWASP ZAP no disponible', `No se pudo conectar a ZAP en ${zapBase}. Instale y ejecute ZAP para escaneos avanzados.`)]
    };
  }

  const startTime = Date.now();

  // Spider (crawl)
  if (scanType.includes('spider')) {
    try {
      const spiderResp = await zapFetch('/JSON/spider/action/scan/', { url, maxChildren: '50', recurse: 'true' });
      const scanId = spiderResp.scan;

      // Wait for spider to complete (poll every 2s, max 120s)
      let progress = 0;
      const maxWait = 120;
      const pollStart = Date.now();
      while (progress < 100 && (Date.now() - pollStart) < maxWait * 1000) {
        await sleep(2000);
        const status = await zapFetch('/JSON/spider/view/status/', { scanId });
        progress = parseInt(status.status || '0');
      }
    } catch (err) {
      findings.push(finding('zap', 'info', 'Spider ZAP falló', err.message));
    }
  }

  // Active scan
  if (scanType.includes('active')) {
    try {
      const activeScanResp = await zapFetch('/JSON/ascan/action/scan/', { url, recurse: 'true', scanPolicyName: '' });
      const scanId = activeScanResp.scan;

      let progress = 0;
      const maxWait = 300;
      const pollStart = Date.now();
      while (progress < 100 && (Date.now() - pollStart) < maxWait * 1000) {
        await sleep(3000);
        const status = await zapFetch('/JSON/ascan/view/status/', { scanId });
        progress = parseInt(status.status || '0');
      }
    } catch (err) {
      findings.push(finding('zap', 'info', 'Active scan ZAP falló', err.message));
    }
  }

  // Retrieve alerts
  let alerts = [];
  try {
    const alertsResp = await zapFetch('/JSON/alert/view/alerts/', { baseurl: url, start: '0', count: '200' });
    alerts = alertsResp.alerts || [];
  } catch { /* no alerts */ }

  const riskMap = { '3': 'critical', '2': 'high', '1': 'medium', '0': 'low' };
  for (const alert of alerts) {
    findings.push(finding(
      'zap', riskMap[alert.risk] || 'info',
      alert.name || alert.alert,
      alert.description || '',
      null, null,
      alert.evidence?.slice(0, 300) || `URL: ${alert.url}`,
      alert.solution || null,
      alert.reference || null
    ));
  }

  return {
    scanner: 'zap',
    target: url,
    available: true,
    alertsFound: alerts.length,
    findings,
    duration: Date.now() - startTime
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// DEEP ENDPOINT SCAN — Discover & test API endpoints
// ═════════════════════════════════════════════════════════════════════════════

export async function deepEndpointScan(url) {
  const parsed = validateTarget(url);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const findings = [];
  const discoveredEndpoints = [];

  // Step 1: Crawl the site to discover links and API references
  const crawlResult = await crawlSite(url, { maxDepth: 2, maxPages: 30 });

  // Step 2: Fetch and analyze each discovered page for API/DB patterns
  const apiPatterns = [
    /['"]\/api\/[^'"]+['"]/g,
    /fetch\s*\(\s*['"]([^'"]+)['"]/g,
    /axios\.\w+\s*\(\s*['"]([^'"]+)['"]/g,
    /\$\.(?:ajax|get|post)\s*\(\s*['"]([^'"]+)['"]/g,
    /XMLHttpRequest.*open\s*\(\s*['"][^'"]*['"]\s*,\s*['"]([^'"]+)['"]/g,
    /href=["']([^"']*\.php[^"']*)/gi,
    /action=["']([^"']*)/gi
  ];

  const visitedPages = new Set();
  for (const page of crawlResult.pages.slice(0, 20)) {
    if (visitedPages.has(page.url)) continue;
    visitedPages.add(page.url);
    try {
      const resp = await httpRequest(page.url, { method: 'GET', timeout: 8000 });
      for (const pattern of apiPatterns) {
        pattern.lastIndex = 0;
        let m;
        while ((m = pattern.exec(resp.body)) !== null) {
          let endpoint = m[1] || m[0].replace(/['"]/g, '');
          if (endpoint.startsWith('/')) endpoint = baseUrl + endpoint;
          else if (!endpoint.startsWith('http')) continue;
          if (!discoveredEndpoints.some(e => e.url === endpoint)) {
            discoveredEndpoints.push({ url: endpoint, source: page.url, type: 'api-reference' });
          }
        }
      }
    } catch { /* skip */ }
  }

  // Step 3: Test discovered endpoints
  for (const ep of discoveredEndpoints.slice(0, 50)) {
    try {
      const testUrl = ep.url.startsWith('http') ? ep.url : `${baseUrl}${ep.url}`;
      if (isTargetBlocked(new URL(testUrl).hostname)) continue;

      const resp = await httpRequest(testUrl, { method: 'GET', timeout: 5000 });
      ep.status = resp.statusCode;
      ep.contentType = resp.headers['content-type'] || '';
      ep.responseSize = resp.body.length;

      // Check if response looks like a DB error or data dump
      const dbErrorPatterns = [
        /SQL syntax/i, /mysql_/i, /ORA-\d/i, /PostgreSQL/i,
        /SQLSTATE/i, /Unclosed quotation/i, /sqlite/i
      ];
      const hasDbError = dbErrorPatterns.some(p => p.test(resp.body));
      if (hasDbError) {
        findings.push(finding('deep-endpoint', 'high', `Endpoint expone errores de BD: ${ep.url}`, 'El endpoint muestra mensajes de error de base de datos que revelan información del backend.', resp.body.match(/(?:SQL|mysql|postgres|ORA-|sqlite)[^\n]{0,100}/i)?.[0] || '', 'Deshabilitar mensajes de error verbose en producción.'));
        ep.exposesDbErrors = true;
      }

      // Check if endpoint returns raw JSON data (possible API without auth)
      if (ep.contentType.includes('json') && resp.body.length > 50) {
        try {
          const data = JSON.parse(resp.body);
          const keys = Array.isArray(data) ? (data[0] ? Object.keys(data[0]) : []) : Object.keys(data);
          const sensitiveKeys = keys.filter(k => /password|secret|token|key|email|phone|ssn|credit|card/i.test(k));
          if (sensitiveKeys.length > 0) {
            findings.push(finding('deep-endpoint', 'high', `API expone datos sensibles: ${ep.url}`, `Endpoint retorna JSON con campos sensibles: ${sensitiveKeys.join(', ')}`, `Campos: ${sensitiveKeys.join(', ')}`, 'Implementar autenticación y autorización en endpoints API. Filtrar campos sensibles.'));
            ep.exposesSensitiveData = true;
          }
          ep.isJsonApi = true;
          ep.fields = keys.slice(0, 20);
        } catch { /* not valid JSON */ }
      }
    } catch { /* unreachable endpoint */ }
  }

  // Add forms from crawl as potential DB interaction points
  for (const form of crawlResult.forms || []) {
    discoveredEndpoints.push({
      url: form.action ? (form.action.startsWith('http') ? form.action : `${baseUrl}${form.action}`) : form.page,
      source: form.page,
      type: 'form',
      method: form.method,
      inputs: form.inputs?.map(i => i.name).filter(Boolean)
    });
  }

  return {
    scanner: 'deep-endpoint',
    target: url,
    endpointsDiscovered: discoveredEndpoints.length,
    endpoints: discoveredEndpoints.slice(0, 100),
    findings,
    crawlStats: { pages: crawlResult.pagesDiscovered, forms: crawlResult.formsFound }
  };
}

function buildScanResult(url, scope, results, allFindings, errors, startTime) {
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
    scanner: 'securityScan',
    target: url,
    scope,
    summary,
    findings: allFindings,
    scanners: Object.keys(results),
    errors,
    duration: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}
