const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnv, isTruthy } = require('./env');
const { createVault } = require('./vault');
const { openDb, createTenantStore } = require('./db');
const { createRuntime } = require('./runtime');
const { createPinLimiter } = require('./pinLimiter');
const { buildPublicConfig } = require('./settings');
const { ActivityError, createActivities } = require('./activities');

const rootDir = path.join(__dirname, '..');
const DISPLAY_ROUTE = /^\/d\/([A-Za-z0-9_-]{16,64})(\/.*)?$/;
const SESSION_COOKIE = 'vc_session';

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
};

const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function createApp({ env, db, vault, fetchImpl = fetch, buildDir = path.join(rootDir, 'build'), startTimers = true, log = console.log }) {
  const tenants = createTenantStore(db);
  const pollIntervalMs = Number(env.META_POLL_INTERVAL_MS || 30_000);
  const frontendPollMs = Number(env.FRONTEND_FALLBACK_POLL_INTERVAL_MS || 1_000);
  const trustProxy = isTruthy(env.TRUST_PROXY, false);
  const runtime = createRuntime({
    tenants, vault, fetchImpl, log, pollIntervalMs,
    googleCacheMs: Number(env.GOOGLE_POLL_INTERVAL_MS || 300_000),
    heartbeatMs: Number(env.SSE_HEARTBEAT_INTERVAL_MS || 15_000),
  });
  const activities = createActivities({ tenants, runtime });
  const pinLimiter = createPinLimiter();
  const indexHtmlPath = path.join(buildDir, 'index.html');

  const clientIp = request => (trustProxy && request.headers['x-forwarded-for']
    ? String(request.headers['x-forwarded-for']).split(',')[0].trim()
    : request.socket.remoteAddress) || 'unknown';
  const isSecure = request => Boolean(request.socket.encrypted) || (trustProxy && request.headers['x-forwarded-proto'] === 'https');

  function baseHeaders(extra = {}) {
    return {
      'Referrer-Policy': 'no-referrer', // The display key lives in the URL, so never leak it to other sites.
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'SAMEORIGIN',
      ...extra,
    };
  }

  function sendJson(response, status, body, extraHeaders = {}) {
    response.writeHead(status, baseHeaders({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders }));
    response.end(JSON.stringify(body));
  }

  function readCookie(request, name) {
    for (const part of String(request.headers.cookie || '').split(';')) {
      const index = part.indexOf('=');
      if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
    }
    return null;
  }

  function readJsonBody(request, limit = 2048) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      request.on('data', chunk => {
        size += chunk.length;
        if (size > limit) { reject(new Error('Body too large')); request.destroy(); return; }
        chunks.push(chunk);
      });
      request.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (_) { reject(new Error('Invalid JSON')); }
      });
      request.on('error', reject);
    });
  }

  const isAuthenticated = (request, tenant) => vault.verifySession(readCookie(request, SESSION_COOKIE), tenant);

  async function handleAuth(request, response, tenant, base) {
    const ip = clientIp(request);
    const gate = pinLimiter.check(tenant.id, ip);
    if (!gate.allowed) return sendJson(response, 429, { error: 'Too many attempts. Try again later.', code: 'locked', retryAfterSec: gate.retryAfterSec }, { 'Retry-After': String(gate.retryAfterSec) });
    let body;
    try { body = await readJsonBody(request); } catch (error) { return sendJson(response, 400, { error: error.message }); }
    const pin = String(body.pin ?? '');
    if (!/^\d{4}$/.test(pin) || !vault.verifyPin(pin, tenant.pin_hash)) {
      pinLimiter.fail(tenant.id, ip);
      return sendJson(response, 401, { error: 'Incorrect PIN.', code: 'bad_pin' });
    }
    pinLimiter.succeed(tenant.id, ip);
    const cookie = [
      `${SESSION_COOKIE}=${vault.createSession(tenant)}`,
      `Path=${base}`,
      `Max-Age=${Math.floor(vault.sessionTtlMs / 1000)}`,
      'HttpOnly',
      'SameSite=Lax',
      ...(isSecure(request) ? ['Secure'] : []),
    ].join('; ');
    return sendJson(response, 200, { ok: true, name: tenant.name }, { 'Set-Cookie': cookie });
  }

  async function handleApi(request, response, tenant, base, name) {
    if (name === 'session' && request.method === 'GET') return sendJson(response, 200, { name: tenant.name, authenticated: isAuthenticated(request, tenant) });
    if (name === 'auth' && request.method === 'POST') return handleAuth(request, response, tenant, base);
    if (name === 'activity' && request.method === 'POST') {
      if (!isAuthenticated(request, tenant)) return sendJson(response, 401, { error: 'PIN required.', code: 'pin_required' });
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) return sendJson(response, 415, { error: 'JSON required.' });
      let body;
      try { body = await readJsonBody(request); } catch (error) { return sendJson(response, 400, { error: error.message }); }
      try {
        const token = await activities.create(tenant, body.activity, body.platform);
        return sendJson(response, 201, { token });
      } catch (error) {
        if (!(error instanceof ActivityError)) throw error;
        return sendJson(response, 400, { error: error.message });
      }
    }
    if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method not allowed' });
    if (!isAuthenticated(request, tenant)) return sendJson(response, 401, { error: 'PIN required.', code: 'pin_required' });

    if (name.startsWith('activity-events/')) {
      const token = name.slice('activity-events/'.length);
      if (!activities.connect(token, tenant, response)) return sendJson(response, 404, { error: 'Activity session expired.' });
      response.writeHead(200, baseHeaders({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'Content-Encoding': 'identity' }));
      response.flushHeaders?.();
      response.write(': connected\n\n');
      return undefined;
    }
    if (name === 'config') return sendJson(response, 200, buildPublicConfig(tenant.settings_json, frontendPollMs));
    if (name === 'followers') {
      const { profile, error } = await runtime.getFollowers(tenant);
      return profile ? sendJson(response, 200, profile) : sendJson(response, 503, { error: error?.message || 'Follower data is not ready.' });
    }
    if (name === 'google-reviews') {
      try { return sendJson(response, 200, await runtime.getGoogleReviews(tenant)); }
      catch (error) { log(`[Google] ${tenant.name}: ${error.message}`); return sendJson(response, 503, { error: error.message }); }
    }
    if (name === 'events') {
      response.writeHead(200, baseHeaders({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'Content-Encoding': 'identity' }));
      response.flushHeaders?.();
      response.write(': connected\n\n');
      runtime.addClient(tenant, response);
      return undefined;
    }
    return sendJson(response, 404, { error: 'Not found' });
  }

  function manifestFor(tenant, base) {
    return {
      id: `${base}/`,
      name: tenant.name,
      short_name: tenant.name.length > 14 ? tenant.name.slice(0, 14) : tenant.name,
      description: 'Live Instagram follower counter and Google Reviews display',
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      display_override: ['fullscreen', 'standalone'],
      orientation: 'any',
      theme_color: '#08080f',
      background_color: '#08080f',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };
  }

  // The shell is shared by every business; only the manifest link and install name are swapped per display.
  function renderShell(tenant) {
    let html = fs.readFileSync(indexHtmlPath, 'utf8');
    if (!tenant) return html;
    const name = escapeHtml(tenant.name);
    html = html.replace(/href="\/manifest\.json"/, () => `href="/d/${tenant.display_key}/manifest.json"`);
    html = html.replace(/(name="apple-mobile-web-app-title"\s+content=")[^"]*(")/, (_, open, close) => `${open}${name}${close}`);
    return html.replace(/<title>[^<]*<\/title>/, () => `<title>${name}</title>`);
  }

  function sendShell(response, tenant) {
    if (!fs.existsSync(indexHtmlPath)) return sendJson(response, 404, { error: 'Not found. Run npm run build before starting the production server.' });
    response.writeHead(200, baseHeaders({ 'Content-Type': contentTypes['.html'], 'Cache-Control': 'no-cache' }));
    response.end(renderShell(tenant));
    return undefined;
  }

  function serveStatic(pathname, response) {
    if (!fs.existsSync(indexHtmlPath)) return sendJson(response, 404, { error: 'Not found. Run npm run build before starting the production server.' });
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch (_) { return sendJson(response, 400, { error: 'Bad request' }); }
    const resolved = path.resolve(buildDir, `.${path.normalize(decoded === '/' ? '/index.html' : decoded)}`);
    const relative = path.relative(path.resolve(buildDir), resolved);
    const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    if (inside && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      const hashed = relative.split(path.sep)[0] === 'static';
      response.writeHead(200, baseHeaders({
        'Content-Type': contentTypes[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
        // Only content-hashed bundles are immutable; the service worker and manifest must always revalidate.
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      }));
      fs.createReadStream(resolved).pipe(response);
      return undefined;
    }
    if (path.extname(decoded)) return sendJson(response, 404, { error: 'Not found' });
    return sendShell(response, null);
  }

  async function route(request, response) {
    let url;
    try { url = new URL(request.url, 'http://localhost'); } catch (_) { return sendJson(response, 400, { error: 'Bad request' }); }
    if (url.pathname === '/api/health') return sendJson(response, 200, { ok: true, displays: tenants.list().filter(t => t.status === 'active').length });
    const scan = url.pathname.match(/^\/activity\/([A-Za-z0-9_-]{43})$/);
    if (scan) {
      if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method not allowed' });
      const result = activities.scan(scan[1]);
      if (!result) {
        response.writeHead(410, baseHeaders({ 'Content-Type': contentTypes['.html'], 'Cache-Control': 'no-store' }));
        response.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QR code expired</title><body style="font-family:sans-serif;text-align:center;padding:3rem 1.5rem"><h1>This QR code is no longer active</h1><p>Please scan the current code on the display.</p></body>');
        return undefined;
      }
      response.writeHead(302, baseHeaders({ Location: result.destination, 'Cache-Control': 'no-store' }));
      response.end();
      return undefined;
    }

    const match = url.pathname.match(DISPLAY_ROUTE);
    if (!match) return url.pathname.startsWith('/api/') ? sendJson(response, 404, { error: 'Not found' }) : serveStatic(url.pathname, response);

    const [, key, rest = '/'] = match;
    const base = `/d/${key}`;
    const tenant = tenants.getByKey(key);
    const active = tenant && tenant.status === 'active';
    if (rest.startsWith('/api/')) return active ? handleApi(request, response, tenant, base, rest.slice(5)) : sendJson(response, 404, { error: 'This display is not active.', code: 'inactive' });
    if (rest === '/manifest.json') {
      if (!active) return sendJson(response, 404, { error: 'This display is not active.', code: 'inactive' });
      response.writeHead(200, baseHeaders({ 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' }));
      response.end(JSON.stringify(manifestFor(tenant, base)));
      return undefined;
    }
    return sendShell(response, active ? tenant : null);
  }

  const server = http.createServer((request, response) => {
    route(request, response).catch(error => {
      log(`[Server] ${request.method} ${request.url}: ${error.stack || error.message}`);
      if (!response.headersSent) sendJson(response, 500, { error: 'Internal server error' });
      else response.end();
    });
  });
  server.on('close', () => { activities.stop(); runtime.stop(); });
  if (startTimers) runtime.start();

  return { server, runtime, tenants };
}

function main() {
  const envPath = process.env.SOCIAL_COUNTER_ENV_PATH || path.join(rootDir, '.env');
  const env = { ...loadEnv(envPath), ...process.env };
  const vault = createVault(env.MASTER_KEY);
  const db = openDb(env.DATA_DIR || path.join(rootDir, 'data'));
  const app = createApp({ env, db, vault });
  const port = Number(env.PORT || 4000);
  app.server.listen(port, () => {
    console.log(`Viral Counters server listening on http://localhost:${port} (${app.tenants.list().length} displays)`);
    if (!fs.existsSync(path.join(rootDir, 'build', 'index.html'))) console.warn('React build not found. Run npm run build first.');
  });
  const shutdown = () => { app.runtime.stop(); app.server.close(() => process.exit(0)); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) main();

module.exports = { createApp };
