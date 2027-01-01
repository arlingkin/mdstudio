// Admin dashboard on /notes: accounts or flat note list, sort, bulk actions, takedown/restore, delete, block, template mail.
// notes.js calls show()/paint(); the server enforces admin rights on every action. UI only.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const PAGE = 20;
const T = {
  en: { dash: 'Admin dashboard', v_acc: 'By account', v_notes: 'All notes', sort: 'Sort', s_attention: 'Needs attention', s_new: 'Newest', s_big: 'Largest', all: 'Select all shown', picked: 'selected', refresh: 'Refresh', search: 'Search email, link, or title', f_all: 'All', f_reported: 'Reported', f_down: 'Taken down', f_blocked: 'Blocked', more: 'Show more', log: 'Activity log', close: 'Close',
    accounts: 'accounts', notes: 'notes', reports: 'reported', down: 'taken down', blocked: 'blocked', you: 'you', unknown: 'Email not recorded yet', seen: 'last sign-in', empty: 'Nothing matches.',
    view: 'View', takedown: 'Take down', restore: 'Restore', del: 'Delete', dismiss: 'Dismiss reports', mail: 'Send email', block: 'Block', unblock: 'Unblock', purge: 'Delete all data', confirm: 'Tap again to confirm',
    reason: 'Reason (shown to the owner)', takeOnly: 'Take down only', takeMail: 'Take down + email', compose: 'Email', template: 'Template', language: 'Language', subject: 'Subject', message: 'Message', mailApp: 'Open in mail app', send: 'Send', sent: 'Email sent.', done: 'Done.', noMail: 'Direct sending is not set up (BREVO_API_KEY, MAIL_FROM). Use your mail app.', truncated: 'Too many keys: the list is incomplete.',
    e_rate: 'Too many emails. Wait a while.', e_mail: 'The mail provider rejected the message.', e_mail_config: 'Email sending is not set up.', e_no_email: 'No email recorded for this account.', e_input: 'Fill in subject and message.', e_forbidden: 'Not allowed.', e_missing: 'Note not found.', e_login: 'Please sign in again.', e_fail: 'Something went wrong. Try again.' },
  id: { dash: 'Dashboard admin', v_acc: 'Per akun', v_notes: 'Semua catatan', sort: 'Urutkan', s_attention: 'Perlu ditindak', s_new: 'Terbaru', s_big: 'Terbesar', all: 'Pilih semua yang tampil', picked: 'dipilih', refresh: 'Muat ulang', search: 'Cari email, link, atau judul', f_all: 'Semua', f_reported: 'Dilaporkan', f_down: 'Diturunkan', f_blocked: 'Diblokir', more: 'Tampilkan lagi', log: 'Riwayat aktivitas', close: 'Tutup',
    accounts: 'akun', notes: 'catatan', reports: 'dilaporkan', down: 'diturunkan', blocked: 'diblokir', you: 'kamu', unknown: 'Email belum tercatat', seen: 'terakhir masuk', empty: 'Tidak ada yang cocok.',
    view: 'Lihat', takedown: 'Turunkan', restore: 'Pulihkan', del: 'Hapus', dismiss: 'Abaikan laporan', mail: 'Kirim email', block: 'Blokir', unblock: 'Buka blokir', purge: 'Hapus semua data', confirm: 'Ketuk lagi untuk konfirmasi',
    reason: 'Alasan (terlihat oleh pemilik)', takeOnly: 'Turunkan saja', takeMail: 'Turunkan + email', compose: 'Email', template: 'Template', language: 'Bahasa', subject: 'Subjek', message: 'Pesan', mailApp: 'Buka di aplikasi email', send: 'Kirim', sent: 'Email terkirim.', done: 'Selesai.', noMail: 'Kirim langsung belum diatur (BREVO_API_KEY, MAIL_FROM). Pakai aplikasi email.', truncated: 'Kunci terlalu banyak: daftar tidak lengkap.',
    e_rate: 'Terlalu banyak email. Tunggu sebentar.', e_mail: 'Penyedia email menolak pesan.', e_mail_config: 'Pengiriman email belum diatur.', e_no_email: 'Akun ini belum punya email tercatat.', e_input: 'Isi subjek dan pesan.', e_forbidden: 'Tidak diizinkan.', e_missing: 'Catatan tidak ditemukan.', e_login: 'Silakan masuk lagi.', e_fail: 'Terjadi kesalahan. Coba lagi.' }
};
// Placeholders: {link} note or notes page, {reason}, {site}.
const TEMPLATES = {
  takedown: { en: ['Takedown', 'Your note was taken down', 'Hello,\n\nYour note {link} was taken down and is no longer public.\nReason: {reason}\n\nReply to this email if you think this is a mistake.\n\n{site}'],
    id: ['Takedown', 'Catatanmu diturunkan', 'Halo,\n\nCatatanmu {link} sudah diturunkan dan tidak lagi bisa dibaca publik.\nAlasan: {reason}\n\nBalas email ini kalau menurutmu ini keliru.\n\n{site}'] },
  warning: { en: ['Warning', 'Warning about your note', 'Hello,\n\nPlease review {link}.\nReason: {reason}\n\nUpdate or delete it so we do not have to take it down.\n\n{site}'],
    id: ['Peringatan', 'Peringatan tentang catatanmu', 'Halo,\n\nMohon periksa {link}.\nAlasan: {reason}\n\nPerbarui atau hapus supaya tidak perlu kami turunkan.\n\n{site}'] },
  restored: { en: ['Restored', 'Your note is public again', 'Hello,\n\nWe reviewed {link} and it is public again.\n\n{site}'],
    id: ['Dipulihkan', 'Catatanmu tayang lagi', 'Halo,\n\nSetelah ditinjau, {link} sudah bisa dibaca publik lagi.\n\n{site}'] },
  blocked: { en: ['Account blocked', 'Your notes account was blocked', 'Hello,\n\nYour account can no longer publish or edit notes.\nReason: {reason}\n\nReply to this email to appeal.\n\n{site}'],
    id: ['Akun diblokir', 'Akun catatanmu diblokir', 'Halo,\n\nAkunmu tidak bisa lagi menerbitkan atau mengubah catatan.\nAlasan: {reason}\n\nBalas email ini untuk mengajukan banding.\n\n{site}'] },
  custom: { en: ['Custom', '', 'Hello,\n\n\n\n{site}'], id: ['Bebas', '', 'Halo,\n\n\n\n{site}'] }
};
const lang = () => document.documentElement.lang === 'id' ? 'id' : 'en';
const t = k => T[lang()][k] || T[lang()].e_fail;
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
const when = ms => ms ? new Date(ms).toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
let ctx = null, data = null, filter = 'all', shown = PAGE, msgKey = '', mailing = null, taking = null, request = 0;
const open = new Set(), picked = new Set();
let view_ = 'accounts', order = 'attention', visible = [], busy = false;

