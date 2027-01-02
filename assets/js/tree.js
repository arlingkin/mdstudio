// Tabs, sidebar file tree, multi-select and filters. Owns selection, filter and folder-open state.
// Input: app state and helpers from app.js. Output: render and selection functions. Load before app.js.
'use strict';
window.createTree = env => {
const { $, $$, S, t, LS, base, isMd, toast, tree, tabsEl } = env;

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

/** @param {string} text raw search box value */
function setQuery(text) { query = text.trim().toLowerCase(); renderTree(); }

return { renderTabs, renderTree, syncSel, setSel, setMdOnly, setQuery, under, visiblePaths, sel, dirState,
  isMdOnly: () => mdOnly, isSelecting: () => selMode };
};
