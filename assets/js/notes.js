// /notes: sign in, create/edit/delete own notes, admin moderation. The server enforces every rule; this is UI only.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const MAX_BYTES = 50 * 1024;
const T = {
  en: { login: 'Sign in with Google', intro: 'Sign in with your email to publish Markdown notes. Anyone with the link can read them.', full: 'All 100 creator accounts are taken. Existing accounts can still sign in.', failed: 'Sign-in failed. Please try again.', title: 'Title (optional)', slug: 'Link (empty = random)', body: 'Markdown', create: 'Publish', save: 'Save changes', cancel: 'Cancel', mine: 'My notes', none: 'No notes yet.', edit: 'Edit', del: 'Delete', open: 'Open', logout: 'Sign out', confirm: 'Tap again to delete', saved: 'Saved:', reports: 'Reports', banned: 'Blocked accounts', block: 'Block owner', unblock: 'Unblock', dismiss: 'Dismiss', done: 'Done.',
    e_taken: 'That link is already in use.', e_slug: 'Invalid or reserved link (3–40 of a-z, 0-9, -).', e_limit: 'You reached 20 notes.', e_big: 'Note is larger than 50 KB.', e_empty: 'The note is empty.', e_rate: 'Too many attempts. Wait a while.', e_blocked: 'This account is blocked.', e_forbidden: 'Not allowed.', e_full: 'No creator slot left for this account.', e_missing: 'Note not found.', e_login: 'Please sign in again.', e_fail: 'Something went wrong. Try again.' },
  id: { login: 'Masuk dengan Google', intro: 'Masuk dengan email untuk menerbitkan catatan Markdown. Siapa pun yang punya link bisa membacanya.', full: 'Kuota 100 akun pembuat sudah penuh. Akun lama tetap bisa masuk.', failed: 'Gagal masuk. Coba lagi.', title: 'Judul (opsional)', slug: 'Link (kosong = acak)', body: 'Markdown', create: 'Terbitkan', save: 'Simpan perubahan', cancel: 'Batal', mine: 'Catatan saya', none: 'Belum ada catatan.', edit: 'Edit', del: 'Hapus', open: 'Buka', logout: 'Keluar', confirm: 'Ketuk lagi untuk menghapus', saved: 'Tersimpan:', reports: 'Laporan', banned: 'Akun diblokir', block: 'Blokir pemilik', unblock: 'Buka blokir', dismiss: 'Abaikan', done: 'Selesai.',
    e_taken: 'Link itu sudah terpakai.', e_slug: 'Link tidak valid atau dicadangkan (3–40 huruf a-z, 0-9, -).', e_limit: 'Sudah mencapai 20 catatan.', e_big: 'Catatan lebih dari 50 KB.', e_empty: 'Catatan masih kosong.', e_rate: 'Terlalu sering. Tunggu sebentar.', e_blocked: 'Akun ini diblokir.', e_forbidden: 'Tidak diizinkan.', e_full: 'Tidak ada slot pembuat untuk akun ini.', e_missing: 'Catatan tidak ditemukan.', e_login: 'Silakan masuk lagi.', e_fail: 'Terjadi kesalahan. Coba lagi.' }
};
const t = k => T[document.documentElement.lang === 'id' ? 'id' : 'en'][k];
let editing = null, data = null, status = null;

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
const button = (label, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = t(label); b.addEventListener('click', () => onClick(b)); return b; };
const confirmed = fn => b => { if (b.dataset.sure) return fn(); b.dataset.sure = '1'; b.textContent = t('confirm'); };
const row = (slug, label, buttons) => {
  const li = document.createElement('li'), a = document.createElement('a'), box = document.createElement('span');
  a.href = '/' + slug; a.textContent = label; box.className = 'note-btns'; box.append(...buttons); li.append(a, box);
  return li;
};
const reset = () => { editing = null; $('form').reset(); $('slug').disabled = false; size(); labels(); };

const remove = async slug => { const r = await api('delete', { slug }); say(r.error ? 'e_' + r.error : 'done'); if (!r.error && editing === slug) reset(); await load(); };
const edit = async slug => {
  const r = await api('get', { slug });
  if (r.error) return say('e_' + r.error);
  editing = slug; $('title').value = r.title || ''; $('slug').value = slug; $('slug').disabled = true; $('body').value = r.body; size(); labels(); $('form').scrollIntoView();
};
const moderate = async (action, extra) => { const r = await api(action, extra); say(r.error ? 'e_' + r.error : 'done'); await load(); };

const labels = () => {
  document.querySelectorAll('[data-k]').forEach(x => { x.textContent = t(x.dataset.k); });
  $('title').placeholder = t('title'); $('slug').placeholder = t('slug'); $('body').placeholder = t('body');
  $('submit').textContent = t(editing ? 'save' : 'create');
  $('cancel').hidden = !editing;
  paintStatus();
};
const paint = () => {
  labels();
  if (!data) return;
  $('count').textContent = data.notes.length + ' / ' + data.max;
  $('list').replaceChildren(...data.notes.map(x => row(x.slug, x.title || x.slug, [button('edit', () => edit(x.slug)), button('del', confirmed(() => remove(x.slug)))])));
  $('none').hidden = data.notes.length > 0;
  $('admin').hidden = !data.admin;
  if (!data.admin) return;
  $('reports').replaceChildren(...data.reports.map(x => row(x.slug, '/' + x.slug + ' (' + x.count + ')', [
    button('del', confirmed(() => remove(x.slug))), button('block', confirmed(() => moderate('block', { slug: x.slug }))), button('dismiss', () => moderate('dismiss', { slug: x.slug }))])));
  $('banned').replaceChildren(...data.banned.map(id => { const li = document.createElement('li'), s = document.createElement('code'); s.textContent = id.slice(0, 12); li.append(s, button('unblock', () => moderate('unblock', { id }))); return li; }));
};
const load = async () => {
  const r = await api('list');
  const signedOut = r.status === 401;
  $('out').hidden = !signedOut;
  $('in').hidden = !!r.error;
  if (r.error) { data = null; if (!signedOut) say('e_' + r.error); return; }
  data = { ...r, reports: [], banned: [] };
  if (r.admin) { const ad = await api('admin'); if (!ad.error) Object.assign(data, ad); }
  if (r.blocked) say('e_blocked');
  paint();
};

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  $('submit').disabled = true;
  const note = { title: $('title').value, body: $('body').value, slug: $('slug').value.trim().toLowerCase() };
  const r = new TextEncoder().encode(note.body).length > MAX_BYTES ? { error: 'big' } : await api(editing ? 'update' : 'create', note);
  $('submit').disabled = false;
  if (r.error) return say('e_' + r.error);
  reset(); say('saved', r.slug); await load();
});
$('body').addEventListener('input', size);
$('cancel').addEventListener('click', reset);
$('logout').addEventListener('click', async () => { await api('logout'); location.replace('/notes'); });
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['lang'] });
const flag = new URLSearchParams(location.search).get('login');
if (flag) { say(flag === 'full' ? 'full' : 'failed'); history.replaceState(null, '', '/notes'); }
labels(); size(); load();
})();