const say = (key, box = 'a-msg') => { if (box === 'a-msg') msgKey = key; $(box).textContent = key ? t(key) : ''; };
const act = async (action, extra) => {
  const r = await ctx.api(action, extra);
  say(r.error ? 'e_' + r.error : 'done');
  if (!r.error) await ctx.reload();
  return r;
};
const iconButton = (icon, label, onClick, sure) => {
  const b = el('button', 'btn ib');
  b.type = 'button'; b.append(ctx.icon(icon)); ctx.tip(b, t(label));
  b.addEventListener('click', () => {
    if (sure && !b.dataset.sure) { b.dataset.sure = '1'; b.classList.add('danger'); b.replaceChildren(ctx.icon('check')); ctx.tip(b, t('confirm')); return say('confirm'); }
    onClick();
  });
  return b;
};
const who = acc => acc.email || t('unknown') + ' (' + acc.id.slice(0, 8) + ')';

const view = async slug => {
  const r = await ctx.api('view', { slug });
  if (r.error) return say('e_' + r.error);
  $('v-title').textContent = r.title || slug;
  window.renderNote($('v-body'), r.body);
  $('d-view').showModal();
};

const mailLink = () => {
  $('m-app').href = 'mailto:' + encodeURIComponent(mailing.acc.email).replace('%40', '@') + '?subject=' + encodeURIComponent($('m-subject').value) + '&body=' + encodeURIComponent($('m-body').value);
};
const fill = () => {
  const [, subject, body] = TEMPLATES[$('m-tpl').value][$('m-lang').value];
  const values = { link: location.origin + '/' + (mailing.slug || 'notes'), reason: mailing.reason || '-', site: location.host };
  $('m-subject').value = subject;
  $('m-body').value = body.replace(/\{(link|reason|site)\}/g, (_, k) => values[k]);
  mailLink();
};
const compose = (acc, { slug = '', reason = '', template = 'warning' } = {}) => {
  mailing = { acc, slug, reason };
  $('m-to').textContent = acc.email;
  $('m-lang').value = lang();
  $('m-tpl').replaceChildren(...Object.entries(TEMPLATES).map(([k, v]) => new Option(v[lang()][0], k)));
  $('m-tpl').value = template;
  $('m-send').hidden = !data.mail;
  fill();
  say(data.mail ? '' : 'noMail', 'm-msg');
  $('d-mail').showModal();
};
const takedown = async notify => {
  const { acc, slug, list } = taking, reason = $('k-reason').value.trim();
  if (list) { $('d-take').close(); return bulk('takedown', list, { reason }); }
  $('k-only').disabled = $('k-mail').disabled = true;
  const r = await ctx.api('takedown', { slug, reason });
  $('k-only').disabled = $('k-mail').disabled = false;
  if (r.error) return say('e_' + r.error, 'k-msg');
  $('d-take').close(); say('done');
  await ctx.reload();
  if (notify) compose(acc, { slug, reason, template: 'takedown' });
};

