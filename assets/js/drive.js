// Full Drive manager for /drive. Uses the session cookie via /api/auth/token.
'use strict';
const $ = s => document.querySelector(s);
const G = 'https://www.googleapis.com/drive/v3', FOLDER = 'application/vnd.google-apps.folder';
const ls = (k, d) => { try { return localStorage.getItem('mdstudio-' + k) || d; } catch { return d; } };
const EN = ls('lang', /^id/i.test(navigator.language) ? 'id' : 'en') !== 'id';
const T = {
  mine:['Drive saya','My Drive'], trash:['Sampah','Trash'], upload:['Unggah','Upload'], newfolder:['Folder baru','New folder'], byname:['Nama','Name'], bydate:['Terbaru','Newest'], bysize:['Ukuran','Size'],
  all:['Pilih semua','Select all'], login:['Masuk dengan Google','Sign in with Google'], back:['← Kembali','← Back'], moveto:['Pindahkan ke','Move to'], movehere:['Pindah ke sini','Move here'], cancel:['Batal','Cancel'],
  rename:['Ubah nama','Rename'], move:['Pindah','Move'], del:['Ke sampah','Trash'], restore:['Pulihkan','Restore'], purge:['Hapus permanen','Delete forever'], search:['Cari di folder ini','Search this folder'],
  empty:['Kosong','Empty'], loading:['Memuat…','Loading…'], name:['Nama','Name'], fail:['Gagal: ','Failed: '], used:[' terpakai',' used'], free:[' tersedia dari ',' free of '], unlimited:['Tanpa batas','Unlimited'],
  folders:['Folder','Folders'], files:['Berkas','Files'], none:['Batal pilih','Deselect'], askdel:['Pindahkan {n} item ke sampah?','Move {n} items to trash?'], askpurge:['Hapus {n} item SELAMANYA? Tidak bisa dibatalkan.','Delete {n} items FOREVER? This cannot be undone.'], uploading:['Mengunggah ','Uploading '],
};
const t = k => T[k][EN ? 1 : 0];
const root = () => ({ id: 'root', name: t('mine') });
let view = 'drive', stack = [root()], items = [], sel = new Set(), tok, seq = 0, dstack, moving = [];

async function token() {
  if (tok && tok.exp > Date.now() + 30000) return tok.value;
  const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'X-Requested-With': 'mdstudio' } });
  if (r.status === 401) { $('#login').hidden = false; throw new Error('login'); }
  if (!r.ok) throw new Error('auth ' + r.status);
  const j = await r.json();
  tok = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tok.value;
}
async function api(url, o = {}) {
  const r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + await token() }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('Drive ' + r.status);
  return r;
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const note = s => { $('#note').textContent = s; };
const fail = e => note(t('fail') + e.message);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const icon = n => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use');
  s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + n);
  s.append(u); return s;
};
// [icon, colour class] by mime type or extension.
const kind = x => x.mimeType === FOLDER ? ['folder', 'k-dir'] : /^image\//.test(x.mimeType) ? ['image', 'k-img']
  : /\.(md|markdown|mdx|txt)$/i.test(x.name) ? ['file-text', 'k-txt'] : /\.(js|ts|py|html|css|json|sh|yml)$/i.test(x.name) ? ['file-code', 'k-code'] : ['files', 'k-etc'];
const fileCount = n => n ? `${n > 99 ? '99+' : n} ${EN && n > 1 ? 'files' : 'file'}` : '';
const size = n => { const u = ['B','KB','MB','GB','TB']; let i = 0; n = +n || 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; };

