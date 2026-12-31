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
window.renderNote = (el, body) => {
  el.innerHTML = DOMPurify.sanitize(marked.parse(body.replace(/^---\n[\s\S]*?\n---\n/, '')), {
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'id', 'name'],
    ALLOW_DATA_ATTR: false
  });
  el.querySelectorAll('a[href]').forEach(x => { x.rel = 'noopener noreferrer nofollow ugc'; });
  el.querySelectorAll('img').forEach(x => { x.referrerPolicy = 'no-referrer'; x.loading = 'lazy';
    if (x.alt.trim() && /^https?:\/\/(img\.)?shields\.io\/?$/i.test(x.getAttribute('src') || '')) x.src = badgeUrl(x.alt.trim());
    // An image that cannot load (dead or non-image URL) becomes a text badge; a surrounding link keeps working.
    x.onerror = () => {
      const badge = document.createElement('span');
      badge.className = 'img-miss';
      badge.textContent = x.alt || 'image';
      x.replaceWith(badge);
    };
  });
  el.querySelectorAll('pre code').forEach(x => window.hljs?.highlightElement(x));
};
// DD-MM-YY in the viewer's time zone; empty for a missing timestamp.
window.noteDate = ms => {
  if (!ms) return '';
  const d = new Date(ms), two = n => String(n).padStart(2, '0');
  return two(d.getDate()) + '-' + two(d.getMonth() + 1) + '-' + two(d.getFullYear() % 100);
};