const askTakedown = (target, label) => {
  taking = target; $('k-slug').textContent = label; $('k-reason').value = ''; say('', 'k-msg');
  $('k-mail').hidden = !!target.list; $('k-mail').disabled = !target.acc?.email; $('d-take').showModal();
};
/** Runs one action over several notes, then reloads once. Stops at the first error. */
const bulk = async (action, slugs, extra) => {
  if (busy || !slugs.length) return;
  busy = true; paintBulk();
  let error = '';
  for (const slug of slugs) {
    const r = await ctx.api(action, { slug, ...extra });
    if (r.error) { error = r.error; break; }
    picked.delete(slug);
  }
  busy = false;
  say(error ? 'e_' + error : 'done');
  await ctx.reload();
};
// Only rows on screen count, so a filtered-out selection is never acted on.
const chosen = test => visible.filter(x => picked.has(x.n.slug) && test(x.n)).map(x => x.n.slug);
const paintBulk = () => {
  const bar = $('a-bulk');
  bar.hidden = view_ !== 'notes' || !visible.length;
  if (bar.hidden) return;
  const all = el('input'), label = el('label', 'a-all'), count = chosen(() => true).length;
  all.type = 'checkbox'; all.checked = count === visible.length;
  all.addEventListener('change', () => { visible.forEach(x => all.checked ? picked.add(x.n.slug) : picked.delete(x.n.slug)); paintList(); });
  label.append(all, el('span', '', count ? count + ' ' + t('picked') : t('all')));
  const add = (icon, key, test, run, sure) => {
    const b = iconButton(icon, key, () => run(chosen(test)), sure);
    b.disabled = busy || !chosen(test).length;
    return b;
  };
  bar.replaceChildren(label,
    add('eye-off', 'takedown', n => !n.taken, list => askTakedown({ list }, list.length + ' ' + t('notes'))),
    add('refresh-cw', 'restore', n => n.taken, list => bulk('restore', list)),
    add('check', 'dismiss', n => n.reports, list => bulk('dismiss', list)),
    add('trash-2', 'del', () => true, list => bulk('delete', list), true));
};

