(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LS = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let lang = LS.get('mdstudio-lang', /^id/i.test(navigator.language) ? 'id' : 'en');
let theme = LS.get('mdstudio-theme', 'dark') === 'light' ? 'light' : 'dark';
const ACCENTS = ['lime', 'blue', 'pink', 'amber', 'violet'];
let accent = ACCENTS.includes(LS.get('mdstudio-accent', 'lime')) ? LS.get('mdstudio-accent', 'lime') : 'lime';
const t = (k, v = {}) => {
  const e = T[k];
  let s = e ? (e[lang] || e.en) : k;
  for (const x in v) s = s.replace('{' + x + '}', () => v[x]);
  return s;
};

const DB = (() => {
  let db;
  const open = () => db ? Promise.resolve(db) : new Promise((res, rej) => {
    const r = indexedDB.open('mdstudio', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files', { keyPath: 'path' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => { db = r.result; res(db); };
    r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const x = d.transaction(store, mode);
      const rq = fn(x.objectStore(store));
      x.oncomplete = () => res(rq.result);
      x.onerror = () => rej(x.error);
      x.onabort = () => rej(x.error);
    });
  };
  return {
    all: () => tx('files', 'readonly', s => s.getAll()),
    put: f => tx('files', 'readwrite', s => s.put(f)),
    delMany: ps => tx('files', 'readwrite', s => { ps.forEach(p => s.delete(p)); return {}; }),
    putMany: fs => tx('files', 'readwrite', s => { fs.forEach(f => s.put(f)); return {}; }),
    getMeta: k => tx('meta', 'readonly', s => s.get(k)),
    setMeta: (k, v) => tx('meta', 'readwrite', s => s.put(v, k))
  };
})();

const S = { files: new Map(), tabs: [], active: null };
const handles = new Map();
const dirs = new Map();
const hasFS = 'showOpenFilePicker' in window;
const BIN = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|7z|woff2?|ttf|otf|avif|mp[34]|m4[av]|mov|webm|og[gva]|wav|flac|wasm|exe)$/i;
const MAXB = 1048576;
const MAXN = 300;
const LMAP = { js: 'javascript', mjs: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', yml: 'yaml', html: 'xml', htm: 'xml', vue: 'xml', rs: 'rust', kt: 'kotlin' };
const isMd = p => /\.(md|markdown|mdx)$/i.test(p);
// Plain text (LICENSE, notes, .env, *.txt): shown wrapped and unhighlighted.
const isPlain = p => /^(\.?[^.]+|.*\.(txt|text|log))$/i.test(p.slice(p.lastIndexOf('/') + 1));
const base = p => p.slice(p.lastIndexOf('/') + 1);
const ext = p => (/\.([^./]+)$/.exec(base(p)) || [, ''])[1].toLowerCase();
const cur = () => S.files.get(S.active);
const uniq = p => {
  if (!S.files.has(p)) return p;
  const i = p.lastIndexOf('.');
  const dot = i > p.lastIndexOf('/');
  const a = dot ? p.slice(0, i) : p, b = dot ? p.slice(i) : '';
  let n = 2;
  while (S.files.has(`${a}-${n}${b}`)) n++;
  return `${a}-${n}${b}`;
};

const persist = f => DB.put(f).catch(() => DB.put({ ...f, src: { type: f.src.type } })).catch(() => {});
const saveUI = () => DB.setMeta('ui', { tabs: S.tabs, active: S.active }).catch(() => {});
function addFile(path, content, src = { type: 'draft' }, dirty = false) {
  path = uniq(path);
  const f = { path, content, src, dirty, updated: Date.now() };
  S.files.set(path, f);
  persist(f);
  return f;
}

function download(name, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  a.download = base(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function walk(dir, prefix, out) {
  for await (const [n, h] of dir.entries()) {
    if (n === '.git' || n === 'node_modules') continue;
    if (h.kind === 'directory') await walk(h, prefix + n + '/', out);
    else out.push({ path: prefix + n, handle: h });
  }
}
const LocalSource = {
  async list(path = '') {
    const out = [];
    for (const [root, d] of dirs) await walk(d, root + '/', out);
    out.forEach(e => handles.set(e.path, e.handle));
    return out.map(e => e.path).filter(p => p.startsWith(path));
  },
  async read(path) {
    const h = handles.get(path);
    if (!h) throw new Error('no handle');
    const file = await h.getFile();
    if (file.size > MAXB) throw new Error('too large');
    return file.text();
  },
  async write(path, content) {
    const h = handles.get(path);
    if (!h) { download(path, content); return 'download'; }
    const o = { mode: 'readwrite' };
    if (await h.queryPermission(o) !== 'granted' && await h.requestPermission(o) !== 'granted') throw new Error('denied');
    const w = await h.createWritable();
    await w.write(content);
    await w.close();
    return 'file';
  }
};

const G = 'https://www.googleapis.com/drive/v3', GU = 'https://www.googleapis.com/upload/drive/v3';
const GF = 'id,name,modifiedTime,version,mimeType,size,md5Checksum,webViewLink,permissionIds';
const FOLDER = 'application/vnd.google-apps.folder';
let tok = null;
const dirIds = new Map([['drive', 'root']]);
// Signed-out buttons say "Log in"; "Manage Drive" appears only once signed in.
function setDriveAuth(on) {
  const key = on ? 'w.drive.go' : 'w.drive.login';
  document.querySelectorAll('[data-i18n="w.drive.go"], [data-i18n="w.drive.login"]').forEach(el => { el.dataset.i18n = key; el.textContent = t(key); });
  document.querySelectorAll('.drive-manage').forEach(el => { el.hidden = !on; });
  if (!on) showDriveMail('');
  else if ($('#dx-mail')?.hidden) loadDriveMail();
}
// Account shown in the sidebar Drive header, mirroring the Notes header.
function showDriveMail(email) {
  const el = $('#dx-mail');
  if (!el) return;
  el.textContent = el.title = email;
  el.hidden = !email;
}
let mailBusy = false;
async function loadDriveMail() {
  if (mailBusy) return;
  mailBusy = true;
  try {
    const r = await dapi(G + '/about?fields=user(emailAddress)', { signal: AbortSignal.timeout(10000) });
    const email = (await r.json()).user?.emailAddress || '';
    if (tok) showDriveMail(email); // signed out while the request was in flight
  } catch (e) {
    console.warn('drive account lookup failed', e.message);
  } finally {
    mailBusy = false;
  }
}
async function driveToken(quiet) {
  if (tok && tok.exp > Date.now() + 30000) return tok.value;
  // Internet first: only a server that actually answered can be blamed.
  if (!navigator.onLine) throw new Error('offline');
  const r = await fetch('/api/auth/token', { method: 'POST', headers: { 'X-Requested-With': 'mdstudio' } }).catch(() => null);
  if (!r) throw new Error('offline');
  if (r.status === 401) { setDriveAuth(false); if (!quiet) location.assign('/api/auth/login'); throw new Error('login'); }
  if (!r.ok) throw new Error(r.status === 500 ? 'nocfg' : 'nobackend');
  const j = await r.json();
  tok = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  setDriveAuth(true);
  return tok.value;
}
async function dapi(url, o = {}, retry = true) {
  const r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + await driveToken() } });
  if (r.status === 401 && retry) { tok = null; return dapi(url, o, false); }
  if (!r.ok) throw new Error('drive ' + r.status);
  return r;
}
const dmeta = async id => (await dapi(`${G}/files/${id}?fields=${GF}`)).json();
const mimeOf = p => isMd(p) ? 'text/markdown' : 'text/plain';
const stamp = m => ({ version: m.version, modifiedTime: m.modifiedTime, md5: m.md5Checksum });
async function remoteChanged(f, content) {
  const m = await dmeta(f.src.id);
  const same = m.md5Checksum && f.src.md5 ? m.md5Checksum === f.src.md5 : m.modifiedTime === f.src.modifiedTime;
  if (same) return false;
  const txt = await (await dapi(`${G}/files/${f.src.id}?alt=media`)).text();
  return txt !== content;
}
const DriveSource = {
  async list(path = 'drive') {
    const q = encodeURIComponent(`'${dirIds.get(path) ?? 'root'}' in parents and trashed=false`);
    const out = [];
    let pt = '';
    for (let i = 0; i < 5; i++) {
      const r = await (await dapi(`${G}/files?q=${q}&orderBy=folder,name&pageSize=200&fields=nextPageToken,files(${GF})${pt}`)).json();
      for (const x of r.files) {
        const p = path + '/' + x.name.replace(/\//g, '_'), folder = x.mimeType === FOLDER;
        if (folder) dirIds.set(p, x.id);
        out.push({ ...x, folder, path: p });
      }
      if (!r.nextPageToken) break;
      pt = '&pageToken=' + encodeURIComponent(r.nextPageToken);
    }
    return out;
  },
  async read(path) {
    const f = S.files.get(path), m = await dmeta(f.src.id);
    if (+m.size > MAXB) throw new Error('skip');
    const text = await (await dapi(`${G}/files/${f.src.id}?alt=media`)).text();
    f.src = { ...f.src, ...stamp(m) };
    return text;
  },
  async write(path, content, force, parent) {
    const f = S.files.get(path), id = f.src.id, ct = mimeOf(path) + ';charset=UTF-8';
    if (id && !force && await remoteChanged(f, content)) { const e = new Error('conflict'); e.conflict = true; throw e; }
    let r;
    if (id) r = await dapi(`${GU}/files/${id}?uploadType=media&fields=${GF}`, { method: 'PATCH', headers: { 'Content-Type': ct }, body: content });
    else {
      const bd = 'mdstudio' + Date.now().toString(36);
      const meta = JSON.stringify({ name: base(path), mimeType: mimeOf(path), ...(parent && { parents: [parent] }) });
      r = await dapi(`${GU}/files?uploadType=multipart&fields=${GF}`, {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + bd },
        body: `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${bd}\r\nContent-Type: ${ct}\r\n\r\n${content}\r\n--${bd}--`
      });
    }
    const m = await r.json();
    f.src = { type: 'drive', id: m.id, ...stamp(m) };
    return m;
  }
};
const EM = { nocfg: 'msg.nodrive', nobackend: 'msg.nobackend', login: 'msg.login', offline: 'msg.offline', skip: 'msg.unsupported' };
function errMsg(e) { return t(e.conflict ? 'msg.conflictno' : EM[e.message] || (navigator.onLine ? 'msg.err' : 'msg.offline')); }