async function list(q) {
  const out = []; let page = '';
  do {
    const p = new URLSearchParams({ q, pageSize: 200, pageToken: page, fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,webViewLink,explicitlyTrashed)' });
    const j = await (await api(`${G}/files?${p}`)).json();
    out.push(...j.files); page = j.nextPageToken || '';
  } while (page && out.length < 2000);
  return out;
}
// Direct files per folder; a count cut off by the page limit shows as "99+".
async function countFiles(ids) {
  const n = new Map();
  for (let i = 0; i < ids.length; i += 40) {
    const batch = ids.slice(i, i + 40), q = `(${batch.map(id => `'${id}' in parents`).join(' or ')}) and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
    let page = '', left = 5;
    do {
      const p = new URLSearchParams({ q, pageSize: 1000, pageToken: page, fields: 'nextPageToken,files(parents)' });
      const j = await (await api(`${G}/files?${p}`)).json();
      for (const f of j.files || []) for (const id of f.parents || []) n.set(id, (n.get(id) || 0) + 1);
      page = j.nextPageToken || '';
    } while (page && --left);
    if (page) batch.forEach(id => n.set(id, 100));
  }
  return n;
}
const inside = id => `'${id}' in parents and trashed=false`;
// authuser makes Google open the same account that is signed in here.
function showAccount(email) {
  $('#email').textContent = email || '';
  if (email) $('#gdrive').href = 'https://drive.google.com/drive/my-drive?' + new URLSearchParams({ authuser: email });
}
async function quota() {
  const a = (await (await api(G + '/about?fields=user(emailAddress),storageQuota')).json());
  showAccount(a.user?.emailAddress);
  const q = a.storageQuota;
  $('#used').textContent = size(q.usage) + t('used');
  $('#meter').value = q.limit ? q.usage / q.limit : 0;
  $('#quota').textContent = (q.limit ? size(Math.max(0, q.limit - q.usage)) + t('free') + size(q.limit) : t('unlimited')) + ` · ${t('trash')} ${size(q.usageInDriveTrash)}`;
}
async function load() {
  const n = ++seq;
  sel.clear(); items = []; draw(); note('');
  $('#list').replaceChildren(...Array.from({ length: 6 }, () => el('li', '', 'skel')));
  try {
    const r = view === 'trash' ? (await list('trashed=true')).filter(x => x.explicitlyTrashed) : await list(inside(stack.at(-1).id));
    if (n !== seq) return;
    items = r; note(r.length ? '' : t('empty')); draw();
    animate();
    if (view === 'drive') countFiles(r.filter(x => x.mimeType === FOLDER).map(x => x.id)).then(c => {
      if (n !== seq) return;
      r.forEach(x => { x.count = c.get(x.id); });
      $('#list').classList.remove('enter'); draw();
    }).catch(() => {});
  } catch (e) { if (n === seq) fail(e); }
}
const busy = on => document.body.classList.toggle('busy', on);
const refresh = () => Promise.all([load(), quota().catch(fail)]);
function crumbs(box, st, go) {
  box.replaceChildren(...st.map((s, i) => { const b = el('button', (i ? '/ ' : '') + s.name); b.onclick = () => go(st.slice(0, i + 1)); if (box.id === 'crumbs') dropOn(b, s.id); return b; }));
}
function dropOn(node, id) {
  node.ondragover = e => { if (view === 'drive' && moving.length && !moving.includes(id)) { e.preventDefault(); node.classList.add('over'); } };
  node.ondragleave = () => node.classList.remove('over');
  node.ondrop = e => { e.preventDefault(); e.stopPropagation(); node.classList.remove('over'); if (moving.length) moveTo(moving, id); };
}
const shown = () => {
  const q = $('#q').value.toLowerCase(), by = $('#sort').value;
  return items.filter(x => x.name.toLowerCase().includes(q)).sort((a, b) =>
    (b.mimeType === FOLDER) - (a.mimeType === FOLDER) || (by === 'date' ? b.modifiedTime.localeCompare(a.modifiedTime) : by === 'size' ? (b.size || 0) - (a.size || 0) : a.name.localeCompare(b.name)));
};
let enterTimer;
function animate() {
  const l = $('#list');
  l.classList.remove('enter'); void l.offsetWidth; l.classList.add('enter');
  clearTimeout(enterTimer); enterTimer = setTimeout(() => l.classList.remove('enter'), 600);
}
function draw() {
  crumbs($('#crumbs'), view === 'trash' ? [{ name: t('trash') }] : stack, s => { if (view === 'drive') { stack = s; load(); } });
  $('#up').hidden = $('#mkdir').hidden = view === 'trash';
  const card = x => {
    const dir = x.mimeType === FOLDER, li = el('li', '', (dir ? 'dir' : 'doc') + (sel.has(x.id) ? ' sel' : '')), c = el('input'), b = el('button', '', 'name');
    const [name, color] = kind(x), tile = el('i', '', 'tile ' + color), meta = el('span', '', 'meta');
    tile.append(icon(name));
    meta.append(el('b', x.name), el('small', [dir ? fileCount(x.count) : size(x.size), x.modifiedTime && new Date(x.modifiedTime).toLocaleDateString(EN ? 'en' : 'id', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')));
    b.append(tile, meta); b.title = x.name;
    c.type = 'checkbox'; c.checked = sel.has(x.id); c.ariaLabel = x.name;
    c.onchange = () => { $('#list').classList.remove('enter'); c.checked ? sel.add(x.id) : sel.delete(x.id); draw(); };
    b.onclick = () => { if (view === 'trash') c.click(); else if (dir) { stack = [...stack, x]; load(); } else window.open(x.webViewLink, '_blank', 'noopener'); };
    li.append(b, c);
    if (view === 'drive') {
      li.draggable = true;
      li.ondragstart = e => { moving = sel.has(x.id) ? [...sel] : [x.id]; e.dataTransfer.setData('text/plain', x.name); li.classList.add('drag'); };
      li.ondragend = () => { moving = []; li.classList.remove('drag'); };
      if (dir) dropOn(li, x.id);
    }
    return li;
  };
  const all = shown(), group = (key, rows) => rows.length ? [el('li', `${t(key)} (${rows.length})`, 'head'), ...rows.map(card)] : [];
  $('#list').replaceChildren(...group('folders', all.filter(x => x.mimeType === FOLDER)), ...group('files', all.filter(x => x.mimeType !== FOLDER)));
  const every = all.length > 0 && all.every(x => sel.has(x.id)), btn = $('#all');
  btn.disabled = !all.length;
  if (btn.getAttribute('aria-pressed') !== String(every)) {
    btn.setAttribute('aria-pressed', every);
    btn.replaceChildren(icon(every ? 'check' : 'square-check'), el('span', t(every ? 'none' : 'all')));
  }
  bar();
}
function bar() {
  const ICONS = { rename: 'pencil', move: 'folder-input', del: 'trash-2', restore: 'refresh-cw', purge: 'trash-2' };
  const act = (k, fn) => { const b = el('button', '', 'btn ' + k); b.append(icon(ICONS[k]), el('span', t(k))); b.title = b.ariaLabel = t(k); b.onclick = fn; return b; };
  const n = sel.size;
  $('#bar').hidden = !n;
  $('#bar').replaceChildren(el('b', String(n), 'btn'), ...(view === 'trash'
    ? [act('restore', () => each(id => api(`${G}/files/${id}`, json('PATCH', { trashed: false })))), act('purge', () => confirm(t('askpurge').replace('{n}', n)) && each(id => api(`${G}/files/${id}`, { method: 'DELETE' })))]
    : [...(n === 1 ? [act('rename', rename)] : []), act('move', openMove), act('del', () => confirm(t('askdel').replace('{n}', n)) && each(id => api(`${G}/files/${id}`, json('PATCH', { trashed: true }))))]));
}
async function each(fn, ids = [...sel]) {
  busy(true);
  note(t('loading'));
  let err;
  for (const id of ids) try { await fn(id); } catch (e) { err = e; }
  await refresh();
  busy(false);
  if (err) fail(err);
}
function rename() {
  const [id] = sel, x = items.find(i => i.id === id), name = (prompt(t('name'), x.name) || '').trim();
  if (name && name !== x.name && !/[\\/]/.test(name)) each(() => api(`${G}/files/${id}`, json('PATCH', { name })));
}
function moveTo(ids, dest) {
  moving = [];
  each(id => {
    const x = items.find(i => i.id === id);
    return api(`${G}/files/${id}?` + new URLSearchParams({ addParents: dest, removeParents: (x.parents || []).join() }), json('PATCH', {}));
  }, ids.filter(id => id !== dest));
}
async function pick(st) {
  dstack = st;
  crumbs($('#dcrumbs'), st, pick);
  $('#dlist').replaceChildren(el('li', t('loading')));
  try {
    const dirs = (await list(inside(st.at(-1).id) + ` and mimeType='${FOLDER}'`)).filter(x => !sel.has(x.id));
    if (st !== dstack) return;
    $('#dlist').replaceChildren(...dirs.map(x => { const li = el('li'), b = el('button', '📁 ' + x.name, 'name'); b.onclick = () => pick([...st, x]); li.append(b); return li; }));
  } catch (e) { $('#dlist').replaceChildren(el('li', t('fail') + e.message)); }
}
function openMove() { $('#dlg').showModal(); pick([root()]); }
// Resumable upload so large files are not held in one multipart body.
async function upload(files) {
  if (view !== 'drive') return;
  const parent = stack.at(-1).id;
  let err;
  busy(true);
  for (const f of files) try {
    note(t('uploading') + f.name);
    const r = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', json('POST', { name: f.name, parents: [parent] }));
    const put = await fetch(r.headers.get('Location'), { method: 'PUT', body: f });
    if (!put.ok) throw new Error('Drive ' + put.status);
  } catch (e) { err = e; }
  await refresh();
  busy(false);
  if (err) fail(err);
}

const syncTheme = () => { document.documentElement.dataset.theme = ls('theme', 'dark'); document.documentElement.dataset.accent = ls('accent', 'lime'); };
syncTheme();
addEventListener('storage', syncTheme);
addEventListener('pageshow', syncTheme);
document.documentElement.lang = EN ? 'en' : 'id';
document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
$('#q').placeholder = t('search');
const setLayout = v => { $('#list').dataset.layout = v; $('#layout').replaceChildren(icon(v === 'grid' ? 'list' : 'layout-grid')); try { localStorage.setItem('mdstudio-drive-layout', v); } catch {} };
setLayout(ls('drive-layout', 'grid'));
$('#layout').onclick = () => { setLayout($('#list').dataset.layout === 'grid' ? 'list' : 'grid'); animate(); };
$('#q').oninput = draw;
$('#sort').onchange = () => { draw(); animate(); };
$('#login').onclick = () => location.assign('/api/auth/login');
$('#all').onclick = () => { const s = shown(); sel = new Set(sel.size === s.length ? [] : s.map(x => x.id)); draw(); };
const views = $('.views'), glide = $('.glide');
function setView(v) {
  views.dataset.at = v;
  if (v === view) return;
  view = v; stack = [root()];
  document.querySelectorAll('[data-view]').forEach(o => o.setAttribute('aria-pressed', o.dataset.view === v));
  load();
}
document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => setView(b.dataset.view); });
// Swipe: the glass pill follows the finger, then snaps to the nearer side.
let from = null, dragged = false;
views.onpointerdown = e => { from = e.clientX; dragged = false; };
views.onpointermove = e => {
  if (from === null) return;
  const dx = e.clientX - from, w = glide.offsetWidth;
  if (!dragged && Math.abs(dx) < 6) return;
  if (!dragged) { dragged = true; views.setPointerCapture(e.pointerId); views.classList.add('dragging'); }
  const base = view === 'trash' ? w : 0;
  glide.style.translate = Math.min(w, Math.max(0, base + dx)) - base + 'px';
};
views.onpointerup = views.onpointercancel = e => {
  if (dragged && e.type === 'pointerup') { const r = views.getBoundingClientRect(); setView(e.clientX > r.left + r.width / 2 ? 'trash' : 'drive'); }
  from = null; views.classList.remove('dragging'); glide.style.translate = '';
};
$('#mkdir').onclick = () => {
  const name = (prompt(t('name')) || '').trim();
  if (name) each(() => api(G + '/files', json('POST', { name, mimeType: FOLDER, parents: [stack.at(-1).id] })), [0]);
};
$('#file').onchange = e => { upload([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length && !moving.length) upload([...e.dataTransfer.files]); });
$('#dno').onclick = () => $('#dlg').close();
$('#dok').onclick = () => { $('#dlg').close(); moveTo([...sel], dstack.at(-1).id); };
refresh();
