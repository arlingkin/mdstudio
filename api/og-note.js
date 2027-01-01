// GET /og-note.png?slug=&v= (rewrite) -> share card for a public note.
// Missing or taken-down notes redirect to the static card so no note text leaks.
const db = require('./_store');
const n = require('./_notes');
const og = require('./_ogimage');

const FALLBACK = '/assets/og/og-note.png';

module.exports = async (req, res) => {
  try {
    const slug = new URL(req.url, 'http://x').searchParams.get('slug') || '';
    const [body, title, taken] = n.validSlug(slug) ? await db.cmd('HMGET', n.K.note(slug), 'b', 't', 'x') : [];
    if (body && !taken) {
      const image = og.render({ title, body, path: '/' + slug });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      // Short shared TTL so a takedown stops appearing in social previews quickly.
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
      return res.end(image);
    }
  } catch (e) { console.error('api/og-note failed:', e.message); }
  res.statusCode = 302;
  res.setHeader('Location', FALLBACK);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
};