async function importLocal(path, handle) {
  handles.set(path, handle);
  const old = S.files.get(path);
  if (old && old.src.type === 'local') {
    if (old.dirty) return old;
    old.content = await LocalSource.read(path);
    old.src.handle = handle;
    persist(old);
    return old;
  }
  return addFile(path, await LocalSource.read(path), { type: 'local', handle });
}
async function openFiles() {
  if (!hasFS) { $('#file-in').click(); return; }
  try {
    let last, n = 0, skipped = 0;
    for (const h of await showOpenFilePicker({ multiple: true })) {
      let p = h.name;
      const o = S.files.get(p);
      if (o && o.src.handle && !(await o.src.handle.isSameEntry(h))) p = uniq(p);
      try { last = await importLocal(p, h); n++; } catch { skipped++; }
    }
    done(last, n, skipped);
  } catch (e) { if (e.name !== 'AbortError') toast(t('msg.err')); }
}
async function openFolder() {
  try {
    const d = await showDirectoryPicker({ mode: 'readwrite' });
    dirs.set(d.name, d);
    let first, n = 0, skipped = 0;
    for (const p of await LocalSource.list(d.name + '/')) {
      if (BIN.test(p) || n >= MAXN) { skipped++; continue; }
      try { const f = await importLocal(p, handles.get(p)); if (!first || /^[^/]+\/readme\.md$/i.test(p)) first = f; n++; } catch { skipped++; }
    }
    done(first, n, skipped);
  } catch (e) { if (e.name !== 'AbortError') toast(t('msg.err')); }
}
async function importDrive(m, path) {
  if (m.mimeType.startsWith('application/vnd.google-apps') || BIN.test(m.name)) throw new Error('skip');
  let f = [...S.files.values()].find(x => x.src.id === m.id);
  const fresh = !f;
  if (f && f.dirty) return f;
  if (fresh) { f = { path: uniq(path), content: '', src: { type: 'drive', id: m.id }, dirty: false, updated: Date.now() }; S.files.set(f.path, f); }
  try { f.content = await DriveSource.read(f.path); } catch (e) { if (fresh) S.files.delete(f.path); throw e; }
  persist(f);
  return f;
}
async function openDrive() {
  try {
    await driveToken();
    if (!window.MD || !MD.driveUI) throw new Error(navigator.onLine ? 'nobackend' : 'offline');
    await MD.driveUI.open();
    app.classList.add('tree-open');
  } catch (e) { toast(errMsg(e)); }
}
async function saveDrive(f, copy) {
  let g = f;
  if (copy && f.src.type !== 'drive') {
    g = { path: uniq('drive/' + base(f.path)), content: f.content, src: { type: 'drive' }, dirty: true, updated: Date.now() };
    S.files.set(g.path, g);
  }
  try {
    try { await DriveSource.write(g.path, g.content); }
    catch (e) { if (!e.conflict || !confirm(t('msg.conflict'))) throw e; await DriveSource.write(g.path, g.content, true); }
  } catch (e) { if (g !== f) S.files.delete(g.path); throw e; }
  g.dirty = false;
  persist(g);
  if (window.MD && MD.driveUI) MD.driveUI.soon();
  return g;
}
const saving = new Set(), timers = new Map(), paused = new Map();
let auto = LS.get('mdstudio-auto', '1') === '1';
function syncState() {
  const f = cur(), el = $('#sync');
  $('#btn-rename').disabled = $('#btn-copy').disabled = $('#btn-dup').disabled = !f;
  $('#btn-ddel').disabled = !(f && f.src.type === 'drive' && f.src.id);
  if (!f || f.src.type !== 'drive') { el.textContent = ''; delete el.dataset.s; return; }
  const st = !navigator.onLine ? 'off' : saving.has(f.path) ? 'syncing' : paused.get(f.path) || (auto ? (f.dirty ? 'syncing' : 'synced') : (f.dirty ? 'unsaved' : 'saved'));
  el.dataset.s = st;
  el.textContent = t('sync.drive') + ' · ' + t('sync.' + st);
}
function sched(f, ms = 2000) {
  clearTimeout(timers.get(f.path));
  if (auto && f.src.type === 'drive' && !paused.has(f.path)) timers.set(f.path, setTimeout(() => autoDrive(f), ms));
}
async function autoDrive(f) {
  timers.delete(f.path);
  if (!auto || !f.dirty || f.src.type !== 'drive' || saving.has(f.path) || paused.has(f.path)) return;
  if (!navigator.onLine) { syncState(); return; }
  saving.add(f.path);
  syncState();
  const c = f.content;
  let retry = false;
  try {
    await driveToken(true);
    await DriveSource.write(f.path, c);
    if (f.content === c) f.dirty = false;
    persist(f);
    renderTabs();
    renderTree();
  } catch (e) {
    if (e.conflict) { paused.set(f.path, 'conflict'); toast(t('msg.conflictno')); }
    else if (e.message === 'login') paused.set(f.path, 'login');
    else retry = true;
  } finally {
    saving.delete(f.path);
    if (f.dirty && !paused.has(f.path)) sched(f, retry ? 10000 : 2000);
    syncState();
  }
}
async function onPicked(files) {
  let last, n = 0, skipped = 0;
  for (const file of files) {
    if (file.size > MAXB || BIN.test(file.name)) { skipped++; continue; }
    const text = await file.text();
    if (text.includes('\0')) { skipped++; continue; }
    last = addFile(file.name, text, { type: 'local' });
    n++;
  }
  done(last, n, skipped);
}
function done(f, n, skipped) {
  toast(t('msg.opened', { n }) + (skipped ? t('msg.skipped', { n: skipped }) : ''));
  if (f) openTab(f.path); else renderAll();
}
async function save(f = cur(), toDrive = false, device = false) {
  if (!f) return;
  try {
    if (device && (f.src.type === 'drive' || f.src.type === 'github')) { download(f.path, f.content); toast(t('msg.downloaded', { n: base(f.path) })); return; }
    if (f.src.type === 'github' && !toDrive) { toast(t('msg.ghsave')); return; }
    if (toDrive && f.src.type !== 'drive' && window.MD && MD.driveUI) { await driveToken(); await MD.driveUI.saveAs(f); return; }
    if (toDrive || f.src.type === 'drive') {
      saving.add(f.path);
      let g;
      try { g = await saveDrive(f, toDrive); } finally { saving.delete(f.path); }
      paused.delete(g.path);
      toast(t('msg.saved', { n: base(g.path) }));
      if (g !== f) openTab(g.path); else { renderTabs(); renderTree(); syncState(); }
      return;
    }
    if (!handles.has(f.path) && window.showSaveFilePicker) {
      const h = await showSaveFilePicker({ suggestedName: base(f.path) });
      handles.set(f.path, h);
      f.src = { type: 'local', handle: h };
    }
    const r = await LocalSource.write(f.path, f.content);
    f.dirty = false;
    persist(f);
    renderTabs();
    renderTree();
    toast(t(r === 'file' ? 'msg.saved' : 'msg.downloaded', { n: base(f.path) }));
  } catch (e) { if (e.name !== 'AbortError') toast(errMsg(e)); }
}
async function newFile() {
  const n = prompt(t('prompt.name'), 'untitled.md');
  if (!n) return;
  const p = n.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || /(^|\/)\.\.?(\/|$)/.test(p)) return;
  await openTab(addFile(p, '', { type: 'draft' }, true).path);
  ta.focus();
}

const app = $('#app'), ta = $('#ta'), hlc = $('#hl code'), wrap = $('#wrap'), pv = $('#pv'), doc = $('#doc'), tree = $('#tree'), dwrap = $('#dwrap'), dtree = $('#dtree'), tabsEl = $('#tabs'), status = $('#status');
let toastT;
function toast(m) {
  status.textContent = m;
  clearTimeout(toastT);
  toastT = setTimeout(() => { status.textContent = ''; }, 3500);
}

