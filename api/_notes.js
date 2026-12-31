// Public notes: identity, session and Redis data rules. All limits are enforced here, atomically, via Lua.
// Accounts are keyed by HMAC(email). The email itself is kept only AES-GCM sealed, for the admin dashboard.
const c = require('node:crypto');
const a = require('./_auth');
const db = require('./_store');

const MAX_NOTES = 20, MAX_BYTES = 50 * 1024, MAX_TITLE = 100;
const SESSION = 'ms_notes', SESSION_SECONDS = 30 * 86400;
const SLUG = /^[a-z0-9-]{3,40}$/;
// Every root page, file stem and folder of the site, plus names kept for later use.
const RESERVED = new Set(['api', 'assets', 'sandbox', 'tools', 'notes', 'guide', 'privacy', 'terms', 'drive', 'index', '404', 'favicon', 'site', 'sitemap', 'robots', 'license', 'readme', 'security', 'googleae64635e48cdc6d8', 'admin', 'vercel', '_vercel']);
const P = 'notes:v1:';
const K = {
  banned: P + 'banned', reported: P + 'reported',
  emails: P + 'emails', seen: P + 'seen', log: P + 'log',
  mine: id => P + 'u:' + id, note: s => P + 'n:' + s, reporters: s => P + 'rep:' + s, rate: (w, id) => P + 'rl:' + w + ':' + id
};
const validSlug = s => typeof s === 'string' && SLUG.test(s) && !RESERVED.has(s);
const randomSlug = () => Array.from({ length: 8 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[c.randomInt(31)]).join('');

const secret = () => {
  const s = process.env.NOTES_ID_SECRET || process.env.COOKIE_KEY;
  if (!s) throw Object.assign(new Error('config: secret'), { code: 'config' });
  return s;
};
const hmac = v => c.createHmac('sha256', secret()).update('notes:' + v).digest('hex');
const userId = email => hmac('user:' + String(email).trim().toLowerCase());
const isAdmin = id => !!process.env.NOTES_OWNER_EMAIL && id === userId(process.env.NOTES_OWNER_EMAIL);

// KEYS: note, reported, reporters. ARGV: uid, admin flag, slug, per-user key prefix
const DELETE = `
local o = redis.call('HGET', KEYS[1], 'o')
if not o then return 'missing' end
if o ~= ARGV[1] and ARGV[2] ~= '1' then return 'forbidden' end
redis.call('DEL', KEYS[1], KEYS[3])
redis.call('SREM', KEYS[2], ARGV[3])
redis.call('SREM', ARGV[4] .. o, ARGV[3])
return 'ok'`;

/** Keeps the sealed address for moderation mail. Sign-in still succeeds if the store is down. */
const remember = async (id, email) => {
  try {
    await db.pipeline([['HSET', K.emails, id, a.seal(String(email).trim().toLowerCase())], ['HSET', K.seen, id, Date.now()]]);
  } catch (e) { console.error('notes login: email not recorded:', e.message); }
};

const cookie = (value, age) => a.cookie(SESSION, value, { path: '/api', age });

/** Finishes the Google sign-in for notes. The ID token comes straight from Google's token endpoint over TLS. */
const login = async (res, idToken) => {
  let p = {};
  try { p = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')); } catch {}
  const valid = p.email && (p.email_verified === true || p.email_verified === 'true') && p.aud === process.env.GOOGLE_CLIENT_ID
    && /^(https:\/\/)?accounts\.google\.com$/.test(p.iss) && p.exp * 1000 > Date.now();
  let to = '/notes?login=failed';
  if (valid) {
    const id = userId(p.email);
    const session = a.seal(JSON.stringify({ k: 'notes', id: userId(p.email), exp: Date.now() + SESSION_SECONDS * 1000 }));
    await remember(id, p.email);
    res.setHeader('Set-Cookie', [a.cookie('ms_oauth', ''), cookie(session, SESSION_SECONDS)]);
    to = '/notes';
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Location', to);
  res.statusCode = 302;
  res.end();
};

const session = req => {
  const raw = a.open(a.parse(req.headers.cookie)[SESSION] || '');
  try {
    const s = JSON.parse(raw);
    return s && s.k === 'notes' && s.exp > Date.now() ? { id: s.id, admin: isAdmin(s.id) } : null;
  } catch { return null; }
};

/** Fixed-window limiter. Returns false once `max` is exceeded within `seconds`. */
const allow = async (what, who, max, seconds) => (await db.run(
  `local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n`,
  [K.rate(what, who)], [seconds])) <= max;

module.exports = { MAX_NOTES, MAX_BYTES, MAX_TITLE, DELETE, K, validSlug, randomSlug, hmac, userId, isAdmin, login, session, cookie, allow };
