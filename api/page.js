// GET /:slug (rewrite) -> server-rendered shell with escaped title/Open Graph tags; Markdown is rendered client-side.
// Never cached and never indexed. No owner data reaches the response.
const a = require('./_auth');
const db = require('./_store');
const n = require('./_notes');

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const plain = md => md.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]*>/g, ' ').replace(/^#{1,6}\s+.*$/m, ' ').replace(/[#>*_`~|]+/g, ' ').replace(/\s+/g, ' ').trim();
const icon = name => `<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#${name}"/></svg>`;
const both = (en, id) => `<span data-l="en">${en}</span><span data-l="id">${id}</span>`;

const shell = ({ title, head, body }) => `<!doctype html>
<html lang="en" data-theme="dark" data-title-en="${title}" data-title-id="${title}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
${head}<link rel="icon" type="image/svg+xml" href="/assets/icons/favicon.svg">
<meta name="theme-color" content="#0a1020">
<link rel="stylesheet" href="/assets/css/tailwind.css">
<link rel="stylesheet" href="/assets/css/style.css">
<link rel="stylesheet" href="/assets/css/legal.css">
<link rel="stylesheet" href="/assets/css/hljs.css">
<link rel="stylesheet" href="/assets/css/notes.css">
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
  <a class="ak-hop" href="https://arlingkin.vercel.app" rel="noopener"><img src="/assets/img/arlingkin-hop.webp" alt="arlingkin" width="897" height="458" loading="lazy" decoding="async"></a>
  <div class="ak-row">
    <a class="ak-me" href="https://arlingkin.vercel.app" rel="noopener" title="arlingkin.vercel.app"><img src="/assets/icons/arlingkin.svg" alt="" width="36" height="36"><span>arlingkin.vercel.app</span></a>
    <a class="ak-copy" href="https://github.com/arlingkin" rel="noopener">${icon('github')}© 2026 arlingkin</a>
    <nav class="lf-nav" aria-label="Footer"><a href="/privacy" title="Privacy / Privasi" aria-label="Privacy / Privasi">${icon('shield-check')}</a><a href="/terms" title="Terms / Ketentuan" aria-label="Terms / Ketentuan">${icon('file-text')}</a></nav>
  </div>
</div></footer>
</body>
</html>`;

const html = (res, code, page) => {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(page);
};
const message = (res, code, en, id) => html(res, code, shell({ title: 'mdstudio', head: '', body: `<p>${both(en, id)}</p>` }));

module.exports = async (req, res) => {
  try {
    const slug = new URL(req.url, 'http://x').searchParams.get('slug') || '';
    const [body, stored] = n.validSlug(slug) ? await db.cmd('HMGET', n.K.note(slug), 'b', 't') : [];
    if (!body) return message(res, 404, 'This note does not exist.', 'Catatan ini tidak ada.');
    const title = esc(stored || slug), desc = esc(plain(body).slice(0, 160) || 'mdstudio note');
    const origin = esc(a.origin(req));
    const head = `<meta name="description" content="${desc}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="mdstudio">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${origin}/${slug}">
<meta property="og:image" content="${origin}/assets/og/og-image.png">
<meta name="twitter:card" content="summary_large_image">
`;
    // "<" is escaped so note text can never close this data block.
    const data = JSON.stringify({ slug, body }).replace(/</g, '\\u003c');
    html(res, 200, shell({ title, head, body: `<article class="l-sec md-note" id="note"></article>
<noscript><p>${both('JavaScript is needed to show this note.', 'Perlu JavaScript untuk menampilkan catatan ini.')}</p></noscript>
<p class="note-act"><button class="btn ib" type="button" id="copy" title="Copy link / Salin link" aria-label="Copy link / Salin link">${icon('link')}</button><button class="btn ib" type="button" id="report" title="Report / Laporkan" aria-label="Report / Laporkan">${icon('message-square-warning')}</button> <span id="report-msg" role="status"></span></p>
<script type="application/json" id="note-data">${data}</script>` }));
  } catch (e) {
    console.error('api/page failed:', e.message);
    message(res, 502, 'Notes are unavailable right now.', 'Catatan sedang tidak bisa dibuka.');
  }
};
