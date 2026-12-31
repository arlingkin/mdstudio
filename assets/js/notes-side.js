// Sidebar "Notes" section: foldable previews of your published notes. Reads /api/notes; fetches only while open.
(() => {
'use strict';
const wrap = document.getElementById('nwrap'), fold = document.getElementById('n-fold'), box = document.getElementById('n-box');
if (!wrap) return;
const T = {
  en: { fold: 'Show / hide Notes', open: 'Manage notes', refresh: 'Refresh', load: 'Loading…', none: 'No notes yet.', out: 'Sign in to see your notes', fail: 'Could not load notes.', copy: 'Copy link', copied: 'Copied' },
  id: { fold: 'Tampilkan / sembunyikan Notes', open: 'Kelola catatan', refresh: 'Muat ulang', load: 'Memuat…', none: 'Belum ada catatan.', out: 'Masuk untuk melihat catatanmu', fail: 'Catatan gagal dimuat.', copy: 'Salin link', copied: 'Tersalin' }
};
const t = k => T[document.documentElement.lang === 'id' ? 'id' : 'en'][k];
let state = 'load', notes = [], busy = false;
const el = (tag, cls, text) => { const x = document.createElement(tag); x.className = cls; if (text) x.textContent = text; return x; };
const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + name); s.append(u); return s; };
const plain = md => md.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^#{1,6}\s.*$/m, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]+/g, '').replace(/<[^>]*>|[#>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

const card = n => {
  const li = el('li', 'n-card'), main = el('a', 'n-main'), row = el('div', 'n-link'), url = el('a', '', '/' + n.slug), copy = el('button', 'n-copy');
  main.href = url.href = '/' + n.slug;
  main.target = url.target = '_blank';
  main.rel = url.rel = 'noopener';
  main.append(el('strong', '', n.title || n.slug), el('span', '', plain(n.excerpt || '')));
  copy.type = 'button'; copy.title = t('copy'); copy.setAttribute('aria-label', t('copy'));
  copy.append(icon('link'));
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.origin + '/' + n.slug); copy.replaceChildren(t('copied')); setTimeout(() => copy.replaceChildren(icon('link')), 1500); }
    catch (e) { console.warn('copy failed', e.message); }
  });
  row.append(url, copy);
  li.append(main, row);
  return li;
};
const paint = () => {
  fold.title = t('fold'); fold.setAttribute('aria-label', t('fold'));
  const list = el('ul', 'n-list');
  list.append(...(state === 'ok' ? notes.map(card) : []));
  const msg = state === 'ok' ? (notes.length ? '' : t('none')) : t(state);
  const go = el('a', 'btn n-go');
  go.href = '/notes'; go.append(icon('files'), el('span', '', t('open')));
  const again = el('button', 'btn n-again');
  again.type = 'button'; again.title = t('refresh'); again.setAttribute('aria-label', t('refresh'));
  again.append(icon('refresh-cw')); again.addEventListener('click', load);
  const actions = el('div', 'n-actions');
  actions.append(go, again);
  box.replaceChildren(...(msg ? [el('p', 'dx-empty', msg)] : []), list, actions);
};
async function load() {
  if (busy) return;
  busy = true; state = 'load'; paint();
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: '{"action":"list"}', signal: AbortSignal.timeout(10000) });
    if (r.ok) { notes = (await r.json()).notes; state = 'ok'; } else state = r.status === 401 ? 'out' : 'fail';
  } catch (e) { console.warn('notes list failed', e.message); state = 'fail'; }
  busy = false; paint();
}
const setOpen = open => {
  wrap.classList.toggle('fold', !open);
  fold.setAttribute('aria-expanded', String(open));
  try { localStorage.setItem('mdstudio-nopen', open ? '1' : '0'); } catch {}
  if (open) load();
};
fold.addEventListener('click', () => setOpen(wrap.classList.contains('fold')));
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['lang'] });
paint();
let saved = false;
try { saved = localStorage.getItem('mdstudio-nopen') === '1'; } catch {}
if (saved) setOpen(true);
})();
