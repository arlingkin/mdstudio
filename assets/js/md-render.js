// Safe Markdown rendering shared by the public note page and the /notes preview.
// Needs marked, DOMPurify and (optionally) hljs loaded first. Input is untrusted text.
window.renderNote = (el, body) => {
  el.innerHTML = DOMPurify.sanitize(marked.parse(body.replace(/^---\n[\s\S]*?\n---\n/, '')), {
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'id', 'name'],
    ALLOW_DATA_ATTR: false
  });
  el.querySelectorAll('a[href]').forEach(x => { x.rel = 'noopener noreferrer nofollow ugc'; });
  el.querySelectorAll('img').forEach(x => { x.referrerPolicy = 'no-referrer'; x.loading = 'lazy';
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
