// Minimal Upstash Redis REST client (same env vars as api/visit.js). Throws code 'config' or 'upstream'.
const TIMEOUT_MS = 8000;
const cfg = () => {
  const e = process.env;
  const url = e.KV_REST_API_URL || e.UPSTASH_REDIS_REST_URL, token = e.KV_REST_API_TOKEN || e.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw Object.assign(new Error('config: redis'), { code: 'config' });
  return { url: url.replace(/\/$/, ''), token };
};
/** @param {Array<Array<string|number>>} cmds @returns {Promise<any[]>} one result per command */
const pipeline = async cmds => {
  if (!cmds.length) return [];
  const { url, token } = cfg();
  const r = await fetch(url + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!r.ok) throw new Error('upstream: redis ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error('upstream: redis command'); return x.result; });
};
const cmd = async (...args) => (await pipeline([args]))[0];
const run = (script, keys, args = []) => cmd('EVAL', script, keys.length, ...keys, ...args);
module.exports = { cmd, pipeline, run };
