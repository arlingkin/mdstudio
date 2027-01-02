// Preview rendering for the editor: Markdown, media, mermaid, math, code and plain lines.
// Input: app state and helpers passed by app.js. Output: { render }, which draws into the preview panes.
// Needs marked, DOMPurify and hljs loaded first. File content is untrusted: keep the sanitize step.
'use strict';
/** Call once: it registers global marked and DOMPurify hooks. */
window.createRenderer = env => {
const { $$, esc, t, S, handles, doc, pv, hlc, wrap, cur, base, ext, isMd, isPlain, dirOf, joinP,
  dirIds, dlist, driveToken, dapi, DriveSource, G } = env;
const LMAP = { js: 'javascript', mjs: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', yml: 'yaml', html: 'xml', htm: 'xml', vue: 'xml', rs: 'rust', kt: 'kotlin' };

function parseFM(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { fm: {}, body: src };
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/.exec(line);
    if (k) fm[k[1].toLowerCase()] = k[2].replace(/^["']|["']$/g, '').toLowerCase();
  }
  return { fm, body: src.slice(m[0].length) };
}

const SAN = { FORBID_ATTR: ['style'], FORBID_TAGS: ['style'] };
const VIDEO_RE = /\.(?:mp4|m4v|webm|ogv|mov)(?:[?#]|$)/i, AUDIO_RE = /\.(?:mp3|m4a|wav|ogg|oga|flac)(?:[?#]|$)/i;
const INLINE_MEDIA = /^data:(?:image\/(?:png|jpe?g|gif|webp|bmp)|(?:video|audio)\/[\w.+-]+);base64,/i;
// The https address to load, or '' for anything else. GitHub file pages are HTML, so they map to the raw file.
const webSrc = s => {
  if (/^\/\//.test(s)) s = 'https:' + s;
  else if (/^http:\/\//i.test(s)) s = 'https://' + s.slice(7);
  if (!/^https:\/\/(?![^/]*@)\S+$/i.test(s)) return '';
  return s.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/([^?#]+)(?:\?[^#]*)?/i, 'https://raw.githubusercontent.com/$1/$2');
};
// Relative addresses move to data-src / data-poster so they never hit this app's origin; hydrateMedia resolves them.
function safeRef(n, attr) {
  const s = (n.getAttribute(attr) || '').trim();
  if (!s) return;
  const web = webSrc(s);
  if (web) n.setAttribute(attr, web);
  else if (!INLINE_MEDIA.test(s)) { n.setAttribute('data-' + attr, s); n.removeAttribute(attr); }
}
// srcset (<picture> dark/light images) is kept only when every candidate is https.
function safeSrcset(n) {
  const set = n.getAttribute('srcset');
  if (set === null) return;
  const all = set.split(',').map(c => c.trim().split(/\s+/)).filter(c => c[0]);
  const out = all.map(([u, d]) => { const w = webSrc(u); return w && (d ? w + ' ' + d : w); });
  if (out.length && out.every(Boolean)) n.setAttribute('srcset', out.join(', ')); else n.removeAttribute('srcset');
}
DOMPurify.addHook('afterSanitizeAttributes', n => {
  if (/^(?:IMG|VIDEO|AUDIO|SOURCE|TRACK)$/.test(n.tagName)) { safeRef(n, 'src'); safeSrcset(n); }
  if (n.tagName === 'IMG') {
    n.setAttribute('loading', 'lazy');
    n.setAttribute('decoding', 'async');
    n.setAttribute('referrerpolicy', 'no-referrer');
  }
  if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') {
    safeRef(n, 'poster');
    n.setAttribute('controls', '');
    n.setAttribute('preload', 'metadata');
    n.setAttribute('playsinline', '');
    if (!n.hasAttribute('muted')) n.removeAttribute('autoplay');
  }
  if (n.tagName === 'A') {
    const h = n.getAttribute('href') || '';
    if (h && h[0] !== '#') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
  }
});
const hlCode = (code, l) => hljs.getLanguage(l) ? hljs.highlight(code, { language: l, ignoreIllegals: true }).value : esc(code);
const ALERT = /^<p>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>)?\s*/i;
const inl = (name, re, tag, ch) => ({
  name, level: 'inline',
  start: s => s.indexOf(ch),
  tokenizer(src) { const m = re.exec(src); if (m) return { type: name, raw: m[0], tokens: this.lexer.inlineTokens(m[1]) }; },
  renderer(tk) { return `<${tag}>${this.parser.parseInline(tk.tokens)}</${tag}>`; }
});
const MATH_MAX = 4000;
const mathHtml = (tex, d) => {
  const tag = d ? 'div' : 'span';
  return `<${tag} class="math${d ? ' math-d' : ''}" data-tex="${esc(tex)}">${esc(d ? '$$' + tex + '$$' : '$' + tex + '$')}</${tag}>`;
};
const mathInline = {
  name: 'mathInline', level: 'inline',
  start: s => s.indexOf('$'),
  tokenizer(src) { const m = /^(\${1,2})(?!\s)((?:\\[\s\S]|[^$\\\n])+?)(?<!\s)\1(?!\d)/.exec(src); if (m) return { type: 'mathInline', raw: m[0], text: m[2] }; },
  renderer: tk => mathHtml(tk.text, false)
};
const mathBlock = {
  name: 'mathBlock', level: 'block',
  start: s => s.indexOf('$$'),
  tokenizer(src) { const m = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/.exec(src); if (m && m[1].trim()) return { type: 'mathBlock', raw: m[0], text: m[1].trim() }; },
  renderer: tk => mathHtml(tk.text, true) + '\n'
};
marked.use({
  gfm: true,
  extensions: [
    inl('mark', /^==(?=\S)([^=\n]+?)(?<=\S)==/, 'mark', '=='),
    inl('sup', /^\^(?=\S)([^^\s]+?)\^/, 'sup', '^'),
    mathInline, mathBlock
  ],
  renderer: {
    image(href, title, text) {
      const tag = VIDEO_RE.test(href || '') ? 'video' : AUDIO_RE.test(href || '') ? 'audio' : '';
      return tag ? `<${tag} src="${esc(href)}" title="${esc(title || text || '')}"></${tag}>` : false;
    },
    blockquote(q) {
      const m = ALERT.exec(q);
      if (!m) return `<blockquote>\n${q}</blockquote>\n`;
      const k = m[1].toLowerCase();
      return `<div class="md-alert md-alert-${k}"><p class="md-alert-t">${esc(t('md.' + k))}</p>${q.slice(m[0].length) ? '<p>' + q.slice(m[0].length) : ''}</div>\n`;
    },
    code(code, info) {
      const l = (info || '').trim().split(/\s+/)[0];
      if (l.toLowerCase() === 'mermaid') return `<pre class="mm-src"><code>${esc(code)}</code></pre>`;
      return `<pre><code class="hljs${hljs.getLanguage(l) ? ' language-' + esc(l) : ''}">${hlCode(code, l)}</code></pre>`;
    }
  }
});

const IMGT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
const MEDIAT = { ...IMGT, mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac' };
const MAXI = 5242880, MAXV = 15728640;
const maxBytes = p => IMGT[ext(p)] ? MAXI : MAXV;
const rootOf = p => (/^gh\/[^/]+\/[^/]+@[^/]+/.exec(p) || [p.includes('/') ? p.slice(0, p.indexOf('/')) : ''])[0];
const imgCache = new Map();
let imgGen = 0;
function cached(k, mk) {
  if (imgCache.has(k)) return imgCache.get(k);
  const pr = mk().then(b => b && URL.createObjectURL(b)).catch(() => null);
  imgCache.set(k, pr);
  pr.then(u => { if (!u && imgCache.get(k) === pr) imgCache.delete(k); });
  if (imgCache.size > 100) { const [k0, v0] = imgCache.entries().next().value; imgCache.delete(k0); v0.then(u => u && URL.revokeObjectURL(u)); }
  return pr;
}
// Folder listing, shared by concurrent images and reused for a minute.
function driveList(dir) {
  let d = dlist.get(dir);
  if (!d || Date.now() - d.t > 60000) { d = { t: Date.now(), v: DriveSource.list(dir) }; dlist.set(dir, d); d.v.catch(() => dlist.delete(dir)); }
  return d.v;
}
// Folder ids are known only for folders already listed, so list ancestors until this one appears.
async function driveDir(dir) {
  if (dirIds.has(dir)) return true;
  const up = dirOf(dir);
  if (!up || !await driveDir(up)) return false;
  await driveList(up);
  return dirIds.has(dir);
}
async function driveImg(dir, p) {
  await driveToken(true);
  if (!await driveDir(dir)) return null;
  const m = (await driveList(dir)).find(x => !x.folder && x.path === p);
  if (!m || +m.size > maxBytes(p)) return null;
  return cached('d:' + m.id + ':' + m.version, async () => new Blob([await (await dapi(`${G}/files/${m.id}?alt=media`)).blob()], { type: MEDIAT[ext(p)] }));
}
async function workspaceImg(p, from) {
  const f = S.files.get(p), ty = b => new Blob([b], { type: MEDIAT[ext(p)] });
  if (f && f.src.type === 'github') return f.src.size > maxBytes(p) ? null : cached('g:' + p + ':' + f.src.sha, async () => ty(await MD.ghBlob(f)));
  if (f && typeof f.content === 'string' && f.content) return cached('t:' + p + ':' + f.updated, async () => ty(f.content));
  const h = handles.get(p);
  if (h) { const file = await h.getFile(); return file.size > maxBytes(p) ? null : cached('l:' + p + ':' + file.lastModified + ':' + file.size, async () => ty(file)); }
  const cf = S.files.get(from);
  return cf && cf.src.type === 'drive' ? driveImg(dirOf(p), p) : null;
}
async function imgUrl(from, ref) {
  try {
    ref = ref.trim();
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return null;
    const rel = decodeURIComponent(ref.split(/[?#]/)[0]);
    if (!MEDIAT[ext(rel)]) return null;
    const root = rootOf(from), p = rel[0] === '/' ? joinP(root, rel.slice(1)) : joinP(dirOf(from), rel);
    if (!p || (root && p !== root && !p.startsWith(root + '/'))) return null;
    return await workspaceImg(p, from);
  } catch { return null; }
}
function imgMiss(im, ref) {
  const remote = /^(?:https?:)?\/\//i.test(ref), el = document.createElement(remote ? 'a' : 'span');
  el.className = 'img-miss';
  el.textContent = im.alt || im.title || base(ref.split(/[?#]/)[0]) || 'image';
  el.dataset.ref = ref;
  el.title = t(remote ? 'img.remote' : 'img.missing') + ': ' + ref;
  if (remote) { el.href = ref; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
  im.replaceWith(el);
}
function hydrateMedia(root, from, gen) {
  $$('img[src^="https:"], video[src^="https:"], audio[src^="https:"]', root).forEach(n => { n.onerror = () => imgMiss(n, n.getAttribute('src')); });
  $$('img[data-src], video[data-src], audio[data-src], source[data-src], video[data-poster]', root).forEach(n => {
    for (const attr of ['src', 'poster']) {
      const ref = n.getAttribute('data-' + attr);
      if (ref === null) continue;
      const lost = () => { if (attr === 'src' && n.tagName !== 'SOURCE') imgMiss(n, ref); };
      if (attr === 'src') n.onerror = lost;
      imgUrl(from, ref).then(u => {
        if (gen !== imgGen || !n.isConnected) return;
        if (!u) { lost(); return; }
        n.setAttribute(attr, u);
        if (n.tagName === 'SOURCE') n.parentNode.load?.(); // a late <source> is ignored until reloaded
      });
    }
  });
}
// Like GitHub, a video or audio address alone in a paragraph becomes a player.
// Attachment addresses have no extension: try video, then image, then keep the link.
const GH_ATTACHMENT = /^https:\/\/github\.com\/user-attachments\/assets\/[\w-]+$/i;
function embedBare(root) {
  $$('p > a[href^="https:"]', root).forEach(a => {
    const p = a.parentNode, href = a.getAttribute('href');
    try { if (p.childNodes.length !== 1 || new URL(a.textContent).href !== a.href) return; } catch { return; }
    const attached = GH_ATTACHMENT.test(href), tag = attached || VIDEO_RE.test(href) ? 'video' : AUDIO_RE.test(href) ? 'audio' : '';
    const src = tag && webSrc(href);
    if (!src) return;
    const m = document.createElement(tag);
    m.controls = true;
    m.preload = 'metadata';
    m.playsInline = true;
    m.onerror = () => {
      if (!attached) { m.replaceWith(a); return; }
      const img = new Image();
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.replaceWith(a);
      img.src = src;
      m.replaceWith(img);
    };
    m.src = src;
    p.replaceChildren(m);
  });
}

let mmP = null;
const loadMm = () => mmP || (mmP = new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = '/assets/vendor/mermaid.min.js';
  s.onload = () => window.mermaid ? ok(window.mermaid) : (mmP = null, no());
  s.onerror = () => { mmP = null; no(); };
  document.head.append(s);
}));
async function hydrateMermaid(root, th, gen) {
  const els = $$('pre.mm-src', root);
  if (!els.length) return;
  let m;
  try { m = await loadMm(); } catch { return; }
  m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: th === 'light' ? 'default' : 'dark', htmlLabels: false, flowchart: { htmlLabels: false }, fontFamily: 'Arial, sans-serif' });
  for (let i = 0; i < els.length; i++) {
    const pre = els[i], id = 'mm' + gen + '-' + i;
    try {
      const { svg } = await m.render(id, pre.textContent);
      if (gen !== imgGen || !pre.isConnected) return;
      const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
      const img = new Image();
      img.alt = 'Mermaid';
      if (vb) { img.width = Math.ceil(+vb[1]); img.height = Math.ceil(+vb[2]); }
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      const box = document.createElement('div');
      box.className = 'mm';
      box.append(img);
      pre.replaceWith(box);
    } catch {
      document.getElementById('d' + id)?.remove();
      pre.classList.add('mm-err');
      pre.dataset.mmerr = '';
      pre.title = t('md.mmerr');
    }
  }
}

let kxP = null;
const loadKx = () => kxP || (kxP = new Promise((ok, no) => {
  const l = document.createElement('link'), s = document.createElement('script');
  let n = 2;
  const fail = () => { kxP = null; l.remove(); s.remove(); no(); };
  const done = () => { if (!--n) window.katex ? ok(window.katex) : fail(); };
  l.rel = 'stylesheet'; l.href = '/assets/vendor/katex/katex.min.css'; l.onload = done; l.onerror = fail;
  s.src = '/assets/vendor/katex/katex.min.js'; s.onload = done; s.onerror = fail;
  document.head.append(l, s);
}));
// Loads KaTeX only when the doc has math; renders in ~4ms slices so big docs never block the UI.
async function hydrateMath(root, gen) {
  const els = $$('.math', root);
  if (!els.length) return;
  let k;
  try { k = window.katex || await loadKx(); } catch { return; }
  const lite = els.length > 150; // big docs: skip MathML to halve the DOM
  let t0 = performance.now();
  for (let i = 0; i < els.length && i < 2000; i++) {
    const el = els[i], tex = el.dataset.tex, raw = el.textContent;
    if (!tex || tex.length > MATH_MAX) continue;
    try { k.render(tex, el, { displayMode: el.tagName === 'DIV', throwOnError: false, strict: 'ignore', output: lite ? 'html' : 'htmlAndMathml', trust: false, maxExpand: 1000, maxSize: 30 }); }
    catch { el.textContent = raw; }
    if (performance.now() - t0 > 4) {
      await new Promise(requestAnimationFrame);
      if (gen !== imgGen || !root.isConnected) return;
      t0 = performance.now();
    }
  }
}

function renderMd(src) {
  const { fm, body } = parseFM(src);
  const th = fm.theme === 'light' || fm.theme === 'dark' ? fm.theme : env.theme();
  const toc = fm.toc === 'true';
  pv.className = 'preview pv-' + th;
  doc.className = 'md layout-' + (fm.layout === 'wide' ? 'wide' : 'narrow') + (toc ? ' has-toc' : '');
  doc.innerHTML = DOMPurify.sanitize(marked.parse(body), SAN);
  hydrateMedia(doc, S.active || '', ++imgGen);
  embedBare(doc);
  hydrateMermaid(doc, th, imgGen);
  hydrateMath(doc, imgGen);
  $$('pre', doc).forEach(pre => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cp';
    b.title = b.ariaLabel = t('act.copy');
    b.innerHTML = '<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#copy"/></svg>';
    pre.append(b);
  });
  const used = new Set(), hs = $$('h1,h2,h3,h4', doc);
  hs.forEach(h => {
    const s = 'md-' + (h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'h');
    let u = s, n = 2;
    while (used.has(u)) u = s + '-' + n++;
    used.add(u);
    h.id = u;
  });
  if (toc && hs.length) {
    const nav = document.createElement('nav'), b = document.createElement('strong'), ul = document.createElement('ul');
    nav.className = 'toc';
    b.textContent = t('toc.title');
    hs.forEach(h => {
      const li = document.createElement('li'), a = document.createElement('a');
      li.className = 'l' + h.tagName[1];
      a.href = '#' + h.id;
      a.textContent = h.textContent;
      li.append(a);
      ul.append(li);
    });
    nav.append(b, ul);
    doc.prepend(nav);
  }
}
function renderCode(src, path) {
  const l = LMAP[ext(path)] || ext(path);
  hlc.innerHTML = hlCode(src, l) + '\n';
  wrap.className = 'codewrap pv-' + env.theme();
}
// Numbered lines; capped so very large files stay responsive.
function renderLines(src) {
  const ol = document.createElement('ol'), all = src.split(/\r?\n/);
  ol.className = 'plines';
  const bad = src.includes('\uFFFD') || src.includes('\0');
  for (const line of bad ? ['Bukan teks UTF-8 / not UTF-8 text'] : all.slice(0, 5000)) ol.appendChild(document.createElement('li')).textContent = line;
  if (!bad && all.length > 5000) ol.appendChild(document.createElement('li')).textContent = '…';
  doc.replaceChildren(ol);
}
function render() {
  const f = cur();
  if (!f) return;
  if (isPlain(f.path) && !isMd(f.path)) { wrap.className = 'codewrap pv-' + env.theme(); renderLines(f.content); }
  else if (isMd(f.path)) { wrap.className = 'codewrap pv-' + env.theme(); renderMd(f.content); } else renderCode(f.content, f.path);
}

// A language switch only changes labels, so update them in place: rebuilding the preview is slow.
function relabel() {
  const each = (sel, fn) => $$(sel, doc).concat($$(sel, hlc)).forEach(fn);
  each('.md-alert-t', el => { const k = /md-alert-(\w+)/.exec(el.parentElement.className); if (k) el.textContent = t('md.' + k[1]); });
  each('.img-miss[data-ref]', el => { el.title = t(el.matches('a') ? 'img.remote' : 'img.missing') + ': ' + el.dataset.ref; });
  each('pre[data-mmerr]', el => { el.title = t('md.mmerr'); });
  $$('.cp').forEach(b => { b.title = b.ariaLabel = t('act.copy'); });
  each('.toc > strong', el => { el.textContent = t('toc.title'); });
}

return { render, relabel };
};
