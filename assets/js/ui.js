(() => {
'use strict';
const { $, $$, LS } = window.MD || {
  $: (s, r = document) => r.querySelector(s),
  $$: (s, r = document) => [...r.querySelectorAll(s)],
  LS: {
    get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} }
  }
};
const app = $('#app'), ta = $('#ta'), pv = $('#pv'), panes = $('.panes'), body = document.body;
const mq = matchMedia('(max-width: 800px)');
const t = (k, v) => window.MD ? MD.t(k, v) : k;
const mdOn = () => app.dataset.kind === 'md' && !app.hasAttribute('data-plain') && !ta.readOnly && !ta.disabled;

/* tooltips for labelled buttons */
function titles() {
  $$('.bar .btn, .tabbar .btn, .side .btn, .tools .btn').forEach(b => {
    if (b.dataset.i18nLabel) return;
    const s = $('span[data-i18n]', b);
    if (s) b.title = s.textContent;
  });
}

/* sidebar (desktop) */
const sideBtn = $('#btn-side');
function setSide(on) {
  app.classList.toggle('side-off', !on);
  sideBtn.setAttribute('aria-pressed', on);
  LS.set('mdstudio-side', on ? '1' : '0');
}
sideBtn.addEventListener('click', () => setSide(app.classList.contains('side-off')));
setSide(LS.get('mdstudio-side', '1') !== '0');

/* markdown formatting helper visibility */
const fmtBtn = $('#btn-fmt');
let fmtHidden = LS.get('mdstudio-fmt-hide', '0') === '1';
function setFmtHidden(hide, say) {
  fmtHidden = !!hide;
  app.classList.toggle('fmt-off', fmtHidden);
  if (fmtBtn) {
    const label = t(fmtHidden ? 'fmt.show' : 'fmt.hide');
    fmtBtn.setAttribute('aria-pressed', fmtHidden);
    fmtBtn.setAttribute('aria-label', label);
    fmtBtn.title = label;
  }
  LS.set('mdstudio-fmt-hide', fmtHidden ? '1' : '0');
  if (say && window.MD) MD.toast(t(fmtHidden ? 'fmt.hidden' : 'fmt.shown'));
}
if (fmtBtn) fmtBtn.addEventListener('click', () => setFmtHidden(!fmtHidden, true));
setFmtHidden(fmtHidden);
addEventListener('storage', e => {
  if (!e.key || e.key === 'mdstudio-fmt-hide') setFmtHidden(LS.get('mdstudio-fmt-hide', '0') === '1');
});
addEventListener('pageshow', e => {
  if (e.persisted) setFmtHidden(LS.get('mdstudio-fmt-hide', '0') === '1');
});
if (window.MD) { MD.setFmtHidden = setFmtHidden; MD.isFmtHidden = () => fmtHidden; }

/* mobile: actions sheet + bottom nav */
const more = $('#btn-more');
const sheet = on => { document.body.classList.toggle('sheet', on); more.setAttribute('aria-expanded', on); };
more.addEventListener('click', e => { e.stopPropagation(); sheet(!body.classList.contains('sheet')); });
$('#actions').addEventListener('click', e => { if (e.target.closest('.btn')) setTimeout(() => sheet(false), 0); });
document.addEventListener('click', e => { if (body.classList.contains('sheet') && !e.target.closest('#actions')) sheet(false); });
app.addEventListener('click', e => { if (e.target === app) app.classList.remove('tree-open'); });
$$('[data-go]').forEach(b => b.addEventListener('click', () => {
  app.classList.remove('tree-open');
  $('#modes [data-mode="' + b.dataset.go + '"]').click();
}));
const syncNav = () => $$('[data-go]').forEach(b => b.setAttribute('aria-pressed', app.dataset.mode === b.dataset.go));
new MutationObserver(syncNav).observe(app, { attributes: true, attributeFilter: ['data-mode'] });