function parseFM(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { fm: {}, body: src };
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$/.exec(line);
    if (k) fm[k[1].toLowerCase()] = k[2].replace(/^["']|["']$/g, '').toLowerCase();
  }
  return { fm, body: src.slice(m[0].length) };
}

const SAN = { FORBID_ATTR: ['style'], FORBID_TAGS: ['style'] };
const VIDEO_RE = /\.(?:mp4|m4v|webm|ogv|mov)(?:[?#]|$)/i, AUDIO_RE = /\.(?:mp3|m4a|wav|ogg|oga|flac)(?:[?#]|$)/i;
const INLINE_MEDIA = /^data:(?:image\/(?:png|jpe?g|gif|webp|bmp)|(?:video|audio)\/[\w.+-]+);base64,/i;
// The https address to load, or '' for anything else. GitHub file pages are HTML, so they map to the raw file.
const webSrc = s => {
  if (/^\/\//.test(s)) s = 'https:' + s;
  else if (/^http:\/\//i.test(s)) s = 'https://' + s.slice(7);
  if (!/^https:\/\/(?![^/]*@)\S+$/i.test(s)) return '';
  return s.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/([^?#]+)(?:\?[^#]*)?/i, 'https://raw.githubusercontent.com/$1/$2');
};
// Relative addresses move to data-src / data-poster so they never hit this app's origin; hydrateMedia resolves them.
function safeRef(n, attr) {
  const s = (n.getAttribute(attr) || '').trim();
  if (!s) return;
  const web = webSrc(s);
  if (web) n.setAttribute(attr, web);
  else if (!INLINE_MEDIA.test(s)) { n.setAttribute('data-' + attr, s); n.removeAttribute(attr); }
}
// srcset (<picture> dark/light images) is kept only when every candidate is https.
function safeSrcset(n) {
  const set = n.getAttribute('srcset');
  if (set === null) return;
  const all = set.split(',').map(c => c.trim().split(/\s+/)).filter(c => c[0]);
  const out = all.map(([u, d]) => { const w = webSrc(u); return w && (d ? w + ' ' + d : w); });
  if (out.length && out.every(Boolean)) n.setAttribute('srcset', out.join(', ')); else n.removeAttribute('srcset');
}
DOMPurify.addHook('afterSanitizeAttributes', n => {
  if (/^(?:IMG|VIDEO|AUDIO|SOURCE|TRACK)$/.test(n.tagName)) { safeRef(n, 'src'); safeSrcset(n); }
  if (n.tagName === 'IMG') {
    n.setAttribute('loading', 'lazy');
    n.setAttribute('decoding', 'async');
    n.setAttribute('referrerpolicy', 'no-referrer');
  }
  if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') {
    safeRef(n, 'poster');
    n.setAttribute('controls', '');
    n.setAttribute('preload', 'metadata');
    n.setAttribute('playsinline', '');
    if (!n.hasAttribute('muted')) n.removeAttribute('autoplay');
  }
  if (n.tagName === 'A') {
    const h = n.getAttribute('href') || '';
    if (h && h[0] !== '#') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
  }
});
const hlCode = (code, l) => hljs.getLanguage(l) ? hljs.highlight(code, { language: l, ignoreIllegals: true }).value : esc(code);
const ALERT = /^<p>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>)?\s*/i;
const inl = (name, re, tag, ch) => ({
  name, level: 'inline',
  start: s => s.indexOf(ch),
  tokenizer(src) { const m = re.exec(src); if (m) return { type: name, raw: m[0], tokens: this.lexer.inlineTokens(m[1]) }; },
  renderer(tk) { return `<${tag}>${this.parser.parseInline(tk.tokens)}</${tag}>`; }
});
const MATH_MAX = 4000;
const mathHtml = (tex, d) => {
  const tag = d ? 'div' : 'span';
  return `<${tag} class="math${d ? ' math-d' : ''}" data-tex="${esc(tex)}">${esc(d ? '$$' + tex + '$$' : '$' + tex + '$')}</${tag}>`;
};
const mathInline = {
  name: 'mathInline', level: 'inline',
  start: s => s.indexOf('$'),
  tokenizer(src) { const m = /^(\${1,2})(?!\s)((?:\\[\s\S]|[^$\\\n])+?)(?<!\s)\1(?!\d)/.exec(src); if (m) return { type: 'mathInline', raw: m[0], text: m[2] }; },
  renderer: tk => mathHtml(tk.text, false)
};
const mathBlock = {
  name: 'mathBlock', level: 'block',
  start: s => s.indexOf('$$'),
  tokenizer(src) { const m = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/.exec(src); if (m && m[1].trim()) return { type: 'mathBlock', raw: m[0], text: m[1].trim() }; },
  renderer: tk => mathHtml(tk.text, true) + '\n'
};
marked.use({
  gfm: true,
  extensions: [
    inl('mark', /^==(?=\S)([^=\n]+?)(?<=\S)==/, 'mark', '=='),
    inl('sup', /^\^(?=\S)([^^\s]+?)\^/, 'sup', '^'),
    mathInline, mathBlock
  ],
  renderer: {
    image(href, title, text) {
      const tag = VIDEO_RE.test(href || '') ? 'video' : AUDIO_RE.test(href || '') ? 'audio' : '';
      return tag ? `<${tag} src="${esc(href)}" title="${esc(title || text || '')}"></${tag}>` : false;
    },
    blockquote(q) {
      const m = ALERT.exec(q);
      if (!m) return `<blockquote>\n${q}</blockquote>\n`;
      const k = m[1].toLowerCase();
      return `<div class="md-alert md-alert-${k}"><p class="md-alert-t">${esc(t('md.' + k))}</p>${q.slice(m[0].length) ? '<p>' + q.slice(m[0].length) : ''}</div>\n`;
    },
    code(code, info) {
      const l = (info || '').trim().split(/\s+/)[0];
      if (l.toLowerCase() === 'mermaid') return `<pre class="mm-src"><code>${esc(code)}</code></pre>`;
      return `<pre><code class="hljs${hljs.getLanguage(l) ? ' language-' + esc(l) : ''}">${hlCode(code, l)}</code></pre>`;
    }
  }
});

const IMGT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
const MEDIAT = { ...IMGT, mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac' };
const MAXI = 5242880, MAXV = 15728640;
const maxBytes = p => IMGT[ext(p)] ? MAXI : MAXV;
const dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const joinP = (dir, rel) => { const o = dir.split('/').filter(Boolean); for (const s of rel.split('/')) { if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); } return o.join('/'); };
const rootOf = p => (/^gh\/[^/]+\/[^/]+@[^/]+/.exec(p) || [p.includes('/') ? p.slice(0, p.indexOf('/')) : ''])[0];
const imgCache = new Map(), dlist = new Map();
let imgGen = 0;
function cached(k, mk) {
  if (imgCache.has(k)) return imgCache.get(k);
  const pr = mk().then(b => b && URL.createObjectURL(b)).catch(() => null);
  imgCache.set(k, pr);
  pr.then(u => { if (!u && imgCache.get(k) === pr) imgCache.delete(k); });
  if (imgCache.size > 100) { const [k0, v0] = imgCache.entries().next().value; imgCache.delete(k0); v0.then(u => u && URL.revokeObjectURL(u)); }
  return pr;
}
async function driveImg(dir, p) {
  if (!dirIds.has(dir)) return null;
  await driveToken(true);
  let d = dlist.get(dir);
  if (!d || Date.now() - d.t > 60000) { d = { t: Date.now(), v: DriveSource.list(dir) }; dlist.set(dir, d); d.v.catch(() => dlist.delete(dir)); }
  const m = (await d.v).find(x => !x.folder && x.path === p);
  if (!m || +m.size > maxBytes(p)) return null;
  return cached('d:' + m.id + ':' + m.version, async () => new Blob([await (await dapi(`${G}/files/${m.id}?alt=media`)).blob()], { type: MEDIAT[ext(p)] }));
}
async function workspaceImg(p, from) {
  const f = S.files.get(p), ty = b => new Blob([b], { type: MEDIAT[ext(p)] });
  if (f && f.src.type === 'github') return f.src.size > maxBytes(p) ? null : cached('g:' + p + ':' + f.src.sha, async () => ty(await MD.ghBlob(f)));
  if (f && typeof f.content === 'string' && f.content) return cached('t:' + p + ':' + f.updated, async () => ty(f.content));
  const h = handles.get(p);
  if (h) { const file = await h.getFile(); return file.size > maxBytes(p) ? null : cached('l:' + p + ':' + file.lastModified + ':' + file.size, async () => ty(file)); }
  const cf = S.files.get(from);
  return cf && cf.src.type === 'drive' ? driveImg(dirOf(p), p) : null;
}
async function imgUrl(from, ref) {
  try {
    ref = ref.trim();
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return null;
    const rel = decodeURIComponent(ref.split(/[?#]/)[0]);
    if (!MEDIAT[ext(rel)]) return null;
    const root = rootOf(from), p = rel[0] === '/' ? joinP(root, rel.slice(1)) : joinP(dirOf(from), rel);
    if (!p || (root && p !== root && !p.startsWith(root + '/'))) return null;
    return await workspaceImg(p, from);
  } catch { return null; }
}
function imgMiss(im, ref) {
  const remote = /^(?:https?:)?\/\//i.test(ref), el = document.createElement(remote ? 'a' : 'span');
  el.className = 'img-miss';
  el.textContent = im.alt || im.title || base(ref.split(/[?#]/)[0]) || 'image';
  el.title = t(remote ? 'img.remote' : 'img.missing') + ': ' + ref;
  if (remote) { el.href = ref; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
  im.replaceWith(el);
}
function hydrateMedia(root, from, gen) {
  $$('img[src^="https:"], video[src^="https:"], audio[src^="https:"]', root).forEach(n => { n.onerror = () => imgMiss(n, n.getAttribute('src')); });
  $$('img[data-src], video[data-src], audio[data-src], source[data-src], video[data-poster]', root).forEach(n => {
    for (const attr of ['src', 'poster']) {
      const ref = n.getAttribute('data-' + attr);
      if (ref === null) continue;
      const lost = () => { if (attr === 'src' && n.tagName !== 'SOURCE') imgMiss(n, ref); };
      if (attr === 'src') n.onerror = lost;
      imgUrl(from, ref).then(u => {
        if (gen !== imgGen || !n.isConnected) return;
        if (!u) { lost(); return; }
        n.setAttribute(attr, u);
        if (n.tagName === 'SOURCE') n.parentNode.load?.(); // a late <source> is ignored until reloaded
      });
    }
  });
}
// Like GitHub, a video or audio address alone in a paragraph becomes a player.
// Attachment addresses have no extension: try video, then image, then keep the link.
const GH_ATTACHMENT = /^https:\/\/github\.com\/user-attachments\/assets\/[\w-]+$/i;
function embedBare(root) {
  $$('p > a[href^="https:"]', root).forEach(a => {
    const p = a.parentNode, href = a.getAttribute('href');
    try { if (p.childNodes.length !== 1 || new URL(a.textContent).href !== a.href) return; } catch { return; }
    const attached = GH_ATTACHMENT.test(href), tag = attached || VIDEO_RE.test(href) ? 'video' : AUDIO_RE.test(href) ? 'audio' : '';
    const src = tag && webSrc(href);
    if (!src) return;
    const m = document.createElement(tag);
    m.controls = true;
    m.preload = 'metadata';
    m.playsInline = true;
    m.onerror = () => {
      if (!attached) { m.replaceWith(a); return; }
      const img = new Image();
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.replaceWith(a);
      img.src = src;
      m.replaceWith(img);
    };
    m.src = src;
    p.replaceChildren(m);
  });
}

async function clip(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {}
  const x = document.createElement('textarea');
  x.value = s;
  x.readOnly = true;
  x.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(x);
  x.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  x.remove();
  return ok;
}
async function copyFile() {
  const f = cur();
  if (f) toast(await clip(f.content) ? t('msg.copied', { n: base(f.path) }) : t('msg.err'));
}
function dupFile() {
  const f = cur();
  if (!f) return;
  const d = addFile(f.path, f.content, { type: 'draft' }, true);
  if (d) { openTab(d.path); toast(t('dup.done', { n: base(d.path) })); }
}
async function renameFile(p = S.active) {
  const f = S.files.get(p);
  if (!f) return;
  if (saving.has(p)) { toast(t('rn.busy')); return; }
  if (app.dataset.mode === 'preview') setMode('editor');
  const o = base(p), v = prompt(t('rn.prompt'), o), n = v === null ? '' : v.trim();
  if (!n || n === o) return;
  if (n.length > 200 || /[\\/\0]/.test(n) || n === '.' || n === '..') { toast(t('rn.invalid')); return; }
  const np = p.slice(0, p.length - o.length) + n;
  if (S.files.has(np)) { toast(t('rn.exists')); return; }
  let note = '';
  try {
    if (f.src.type === 'drive' && f.src.id) {
      if (await remoteChanged(f, f.content)) { const e = new Error('conflict'); e.conflict = true; throw e; }
      const r = await dapi(`${G}/files/${f.src.id}?fields=${GF}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n }) });
      f.src = { ...f.src, ...stamp(await r.json()) };
    } else if (f.src.type === 'github') {
      if (f.src.state !== 'loaded') { toast(t('rn.gh')); return; }
      const rp = f.src.rpath, nr = rp.slice(0, rp.length - o.length) + n, from = f.src.from || rp;
      f.src = { ...f.src, rpath: nr };
      if (from === nr) delete f.src.from; else { f.src.from = from; f.dirty = true; }
    } else if (f.src.type === 'local' && handles.has(p)) {
      handles.delete(p);
      f.src = { type: 'draft' };
      f.dirty = true;
      note = t('rn.local');
    }
  } catch (e) { toast(errMsg(e)); return; }
  rekey(p, np);
  saveUI();
  renderAll();
  if (f.src.type === 'drive' && window.MD && MD.driveUI) MD.driveUI.refresh();
  toast(note || t('rn.done', { n }));
}
function rekey(p, np) {
  const f = S.files.get(p);
  if (!f || p === np) return p;
  np = uniq(np);
  const had = timers.has(p);
  clearTimeout(timers.get(p));
  timers.delete(p);
  S.files.delete(p);
  f.path = np;
  f.updated = Date.now();
  S.files.set(np, f);
  if (paused.has(p)) { paused.set(np, paused.get(p)); paused.delete(p); }
  S.tabs = S.tabs.map(x => x === p ? np : x);
  if (S.active === p) S.active = np;
  DB.delMany([p]).catch(() => {});
  persist(f);
  if (had || f.dirty) sched(f);
  return np;
}
function rekeyMany(pairs) {
  for (const [p, np] of pairs) rekey(p, np);
  saveUI();
  renderAll();
}

let mmP = null;
const loadMm = () => mmP || (mmP = new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = '/assets/vendor/mermaid.min.js';
  s.onload = () => window.mermaid ? ok(window.mermaid) : (mmP = null, no());
  s.onerror = () => { mmP = null; no(); };
  document.head.append(s);
}));
async function hydrateMermaid(root, th, gen) {
  const els = $$('pre.mm-src', root);
  if (!els.length) return;
  let m;
  try { m = await loadMm(); } catch { return; }
  m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: th === 'light' ? 'default' : 'dark', htmlLabels: false, flowchart: { htmlLabels: false }, fontFamily: 'Arial, sans-serif' });
  for (let i = 0; i < els.length; i++) {
    const pre = els[i], id = 'mm' + gen + '-' + i;
    try {
      const { svg } = await m.render(id, pre.textContent);
      if (gen !== imgGen || !pre.isConnected) return;
      const vb = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
      const img = new Image();
      img.alt = 'Mermaid';
      if (vb) { img.width = Math.ceil(+vb[1]); img.height = Math.ceil(+vb[2]); }
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      const box = document.createElement('div');
      box.className = 'mm';
      box.append(img);
      pre.replaceWith(box);
    } catch {
      document.getElementById('d' + id)?.remove();
      pre.classList.add('mm-err');
      pre.title = t('md.mmerr');
    }
  }
}

let kxP = null;
const loadKx = () => kxP || (kxP = new Promise((ok, no) => {
  const l = document.createElement('link'), s = document.createElement('script');
  let n = 2;
  const fail = () => { kxP = null; l.remove(); s.remove(); no(); };
  const done = () => { if (!--n) window.katex ? ok(window.katex) : fail(); };
  l.rel = 'stylesheet'; l.href = '/assets/vendor/katex/katex.min.css'; l.onload = done; l.onerror = fail;
  s.src = '/assets/vendor/katex/katex.min.js'; s.onload = done; s.onerror = fail;
  document.head.append(l, s);
}));
// Loads KaTeX only when the doc has math; renders in ~4ms slices so big docs never block the UI.
async function hydrateMath(root, gen) {
  const els = $$('.math', root);
  if (!els.length) return;
  let k;
  try { k = window.katex || await loadKx(); } catch { return; }
  const lite = els.length > 150; // big docs: skip MathML to halve the DOM
  let t0 = performance.now();
  for (let i = 0; i < els.length && i < 2000; i++) {
    const el = els[i], tex = el.dataset.tex, raw = el.textContent;
    if (!tex || tex.length > MATH_MAX) continue;
    try { k.render(tex, el, { displayMode: el.tagName === 'DIV', throwOnError: false, strict: 'ignore', output: lite ? 'html' : 'htmlAndMathml', trust: false, maxExpand: 1000, maxSize: 30 }); }
    catch { el.textContent = raw; }
    if (performance.now() - t0 > 4) {
      await new Promise(requestAnimationFrame);
      if (gen !== imgGen || !root.isConnected) return;
      t0 = performance.now();
    }
  }
}

function renderMd(src) {
  const { fm, body } = parseFM(src);
  const th = fm.theme === 'light' || fm.theme === 'dark' ? fm.theme : theme;
  const toc = fm.toc === 'true';
  pv.className = 'preview pv-' + th;
  doc.className = 'md layout-' + (fm.layout === 'wide' ? 'wide' : 'narrow') + (toc ? ' has-toc' : '');
  doc.innerHTML = DOMPurify.sanitize(marked.parse(body), SAN);
  hydrateMedia(doc, S.active || '', ++imgGen);
  embedBare(doc);
  hydrateMermaid(doc, th, imgGen);
  hydrateMath(doc, imgGen);
  $$('pre', doc).forEach(pre => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cp';
    b.title = b.ariaLabel = t('act.copy');
    b.innerHTML = '<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#copy"/></svg>';
    pre.append(b);
  });
  const used = new Set(), hs = $$('h1,h2,h3,h4', doc);
  hs.forEach(h => {
    const s = 'md-' + (h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'h');
    let u = s, n = 2;
    while (used.has(u)) u = s + '-' + n++;
    used.add(u);
    h.id = u;
  });
  if (toc && hs.length) {
    const nav = document.createElement('nav'), b = document.createElement('strong'), ul = document.createElement('ul');
    nav.className = 'toc';
    b.textContent = t('toc.title');
    hs.forEach(h => {
      const li = document.createElement('li'), a = document.createElement('a');
      li.className = 'l' + h.tagName[1];
      a.href = '#' + h.id;
      a.textContent = h.textContent;
      li.append(a);
      ul.append(li);
    });
    nav.append(b, ul);
    doc.prepend(nav);
  }
}
function renderCode(src, path) {
  const l = LMAP[ext(path)] || ext(path);
  hlc.innerHTML = hlCode(src, l) + '\n';
  wrap.className = 'codewrap pv-' + theme;
}
// Numbered lines; capped so very large files stay responsive.
function renderLines(src) {
  const ol = document.createElement('ol'), all = src.split(/\r?\n/);
  ol.className = 'plines';
  const bad = src.includes('\uFFFD') || src.includes('\0');
  for (const line of bad ? ['Bukan teks UTF-8 / not UTF-8 text'] : all.slice(0, 5000)) ol.appendChild(document.createElement('li')).textContent = line;
  if (!bad && all.length > 5000) ol.appendChild(document.createElement('li')).textContent = '…';
  doc.replaceChildren(ol);
}
function render() {
  const f = cur();
  if (!f) return;
  if (isPlain(f.path) && !isMd(f.path)) { wrap.className = 'codewrap pv-' + theme; renderLines(f.content); }
  else if (isMd(f.path)) { wrap.className = 'codewrap pv-' + theme; renderMd(f.content); } else renderCode(f.content, f.path);
}

function renderTabs() {
  tabsEl.replaceChildren(...S.tabs.map(p => {
    const f = S.files.get(p), d = document.createElement('div'), b = document.createElement('button'), x = document.createElement('button');
    d.className = 'tab' + (p === S.active ? ' on' : '') + (f.dirty ? ' dirty' : '');
    d.setAttribute('role', 'tab');
    d.setAttribute('aria-selected', p === S.active);
    b.type = x.type = 'button';
    b.className = 'tab-name';
    b.textContent = base(p);
    b.title = p;
    b.dataset.path = p;
    x.className = 'tab-x';
    x.textContent = '×';
    x.dataset.close = p;
    x.setAttribute('aria-label', t('tab.close') + ': ' + base(p));
    d.append(b, x);
    return d;
  }));
}
const dirState = new Map(), sel = new Set();
const RM_IC = '<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#trash-2"/></svg>';
let selMode = false;
let mdOnly = LS.get('mdstudio-mdonly', '0') === '1';
let query = '';
const listed = p => (!mdOnly || isMd(p)) && (!query || p.toLowerCase().includes(query));
const visiblePaths = () => [...S.files.keys()].filter(listed);
// Extension shown as a small coloured tag before each file name; CSS picks the colour from the group.
const EXT_GROUPS = [['doc', /^(md|markdown|mdx|txt)$/], ['code', /^(js|mjs|ts|jsx|tsx|py|sh|json|yml|yaml|toml)$/], ['web', /^(html|css|svg|xml)$/], ['img', /^(png|jpe?g|gif|webp|avif|ico)$/]];
const extOf = name => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; };
const under = pre => visiblePaths().filter(p => p.startsWith(pre + '/'));
function syncSel() {
  for (const p of sel) if (!S.files.has(p) || !listed(p)) sel.delete(p);
  $$('.pk', tree).forEach(c => {
    const l = c.dataset.prefix ? under(c.dataset.prefix) : [c.dataset.path], n = l.filter(p => sel.has(p)).length;
    c.checked = n > 0 && n === l.length;
    c.indeterminate = n > 0 && n < l.length;
  });
  $('#btn-sel').setAttribute('aria-pressed', selMode);
  $('#sel-bar').hidden = !selMode;
  $('#btn-seldel').disabled = !sel.size;
  const vis = visiblePaths(), all = vis.length > 0 && sel.size === vis.length, sa = $('#btn-selall');
  sa.dataset.i18nLabel = all ? 'sel.none' : 'sel.all';
  sa.title = sa.ariaLabel = t(sa.dataset.i18nLabel);
  sa.setAttribute('aria-pressed', all);
  $('#sel-n').textContent = sel.size ? ' ' + sel.size : '';
}
function setSel(on) { selMode = on; if (!on) sel.clear(); renderTree(); }
function setMdOnly(on, say) {
  mdOnly = !!on;
  LS.set('mdstudio-mdonly', mdOnly ? '1' : '0');
  const btn = $('#btn-mdonly');
  if (btn) btn.setAttribute('aria-pressed', mdOnly);
  if (mdOnly) for (const p of [...sel]) if (!isMd(p)) sel.delete(p);
  renderTree();
  if (window.MD && MD.driveUI) MD.driveUI.repaint();
  if (say) toast(t(mdOnly ? 'tree.mdonly.on' : 'tree.mdonly.off'));
}
function renderTree() {
  const root = {};
  for (const p of visiblePaths().sort()) {
    let n = root;
    const parts = p.split('/');
    parts.forEach((s, i) => { n = n[s] ??= i === parts.length - 1 ? p : {}; });
  }
  const build = (node, pre = '') => {
    const ul = document.createElement('ul');
    const keys = Object.keys(node).sort((a, b) => (typeof node[a] === 'string') - (typeof node[b] === 'string') || a.localeCompare(b));
    for (const k of keys) {
      const li = document.createElement('li'), v = node[k];
      if (typeof v === 'string') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'node' + (v === S.active ? ' on' : '') + (S.files.get(v).dirty ? ' dirty' : '') + (S.files.get(v).src.state === 'skipped' ? ' skip' : '');
        b.textContent = k;
        const ext = extOf(k);
        b.dataset.ext = ext === 'markdown' ? 'md' : ext.slice(0, 4) || '–';
        b.dataset.group = EXT_GROUPS.find(g => g[1].test(ext))?.[0] || 'etc';
        b.title = v;
        b.dataset.path = v;
        const fr = document.createElement('button');
        fr.type = 'button';
        fr.className = 'rm';
        fr.dataset.path = v;
        fr.title = fr.ariaLabel = t('rm.title') + ': ' + k;
        fr.innerHTML = RM_IC;
        li.classList.add('frow');
        if (selMode) { const c = document.createElement('input'); c.type = 'checkbox'; c.className = 'pk'; c.dataset.path = v; c.ariaLabel = k; li.append(c); }
        li.append(b, fr);
      } else {
        const d = document.createElement('details'), s = document.createElement('summary'), np = pre ? pre + '/' + k : k;
        const lb = document.createElement('span'), rm = document.createElement('button');
        d.dataset.pre = np;
        d.open = !!query || (dirState.has(np) ? dirState.get(np) : np.split('/').length < 4 || (S.active || '').startsWith(np + '/'));
        lb.textContent = k;
        rm.type = 'button';
        rm.className = 'rm';
        rm.dataset.prefix = np;
        rm.title = rm.ariaLabel = t('rm.title') + ': ' + k;
        rm.innerHTML = RM_IC;
        if (selMode) { const c = document.createElement('input'); c.type = 'checkbox'; c.className = 'pk'; c.dataset.prefix = np; c.ariaLabel = k; s.append(c); }
        s.append(lb);
        const nf = Object.values(v).filter(x => typeof x === 'string').length;
        if (nf) { const c = document.createElement('small'); c.className = 'dir-count'; c.textContent = t(nf === 1 ? 'n.file' : 'n.files', { n: nf > 99 ? '99+' : nf }); s.append(c); }
        s.append(rm);
        d.append(s, build(v, np));
        li.append(d);
      }
      ul.append(li);
    }
    return ul;
  };
  if (Object.keys(root).length) tree.replaceChildren(build(root));
  else {
    const p = document.createElement('p');
    p.className = 'empty-tree';
    p.textContent = t(query && S.files.size ? 'tree.nomatch' : S.files.size && mdOnly ? 'tree.nomd' : 'tree.empty');
    if (query && S.files.size) { /* the search box is the way back */ }
    else if (S.files.size && mdOnly) {
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.className = 'btn tree-reset';
      rb.textContent = t('tree.showall');
      rb.addEventListener('click', () => setMdOnly(false, true));
      p.append(' ', rb);
    } else {
      for (const [id, key, icon] of [['#btn-new', 'act.new', 'file-plus'], ['#btn-open', 'act.open', 'folder-open']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn tree-reset';
        b.title = b.ariaLabel = t(key);
        b.innerHTML = `<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#${icon}"/></svg>`;
        b.addEventListener('click', () => $(id).click());
        p.append(b);
      }
    }
    tree.replaceChildren(p);
  }
  tree.classList.toggle('selecting', selMode);
  tree.classList.toggle('finding', !!query);
  const count = visiblePaths().length;
  if (!S.files.size) { query = ''; $('#tree-q').value = ''; }
  $('#tree-tools').hidden = !S.files.size;
  $('#tree-n').textContent = count;
  $('#btn-collapse').disabled = !tree.querySelector('details') || !!query;
  syncSel();
}
function loadEditor() {
  const f = cur();
  if (window.MD && MD.stopRun) MD.stopRun();
  if (!f) { ta.value = ''; ta.disabled = true; app.dataset.kind = 'none'; doc.replaceChildren(); hlc.textContent = ''; syncState(); return; }
  const md = isMd(f.path);
  ta.disabled = false;
  ta.readOnly = !!f.ro;
  $('#btn-ro').setAttribute('aria-pressed', !!f.ro);
  const plain = !md && isPlain(f.path);
  ta.wrap = md || plain ? 'soft' : 'off';
  app.toggleAttribute('data-plain', plain);
  ta.value = f.content;
  app.dataset.kind = md || plain ? 'md' : 'code';
  render();
  syncState();
}
function renderAll() { renderTabs(); renderTree(); loadEditor(); if (window.MD && MD.afterRender) MD.afterRender(); }
async function openTab(p) {
  if (window.MD && MD.beforeOpen && await MD.beforeOpen(p) === false) return;
  if (!S.tabs.includes(p)) S.tabs.push(p);
  S.active = p;
  app.classList.remove('tree-open');
  saveUI();
  renderAll();
}
async function deleteDrive(p = S.active, yes = false) {
  const f = S.files.get(p);
  if (!f || f.src.type !== 'drive' || !f.src.id) return;
  if (saving.has(p)) { toast(t('rn.busy')); return; }
  if (!yes && !confirm(t('dd.confirm', { n: base(p) }))) return;
  try {
    await driveToken(true);
    await dapi(`${G}/files/${f.src.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  } catch (e) { toast(errMsg(e)); return; }
  dlist.clear();
  removeFiles([p], true);
  if (!dwrap.classList.contains('out') && window.MD && MD.driveUI) MD.driveUI.refresh();
  toast(t('dd.done', { n: base(p) }));
}
let armed = null;
function disarm() {
  if (!armed) return;
  clearTimeout(armed.timer);
  armed.el.classList.remove('armed');
  if (armed.reset) armed.reset();
  armed = null;
}
// Two-click guard: true only on a second, deliberate click (not a bounce) on the same control.
function armDelete(el, key, name, reset, msg = 'del.again') {
  if (armed && armed.el === el && armed.key === key) {
    if (Date.now() - armed.at < 350) return false;
    disarm();
    return true;
  }
  disarm();
  el.classList.add('armed');
  armed = { el, key, reset, at: Date.now(), timer: setTimeout(disarm, 4000) };
  toast(t(msg, { n: name }));
  return false;
}
// Unsaved changes still get the explicit dialog.
const hasDirty = paths => paths.some(p => S.files.get(p)?.dirty);
function removeArmed(el, paths) {
  if (!paths.length || !armDelete(el, paths.join('\n'), paths.length === 1 ? base(paths[0]) : paths.length)) return false;
  return removeFiles(paths, !hasDirty(paths));
}
function removeFiles(paths, yes) {
  const list = paths.filter(p => S.files.has(p));
  if (!list.length) return false;
  const dirty = list.filter(p => S.files.get(p).dirty).length;
  if (!yes && !confirm(t('rm.confirm', { n: list.length }) + (dirty ? '\n' + t('rm.dirty', { n: dirty }) : ''))) return false;
  list.forEach(p => { clearTimeout(timers.get(p)); timers.delete(p); paused.delete(p); handles.delete(p); S.files.delete(p); });
  S.tabs = S.tabs.filter(p => S.files.has(p));
  if (!S.files.has(S.active)) S.active = S.tabs[0] ?? null;
  DB.delMany(list).catch(() => {});
  saveUI();
  if (window.MD && MD.afterRemove) MD.afterRemove(list);
  renderAll();
  toast(t('rm.done', { n: list.length }));
  return true;
}
function closeTab(p) {
  const i = S.tabs.indexOf(p);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  if (S.active === p) S.active = S.tabs[i] ?? S.tabs[i - 1] ?? null;
  saveUI();
  renderAll();
}

function applyI18n() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  $$('[data-i18n-label]').forEach(el => { const s = t(el.dataset.i18nLabel); el.setAttribute('aria-label', s); el.title = s; });
  $('#btn-lang span').textContent = lang.toUpperCase();
}
function setTheme(th) {
  theme = th;
  document.documentElement.dataset.theme = th;
  LS.set('mdstudio-theme', th);
  render();
}
function setAccent(a, say) {
  accent = a;
  document.documentElement.dataset.accent = a;
  LS.set('mdstudio-accent', a);
  if (say) toast(t('acc.set', { c: t('acc.' + a) }));
}
function syncPrefs() {
  const th = LS.get('mdstudio-theme', 'dark') === 'light' ? 'light' : 'dark', ac = LS.get('mdstudio-accent', 'lime');
  const mo = LS.get('mdstudio-mdonly', '0') === '1';
  if (th !== theme) { theme = th; document.documentElement.dataset.theme = th; render(); }
  if (ACCENTS.includes(ac) && ac !== accent) { accent = ac; document.documentElement.dataset.accent = ac; }
  if (mo !== mdOnly) setMdOnly(mo);
}
addEventListener('storage', e => { if (!e.key || e.key === 'mdstudio-theme' || e.key === 'mdstudio-accent' || e.key === 'mdstudio-mdonly') syncPrefs(); });
addEventListener('pageshow', e => { if (e.persisted) syncPrefs(); });
function setMode(m) {
  app.dataset.mode = m;
  $('#btn-ro').hidden = m === 'preview';
  LS.set('mdstudio-mode', m);
  $$('#modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
}

let tp, tr;
ta.addEventListener('input', () => {
  const f = cur();
  if (!f) return;
  f.content = ta.value;
  f.updated = Date.now();
  if (!f.dirty) { f.dirty = true; renderTabs(); renderTree(); }
  sched(f);
  syncState();
  clearTimeout(tp);
  tp = setTimeout(() => persist(f), 400);
  clearTimeout(tr);
  tr = setTimeout(render, 80);
});
const hlEl = $('#hl');
ta.addEventListener('scroll', () => { hlEl.scrollTop = ta.scrollTop; hlEl.scrollLeft = ta.scrollLeft; });
ta.addEventListener('keydown', e => {
  if (e.key === 'Tab' && app.dataset.kind === 'code' && !ta.readOnly && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input'));
  }
});
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); save(); } else if (k === 'o') { e.preventDefault(); openFiles(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); renameFile(); }
});
tree.addEventListener('click', e => {
  const r = e.target.closest('.rm');
  if (r) { e.preventDefault(); e.stopPropagation(); removeArmed(r, r.dataset.path ? [r.dataset.path] : under(r.dataset.prefix)); return; }
  const pk = e.target.closest('.pk');
  if (pk) {
    for (const p of pk.dataset.prefix ? under(pk.dataset.prefix) : [pk.dataset.path]) pk.checked ? sel.add(p) : sel.delete(p);
    syncSel();
    return;
  }
  const sm = e.target.closest('summary');
  if (sm) { const d = sm.parentNode; setTimeout(() => dirState.set(d.dataset.pre, d.open), 0); return; }
  const b = e.target.closest('.node');
  if (b && selMode) { sel.has(b.dataset.path) ? sel.delete(b.dataset.path) : sel.add(b.dataset.path); syncSel(); }
  else if (b) openTab(b.dataset.path);
});
$('#btn-mdonly').addEventListener('click', () => setMdOnly(!mdOnly, true));
$('#tree-q').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderTree(); });
$('#btn-collapse').addEventListener('click', () => {
  const dirs = [...tree.querySelectorAll('details')], open = !dirs.some(d => d.open);
  for (const d of dirs) { d.open = open; dirState.set(d.dataset.pre, open); }
});
$('#btn-sel').addEventListener('click', () => setSel(!selMode));
$('#btn-seldel').addEventListener('click', e => { if (removeArmed(e.currentTarget, [...sel])) setSel(false); });
$('#btn-selall').addEventListener('click', () => {
  const vis = visiblePaths(), all = vis.length > 0 && sel.size === vis.length;
  sel.clear();
  if (!all) for (const p of vis) sel.add(p);
  syncSel();
});
$('#btn-seldone').addEventListener('click', () => setSel(false));
tabsEl.addEventListener('click', e => {
  const x = e.target.closest('[data-close]'), b = e.target.closest('.tab-name');
  if (x) closeTab(x.dataset.close); else if (b) openTab(b.dataset.path);
});
$('#modes').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
$('#btn-new').addEventListener('click', newFile);
$('#btn-rename').addEventListener('click', () => renameFile());
$('#btn-copy').addEventListener('click', copyFile);
$('#btn-dup').addEventListener('click', dupFile);
$('#btn-ddel').addEventListener('click', e => {
  const f = cur();
  if (!f) return;
  if (!e.isTrusted) deleteDrive();
  else if (armDelete(e.currentTarget, f.path, base(f.path))) deleteDrive(f.path, !f.dirty);
});
doc.addEventListener('click', async e => {
  const b = e.target.closest('.cp');
  if (!b) return;
  const c = b.parentNode.querySelector('code');
  toast(await clip(c ? c.textContent : '') ? t('copy.code') : t('msg.err'));
});
$('#btn-open').addEventListener('click', openFiles);
$('#btn-folder').addEventListener('click', openFolder);
$('#btn-save').addEventListener('click', () => save(cur(), false, true));
$('#btn-drive').addEventListener('click', openDrive);
$('#dx-login').addEventListener('click', e => {
  const b = e.currentTarget;
  b.disabled = true;
  openDrive().finally(() => { b.disabled = false; });
});
$('#btn-todrive').addEventListener('click', () => save(cur(), true));
$('#btn-auto').addEventListener('click', () => {
  auto = !auto;
  LS.set('mdstudio-auto', auto ? '1' : '0');
  $('#btn-auto').setAttribute('aria-pressed', auto);
  if (auto) {
    S.files.forEach(f => { if (f.dirty) sched(f, 0); });
    // Only explain the Drive-only scope when there is no Drive file to autosave.
    if (![...S.files.values()].some(f => f.src.type === 'drive')) toast(t('msg.autonote'));
  } else { timers.forEach(clearTimeout); timers.clear(); }
});
addEventListener('online', () => { if (auto) S.files.forEach(f => { if (f.dirty && f.src.type === 'drive') sched(f, 0); }); syncState(); });
addEventListener('offline', syncState);
// A hidden tab may be discarded without warning: write the pending edit and the open tabs now.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  const f = S.files.get(S.active);
  if (f) persist(f);
  saveUI();
  if (auto) S.files.forEach(f => { if (f.dirty && f.src.type === 'drive') autoDrive(f); });
});
$('#btn-ro').addEventListener('click', () => {
  const f = cur();
  if (!f) return;
  f.ro = !f.ro;
  ta.readOnly = f.ro;
  $('#btn-ro').setAttribute('aria-pressed', f.ro);
  persist(f);
});
async function driveLogout() {
  const r = await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'mdstudio' } }).catch(() => null);
  if (!r || !r.ok) { toast(t('logout.fail')); return; }
  tok = null;
  setDriveAuth(false);
  dirIds.clear();
  dirIds.set('drive', 'root');
  dlist.clear();
  if (window.MD && MD.driveUI) MD.driveUI.reset();
  toast(t('logout.done'));
}
for (const id of ['#btn-glogout', '#btn-dlogout']) $(id).addEventListener('click', e => {
  // Scripted clicks (command palette) cannot arm, so they ask with a dialog.
  if (!e.isTrusted) { if (confirm(t('logout.confirm'))) driveLogout(); }
  else if (armDelete(e.currentTarget, 'logout', '', null, 'logout.again')) driveLogout();
});
$('#btn-theme').addEventListener('click', () => setTheme(theme === 'dark' ? 'light' : 'dark'));
$('#btn-accent').addEventListener('click', () => setAccent(ACCENTS[(ACCENTS.indexOf(accent) + 1) % ACCENTS.length], true));
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
$('#btn-lang').addEventListener('click', () => { lang = lang === 'en' ? 'id' : 'en'; LS.set('mdstudio-lang', lang); applyI18n(); renderAll(); });
$('#btn-tree').addEventListener('click', () => app.classList.toggle('tree-open'));
new MutationObserver(() => $('#btn-tree').setAttribute('aria-expanded', app.classList.contains('tree-open'))).observe(app, { attributes: true, attributeFilter: ['class'] });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  app.classList.remove('tree-open');
  if (selMode && e.target.closest && e.target.closest('#side')) setSel(false);
});
$('.work').addEventListener('click', e => { if (!e.target.closest('[data-act="gh"], [data-gh-ex]')) app.classList.remove('tree-open'); });
$('.welcome').addEventListener('click', e => {
  const ex = e.target.closest('[data-gh-ex]');
  if (ex) { MD.showGh(ex.dataset.ghEx); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'sample') openTab((S.files.get('welcome.md') || addFile('welcome.md', SAMPLE[lang] || SAMPLE.en, { type: 'draft' }, true)).path);
  else if (b.dataset.act === 'gh') MD.showGh(); else $('#btn-' + b.dataset.act).click();
});
$('#file-in').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; onPicked(l); });
if (!window.showDirectoryPicker || /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent)) {
  $('#btn-folder').hidden = true;
  document.querySelectorAll('[data-act="folder"]').forEach(el => { el.hidden = true; });
}
setDriveAuth(false);
// Quiet check: no redirect when signed out, and offline or no backend keeps the signed-out labels.
driveToken(true).catch(() => {});

const SAMPLE = {
  en: [
    '---',
    'layout: narrow',
    'toc: true',
    '---',
    '',
    '# Welcome to mdstudio',
    '',
    'A Markdown workspace that runs in your browser. Write on one side, read the finished page on the other. No account, no install, and nothing is uploaded until you send it somewhere yourself.',
    '',
    '> [!TIP]',
    '> This file is a live demo. Edit anything here and the preview changes as you type. Press `Ctrl/⌘ K` and type a word to find any action by name.',
    '',
    '## Your first 5 minutes',
    '',
    '1. **Change something.** Edit this heading or any word. The preview follows you.',
    '2. **Switch the view.** `editor`, `split` and `preview` live in the top bar (bottom bar on a phone).',
    '3. **Use the formatting strip.** One tap adds bold, links, lists, tables and code blocks.',
    '4. **Start your own.** `new` makes a blank file, `open` picks files from your device, `folder` loads a whole folder (Chromium browsers only).',
    '5. **Keep it.** Drafts autosave in this browser only. For a real copy use `save to device`, `to drive` or `commit & push`.',
    '',
    '## Which source should I use?',
    '',
    '| Source | Best for | Needs | Saved in |',
    '| --- | --- | --- | --- |',
    '| This device | Quick notes and private files | Nothing | Browser storage and files you save |',
    '| Google Drive | The same files on phone and laptop | Google sign-in, internet | Your Drive, with autosave |',
    '| GitHub | READMEs and docs in a repository | Internet, a token to push | The repository branch |',
    '',
    'Unsure? Start on your device. You can send any file to Drive later with `to drive`.',
    '',
    '## Where your files go',
    '',
    'Every toolbar group starts with a small icon, so you always know what a button touches.',
    '',
    '- **Browser & device:** `new`, `open`, `folder`, `save to device`. Nothing is uploaded.',
    '- **File:** `rename` (`F2`), `copy`, `duplicate`, `view only`.',
    '- **Google Drive:** `open Drive`, `to drive`, `trash in Drive`, `autosave`.',
    '- **GitHub:** `run`, `commit & push`, `copy to drive`. Active only for repository files.',
    '',
    '`Ctrl/⌘ S` saves a file where it lives: Drive files to Drive, device files to the device. GitHub files use `commit & push`.',
    '',
    '## Work with the file list',
    '',
    '- **Select and remove:** the checklist button in the *files* header lets you tick files or whole folders, then remove them from the workspace. Nothing is deleted from your device, Drive or GitHub.',
    '- **Markdown only:** the filter button hides code files so only `.md` files show.',
    '- **Read-only:** `view only` locks the editor against accidental typing.',
    '- **Images:** relative paths such as `./img/a.png` load from your workspace. Any `https://` image loads from its host. If one fails, a link replaces it.',
    '',
    '## Google Drive, folder by folder',
    '',
    '1. Press `drive` and sign in with Google.',
    '2. The sidebar shows a folder browser: a path bar on top, folders first, then files.',
    '3. Click a folder to enter it, click a path segment to go back, click a file to open it.',
    '4. Use the `⋯` button on any row (or right-click) to **rename**, **move to…** or **move to trash**. Folders can also **save the open file here**.',
    '5. The header buttons create a **new folder**, save the open file into the folder you are viewing, refresh the list and log out.',
    '6. `to drive` on a device or GitHub file asks which folder to use, and lets you create one on the spot.',
    '',
    '> [!NOTE]',
    '> Trash is restorable from Drive. If a name is already taken in a folder, the new copy gets a number, so nothing is overwritten.',
    '',
    'Autosave uploads Drive files as you type. Status in the bottom bar reads `synced`, `syncing`, `off` (offline), `conflict` or `login needed`. A conflict appears only when the content really changed on Drive since you opened it.',
    '',
    '## GitHub in 3 steps',
    '',
    '1. Paste `user/repo`, a `/tree/…` folder link or a `/blob/…` file link into the GitHub box and press `load`.',
    '2. Edit in the workspace. `run` previews the nearest `index.html` in a sandbox.',
    '3. Add a fine-grained token with contents write access, then `commit & push`. The token stays in this tab only, and a push never overwrites changes made on the remote.',
    '',
    '## Markdown you can use here',
    '',
    '### Text and lists',
    '',
    'Plain text becomes **bold**, *italic*, ~~strikethrough~~, `inline code`, ==highlight== and x^2^. Links such as https://github.com/arlingkin/mdstudio become clickable.',
    '',
    '- [x] Live preview',
    '- [x] Sanitized HTML',
    '- [x] Drive folders and GitHub repositories',
    '- [ ] Your next document',
    '',
    '### Alerts',
    '',
    '> [!NOTE]',
    '> Useful background information.',
    '',
    '> [!WARNING]',
    '> Back up before you delete anything.',
    '',
    '`[!TIP]`, `[!IMPORTANT]` and `[!CAUTION]` work too.',
    '',
    '### Code',
    '',
    '```js',
    'const sum = (a, b) => a + b;',
    'console.log(sum(2, 3));',
    '```',
    '',
    '### Math',
    '',
    'Inline: $E=mc^2$. Block:',
    '',
    '$$',
    '\\int_0^1 x^2\\,dx = \\frac13',
    '$$',
    '',
    'Currency like $5 and $10 stays plain text.',
    '',
    '### Diagrams',
    '',
    '```mermaid',
    'graph TD',
    '  A[Write] --> B{Preview}',
    '  B -->|looks good| C[Save]',
    '  B -->|needs work| A',
    '```',
    '',
    '### Front matter',
    '',
    'Settings at the very top of a file, between two `---` lines:',
    '',
    '| Key | Values |',
    '| --- | --- |',
    '| `layout` | narrow, wide |',
    '| `theme` | dark, light |',
    '| `toc` | true, false |',
    '',
    '## Shortcuts',
    '',
    '| Keys | Action |',
    '| --- | --- |',
    '| `Ctrl/⌘ N` / `Alt N` | New file |',
    '| `Shift E` / `Shift S` / `Shift P` | Editor / split / preview (not while typing; press Esc first) |',
    '| `Alt Shift E` / `Alt Shift S` / `Alt Shift P` | Editor / split / preview, also while typing |',
    '| `Alt Shift Space` | Change accent colour |',
    '| `Alt I` | Document details |',
    '| `Ctrl/⌘ Shift T` / `Alt T` | Show or hide the formatting bar |',
    '| `Ctrl/⌘ K` | Command palette |',
    '| `Ctrl/⌘ S` | Save |',
    '| `Ctrl/⌘ O` | Open files |',
    '| `Ctrl/⌘ B` / `Ctrl/⌘ I` | Bold / italic |',
    '| `Ctrl/⌘ \\` | Toggle sidebar |',
    '| `Ctrl/⌘ Shift F` | Focus mode |',
    '| `F2` | Rename the open file |',
    '| `Esc` | Close palette, panel or focus mode |',
    '',
    '## On a phone',
    '',
    'The bottom bar holds *files*, *editor*, *split*, *preview* and *more*. *Files* slides in the file panel, *more* opens every action grouped by scope, and the formatting strip sits above the bar while you edit.',
    '',
    '## Install and offline',
    '',
    'Open mdstudio once while online, then add it to your home screen (Chrome: menu → *Install app*; Safari: *Share* → *Add to Home Screen*). The editor, your drafts and device files work offline. Drive, GitHub and online images need a connection.',
    '',
    '## Troubleshooting',
    '',
    '- **Files disappeared:** browser data was cleared, or you were in a private window. Keep important files on Drive or GitHub.',
    '- **Drive says no internet connection:** check Wi-Fi or mobile data, then try again.',
    '- **Push says remote changed:** reload the repository, merge by hand, push again.',
    '- **Folder button missing:** your browser cannot open folders. Use `open`.',
    '- **Still the old version:** close the app fully and reopen it while online.',
    '',
    '## Plain-words glossary',
    '',
    '- **Draft:** your working copy, kept in this browser until you save or send it.',
    '- **Workspace:** the files and folders in the side panel. Removing one only removes it from the list.',
    '- **Front matter:** the small settings block at the top of a file.',
    '- **Token:** a password-like key from GitHub so mdstudio can push for you. Keep it secret.',
    '',
    '## Learn more',
    '',
    'Read the full [guide](/guide), or check the [privacy policy](/privacy) and [terms](/terms). mdstudio is free software under GPL-3.0 and has no sponsors.'
  ].join('\n'),
  id: [
    '---',
    'layout: narrow',
    'toc: true',
    '---',
    '',
    '# Selamat datang di mdstudio',
    '',
    'Ruang kerja Markdown yang berjalan di browser. Tulis di satu sisi, lihat halaman jadinya di sisi lain. Tanpa akun, tanpa instalasi, dan tidak ada yang diunggah sampai Anda sendiri mengirimnya ke suatu tempat.',
    '',
    '> [!TIP]',
    '> Berkas ini demo langsung. Ubah apa saja dan pratinjau berubah saat Anda mengetik. Tekan `Ctrl/⌘ K` lalu ketik kata untuk mencari aksi apa pun dari namanya.',
    '',
    '## 5 menit pertama',
    '',
    '1. **Ubah sesuatu.** Edit judul ini atau kata mana saja. Pratinjau mengikuti.',
    '2. **Ganti tampilan.** `editor`, `split`, dan `pratinjau` ada di bilah atas (di bilah bawah pada ponsel).',
    '3. **Pakai strip format.** Satu ketukan menambah tebal, tautan, daftar, tabel, dan blok kode.',
    '4. **Mulai berkas sendiri.** `baru` membuat berkas kosong, `buka` memilih berkas dari perangkat, `folder` memuat satu folder penuh (hanya browser Chromium).',
    '5. **Simpan.** Draf tersimpan otomatis hanya di browser ini. Untuk salinan permanen pakai `simpan ke perangkat`, `ke drive`, atau `commit & push`.',
    '',
    '## Sumber mana yang cocok?',
    '',
    '| Sumber | Cocok untuk | Butuh | Tersimpan di |',
    '| --- | --- | --- | --- |',
    '| Perangkat ini | Catatan cepat dan berkas pribadi | Tidak ada | Penyimpanan browser dan berkas yang Anda simpan |',
    '| Google Drive | Berkas yang sama di ponsel dan laptop | Login Google, internet | Drive Anda, dengan autosave |',
    '| GitHub | README dan dokumen di repositori | Internet, token untuk push | Branch repositori |',
    '',
    'Ragu? Mulai dari perangkat Anda. Berkas apa pun bisa dikirim ke Drive nanti dengan `ke drive`.',
    '',
    '## Ke mana berkas Anda pergi',
    '',
    'Setiap grup toolbar diawali ikon kecil, jadi lingkup tiap tombol selalu jelas.',
    '',
    '- **Browser & perangkat:** `baru`, `buka`, `folder`, `simpan ke perangkat`. Tidak ada yang diunggah.',
    '- **Berkas:** `ubah nama` (`F2`), `salin`, `duplikat`, `lihat saja`.',
    '- **Google Drive:** `buka Drive`, `ke drive`, `hapus di Drive`, `autosave`.',
    '- **GitHub:** `pratinjau situs`, `commit & push`, `salin ke drive`. Aktif hanya untuk berkas repositori.',
    '',
    '`Ctrl/⌘ S` menyimpan berkas di tempat asalnya: berkas Drive ke Drive, berkas perangkat ke perangkat. Berkas GitHub memakai `commit & push`.',
    '',
    '## Mengelola daftar berkas',
    '',
    '- **Pilih dan hapus:** tombol daftar centang di header *berkas* memungkinkan Anda mencentang berkas atau seluruh folder, lalu mengeluarkannya dari workspace. Tidak ada yang dihapus dari perangkat, Drive, atau GitHub.',
    '- **Hanya Markdown:** tombol filter menyembunyikan berkas kode sehingga hanya berkas `.md` yang tampil.',
    '- **Kunci edit:** `lihat saja` mengunci editor agar tidak terketik tanpa sengaja.',
    '- **Gambar:** path relatif seperti `./img/a.png` dimuat dari workspace. Gambar `https://` apa pun dimuat dari host-nya. Jika gagal, diganti tautan.',
    '',
    '## Google Drive, folder demi folder',
    '',
    '1. Tekan `drive` lalu masuk dengan Google.',
    '2. Panel samping menampilkan penjelajah folder: bilah path di atas, folder dulu, lalu berkas.',
    '3. Klik folder untuk masuk, klik segmen path untuk kembali, klik berkas untuk membukanya.',
    '4. Pakai tombol `⋯` di baris mana pun (atau klik kanan) untuk **ubah nama**, **pindahkan ke…**, atau **pindahkan ke sampah**. Folder juga bisa **menyimpan berkas terbuka di sini**.',
    '5. Tombol di header membuat **folder baru**, menyimpan berkas terbuka ke folder yang sedang dilihat, menyegarkan daftar, dan keluar.',
    '6. `ke drive` pada berkas perangkat atau GitHub menanyakan folder tujuan, dan Anda bisa membuat folder baru saat itu juga.',
    '',
    '> [!NOTE]',
    '> Sampah bisa dipulihkan dari Drive. Jika nama sudah dipakai di folder, salinan baru diberi nomor, jadi tidak ada yang tertimpa.',
    '',
    'Autosave mengunggah berkas Drive saat Anda mengetik. Status di bilah bawah berbunyi `tersinkron`, `menyinkron`, `off` (offline), `konflik`, atau `perlu login`. Konflik hanya muncul bila isi berkas benar-benar berubah di Drive sejak Anda membukanya.',
    '',
    '## GitHub dalam 3 langkah',
    '',
    '1. Tempel `user/repo`, link folder `/tree/…`, atau link berkas `/blob/…` ke kotak GitHub lalu tekan `muat`.',
    '2. Edit di workspace. `pratinjau situs` menampilkan `index.html` terdekat dalam sandbox.',
    '3. Isi token fine-grained dengan akses tulis contents, lalu `commit & push`. Token hanya hidup di tab ini, dan push tidak pernah menimpa perubahan di remote.',
    '',
    '## Markdown yang bisa dipakai',
    '',
    '### Teks dan daftar',
    '',
    'Teks biasa menjadi **tebal**, *miring*, ~~coret~~, `kode sebaris`, ==sorot==, dan x^2^. Tautan seperti https://github.com/arlingkin/mdstudio otomatis bisa diklik.',
    '',
    '- [x] Pratinjau langsung',
    '- [x] HTML tersanitasi',
    '- [x] Folder Drive dan repositori GitHub',
    '- [ ] Dokumen Anda berikutnya',
    '',
    '### Alert',
    '',
    '> [!NOTE]',
    '> Informasi latar yang berguna.',
    '',
    '> [!WARNING]',
    '> Cadangkan sebelum menghapus apa pun.',
    '',
    '`[!TIP]`, `[!IMPORTANT]`, dan `[!CAUTION]` juga tersedia.',
    '',
    '### Kode',
    '',
    '```js',
    'const sum = (a, b) => a + b;',
    'console.log(sum(2, 3));',
    '```',
    '',
    '### Matematika',
    '',
    'Sebaris: $E=mc^2$. Blok:',
    '',
    '$$',
    '\\int_0^1 x^2\\,dx = \\frac13',
    '$$',
    '',
    'Mata uang seperti $5 dan $10 tetap teks biasa.',
    '',
    '### Diagram',
    '',
    '```mermaid',
    'graph TD',
    '  A[Tulis] --> B{Pratinjau}',
    '  B -->|sudah bagus| C[Simpan]',
    '  B -->|perlu diperbaiki| A',
    '```',
    '',
    '### Front matter',
    '',
    'Pengaturan di bagian paling atas berkas, di antara dua baris `---`:',
    '',
    '| Kunci | Nilai |',
    '| --- | --- |',
    '| `layout` | narrow, wide |',
    '| `theme` | dark, light |',
    '| `toc` | true, false |',
    '',
    '## Pintasan',
    '',
    '| Tombol | Aksi |',
    '| --- | --- |',
    '| `Ctrl/⌘ N` / `Alt N` | Berkas baru |',
    '| `Shift E` / `Shift S` / `Shift P` | Editor / split / pratinjau (saat tidak mengetik; tekan Esc dulu) |',
    '| `Alt Shift E` / `Alt Shift S` / `Alt Shift P` | Editor / split / pratinjau, juga saat mengetik |',
    '| `Alt Shift Space` | Ganti warna aksen |',
    '| `Alt I` | Detail dokumen |',
    '| `Ctrl/⌘ Shift T` / `Alt T` | Tampil/sembunyi bilah format |',
    '| `Ctrl/⌘ K` | Palet perintah |',
    '| `Ctrl/⌘ S` | Simpan |',
    '| `Ctrl/⌘ O` | Buka berkas |',
    '| `Ctrl/⌘ B` / `Ctrl/⌘ I` | Tebal / miring |',
    '| `Ctrl/⌘ \\` | Tampil/sembunyi panel samping |',
    '| `Ctrl/⌘ Shift F` | Mode fokus |',
    '| `F2` | Ubah nama berkas terbuka |',
    '| `Esc` | Tutup palet, panel, atau mode fokus |',
    '',
    '## Di ponsel',
    '',
    'Bilah bawah berisi *berkas*, *editor*, *split*, *pratinjau*, dan *lainnya*. *Berkas* membuka panel berkas, *lainnya* membuka semua aksi yang dikelompokkan per lingkup, dan strip format berada di atas bilah saat Anda mengedit.',
    '',
    '## Pasang dan offline',
    '',
    'Buka mdstudio sekali saat online, lalu tambahkan ke layar utama (Chrome: menu → *Instal aplikasi*; Safari: *Bagikan* → *Tambah ke Layar Utama*). Editor, draf, dan berkas perangkat bisa dipakai offline. Drive, GitHub, dan gambar online butuh koneksi.',
    '',
    '## Pemecahan masalah',
    '',
    '- **Berkas hilang:** data browser terhapus, atau Anda memakai jendela privat. Simpan berkas penting di Drive atau GitHub.',
    '- **Drive menyatakan tidak ada koneksi internet:** periksa Wi-Fi atau data seluler, lalu coba lagi.',
    '- **Push menyatakan remote berubah:** muat ulang repositori, gabungkan manual, push lagi.',
    '- **Tombol folder tidak ada:** browser Anda tidak bisa membuka folder. Pakai `buka`.',
    '- **Masih versi lama:** tutup aplikasi sepenuhnya lalu buka lagi saat online.',
    '',
    '## Istilah sederhana',
    '',
    '- **Draf:** salinan kerja Anda, disimpan di browser ini sampai Anda menyimpan atau mengirimnya.',
    '- **Workspace:** berkas dan folder di panel samping. Menghapusnya hanya mengeluarkannya dari daftar.',
    '- **Front matter:** blok pengaturan kecil di bagian atas berkas.',
    '- **Token:** kunci mirip kata sandi dari GitHub agar mdstudio bisa melakukan push. Rahasiakan.',
    '',
    '## Pelajari lebih lanjut',
    '',
    'Baca [panduan](/guide) lengkap, atau lihat [kebijakan privasi](/privacy) dan [ketentuan](/terms). mdstudio adalah perangkat lunak bebas GPL-3.0 dan tidak punya sponsor.'
  ].join('\n')
};

window.MD = { clip, armDelete, removeArmed, $, $$, LS, esc, dirOf, joinP, isMd, S, t, toast, persist, DB, openTab, renderAll, cur, remove: removeFiles, setMdOnly, isMdOnly: () => mdOnly, BIN, MAXB, errMsg, base, lang: () => lang, drive: { DriveSource, dapi, driveToken, G, GF, FOLDER, dirIds, stamp, importDrive, rekeyMany, busy: p => saving.has(p), invalidate: () => dlist.clear() } };
MD.ready = (async function init() {
  applyI18n();
  $('#btn-auto').setAttribute('aria-pressed', auto);
  $('#btn-mdonly').setAttribute('aria-pressed', mdOnly);
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.accent = accent;
  setMode(['editor', 'split', 'preview'].includes(LS.get('mdstudio-mode', 'split')) ? LS.get('mdstudio-mode', 'split') : 'split');
  let files = [], ui;
  try { files = await DB.all(); ui = await DB.getMeta('ui'); } catch {}
  files.forEach(f => { S.files.set(f.path, f); if (f.src && f.src.handle) handles.set(f.path, f.src.handle); });
  if (!S.files.size) {
    S.tabs = [];
    S.active = null;
  } else {
    S.tabs = ((ui && ui.tabs) || []).filter(p => S.files.has(p));
    S.active = ui && S.files.has(ui.active) ? ui.active : S.tabs[0] ?? null;
    S.active ??= [...S.files.keys()][0];
    if (!S.tabs.includes(S.active)) S.tabs.push(S.active);
  }
  renderAll();
})();
})();
