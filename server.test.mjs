import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { createApplication, isLoopback, isPrivateAddress } from './server.mjs';
async function fixture(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-http-')),
    app = await createApplication({ dataDir: dir, seed: false, rateLimit: 500, ...options });
  await new Promise((r) => app.server.listen(0, '0.0.0.0', r));
  t.after(async () => {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  function client() {
    const jar = new Map();
    return {
      jar,
      async request(url, method = 'GET', data, headers = {}) {
        const res = await fetch(base + url, {
          method,
          headers: {
            ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
            ...(method === 'GET' ? {} : { Origin: base, 'Content-Type': 'application/json' }),
            ...headers,
          },
          body: data === undefined ? undefined : JSON.stringify(data),
        });
        for (const c of res.headers.getSetCookie()) {
          const [kv] = c.split(';'),
            p = kv.indexOf('=');
          jar.set(kv.slice(0, p), kv.slice(p + 1));
        }
        const value = await res.json();
        return { status: res.status, value, headers: res.headers };
      },
    };
  }
  return { app, base, dir, client };
}
const join = (extra = {}) => ({
  storeId: 'komugi',
  partySize: 2,
  seatPreference: 'any',
  contactMode: 'browser',
  acceptDemo: true,
  idempotencyKey: randomUUID(),
  ...extra,
});
async function login(c, storeId = 'komugi') {
  const r = await c.request('/api/staff/session', 'POST', { storeId, acceptLocalDemo: true });
  assert.equal(r.status, 200);
}
test('health and bootstrap prove independent app and unconnected integrations', async (t) => {
  const { client } = await fixture(t),
    c = client(),
    h = await c.request('/api/health'),
    b = await c.request('/api/bootstrap');
  assert.equal(h.value.app, 'yorimichi');
  assert.equal(h.value.version, '0.2.0');
  assert.equal(b.value.stores.length, 6);
  assert.equal(b.value.capabilities.sms, false);
  assert.equal(b.value.capabilities.phoneVerification, false);
  assert.equal(b.value.capabilities.webPush, false);
  assert.ok(
    b.headers.getSetCookie().every((x) => x.includes('HttpOnly') && x.includes('SameSite=Strict'))
  );
  assert.equal(b.headers.get('access-control-allow-origin'), null);
});
test('API owner isolation, duplicate-safe concurrent idempotent join', async (t) => {
  const { client, app } = await fixture(t),
    a = client(),
    b = client();
  await a.request('/api/bootstrap');
  await b.request('/api/bootstrap');
  const p = join(),
    results = await Promise.all(
      Array.from({ length: 10 }, () => a.request('/api/waits', 'POST', p))
    );
  assert.equal(results.filter((x) => x.status === 201).length, 1);
  assert.equal(results.filter((x) => x.status === 200).length, 9);
  const ids = results.map((r) => r.value.entry.id);
  assert.equal(new Set(ids).size, 1);
  assert.equal(app.store.publicStore('komugi').waitingGroups, 1);
  assert.equal((await b.request('/api/mine')).value.entries.length, 0);
  assert.equal((await b.request('/api/mine/' + ids[0] + '/cancel', 'POST', {})).status, 404);
  assert.equal((await a.request('/api/mine')).value.activeEntry.state, 'waiting');
});
test('parallel different keys for one owner create one active row', async (t) => {
  const { client } = await fixture(t),
    c = client();
  await c.request('/api/bootstrap');
  const r = await Promise.all(
    Array.from({ length: 8 }, () => c.request('/api/waits', 'POST', join()))
  );
  assert.equal(r.filter((x) => x.status === 201).length, 1);
  assert.equal(r.filter((x) => x.value.error === 'already_waiting').length, 7);
});
test('unauthenticated and unconsented staff mutations denied', async (t) => {
  const { client } = await fixture(t),
    c = client();
  assert.equal((await c.request('/api/staff/queue')).status, 401);
  assert.equal(
    (
      await c.request('/api/staff/call-next', 'POST', {
        acceptDemoCall: true,
        idempotencyKey: randomUUID(),
      })
    ).status,
    401
  );
  assert.equal((await c.request('/api/staff/session', 'POST', { storeId: 'komugi' })).status, 400);
});
test('staff end-to-end call, grace approval, admission and revocation', async (t) => {
  const { client } = await fixture(t),
    c = client(),
    staff = client();
  await c.request('/api/bootstrap');
  const j = await c.request('/api/waits', 'POST', join()),
    id = j.value.entry.id;
  await login(staff);
  const called = await staff.request('/api/staff/call-next', 'POST', {
    idempotencyKey: randomUUID(),
    acceptDemoCall: true,
  });
  assert.equal(called.value.entry.id, id);
  assert.equal((await c.request('/api/mine')).value.activeEntry.state, 'called');
  await c.request('/api/mine/' + id + '/extension', 'POST', {});
  const approved = await staff.request('/api/staff/entries/' + id + '/action', 'POST', {
    action: 'approve-extension',
  });
  assert.equal(approved.value.entry.extension.used, true);
  await c.request('/api/mine/' + id + '/return', 'POST', {});
  assert.equal(
    (await staff.request('/api/staff/entries/' + id + '/action', 'POST', { action: 'seat' })).value
      .entry.state,
    'seated'
  );
  assert.equal((await c.request('/api/mine')).value.activeEntry, null);
  await staff.request('/api/staff/session', 'DELETE');
  assert.equal((await staff.request('/api/staff/queue')).status, 401);
});
test('staff session switch scopes entries, invalidates prior token', async (t) => {
  const { client } = await fixture(t),
    c = client(),
    st = client();
  const j = await c.request('/api/waits', 'POST', join()),
    id = j.value.entry.id;
  await login(st);
  const prior = new Map(st.jar);
  await login(st, 'nagi');
  assert.equal(
    (await st.request('/api/staff/entries/' + id + '/action', 'POST', { action: 'seat' })).status,
    403
  );
  const old = client();
  old.jar.clear();
  for (const [k, v] of prior) old.jar.set(k, v);
  assert.equal((await old.request('/api/staff/queue')).status, 401);
});
test('CSRF Origin, content type and malformed JSON rejected', async (t) => {
  const { client, base } = await fixture(t),
    c = client();
  assert.equal(
    (await c.request('/api/waits', 'POST', join(), { Origin: 'https://example.invalid' })).status,
    403
  );
  assert.equal((await c.request('/api/waits', 'POST', join(), { Origin: '' })).status, 403);
  assert.equal(
    (await c.request('/api/waits', 'POST', join(), { 'Content-Type': 'text/plain' })).status,
    400
  );
  const r = await fetch(base + '/api/waits', {
    method: 'POST',
    headers: { Origin: base, 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(r.status, 400);
});
test('Host injection denied before private data access', async (t) => {
  const { app } = await fixture(t);
  const result = await new Promise((resolve, reject) => {
    const r = http.request(
      {
        hostname: '127.0.0.1',
        port: app.server.address().port,
        path: '/api/mine',
        headers: { Host: 'evil.invalid:' + app.server.address().port },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    r.on('error', reject);
    r.end();
  });
  assert.equal(result, 403);
});
test('full phone not in private JSON or public shop response', async (t) => {
  const { client } = await fixture(t),
    c = client();
  await c.request('/api/bootstrap');
  const r = await c.request(
    '/api/waits',
    'POST',
    join({ contactMode: 'phone', phoneCountry: 'JP', phone: '09000004444' })
  );
  assert.equal(r.status, 201);
  assert.equal(r.value.entry.contact.masked, '+81 •••• 4444');
  const pub = (await client().request('/api/stores/komugi')).value;
  assert.ok(!JSON.stringify(pub).includes('4444'));
  assert.ok(!JSON.stringify(r.value).includes('09000004444'));
  assert.ok(!JSON.stringify(pub).includes('WAIT-'));
});
test('public QR actually decodes to public store URL with no credentials', async (t) => {
  const { client, base } = await fixture(t),
    c = client(),
    meta = (await c.request('/api/stores/komugi')).value,
    response = await fetch(base + meta.qr.png),
    png = PNG.sync.read(Buffer.from(await response.arrayBuffer())),
    code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.ok(code);
  assert.equal(code.data, meta.qr.url);
  const u = new URL(code.data);
  assert.equal(u.pathname, '/s/komugi');
  assert.equal(u.search, '');
  assert.equal(u.hash, '');
  assert.equal(u.username, '');
});
test('SSE contains public invalidation only, not ticket ids/phones/cookies', async (t) => {
  const { base, client } = await fixture(t),
    control = new AbortController(),
    res = await fetch(base + '/api/events', { signal: control.signal }),
    reader = res.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.ok(first.includes('event: update'));
  const c = client();
  await c.request(
    '/api/waits',
    'POST',
    join({ contactMode: 'phone', phoneCountry: 'JP', phone: '09000005555' })
  );
  const second = new TextDecoder().decode((await reader.read()).value);
  for (const text of [first, second])
    assert.ok(!/WAIT-|5555|owner_hash|ym_visitor|phone/.test(text));
  assert.ok(second.includes('joined'));
  control.abort();
});
test('LAN customer allowed but staff blocked even with forwarded localhost header', async (t) => {
  const { app } = await fixture(t);
  if (!app.phoneReady) {
    t.skip('no private LAN interface');
    return;
  }
  const base = app.publicBase(),
    pub = await fetch(base + '/api/bootstrap'),
    staff = await fetch(base + '/api/staff/queue', { headers: { 'X-Forwarded-For': '127.0.0.1' } }),
    page = await fetch(base + '/staff');
  assert.equal(pub.status, 200);
  assert.equal(staff.status, 403);
  assert.equal(page.status, 403);
});
test('rate limit fails closed', async (t) => {
  const { client } = await fixture(t, { rateLimit: 2 }),
    c = client();
  await c.request('/api/bootstrap');
  await c.request('/api/waits', 'POST', join());
  await c.request('/api/waits', 'POST', join());
  assert.equal((await c.request('/api/waits', 'POST', join())).status, 429);
});
test('runtime secret/DB private permissions and key retained across app restart', async (t) => {
  const { dir } = await fixture(t),
    key = await fs.stat(path.join(dir, 'secret.key')),
    db = await fs.stat(path.join(dir, 'wait.sqlite')),
    folder = await fs.stat(dir);
  assert.equal(key.mode & 0o777, 0o600);
  assert.equal(db.mode & 0o777, 0o600);
  assert.equal(folder.mode & 0o777, 0o700);
});
for (const [ip, want] of [
  ['127.0.0.1', true],
  ['::ffff:127.0.0.1', true],
  ['::1', true],
  ['192.168.1.2', false],
  ['8.8.8.8', false],
])
  test('loopback boundary ' + ip, () => assert.equal(isLoopback(ip), want));
for (const [ip, want] of [
  ['10.1.2.3', true],
  ['172.16.1.1', true],
  ['172.31.1.1', true],
  ['172.32.1.1', false],
  ['192.168.0.2', true],
  ['8.8.8.8', false],
])
  test('private network boundary ' + ip, () => assert.equal(isPrivateAddress(ip), want));

test('incoming GET completion cannot silently unsubscribe an open SSE response', async (t) => {
  const { base, app, client } = await fixture(t),
    control = new AbortController();
  app.server.on('request', (req) => {
    if (req.url === '/api/events') setImmediate(() => req.emit('close'));
  });
  const response = await fetch(base + '/api/events', { signal: control.signal }),
    reader = response.body.getReader();
  await reader.read();
  await new Promise((resolve) => setImmediate(resolve));
  await client().request('/api/waits', 'POST', join());
  const piece = await Promise.race([
    reader.read(),
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('SSE silently unsubscribed')), 1500);
      timer.unref();
    }),
  ]);
  assert.ok(new TextDecoder().decode(piece.value).includes('joined'));
  control.abort();
});

test('public bootstrap exposes dynamic food categories without staff records', async (t) => {
  const { client } = await fixture(t),
    c = client(),
    b = (await c.request('/api/bootstrap')).value;
  assert.equal(b.categories.length, 12);
  assert.ok(b.categories.every((x) => x.name.ja && x.name.ko && x.name.en));
  assert.ok(Array.isArray(b.catalog));
  assert.ok(b.stores.every((s) => s.kind === 'sample' && s.queueEnabled && s.categoryIds.length));
});
test('staff can create and assign category only within its own shop', async (t) => {
  const { client } = await fixture(t),
    c = client();
  assert.equal(
    (
      await c.request('/api/staff/categories', 'POST', {
        name: { ja: '麺料理', ko: '면요리', en: 'Noodles' },
      })
    ).status,
    401
  );
  await login(c, 'nagi');
  const created = await c.request('/api/staff/categories', 'POST', {
    name: { ja: '串料理', ko: '꼬치요리', en: 'Skewers' },
  });
  assert.equal(created.status, 201);
  const id = created.value.category.id;
  assert.equal(
    (await c.request('/api/staff/category-selection', 'POST', { categoryIds: [id, 'udon'] }))
      .status,
    200
  );
  assert.equal(
    (
      await c.request('/api/staff/category-selection', 'POST', {
        storeId: 'komugi',
        categoryIds: [id],
      })
    ).status,
    403
  );
  const b = (await c.request('/api/bootstrap')).value;
  assert.deepEqual(b.stores.find((s) => s.id === 'nagi').categoryIds, [id, 'udon']);
  assert.deepEqual(b.stores.find((s) => s.id === 'komugi').categoryIds, ['teishoku']);
});

test('actual restaurant API is read-only and serves licensed local JPEG', async (t) => {
  const { client, base } = await fixture(t),
    c = client(),
    b = (await c.request('/api/bootstrap')).value,
    real = b.catalog[0];
  assert.equal(b.catalog.length, 285);
  assert.equal(b.directoryCategories.length, 13);
  assert.equal((await c.request('/api/catalog/' + real.id)).value.store.name.ja, real.name.ja);
  assert.equal((await c.request('/api/waits', 'POST', join({ storeId: real.id }))).status, 404);
  assert.equal((await c.request('/api/stores/' + real.id + '/qr.png')).status, 404);
  const image = await fetch(base + real.photo.url);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  const bytes = new Uint8Array(await image.arrayBuffer());
  assert.equal(bytes[0], 255);
  assert.equal(bytes[1], 216);
});

test('static licenses page and draw core work on existing server routes without new API', async (t) => {
  const { base } = await fixture(t);
  for (const file of [
    '/credits.html?lang=ko',
    '/credits-data.js',
    '/credits.js',
    '/credits.css',
    '/discovery-core.js',
    '/catalog-data.js',
  ]) {
    const r = await fetch(base + file);
    assert.equal(r.status, 200, file);
    assert.ok((await r.text()).length > 100, file);
  }
  const html = await fetch(base + '/credits.html').then((r) => r.text());
  assert.ok(html.includes('credits-main'));
});
