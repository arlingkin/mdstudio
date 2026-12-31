// Sidebar "Notes" section: foldable previews of your published notes. Reads /api/notes; fetches only while open.
(() => {
'use strict';
const wrap = document.getElementById('nwrap'), fold = document.getElementById('n-fold'), box = document.getElementById('n-box');
if (!wrap) return;
const T = {
  en: { fold: 'Show / hide Notes', open: 'Manage notes', refresh: 'Refresh', load: 'Loading…', none: 'No notes yet.', out: 'Sign in to see your notes', fail: 'Could not load notes.', copy: 'Copy link', copied: 'Copied', close: 'Close' },
  id: { fold: 'Tampilkan / sembunyikan Notes', open: 'Kelola catatan', refresh: 'Muat ulang', load: 'Memuat…', none: 'Belum ada catatan.', out: 'Masuk untuk melihat catatanmu', fail: 'Catatan gagal dimuat.', copy: 'Salin link', copied: 'Tersalin', close: 'Tutup' }
};
const t = k => T[document.documentElement.lang === 'id' ? 'id' : 'en'][k];
let state = 'load', notes = [], busy = false;
const mail = document.getElementById('n-mail');
// Shown in the header whether the section is folded or not.
const account = email => { mail.textContent = mail.title = email || ''; mail.hidden = !email; };
const MOTION_MS = 230, EASE = 'cubic-bezier(.22,.61,.36,1)', still = window.matchMedia('(prefers-reduced-motion: reduce)');
let sliding;
// Animates the Notes box from its old height to whatever `change` produces (0 when `to` is given).
const slide = (change, to, done) => {
  const from = box.offsetHeight;
  sliding?.cancel();
  change();
  const end = to ?? box.offsetHeight;
  if (still.matches || from === end) { done?.(); return; }
  box.style.overflow = 'hidden';
  sliding = box.animate([{ height: from + 'px' }, { height: end + 'px' }], { duration: MOTION_MS, easing: EASE });
  sliding.onfinish = () => { box.style.overflow = ''; done?.(); };
};
const el = (tag, cls, text) => { const x = document.createElement(tag); x.className = cls; if (text) x.textContent = text; return x; };
const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + name); s.append(u); return s; };
const plain = md => md.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^#{1,6}\s.*$/m, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]+/g, '').replace(/<[^>]*>|[#>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

// Light preview of one note. The list only holds an excerpt, so the full body is fetched on open.
let viewer, opened = 0;
const build = () => {
  const d = el('dialog', 'n-view'), head = el('header', 'n-view-h'), title = el('h2', ''), url = el('a', 'n-view-url'), x = el('button', 'btn'), body = el('div', 'md n-view-b');
  x.type = 'button'; x.append(icon('x')); // Play the exit animation before the dialog leaves; Escape and backdrop clicks take the same path.
  let closing = 0;
  const close = () => {
    if (still.matches) { d.close(); return; }
    if (closing) return;
    d.classList.add('closing');
    closing = setTimeout(() => { closing = 0; d.close(); d.classList.remove('closing'); }, MOTION_MS);
  };
  x.addEventListener('click', close);
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  url.target = '_blank'; url.rel = 'noopener';
  const names = el('div', ''); names.append(title, url);
  head.append(names, x); d.append(head, body);
  d.addEventListener('click', e => { if (e.target === d) close(); });
  d.addEventListener('close', () => { opened++; body.replaceChildren(); });
  document.body.append(d);
  return { d, title, url, x, body };
};
async function show(n) {
  viewer ||= build();
  const { d, title, url, x, body } = viewer, mine = ++opened;
  title.textContent = n.title || n.slug;
  url.href = '/' + n.slug; url.textContent = '/' + n.slug;
  x.setAttribute('aria-label', t('close'));
  body.replaceChildren(el('p', 'dx-empty n-loading', t('load')));
  d.showModal();
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: JSON.stringify({ action: 'get', slug: n.slug }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(r.status === 401 ? 'out' : 'status ' + r.status);
    const note = await r.json();
    if (mine !== opened) return; // closed or another note opened meanwhile
    window.renderNote(body, note.body);
    // Keep the editor open: links inside the preview leave in a new tab.
    body.querySelectorAll('a[href]').forEach(a => { a.target = '_blank'; });
    if (!still.matches) body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION_MS, easing: EASE });
  } catch (e) {
    console.warn('note preview failed', e.message);
    if (mine === opened) body.replaceChildren(el('p', 'dx-empty', t(e.message === 'out' ? 'out' : 'fail')));
  }
}

const card = n => {
  const li = el('li', 'n-card'), main = el('button', 'n-main'), row = el('div', 'n-link'), url = el('a', '', '/' + n.slug), copy = el('button', 'n-copy');
  url.href = '/' + n.slug;
  url.target = '_blank';
  url.rel = 'noopener';
  main.type = 'button';
  // The whole card surface opens the preview; the /slug link and copy button keep their own action.
  li.addEventListener('click', e => { if (!e.target.closest('a, .n-copy')) show(n); });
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
  const note = msg ? [el('p', state === 'load' ? 'dx-empty n-loading' : 'dx-empty', msg)] : [];
  slide(() => box.replaceChildren(...note, list, actions));
};
async function load() {
  if (busy) return;
  busy = true; state = 'load'; paint();
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: '{"action":"list"}', signal: AbortSignal.timeout(10000) });
    if (r.ok) { const j = await r.json(); notes = j.notes; account(j.email); state = 'ok'; }
    else { state = r.status === 401 ? 'out' : 'fail'; if (state === 'out') account(''); }
  } catch (e) { console.warn('notes list failed', e.message); state = 'fail'; }
  busy = false; paint();
}
// Folded on startup: fetch only the address, not the note list.
async function who() {
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: '{"action":"me"}', signal: AbortSignal.timeout(10000) });
    if (r.ok) account((await r.json()).email);
  } catch (e) { console.warn('notes account failed', e.message); }
}
const setOpen = open => {
  fold.setAttribute('aria-expanded', String(open));
  try { localStorage.setItem('mdstudio-nopen', open ? '1' : '0'); } catch {}
  if (open) { slide(() => wrap.classList.remove('fold')); load(); }
  else slide(() => {}, 0, () => wrap.classList.add('fold'));
};
fold.addEventListener('click', () => setOpen(fold.getAttribute('aria-expanded') !== 'true'));
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['lang'] });
paint();
let saved = false;
try { saved = localStorage.getItem('mdstudio-nopen') === '1'; } catch {}
if (saved) setOpen(true); else who();
})();
