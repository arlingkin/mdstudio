// /notes: sign in, create/edit/delete own notes. The admin dashboard lives in notes-admin.js (loaded first).
// The server enforces every rule; this is UI only.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const MAX_BYTES = 50 * 1024;
const T = {
  en: { login: 'Sign in with Google', intro: 'Sign in with your email to publish Markdown notes. Anyone with the link can read them.', failed: 'Sign-in failed. Please try again.', title: 'Title (optional)', slug: 'Link (empty = random)', body: 'Markdown', create: 'Publish, shown in search engines', createH: 'Publish without indexing', save: 'Save, shown in search engines', saveH: 'Save without indexing', mIndex: 'in search engines', mHidden: 'link only, no index', cancel: 'Cancel', mine: 'My notes', none: 'No notes yet.', edit: 'Edit', del: 'Delete', open: 'Open', copy: 'Copy link', preview: 'Preview', bold: 'Bold', italic: 'Italic', heading: 'Heading', quote: 'Quote', ul: 'Bullet list', ol: 'Numbered list', task: 'Task list', code: 'Code', link: 'Link', image: 'Image', table: 'Table', logout: 'Sign out', confirm: 'Tap again to delete', saved: 'Saved:', done: 'Done.', down: 'Taken down',
    e_taken: 'That link is already in use.', e_slug: 'Invalid or reserved link (3–40 of a-z, 0-9, -).', e_limit: 'You reached 20 notes.', e_big: 'Note is larger than 50 KB.', e_empty: 'The note is empty.', e_rate: 'Too many attempts. Wait a while.', e_blocked: 'This account is blocked.', e_forbidden: 'Not allowed.', e_missing: 'Note not found.', e_login: 'Please sign in again.', e_fail: 'Something went wrong. Try again.' },
  id: { login: 'Masuk dengan Google', intro: 'Masuk dengan email untuk menerbitkan catatan Markdown. Siapa pun yang punya link bisa membacanya.', failed: 'Gagal masuk. Coba lagi.', title: 'Judul (opsional)', slug: 'Link (kosong = acak)', body: 'Markdown', create: 'Terbitkan, tampil di mesin pencari', createH: 'Terbitkan tanpa indeks', save: 'Simpan, tampil di mesin pencari', saveH: 'Simpan tanpa indeks', mIndex: 'masuk mesin pencari', mHidden: 'hanya link, tanpa indeks', cancel: 'Batal', mine: 'Catatan saya', none: 'Belum ada catatan.', edit: 'Edit', del: 'Hapus', open: 'Buka', copy: 'Salin link', preview: 'Pratinjau', bold: 'Tebal', italic: 'Miring', heading: 'Judul', quote: 'Kutipan', ul: 'Daftar', ol: 'Daftar bernomor', task: 'Daftar tugas', code: 'Kode', link: 'Link', image: 'Gambar', table: 'Tabel', logout: 'Keluar', confirm: 'Ketuk lagi untuk menghapus', saved: 'Tersimpan:', done: 'Selesai.', down: 'Diturunkan',
    e_taken: 'Link itu sudah terpakai.', e_slug: 'Link tidak valid atau dicadangkan (3–40 huruf a-z, 0-9, -).', e_limit: 'Sudah mencapai 20 catatan.', e_big: 'Catatan lebih dari 50 KB.', e_empty: 'Catatan masih kosong.', e_rate: 'Terlalu sering. Tunggu sebentar.', e_blocked: 'Akun ini diblokir.', e_forbidden: 'Tidak diizinkan.', e_missing: 'Catatan tidak ditemukan.', e_login: 'Silakan masuk lagi.', e_fail: 'Terjadi kesalahan. Coba lagi.' }
};
const t = k => T[document.documentElement.lang === 'id' ? 'id' : 'en'][k];
let editing = null, editingHidden = false, data = null, status = null;

