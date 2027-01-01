// Server-side Markdown for crawlers and no-JS readers. In: untrusted note text. Out: allowlisted HTML.
// The browser re-renders with DOMPurify (md-render.js); this copy only has to be safe and readable.
const { marked } = require('../assets/vendor/marked.umd.js');

const TAGS = new Set(['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'del', 'kbd', 'sub', 'sup', 'details', 'summary', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img', 'input']);
// Either a well-formed tag or comment, or a lone "<" that gets escaped. Every "<" in the output is ours.
const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`=]+))?)*)\s*\/?>|</g;
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`=]+)))?/g;
// Literal prefixes only, so entity tricks cannot change the scheme.
const LINK = /^(https?:\/\/|mailto:|#|\/(?![\/\\]|api\/))/i;

const attrs = s => Object.fromEntries([...s.matchAll(ATTR)].map(m => [m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '']));
const q = v => v.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const rebuild = (name, a) => {
  if (name === 'a') return LINK.test(a.href || '') ? `<a href="${q(a.href)}" rel="nofollow ugc noopener">` : '<a>';
  if (name === 'img') return /^https:\/\//i.test(a.src || '') ? `<img src="${q(a.src)}" alt="${q(a.alt || '')}" loading="lazy" referrerpolicy="no-referrer">` : q(a.alt || '');
  if (name === 'input') return a.type === 'checkbox' ? `<input type="checkbox" disabled${'checked' in a ? ' checked' : ''}>` : '';
  if (name === 'code' && /^language-[\w+#.-]+$/.test(a.class || '')) return `<code class="${a.class}">`;
  if (name === 'ol' && /^\d+$/.test(a.start || '')) return `<ol start="${a.start}">`;
  if (/^(left|center|right)$/.test(a.align || '')) return `<${name} align="${a.align}">`;
  return `<${name}>`;
};

/** @param {string} md note body @returns {string} safe HTML */
const render = md => marked.parse(String(md).replace(/^---\n[\s\S]*?\n---\n/, ''))
  .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
  .replace(TOKEN, (all, close, tag, rest) => {
    if (all === '<') return '&lt;';
    const name = tag?.toLowerCase();
    if (!TAGS.has(name)) return '';
    return close ? `</${name}>` : rebuild(name, attrs(rest));
  });

module.exports = { render };