/* draggable divider */
const gut = $('#gutter');
let ed = parseFloat(LS.get('mdstudio-ed', '50')) || 50;
const setEd = p => { ed = Math.min(80, Math.max(20, p)); panes.style.setProperty('--ed', ed + '%'); LS.set('mdstudio-ed', String(ed)); };
setEd(ed);
gut.addEventListener('pointerdown', e => { gut.setPointerCapture(e.pointerId); gut.classList.add('drag'); panes.classList.add('dragging'); });
gut.addEventListener('pointermove', e => {
  if (!gut.classList.contains('drag')) return;
  const r = panes.getBoundingClientRect();
  setEd((e.clientX - r.left) / r.width * 100);
});
const endDrag = () => { gut.classList.remove('drag'); panes.classList.remove('dragging'); };
gut.addEventListener('pointerup', endDrag);
gut.addEventListener('pointercancel', endDrag);
gut.addEventListener('dblclick', () => setEd(50));
gut.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') setEd(ed - 2); else if (e.key === 'ArrowRight') setEd(ed + 2); else if (e.key === 'Home') setEd(50);
});
ta.addEventListener('scroll', () => {
  if (app.dataset.mode !== 'split' || app.dataset.kind !== 'md') return;
  pv.scrollTop = ta.scrollTop / Math.max(1, ta.scrollHeight - ta.clientHeight) * (pv.scrollHeight - pv.clientHeight);
});

