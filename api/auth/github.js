// GitHub OAuth (web flow + PKCE) in one function: ?do=login|token|logout, and the callback (?code&state).
// The token is kept AES-sealed in an HttpOnly cookie; the page receives it in memory to call api.github.com.
// Needs GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET; callback URL is <origin>/api/auth/github.
const c = require('node:crypto');
const a = require('../_auth');
const STATE = 'ms_ghs', TOKEN = 'ms_gh', MAX_AGE = 2592000, TIMEOUT = 10000;
const id = () => process.env.GITHUB_CLIENT_ID, secret = () => process.env.GITHUB_CLIENT_SECRET;

const go = (res, location, cookies) => {
  if (cookies) res.setHeader('Set-Cookie', cookies);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Location', location);
  res.statusCode = 302;
  res.end();
};

module.exports = async (req, res) => {
  try {
    const q = new URL(req.url, 'http://x').searchParams, act = q.get('do');
    if (act === 'token' || act === 'logout') {
      if (!a.post(req, res)) return;
      const tok = a.open(a.parse(req.headers.cookie)[TOKEN] || '');
      if (act === 'token') return tok ? a.send(res, 200, { access_token: tok }) : a.send(res, 401, { error: 'login' });
      if (tok && id() && secret()) {
        await fetch(`https://api.github.com/applications/${id()}/token`, {
          method: 'DELETE',
          headers: { Accept: 'application/vnd.github+json', Authorization: 'Basic ' + Buffer.from(`${id()}:${secret()}`).toString('base64') },
          body: JSON.stringify({ access_token: tok }),
          signal: AbortSignal.timeout(TIMEOUT)
        }).catch(e => console.error('github revoke failed:', e.name));
      }
      res.setHeader('Set-Cookie', a.cookie(TOKEN, ''));
      return a.send(res, 204);
    }
    if (!id() || !secret()) return go(res, '/?gh=config');
    const redirect = a.origin(req) + '/api/auth/github';
    if (act === 'login') {
      const state = c.randomBytes(16).toString('hex'), verifier = c.randomBytes(32).toString('base64url');
      const p = new URLSearchParams({
        client_id: id(), redirect_uri: redirect, scope: 'repo user:email', state,
        code_challenge: c.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
      });
      return go(res, 'https://github.com/login/oauth/authorize?' + p, a.cookie(STATE, a.seal(JSON.stringify({ state, verifier })), { lax: true, age: 600 }));
    }
    const raw = a.open(a.parse(req.headers.cookie)[STATE] || '');
    const saved = raw ? JSON.parse(raw) : null, code = q.get('code');
    if (!saved || saved.state !== q.get('state') || !code) return go(res, '/?gh=fail', a.cookie(STATE, ''));
    const r = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({ client_id: id(), client_secret: secret(), code, redirect_uri: redirect, code_verifier: saved.verifier }),
      signal: AbortSignal.timeout(TIMEOUT)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return go(res, '/?gh=fail', a.cookie(STATE, ''));
    go(res, '/?gh=ok', [a.cookie(TOKEN, a.seal(j.access_token), { age: MAX_AGE }), a.cookie(STATE, '')]);
  } catch (e) { a.fail(res, e); }
};
