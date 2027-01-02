// GitHub sign-in UI for the sidebar: header account, and the "your repositories" picker that replaces the token box.
// Uses M.gh (bridge from github.js). The OAuth token lives in memory only; localStorage keeps a yes/no hint.
(() => {
'use strict';
const M = window.MD, { $, t, toast } = M, G = M.gh;
const HINT = 'mdstudio-ghauth', PAGE = 100;
const wrap = $('#ghwrap'), link = $('#gh-auth'), mail = $('#gh-mail'), acct = $('#gh-acct'), list = $('#gh-mine'), filter = $('#gh-filter'), more = $('#gh-more'), note = $('#gh-minemsg');
let user = null, repos = [], page = 0, done = false, busy = false, msg = '';

const post = act => fetch('/api/auth/github?do=' + act, { method: 'POST', headers: { 'X-Requested-With': 'mdstudio' }, signal: AbortSignal.timeout(15000) });

const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + name); s.append(u); return s; };

function render() {
  const on = !!user;
  wrap.classList.toggle('authed', on);
  link.hidden = on;
  acct.hidden = !on;
  mail.hidden = !on;
  mail.textContent = mail.title = on ? user.email || '@' + user.login : '';
  if (!on) return;
  $('#gh-who').textContent = '@' + user.login;
  const needle = filter.value.trim().toLowerCase();
  const shown = repos.filter(r => r.full_name.toLowerCase().includes(needle));
  list.replaceChildren(...shown.map(r => {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('span');
    b.type = 'button'; b.dataset.repo = r.full_name; b.title = r.full_name;
    n.textContent = r.owner.login === user.login ? r.name : r.full_name;
    b.append(icon(r.private ? 'lock' : 'folder'), n);
    li.append(b);
    return li;
  }));
  more.hidden = done || busy;
  note.textContent = busy ? t('gh.loading') : msg || (shown.length ? '' : t('gh.norepo'));
  note.hidden = !note.textContent;
}

async function loadMore() {
  if (!user || busy || done) return;
  busy = true; msg = ''; render();
  try {
    const got = await G.api(`/user/repos?per_page=${PAGE}&sort=pushed&page=${page + 1}`);
    page++; repos = repos.concat(got); done = got.length < PAGE;
  } catch (e) { msg = G.message(e); }
  busy = false; render();
}
const lazyLoad = () => { if (user && !page && !wrap.classList.contains('fold')) loadMore(); };

function reset() { user = null; repos = []; page = 0; done = false; msg = ''; filter.value = ''; G.setToken(''); render(); }

async function signIn() {
  try {
    const r = await post('token');
    if (r.status === 401) { MD.LS.set(HINT, ''); return; }
    if (!r.ok) throw new Error('err');
    G.setToken((await r.json()).access_token);
    const me = await G.api('/user');
    // The email is optional: a user can decline or keep none, so fall back to the login name.
    const emails = await G.api('/user/emails').catch(() => []);
    user = { login: me.login, email: (emails.find(x => x.primary) || {}).email || me.email || '' };
    render(); lazyLoad();
  } catch (e) { console.warn('github sign-in failed', e.message); toast(t('gh.authfail')); }
}

$('#gh-out').addEventListener('click', async () => {
  try {
    if (!(await post('logout')).ok) throw new Error('err');
    MD.LS.set(HINT, ''); reset(); toast(t('gh.out.ok'));
  } catch { toast(t('gh.authfail')); }
});
list.addEventListener('click', e => { const b = e.target.closest('button'); if (b) G.open(b.dataset.repo); });
filter.addEventListener('input', render);
more.addEventListener('click', loadMore);
$('#gh-fold').addEventListener('click', lazyLoad);
new MutationObserver(render).observe(document.documentElement, { attributeFilter: ['lang'] });

(async () => {
  await M.ready;
  const url = new URL(location.href), result = url.searchParams.get('gh');
  if (result) {
    url.searchParams.delete('gh');
    history.replaceState(null, '', url);
    if (result === 'ok') MD.LS.set(HINT, '1');
    else toast(t(result === 'config' ? 'gh.noconfig' : 'gh.authfail'));
  }
  if (result === 'ok' || MD.LS.get(HINT) === '1') await signIn();
})();
})();
