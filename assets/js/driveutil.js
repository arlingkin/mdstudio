(() => {
'use strict';
const M = window.MD;
if (!M) return;
const { $, S, t, toast, base } = M, D = M.drive, NS = 'http://www.w3.org/2000/svg';
const box = $('#dtree'), wrapEl = $('#dwrap'), foldBtn = $('#dx-fold'), outEl = $('#dx-out');
const signedOut = () => wrapEl.classList.contains('out');
const setSigned = on => { wrapEl.classList.toggle('out', !on); outEl.hidden = on; $('#btn-dlogout').disabled = !on; };
const GAPPS = 'application/vnd.google-apps';
const ROOT = { id: 'root', name: 'drive' };
let stack = [ROOT], items = [], seq = 0, menuEl = null;
const par = new Map();

const ic = n => {
  const s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
  s.setAttribute('class', 'ic');
  s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', '/assets/icons/sprite.svg#' + n);
  s.append(u);
  return s;
};
const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
};
const btn = (cls, label) => {
  const b = el('button', cls);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  return b;
};
const clean = n => n.replace(/\//g, '_');
const pathOf = st => ['drive', ...st.slice(1).map(x => clean(x.name))].join('/');
const enc = encodeURIComponent;
const openable = x => !x.mimeType.startsWith(GAPPS) && !M.BIN.test(x.name);
const fmtDate = s => { try { return new Date(s).toLocaleDateString(M.lang(), { day: 'numeric', month: 'short' }); } catch { return ''; } };
const validName = n => n && n.length <= 200 && !/[\\/\0]/.test(n) && n !== '.' && n !== '..';
const refreshIfOpen = () => { if (!signedOut() && !folded) load(stack); };
const dropDirIds = p => { for (const k of [...D.dirIds.keys()]) if (k === p || k.startsWith(p + '/')) D.dirIds.delete(k); };
const changed = () => { par.clear(); D.invalidate(); };

async function listAt(st) {
  const p = pathOf(st);
  D.dirIds.set(p, st[st.length - 1].id);
  return D.DriveSource.list(p);
}
async function parentsOf(id) {
  if (par.has(id)) return par.get(id);
  const j = await (await D.dapi(`${D.G}/files/${id}?fields=parents`)).json();
  par.set(id, j.parents || []);
  return par.get(id);
}
async function isUnder(id, root) {
  let cur = [id];
  for (let d = 0; d < 25 && cur.length; d++) {
    const next = [];
    for (const c of cur) for (const p of await parentsOf(c)) { if (p === root) return true; next.push(p); }
    cur = next;
  }
  return false;
}
async function affected(x) {
  const mine = [...S.files.values()].filter(f => f.src.type === 'drive' && f.src.id);
  if (!x.folder) return mine.filter(f => f.src.id === x.id);
  const out = [];
  for (const f of mine) { try { if (await isUnder(f.src.id, x.id)) out.push(f); } catch {} }
  return out;
}
const remap = (list, from, to) => list.filter(f => f.path.startsWith(from + '/')).map(f => [f.path, to + f.path.slice(from.length)]);

function closeMenu() {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  if (stale && !folded) setTimeout(() => load(stack, true), 0);
}
function showMenu(anchor, x, at) {
  closeMenu();
  const m = el('div', 'dx-menu'), cf = M.cur();
  m.setAttribute('role', 'menu');
  const add = (icon, key, fn, cls) => {
    const b = btn(cls);
    b.setAttribute('role', 'menuitem');
    b.append(ic(icon), el('span', '', t(key)));
    b.addEventListener('click', () => { closeMenu(); fn(); });
    m.append(b);
    return b;
  };
  if (x.folder) add('folder-open', 'dx.open', () => load(stack.concat({ id: x.id, name: x.name })));
  else if (openable(x)) add('file-text', 'dx.openf', () => openFile(x));
  const lk = el('span', 'lk'), badge = ic(isPublic(x) ? 'lock-open' : 'lock');
  badge.classList.add('lkb');
  const link = add('link', 'dx.link', () => copyLink(x));
  lk.append(link.firstChild, badge);
  link.prepend(lk);
  if (isPublic(x)) add('lock', 'dx.unpub', () => unpublish(x));
  else add('globe', 'dx.pub', () => publish(x));
  add('pencil', 'dx.rename', () => rename(x));
  add('arrow-right', 'dx.move', () => move(x));
  if (x.folder && cf) add('save', 'dx.here.menu', () => saveCopy(cf, { id: x.id, path: x.path, name: x.name }));
  m.append(el('hr'));
  const del = btn('danger'), lbl = el('span', '', t('dx.del'));
  del.setAttribute('role', 'menuitem');
  del.append(ic('trash-2'), lbl);
  del.addEventListener('click', () => {
    if (M.armDelete(del, x.id, x.name, () => { lbl.textContent = t('dx.del'); })) { closeMenu(); trash(x, true); }
    else lbl.textContent = t('del.tap');
  });
  m.append(del);
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  let left = at ? at.x : r.right - w, top = at ? at.y : r.bottom + 4;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  if (top + h > innerHeight - 8) top = Math.max(8, (at ? at.y : r.top - 4) - h);
  m.style.left = left + 'px';
  m.style.top = top + 'px';
  menuEl = m;
  const first = m.querySelector('button');
  if (first) first.focus();
}
document.addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
addEventListener('resize', closeMenu);
box.addEventListener('scroll', closeMenu, true);

function crumbs(st, go) {
  const nav = el('nav', 'dx-crumbs');
  nav.setAttribute('aria-label', t('act.drive'));
  st.forEach((x, i) => {
    if (i) nav.append(el('span', 'dx-sl', '/'));
    const b = btn('dx-crumb');
    b.textContent = x.name;
    if (i === st.length - 1) b.setAttribute('aria-current', 'page');
    else b.addEventListener('click', () => go(st.slice(0, i + 1)));
    nav.append(b);
  });
  return nav;
}

const rowItem = new WeakMap();
let pendingFocus = null, stale = false, folded = false, lastAt = 0, timer = 0;

let picking = false;
const picked = new Set();
const shownItems = () => items.filter(x => x.folder || !M.isMdOnly() || M.isMd(x.name));
const picks = () => shownItems().filter(x => picked.has(x.id));
function syncPick() {
  box.querySelectorAll('.pk').forEach(c => { c.checked = picked.has(c.value); });
  const n = picks().length, del = box.querySelector('.dx-seldel'), all = box.querySelector('.dx-selall');
  if (!del) return;
  del.disabled = !n;
  del.querySelector('.dx-n').textContent = n ? ' ' + n : '';
  box.querySelector('.dx-selmove').disabled = !n;
  const every = n > 0 && n === shownItems().length;
  all.dataset.i18nLabel = every ? 'sel.none' : 'sel.all';
  all.title = all.ariaLabel = t(all.dataset.i18nLabel);
  all.setAttribute('aria-pressed', every);
}
function setPicking(on) {
  picking = on;
  picked.clear();
  $('#dx-sel').setAttribute('aria-pressed', on);
  if (!signedOut()) paint();
}
const toggle = id => { picked.has(id) ? picked.delete(id) : picked.add(id); syncPick(); };
function pickBar() {
  const bar = el('div', 'sel-bar');
  bar.setAttribute('role', 'toolbar');
  const make = (cls, key, icon) => {
    const b = btn('btn ' + cls, t(key));
    b.dataset.i18nLabel = key;
    b.title = t(key);
    b.append(ic(icon));
    return b;
  };
  const all = make('dx-selall', 'sel.all', 'square-check'), mv = make('dx-selmove', 'dx.move', 'folder-input');
  const del = make('dx-seldel', 'sel.del', 'trash-2'), done = make('', 'sel.done', 'check');
  const word = el('small', '', t('sel.move'));
  word.dataset.i18n = 'sel.move';
  mv.append(word);
  del.append(el('span', 'dx-n'));
  mv.addEventListener('click', () => { const list = picks(); if (list.length) moveMany(list, mv); });
  all.addEventListener('click', () => {
    const every = picks().length === shownItems().length;
    picked.clear();
    if (!every) shownItems().forEach(x => picked.add(x.id));
    syncPick();
  });
  del.addEventListener('click', () => {
    const list = picks();
    if (list.length && M.armDelete(del, list.map(x => x.id).join(), list.length)) trashMany(list, del);
  });
  done.addEventListener('click', () => setPicking(false));
  bar.append(all, mv, del, done);
  return bar;
}
async function trashMany(list, button) {
  button.disabled = true;
  const at = pathOf(stack), gone = [];
  let count = 0;
  try {
    const found = [];
    for (const x of list) found.push([x, await affected(x)]);
    const local = found.flatMap(([, a]) => a);
    if (busy(local)) { toast(t('rn.busy')); return; }
    const dirty = local.filter(f => f.dirty).length;
    if (dirty && !confirm(t('dx.del.many', { n: list.length }) + '\n' + t('rm.dirty', { n: dirty }))) return;
    for (const [x, a] of found) {
      await patch(x.id, { trashed: true });
      count++;
      gone.push(...a);
      if (x.folder) dropDirIds(at + '/' + clean(x.name));
    }
  } catch (e) { toast(M.errMsg(e)); }
  finally {
    button.disabled = false;
    if (count) {
      changed();
      if (gone.length) M.remove(gone.map(f => f.path), true);
      setPicking(false);
      await load(stack);
      toast(t('dd.done', { n: count }));
    }
  }
}
$('#dx-sel').addEventListener('click', () => { fold(false); setPicking(!picking); });
function paint() {
  const had = box.contains(document.activeElement);
  const keep = had ? (pendingFocus || (document.activeElement.closest('.dx-row') || {}).dataset?.id) : null;
  pendingFocus = null;
  const ul = el('ul', 'dx-list'), act = M.cur(), only = M.isMdOnly();
  const shown = items.filter(x => x.folder || !only || M.isMd(x.name));
  for (const x of shown) {
    const li = el('li', 'dx-row' + (x.folder ? ' dir' : '') + (act && act.src.id === x.id ? ' on' : ''));
    const main = btn('dx-main'), more = btn('dx-more', t('dx.menu') + ': ' + x.name);
    li.dataset.id = x.id;
    rowItem.set(li, x);
    main.title = x.name + (x.modifiedTime ? ' · ' + new Date(x.modifiedTime).toLocaleString(M.lang()) : '');
    main.append(ic(x.folder ? 'folder' : 'file-text'), el('span', 'dx-name', x.name), el('span', 'dx-date', x.modifiedTime ? fmtDate(x.modifiedTime) : ''));
    if (x.folder) main.addEventListener('click', () => picking ? toggle(x.id) : load(stack.concat({ id: x.id, name: x.name })));
    else main.addEventListener('click', () => picking ? toggle(x.id) : openable(x) && openFile(x));
    if (!x.folder && !openable(x)) main.disabled = !picking;
    if (picking) {
      const c = el('input', 'pk');
      c.type = 'checkbox';
      c.value = x.id;
      c.checked = picked.has(x.id);
      c.setAttribute('aria-label', x.name);
      c.addEventListener('change', () => toggle(x.id));
      li.append(c);
    }
    more.append(ic('ellipsis'));
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', e => { e.stopPropagation(); showMenu(more, x); });
    li.addEventListener('contextmenu', e => { e.preventDefault(); showMenu(more, x, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined); });
    li.append(main);
    if (x.folder) { main.querySelector('.dx-name').after(el('small', 'dir-count')); fillCount(li, x.id); }
    if (!picking) li.append(more);
    ul.append(li);
  }
  if (!shown.length) {
    const li = el('li', 'dx-empty', t(items.length ? 'tree.nomd' : 'dx.empty'));
    if (items.length) {
      const rb = btn('btn tree-reset');
      rb.textContent = t('tree.showall');
      rb.addEventListener('click', () => M.setMdOnly(false, true));
      li.append(' ', rb);
    }
    ul.append(li);
  }
  box.replaceChildren(...[crumbs(stack, st => load(st)), picking && pickBar(), ul].filter(Boolean));
  if (picking) syncPick();
  box.dataset.path = pathOf(stack);
  if (had) {
    const tgt = (keep && box.querySelector(`.dx-row[data-id="${keep}"] .dx-main`)) || box.querySelector('.dx-row .dx-main') || box.querySelector('.dx-crumb[aria-current]');
    if (tgt) tgt.focus();
  }
}
let loadSeq = 0;
const counts = new Map();
// Direct files per folder; a count cut off by the page limit shows as "99+".
async function countFiles(ids) {
  const n = new Map();
  for (let i = 0; i < ids.length; i += 40) {
    const batch = ids.slice(i, i + 40), q = `(${batch.map(id => `'${id}' in parents`).join(' or ')}) and trashed=false and mimeType!='application/vnd.google-apps.folder'`;
    let page = '', left = 5;
    do {
      const p = new URLSearchParams({ q, pageSize: 1000, pageToken: page, fields: 'nextPageToken,files(parents)' });
      const j = await (await D.dapi(`${D.G}/files?${p}`)).json();
      for (const f of j.files || []) for (const id of f.parents || []) n.set(id, (n.get(id) || 0) + 1);
      page = j.nextPageToken || '';
    } while (page && --left);
    if (page) batch.forEach(id => n.set(id, 100));
  }
  return n;
}
// Counts arrive after the list is drawn; a failure just leaves folders unlabelled.
async function showCounts(list) {
  const ids = list.filter(x => x.folder).map(x => x.id);
  try {
    const n = await countFiles(ids);
    ids.forEach(id => counts.set(id, n.get(id) || 0));
    ids.forEach(id => fillCount(box.querySelector(`.dx-row.dir[data-id="${CSS.escape(id)}"]`), id));
  } catch {}
}
function fillCount(row, id) {
  const el = row?.querySelector('.dir-count'), n = counts.get(id);
  if (el) el.textContent = n ? t(n === 1 ? 'n.file' : 'n.files', { n: n > 99 ? '99+' : n }) : '';
}
// Spinner on the folder row being opened; no id clears it.
function markLoading(id) {
  box.querySelectorAll('.dx-row.loading').forEach(r => r.classList.remove('loading'));
  if (id) box.querySelector(`.dx-row.dir[data-id="${CSS.escape(id)}"]`)?.classList.add('loading');
}
async function load(st = stack, silent) {
  if (silent && (menuEl || document.querySelector('.dx-dlg'))) { stale = true; return; }
  const n = ++loadSeq;
  if (!silent) { box.setAttribute('aria-busy', 'true'); markLoading(st[st.length - 1].id); }
  let list;
  try {
    if (silent) await D.driveToken(true);
    list = await listAt(st);
  } catch (e) {
    if (n === loadSeq) { box.setAttribute('aria-busy', 'false'); markLoading(); if (silent && e.message === 'login') M.driveUI.reset(); else if (silent) stale = true; else toast(M.errMsg(e)); }
    return;
  }
  if (n !== loadSeq) return;
  box.setAttribute('aria-busy', 'false');
  markLoading();
  stale = false;
  lastAt = Date.now();
  if (st[st.length - 1].id !== here().id) picked.clear();
  stack = st;
  items = list;
  paint();
  showCounts(list);
}
function fold(on) {
  folded = on;
  wrapEl.classList.toggle('fold', on);
  foldBtn.setAttribute('aria-expanded', String(!on));
  if (!on && stale && !signedOut()) load(stack, true);
}
const refresh = () => {
  changed();
  if (signedOut()) return;
  if (folded) { stale = true; return; }
  load(stack, true);
};
const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 1500); };
function markActive() {
  const a = M.cur();
  for (const li of box.querySelectorAll('.dx-row')) li.classList.toggle('on', !!(a && a.src.id && li.dataset.id === a.src.id));
}
const openFile = x => D.importDrive(x, x.path).then(f => M.openTab(f.path)).catch(e => toast(M.errMsg(e)));