/* formatting */
function ins(text, a, b) {
  ta.focus();
  ta.setSelectionRange(a, b);
  if (!document.execCommand('insertText', false, text)) {
    ta.setRangeText(text, a, b, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
function wrap(l, r, ph) {
  const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
  if (s !== e && v.slice(s - l.length, s) === l && v.slice(e, e + r.length) === r) {
    const sel = v.slice(s, e);
    ins(sel, s - l.length, e + r.length);
    ta.setSelectionRange(s - l.length, s - l.length + sel.length);
    return;
  }
  const sel = v.slice(s, e) || ph;
  ins(l + sel + r, s, e);
  ta.setSelectionRange(s + l.length, s + l.length + sel.length);
}
const selected = () => ta.value.slice(ta.selectionStart, ta.selectionEnd);
function prefix(make, re) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  const a = v.lastIndexOf('\n', s - 1) + 1;
  let b = v.indexOf('\n', e);
  if (b < 0) b = v.length;
  const lines = v.slice(a, b).split('\n');
  const all = lines.every(l => re.test(l));
  const out = lines.map((l, i) => all ? l.replace(re, '') : make(i) + l.replace(re, '')).join('\n');
  ins(out, a, b);
  ta.setSelectionRange(a, a + out.length);
}
function heading() {
  const v = ta.value, s = ta.selectionStart, a = v.lastIndexOf('\n', s - 1) + 1;
  let b = v.indexOf('\n', s);
  if (b < 0) b = v.length;
  const line = v.slice(a, b), m = /^(#{1,6}) /.exec(line), n = m ? m[1].length : 1;
  const out = (n >= 4 ? '' : '#'.repeat(n + 1) + ' ') + line.replace(/^#{1,6} /, '');
  ins(out, a, b);
  ta.setSelectionRange(a + out.length, a + out.length);
}
function block(text, cursor) {
  const s = ta.selectionStart, e = ta.selectionEnd, v = ta.value;
  const nl = s > 0 && v[s - 1] !== '\n' ? '\n' : '';
  ins(nl + text, s, e);
  if (cursor != null) ta.setSelectionRange(s + nl.length + cursor[0], s + nl.length + cursor[1]);
}
const FMT = {
  bold: () => wrap('**', '**', 'bold'),
  italic: () => wrap('*', '*', 'italic'),
  strike: () => wrap('~~', '~~', 'text'),
  code: () => wrap('`', '`', 'code'),
  heading,
  quote: () => prefix(() => '> ', /^> /),
  ul: () => prefix(() => '- ', /^[-*+] (?!\[[ xX]\] )/),
  ol: () => prefix(i => (i + 1) + '. ', /^\d+\. /),
  task: () => prefix(() => '- [ ] ', /^- \[[ xX]\] /),
  link: () => {
    const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e) || 'text';
    ins('[' + sel + '](url)', s, e);
    ta.setSelectionRange(s + sel.length + 3, s + sel.length + 6);
  },
  table: () => block('| Column | Column |\n| --- | --- |\n|  |  |\n'),
  block: () => { const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd); block('```\n' + sel + '\n```\n', [4, 4 + sel.length]); },
  hr: () => block('\n---\n\n'),
  mark: () => wrap('==', '==', 'text'),
  // The ^x^ syntax does not allow spaces, so longer selections use the HTML tag.
  sup: () => /\s/.test(selected()) ? wrap('<sup>', '</sup>', '2') : wrap('^', '^', '2'),
  sub: () => wrap('<sub>', '</sub>', '2'),
  kbd: () => wrap('<kbd>', '</kbd>', 'Ctrl'),
  math: () => wrap('$', '$', 'x^2'),
  mathblock: () => { const body = selected() || 'E = mc^2'; block('$$\n' + body + '\n$$\n', [3, 3 + body.length]); },
  mermaid: () => { const body = selected() || 'flowchart LR\n  A[Start] --> B[Finish]'; block('```mermaid\n' + body + '\n```\n', [11, 11 + body.length]); },
  image: () => {
    const s = ta.selectionStart, sel = selected(), isUrl = /^https?:\/\/\S+$/.test(sel);
    const alt = isUrl ? 'alt' : sel || 'alt', url = isUrl ? sel : 'https://';
    ins('![' + alt + '](' + url + ')', s, ta.selectionEnd);
    const at = isUrl ? s + 2 : s + alt.length + 4;
    ta.setSelectionRange(at, at + (isUrl ? alt : url).length);
  },
  details: () => {
    const head = '<details>\n<summary>', body = selected() || 'Content';
    block(head + 'Title</summary>\n\n' + body + '\n\n</details>\n', [head.length, head.length + 5]);
  },
  fm: () => {
    if (/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.test(ta.value)) { MD.toast(MD.t('f.fm.exists')); return; }
    ins('---\ntoc: true\nlayout: wide\n---\n\n', 0, 0);
    ta.setSelectionRange(19, 23);
  }
};
function callout(kind) {
  const body = selected() || 'Text';
  const quoted = body.split('\n').map(l => '> ' + l).join('\n');
  const head = '> [!' + kind.toUpperCase() + ']\n';
  block(head + quoted + '\n', [head.length + 2, head.length + quoted.length]);
}

/* callout picker */
const ALERTS = ['note', 'tip', 'important', 'warning', 'caution'];
let pop = null, popFrom = null;
function closePop(refocus) {
  if (!pop) return;
  pop.remove();
  pop = null;
  popFrom.setAttribute('aria-expanded', 'false');
  if (refocus) popFrom.focus();
}
function openPop(anchor, byKeyboard) {
  if (pop) { closePop(); return; }
  popFrom = anchor;
  pop = document.createElement('div');
  pop.className = 'dx-menu fmt-pop';
  pop.setAttribute('role', 'menu');
  pop.setAttribute('aria-label', MD.t('f.alert'));
  for (const kind of ALERTS) {
    const b = document.createElement('button'), dot = document.createElement('i'), s = document.createElement('span');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    dot.className = 'fmt-dot fmt-dot-' + kind;
    dot.setAttribute('aria-hidden', 'true');
    s.textContent = MD.t('md.' + kind);
    b.append(dot, s);
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => { closePop(); if (mdOn()) callout(kind); });
    pop.append(b);
  }
  pop.addEventListener('keydown', e => {
    const list = [...pop.children], i = list.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); list[(to + list.length) % list.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); }
    else if (e.key === 'Tab') closePop();
  });
  document.body.append(pop);
  anchor.setAttribute('aria-expanded', 'true');
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  pop.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  if (byKeyboard) pop.firstChild.focus();
}
document.addEventListener('pointerdown', e => { if (pop && !pop.contains(e.target) && !popFrom.contains(e.target)) closePop(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });
addEventListener('resize', () => closePop());
const fmt = $('#fmt');
fmt.addEventListener('mousedown', e => { if (e.target.closest('[data-fmt]')) e.preventDefault(); });
fmt.addEventListener('click', e => {
  const b = e.target.closest('[data-fmt]');
  if (!b || !mdOn()) return;
  if (b.dataset.fmt === 'alert') openPop(b, e.detail === 0);
  else FMT[b.dataset.fmt]();
});
fmt.addEventListener('scroll', () => closePop());
ta.addEventListener('keydown', e => {
  if (!mdOn() || e.isComposing) return;
  const m = e.ctrlKey || e.metaKey;
  if (m && !e.altKey && !e.shiftKey) {
    const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); FMT.bold(); } else if (k === 'i') { e.preventDefault(); FMT.italic(); }
    return;
  }
  if (e.key !== 'Enter' || e.shiftKey || m || e.altKey || ta.selectionStart !== ta.selectionEnd) return;
  const v = ta.value, s = ta.selectionStart, a = v.lastIndexOf('\n', s - 1) + 1;
  const mm = /^(\s*)([-*+]|\d+\.)( \[[ xX]\])? (.*)$/.exec(v.slice(a, s));
  if (!mm) return;
  e.preventDefault();
  if (mm[4] === '') { ins('', a, s); return; }
  const mark = /\d/.test(mm[2]) ? (parseInt(mm[2], 10) + 1) + '.' : mm[2];
  ins('\n' + mm[1] + mark + (mm[3] ? ' [ ]' : '') + ' ', s, s);
});

