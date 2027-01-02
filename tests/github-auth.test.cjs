// Offline mocked test for the GitHub OAuth function. Run: node tests/github-auth.test.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
Object.assign(process.env, { COOKIE_KEY: 'secret', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret2' });
delete process.env.APP_ORIGIN;

// GitHub OAuth: state is enforced, the token is sealed, and the token route needs the app header.
(async () => {
  process.env.GITHUB_CLIENT_ID = 'gid';
  process.env.GITHUB_CLIENT_SECRET = 'gsec';
  const gh = require(path.join(ROOT, 'api/auth/github'));
  const out = () => ({ statusCode: 0, headers: {}, body: null, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } });
  const call = async (url, headers = {}, method = 'GET') => { const r = out(); await gh({ method, url, headers: { host: 'x.test', ...headers } }, r); return r; };
  let r = await call('/api/auth/github?do=login');
  const state = new URL(r.headers.Location).searchParams.get('state'), cookie = r.headers['Set-Cookie'].split(';')[0];
  r = await call('/api/auth/github?code=c&state=wrong', { cookie });
  assert.equal(r.headers.Location, '/?gh=fail');
  const real = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ access_token: 'secret-token' }) });
  r = await call('/api/auth/github?code=c&state=' + state, { cookie });
  global.fetch = real;
  assert.equal(r.headers.Location, '/?gh=ok');
  const sealed = r.headers['Set-Cookie'][0];
  assert.ok(!sealed.includes('secret-token') && sealed.includes('HttpOnly'));
  r = await call('/api/auth/github?do=token', { cookie: sealed.split(';')[0] }, 'POST');
  assert.equal(r.statusCode, 405);
  r = await call('/api/auth/github?do=token', { cookie: sealed.split(';')[0], 'x-requested-with': 'mdstudio' }, 'POST');
  assert.equal(JSON.parse(r.body).access_token, 'secret-token');
  delete process.env.GITHUB_CLIENT_ID;
  r = await call('/api/auth/github?do=login');
  assert.equal(r.headers.Location, '/?gh=config');
  console.log('PASS  api/auth/github OAuth flow');
})().catch(e => { console.error(e); process.exit(1); });
