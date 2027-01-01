// Admin dashboard actions behind POST /api/notes. api/notes.js calls this only after checking me.admin.
// I/O: (res, me, body) -> JSON. Mail recipients are read from the sealed store, never from the request.
// Limit: the overview returns at most MAX_ACCOUNTS accounts, newest sign-ins first;
// add server-side paging if more are needed.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');
const { K } = n;

const ACTIONS = new Set(['admin', 'view', 'takedown', 'restore', 'dismiss', 'block', 'unblock', 'purge', 'mail']);
const CHUNK = 200, SCAN_ROUNDS = 200, LOG_MAX = 100, LOG_SHOWN = 30, MAX_ACCOUNTS = 300;
const MAX_REASON = 300, MAX_SUBJECT = 150, MAX_MAIL = 5000;
const MAIL_URL = 'https://api.brevo.com/v3/smtp/email', MAIL_TIMEOUT_MS = 10000, MAILS_PER_HOUR = 30;

// KEYS: note, reported, reporters. ARGV: now, reason, slug
const TAKEDOWN = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 'missing' end
redis.call('HSET', KEYS[1], 'x', ARGV[1], 'xr', ARGV[2])
redis.call('SREM', KEYS[2], ARGV[3])
redis.call('DEL', KEYS[3])
return 'ok'`;
// KEYS: note, reporters. Bodies stay in Redis; only their size is returned.
const META = `
local v = redis.call('HMGET', KEYS[1], 't', 'm', 'x', 'xr')
return {redis.call('EXISTS', KEYS[1]), v[1] or '', v[2] or '0', v[3] or '', v[4] or '', redis.call('HSTRLEN', KEYS[1], 'b'), redis.call('SCARD', KEYS[2])}`;

const ok = (res, extra) => a.send(res, 200, { ok: true, ...extra });
const bad = (res, error, code = 400) => a.send(res, code, { error });
const isId = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const toMap = flat => new Map(Array.from({ length: (flat || []).length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]));
const mailReady = () => !!(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

const batch = async cmds => {
  const out = [];
  for (let i = 0; i < cmds.length; i += CHUNK) out.push(...await db.pipeline(cmds.slice(i, i + CHUNK)));
  return out;
};

/** Records an admin action. A logging failure never fails the action that already happened. */
const log = async (act, extra) => {
  try {
    await db.pipeline([['LPUSH', K.log, JSON.stringify({ ts: Date.now(), act, ...extra })], ['LTRIM', K.log, 0, LOG_MAX - 1]]);
  } catch (e) { console.error('admin log failed:', act, e.message); }
};

const overview = async res => {
  const ids = new Set(), prefix = K.mine('');
  let cursor = '0', rounds = 0;
  // SCAN also finds accounts created before sign-ins were recorded.
  do {
    const [next, keys] = await db.cmd('SCAN', cursor, 'MATCH', K.mine('*'), 'COUNT', 500);
    keys.forEach(k => ids.add(k.slice(prefix.length)));
    cursor = String(next);
  } while (cursor !== '0' && ++rounds < SCAN_ROUNDS);
  const [rawEmails, rawSeen, banned, activity] = await db.pipeline([['HGETALL', K.emails], ['HGETALL', K.seen], ['SMEMBERS', K.banned], ['LRANGE', K.log, 0, LOG_SHOWN - 1]]);
  const emails = toMap(rawEmails), seen = toMap(rawSeen), blocked = new Set(banned);
  [...emails.keys(), ...banned].forEach(id => ids.add(id));

  // Bound Redis fan-out and response size; show the most recently active accounts first.
  const all = [...ids];
  const list = all.sort((x, y) => (Number(seen.get(y)) || 0) - (Number(seen.get(x)) || 0)).slice(0, MAX_ACCOUNTS);
  const owned = await batch(list.map(id => ['SMEMBERS', K.mine(id)]));
  const flat = list.flatMap((id, i) => owned[i].map(slug => ({ id, slug })));
  const meta = await batch(flat.map(x => ['EVAL', META, 2, K.note(x.slug), K.reporters(x.slug)]));
  const notes = new Map(list.map(id => [id, []]));
  flat.forEach(({ id, slug }, i) => {
    const [exists, title, updated, taken, reason, bytes, reports] = meta[i];
    if (exists) notes.get(id).push({ slug, title, updated: Number(updated), taken: Number(taken) || 0, reason, bytes, reports });
  });
  ok(res, {
    accounts: list.map(id => ({
      id, email: a.open(emails.get(id) || ''), seen: Number(seen.get(id)) || 0,
      blocked: blocked.has(id), owner: n.isAdmin(id), notes: notes.get(id)
    })),
    log: activity.map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean),
    mail: mailReady(), truncated: cursor !== '0' || all.length > list.length
  });
};

/** Removes every note and the stored email of one account. A block, if any, stays. */
const purge = async (res, id) => {
  const slugs = await db.cmd('SMEMBERS', K.mine(id));
  await batch(slugs.map(s => ['EVAL', n.DELETE, 3, K.note(s), K.reported, K.reporters(s), id, '1', s, K.mine('')]));
  await db.pipeline([['DEL', K.mine(id)], ['HDEL', K.emails, id], ['HDEL', K.seen, id]]);
  await log('purge', { id, count: slugs.length });
  ok(res);
};

const mail = async (res, me, b) => {
  const subject = String(b.subject || '').replace(/[\r\n]+/g, ' ').trim(), text = String(b.body || '').trim();
  if (!isId(b.id) || !subject || !text || subject.length > MAX_SUBJECT || text.length > MAX_MAIL) return bad(res, 'input');
  if (!mailReady()) return bad(res, 'mail_config', 503);
  const to = a.open(await db.cmd('HGET', K.emails, b.id) || '');
  if (!to) return bad(res, 'no_email', 404);
  if (!await n.allow('mail', me.id, MAILS_PER_HOUR, 3600)) return bad(res, 'rate', 429);
  try {
    const r = await fetch(MAIL_URL, {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: { name: 'mdstudio', email: process.env.MAIL_FROM }, to: [{ email: to }],
        replyTo: { email: process.env.NOTES_OWNER_EMAIL }, subject, textContent: text
      }),
      signal: AbortSignal.timeout(MAIL_TIMEOUT_MS)
    });
    if (!r.ok) { console.error('admin mail failed: brevo status', r.status); return bad(res, 'mail', 502); }
  } catch (e) { console.error('admin mail failed:', e.name); return bad(res, 'mail', 502); }
  await log('mail', { id: b.id, subject });
  ok(res);
};

const handle = async (res, me, b) => {
  const { action, slug, id } = b;
  if (action === 'admin') return overview(res);
  if (action === 'mail') return mail(res, me, b);
  if (action === 'unblock') {
    if (!isId(id)) return bad(res, 'input');
    await db.cmd('SREM', K.banned, id);
    await log('unblock', { id });
    return ok(res);
  }
  if (action === 'purge' || (action === 'block' && id !== undefined)) {
    if (!isId(id)) return bad(res, 'input');
    if (n.isAdmin(id)) return bad(res, 'forbidden', 403);
    if (action === 'purge') return purge(res, id);
    await db.cmd('SADD', K.banned, id);
    await log('block', { id });
    return ok(res);
  }

  if (!n.validSlug(slug)) return bad(res, 'slug');
  const [owner, title, body] = await db.cmd('HMGET', K.note(slug), 'o', 't', 'b');
  if (action === 'dismiss') {
    await db.pipeline([['SREM', K.reported, slug], ['DEL', K.reporters(slug)]]);
    await log('dismiss', { slug });
    return ok(res);
  }
  if (!owner) return bad(res, 'missing', 404);
  if (action === 'view') return ok(res, { title, body });
  if (action === 'block') {
    if (n.isAdmin(owner)) return bad(res, 'forbidden', 403);
    await db.cmd('SADD', K.banned, owner);
  } else if (action === 'takedown') {
    const reason = String(b.reason || '').trim().slice(0, MAX_REASON);
    if (await db.run(TAKEDOWN, [K.note(slug), K.reported, K.reporters(slug)], [Date.now(), reason, slug]) !== 'ok') return bad(res, 'missing', 404);
  } else await db.cmd('HDEL', K.note(slug), 'x', 'xr');
  await log(action, { slug, id: owner });
  ok(res);
};

module.exports = { ACTIONS, handle, log };
