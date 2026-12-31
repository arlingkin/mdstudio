// Safe Markdown rendering shared by the public note page and the /notes preview.
// Needs marked, DOMPurify and (optionally) hljs loaded first. Input is untrusted text.
// A bare shields.io address is a web page, not an image, so the badge is built from the alt text.
// Values are [colour, simple-icons logo]; unknown names get a grey badge without a logo.
const BADGES = {
  website: ['000000', 'vercel'], github: ['181717', 'github'], linkedin: ['0A66C2'], instagram: ['E4405F', 'instagram'], tiktok: ['000000', 'tiktok'],
  youtube: ['FF0000', 'youtube'], telegram: ['26A5E4', 'telegram'], email: ['EA4335', 'gmail'], javascript: ['F7DF1E', 'javascript'], python: ['3776AB', 'python'],
  java: ['ED8B00', 'openjdk'], html5: ['E34F26', 'html5'], 'next.js': ['000000', 'nextdotjs'], nextjs: ['000000', 'nextdotjs'], tailwindcss: ['06B6D4', 'tailwindcss'],
  firebase: ['DD2C00', 'firebase'], supabase: ['3FCF8E', 'supabase'], vercel: ['000000', 'vercel'], netlify: ['00C7B7', 'netlify'], git: ['F05032', 'git'],
  linux: ['FCC624', 'linux'], 'vs code': ['007ACC']
};
const badgeUrl = name => {
  const [color, logo] = BADGES[name.toLowerCase()] || ['555555'];
  // shields.io path syntax: "-" and "_" are doubled, spaces become "_".
  const label = encodeURIComponent(name.replace(/-/g, '--').replace(/_/g, '__').replace(/ /g, '_'));
  const light = ['F7DF1E', '3FCF8E', 'FCC624'].includes(color);
  return `https://img.shields.io/badge/${label}-${color}` + (logo ? `?logo=${logo}&logoColor=${light ? 'black' : 'white'}` : '');
};
// A paragraph made only of note links becomes preview cards. Each note gets one card; repeats are dropped.
// Links inside a sentence stay plain. Cards show title and description only, so a self-link cannot recurse.
const NOTE_HOST = 'mdstudios.vercel.app', EMBED_MAX = 10, PAGE_NAMES = ['guide', 'privacy', 'terms', 'drive', 'notes'];
const noteSlug = url => {
  const m = /^(?:(?:https?:\/\/)?([^/\s]+))?\/([a-z0-9-]{3,40})\/?$/.exec(url.trim());
  return m && (!m[1] || m[1] === NOTE_HOST || m[1] === location.host) && !PAGE_NAMES.includes(m[2]) ? m[2] : '';
};
// Slugs of one line-based paragraph, or null when it holds anything besides note links.
const paragraphSlugs = p => {
  const out = [];
  for (const node of p.childNodes) {
    if (node.nodeName === 'BR') continue;
    if (node.nodeName === 'A') {
      const slug = !node.querySelector('img') && noteSlug(node.getAttribute('href') || '');
      if (!slug) return null;
      out.push(slug);
    } else if (node.nodeType === 3) {
      // Addresses typed without https:// are plain text to the Markdown parser.
      for (const word of node.textContent.split(/\s+/).filter(Boolean)) {
        const slug = noteSlug(word);
        if (!slug) return null;
        out.push(slug);
      }
    } else return null;
  }
  return out.length ? out : null;
};
const noteCard = slug => {
  const card = document.createElement('a'), title = document.createElement('strong'), desc = document.createElement('span'), url = document.createElement('small');
  card.className = 'n-embed'; card.href = '/' + slug; card.rel = 'noopener';
  title.textContent = slug; url.textContent = NOTE_HOST + '/' + slug;
  card.append(title, desc, url);
  // The public page already carries the title and description as Open Graph tags.
  fetch('/' + slug, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    .then(r => { if (!r.ok) throw new Error('status ' + r.status); return r.text(); })
    .then(html => {
      const doc = new DOMParser().parseFromString(html, 'text/html'), og = k => doc.querySelector(`meta[property="og:${k}"]`)?.content || '';
      title.textContent = og('title') || slug; desc.textContent = og('description');
    })
    .catch(e => console.warn('note card failed', slug, e.message)); // the card stays as a plain link
  return card;
};
const embedNotes = el => {
  const seen = new Set();
  el.querySelectorAll('p').forEach(p => {
    const slugs = paragraphSlugs(p);
    if (!slugs) return;
    const fresh = [...new Set(slugs)].filter(s => !seen.has(s));
    // Checked per paragraph total: each card costs one request, so one long block must not pass the cap.
    if (seen.size + fresh.length > EMBED_MAX) return;
    fresh.forEach(s => seen.add(s));
    p.replaceWith(...fresh.map(noteCard));
  });
};
// Embeds: a bare image or badge address becomes an image. Only https, never an address with a login part.
// Images only: iframes and scripts from a note would open the door to fake login pages.
const BADGE_HOSTS = ['img.shields.io', 'raster.shields.io', 'badgen.net', 'flat.badgen.net', 'skillicons.dev', 'github-readme-stats.vercel.app',
  'streak-stats.demolab.com', 'readme-typing-svg.demolab.com', 'readme-typing-svg.herokuapp.com', 'capsule-render.vercel.app', 'komarev.com', 'contrib.rocks', 'api.star-history.com', 'avatars.githubusercontent.com'];
const IMG_EXT = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const webUrl = s => { try { return new URL(s, location.href); } catch { return null; } };
// The https image address behind a link, with page addresses (GitHub blob, shields.io) mapped to the raw file.
const imageUrl = src => {
  if (!/^(?:https?:)?\/\//i.test(src)) return '';
  const u = webUrl(src);
  if (!u || u.username || u.password) return '';
  u.protocol = 'https:';
  const blob = u.hostname === 'github.com' && /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(u.pathname);
  if (blob && IMG_EXT.test(u.pathname)) return `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}`;
  if (u.hostname === 'shields.io' && u.pathname.startsWith('/badge/')) u.hostname = 'img.shields.io';
  return u.href;
};
const isEmbeddable = url => {
  const u = url && new URL(url);
  return !!u && (IMG_EXT.test(u.pathname) || (BADGE_HOSTS.includes(u.hostname) && u.pathname.length > 1));
};
// Blocks made only of bare image addresses turn into images; an address inside a sentence stays a link.
const embedImages = el => {
  el.querySelectorAll('p, li, td').forEach(box => {
    const links = [];
    for (const node of box.childNodes) {
      if (node.nodeName === 'BR' || (node.nodeType === 3 && !node.textContent.trim())) continue;
      const href = node.nodeName === 'A' && node.getAttribute('href');
      // Bare means the visible text is the address itself, so no custom label gets thrown away.
      const bare = href && !node.firstElementChild && [node.textContent, 'http://' + node.textContent, 'mailto:' + node.textContent].some(t => webUrl(t)?.href === webUrl(href)?.href);
      if (!bare || !isEmbeddable(imageUrl(href))) return;
      links.push(node);
    }
    links.forEach(a => {
      const img = document.createElement('img');
      img.src = imageUrl(a.getAttribute('href'));
      img.alt = new URL(img.src).hostname;
      a.textContent = '';
      a.append(img);
    });
  });
};
// Domain the visible text claims to lead to: a full address, www., or a common ending (so "Node.js" and "README.md" do not count).
const CLAIM = /(?:https?:\/\/(?:[^\s/@]*@)?|\bwww\.)([^\s/:?#@()<>"',]+)|(?:^|[^\w.@-])((?:[a-z0-9-]+\.)+(?:com|org|net|io|id|co|app|dev|xyz|info|me|ai|gov|edu))(?![\w-]|\.\w)/i;
const bareHost = h => h.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
// Anti-phishing: drop deceptive or risky targets and show the real host when the link text names another one.
const guardLinks = el => {
  // Note cards are built by this file, so their joined text is not a claim made by the author.
  el.querySelectorAll('a[href]:not(.n-embed)').forEach(a => {
    a.rel = 'noopener noreferrer nofollow ugc';
    const href = a.getAttribute('href');
    if (href.startsWith('#')) return;
    const u = webUrl(href);
    // "https://bank.com@evil.example" hides the real host; /api/ links would act on the reader's session.
    if (!u || u.username || u.password || (u.origin === location.origin && u.pathname.startsWith('/api/'))) { a.removeAttribute('href'); return; }
    if (!/^https?:$/.test(u.protocol)) return;
    if (a.querySelector('img')) { a.title = u.href; return; }
    const m = CLAIM.exec(a.textContent);
    if (!m) return;
    const claimed = bareHost(webUrl('https://' + (m[1] || m[2]))?.hostname || ''), real = bareHost(u.hostname);
    if (!claimed || real === claimed || real.endsWith('.' + claimed)) return;
    const tag = document.createElement('small');
    tag.className = 'lk-host';
    tag.textContent = ' (\u2192 ' + u.hostname + ')';
    a.after(tag);
  });
};
// A note must not borrow the app's own CSS classes (fake overlays) or show fields that ask for a password.
const stripFakeUi = el => {
  el.querySelectorAll('[class]').forEach(x => { if (!(x.tagName === 'CODE' && /^language-[\w+#.-]+$/.test(x.className))) x.removeAttribute('class'); });
  el.querySelectorAll('input').forEach(x => { if (x.type === 'checkbox') x.disabled = true; else x.remove(); });
};
window.renderNote = (el, body) => {
  el.innerHTML = DOMPurify.sanitize(marked.parse(body.replace(/^---\n[\s\S]*?\n---\n/, '')), {
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'dialog', 'map', 'area'],
    FORBID_ATTR: ['style', 'id', 'name'],
    ALLOW_DATA_ATTR: false
  });
  stripFakeUi(el);
  embedImages(el);
  el.querySelectorAll('img').forEach(x => { x.referrerPolicy = 'no-referrer'; x.loading = 'lazy';
    const src = x.getAttribute('src') || '', fixed = x.alt.trim() && /^https?:\/\/(img\.)?shields\.io\/?$/i.test(src) ? badgeUrl(x.alt.trim()) : imageUrl(src);
    if (fixed && fixed !== src) x.src = fixed;
    // An image that cannot load (dead or non-image URL) becomes a text badge; a surrounding link keeps working.
    x.onerror = () => {
      const badge = document.createElement('span');
      badge.className = 'img-miss';
      badge.textContent = x.alt || 'image';
      x.replaceWith(badge);
    };
  });
  embedNotes(el);
  guardLinks(el);
  el.querySelectorAll('pre code').forEach(x => window.hljs?.highlightElement(x));
};
// DD-MM-YY in the viewer's time zone; empty for a missing timestamp.
window.noteDate = ms => {
  if (!ms) return '';
  const d = new Date(ms), two = n => String(n).padStart(2, '0');
  return two(d.getDate()) + '-' + two(d.getMonth() + 1) + '-' + two(d.getFullYear() % 100);
};