/* status bar */
const sb = $('#sbar'), sbFile = $('#sb-file'), sbWords = $('#sb-words'), sbRead = $('#sb-read'), sbPos = $('#sb-pos'), sbIcon = $('.sb-file use'), sbChars = $('#sb-chars'), sbLines = $('#sb-lines'), sbEl = $('#sb-el'), docEl = $('#doc');
const nf = n => Number(n).toLocaleString();
const nlines = v => { let n = 1; for (let i = v.indexOf('\n'); i >= 0; i = v.indexOf('\n', i + 1)) n++; return n; };
let raf = 0;
function ghActive(f) {
  if (!f) return false;
  if (f.src && f.src.type === 'github') return true;
  const root = f.path.split('/')[0] + '/';
  return !!(MD.S && MD.S.files) && [...MD.S.files.values()].some(x => x.src && x.src.type === 'github' && x.path.startsWith(root));
}
function upd() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const f = window.MD && MD.cur();
    ['btn-save', 'btn-todrive', 'btn-ro'].forEach(id => { $('#' + id).disabled = !f; });
    const gh = ghActive(f);
    $('#gh-run').disabled = !(gh && MD.hasIndex && MD.hasIndex(f));
    ['gh-commit', 'gh-todrive'].forEach(id => { $('#' + id).disabled = !gh; });
    sb.hidden = !f;
    if (!f) return;
    const v = ta.value, w = (v.match(/\S+/g) || []).length, type = f.src && f.src.type;
    sbFile.textContent = f.path + (f.dirty ? ' ●' : '');
    sbIcon.setAttribute('href', '/assets/icons/sprite.svg#' + (type === 'drive' ? 'google-drive' : type === 'github' ? 'github' : 'hard-drive'));
    sbWords.textContent = t('sb.words', { n: nf(w) });
    sbChars.textContent = t('sb.chars', { n: nf(v.length) });
    sbLines.textContent = t('sb.lines', { n: nf(nlines(v)) });
    const md = app.dataset.kind === 'md';
    sbEl.hidden = !md;
    if (md) sbEl.textContent = t('sb.el', { n: nf(docEl.querySelectorAll('*').length) });
    sbRead.textContent = t('sb.read', { n: Math.max(1, Math.ceil(w / 200)) });
    const s = ta.selectionStart, e = ta.selectionEnd, before = v.slice(0, s);
    sbPos.textContent = t('sb.pos', { l: before.split('\n').length, c: s - before.lastIndexOf('\n') }) + (e > s ? ' · ' + t('sb.sel', { n: nf(e - s) }) : '');
    renderInfo();
  });
}
['input', 'keyup', 'click', 'select', 'focus'].forEach(ev => ta.addEventListener(ev, upd));
document.addEventListener('selectionchange', () => { if (document.activeElement === ta) upd(); });
[['#tree', { childList: true }], ['#tabs', { childList: true, subtree: true, attributes: true }], ['#doc', { childList: true }], ['#sync', { childList: true }]]
  .forEach(([sel, o]) => new MutationObserver(upd).observe($(sel), o));

