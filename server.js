'use strict';

// Web client for the UM6P Campus API (unofficial). Serves public/ and proxies a fixed
// whitelist of endpoints, because the mobile backend has no CORS. No dependencies; Node 18+.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const UPSTREAM = (process.env.UPSTREAM || 'https://campus-api.um6p.ma').replace(/\/+$/, '');
// TODO: confirm where relative image/PDF paths (logo, image, file) are served from upstream.
const ASSET_BASE = (process.env.ASSET_BASE || UPSTREAM).replace(/\/+$/, '');
const SECURE = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.join(__dirname, 'public');
const COOKIE = 'campus_token';
const MAX_PAGES = 20;
const MAX_BODY = 16 * 1024;
const UPSTREAM_TIMEOUT_MS = 15000;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- upstream ----------
async function upstream(apiPath, { method = 'POST', token, form, json, multipart, query } = {}) {
  const url = new URL(UPSTREAM + apiPath);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `bearer ${token}`;
  let body;
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  else if (multipart) { body = new FormData(); for (const [k, v] of Object.entries(multipart)) body.append(k, String(v)); }
  else if (form) { headers['content-type'] = 'application/x-www-form-urlencoded; charset=utf-8'; body = new URLSearchParams(form).toString(); }
  else if (method === 'POST') { headers['content-type'] = 'application/x-www-form-urlencoded; charset=utf-8'; body = ''; }

  let res;
  try {
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (e) {
    console.error(`upstream ${method} ${apiPath} failed: ${e.cause?.code || e.name}`);
    throw new HttpError(502, 'The Campus API is unreachable.');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new HttpError(401, 'Not signed in.');
  if (res.status === 429) throw new HttpError(429, 'Too many requests.');
  if (!res.ok) throw new HttpError(res.status >= 500 ? 502 : res.status, data?.message || `Campus API error (${res.status}).`);
  return data ?? {};
}

// Follows the Laravel paginator up to MAX_PAGES; also accepts a plain array.
async function allPages(apiPath, { method = 'POST', token, form = {} }) {
  const fetchPage = (page) => method === 'GET'
    ? upstream(apiPath, { method, token, query: { page } })
    : upstream(apiPath, { method, token, form: { ...form, page } });
  const first = await fetchPage(1);
  if (Array.isArray(first)) return first;
  if (!Array.isArray(first.data)) return [];
  const items = [...first.data];
  const last = Math.min(Number(first.last_page) || 1, MAX_PAGES);
  for (let p = 2; p <= last; p++) {
    const next = await fetchPage(p);
    if (Array.isArray(next.data)) items.push(...next.data);
  }
  return items;
}

// Removes data the API over-shares (security findings 1 and 2): staff collections and FCM tokens.
const DROP_KEYS = new Set(['users', 'fcm', 'phone_token', 'remember_token', 'password']);
function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) if (!DROP_KEYS.has(k)) out[k] = scrub(v);
    return out;
  }
  return value;
}
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
const BOOKING_FIELDS = ['_id', 'hall_id', 'date_start', 'date_end', 'number', 'status', 'Cancancel', 'service_id', 'checkout', 'code_qr'];

// ---------- validation ----------
const isId = (v) => /^\d{1,10}$/.test(String(v ?? ''));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));
const isObjectId = (v) => /^[0-9a-f]{24}$/i.test(String(v ?? ''));
function need(ok, msg) { if (!ok) throw new HttpError(400, msg); }

