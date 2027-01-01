// Offline mocked tests for critical API invariants. Run: node tests/api.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');

process.env.KV_REST_API_URL = 'https://mock.redis.test';
process.env.KV_REST_API_TOKEN = 'tok';
process.env.COOKIE_KEY = 'secret';
process.env.VISIT_SALT = 'salt';
process.env.GOOGLE_CLIENT_ID = 'id';
process.env.GOOGLE_CLIENT_SECRET = 'secret2';
delete process.env.APP_ORIGIN;

const auth = require(path.join(ROOT, 'api/_auth'));

// 1. Origin validation: no host-header injection, APP_ORIGIN wins.
assert.equal(auth.origin({ headers: { 'x-forwarded-host': 'mdstudios.vercel.app' } }), 'https://mdstudios.vercel.app');
assert.equal(auth.origin({ headers: { host: 'mdstudios.vercel.app', 'x-forwarded-proto': 'http' } }), 'http://mdstudios.vercel.app');
assert.throws(() => auth.origin({ headers: { host: 'evil.com/@x' } }), e => e.code === 'config');
process.env.APP_ORIGIN = 'https://mdstudios.vercel.app/';
assert.equal(auth.origin({ headers: { 'x-forwarded-host': 'evil.example.com' } }), 'https://mdstudios.vercel.app');
delete process.env.APP_ORIGIN;
console.log('PASS  api/_auth origin validation');

// 2. /api/visit: uses _store pipeline (with timeout) and enforces per-IP rate limit.
const rates = new Map(), visitors = new Set();
global.fetch = async (url, init) => {
  assert.equal(url, 'https://mock.redis.test/pipeline');
  const cmds = JSON.parse(init.body);
  const out = cmds.map(([op, ...args]) => {
    if (op === 'EVAL' && String(args[0]).includes('INCR')) {
      const k = args[2], n = (rates.get(k) || 0) + 1; rates.set(k, n); return { result: n };
    }
    if (op === 'SADD') { visitors.add(args[1]); return { result: 1 }; }
    if (op === 'SCARD') return { result: visitors.size };
    throw new Error('unexpected cmd ' + op);
  });
  return { ok: true, json: async () => out };
};
const res = () => ({ statusCode: 0, headers: {}, body: null,
  setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } });
const visit = require(path.join(ROOT, 'api/visit'));
const vreq = (ip, h) => ({ method: 'POST', headers: { 'x-requested-with': 'mdstudio', 'x-real-ip': ip }, body: { h } });
const hash = 'a'.repeat(64);

(async () => {
  let r = res(); await visit(vreq('1.2.3.4', hash), r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(JSON.parse(r.body), { count: 1 });
  assert.equal(r.headers['Cache-Control'], 'no-store');
  r = res(); await visit(vreq('1.2.3.4', hash), r);
  assert.deepEqual(JSON.parse(r.body), { count: 1 });
  for (let i = 0; i < 28; i++) { r = res(); await visit(vreq('1.2.3.4', hash), r); assert.equal(r.statusCode, 200); }
  r = res(); await visit(vreq('1.2.3.4', hash), r);
  assert.equal(r.statusCode, 429);
  r = res(); await visit(vreq('5.6.7.8', hash), r);
  assert.equal(r.statusCode, 200);
  r = res(); await visit(vreq('5.6.7.8', 'short'), r);
  assert.equal(r.statusCode, 400);
  console.log('PASS  api/visit rate limit & dedupe');

  // 3. Admin overview is capped and newest sign-in first.
  const ids = Array.from({ length: 305 }, (_, i) => i.toString(16).padStart(64, '0'));
  const seen = ids.map((id, i) => [id, String(1000 + i)]);
  global.fetch = async (_url, init) => {
    const cmds = JSON.parse(init.body);
    return { ok: true, json: async () => cmds.map(([op, ...args]) => {
      if (op === 'SCAN') return { result: ['0', ids.map(id => 'notes:v1:u:' + id)] };
      if (op === 'HGETALL' && args[0] === 'notes:v1:emails') return { result: [] };
      if (op === 'HGETALL' && args[0] === 'notes:v1:seen') return { result: seen.flat() };
      if (op === 'SMEMBERS') return { result: [] };
      if (op === 'LRANGE') return { result: [] };
      throw new Error('unexpected ' + op + ' ' + args[0]);
    }) };
  };
  const admin = require(path.join(ROOT, 'api/_admin'));
  r = res(); await admin.handle(r, { id: ids[0], admin: true }, { action: 'admin' });
  assert.equal(r.statusCode, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.accounts.length, 300);
  assert.equal(j.truncated, true);
  assert.equal(j.accounts[0].id, ids[304]);
  console.log('PASS  api/_admin overview cap & ordering');
  console.log('ALL API TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
