// Full Drive manager for /drive. Uses the session cookie via /api/auth/token.
'use strict';
const $ = s => document.querySelector(s);
const G = 'https://www.googleapis.com/drive/v3', FOLDER = 'application/vnd.google-apps.folder';
const ls = (k, d) => { try { return localStorage.getItem('mdstudio-' + k) || d; } catch { return d; } };
const EN = ls('lang', /^id/i.test(navigator.language) ? 'id' : 'en') !== 'id';
const T = {
  mine:['Drive saya','My Drive'], trash:['Sampah','Trash'], upload:['Unggah','Upload'], newfolder:['Folder baru','New folder'], byname:['Nama','Name'], bydate:['Terbaru','Newest'], bysize:['Ukuran','Size'],
  all:['Pilih semua','Select all'], login:['Masuk dengan Google','Sign in with Google'], back:['← Kembali','← Back'], moveto:['Pindahkan ke','Move to'], movehere:['Pindah ke sini','Move here'], cancel:['Batal','Cancel'], create:['Buat','Create'], color:['Warna folder','Folder colour'],
  rename:['Ubah nama','Rename'], move:['Pindah','Move'], del:['Ke sampah','Trash'], restore:['Pulihkan','Restore'], purge:['Hapus permanen','Delete forever'], search:['Cari di folder ini','Search this folder'],
  offline:['Tidak ada koneksi internet. Periksa jaringan lalu coba lagi','No internet connection. Check your network and try again'], down:['Layanan Drive sedang bermasalah. Coba lagi sebentar','Drive service is unavailable. Try again shortly'],
  empty:['Kosong','Empty'], loading:['Memuat…','Loading…'], name:['Nama','Name'], fail:['Gagal: ','Failed: '], used:[' terpakai',' used'], of:['dari ','of '], left:['Tersisa','Free'], biggest:['5 berkas terbesar','5 largest files'], inside:['isinya','contents'], withall:['Semua isi folder ikut.','Everything inside the folders goes too.'], unlimited:['Tanpa batas','Unlimited'],
  peek:['Lihat isi','Show contents of'], folders:['Folder','Folders'], files:['Berkas','Files'], none:['Batal pilih','Deselect'], askdel:['Pindahkan {n} item ke sampah?','Move {n} items to trash?'], askpurge:['Hapus {n} item SELAMANYA? Tidak bisa dibatalkan.','Delete {n} items FOREVER? This cannot be undone.'], uploading:['Mengunggah ','Uploading '],
  sharedg:['Folder berbagi','Shared folders'], dropbin:['Lepas di sini: ke Sampah','Drop here to trash'], binned:['Dipindahkan ke Sampah','Moved to Trash'], nodel:['Bukan milikmu, tidak bisa dipindah ke Sampah','Not yours, it cannot be moved to Trash'],
  capup:['Batas kecepatan unggah','Upload speed limit'], capdown:['Batas kecepatan unduh','Download speed limit'], max:['Maks','Max'],
  copylink:['Salin link','Copy link'], copied:['Link tersalin. Aksesnya mengikuti izin berbagi','Link copied. Access follows sharing permissions'],
  preview:['Pratinjau','Preview'], toobig:['Terlalu besar untuk pratinjau','Too large to preview'],
  dlrun:['Mengunduh…','Downloading…'], dlwhere:['Simpan ke mana?','Save where?'], dldefault:['Folder Unduhan','Downloads folder'], dlpick:['Pilih lokasi…','Choose location…'],
  dlsent:['Selesai. Cek folder Unduhan browser.','Done. Check the browser’s Downloads folder.'], dlsaved:['Tersimpan: ','Saved: '], dlstop:['Dibatalkan','Cancelled'], dlretry:['Ulangi','Retry'], dlagain:['Simpan lagi','Save again'], dlnative:['Unduh lewat browser','Download via browser'],
  download:['Unduh','Download'], openin:['Buka di Drive','Open in Drive'], close:['Tutup','Close'], binary:['Berkas biner: pratinjau hex','Binary file: hex preview'],
};
const t = k => T[k][EN ? 1 : 0];
const root = () => ({ id: 'root', name: t('mine') });
let view = 'drive', stack = [root()], items = [], sel = new Set(), tok, seq = 0, dstack, moving = [];
// Tree state: every item listed so far, loaded subfolder contents, and which folders are expanded.
const known = new Map(), kids = new Map(), open = new Set();
// Drive's folder colours; replaced by the live list from about.folderColorPalette.
const GREY = '#8f8f8f';
let palette = ['#ac725e','#d06b64','#f83a22','#fa573c','#ff7537','#ffad46','#42d692','#16a765','#7bd148','#b3dc6c','#fbe983','#fad165',
  '#92e1c0','#9fe1e7','#9fc6e7','#4986e7','#9a9cff','#b99aff','#8f8f8f','#cabdbf','#cca6ac','#f691b2','#cd74e6','#a47ae2'];

