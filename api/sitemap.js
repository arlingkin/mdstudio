// GET /sitemap.xml (rewrite) -> static pages plus every public note that is neither taken down nor marked noindex.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');

const PAGES = ['/', '/guide', '/privacy', '/terms', '/sandbox/'];
const MAX_URLS = 50000; // sitemap protocol limit

const entry = (loc, ms) => `<url><loc>${loc}</loc>${ms ? `<lastmod>${new Date(ms).toISOString()}</lastmod>` : ''}</url>`;

const notes = async () => {
  const prefix = n.K.note(''), found = new Set();
  let cursor = '0';
  do {
    const [next, keys] = await db.cmd('SCAN', cursor, 'MATCH', prefix + '*', 'COUNT', 500);
    cursor = String(next);
    for (const k of keys) if (n.validSlug(k.slice(prefix.length))) found.add(k.slice(prefix.length));
  } while (cursor !== '0' && found.size < MAX_URLS - PAGES.length);
  const slugs = [...found].slice(0, MAX_URLS - PAGES.length).sort();
  const rows = [];
  for (let i = 0; i < slugs.length; i += 500) rows.push(...await db.pipeline(slugs.slice(i, i + 500).map(s => ['HMGET', n.K.note(s), 'm', 'x', 'h'])));
  return slugs.map((slug, i) => ({ slug, updated: Number(rows[i][0]) || 0, skip: !!rows[i][1] || rows[i][2] === '1' })).filter(x => !x.skip);
};

module.exports = async (req, res) => {
  const origin = a.origin(req).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let list = [], cache = 'public, max-age=0, s-maxage=3600';
  try { list = await notes(); } catch (e) {
    console.error('api/sitemap failed:', e.message);
    cache = 'no-store'; // serve the static pages, retry notes next time
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...PAGES.map(p => entry(origin + p)), ...list.map(x => entry(origin + '/' + x.slug, x.updated))].join('\n')}\n</urlset>\n`);
};
