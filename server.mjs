import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { catalog, catalogEntry } from './catalog.mjs';
import { directoryCategories } from './directory-categories.mjs';
import { QueueStore, QueueError } from './queue-store.mjs';
import { ReservationStore, ReservationError } from './reservation-store.mjs';
import {createPlacesService,FilePlacesUsage,publicPlacesError} from './places-service.mjs';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const isPrivateAddress = (ip) => {
  const x = ip?.replace(/^::ffff:/, '');
  return (
    x === '127.0.0.1' ||
    x === '::1' ||
    /^10\./.test(x) ||
    /^192\.168\./.test(x) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(x)
  );
};
export const isLoopback = (ip) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
export function lanAddress() {
  const entries = Object.entries(networkInterfaces()).sort(([a], [b]) =>
    a === 'en0' ? -1 : b === 'en0' ? 1 : a.localeCompare(b)
  );
  for (const [, values] of entries)
    for (const x of values || [])
      if (x.family === 'IPv4' && !x.internal && isPrivateAddress(x.address)) return x.address;
  return null;
}
function cookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map((v) => v.trim().split('='))
      .filter((x) => x.length === 2)
  );
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json'))
    throw new QueueError('invalid_request');
  let total = 0,
    overflow = false,
    parts = [];
  for await (const b of req) {
    total += b.length;
    if (total > 8192) {
      overflow = true;
      parts = [];
    } else if (!overflow) parts.push(b);
  }
  if (overflow) throw new QueueError('invalid_request');
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw 0;
    return value;
  } catch {
    throw new QueueError('invalid_request');
  }
}
const codes = {
  consent_required: 400,
  invalid_request: 400,
  invalid_category: 400,
  category_exists: 409,
  category_limit: 409,
  invalid_phone: 400,
  invalid_store: 404,
  invalid_party_size: 400,
  invalid_seat_preference: 400,
  store_paused: 409,
  queue_full: 409,
  already_waiting: 409,
  not_found: 404,
  invalid_state: 409,
  extension_unavailable: 409,
  staff_required: 401,
  staff_expired: 401,
  scope_forbidden: 403,
  local_only: 403,
  origin_forbidden: 403,
  rate_limited: 429,
  no_waiting: 409,
  idempotency_conflict: 409,
};
export async function createApplication({
  dataDir = path.join(ROOT, 'data'),
  clock = () => Date.now(),
  seed = true,
  rateLimit = 30,
  placesEnv = {},
  placesService = null,
} = {}) {
  await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
  await fs.chmod(dataDir, 0o700);
  const keyPath = path.join(dataDir, 'secret.key');
  let secret;
  try {
    secret = await fs.readFile(keyPath);
    if (secret.length !== 32) throw new Error('invalid_server_key');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    secret = randomBytes(32);
    await fs.writeFile(keyPath, secret, { flag: 'wx', mode: 0o600 });
  }
  const lan = lanAddress(),
    allowed = new Set(['localhost', '127.0.0.1', '[::1]', ...(lan ? [lan] : [])]),
    clients = new Set(),
    rates = new Map();
  let revision = Date.now();
  const store = new QueueStore({
    filename: path.join(dataDir, 'wait.sqlite'),
    secret,
    clock,
    seed,
    onChange: ({ storeId, reason }) => {
      revision++;
      const event =
        'event: update\nid: ' +
        revision +
        '\ndata: ' +
        JSON.stringify({ revision, at: clock(), storeId, reason }) +
        '\n\n';
      for (const c of clients) c.res.write(event);
    },
  });
  await fs.chmod(path.join(dataDir, 'wait.sqlite'), 0o600);
  const reservations = new ReservationStore({ filename: path.join(dataDir, 'demo-reservations.sqlite'), clock });
  await fs.chmod(path.join(dataDir, 'demo-reservations.sqlite'), 0o600);
  const places=placesService||createPlacesService({env:placesEnv,fetchImpl:(...args)=>fetch(...args),usage:new FilePlacesUsage(path.join(dataDir,'places-usage.json')),clock});
  let server;
  const port = () => server.address()?.port || Number(process.env.PORT || 8891),
    publicBase = () => `http://${lan || '127.0.0.1'}:${port()}`;
  function rate(key, max) {
    const now = clock();
    let x = rates.get(key);
    if (!x || x.end <= now) {
      x = { end: now + 60000, count: 0 };
      rates.set(key, x);
    }
    if (++x.count > max) throw new QueueError('rate_limited');
  }
  const security = (res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(),microphone=(),geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
  };
  const send = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  };
  const setCookie = (res, name, value, { staff = false, maxAge = 2592000 } = {}) => {
    const valueString = `${name}=${value}; Path=${staff ? '/api/staff' : '/'}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict`;
    const old = res.getHeader('Set-Cookie') || [];
    res.setHeader('Set-Cookie', [...(Array.isArray(old) ? old : [old]), valueString]);
  };
  function visitor(req, res) {
    let raw = cookies(req).ym_visitor;
    if (!/^[a-f0-9]{64}$/.test(raw || '')) {
      raw = randomBytes(32).toString('hex');
      setCookie(res, 'ym_visitor', raw);
    }
    return store.hash('visitor:' + raw);
  }
  const staffToken = (req) => {
    const v = cookies(req).ym_staff;
    return /^[a-f0-9]{64}$/.test(v || '') ? store.hash('staff:' + v) : null;
  };
  server = http.createServer(async (req, res) => {
    security(res);
    try {
      if (!isPrivateAddress(req.socket.remoteAddress)) throw new QueueError('local_only');
      const host = req.headers.host;
      if (!host || host.length > 150) throw new QueueError('origin_forbidden');
      let base;
      try {
        base = new URL('http://' + host);
      } catch {
        throw new QueueError('origin_forbidden');
      }
      if (
        !allowed.has(base.hostname) ||
        Number(base.port || 80) !== port() ||
        base.username ||
        base.password
      )
        throw new QueueError('origin_forbidden');
      const url = new URL(req.url, base);
      if (url.origin !== base.origin) throw new QueueError('origin_forbidden');
      const pathname = decodeURIComponent(url.pathname),
        method = req.method;
      const staffPath = pathname === '/staff' || pathname.startsWith('/api/staff');
      if (staffPath && !isLoopback(req.socket.remoteAddress)) throw new QueueError('local_only');
      if (['POST', 'DELETE', 'PATCH', 'PUT'].includes(method)) {
        if (req.headers.origin !== base.origin || req.headers['sec-fetch-site'] === 'cross-site')
          throw new QueueError('origin_forbidden');
      }
      if (pathname === '/api/events' && method === 'GET') {
        const ip = req.socket.remoteAddress;
        if ([...clients].filter((c) => c.ip === ip).length >= 8)
          throw new QueueError('rate_limited');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(
          'retry: 2500\nevent: update\ndata: ' +
            JSON.stringify({ revision, at: clock(), storeId: null, reason: 'connected' }) +
            '\n\n'
        );
        const c = { res, ip };
        clients.add(c);
        // An SSE subscription lasts until the response closes, not the incoming GET.
        res.on('close', () => clients.delete(c));
        return;
      }
      if (pathname === '/api/health' && method === 'GET')
        return send(res, 200, { app: 'yorimichi', version: '0.2.0', ok: true });
      if (pathname.startsWith('/api/demo-reservations')) {
        const owner = visitor(req, res);
        if (pathname === '/api/demo-reservations/config' && method === 'GET')
          return send(res, 200, reservations.config());
        if (pathname === '/api/demo-reservations/availability' && method === 'GET') {
          rate('reservation-read:' + owner, 120);
          return send(res, 200, reservations.availability(url.searchParams.get('date'), Number(url.searchParams.get('partySize') || 2)));
        }
        if (pathname === '/api/demo-reservations' && method === 'GET')
          return send(res, 200, { mode: 'demo', realReservation: false, reservations: reservations.mine(owner) });
        if (pathname === '/api/demo-reservations' && method === 'POST') {
          rate('reservation-write:' + owner, rateLimit);
          const result = reservations.book(owner, await body(req));
          return send(res, result.replayed ? 200 : 201, result);
        }
        const cancel = pathname.match(/^\/api\/demo-reservations\/([a-f0-9-]{36})\/cancel$/);
        if (cancel && method === 'POST') {
          rate('reservation-write:' + owner, rateLimit);
          return send(res, 200, reservations.cancel(owner, cancel[1]));
        }
        return send(res, 404, { error: 'not_found' });
      }
      if (pathname === '/api/places/status' && method === 'GET') {
        try{return send(res,200,await places.status());}catch{return send(res,503,{ready:false,reason:'places_usage_unavailable',mode:'disabled',connection:'not_connected',requestLimit:0,remaining:0});}
      }
      if (pathname === '/api/places/search' && method === 'POST') {
        rate('places:'+req.socket.remoteAddress,Math.min(rateLimit,10));
        try{return send(res,200,await places.search(await body(req)));}
        catch(error){if(error instanceof QueueError&&error.code==='invalid_request')return send(res,400,{error:'places_invalid_request'});const safe=publicPlacesError(error);if(safe.body.retryAfterSeconds)res.setHeader('Retry-After',String(safe.body.retryAfterSeconds));return send(res,safe.status,safe.body);}
      }
      if (pathname === '/api/bootstrap' && method === 'GET') {
        visitor(req, res);
        return send(res, 200, {
          app: 'yorimichi',
          demo: true,
          stores: store.publicStores(),
          catalog,
          directoryCategories,
          categories: store.categories(),
          capabilities: { sms: false, phoneVerification: false, line: false, webPush: false },
          publicBase: publicBase(),
          phoneReady: !!lan,
        });
      }
      const catalogMatch = pathname.match(/^\/api\/catalog\/([a-z0-9-]+)$/);
      if (catalogMatch && method === 'GET') {
        const entry = catalogEntry(catalogMatch[1]);
        if (!entry) return send(res, 404, { error: 'not_found' });
        return send(res, 200, { store: entry });
      }
      let match = pathname.match(/^\/api\/stores\/([a-z0-9-]+)(\/qr\.png)?$/);
      if (match && method === 'GET') {
        const item = store.publicStore(match[1]),
          target = publicBase() + '/s/' + item.id;
        if (match[2]) {
          const png = await QRCode.toBuffer(target, {
            type: 'png',
            width: 420,
            margin: 3,
            errorCorrectionLevel: 'M',
          });
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Disposition': `inline; filename="yorimichi-${item.id}-qr.png"`,
          });
          return res.end(png);
        }
        return send(res, 200, {
          store: item,
          qr: { url: target, png: '/api/stores/' + item.id + '/qr.png', phoneReady: !!lan },
        });
      }
      if (pathname === '/api/mine' && method === 'GET')
        return send(res, 200, store.mine(visitor(req, res)));
      if (pathname === '/api/waits' && method === 'POST') {
        rate('join-ip:' + req.socket.remoteAddress, rateLimit);
        const owner = visitor(req, res);
        rate('join-owner:' + owner, Math.max(8, Math.floor(rateLimit / 3)));
        const result = store.join(owner, await body(req));
        return send(res, result.replayed ? 200 : 201, result);
      }
      match = pathname.match(/^\/api\/mine\/([A-Za-z0-9-]+)\/(cancel|away|return|extension)$/);
      if (match && method === 'POST')
        return send(
          res,
          200,
          store.customerAction(visitor(req, res), match[1], match[2], await body(req))
        );
      if (pathname === '/api/staff/session') {
        if (method === 'GET') return send(res, 200, store.staffSession(staffToken(req)));
        if (method === 'DELETE') {
          store.stopStaff(staffToken(req));
          setCookie(res, 'ym_staff', '', { staff: true, maxAge: 0 });
          return send(res, 200, {
            active: false,
            storeId: null,
            expiresAt: null,
            mode: 'local-demo',
          });
        }
        if (method === 'POST') {
          rate('staff-session:' + req.socket.remoteAddress, rateLimit);
          const input = await body(req),
            raw = randomBytes(32).toString('hex'),
            result = store.createStaffSession(
              store.hash('staff:' + raw),
              input.storeId,
              input.acceptLocalDemo
            );
          store.stopStaff(staffToken(req));
          setCookie(res, 'ym_staff', raw, { staff: true, maxAge: 1800 });
          return send(res, 200, result);
        }
      }
      if (pathname === '/api/staff/queue' && method === 'GET')
        return send(res, 200, store.staffQueue(staffToken(req)));
      if (pathname === '/api/staff/categories' && method === 'POST')
        return send(res, 201, store.createCategory(staffToken(req), await body(req)));
      if (pathname === '/api/staff/category-selection' && method === 'POST')
        return send(res, 200, store.assignCategories(staffToken(req), await body(req)));
      if (pathname === '/api/staff/settings' && method === 'POST')
        return send(res, 200, store.settings(staffToken(req), await body(req)));
      if (pathname === '/api/staff/call-next' && method === 'POST')
        return send(res, 200, store.callNext(staffToken(req), await body(req)));
      if (pathname === '/api/staff/demo-arrival' && method === 'POST')
        return send(res, 201, store.demoArrival(staffToken(req), await body(req)));
      match = pathname.match(/^\/api\/staff\/entries\/([A-Za-z0-9-]+)\/action$/);
      if (match && method === 'POST')
        return send(
          res,
          200,
          store.staffAction(staffToken(req), match[1], (await body(req)).action)
        );
      if (pathname.startsWith('/api/')) return send(res, 404, { error: 'not_found' });
      if (method !== 'GET' && method !== 'HEAD')
        return send(res, 405, { error: 'invalid_request' });
      const isApp =
          pathname === '/' ||
          ['/mine', '/staff', '/guide', '/reservations'].includes(pathname) ||
          /^\/s\/[a-z0-9-]+$/.test(pathname),
        relative = isApp ? 'index.html' : pathname.replace(/^\//, ''),
        root = path.join(ROOT, 'public'),
        file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep) || relative.split('/').some((s) => s.startsWith('.')))
        return send(res, 404, { error: 'not_found' });
      const types = {
          '.html': 'text/html; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.js': 'text/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.woff2': 'font/woff2',
        },
        type = types[path.extname(file)];
      if (!type) return send(res, 404, { error: 'not_found' });
      try {
        const real = await fs.realpath(file);
        if (!real.startsWith(root + path.sep)) return send(res, 404, { error: 'not_found' });
        const bytes = await fs.readFile(real);
        res.writeHead(200, { 'Content-Type': type });
        res.end(method === 'HEAD' ? undefined : bytes);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        return send(res, 404, { error: 'not_found' });
      }
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof ReservationError) return send(res, error.status, { error: error.code });
      const code = error instanceof QueueError ? error.code : 'server_error';
      if (code === 'server_error') console.error('request_failed', error.code || error.name);
      send(res, codes[code] || 500, { error: code });
    }
  });
  server.maxConnections = 128;
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  const expiry = setInterval(() => {
    try {
      store.publicStores();
    } catch {
      console.error('expiry_failed');
    }
    for (const c of clients) c.res.write(': heartbeat\n\n');
    const n = clock();
    for (const [k, v] of rates) if (v.end <= n) rates.delete(k);
  }, 5000);
  expiry.unref();
  server.on('close', () => {
    clearInterval(expiry);
    places.close?.();
    reservations.close();
    for (const c of clients) c.res.end();
    store.close();
  });
  return {
    server,
    store,
    reservations,
    publicBase,
    phoneReady: !!lan,
    close: async () => {
      for (const c of clients) c.res.end();
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    },
  };
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const app = await createApplication({placesEnv:process.env});
  const port = Number(process.env.PORT || 8891);
  app.server.listen(port, '0.0.0.0', () =>
    console.log(
      `YORIMICHI preview http://127.0.0.1:${port}/ | shop QR base ${app.publicBase()} | staff localhost only`
    )
  );
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      app.close().then(() => process.exit(0));
    });
}