/* document + workspace details */
const info = $('#info'), infoBtn = $('#sb-info');
const bytes = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
function section(title, rows) {
  const h = document.createElement('h3'), dl = document.createElement('dl');
  h.textContent = title;
  rows.forEach(([k, v]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = t(k); dd.textContent = v;
    dl.append(dt, dd);
  });
  return [h, dl];
}
function renderInfo() {
  if (info.hidden || !window.MD) return;
  const f = MD.cur(), out = [];
  if (f) {
    const v = ta.value;
    let chars = 0, nospace = 0, letters = 0, digits = 0;
    for (const ch of v) {
      chars++;
      if (/\s/.test(ch)) continue;
      nospace++;
      if (/\p{L}/u.test(ch)) letters++; else if (/\p{N}/u.test(ch)) digits++;
    }
    const w = (v.match(/\S+/g) || []).length;
    out.push(...section(t('info.doc'), [['k.words', nf(w)], ['k.chars', nf(chars)], ['k.nospace', nf(nospace)], ['k.letters', nf(letters)], ['k.digits', nf(digits)],
      ['k.lines', nf(nlines(v))], ['k.paras', nf(v.split(/\n\s*\n/).filter(x => x.trim()).length)], ['k.size', bytes(new Blob([v]).size)], ['k.read', t('k.min', { n: Math.max(1, Math.ceil(w / 200)) })]]));
    if (app.dataset.kind === 'md') {
      const q = sel => [...docEl.querySelectorAll(sel)].filter(e => !e.closest('.toc')).length;
      const boxes = [...docEl.querySelectorAll('input[type=checkbox]')];
      out.push(...section(t('info.el'), [['k.elements', nf(docEl.querySelectorAll('*').length)], ['k.headings', nf(q('h1,h2,h3,h4,h5,h6'))], ['k.links', nf(q('a[href]'))],
        ['k.images', nf(q('img'))], ['k.items', nf(q('li'))], ['k.blocks', nf(q('pre'))], ['k.tables', nf(q('table'))], ['k.quotes', nf(q('blockquote'))],
        ['k.tasks', boxes.filter(b => b.checked).length + ' / ' + boxes.length]]));
    }
  }
  const files = [...MD.S.files.values()], loaded = files.filter(x => x.src && x.src.state !== 'remote' && x.src.state !== 'skipped');
  const total = loaded.reduce((a, x) => a + (x.content || '').length, 0);
  const words = total < 3e6 ? nf(loaded.reduce((a, x) => a + ((x.content || '').match(/\S+/g) || []).length, 0)) : '—';
  const ty = x => x.src && x.src.type;
  out.push(...section(t('info.ws'), [['k.files', nf(files.length)], ['k.device', nf(files.filter(x => ty(x) !== 'drive' && ty(x) !== 'github').length)],
    ['k.drive', nf(files.filter(x => ty(x) === 'drive').length)], ['k.gh', nf(files.filter(x => ty(x) === 'github').length)],
    ['k.wchars', nf(total)], ['k.wwords', words], ['k.unsaved', nf(files.filter(x => x.dirty).length)]]));
  info.replaceChildren(...out);
}
function toggleInfo(on = info.hidden) {
  info.hidden = !on;
  infoBtn.setAttribute('aria-expanded', on);
  renderInfo();
}
infoBtn.addEventListener('click', e => { e.stopPropagation(); toggleInfo(); });
document.addEventListener('click', e => { if (!info.hidden && !e.target.closest('#info')) toggleInfo(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !info.hidden) toggleInfo(false); });

