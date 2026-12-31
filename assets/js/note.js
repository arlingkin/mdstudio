// Reader page: renders the embedded Markdown through marked + DOMPurify and sends reports.
(() => {
'use strict';
const data = document.getElementById('note-data');
if (!data) return;
const { slug, body, updated } = JSON.parse(data.textContent);
const el = document.getElementById('note');
window.renderNote(el, body);
const stamp = window.noteDate(updated);
if (stamp) {
  const box = document.getElementById('note-date');
  box.querySelector('time').textContent = stamp;
  box.querySelector('time').dateTime = new Date(updated).toISOString();
  box.hidden = false;
}

const copy = document.getElementById('copy');
copy.addEventListener('click', async () => {
  const use = copy.querySelector('use'), href = use.getAttribute('href');
  try {
    await navigator.clipboard.writeText(location.origin + '/' + slug);
    use.setAttribute('href', href.replace(/#.*/, '#check'));
    setTimeout(() => use.setAttribute('href', href), 1500);
  } catch (e) { console.warn('copy failed', e.message); }
});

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