function pick(o) {
  return new Promise(res => {
    const dlg = el('dialog', 'dx-dlg'), h = el('h3', '', o.title), body = el('div', 'dx-body'), foot = el('div', 'dx-foot');
    const nb = btn('btn grow'), cb = btn('btn'), ok = btn('btn primary');
    let st = stack.slice(), list = [], n = 0, done = false, made = false, dirIdsShown = [];
    h.id = 'dx-t';
    dlg.setAttribute('aria-labelledby', 'dx-t');
    nb.append(ic('folder-plus'), el('span', '', t('dx.newfolder')));
    cb.textContent = t('dx.cancel');
    ok.textContent = o.ok;
    foot.append(nb, cb, ok);
    dlg.append(h, body, foot);
    const finish = v => { if (done) return; done = true; res(v); if (dlg.open) dlg.close(); };
    const draw = () => {
      const ul = el('ul', 'dx-list'), dirs = list.filter(x => x.folder && !(o.exclude || []).includes(x.id));
      for (const x of dirs) {
        const li = el('li', 'dx-row dir'), b = btn('dx-main');
        b.append(ic('folder'), el('span', 'dx-name', x.name));
        b.addEventListener('click', () => go(st.concat({ id: x.id, name: x.name })));
        li.append(b);
        ul.append(li);
      }
      if (!dirs.length) ul.append(el('li', 'dx-empty', t('dx.nofolders')));
      dirIdsShown = dirs.map(x => x.id);
      body.replaceChildren(crumbs(st, go), ul);
    };
    async function go(next) {
      const k = ++n;
      body.setAttribute('aria-busy', 'true');
      body.querySelectorAll('.dx-row').forEach((r, i) => r.classList.toggle('loading', dirIdsShown[i] === next[next.length - 1].id));
      try {
        const l = await listAt(next);
        if (k !== n || done) return;
        list = l;
        st = next;
        draw();
      } catch (e) { if (k === n) toast(M.errMsg(e)); }
      body.setAttribute('aria-busy', 'false');
    }
    nb.addEventListener('click', async () => {
      const v = prompt(t('dx.folder.p'), ''), name = v === null ? '' : v.trim();
      if (!name) return;
      if (!validName(name)) { toast(t('rn.invalid')); return; }
      if (list.some(x => x.name === name)) { toast(t('dx.exists')); return; }
      try {
        await mkdir(st[st.length - 1].id, name);
        made = true;
        changed();
        await go(st);
      } catch (e) { toast(M.errMsg(e)); }
    });
    cb.addEventListener('click', () => finish(null));
    ok.addEventListener('click', () => finish({ id: st[st.length - 1].id, path: pathOf(st), name: st[st.length - 1].name, names: new Set(list.map(x => x.name)) }));
    dlg.addEventListener('click', e => { if (e.target === dlg) finish(null); });
    dlg.addEventListener('close', () => { finish(null); dlg.remove(); if (made || stale) refresh(); });
    document.body.append(dlg);
    dlg.showModal();
    go(st);
  });
}
async function mkdir(parent, name) {
  const r = await D.dapi(`${D.G}/files?fields=id,name`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: D.FOLDER, parents: [parent] }) });
  return r.json();
}
const patch = (id, body, q = '') => D.dapi(`${D.G}/files/${id}?fields=${D.GF}${q}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const here = () => stack[stack.length - 1];
const busy = list => list.some(f => D.busy(f.path));

async function newFolder() {
  const v = prompt(t('dx.folder.p'), ''), name = v === null ? '' : v.trim();
  if (!name) return;
  if (!validName(name)) { toast(t('rn.invalid')); return; }
  if (items.some(x => x.name === name)) { toast(t('dx.exists')); return; }
  try {
    await D.driveToken();
    await mkdir(here().id, name);
    changed();
    await load(stack);
    toast(t('dx.created', { n: name }));
  } catch (e) { toast(M.errMsg(e)); }
}
// Drive's fixed permission id for "anyone with the link".
const ANYONE = 'anyoneWithLink';
const isPublic = x => !!x.permissionIds?.includes(ANYONE);
async function publish(x) {
  if (!confirm(t(x.folder ? 'dx.pub.folder' : 'dx.pub.file', { n: x.name }))) return;
  try {
    await D.dapi(`${D.G}/files/${enc(x.id)}/permissions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'anyone', role: 'reader' }) });
    x.permissionIds = [...(x.permissionIds || []), ANYONE];
    await copyLink(x, 'dx.pub.done');
  } catch (e) { toast(M.errMsg(e)); }
}
async function unpublish(x) {
  try {
    await D.dapi(`${D.G}/files/${enc(x.id)}/permissions/${ANYONE}`, { method: 'DELETE' });
    x.permissionIds = x.permissionIds.filter(id => id !== ANYONE);
    toast(t('dx.unpub.done', { n: x.name }));
  } catch (e) { toast(M.errMsg(e)); }
}
// Copies the link only; sharing permissions stay as they are. The link comes with the listing, so the
// clipboard write still happens inside the click (Safari rejects it after a network round trip).
async function copyLink(x, done = 'dx.link.done') {
  const url = x.webViewLink || (x.folder ? `https://drive.google.com/drive/folders/${enc(x.id)}` : `https://drive.google.com/file/d/${enc(x.id)}/view`);
  toast(await M.clip(url) ? t(done, { n: x.name }) : t('dx.link.fail'));
}
async function rename(x) {
  const v = prompt(t('dx.rename.p'), x.name), n = v === null ? '' : v.trim();
  if (!n || n === x.name) return;
  if (!validName(n)) { toast(t('rn.invalid')); return; }
  if (items.some(y => y.name === n)) { toast(t('dx.exists')); return; }
  try {
    const a = await affected(x);
    if (busy(a)) { toast(t('rn.busy')); return; }
    const m = await patch(x.id, { name: n });
    const dir = pathOf(stack);
    let pairs;
    if (x.folder) {
      const from = dir + '/' + clean(x.name), to = dir + '/' + clean(n);
      dropDirIds(from);
      pairs = remap(a, from, to);
    } else {
      a.forEach(f => { f.src = { ...f.src, ...D.stamp(m) }; });
      pairs = a.map(f => [f.path, M.dirOf(f.path) + '/' + clean(n)]);
    }
    changed();
    if (pairs.length) D.rekeyMany(pairs);
    await load(stack);
    toast(t('dx.renamed', { n }));
  } catch (e) { toast(M.errMsg(e)); }
}
// Moves one Drive item and returns the workspace path pairs to rekey.
async function moveOne(x, a, dest, src) {
  par.delete(x.id);
  const old = await parentsOf(x.id);
  const m = await patch(x.id, {}, `&addParents=${enc(dest.id)}&removeParents=${enc(old.join(','))}`);
  const from = src + '/' + clean(x.name), to = dest.path + '/' + clean(x.name);
  if (x.folder) { dropDirIds(from); return remap(a, from, to); }
  a.forEach(f => { f.src = { ...f.src, ...D.stamp(m) }; });
  return a.map(f => [f.path, to]);
}
async function moveMany(list, button) {
  const src = pathOf(stack), from = here().id;
  const dest = await pick({ title: t('dx.pick.moven', { n: list.length }), ok: t('dx.here.move'), exclude: list.filter(x => x.folder).map(x => x.id) });
  if (!dest) return;
  if (dest.id === from) { toast(t('dx.same')); return; }
  button.disabled = true;
  let moved = 0, skipped = 0;
  try {
    const found = [];
    for (const x of list) found.push([x, await affected(x)]);
    if (busy(found.flatMap(([, a]) => a))) { toast(t('rn.busy')); return; }
    for (const [x, a] of found) {
      const to = dest.path + '/' + clean(x.name);
      // Never create a duplicate name or overwrite an open workspace file.
      if (dest.names.has(x.name) || S.files.has(to) || a.some(f => S.files.has(to + f.path.slice((src + '/' + clean(x.name)).length)))) { skipped++; continue; }
      const pairs = await moveOne(x, a, dest, src);
      dest.names.add(x.name);
      moved++;
      if (pairs.length) D.rekeyMany(pairs);
    }
  } catch (e) { toast(M.errMsg(e)); }
  finally {
    button.disabled = false;
    if (moved) {
      changed();
      setPicking(false);
      await load(stack);
    }
    if (moved || skipped) toast(t(skipped ? 'dx.movedskip' : 'dx.moved', { n: moved, s: skipped, d: dest.name }));
  }
}
async function move(x) {
  const dest = await pick({ title: t('dx.pick.move', { n: x.name }), ok: t('dx.here.move'), exclude: x.folder ? [x.id] : [] });
  if (!dest) return;
  if (dest.id === here().id) { toast(t('dx.same')); return; }
  if (dest.names.has(x.name)) { toast(t('dx.exists')); return; }
  try {
    const a = await affected(x);
    if (busy(a)) { toast(t('rn.busy')); return; }
    const pairs = await moveOne(x, a, dest, pathOf(stack));
    changed();
    if (pairs.length) D.rekeyMany(pairs);
    await load(stack);
    toast(t('dx.moved', { n: x.name, d: dest.name }));
  } catch (e) { toast(M.errMsg(e)); }
}
async function trash(x, yes) {
  try {
    const a = await affected(x);
    if (busy(a)) { toast(t('rn.busy')); return; }
    const dirty = a.filter(f => f.dirty).length;
    if ((!yes || dirty) && !confirm(t(x.folder ? 'dx.del.folder' : 'dx.del.file', { n: x.name }) + (dirty ? '\n' + t('rm.dirty', { n: dirty }) : ''))) return;
    await patch(x.id, { trashed: true });
    if (x.folder) dropDirIds(pathOf(stack) + '/' + clean(x.name));
    changed();
    if (a.length) M.remove(a.map(f => f.path), true);
    await load(stack);
    toast(t('dd.done', { n: x.name }));
  } catch (e) { toast(M.errMsg(e)); }
}
async function saveCopy(f, dest) {
  if (!f) { toast(t('dx.nofile')); return; }
  if (f.src.type === 'github' && f.src.state !== 'loaded') { toast(t('msg.unsupported')); return; }
  try {
    await D.driveToken();
    D.dirIds.set(dest.path, dest.id);
    const names = new Set((await D.DriveSource.list(dest.path)).map(x => x.name));
    let name = base(f.path);
    if (names.has(name) || S.files.has(dest.path + '/' + name)) {
      const i = name.lastIndexOf('.'), a = i > 0 ? name.slice(0, i) : name, b = i > 0 ? name.slice(i) : '';
      let k = 2;
      while (names.has(`${a}-${k}${b}`) || S.files.has(`${dest.path}/${a}-${k}${b}`)) k++;
      name = `${a}-${k}${b}`;
    }
    const g = { path: dest.path + '/' + name, content: f.content, src: { type: 'drive' }, dirty: true, updated: Date.now() };
    S.files.set(g.path, g);
    try { await D.DriveSource.write(g.path, g.content, true, dest.id); }
    catch (e) { S.files.delete(g.path); throw e; }
    g.dirty = false;
    M.persist(g);
    changed();
    toast(t('msg.saved', { n: name }));
    M.openTab(g.path);
    refreshIfOpen();
  } catch (e) { toast(M.errMsg(e)); }
}
async function saveAs(f) {
  if (!f) return;
  const dest = await pick({ title: t('dx.pick.save', { n: base(f.path) }), ok: t('dx.here.save') });
  if (dest) await saveCopy(f, dest);
}