const api = async (action, extra) => {
  try {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'mdstudio' }, body: JSON.stringify({ action, ...extra }), signal: AbortSignal.timeout(15000) });
    const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || 'fail', status: r.status };
  } catch (e) { console.warn('notes request failed', action, e.message); return { error: 'fail' }; }
};
const say = (key, slug) => { status = { key, slug }; paintStatus(); };
const paintStatus = () => {
  const out = $('msg');
  out.textContent = status ? t(status.key) || t('e_fail') : '';
  if (status?.slug) { const a = document.createElement('a'); a.href = '/' + status.slug; a.textContent = ' ' + location.host + '/' + status.slug; out.append(a); }
};
const size = () => {
  const n = new TextEncoder().encode($('body').value).length;
  $('size').textContent = (n / 1024).toFixed(1) + ' / 50 KB';
  $('size').classList.toggle('over', n > MAX_BYTES);
};
const NS = 'http://www.w3.org/2000/svg';
const icon = name => { const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + name); s.append(u); return s; };
const tip = (el, text) => { el.title = text; el.setAttribute('aria-label', text); };
const button = (name, label, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ib'; b.append(icon(name)); tip(b, t(label)); b.addEventListener('click', () => onClick(b)); return b; };
// Two-tap guard: the first tap turns the icon into a red check.
const confirmed = fn => b => { if (b.dataset.sure) return fn(); b.dataset.sure = '1'; b.classList.add('danger'); b.replaceChildren(icon('check')); tip(b, t('confirm')); say('confirm'); };
const copyLink = slug => async b => {
  try { await navigator.clipboard.writeText(location.origin + '/' + slug); b.replaceChildren(icon('check')); setTimeout(() => b.replaceChildren(icon('link')), 1500); }
  catch (e) { console.warn('copy failed', e.message); say('e_fail'); }
};
const buttons = list => { const box = document.createElement('span'); box.className = 'note-btns'; box.append(...list); return box; };
const plain = md => md.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^#{1,6}\s.*$/m, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>|[#>|*_`~]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
const card = n => {
  const li = document.createElement('li'), main = document.createElement('a'), title = document.createElement('strong'), text = document.createElement('p'), foot = document.createElement('div'), meta = document.createElement('small');
  li.className = 'note-card'; main.href = '/' + n.slug;
  title.textContent = n.title || n.slug; text.textContent = plain(n.excerpt || '');
  const date = window.noteDate(n.updated);
  meta.textContent = '/' + n.slug + (date ? ', ' + date : '');
  if (n.hidden) { meta.append(' ', icon('eye-off')); meta.title = t('mHidden'); }
  main.append(title, text, meta);
  if (n.taken) {
    const down = document.createElement('small');
    down.className = 'note-down'; down.textContent = t('down') + (n.reason ? ': ' + n.reason : '');
    main.append(down);
  }
  const open = document.createElement('a');
  open.className = 'btn ib'; open.href = '/' + n.slug; open.target = '_blank'; open.rel = 'noopener'; open.append(icon('eye')); tip(open, t('open'));
  foot.className = 'note-foot';
  foot.append(buttons([open, button('link', 'copy', copyLink(n.slug)), button('pencil', 'edit', () => edit(n.slug))]), button('trash-2', 'del', confirmed(() => remove(n.slug))));
  li.append(main, foot);
  return li;
};

const preview = on => {
  $('preview').hidden = !on; $('body').hidden = on;
  $('preview-btn').setAttribute('aria-pressed', String(on));
  document.querySelectorAll('[data-md]').forEach(b => { b.disabled = on; });
  if (on) window.renderNote($('preview'), $('body').value);
};
// Toolbar: [before, after] wraps the selection; a single string prefixes every selected line.
const MD = { bold: ['**', '**'], italic: ['*', '*'], code: ['`', '`'], link: ['[', '](https://)'], image: ['![', '](https://)'], heading: '## ', quote: '> ', ul: '- ', ol: '1. ', task: '- [ ] ', table: ['\n| A | B |\n| --- | --- |\n| ', ' |  |\n'] };
const format = kind => {
  const el = $('body'), mark = MD[kind];
  let from = el.selectionStart, to = el.selectionEnd;
  if (typeof mark === 'string') {
    from = el.value.lastIndexOf('\n', from - 1) + 1;
    el.setRangeText(el.value.slice(from, to).split('\n').map(l => mark + l).join('\n'), from, to, 'end');
  } else {
    el.setRangeText(mark[0] + el.value.slice(from, to) + mark[1], from, to, 'end');
    el.setSelectionRange(from + mark[0].length, to + mark[0].length);
  }
  el.focus(); size();
};
const reset = () => { editing = null; editingHidden = false; $('form').reset(); $('slug').disabled = false; preview(false); size(); labels(); };

const remove = async slug => { const r = await api('delete', { slug }); say(r.error ? 'e_' + r.error : 'done'); if (!r.error && editing === slug) reset(); await load(); };
const edit = async slug => {
  const r = await api('get', { slug });
  if (r.error) return say('e_' + r.error);
  editing = slug; editingHidden = !!r.hidden; $('title').value = r.title || ''; $('slug').value = slug; $('slug').disabled = true; $('body').value = r.body; preview(false); size(); labels(); $('form').scrollIntoView();
};

const labels = () => {
  document.querySelectorAll('[data-k]').forEach(x => { x.textContent = t(x.dataset.k); });
  $('title').placeholder = t('title'); $('slug').placeholder = t('slug'); $('body').placeholder = t('body');
  $('title').ariaLabel = t('title'); $('slug').ariaLabel = t('slug'); $('body').ariaLabel = t('body');
  document.querySelectorAll('[data-tip]').forEach(x => tip(x, t(x.dataset.tip)));
  tip($('submit'), t(editing ? 'save' : 'create'));
  tip($('submit-hidden'), t(editing ? 'saveH' : 'createH'));
  // The highlighted button is the note's current mode.
  $('submit').classList.toggle('primary', !editingHidden);
  $('submit-hidden').classList.toggle('primary', editingHidden);
  $('cancel').hidden = !editing;
  paintStatus();
};
const paint = () => {
  labels();
  if (!data) return;
  $('count').textContent = data.notes.length + ' / ' + data.max;
  $('list').replaceChildren(...data.notes.map(card));
  $('none').hidden = data.notes.length > 0;
  window.notesAdmin.paint();
};
const load = async () => {
  const r = await api('list');
  const signedOut = r.status === 401;
  $('out').hidden = !signedOut;
  $('in').hidden = !!r.error;
  if (r.error) { data = null; if (!signedOut) say('e_' + r.error); return; }
  data = r;
  if (r.blocked) say('e_blocked');
  paint();
  window.notesAdmin.show(r.admin, { api, icon, tip, reload: load });
};

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const send = [$('submit'), $('submit-hidden')];
  send.forEach(b => { b.disabled = true; });
  const note = { title: $('title').value, body: $('body').value, slug: $('slug').value.trim().toLowerCase(), hidden: e.submitter?.dataset.mode === 'noindex' };
  const r = new TextEncoder().encode(note.body).length > MAX_BYTES ? { error: 'big' } : await api(editing ? 'update' : 'create', note);
  send.forEach(b => { b.disabled = false; });
  if (r.error) return say('e_' + r.error);
  reset(); say('saved', r.slug); await load();
});
$('body').addEventListener('input', size);
$('preview-btn').addEventListener('click', () => preview($('preview').hidden));
document.querySelectorAll('[data-md]').forEach(b => b.addEventListener('click', () => format(b.dataset.md)));
for (const id of ['submit', 'submit-hidden']) $(id).addEventListener('click', () => preview(false));
// Enter in a one-line field would press the first button and silently pick "indexed".
for (const id of ['title', 'slug']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
$('cancel').addEventListener('click', reset);
$('logout').addEventListener('click', async () => { await api('logout'); location.replace('/notes'); });
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['lang'] });
const flag = new URLSearchParams(location.search).get('login');
if (flag) { say('failed'); history.replaceState(null, '', '/notes'); }
labels(); size(); load();
})();