const noteRow = (acc, n, flat) => {
  const row = el('div', 'a-note'), info = el('div', 'a-info'), btns = el('span', 'note-btns');
  info.append(el('span', '', n.title || n.slug), el('small', '', '/' + n.slug + ' · ' + (n.bytes / 1024).toFixed(1) + ' KB · ' + when(n.updated)));
  if (n.taken) info.append(el('small', '', t('down') + ' ' + when(n.taken) + (n.reason ? ': ' + n.reason : '')));
  if (n.reports) info.append(el('small', '', t('reports') + ': ' + n.reports));
  btns.append(iconButton('eye', 'view', () => view(n.slug)));
  if (n.taken) btns.append(iconButton('refresh-cw', 'restore', () => act('restore', { slug: n.slug })));
  else btns.append(iconButton('eye-off', 'takedown', () => {
    askTakedown({ acc, slug: n.slug }, '/' + n.slug);
  }));
  if (n.reports) btns.append(iconButton('check', 'dismiss', () => act('dismiss', { slug: n.slug })));
  btns.append(iconButton('trash-2', 'del', () => act('delete', { slug: n.slug }), true));
  if (flat) {
    info.append(el('small', '', who(acc)));
    const box = el('input');
    box.type = 'checkbox'; box.checked = picked.has(n.slug); box.setAttribute('aria-label', n.title || n.slug);
    box.addEventListener('change', () => { box.checked ? picked.add(n.slug) : picked.delete(n.slug); paintBulk(); });
    row.append(box);
  }
  row.append(info, btns);
  return row;
};
const account = ({ acc, notes }, expand) => {
  const box = el('details', 'a-acc'), head = el('summary'), body = el('div', 'a-body'), actions = el('div', 'a-row');
  head.append(el('strong', '', who(acc)), el('small', '', acc.notes.length + ' ' + t('notes') + (acc.seen ? ' · ' + t('seen') + ' ' + when(acc.seen) : '')));
  if (acc.owner) head.append(el('span', 'a-badge', t('you')));
  if (acc.blocked) head.append(el('span', 'a-badge warn', t('blocked')));
  const reports = acc.notes.reduce((sum, n) => sum + n.reports, 0);
  if (reports) head.append(el('span', 'a-badge warn', t('reports') + ' ' + reports));
  const send = iconButton('mail', 'mail', () => compose(acc));
  send.disabled = !acc.email;
  actions.append(send);
  if (acc.blocked) actions.append(iconButton('lock-open', 'unblock', () => act('unblock', { id: acc.id })));
  else if (!acc.owner) actions.append(iconButton('lock', 'block', () => act('block', { id: acc.id }), true));
  if (!acc.owner) actions.append(iconButton('trash-2', 'purge', () => act('purge', { id: acc.id }), true));
  body.append(actions, ...notes.map(n => noteRow(acc, n)));
  box.append(head, body);
  box.open = expand || open.has(acc.id);
  box.addEventListener('toggle', () => { box.open ? open.add(acc.id) : open.delete(acc.id); });
  return box;
};

/** Accounts passing the filter and search, each with only the notes that match. */
const matches = () => {
  const q = $('a-q').value.trim().toLowerCase();
  const keep = { reported: n => n.reports > 0, down: n => n.taken > 0 }[filter];
  return data.accounts.flatMap(acc => {
    if (filter === 'blocked' && !acc.blocked) return [];
    let notes = keep ? acc.notes.filter(keep) : acc.notes;
    if (keep && !notes.length) return [];
    if (q && !(acc.email || acc.id).toLowerCase().includes(q)) {
      notes = notes.filter(n => (n.slug + ' ' + n.title).toLowerCase().includes(q));
      if (!notes.length) return [];
    }
    return [{ acc, notes }];
  });
};
// Each key reads a list of notes plus the account's last sign-in; bigger sorts first.
const SORTS = {
  attention: (notes, seen) => [notes.reduce((s, n) => s + n.reports, 0), seen],
  new: notes => [Math.max(0, ...notes.map(n => n.updated || 0))],
  big: notes => [notes.reduce((s, n) => s + Number(n.bytes), 0)]
};
const sorted = (rows, notesOf) => rows.map(row => ({ row, k: SORTS[order](notesOf(row), row.acc.seen) }))
  .sort((x, y) => y.k[0] - x.k[0] || (y.k[1] || 0) - (x.k[1] || 0)).map(x => x.row);
