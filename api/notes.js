// POST /api/notes {action, ...}. Every action except 'report' needs a notes session; ownership is checked in Redis.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');
const { K } = n;

// KEYS: banned, users, mine, note. ARGV: uid, max, slug, title, body, now
const CREATE = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 'blocked' end
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 0 then return 'full' end
if redis.call('SCARD', KEYS[3]) >= tonumber(ARGV[2]) then return 'limit' end
if redis.call('EXISTS', KEYS[4]) == 1 then return 'taken' end
redis.call('HSET', KEYS[4], 'o', ARGV[1], 't', ARGV[4], 'b', ARGV[5], 'm', ARGV[6])
redis.call('SADD', KEYS[3], ARGV[3])
return 'ok'`;
// KEYS: banned, note. ARGV: uid, title, body, now
const UPDATE = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 'blocked' end
local o = redis.call('HGET', KEYS[2], 'o')
if not o then return 'missing' end
if o ~= ARGV[1] then return 'forbidden' end
redis.call('HSET', KEYS[2], 't', ARGV[2], 'b', ARGV[3], 'm', ARGV[4])
return 'ok'`;
// KEYS: note, reported, reporters. ARGV: uid, admin flag, slug, per-user key prefix
const DELETE = `
local o = redis.call('HGET', KEYS[1], 'o')
if not o then return 'missing' end
if o ~= ARGV[1] and ARGV[2] ~= '1' then return 'forbidden' end
redis.call('DEL', KEYS[1], KEYS[3])
redis.call('SREM', KEYS[2], ARGV[3])
redis.call('SREM', ARGV[4] .. o, ARGV[3])
return 'ok'`;

const STATUS = { ok: 200, blocked: 403, forbidden: 403, full: 403, limit: 403, missing: 404, taken: 409 };
const reply = (res, result, extra) => a.send(res, STATUS[result], result === 'ok' ? { ok: true, ...extra } : { error: result });
const bad = (res, error, code = 400) => a.send(res, code, { error });

/** Validates title and body from the client; returns null when unusable. */
const content = b => {
  if (typeof b.body !== 'string' || !b.body.trim()) return null;
  if (Buffer.byteLength(b.body) > n.MAX_BYTES) return { big: true };
  const heading = /^#{1,6}\s+(.+)$/m.exec(b.body);
  const title = (typeof b.title === 'string' && b.title.trim()) || (heading && heading[1].trim()) || '';
  return { title: title.slice(0, n.MAX_TITLE), body: b.body };
};

const report = async (req, res, slug) => {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const who = n.hmac('ip:' + ip);
  if (!await n.allow('report', who, 5, 3600)) return bad(res, 'rate', 429);
  if (!await db.cmd('EXISTS', K.note(slug))) return bad(res, 'missing', 404);
  await db.pipeline([['SADD', K.reporters(slug), who], ['SADD', K.reported, slug]]);
  a.send(res, 200, { ok: true });
};

const list = async (res, me) => {
  const slugs = await db.cmd('SMEMBERS', K.mine(me.id));
  // Only the first 400 bytes of each body leave Redis, enough for a preview.
  const rows = await db.pipeline(slugs.map(s => ['EVAL', `local v = redis.call('HMGET', KEYS[1], 't', 'm', 'b') return {v[1], v[2], string.sub(v[3] or '', 1, 400)}`, 1, K.note(s)]));
  const notes = slugs.map((slug, i) => ({ slug, title: rows[i][0] || '', updated: Number(rows[i][1]), excerpt: rows[i][2] })).sort((x, y) => y.updated - x.updated);
  const blocked = !!await db.cmd('SISMEMBER', K.banned, me.id);
  a.send(res, 200, { notes, max: n.MAX_NOTES, admin: me.admin, blocked });
};

const adminData = async res => {
  const [slugs, banned] = await db.pipeline([['SMEMBERS', K.reported], ['SMEMBERS', K.banned]]);
  const counts = await db.pipeline(slugs.map(s => ['SCARD', K.reporters(s)]));
  a.send(res, 200, { reports: slugs.map((slug, i) => ({ slug, count: counts[i] })).sort((x, y) => y.count - x.count), banned });
};

module.exports = async (req, res) => {
  if (!a.post(req, res)) return;
  try {
    let b;
    try { b = req.body; } catch { b = null; }
    if (!b || typeof b !== 'object') return bad(res, 'input');
    const { action, slug } = b;
    if (action === 'report') return n.validSlug(slug) ? await report(req, res, slug) : bad(res, 'slug');
    if (action === 'logout') { res.setHeader('Set-Cookie', n.cookie('', 0)); return a.send(res, 204); }

    const me = n.session(req);
    if (!me) return bad(res, 'login', 401);
    if (action === 'list') return await list(res, me);

    if (action === 'admin' || action === 'block' || action === 'unblock' || action === 'dismiss') {
      if (!me.admin) return bad(res, 'forbidden', 403);
      if (action === 'admin') return await adminData(res);
      if (action === 'unblock') {
        if (!/^[0-9a-f]{64}$/.test(b.id)) return bad(res, 'input');
        await db.cmd('SREM', K.banned, b.id);
      } else if (!n.validSlug(slug)) return bad(res, 'slug');
      else if (action === 'dismiss') await db.pipeline([['SREM', K.reported, slug], ['DEL', K.reporters(slug)]]);
      else {
        const owner = await db.cmd('HGET', K.note(slug), 'o');
        if (!owner) return bad(res, 'missing', 404);
        if (n.isAdmin(owner)) return bad(res, 'forbidden', 403);
        await db.cmd('SADD', K.banned, owner);
      }
      return a.send(res, 200, { ok: true });
    }

    if (action === 'create') {
      const custom = typeof b.slug === 'string' && b.slug !== '';
      if (custom && !n.validSlug(b.slug)) return bad(res, 'slug');
      const note = content(b);
      if (!note) return bad(res, 'empty');
      if (note.big) return bad(res, 'big', 413);
      if (!await n.allow('create', me.id, 10, 3600)) return bad(res, 'rate', 429);
      let result = 'taken', chosen;
      for (let i = 0; i < (custom ? 1 : 3) && result === 'taken'; i++) {
        chosen = custom ? b.slug : n.randomSlug();
        result = await db.run(CREATE, [K.banned, K.users, K.mine(me.id), K.note(chosen)], [me.id, n.MAX_NOTES, chosen, note.title, note.body, Date.now()]);
      }
      return reply(res, result, { slug: chosen });
    }

    if (!n.validSlug(slug)) return bad(res, 'slug');
    if (action === 'get') {
      const [o, t, body] = await db.cmd('HMGET', K.note(slug), 'o', 't', 'b');
      if (!o) return bad(res, 'missing', 404);
      return o === me.id ? a.send(res, 200, { title: t, body }) : bad(res, 'forbidden', 403);
    }
    if (action === 'update') {
      const note = content(b);
      if (!note) return bad(res, 'empty');
      if (note.big) return bad(res, 'big', 413);
      if (!await n.allow('update', me.id, 30, 600)) return bad(res, 'rate', 429);
      return reply(res, await db.run(UPDATE, [K.banned, K.note(slug)], [me.id, note.title, note.body, Date.now()]), { slug });
    }
    if (action === 'delete') {
      return reply(res, await db.run(DELETE, [K.note(slug), K.reported, K.reporters(slug)], [me.id, me.admin ? '1' : '0', slug, K.mine('')]));
    }
    bad(res, 'action');
  } catch (e) {
    console.error('api/notes failed:', e.message);
    a.fail(res, e);
  }
};
