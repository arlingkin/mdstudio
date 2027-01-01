const c = require('node:crypto');
const a = require('./_auth');
const db = require('./_store');
const K = 'visitors:v1', RATE = 'visitors:rl:v1';
const RATE_MAX = 30, RATE_SECONDS = 60;
// KEYS: rate key. ARGV: window seconds
const LIMIT = `local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n`;

// Counts unique devices: client sends a SHA-256 of coarse device traits; we store only a salted HMAC of it.
module.exports = async (req, res) => {
  if (!a.post(req, res)) return;
  try {
    const h = req.body && typeof req.body.h === 'string' ? req.body.h : '';
    if (!/^[0-9a-f]{64}$/.test(h)) return a.send(res, 400, { error: 'input' });
    const salt = process.env.VISIT_SALT || process.env.COOKIE_KEY;
    if (!salt) throw Object.assign(new Error('config: salt'), { code: 'config' });
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const who = c.createHmac('sha256', salt).update('ip:' + ip).digest('hex');
    if (await db.run(LIMIT, [RATE + ':' + who], [RATE_SECONDS]) > RATE_MAX) return a.send(res, 429, { error: 'rate' });
    const id = c.createHmac('sha256', salt).update('visit:' + h).digest('hex');
    const [, count] = await db.pipeline([['SADD', K, id], ['SCARD', K]]);
    const n = Number(count);
    if (!Number.isFinite(n)) return a.send(res, 502, { error: 'upstream' });
    a.send(res, 200, { count: n });
  } catch (e) { a.fail(res, e); }
};