$('#dx-new').addEventListener('click', newFolder);
$('#dx-refresh').addEventListener('click', () => { changed(); load(stack); });
$('#dx-save').addEventListener('click', () => { const f = M.cur(); if (f) saveCopy(f, { id: here().id, path: pathOf(stack) }); else toast(t('dx.nofile')); });
foldBtn.addEventListener('click', () => { fold(!folded); M.LS.set('mdstudio-dfold', folded ? '1' : '0'); });

box.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey || !(e.target.classList.contains('dx-main') || e.target.classList.contains('dx-more'))) return;
  const row = e.target.closest('.dx-row'), rows = [...box.querySelectorAll('.dx-row')], i = rows.indexOf(row), x = rowItem.get(row);
  const go = r => { if (r) { e.preventDefault(); r.querySelector('.dx-main').focus(); } };
  if (e.key === 'ArrowDown') go(rows[i + 1]);
  else if (e.key === 'ArrowUp') go(rows[i - 1]);
  else if (e.key === 'Home') go(rows[0]);
  else if (e.key === 'End') go(rows[rows.length - 1]);
  else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && stack.length > 1) { e.preventDefault(); pendingFocus = stack[stack.length - 1].id; load(stack.slice(0, -1)); }
  else if (e.key === 'ArrowRight' && x && x.folder) { e.preventDefault(); load(stack.concat({ id: x.id, name: x.name })); }
  else if (e.key === 'F2' && x) { e.preventDefault(); rename(x); }
  else if (e.key === 'Delete' && x) { e.preventDefault(); trash(x); }
});
const wake = () => { if (document.visibilityState === 'visible' && !signedOut() && Date.now() - lastAt > 5000) refresh(); };
document.addEventListener('visibilitychange', wake);
addEventListener('online', () => { if (!signedOut()) refresh(); else D.driveToken(true).then(restoreView).catch(() => {}); });
const prevRender = M.afterRender;
M.afterRender = () => { if (prevRender) prevRender(); markActive(); };

M.driveUI = {
  open: () => { setSigned(true); fold(false); return load(stack); },
  refresh,
  soon,
  repaint: () => { if (!signedOut() && items.length) paint(); },
  reset: () => { stack = [ROOT]; items = []; picking = false; picked.clear(); $('#dx-sel').setAttribute('aria-pressed', false); stale = false; par.clear(); closeMenu(); box.replaceChildren(); setSigned(false); fold(false); },
  saveAs
};
const restoreView = async () => {
  const keep = M.LS.get('mdstudio-dfold') === '1';
  await M.driveUI.open();
  if (keep) fold(true);
};
fold(M.LS.get('mdstudio-dfold') === '1');
// Restore an existing session; otherwise show the signed-out panel (no redirect).
D.driveToken(true).then(restoreView).catch(() => setSigned(false));
})();