async function token() {
  if (tok && tok.exp > Date.now() + 30000) return tok.value;
  if (!navigator.onLine) throw new Error('offline');
  const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'X-Requested-With': 'mdstudio' } });
  if (r.status === 401) { $('#login').hidden = false; document.body.classList.add('out'); throw new Error('login'); }
  if (!r.ok) throw new Error('auth ' + r.status);
  const j = await r.json();
  tok = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tok.value;
}
async function api(url, o = {}) {
  const r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + await token() }, signal: o.signal || AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('Drive ' + r.status);
  return r;
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const note = s => { $('#note').textContent = s; };
// Internet first (a failed or timed-out fetch counts), then our own server.
const why = e => !navigator.onLine || e.name === 'TypeError' || e.name === 'TimeoutError' ? t('offline') : /^auth /.test(e.message) ? t('down') : t('fail') + e.message;
const fail = e => note(why(e));
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const icon = n => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use');
  s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + n);
  s.append(u); return s;
};
// [mime pattern, icon, colour class]; first match wins (Office mime types all contain "officedocument").
const MIMES = [[/pdf$/, 'file-text', 'k-pdf'], [/spreadsheet|ms-excel|csv$/, 'table', 'k-sheet'], [/presentation|powerpoint/, 'monitor', 'k-slide'],
  [/google-apps\.document|msword|wordprocessing/, 'file-text', 'k-doc'], [/^image\//, 'image', 'k-img'], [/^video\//, 'play', 'k-video']];
const kind = x => {
  if (x.id === 'root') return ['google-drive', 'k-drive'];
  if (x.id === 'trash') return ['trash-2', 'k-etc'];
  if (x.mimeType === FOLDER) return [x.shared || x.incoming ? 'folder-shared' : 'folder-solid', 'k-dir'];
  const m = MIMES.find(r => r[0].test(x.mimeType));
  if (m) return [m[1], m[2]];
  return /\.(md|markdown|mdx|txt)$/i.test(x.name) ? ['file-text', 'k-txt'] : /\.(js|ts|py|html|css|json|sh|yml)$/i.test(x.name) ? ['file-code', 'k-code'] : ['files', 'k-etc'];
};
// The colour the owner picked in Google Drive; CSS supplies Drive's default grey otherwise.
const folderColor = x => /^#[0-9a-f]{6}$/i.test(x.folderColorRgb || '') ? x.folderColorRgb : '';
function mark(x) {
  const [name, cls] = kind(x), tile = el('i', '', 'tile ' + cls);
  if (folderColor(x)) tile.style.setProperty('--k', folderColor(x));
  tile.append(icon(name));
  return tile;
}
// Round avatars like Drive's shared folders: the owner of a folder shared with you, or the people you shared yours with.
const people = x => x.mimeType !== FOLDER || !(x.shared || x.incoming) ? []
  : x.ownedByMe === false ? x.owners || [] : (x.permissions || []).filter(p => p.role !== 'owner' && p.emailAddress);
function faces(list) {
  const box = el('span', '', 'faces');
  box.append(...list.slice(0, 3).map(p => {
    const who = p.emailAddress || p.displayName || '?', face = el('span', '', 'face'), initial = who[0].toUpperCase();
    face.title = who;
    if (!p.photoLink) { face.textContent = initial; return face; }
    const img = el('img');
    img.alt = who; img.referrerPolicy = 'no-referrer'; img.loading = 'lazy'; img.src = p.photoLink;
    img.onerror = () => face.replaceChildren(initial);
    face.append(img); return face;
  }));
  if (list.length > 3) box.append(el('span', '+' + (list.length - 3), 'face'));
  return box;
}
const fileCount = n => n ? `${n > 99 ? '99+' : n} ${EN && n > 1 ? 'files' : 'file'}` : '';
const size = n => { const u = ['B','KB','MB','GB','TB']; let i = 0; n = +n || 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; };

async function list(q) {
  const out = []; let page = '';
  do {
    const p = new URLSearchParams({ q, pageSize: 200, pageToken: page, fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,webViewLink,webContentLink,explicitlyTrashed,folderColorRgb,shared,ownedByMe,owners(displayName,emailAddress,photoLink),permissions(role,emailAddress,displayName,photoLink),capabilities(canTrash,canRename,canMoveItemWithinDrive))' });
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
  const a = (await (await api(G + '/about?fields=user(emailAddress),storageQuota,folderColorPalette')).json());
  showAccount(a.user?.emailAddress);
  if (a.folderColorPalette?.length) palette = a.folderColorPalette;
  const q = a.storageQuota, use = +q.usage || 0, drive = +q.usageInDrive || 0, bin = +q.usageInDriveTrash || 0, limit = +q.limit || 0;
  // Drive's own figure includes the trash; the rest of the usage is Gmail and Photos.
  const parts = [['p-drive', 'Drive', Math.max(0, drive - bin)], ['p-other', 'Gmail & Foto', Math.max(0, use - drive)], ['p-bin', t('trash'), bin]];
  if (EN) parts[1][1] = 'Gmail & Photos';
  $('#used').textContent = size(use) + t('used') + (limit ? ` · ${Math.round(use / limit * 100)}%` : '');
  $('#quota').textContent = limit ? t('of') + size(limit) : t('unlimited');
  $('#meter').replaceChildren(...parts.map(([cls, , v]) => { const s = el('span', '', cls); s.style.width = v / (limit || use || 1) * 100 + '%'; return s; }));
  $('#stats').replaceChildren(...[...parts, ...(limit ? [['p-free', t('left'), Math.max(0, limit - use)]] : [])].map(([cls, label, v]) => {
    const row = el('div', '', cls); row.append(el('dt', label), el('dd', size(v))); return row;
  }));
  biggest();
}
// The five largest owned files: what to delete first when space runs low. Loaded only while open.
async function biggest() {
  if (!$('#big').open) return;
  const ul = $('#big ul');
  try {
    const p = new URLSearchParams({ q: `trashed=false and 'me' in owners and mimeType!='${FOLDER}'`, orderBy: 'quotaBytesUsed desc', pageSize: 5, fields: 'files(id,name,mimeType,quotaBytesUsed,webViewLink)' });
    const { files } = await (await api(`${G}/files?${p}`)).json();
    ul.replaceChildren(...(files.length ? files.map(x => {
      const li = el('li'), a = el('a');
      a.href = x.webViewLink; a.target = '_blank'; a.rel = 'noopener'; a.title = x.name;
      a.append(mark(x), el('span', x.name), el('small', size(x.quotaBytesUsed))); li.append(a); return li;
    }) : [el('li', t('empty'))]));
  } catch (e) { ul.replaceChildren(el('li', why(e))); }
}
async function load() {
  const n = ++seq;
  sel.clear(); known.clear(); kids.clear(); items = []; draw(); note('');
  $('#list').replaceChildren(...Array.from({ length: 6 }, () => el('li', '', 'skel')));
  try {
    // Shared folders live outside My Drive, so the root asks for them separately; they are optional.
    const atRoot = view === 'drive' && stack.length === 1;
    const [own, shared] = await Promise.all([
      view === 'trash' ? list('trashed=true').then(rows => rows.filter(x => x.explicitlyTrashed)) : list(inside(stack.at(-1).id)),
      atRoot ? list(`sharedWithMe=true and trashed=false and mimeType='${FOLDER}'`).catch(e => { console.warn('shared folders failed', e.message); return []; }) : [],
    ]);
    if (n !== seq) return;
    const mine = new Set(own.map(x => x.id));
    const r = [...own, ...shared.filter(x => !mine.has(x.id)).map(x => ({ ...x, incoming: true }))];
    r.forEach(x => known.set(x.id, x));
    items = r; note(r.length ? '' : t('empty')); draw();
    animate();
    if (view === 'drive') countFiles(r.filter(x => x.mimeType === FOLDER).map(x => x.id)).then(c => {
      if (n !== seq) return;
      r.forEach(x => { x.count = c.get(x.id); });
      $('#list').classList.remove('enter'); draw();
    }).catch(() => {});
  } catch (e) { if (n === seq) { $('#list').replaceChildren(); fail(e); } }
}
const busy = on => document.body.classList.toggle('busy', on);
const refresh = () => Promise.all([load(), quota().catch(fail)]);
// The path as centred chips: Drive root first, then each folder.
function crumbs(box, st, go) {
  box.replaceChildren(...st.map((s, i) => {
    const b = el('button', '', 'crumb');
    b.append(mark(s), el('span', s.name));
    if (i === st.length - 1) b.setAttribute('aria-current', 'location');
    b.onclick = () => go(st.slice(0, i + 1));
    if (box.id === 'crumbs' && s.id !== 'trash') dropOn(b, s.id);
    return b;
  }));
}
const can = (id, what) => known.get(id)?.capabilities?.[what] !== false;
// Trash is recoverable, so a drop needs no confirmation.
async function trash(ids) {
  moving = [];
  const todo = topIds(ids).filter(id => can(id, 'canTrash'));
  if (!todo.length) { note(t('nodel')); return; }
  await each(id => api(`${G}/files/${id}`, json('PATCH', { trashed: true })), todo);
  if (!$('#note').textContent) note(t('binned'));
}
const drop = (ids, dest) => dest === 'trash' ? trash(ids) : moveTo(ids, dest);
function dragging(on, box) {
  box.classList.toggle('drag', on);
  // Deferred: changing the page inside dragstart can cancel a native drag.
  setTimeout(() => { $('#trashzone').hidden = !on || !moving.length; });
}
// Phones: long-press picks a row up (native drag and drop is unreliable on touch), lift to drop.
function touchDrag(box, x) {
  box.ontouchstart = start => {
    if (start.touches.length !== 1 || start.target.closest('input, .twist')) return;
    const { clientX: x0, clientY: y0 } = start.touches[0];
    let live = false, over = null, ghost;
    const at = (px, py) => {
      ghost.style.translate = `${px}px ${py}px`;
      const hit = document.elementFromPoint(px, py)?.closest('[data-drop]');
      const next = hit && !moving.includes(hit.dataset.drop) ? hit : null;
      if (next === over) return;
      over?.classList.remove('over'); next?.classList.add('over'); over = next;
    };
    const timer = setTimeout(() => {
      live = true; moving = picked(x.id) ? [...sel] : [x.id];
      ghost = el('div', moving.length > 1 ? `${x.name} +${moving.length - 1}` : x.name, 'ghostrow');
      document.body.append(ghost); dragging(true, box); at(x0, y0); navigator.vibrate?.(15);
    }, 350);
    const move = e => {
      const p = e.touches[0];
      if (live) { e.preventDefault(); at(p.clientX, p.clientY); }
      else if (Math.hypot(p.clientX - x0, p.clientY - y0) > 10) end(); // a scroll, not a press
    };
    const up = e => {
      if (!live) { end(); return; }
      e.preventDefault(); // no click after a drag
      const ids = moving, dest = e.type === 'touchend' ? over?.dataset.drop : '';
      end();
      if (dest) drop(ids, dest);
    };
    function end() {
      clearTimeout(timer);
      box.removeEventListener('touchmove', move); box.removeEventListener('touchend', up); box.removeEventListener('touchcancel', up);
      if (!live) return;
      over?.classList.remove('over'); ghost.remove(); moving = []; dragging(false, box);
    }
    box.addEventListener('touchmove', move, { passive: false });
    box.addEventListener('touchend', up); box.addEventListener('touchcancel', up);
  };
  box.oncontextmenu = e => { if (matchMedia('(pointer: coarse)').matches) e.preventDefault(); };
}
function dropOn(node, id) {
  node.dataset.drop = id;
  node.ondragover = e => { if (view === 'drive' && moving.length && !moving.includes(id)) { e.preventDefault(); node.classList.add('over'); } };
  node.ondragleave = () => node.classList.remove('over');
  node.ondrop = e => { e.preventDefault(); e.stopPropagation(); node.classList.remove('over'); if (moving.length) drop(moving, id); };
}
const order = rows => {
  const by = $('#sort').value;
  return [...rows].sort((a, b) =>
    (b.mimeType === FOLDER) - (a.mimeType === FOLDER) || (by === 'date' ? b.modifiedTime.localeCompare(a.modifiedTime) : by === 'size' ? (b.size || 0) - (a.size || 0) : a.name.localeCompare(b.name)));
};
const shown = () => {
  const q = $('#q').value.toLowerCase();
  return order(items.filter(x => x.name.toLowerCase().includes(q)));
};
const isTree = () => $('#list').dataset.layout === 'list';
// True when item `id` sits anywhere below folder `dir`, as far as the loaded listings show.
const under = (id, dir) => {
  for (let x = known.get(id); x; x = known.get(x.parents?.[0])) if (x.parents?.includes(dir)) return true;
  return false;
};
// Drops ids already covered by a selected ancestor folder, so bulk actions don't flatten or double-delete.
const topIds = ids => ids.filter(id => !ids.some(other => other !== id && under(id, other)));
// A row counts as selected when it or any folder above it is; trash rows are independent of each other.
const picked = id => {
  if (view === 'trash') return sel.has(id);
  for (let i = id; i; i = known.get(i)?.parents?.[0]) if (sel.has(i)) return true;
  return false;
};
function select(id, on) {
  if (view === 'trash') { on ? sel.add(id) : sel.delete(id); return; }
  sel.forEach(s => { if (under(s, id)) sel.delete(s); });
  if (on) { sel.add(id); return; }
  if (sel.delete(id)) return;
  // Unticking inside a ticked folder: untick the folder, keep every sibling along the way ticked.
  const path = [];
  let top = id;
  while (top && !sel.has(top)) { path.push(top); top = known.get(top)?.parents?.[0]; }
  if (!top) return;
  sel.delete(top);
  for (const step of path.reverse()) {
    (kids.get(top)?.items || []).forEach(k => { if (k.id !== step) sel.add(k.id); });
    top = step;
  }
}
async function fetchKids(id) {
  const n = seq, state = {};
  kids.set(id, state);
  try {
    const r = await list(inside(id));
    if (n !== seq) return;
    r.forEach(x => known.set(x.id, x));
    state.items = r;
    draw();
    const c = await countFiles(r.filter(x => x.mimeType === FOLDER).map(x => x.id));
    if (n !== seq) return;
    r.forEach(x => { x.count = c.get(x.id); });
    draw();
  } catch (e) {
    // Counts are optional; only a failed listing is shown.
    if (n === seq && !state.items) { state.error = why(e); draw(); }
  }
}
function toggle(id) {
  if (open.delete(id)) {
    sel.forEach(s => { if (under(s, id)) sel.delete(s); });
    if (kids.get(id)?.error) kids.delete(id);
  } else open.add(id);
  $('#list').classList.remove('enter'); draw();
  $(`[data-twist="${CSS.escape(id)}"]`)?.focus();
}
let enterTimer;
function animate() {
  const l = $('#list');
  l.classList.remove('enter'); void l.offsetWidth; l.classList.add('enter');
  clearTimeout(enterTimer); enterTimer = setTimeout(() => l.classList.remove('enter'), 600);
}
function card(x, path = []) {
  const dir = x.mimeType === FOLDER, li = el('li', '', (dir ? 'dir' : 'doc') + (picked(x.id) ? ' sel' : ''));
  const box = el('div', '', 'box'), c = el('input'), b = el('button', '', 'name'), meta = el('span', '', 'meta');
  const expandable = view === 'drive' && isTree();
  if (dir) li.style.setProperty('--k', folderColor(x) || 'var(--folder)');
  const who = people(x);
  meta.append(el('b', x.name), el('small', [x.incoming && who[0]?.emailAddress, dir ? fileCount(x.count) : size(x.size), x.modifiedTime && new Date(x.modifiedTime).toLocaleDateString(EN ? 'en' : 'id', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')));
  if (who.length) meta.append(faces(who));
  b.append(mark(x), meta); b.title = x.name;
  c.type = 'checkbox'; c.checked = picked(x.id); c.indeterminate = !c.checked && [...sel].some(s => under(s, x.id)); c.ariaLabel = x.name;
  c.onchange = () => { $('#list').classList.remove('enter'); select(x.id, c.checked); draw(); };
  b.onclick = () => { if (view === 'trash') c.click(); else if (dir) { stack = [...stack, ...path, x]; load(); } else fileActions(x); };
  if (expandable && dir) {
    const tw = el('button', '', 'twist');
    tw.dataset.twist = x.id; tw.setAttribute('aria-expanded', open.has(x.id)); tw.ariaLabel = t('peek') + ' ' + x.name;
    tw.append(icon('chevron-down')); tw.onclick = () => toggle(x.id);
    box.append(tw);
  } else if (expandable) box.append(el('span', '', 'twist'));
  box.append(b, c);
  li.append(box);
  if (view === 'drive') {
    box.draggable = matchMedia('(pointer: fine)').matches;
    box.ondragstart = e => { moving = picked(x.id) ? [...sel] : [x.id]; e.dataTransfer.setData('text/plain', x.name); dragging(true, box); };
    box.ondragend = () => { moving = []; dragging(false, box); };
    touchDrag(box, x);
    if (dir) dropOn(box, x.id);
  }
  if (expandable && dir && open.has(x.id)) li.append(branch(x, [...path, x]));
  return li;
}
function branch(x, path) {
  if (!kids.has(x.id)) fetchKids(x.id);
  const { items: rows, error } = kids.get(x.id), ul = el('ul', '', 'branch');
  ul.append(...(rows?.length ? order(rows).map(y => card(y, path)) : [el('li', rows ? t('empty') : error ? error : t('loading'), 'leaf')]));
  return ul;
}
function draw() {
  const all = shown(), own = all.filter(x => !x.incoming), shared = all.filter(x => x.incoming);
  const dirs = own.filter(x => x.mimeType === FOLDER), docs = own.filter(x => x.mimeType !== FOLDER);
  crumbs($('#crumbs'), view === 'trash' ? [{ id: 'trash', name: t('trash') }] : stack, s => { if (view === 'drive') { stack = s; load(); } });
  $('#up').hidden = $('#mkdir').hidden = view === 'trash';
  const group = (key, rows) => rows.length ? [el('li', `${t(key)} (${rows.length})`, 'head'), ...rows.map(x => card(x))] : [];
  // The tree is one continuous branch; the grid keeps its two labelled groups.
  $('#list').replaceChildren(...(isTree() ? own.map(x => card(x)) : [...group('folders', dirs), ...group('files', docs)]), ...group('sharedg', shared));
  const every = all.length > 0 && all.every(x => sel.has(x.id)), btn = $('#all');
  btn.disabled = !all.length;
  if (btn.getAttribute('aria-pressed') !== String(every)) {
    btn.setAttribute('aria-pressed', every);
    btn.replaceChildren(icon(every ? 'check' : 'square-check'), el('span', t(every ? 'none' : 'all')));
  }
  bar();
}
function bar() {
  const ICONS = { rename: 'pencil', move: 'folder-input', del: 'trash-2', restore: 'refresh-cw', purge: 'trash-2', copylink: 'link' };
  const act = (k, fn) => { const b = el('button', '', 'btn ' + k); b.append(icon(ICONS[k]), el('span', t(k))); b.title = b.ariaLabel = t(k); b.onclick = fn; return b; };
  const n = sel.size, ids = topIds([...sel]), deep = ids.some(id => known.get(id)?.mimeType === FOLDER);
  const ask = k => t(k).replace('{n}', ids.length) + (deep ? ' ' + t('withall') : '');
  $('#bar').hidden = !n;
  $('#bar').replaceChildren(el('b', String(ids.length) + (deep ? ' + ' + t('inside') : ''), 'btn'), ...(view === 'trash'
    ? [act('restore', () => each(id => api(`${G}/files/${id}`, json('PATCH', { trashed: false })))), act('purge', () => confirm(ask('askpurge')) && each(id => api(`${G}/files/${id}`, { method: 'DELETE' }), ids))]
    : [...(n === 1 && known.get(ids[0])?.webViewLink ? [act('copylink', () => navigator.clipboard.writeText(known.get(ids[0]).webViewLink).then(() => note(t('copied')), fail))] : []),
      ...(n === 1 && can(ids[0], 'canRename') ? [act('rename', rename)] : []), ...(ids.every(id => can(id, 'canMoveItemWithinDrive')) ? [act('move', openMove)] : []),
      ...(ids.every(id => can(id, 'canTrash')) ? [act('del', () => confirm(ask('askdel')) && trash(ids))] : [])]));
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
  const [id] = sel, x = known.get(id), name = (prompt(t('name'), x.name) || '').trim();
  if (name && name !== x.name && !/[\\/]/.test(name)) each(() => api(`${G}/files/${id}`, json('PATCH', { name })));
}
function moveTo(ids, dest) {
  moving = [];
  // Skip no-op and impossible moves: already in the open folder, or a folder into itself.
  const todo = topIds(ids).filter(id => can(id, 'canMoveItemWithinDrive') && id !== dest && !under(dest, id) && !known.get(id)?.parents?.includes(dest) && !(dest === stack.at(-1).id && items.some(i => i.id === id)));
  each(id => {
    const x = known.get(id);
    return api(`${G}/files/${id}?` + new URLSearchParams({ addParents: dest, removeParents: (x.parents || []).join() }), json('PATCH', {}));
  }, todo);
}
async function pick(st) {
  dstack = st;
  crumbs($('#dcrumbs'), st, pick);
  $('#dlist').replaceChildren(el('li', t('loading')));
  try {
    const dirs = (await list(inside(st.at(-1).id) + ` and mimeType='${FOLDER}'`)).filter(x => !sel.has(x.id));
    if (st !== dstack) return;
    $('#dlist').replaceChildren(...dirs.map(x => { const li = el('li'), b = el('button', '', 'name'); b.append(mark(x), el('span', x.name)); b.onclick = () => pick([...st, x]); li.append(b); return li; }));
  } catch (e) { $('#dlist').replaceChildren(el('li', why(e))); }
}
function openMove() { $('#dlg').showModal(); pick([root()]); }
// Resumable upload so large files are not held in one multipart body.
async function upload(files) {
  if (view !== 'drive') return;
  const parent = stack.at(-1).id;
  let err;
  busy(true);
  for (const f of files) {
    const view = Xfer.meter('up', f.name, f.size, { cap: t('capup'), max: t('max') });
    if (view) { document.querySelectorAll('#xfers .xfer.up').forEach(x => x.remove()); $('#xfers').append(view.box); }
    try {
    note(t('uploading') + f.name);
    const r = await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', json('POST', { name: f.name, parents: [parent] }));
    await Xfer.upload(r.headers.get('Location'), f, view);
    } catch (e) { err = e; }
    view?.box.remove();
  }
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
const setLayout = v => { $('#list').dataset.layout = v; $('#layout').replaceChildren(icon(v === 'grid' ? 'list' : 'layout-grid')); try { localStorage.setItem('mdstudio-drive-tree-layout', v); } catch {} };
setLayout(ls('drive-tree-layout', 'list'));
$('#layout').onclick = () => {
  setLayout(isTree() ? 'grid' : 'list');
  // Nested rows only exist in the tree, so drop their selection along with them.
  sel = new Set([...sel].filter(id => items.some(x => x.id === id)));
  draw(); animate();
};
$('#q').oninput = () => { $('.search').classList.toggle('filled', !!$('#q').value); draw(); };
const nap = ms => new Promise(ok => setTimeout(ok, ms));
async function typewriter(box, ghost) {
  const lines = EN ? ['Find a file or folder', 'Manage Drive with ease', 'Open a branch in one tap', 'Restore from Trash anytime']
    : ['Cari file atau folder', 'Atur Drive dengan mudah', 'Buka cabang folder sekali ketuk', 'Pulihkan dari Sampah kapan saja'];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { ghost.textContent = lines[0]; return; }
  for (;;) {
    box.classList.add('round'); await nap(1400);
    box.classList.remove('round'); await nap(650);
    for (const line of lines) {
      for (let i = 1; i <= line.length; i++) { ghost.textContent = line.slice(0, i); await nap(55); }
      await nap(1500);
      for (let i = line.length - 1; i >= 0; i--) { ghost.textContent = line.slice(0, i); await nap(24); }
      await nap(250);
    }
  }
}
typewriter($('.search'), $('.ghost'));
$('#sort').onchange = () => { draw(); animate(); };
$('#big').ontoggle = biggest;
$('#login').onclick = () => navigator.onLine ? location.assign('/api/auth/login?back=drive') : note(t('offline'));
addEventListener('online', refresh);
$('#all').onclick = () => { const s = shown(); sel = new Set(s.every(x => sel.has(x.id)) ? [] : s.map(x => x.id)); draw(); };
const views = $('.views'), glide = $('.glide');
function setView(v) {
  views.dataset.at = v;
  if (v === view) return;
  view = v; stack = [root()];
  document.querySelectorAll('[data-view]').forEach(o => o.setAttribute('aria-pressed', o.dataset.view === v));
  load();
}
document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => setView(b.dataset.view); });
// Drop targets for trashing: the Trash tab, plus a floating zone because the tab may be scrolled away.
dropOn($('[data-view=trash]'), 'trash');
dropOn($('#trashzone'), 'trash');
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
  $('#fname').value = ''; $('#fname').placeholder = t('name'); $('#fname').ariaLabel = t('name');
  $('#swatches').replaceChildren(...palette.map(color => {
    const label = el('label'), r = el('input');
    r.type = 'radio'; r.name = 'color'; r.value = color; r.ariaLabel = color; r.checked = color === GREY;
    r.onchange = () => $('#fpreview').style.setProperty('--k', color);
    label.style.setProperty('--c', color); label.append(r);
    return label;
  }));
  $('#fpreview').style.setProperty('--k', GREY);
  $('#fdlg').showModal(); $('#fname').focus();
};
$('#fno').onclick = () => $('#fdlg').close();
$('#fform').onsubmit = e => {
  e.preventDefault();
  const name = $('#fname').value.trim(), folderColorRgb = $('#swatches input:checked')?.value;
  if (!name) return;
  $('#fdlg').close();
  each(() => api(G + '/files', json('POST', { name, mimeType: FOLDER, folderColorRgb, parents: [stack.at(-1).id] })), [0]);
};
$('#file').onchange = e => { upload([...e.target.files]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length && !moving.length) upload([...e.dataTransfer.files]); });
$('#dno').onclick = () => $('#dlg').close();
$('#dok').onclick = () => { $('#dlg').close(); moveTo([...sel], dstack.at(-1).id); };
refresh();