// ---------- cookies ----------
function readToken(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}
function tokenMaxAge(token) {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const s = Math.floor(exp - Date.now() / 1000);
    if (s > 0) return s;
  } catch {}
  return 7 * 24 * 3600;
}
function cookie(value, maxAge) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`;
}

// ---------- routes ----------
// Each handler gets { token, query, body, res } and returns the JSON to send.
const auth = (fn) => (ctx) => { if (!ctx.token) throw new HttpError(401, 'Not signed in.'); return fn(ctx); };

const routes = {
  'GET /api/config': () => ({ assetBase: ASSET_BASE }),

  'GET /api/settings': async () =>
    pick(await upstream('/api/settings', { method: 'GET' }), ['maintenance', 'version_min', 'enable_prestation']),

  'POST /api/login': async ({ body, res }) => {
    need(typeof body.email === 'string' && body.email.length <= 200, 'Email is required.');
    need(typeof body.password === 'string' && body.password.length <= 200, 'Password is required.');
    let r;
    try {
      r = await upstream('/api/login', { json: { email: body.email, password: body.password } });
    } catch (e) {
      if (e.status === 400 || e.status === 401) throw new HttpError(401, e.message || 'Invalid email or password.');
      throw e;
    }
    if (!r.success || !r.token) throw new HttpError(401, r.message || 'Invalid email or password.');
    res.setHeader('set-cookie', cookie(r.token, tokenMaxAge(r.token)));
    return { user: scrub(r.user) };
  },

  'POST /api/logout': ({ res }) => { res.setHeader('set-cookie', cookie('', 0)); return { ok: true }; },

  'GET /api/me': auth(async ({ token }) => {
    const r = await upstream('/api/get_user', { token });
    if (!r.user) throw new HttpError(401, 'Not signed in.');
    return { user: scrub(r.user), topics: Array.isArray(r.topics) ? r.topics : [] };
  }),

  'GET /api/points': auth(async ({ token }) =>
    pick(await upstream('/api/mypoints', { token }), ['points', 'rank', 'tombola', 'tombola_points'])),

  'GET /api/services': auth(async ({ token }) => scrub(await allPages('/api/service/list', { token }))),

  'GET /api/prestations': auth(async ({ token, query }) => {
    need(isId(query.service_id), 'Invalid service.');
    return scrub(await allPages('/api/prestation/list', { token, form: { service_id: query.service_id } }));
  }),

  'GET /api/policies': auth(async ({ token, query }) => {
    need(isId(query.service_id), 'Invalid service.');
    return scrub(await allPages('/api/service/process', { token, form: { service_id: query.service_id } }));
  }),

  'GET /api/slots': auth(async ({ token, query }) => {
    need(isId(query.prestation_id), 'Invalid activity.');
    need(isDate(query.date), 'Invalid date.');
    return scrub(await allPages(`/api/prestation/timeslotes/${query.prestation_id}`, {
      token, form: { date_start: query.date, date_end: query.date },
    }));
  }),

  'POST /api/book': auth(async ({ token, body }) => {
    need(isId(body.prestation_id) && isId(body.timeslote_id), 'Invalid slot.');
    need(isDate(body.date), 'Invalid date.');
    const r = await upstream('/api/appointment', {
      token,
      multipart: { prestation_id: body.prestation_id, timeslote_id: body.timeslote_id, date_start: body.date, date_end: body.date },
    });
    return pick(r, ['success', 'message']);
  }),

  'GET /api/bookings': auth(async ({ token, query }) => {
    need(['today', 'upcoming', 'past'].includes(query.period), 'Invalid period.');
    const list = await allPages('/api/appointment/list', { token, form: { type: 'booking', period_filter: query.period } });
    return list.map((b) => pick(b, BOOKING_FIELDS)); // never forward the embedded service/staff graph
  }),

  'POST /api/cancel': auth(async ({ token, body }) => {
    need(isObjectId(body.appointment_id), 'Invalid booking.');
    const r = await upstream('/api/appointment/changestatus', { token, form: { status: 3, appointment_id: body.appointment_id } });
    return pick(r, ['success', 'message']);
  }),

  'POST /api/qr': auth(async ({ body }) => {
    need(typeof body.code === 'string' && body.code.length > 0 && body.code.length <= 4096, 'Invalid QR code.');
    const png = await QRCode.toBuffer(body.code, { type: 'png', width: 220, margin: 2, errorCorrectionLevel: 'M' });
    return { png: png.toString('base64') };
  }),

  'GET /api/history': auth(async ({ token, query }) => {
    need(['checkin', 'stand'].includes(query.type), 'Invalid history type.');
    return scrub(await allPages('/api/history/list', { token, form: { type: query.type } }));
  }),

  'GET /api/events': auth(async ({ token }) => scrub(await allPages('/api/event/list', { token }))),
  'GET /api/articles': auth(async ({ token }) => scrub(await allPages('/api/article/list', { method: 'GET', token }))),
  'GET /api/schools': auth(async ({ token }) => scrub(await allPages('/api/school/list', { method: 'GET', token }))),
  'GET /api/campuses': auth(async ({ token }) => scrub(await allPages('/api/campus/list', { method: 'GET', token }))),
  'GET /api/holidays': auth(async ({ token }) => scrub(await allPages('/api/holiday/list', { token }))),

  'POST /api/profile': auth(async ({ token, body }) => {
    const changes = {};
    if (body.name !== undefined) {
      need(typeof body.name === 'string' && body.name.trim().length > 0 && body.name.length <= 120, 'Invalid name.');
      changes.name = body.name.trim();
    }
    if (body.campus_id !== undefined) {
      need(['1', '2', '3'].includes(String(body.campus_id)), 'Invalid campus.');
      changes.campus_id = String(body.campus_id);
    }
    if (body.phone !== undefined) {
      const phone = String(body.phone).trim();
      need(/^[+0-9][0-9 ()-]{3,19}$/.test(phone), 'Invalid phone number.');
      changes.phone = phone;
    }
    if (body.gender !== undefined) {
      need(['m', 'f'].includes(String(body.gender)), 'Invalid gender.');
      changes.gender = String(body.gender);
    }
    need(Object.keys(changes).length > 0, 'Nothing to update.');
    return pick(await upstream('/api/profile/update', { token, json: changes }), ['success', 'message', 'log']);
  }),
};

// ---------- http ----------
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  // The hash allows only the onerror="this.remove()" handler on images in app.js.
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-hashes' 'sha256-9f8ZK5epjuMsYtXFjPqrgJI0L4QOAUYmJdHtT+RSH/c='",
    "style-src 'self' 'unsafe-inline'",
    'img-src * data:',
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
};

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!size) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(new HttpError(400, 'Invalid JSON.')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};
function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { message: 'Method not allowed.' });
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, { message: 'Bad path.' }); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, { message: 'Not found.' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { message: 'Not found.' });
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);

  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) return send(res, 404, { message: 'Not found.' });
  try {
    if (req.method === 'POST' && req.headers['x-requested-with'] !== 'campus-web') throw new HttpError(403, 'Forbidden.');
    const body = req.method === 'POST' ? await readJson(req) : {};
    const data = await handler({ token: readToken(req), query: Object.fromEntries(url.searchParams), body, res });
    send(res, 200, data);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 401 && url.pathname !== '/api/login') res.setHeader('set-cookie', cookie('', 0));
    if (status === 500) console.error(e);
    send(res, status, { message: status === 500 ? 'Internal error.' : e.message });
  }
});

server.listen(PORT, () => console.log(`UM6P Campus web client on http://localhost:${PORT} (upstream ${UPSTREAM})`));
