// POST /api/notes {action, ...}. Every action except 'report' needs a notes session; ownership is checked in Redis.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');
const admin = require('./_admin');
const { K } = n;

// KEYS: banned, mine, note. ARGV: uid, max, slug, title, body, now, noindex ('1', '0' or '')
const CREATE = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 'blocked' end
if redis.call('SCARD', KEYS[2]) >= tonumber(ARGV[2]) then return 'limit' end
if redis.call('EXISTS', KEYS[3]) == 1 then return 'taken' end
redis.call('HSET', KEYS[3], 'o', ARGV[1], 't', ARGV[4], 'b', ARGV[5], 'm', ARGV[6])
if ARGV[7] == '1' then redis.call('HSET', KEYS[3], 'h', '1') end
redis.call('SADD', KEYS[2], ARGV[3])
return 'ok'`;
// KEYS: banned, note. ARGV: uid, title, body, now, noindex ('' keeps the stored mode)
const UPDATE = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 'blocked' end
local o = redis.call('HGET', KEYS[2], 'o')
if not o then return 'missing' end
if o ~= ARGV[1] then return 'forbidden' end
redis.call('HSET', KEYS[2], 't', ARGV[2], 'b', ARGV[3], 'm', ARGV[4])
if ARGV[5] ~= '' then redis.call('HSET', KEYS[2], 'h', ARGV[5]) end
return 'ok'`;

const STATUS = { ok: 200, blocked: 403, forbidden: 403, limit: 403, missing: 404, taken: 409 };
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

// Older cached clients send no flag.
const noindex = b => typeof b.hidden === 'boolean' ? (b.hidden ? '1' : '0') : '';

const report = async (req, res, slug) => {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const who = n.hmac('ip:' + ip);
  if (!await n.allow('report', who, 5, 3600)) return bad(res, 'rate', 429);
  if (!await db.cmd('EXISTS', K.note(slug))) return bad(res, 'missing', 404);
  await db.pipeline([['SADD', K.reporters(slug), who], ['SADD', K.reported, slug]]);
  a.send(res, 200, { ok: true });
};

// The signed-in address, so the sidebar can show which account Notes uses (it can differ from Drive's).
const emailOf = async me => a.open(await db.cmd('HGET', K.emails, me.id) || '') || '';

const list = async (res, me) => {
  const slugs = await db.cmd('SMEMBERS', K.mine(me.id));
  // Only the first 400 bytes of each body leave Redis, enough for a preview.
  const rows = await db.pipeline(slugs.map(s => ['EVAL', `local v = redis.call('HMGET', KEYS[1], 't', 'm', 'b', 'x', 'xr', 'h') return {v[1], v[2], string.sub(v[3] or '', 1, 400), v[4], v[5], v[6]}`, 1, K.note(s)]));
  const notes = slugs.map((slug, i) => ({ slug, title: rows[i][0] || '', updated: Number(rows[i][1]), excerpt: rows[i][2], taken: !!rows[i][3], reason: rows[i][4] || '', hidden: rows[i][5] === '1' })).sort((x, y) => y.updated - x.updated);
  const blocked = !!await db.cmd('SISMEMBER', K.banned, me.id);
  a.send(res, 200, { notes, max: n.MAX_NOTES, admin: me.admin, blocked, email: await emailOf(me) });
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
    if (action === 'me') return a.send(res, 200, { email: await emailOf(me) });

    if (admin.ACTIONS.has(action)) return me.admin ? await admin.handle(res, me, b) : bad(res, 'forbidden', 403);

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
        result = await db.run(CREATE, [K.banned, K.mine(me.id), K.note(chosen)], [me.id, n.MAX_NOTES, chosen, note.title, note.body, Date.now(), noindex(b)]);
      }
      return reply(res, result, { slug: chosen });
    }

    if (!n.validSlug(slug)) return bad(res, 'slug');
    if (action === 'get') {
      const [o, t, body, h] = await db.cmd('HMGET', K.note(slug), 'o', 't', 'b', 'h');
      if (!o) return bad(res, 'missing', 404);
      return o === me.id ? a.send(res, 200, { title: t, body, hidden: h === '1' }) : bad(res, 'forbidden', 403);
    }
    if (action === 'update') {
      const note = content(b);
      if (!note) return bad(res, 'empty');
      if (note.big) return bad(res, 'big', 413);
      if (!await n.allow('update', me.id, 30, 600)) return bad(res, 'rate', 429);
      return reply(res, await db.run(UPDATE, [K.banned, K.note(slug)], [me.id, note.title, note.body, Date.now(), noindex(b)]), { slug });
    }
    if (action === 'delete') {
      const owner = me.admin ? await db.cmd('HGET', K.note(slug), 'o') : null;
      const result = await db.run(n.DELETE, [K.note(slug), K.reported, K.reporters(slug)], [me.id, me.admin ? '1' : '0', slug, K.mine('')]);
      if (result === 'ok' && owner && owner !== me.id) await admin.log('delete', { slug, id: owner });
      return reply(res, result);
    }
    bad(res, 'action');
  } catch (e) {
    console.error('api/notes failed:', e.message);
    a.fail(res, e);
  }
};
