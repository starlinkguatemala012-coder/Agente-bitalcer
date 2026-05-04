// ─── Security Authenticated Session Module ───────────────────────────────────
// Gestiona sesiones HTTP autenticadas para escaneo de seguridad post-login.
// Implementa cookie jar, login automático, y requests con sesión persistente.
//
// Exports:
//   createAuthSession(loginUrl, credentials, options?)  → inicia sesión
//   authenticatedRequest(session, url, options?)         → request con cookies
//   authenticatedScan(session, url, options?)            → escaneo autenticado
//   checkAuthStatus(session)                             → verifica sesión activa
//   destroySession(session)                              → cierra sesión (logout)
//   listSessions()                                       → sesiones activas

import https from 'node:https';
import http from 'node:http';
import { URL } from 'node:url';
import {
  scanHeaders, scanCookies, scanCORS,
  scanTech, scanDirectories, scanForms, scanXSS, scanSQLi,
  crawlSite, resetRequestCounter
} from './security-scanner.js';

const BLOCKED_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '::1'];
const BLOCKED_PATTERNS = [/\.local$/, /\.internal$/, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./];

function isBlockedHost(hostname) {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTS.includes(lower)) return true;
  return BLOCKED_PATTERNS.some(p => p.test(lower));
}

function validateUrl(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error(`URL inválida: ${url}`); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Solo se permiten URLs http/https. Recibido: ${parsed.protocol}`);
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error(`Target bloqueado por política de seguridad: ${parsed.hostname}`);
  }
  return parsed;
}
import { generateSecurityReport } from './security-report.js';

// ═════════════════════════════════════════════════════════════════════════════
// COOKIE JAR — Persistent cookie storage per session
// ═════════════════════════════════════════════════════════════════════════════

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  parse(setCookieHeaders, requestUrl) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    const parsed = new URL(requestUrl);

    for (const raw of list) {
      const parts = raw.split(';').map(p => p.trim());
      const [nameVal, ...attrs] = parts;
      const eqIdx = nameVal.indexOf('=');
      if (eqIdx < 0) continue;
      const name = nameVal.slice(0, eqIdx).trim();
      const value = nameVal.slice(eqIdx + 1).trim();

      const cookie = { name, value, raw };
      for (const attr of attrs) {
        const lower = attr.toLowerCase();
        if (lower.startsWith('domain=')) cookie.domain = attr.split('=')[1]?.trim();
        else if (lower.startsWith('path=')) cookie.path = attr.split('=')[1]?.trim();
        else if (lower === 'secure') cookie.secure = true;
        else if (lower === 'httponly') cookie.httpOnly = true;
        else if (lower.startsWith('max-age=')) {
          const maxAge = parseInt(attr.split('=')[1]);
          if (maxAge <= 0) { this.cookies.delete(name); continue; }
          cookie.expires = Date.now() + (maxAge * 1000);
        } else if (lower.startsWith('expires=')) {
          cookie.expires = new Date(attr.split('=').slice(1).join('=')).getTime();
        }
      }

      if (!cookie.domain) cookie.domain = parsed.hostname;
      if (!cookie.path) cookie.path = '/';

      if (cookie.expires && cookie.expires < Date.now()) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, cookie);
      }
    }
  }

  getCookieHeader(url) {
    const parsed = new URL(url);
    const now = Date.now();
    const matching = [];

    for (const [, cookie] of this.cookies) {
      if (cookie.expires && cookie.expires < now) continue;
      if (cookie.secure && parsed.protocol !== 'https:') continue;

      const domainMatch = parsed.hostname === cookie.domain ||
        parsed.hostname.endsWith('.' + cookie.domain);
      if (!domainMatch) continue;

      if (!parsed.pathname.startsWith(cookie.path)) continue;

      matching.push(`${cookie.name}=${cookie.value}`);
    }

    return matching.length > 0 ? matching.join('; ') : '';
  }

  getAll() {
    const result = [];
    for (const [, cookie] of this.cookies) {
      result.push({
        name: cookie.name,
        value: cookie.value.slice(0, 8) + (cookie.value.length > 8 ? '...' : ''),
        domain: cookie.domain,
        path: cookie.path,
        secure: !!cookie.secure,
        httpOnly: !!cookie.httpOnly,
        expires: cookie.expires ? new Date(cookie.expires).toISOString() : 'session'
      });
    }
    return result;
  }

  count() { return this.cookies.size; }

  clear() { this.cookies.clear(); }
}

// ═════════════════════════════════════════════════════════════════════════════
// RAW HTTP — Low-level request that manages cookies
// ═════════════════════════════════════════════════════════════════════════════

function rawRequest(url, options = {}) {
  const parsed = validateUrl(url);
  const method = (options.method || 'GET').toUpperCase();
  const timeout = options.timeout || 15000;

  const headers = {
    'user-agent': 'BitALCER-SecurityScanner/1.0 (authorized-scan)',
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    ...options.headers
  };

  if (options.body && !headers['content-type']) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
  }

  const bodyStr = typeof options.body === 'string' ? options.body :
    (options.body && typeof options.body === 'object' ? new URLSearchParams(options.body).toString() : '');

  if (bodyStr && !headers['content-length']) {
    headers['content-length'] = Buffer.byteLength(bodyStr).toString();
  }

  return new Promise((resolve, reject) => {
    const lib = parsed.protocol === 'https:' ? https : http;
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      timeout,
      rejectUnauthorized: false,
      headers
    };

    const req = lib.request(reqOptions, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          url,
          statusCode: res.statusCode,
          headers: res.headers,
          rawHeaders: res.rawHeaders,
          body: Buffer.concat(chunks).toString('utf8'),
          redirectUrl: res.headers.location || null
        });
      });
      res.on('error', reject);
    });

    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    req.on('error', reject);

    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// SESSION STORE — Active sessions
// ═════════════════════════════════════════════════════════════════════════════

const activeSessions = new Map();

export function listSessions() {
  const sessions = [];
  for (const [id, session] of activeSessions) {
    sessions.push({
      id,
      target: session.target,
      loginUrl: session.loginUrl,
      authenticated: session.authenticated,
      cookies: session.cookieJar.count(),
      createdAt: session.createdAt,
      lastUsed: session.lastUsed
    });
  }
  return sessions;
}

function generateSessionId() {
  return 'sess_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

// ═════════════════════════════════════════════════════════════════════════════
// LOGIN DETECTION — Analyze login form automatically
// ═════════════════════════════════════════════════════════════════════════════

function detectLoginForm(html, pageUrl) {
  const forms = [];
  const formRegex = /<form[^>]*>([\s\S]*?)<\/form>/gi;
  let match;

  while ((match = formRegex.exec(html)) !== null) {
    const formTag = match[0];
    const formInner = match[1];

    const hasPassword = /<input[^>]+type=["']password["']/i.test(formInner);
    if (!hasPassword) continue;

    const actionMatch = formTag.match(/action=["']([^"']*)/i);
    const methodMatch = formTag.match(/method=["']([^"']*)/i);
    let action = actionMatch ? actionMatch[1] : '';
    const method = (methodMatch ? methodMatch[1] : 'POST').toUpperCase();

    // Resolve relative action
    if (action && !action.startsWith('http')) {
      const base = new URL(pageUrl);
      if (action.startsWith('/')) action = `${base.protocol}//${base.host}${action}`;
      else action = `${base.protocol}//${base.host}${base.pathname.replace(/[^/]+$/, '')}${action}`;
    }
    if (!action) action = pageUrl;

    // Extract inputs
    const inputs = [];
    const inputRegex = /<input[^>]+/gi;
    let inputMatch;
    while ((inputMatch = inputRegex.exec(formInner)) !== null) {
      const tag = inputMatch[0];
      const nm = tag.match(/name=["']([^"']*)/i);
      const tp = tag.match(/type=["']([^"']*)/i);
      const val = tag.match(/value=["']([^"']*)/i);
      if (nm) {
        inputs.push({
          name: nm[1],
          type: tp ? tp[1].toLowerCase() : 'text',
          value: val ? val[1] : ''
        });
      }
    }

    const usernameField = inputs.find(i =>
      i.type === 'text' || i.type === 'email' ||
      /user|email|login|name|account|identity/i.test(i.name)
    );
    const passwordField = inputs.find(i => i.type === 'password');
    const csrfField = inputs.find(i => /csrf|token|_token|nonce|xsrf/i.test(i.name));
    const hiddenFields = inputs.filter(i => i.type === 'hidden');

    forms.push({
      action,
      method,
      usernameField: usernameField?.name || null,
      passwordField: passwordField?.name || null,
      csrfField: csrfField ? { name: csrfField.name, value: csrfField.value } : null,
      hiddenFields: hiddenFields.map(h => ({ name: h.name, value: h.value })),
      allInputs: inputs
    });
  }

  // Return the most likely login form (prefer POST with both user/pass fields)
  forms.sort((a, b) => {
    const scoreA = (a.method === 'POST' ? 2 : 0) + (a.usernameField ? 1 : 0) + (a.passwordField ? 1 : 0);
    const scoreB = (b.method === 'POST' ? 2 : 0) + (b.usernameField ? 1 : 0) + (b.passwordField ? 1 : 0);
    return scoreB - scoreA;
  });

  return forms[0] || null;
}

// ═════════════════════════════════════════════════════════════════════════════
// CREATE AUTH SESSION — Login and capture session
// ═════════════════════════════════════════════════════════════════════════════

/**
 * @param {string} loginUrl - URL de la página de login
 * @param {object} credentials - { username, password }
 * @param {object} [options]
 * @param {string} [options.usernameField] - nombre del campo de usuario (auto-detect si omitido)
 * @param {string} [options.passwordField] - nombre del campo de password (auto-detect si omitido)
 * @param {string} [options.loginAction] - URL de POST del form (auto-detect si omitido)
 * @param {object} [options.extraFields] - campos adicionales a enviar
 * @param {string} [options.successIndicator] - texto/patrón que indica login exitoso
 * @param {string} [options.failureIndicator] - texto/patrón que indica login fallido
 * @returns {object} session
 */
export async function createAuthSession(loginUrl, credentials, options = {}) {
  if (!credentials?.username || !credentials?.password) {
    throw new Error('Se requieren credentials.username y credentials.password');
  }

  const cookieJar = new CookieJar();
  const sessionId = generateSessionId();

  // Step 1: GET the login page to detect form and capture initial cookies (CSRF, etc.)
  const loginPageResp = await rawRequest(loginUrl, { method: 'GET' });
  cookieJar.parse(loginPageResp.headers['set-cookie'], loginUrl);

  // Follow redirect if needed
  let loginPageHtml = loginPageResp.body;
  let effectiveLoginUrl = loginUrl;
  if ([301, 302, 303, 307].includes(loginPageResp.statusCode) && loginPageResp.redirectUrl) {
    const base = new URL(loginUrl);
    const redirectTo = loginPageResp.redirectUrl.startsWith('http')
      ? loginPageResp.redirectUrl
      : `${base.protocol}//${base.host}${loginPageResp.redirectUrl}`;
    const redirectResp = await rawRequest(redirectTo, {
      method: 'GET',
      headers: { cookie: cookieJar.getCookieHeader(redirectTo) }
    });
    cookieJar.parse(redirectResp.headers['set-cookie'], redirectTo);
    loginPageHtml = redirectResp.body;
    effectiveLoginUrl = redirectTo;
  }

  // Step 2: Detect login form
  const form = detectLoginForm(loginPageHtml, effectiveLoginUrl);
  if (!form) {
    throw new Error(`No se detectó un formulario de login en ${loginUrl}. La página no contiene un form con campo password.`);
  }

  const usernameField = options.usernameField || form.usernameField;
  const passwordField = options.passwordField || form.passwordField;
  const loginAction = options.loginAction || form.action;

  if (!usernameField || !passwordField) {
    throw new Error(`No se pudieron identificar los campos del formulario. Campos encontrados: ${form.allInputs.map(i => `${i.name}(${i.type})`).join(', ')}. Especifica usernameField y passwordField manualmente.`);
  }

  // Step 3: Build POST body
  const postBody = {};

  // Include hidden fields (CSRF tokens, etc.)
  for (const hf of form.hiddenFields) {
    postBody[hf.name] = hf.value;
  }

  // If CSRF was detected with a specific token value, use it
  if (form.csrfField) {
    postBody[form.csrfField.name] = form.csrfField.value;
  }

  // Add extra fields from options
  if (options.extraFields) {
    Object.assign(postBody, options.extraFields);
  }

  // Add credentials
  postBody[usernameField] = credentials.username;
  postBody[passwordField] = credentials.password;

  // Step 4: POST login
  const postHeaders = {
    'content-type': 'application/x-www-form-urlencoded',
    'cookie': cookieJar.getCookieHeader(loginAction),
    'referer': effectiveLoginUrl,
    'origin': new URL(loginAction).origin
  };

  const loginResp = await rawRequest(loginAction, {
    method: form.method || 'POST',
    headers: postHeaders,
    body: postBody
  });
  cookieJar.parse(loginResp.headers['set-cookie'], loginAction);

  // Step 5: Follow post-login redirect(s)
  let finalResp = loginResp;
  let redirectCount = 0;
  while ([301, 302, 303, 307].includes(finalResp.statusCode) && finalResp.redirectUrl && redirectCount < 5) {
    const base = new URL(loginAction);
    const nextUrl = finalResp.redirectUrl.startsWith('http')
      ? finalResp.redirectUrl
      : `${base.protocol}//${base.host}${finalResp.redirectUrl}`;
    finalResp = await rawRequest(nextUrl, {
      method: 'GET',
      headers: { cookie: cookieJar.getCookieHeader(nextUrl) }
    });
    cookieJar.parse(finalResp.headers['set-cookie'], nextUrl);
    redirectCount++;
  }

  // Step 6: Determine if login was successful
  let authenticated = false;
  const bodyLower = finalResp.body.toLowerCase();

  // Failure indicators (login page patterns)
  const failurePatterns = [
    /invalid.*(?:user|pass|credential|login)/i,
    /incorrect.*(?:user|pass)/i,
    /(?:user|pass).*incorrect/i,
    /login.*fail/i,
    /autenticaci[oó]n.*fall/i,
    /credencial.*inv[aá]lid/i,
    /error.*(?:login|sesión|session)/i,
    /usuario.*no.*encontr/i,
    /contraseña.*incorrecta/i
  ];

  if (options.failureIndicator) {
    failurePatterns.push(new RegExp(options.failureIndicator, 'i'));
  }

  const hasFailed = failurePatterns.some(p => p.test(finalResp.body));

  if (options.successIndicator) {
    authenticated = new RegExp(options.successIndicator, 'i').test(finalResp.body);
  } else if (hasFailed) {
    authenticated = false;
  } else {
    // Heuristics for success:
    // 1. Got new session cookies after POST
    const hasSessionCookies = cookieJar.count() > 0;
    // 2. Redirected to a different page (dashboard, home, etc.)
    const wasRedirected = redirectCount > 0;
    // 3. No more login form on the page
    const stillHasLoginForm = /<input[^>]+type=["']password["']/i.test(finalResp.body);
    // 4. Page has logout/signout link
    const hasLogoutLink = /logout|signout|sign.out|cerrar.sesi[oó]n|salir/i.test(finalResp.body);

    authenticated = hasSessionCookies && (wasRedirected || hasLogoutLink || !stillHasLoginForm);
  }

  const session = {
    id: sessionId,
    target: new URL(loginUrl).origin,
    loginUrl,
    loginAction,
    authenticated,
    cookieJar,
    createdAt: new Date().toISOString(),
    lastUsed: new Date().toISOString(),
    formDetected: {
      usernameField,
      passwordField,
      csrfField: form.csrfField?.name || null,
      hiddenFields: form.hiddenFields.length,
      method: form.method
    },
    loginResponse: {
      statusCode: loginResp.statusCode,
      redirects: redirectCount,
      finalStatusCode: finalResp.statusCode,
      finalUrl: finalResp.url
    }
  };

  activeSessions.set(sessionId, session);

  return {
    sessionId,
    authenticated,
    cookies: cookieJar.getAll(),
    cookieCount: cookieJar.count(),
    formDetected: session.formDetected,
    loginResponse: session.loginResponse,
    message: authenticated
      ? `Login exitoso. Sesión ${sessionId} creada con ${cookieJar.count()} cookies. Puedes usar authenticatedScan() para escanear autenticado.`
      : `Login aparentemente fallido. El servidor respondió ${loginResp.statusCode}. Se capturaron ${cookieJar.count()} cookies pero no se detectaron indicadores de sesión activa. Verifica las credenciales o especifica successIndicator/failureIndicator.`
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// AUTHENTICATED REQUEST — HTTP request with session cookies
// ═════════════════════════════════════════════════════════════════════════════

export async function authenticatedRequest(sessionId, url, options = {}) {
  const session = activeSessions.get(sessionId);
  if (!session) throw new Error(`Sesión no encontrada: ${sessionId}`);

  session.lastUsed = new Date().toISOString();

  const cookieHeader = session.cookieJar.getCookieHeader(url);
  const headers = {
    ...options.headers,
    cookie: cookieHeader
  };

  const resp = await rawRequest(url, { ...options, headers });
  session.cookieJar.parse(resp.headers['set-cookie'], url);

  // Follow redirects with cookies (re-validate each URL against SSRF policy)
  let finalResp = resp;
  let redirects = 0;
  let currentUrl = url;
  const followRedirects = options.followRedirects ?? true;
  while (followRedirects && [301, 302, 303, 307].includes(finalResp.statusCode) && finalResp.redirectUrl && redirects < 5) {
    const base = new URL(currentUrl);
    const nextUrl = finalResp.redirectUrl.startsWith('http')
      ? finalResp.redirectUrl
      : `${base.protocol}//${base.host}${finalResp.redirectUrl}`;
    validateUrl(nextUrl);
    finalResp = await rawRequest(nextUrl, {
      method: 'GET',
      headers: { cookie: session.cookieJar.getCookieHeader(nextUrl) }
    });
    session.cookieJar.parse(finalResp.headers['set-cookie'], nextUrl);
    currentUrl = nextUrl;
    redirects++;
  }

  return {
    url,
    statusCode: finalResp.statusCode,
    headers: finalResp.headers,
    body: finalResp.body,
    redirects,
    cookiesActive: session.cookieJar.count()
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// CHECK AUTH STATUS — Verify session is still active
// ═════════════════════════════════════════════════════════════════════════════

export async function checkAuthStatus(sessionId) {
  const session = activeSessions.get(sessionId);
  if (!session) throw new Error(`Sesión no encontrada: ${sessionId}`);

  // Visit the original target with session cookies
  const resp = await authenticatedRequest(sessionId, session.target, { method: 'GET' });

  const hasLoginForm = /<input[^>]+type=["']password["']/i.test(resp.body);
  const hasLogoutLink = /logout|signout|sign.out|cerrar.sesi[oó]n|salir/i.test(resp.body);

  const stillAuthenticated = !hasLoginForm && (hasLogoutLink || session.cookieJar.count() > 0);
  session.authenticated = stillAuthenticated;

  return {
    sessionId,
    authenticated: stillAuthenticated,
    cookies: session.cookieJar.count(),
    indicators: {
      hasLoginForm,
      hasLogoutLink,
      cookieCount: session.cookieJar.count()
    }
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// DESTROY SESSION — Logout and clear cookies
// ═════════════════════════════════════════════════════════════════════════════

export async function destroySession(sessionId) {
  const session = activeSessions.get(sessionId);
  if (!session) throw new Error(`Sesión no encontrada: ${sessionId}`);

  // Try to find and hit the logout URL
  try {
    const resp = await authenticatedRequest(sessionId, session.target, { method: 'GET' });
    const logoutMatch = resp.body.match(/href=["']([^"']*(?:logout|signout|sign.out|cerrar.sesi[oó]n)[^"']*)/i);
    if (logoutMatch) {
      const base = new URL(session.target);
      const logoutUrl = logoutMatch[1].startsWith('http')
        ? logoutMatch[1]
        : `${base.protocol}//${base.host}${logoutMatch[1]}`;
      await authenticatedRequest(sessionId, logoutUrl, { method: 'GET' });
    }
  } catch { /* best effort logout */ }

  session.cookieJar.clear();
  session.authenticated = false;
  activeSessions.delete(sessionId);

  return { sessionId, destroyed: true };
}

// ═════════════════════════════════════════════════════════════════════════════
// AUTHENTICATED SCAN — Run security scanners within an authenticated session
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Ejecuta escáneres de seguridad usando la sesión autenticada.
 * Esto permite auditar páginas y funcionalidades que solo son visibles
 * para usuarios logueados.
 *
 * @param {string} sessionId
 * @param {string} url - URL base a escanear (dentro del sitio autenticado)
 * @param {object} [options]
 * @param {string} [options.scope] - 'quick' | 'standard' | 'full'
 */
export async function authenticatedScan(sessionId, url, options = {}) {
  const session = activeSessions.get(sessionId);
  if (!session) throw new Error(`Sesión no encontrada: ${sessionId}`);
  if (!session.authenticated) throw new Error('La sesión no está autenticada. Ejecuta createAuthSession primero.');

  const scope = options.scope || 'standard';
  const startTime = Date.now();
  const allFindings = [];
  const results = {};
  const errors = [];

  const runScanner = async (name, fn) => {
    try {
      const result = await fn();
      results[name] = result;
      if (result.findings) allFindings.push(...result.findings);
    } catch (err) {
      errors.push({ scanner: name, error: err.message });
    }
  };

  // Step 1: Crawl the authenticated site
  const discoveredPages = [];
  const discoveredForms = [];
  const maxPages = scope === 'full' ? 40 : 20;

  const visited = new Set();
  const queue = [url];

  while (queue.length > 0 && visited.size < maxPages) {
    const currentUrl = queue.shift();
    const normalized = currentUrl.split('#')[0].split('?')[0];
    if (visited.has(normalized)) continue;
    visited.add(normalized);

    try {
      const resp = await authenticatedRequest(sessionId, currentUrl);
      if (resp.statusCode >= 400) continue;
      if (!(resp.headers['content-type'] || '').includes('text/html')) continue;

      discoveredPages.push({ url: normalized, status: resp.statusCode });

      // Extract links
      const linkRegex = /href=["']([^"'#]+)/gi;
      let linkMatch;
      const base = new URL(currentUrl);
      while ((linkMatch = linkRegex.exec(resp.body)) !== null) {
        let href = linkMatch[1].trim();
        if (href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
        if (href.startsWith('/')) href = `${base.protocol}//${base.host}${href}`;
        else if (!href.startsWith('http')) continue;
        try {
          const hrefParsed = new URL(href);
          if (hrefParsed.hostname !== base.hostname) continue;
          if (!visited.has(href.split('#')[0].split('?')[0])) queue.push(href);
        } catch { /* invalid URL */ }
      }

      // Extract forms
      const formRegex = /<form[^>]*>([\s\S]*?)<\/form>/gi;
      let formMatch;
      while ((formMatch = formRegex.exec(resp.body)) !== null) {
        const formHtml = formMatch[0];
        const actionM = formHtml.match(/action=["']([^"']*)/i);
        const methodM = formHtml.match(/method=["']([^"']*)/i);
        const inputs = [];
        const inputRegex = /<input[^>]+/gi;
        let iMatch;
        while ((iMatch = inputRegex.exec(formHtml)) !== null) {
          const nm = iMatch[0].match(/name=["']([^"']*)/i);
          const tp = iMatch[0].match(/type=["']([^"']*)/i);
          if (nm) inputs.push({ name: nm[1], type: tp ? tp[1] : 'text' });
        }
        const hasCSRF = inputs.some(i => /csrf|token|_token|nonce/i.test(i.name));
        discoveredForms.push({
          page: normalized,
          action: actionM ? actionM[1] : '',
          method: (methodM ? methodM[1] : 'GET').toUpperCase(),
          inputs: inputs.length,
          hasCSRF
        });

        if (!hasCSRF && (methodM ? methodM[1] : '').toUpperCase() === 'POST') {
          allFindings.push({
            scanner: 'auth-scan', severity: 'high',
            title: `Formulario POST sin CSRF (autenticado): ${normalized}`,
            description: 'Un formulario POST dentro del área autenticada no tiene token CSRF, lo que permite ataques CSRF.',
            file: null, line: null,
            evidence: `Form action=${actionM?.[1] || 'self'} en ${normalized}`,
            remediation: 'Agregar token CSRF a todos los formularios POST.',
            reference: 'https://owasp.org/www-community/attacks/csrf',
            timestamp: new Date().toISOString()
          });
        }
      }

      // Check for sensitive data exposed in authenticated pages
      const sensitivePatterns = [
        { pattern: /(?:password|contraseña)\s*[=:]\s*["'][^"']+["']/gi, type: 'Password en HTML' },
        { pattern: /(?:api[_-]?key|token|secret)\s*[=:]\s*["'][^"']{8,}["']/gi, type: 'API key/token en HTML' },
        { pattern: /(?:credit.?card|tarjeta)\s*[:=]\s*\d{4}/gi, type: 'Posible dato de tarjeta' },
        { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, type: 'Posible SSN expuesto' }
      ];

      for (const sp of sensitivePatterns) {
        if (sp.pattern.test(resp.body)) {
          allFindings.push({
            scanner: 'auth-scan', severity: 'high',
            title: `${sp.type} detectado en página autenticada`,
            description: `Se detectó ${sp.type} visible en el HTML de la página autenticada ${normalized}.`,
            evidence: normalized,
            remediation: 'No exponer datos sensibles en el HTML. Usar enmascaramiento.',
            timestamp: new Date().toISOString()
          });
        }
      }

      // Check for IDOR indicators (sequential IDs in URLs)
      if (/[?&]id=\d+|\/\d+\/?$|\/user\/\d+|\/profile\/\d+/i.test(currentUrl)) {
        allFindings.push({
          scanner: 'auth-scan', severity: 'medium',
          title: `Posible IDOR: ${normalized}`,
          description: 'La URL contiene un ID numérico que podría ser vulnerable a Insecure Direct Object Reference (IDOR).',
          evidence: currentUrl,
          remediation: 'Implementar controles de autorización: verificar que el usuario autenticado tiene permiso para acceder al recurso.',
          reference: 'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/05-Authorization_Testing/04-Testing_for_Insecure_Direct_Object_References',
          timestamp: new Date().toISOString()
        });
      }

    } catch { /* skip */ }
  }

  results.crawl = { pagesDiscovered: discoveredPages.length, formsFound: discoveredForms.length, pages: discoveredPages, forms: discoveredForms };

  // Step 2: Check session management security
  await runScanner('session-security', async () => {
    const sessionFindings = [];
    const cookies = session.cookieJar.getAll();

    for (const c of cookies) {
      const isSensitive = /sess|token|auth|jwt|sid|login|phpsessid|jsessionid|asp\.net/i.test(c.name);
      if (isSensitive && !c.httpOnly) {
        sessionFindings.push({
          scanner: 'session-security', severity: 'high',
          title: `Cookie de sesión sin HttpOnly: ${c.name}`,
          description: 'La cookie de sesión es accesible via JavaScript, vulnerable a robo por XSS.',
          remediation: 'Agregar flag HttpOnly.',
          timestamp: new Date().toISOString()
        });
      }
      if (isSensitive && !c.secure) {
        sessionFindings.push({
          scanner: 'session-security', severity: 'medium',
          title: `Cookie de sesión sin Secure: ${c.name}`,
          description: 'La cookie puede enviarse por HTTP sin cifrar.',
          remediation: 'Agregar flag Secure.',
          timestamp: new Date().toISOString()
        });
      }
    }

    // Check session fixation: did session ID change after login?
    // (simple heuristic: if there's only the same cookies as before login)

    return { findings: sessionFindings, cookies };
  });

  // Step 3: Standard external scanners on authenticated content
  if (scope === 'standard' || scope === 'full') {
    // Access control check: try accessing admin-like pages
    const adminPaths = ['/admin', '/admin/', '/dashboard', '/panel', '/settings', '/config', '/users', '/manage'];
    await runScanner('access-control', async () => {
      const accessFindings = [];
      for (const adminPath of adminPaths) {
        try {
          const resp = await authenticatedRequest(sessionId, `${session.target}${adminPath}`);
          if (resp.statusCode >= 200 && resp.statusCode < 400) {
            accessFindings.push({
              scanner: 'access-control', severity: 'info',
              title: `Ruta administrativa accesible: ${adminPath}`,
              description: `La ruta ${adminPath} es accesible con las credenciales de la sesión actual.`,
              evidence: `HTTP ${resp.statusCode} en ${session.target}${adminPath}`,
              timestamp: new Date().toISOString()
            });
          }
        } catch { /* skip */ }
      }
      return { findings: accessFindings };
    });
  }

  // Build summary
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
    scanner: 'authenticatedScan',
    sessionId,
    target: url,
    scope,
    authenticated: session.authenticated,
    summary,
    findings: allFindings,
    crawl: results.crawl,
    scanners: Object.keys(results),
    errors,
    duration: Date.now() - startTime,
    timestamp: new Date().toISOString()
  };
}
