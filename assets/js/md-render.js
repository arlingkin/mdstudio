// Safe Markdown rendering shared by the public note page and the /notes preview.
// Needs marked, DOMPurify and (optionally) hljs loaded first. Input is untrusted text.
window.renderNote = (el, body) => {
  el.innerHTML = DOMPurify.sanitize(marked.parse(body.replace(/^---\n[\s\S]*?\n---\n/, '')), {
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'id', 'name'],
    ALLOW_DATA_ATTR: false
  });
  el.querySelectorAll('a[href]').forEach(x => { x.rel = 'noopener noreferrer nofollow ugc'; });
  el.querySelectorAll('img').forEach(x => { x.referrerPolicy = 'no-referrer'; x.loading = 'lazy'; });
  el.querySelectorAll('pre code').forEach(x => window.hljs?.highlightElement(x));
};