/* command palette */
const pal = $('#palette'), pin = $('#pal-in'), plist = $('#pal-list');
let items = [], sel = 0, lastFocus = null;
const click = id => () => $('#' + id).click();
const showSide = () => { if (app.classList.contains('side-off')) setSide(true); app.classList.add('tree-open'); };
function showGh(v) {
  showSide();
  const w = $('#ghwrap'), i = $('#gh-url');
  if (typeof v === 'string') i.value = v;
  w.scrollIntoView({ block: 'start' });
  if (w.classList.contains('fold')) $('#gh-fold').click();
  w.classList.remove('flash');
  void w.offsetWidth;
  w.classList.add('flash');
  i.focus({ preventScroll: true });
}
if (window.MD) MD.showGh = showGh;
function commands() {
  const c = [], f = MD.cur();
  const add = (icon, label, run, key, scope) => c.push({ icon, label: scope ? scope + ' · ' + label : label, run, key });
  const dev = t('sc.device'), drv = 'Drive', gh = 'GitHub';
  add('file-plus', t('act.new'), click('btn-new'), 'Alt+N', dev);
  add('file-text', t('act.open'), click('btn-open'), 'Ctrl+O', dev);
  if (!$('#btn-folder').hidden) add('folder-open', t('act.folder'), click('btn-folder'), '', dev);
  if (f) add('save', t('act.todevice'), click('btn-save'), '', dev);
  add('google-drive', $('#btn-drive').textContent.trim(), click('btn-drive'), '', drv);
  if (!document.querySelector('.drive-manage').hidden) add('sliders', t('w.drive.manage'), () => location.assign('/drive'), '', drv);
  if (f) add('cloud-upload', t('act.todrive'), click('btn-todrive'), '', drv);
  add('refresh-cw', t('act.auto'), click('btn-auto'), '', drv);
  if (f && f.src.type === 'drive' && f.src.id) add('trash-2', t('act.ddel'), click('btn-ddel'), '', drv);
  add('github', t('gh.go'), () => showGh(), '', gh);
  if (ghActive(f)) {
    add('play', t('gh.run'), click('gh-run'), '', gh);
    add('git-commit-horizontal', t('gh.commit'), click('gh-commit'), '', gh);
    add('cloud-upload', t('gh.todrive'), click('gh-todrive'), '', gh);
  }
  add('info', t('p.info'), () => toggleInfo(true), 'Alt+I');
  if (f) add('trash-2', t('rm.file'), () => MD.remove([f.path]), '', t('info.ws'));
  if (f) { add('pencil', t('act.rename'), click('btn-rename'), 'F2', t('sc.file')); add('copy', t('act.copy'), click('btn-copy'), '', t('sc.file')); add('copy-plus', t('act.dup'), click('btn-dup'), '', t('sc.file')); }
  if (f) {
    add('save', t('act.save'), () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })), 'Ctrl+S');
    if (app.dataset.mode !== 'preview') add('lock', t('act.ro'), click('btn-ro'));
  }
  add('pencil', t('mode.editor'), () => $('#modes [data-mode="editor"]').click(), 'Shift+E');
  add('columns-2', t('mode.split'), () => $('#modes [data-mode="split"]').click(), 'Shift+S');
  add('eye', t('mode.preview'), () => $('#modes [data-mode="preview"]').click(), 'Shift+P');
  add('sun-moon', t('act.theme'), click('btn-theme'));
  add('palette', t('act.accent'), click('btn-accent'), 'Alt+Shift+Space');
  add('filter', t('tree.mdonly'), () => MD.setMdOnly(!MD.isMdOnly(), true), '', t('tree.title'));
  add('type', t(fmtHidden ? 'fmt.show' : 'fmt.hide'), () => setFmtHidden(!fmtHidden, true), 'Alt+T', t('p.fmt'));
  add('languages', t('act.lang'), click('btn-lang'));
  if (!mq.matches) {
    add('panel-left', t('p.side'), () => setSide(app.classList.contains('side-off')), 'Ctrl+\\');
    add('maximize', t('p.focus'), toggleFocus, 'Ctrl+Shift+F');
  }
  add('files', 'Notes (/notes)', () => { location.href = '/notes'; });
  add('book-open', t('p.guide'), () => { location.href = '/guide'; });
  add('shield-check', t('w.privacy'), () => { location.href = '/privacy'; });
  add('file-text', t('w.terms'), () => { location.href = '/terms'; });
  if (mdOn() && app.dataset.mode !== 'preview') {
    [['bold', 'bold', 'Ctrl+B'], ['italic', 'italic', 'Ctrl+I'], ['strike', 'strikethrough'], ['code', 'code'], ['heading', 'heading'], ['quote', 'quote'],
     ['ul', 'list'], ['ol', 'list-ordered'], ['task', 'list-checks'], ['link', 'link'], ['table', 'table'], ['block', 'file-code'], ['hr', 'minus'],
     ['mark', 'highlighter'], ['sup', 'superscript'], ['sub', 'subscript'], ['kbd', 'keyboard'], ['math', 'sigma'], ['mathblock', 'square-sigma'],
     ['mermaid', 'workflow'], ['image', 'image'], ['details', 'list-collapse'], ['fm', 'settings-2']]
      .forEach(([k, icon, key]) => add(icon, t('f.' + k), FMT[k], key));
    ALERTS.forEach(k => add('message-square-warning', t('f.alert') + ': ' + t('md.' + k), () => callout(k)));
  }
  return c;
}
function draw() {
  plist.replaceChildren();
  if (!items.length) { const p = document.createElement('li'); p.className = 'pal-none'; p.textContent = t('p.none'); plist.append(p); return; }
  items.forEach((it, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.className = 'pal-item'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', i === sel);
    b.innerHTML = '<svg class="ic" aria-hidden="true"><use href="/assets/icons/sprite.svg#' + it.icon + '"/></svg>';
    const s = document.createElement('span'); s.textContent = it.label; b.append(s);
    if (it.key) { const k = document.createElement('kbd'); k.textContent = it.key; b.append(k); }
    b.addEventListener('click', () => run(i));
    li.append(b); plist.append(li);
  });
  const on = $('[aria-selected="true"]', plist);
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function filter() {
  const q = pin.value.trim().toLowerCase();
  items = all.filter(i => i.label.toLowerCase().includes(q));
  sel = 0;
  draw();
}
let all = [];
function openPal() {
  if (!window.MD) return;
  lastFocus = document.activeElement;
  all = commands();
  pin.value = '';
  pal.hidden = false;
  filter();
  // Touch: skip focus so the keyboard stays hidden; tapping the field opens it.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) pal.querySelector('.pal-box').tabIndex = -1, pal.querySelector('.pal-box').focus({ preventScroll: true });
  else pin.focus();
}
function closePal() {
  pal.hidden = true;
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
function run(i) {
  const it = items[i];
  if (!it) return;
  closePal();
  setTimeout(it.run, 0);
}
pin.addEventListener('input', filter);
pin.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
  else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
});
pal.addEventListener('mousedown', e => { if (e.target === pal) closePal(); });
// Keep Tab focus inside the modal palette.
pal.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const f = [...pal.querySelectorAll('input, button, [tabindex]:not([tabindex="-1"])')].filter(x => !x.hidden && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !pal.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !pal.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
});
$('#btn-palette').addEventListener('click', openPal);

