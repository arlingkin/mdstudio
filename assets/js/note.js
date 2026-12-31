// Reader page: renders the embedded Markdown through marked + DOMPurify and sends reports.
(() => {
'use strict';
const data = document.getElementById('note-data');
if (!data) return;
const { slug, body } = JSON.parse(data.textContent);
const el = document.getElementById('note');
el.innerHTML = DOMPurify.sanitize(marked.parse(body.replace(/^---\n[\s\S]*?\n---\n/, '')), {
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
  FORBID_ATTR: ['style', 'id', 'name'],
  ALLOW_DATA_ATTR: false
});
el.querySelectorAll('a[href]').forEach(x => { x.rel = 'noopener noreferrer nofollow ugc'; });
el.querySelectorAll('img').forEach(x => { x.referrerPolicy = 'no-referrer'; x.loading = 'lazy'; });
el.querySelectorAll('pre code').forEach(x => window.hljs?.highlightElement(x));

const btn = document.getElementById('report'), out = document.getElementById('report-msg');
const MSG = {
  ok: ['Thanks, the report was sent.', 'Terima kasih, laporan terkirim.'],
  rate: ['Too many reports. Try again later.', 'Terlalu banyak laporan. Coba lagi nanti.'],
  fail: ['Could not send the report.', 'Laporan gagal dikirim.']
};
btn.addEventListener('click', async () => {
  btn.disabled = true;
  let key = 'fail';
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: JSON.stringify({ action: 'report', slug }), signal: AbortSignal.timeout(10000) });
    key = r.ok ? 'ok' : r.status === 429 ? 'rate' : 'fail';
  } catch (e) { console.warn('report failed', e.message); }
  out.textContent = MSG[key][document.documentElement.lang === 'id' ? 1 : 0];
  btn.disabled = key === 'ok';
});
})();
