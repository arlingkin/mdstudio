// GET /:slug (rewrite) -> note rendered on the server with SEO/Open Graph tags; the browser re-renders it in place.
// Never cached, so takedowns apply at once. Only live notes not marked noindex are indexable. No owner data reaches the response.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');
const md = require('./_mdhtml');

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const plain = md => md.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]*>/g, ' ').replace(/^#{1,6}\s+.*$/m, ' ').replace(/[#>*_`~|]+/g, ' ').replace(/\s+/g, ' ').trim();
const icon = name => `<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#${name}"/></svg>`;
const both = (en, id) => `<span data-l="en">${en}</span><span data-l="id">${id}</span>`;

const NOINDEX = 'noindex, nofollow', INDEX = 'index, follow, max-image-preview:large';
const shell = ({ title, head, body, robots = NOINDEX }) => `<!doctype html>
<html lang="en" data-theme="dark" data-title-en="${title}" data-title-id="${title}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="${robots}">
<title>${title}</title>
${head}<link rel="icon" type="image/svg+xml" href="/assets/icons/favicon.svg">
<meta name="theme-color" content="#0a1020">
<link rel="stylesheet" href="/assets/css/tailwind.css">
<link rel="stylesheet" href="/assets/css/style.css">
<link rel="stylesheet" href="/assets/css/render.css">
<link rel="stylesheet" href="/assets/css/legal.css">
<link rel="stylesheet" href="/assets/css/hljs.css">
<link rel="stylesheet" href="/assets/css/notes.css">
<script defer src="/assets/js/motion.js"></script>
<script defer src="/assets/js/legal.js"></script>
<script defer src="/assets/vendor/marked.umd.js"></script>
<script defer src="/assets/vendor/purify.min.js"></script>
<script defer src="/assets/vendor/highlight.min.js"></script>
<script defer src="/assets/js/md-render.js"></script>
<script defer src="/assets/js/note.js"></script>
</head>
<body class="reader">
<header class="bar">
  <a class="brand" href="/" aria-label="mdstudio"><svg class="ic logo" aria-hidden="true"><use href="/assets/icons/sprite.svg#logo"/></svg><span>mdstudio</span></a>
  <div class="group">
    <a class="btn make" href="/notes">${icon('file-plus')}<span>${both('Create your notes', 'Buat catatan Anda')}</span></a>
    <button class="btn" type="button" id="btn-theme">${icon('sun-moon')}<span></span></button>
    <button class="btn" type="button" id="btn-lang">${icon('languages')}<span></span></button>
  </div>
</header>
<main class="legal"><div class="legal-in">
${body}
</div></main>
<footer class="legal-foot"><div class="lf-in">
  <div class="lf-meta">
    <a class="lf-brand" href="https://arlingkin.vercel.app" rel="noopener" title="arlingkin.vercel.app"><img src="/assets/icons/arlingkin.svg" alt="arlingkin.vercel.app" width="32" height="32"></a>
    <span><a href="https://github.com/arlingkin" rel="noopener">© 2026 arlingkin</a> · <a href="https://github.com/arlingkin/mdstudio/blob/main/LICENSE" rel="noopener">GNU GPL v3</a></span>
  </div>
  <nav class="lf-nav" aria-label="Footer"><a href="/" title="Editor" aria-label="Editor">${icon('pencil')}</a><a href="/guide" title="Guide / Panduan" aria-label="Guide / Panduan">${icon('book-open')}</a><a href="/privacy" title="Privacy / Privasi" aria-label="Privacy / Privasi">${icon('shield-check')}</a><a href="/terms" title="Terms / Ketentuan" aria-label="Terms / Ketentuan">${icon('file-text')}</a><a href="https://arlingkin.vercel.app" title="Website arlingkin" aria-label="Website arlingkin" rel="noopener">${icon('globe')}</a><a href="https://github.com/arlingkin/mdstudio" title="Source code (GitHub)" aria-label="Source code (GitHub)" rel="noopener">${icon('github')}</a></nav>
</div></footer>
</body>
</html>`;

const html = (res, code, page, robots = NOINDEX) => {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', robots);
  res.end(page);
};
const stamps = ms => Number(ms) ? `<meta property="article:modified_time" content="${new Date(Number(ms)).toISOString()}">\n` : '';
// "<" is escaped so note text can never close the data block.
const jsonLd = ({ headline, url, image, updated }) => JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article', headline, url, image,
  ...(Number(updated) ? { dateModified: new Date(Number(updated)).toISOString() } : {}), publisher: { '@type': 'Organization', name: 'mdstudio' } }).replace(/</g, '\\u003c');
const message = (res, code, en, id) => html(res, code, shell({ title: 'mdstudio', head: '', body: `<p>${both(en, id)}</p>` }));

module.exports = async (req, res) => {
  try {
    const slug = new URL(req.url, 'http://x').searchParams.get('slug') || '';
    const [body, stored, updated, taken, hidden] = n.validSlug(slug) ? await db.cmd('HMGET', n.K.note(slug), 'b', 't', 'm', 'x', 'h') : [];
    const robots = hidden === '1' ? NOINDEX : INDEX;
    // The takedown reason is for the owner and admin only.
    if (body && taken) return message(res, 410, 'This note was taken down.', 'Catatan ini sudah diturunkan.');
    if (!body) return message(res, 404, 'This note does not exist.', 'Catatan ini tidak ada.');
    const title = esc(stored || slug), desc = esc(plain(body.replace(/^---\n[\s\S]*?\n---\n/, '')).slice(0, 160) || 'mdstudio note');
    const origin = esc(a.origin(req));
    const card = `${origin}/og-note.png?slug=${slug}&amp;v=${Number(updated) || 0}`;
    const head = `<meta name="description" content="${desc}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="mdstudio">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${origin}/${slug}">
<meta property="og:image" content="${card}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${card}">
${hidden === '1' ? '' : `<link rel="canonical" href="${origin}/${slug}">
${stamps(updated)}<script type="application/ld+json">${jsonLd({ headline: stored || slug, url: a.origin(req) + '/' + slug, image: `${a.origin(req)}/og-note.png?slug=${slug}`, updated })}</script>
`}`;
    // "<" is escaped so note text can never close this data block.
    const data = JSON.stringify({ slug, body, updated: Number(updated) || 0 }).replace(/</g, '\\u003c');
    html(res, 200, shell({ title, head, robots, body: `<p class="note-date" id="note-date" hidden>${icon('calendar')}${both('Last updated', 'Terakhir diperbarui')} <time></time></p>
<article class="l-sec md-note" id="note">${md.render(body)}</article>
<p class="note-act"><button class="btn ib" type="button" id="copy" title="Copy link / Salin link" aria-label="Copy link / Salin link">${icon('link')}</button><button class="btn ib" type="button" id="report" title="Report / Laporkan" aria-label="Report / Laporkan">${icon('message-square-warning')}</button> <span id="report-msg" role="status"></span></p>
<script type="application/json" id="note-data">${data}</script>` }), robots);
  } catch (e) {
    console.error('api/page failed:', e.message);
    message(res, 502, 'Notes are unavailable right now.', 'Catatan sedang tidak bisa dibuka.');
  }
};