/* focus mode (desktop) */
function toggleFocus() {
  const on = !body.classList.contains('focus');
  body.classList.toggle('focus', on);
  if (on) MD.toast(t('p.focushint'));
}

/* view, file and look shortcuts */
// e.code, not e.key: Alt and Shift change the typed character on some layouts.
const VIEW_KEYS = { KeyE: 'editor', KeyS: 'split', KeyP: 'preview' };
const typing = el => !!el.closest?.('input:not([type="checkbox"]):not([type="radio"]), textarea:not([readonly]), select, [contenteditable="true"]');
const interactive = el => !!el.closest?.('button, a[href], summary, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])');
document.addEventListener('keydown', e => {
  if (e.repeat || e.defaultPrevented || !pal.hidden) return;
  const mod = e.ctrlKey || e.metaKey, alt = e.altKey && !mod, view = VIEW_KEYS[e.code];
  let run;
  // Plain Shift+letter is a capital while typing, so there it needs Alt as well.
  if (view && !mod && e.shiftKey && (e.altKey || (!typing(e.target) && !interactive(e.target)))) run = () => $(`#modes [data-mode="${view}"]`).click();
  // Browsers keep Ctrl+N and Ctrl+Shift+T for themselves in a normal tab; Alt+N and Alt+T always reach the page.
  else if (e.code === 'KeyN' && !e.shiftKey && (mod ? !e.altKey : e.altKey)) run = click('btn-new');
  else if (e.code === 'KeyT' && ((mod && e.shiftKey && !e.altKey) || (alt && !e.shiftKey))) run = () => setFmtHidden(!fmtHidden, true);
  else if (e.code === 'Space' && alt && e.shiftKey) run = click('btn-accent');
  else if (e.code === 'KeyI' && alt && !e.shiftKey) run = () => toggleInfo();
  if (run) { e.preventDefault(); run(); }
});

/* global shortcuts */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!pal.hidden) { closePal(); return; }
    body.classList.remove('focus');
    sheet(false);
    // Leaving the editor makes Shift+E / S / P available.
    if (e.target === ta) ta.blur();
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'k' && !e.shiftKey) { e.preventDefault(); if (pal.hidden) openPal(); else closePal(); }
  else if (k === '\\' && !mq.matches) { e.preventDefault(); setSide(app.classList.contains('side-off')); }
  else if (k === 'f' && e.shiftKey && !mq.matches) { e.preventDefault(); toggleFocus(); }
});

$('#btn-lang').addEventListener('click', () => setTimeout(() => { setFmtHidden(fmtHidden); titles(); upd(); if (window.MD && MD.renderRate) MD.renderRate(); }, 0));
(window.MD ? MD.ready : Promise.resolve()).then(() => { setFmtHidden(fmtHidden); titles(); syncNav(); upd(); });
})();