const paintList = () => {
  const flat = view_ === 'notes', groups = matches(), expand = filter === 'reported' || filter === 'down';
  const found = flat
    ? sorted(groups.flatMap(({ acc, notes }) => notes.map(n => ({ acc, n }))), x => [x.n])
    : sorted(groups, x => x.notes);
  visible = flat ? found.slice(0, shown) : [];
  $('a-list').replaceChildren(...found.slice(0, shown).map(x => flat ? noteRow(x.acc, x.n, true) : account(x, expand)));
  if (!found.length) $('a-list').append(el('p', '', t('empty')));
  $('a-more').hidden = found.length <= shown;
  paintBulk();
};
const syncControls = () => {
  $('a-filters').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === filter)));
  $('a-views').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === view_)));
};
const jump = (f, v) => { filter = f; view_ = v; shown = PAGE; syncControls(); paintList(); };
const JUMPS = { accounts: ['all', 'accounts'], notes: ['all', 'notes'], reports: ['reported', 'notes'], down: ['down', 'notes'], blocked: ['blocked', 'accounts'] };
const paint = () => {
  document.querySelectorAll('[data-a]').forEach(x => { x.textContent = t(x.dataset.a); });
  document.querySelectorAll('[data-atip]').forEach(x => ctx && ctx.tip(x, t(x.dataset.atip)));
  document.querySelectorAll('[data-aph]').forEach(x => { x.placeholder = t(x.dataset.aph); x.setAttribute('aria-label', x.placeholder); });
  if (!data) return;
  const notes = data.accounts.flatMap(x => x.notes);
  const stats = { accounts: data.accounts.length, notes: notes.length, reports: notes.filter(n => n.reports).length, down: notes.filter(n => n.taken).length, blocked: data.accounts.filter(x => x.blocked).length };
  $('a-stats').replaceChildren(...Object.entries(stats).map(([k, v]) => { const box = el('button', 'a-stat', t(k)); box.type = 'button'; box.addEventListener('click', () => jump(...JUMPS[k])); box.prepend(el('b', '', String(v))); return box; }));
  $('a-sort').replaceChildren(...Object.keys(SORTS).map(k => new Option(t('s_' + k), k, false, k === order)));
  $('a-sort').setAttribute('aria-label', t('sort'));
  paintList();
  const emails = new Map(data.accounts.map(x => [x.id, x.email]));
  $('a-log').replaceChildren(...data.log.map(x => {
    const line = el('div');
    line.append(el('small', '', [when(x.ts), x.act, x.slug && '/' + x.slug, x.id && (emails.get(x.id) || x.id.slice(0, 8)), x.subject, x.count !== undefined && x.count + ' ' + t('notes')].filter(Boolean).join(' · ')));
    return line;
  }));
  say(msgKey || (data.truncated ? 'truncated' : ''));
};

const show = async (isAdmin, context) => {
  ctx = context;
  $('admin').hidden = !isAdmin;
  if (!isAdmin) { data = null; return; }
  const mine = ++request;
  const r = await ctx.api('admin');
  if (mine !== request) return;
  if (r.error) { paint(); return say('e_' + r.error); }
  data = r; paint();
};

$('a-q').addEventListener('input', () => { shown = PAGE; if (data) paintList(); });
$('a-filters').addEventListener('click', e => {
  const b = e.target.closest('[data-f]');
  if (!b || !data) return;
  jump(b.dataset.f, view_);
});
$('a-views').addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (b && data) jump(filter, b.dataset.v);
});
$('a-sort').addEventListener('change', () => { order = $('a-sort').value; shown = PAGE; if (data) paintList(); });
$('a-more').addEventListener('click', () => { shown += PAGE; paintList(); });
$('a-refresh').addEventListener('click', () => { say(''); ctx.reload(); });
$('k-only').addEventListener('click', () => takedown(false));
$('k-mail').addEventListener('click', () => takedown(true));
$('m-tpl').addEventListener('change', fill);
$('m-lang').addEventListener('change', fill);
$('m-subject').addEventListener('input', mailLink);
$('m-body').addEventListener('input', mailLink);
$('m-send').addEventListener('click', async () => {
  $('m-send').disabled = true;
  const r = await ctx.api('mail', { id: mailing.acc.id, subject: $('m-subject').value, body: $('m-body').value });
  $('m-send').disabled = false;
  if (r.error) return say('e_' + r.error, 'm-msg');
  $('d-mail').close();
  say('sent');
  await ctx.reload();
});

window.notesAdmin = { show, paint };
})();
