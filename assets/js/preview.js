// File action sheet and lightbox preview for /drive. Input: a Drive file record; output: a <dialog>.
// Only files below PREVIEW_MAX are previewed or fetched in-page.
// Runs after drive.js and uses its helpers. File bytes are untrusted: only textContent and typed blob URLs.
'use strict';
const PREVIEW_MAX = 15 * 1024 * 1024, PREVIEW_TIMEOUT = 120000, TEXT_MAX = 200000, HEX_MAX = 4096, ZIP_MAX = 500;
// Text and hex views download only this much; enough for TEXT_MAX characters of mostly-ASCII text.
const HEAD_BYTES = 512 * 1024;
// Extension fallback for uploads that Drive labels application/octet-stream.
const PREVIEW_TYPES = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', avif:'image/avif', bmp:'image/bmp', svg:'image/svg+xml',
  mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm', mov:'video/quicktime', mp3:'audio/mpeg', m4a:'audio/mp4', ogg:'audio/ogg', wav:'audio/wav', flac:'audio/flac', pdf:'application/pdf' };

const canPreview = x => !x.mimeType.startsWith('application/vnd.google-apps.') && x.size !== undefined && +x.size < PREVIEW_MAX;
const previewType = x => /^(image|video|audio)\/|^application\/pdf$/.test(x.mimeType) ? x.mimeType : PREVIEW_TYPES[x.name.split('.').pop().toLowerCase()] || '';

// Returns the text when the bytes are clean UTF-8, else null. `cut` tolerates a character split at the end.
function asText(bytes, cut) {
  if (bytes.includes(0)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: cut }); } catch { return null; }
}
// Names and sizes from a ZIP central directory (apk, jar, zip, docx). Null when not a readable ZIP.
function zipEntries(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22 || v.getUint32(0, true) !== 0x04034b50) return null;
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 65558 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) return null;
  const total = v.getUint16(end + 10, true), rows = [];
  let at = v.getUint32(end + 16, true);
  while (rows.length < Math.min(total, ZIP_MAX) && at + 46 <= bytes.length && v.getUint32(at, true) === 0x02014b50) {
    const len = v.getUint16(at + 28, true);
    rows.push({ name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + len)), size: v.getUint32(at + 24, true) });
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return rows.length ? { total, rows } : null;
}
const hexDump = bytes => Array.from({ length: Math.ceil(Math.min(bytes.length, HEX_MAX) / 8) }, (_, i) => {
  const row = [...bytes.subarray(i * 8, i * 8 + 8)];
  return (i * 8).toString(16).padStart(6, '0') + '  ' + row.map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(23) + '  ' + row.map(b => b > 31 && b < 127 ? String.fromCharCode(b) : '.').join('');
}).join('\n');

// Non-media view: text, else archive listing, else hex.
function dataView(bytes, cut) {
  const text = asText(bytes, cut);
  if (text !== null) return [el('pre', text.slice(0, TEXT_MAX) + (cut || text.length > TEXT_MAX ? '\n…' : '') || t('empty'))];
  const zip = zipEntries(bytes);
  if (zip) {
    const ul = el('ul', '', 'zip');
    ul.append(...zip.rows.map(r => { const li = el('li'); li.append(el('span', r.name), el('small', size(r.size))); return li; }));
    return [el('small', `${t('inside')}: ${zip.total}${zip.total > zip.rows.length ? ` (${zip.rows.length})` : ''}`), ul];
  }
  return [el('small', t('binary')), el('pre', hexDump(bytes), 'hex')];
}

async function preview(x) {
  const dlg = document.querySelector('#view'), body = dlg.querySelector('.body'), actions = dlg.querySelector('.row'), stop = new AbortController();
  let url = '';
  const link = (label, cls) => el('a', t(label), 'btn ' + cls);
  const open = link('openin', '');
  open.href = x.webViewLink; open.target = '_blank'; open.rel = 'noopener';
  dlg.querySelector('h2').textContent = x.name;
  dlg.querySelector('header small').textContent = size(x.size);
  body.replaceChildren(el('p', t('loading'), 'wait'));
  actions.replaceChildren(open);
  dlg.onclose = () => { stop.abort(); dlg.querySelector('.xfer')?.remove(); body.replaceChildren(); if (url) URL.revokeObjectURL(url); };
  dlg.showModal();
  const timer = setTimeout(() => stop.abort(new DOMException('timeout', 'TimeoutError')), PREVIEW_TIMEOUT);
  try {
    const src = `${G}/files/${encodeURIComponent(x.id)}?alt=media`, type = previewType(x), kindOf = type.split('/')[0];
    const media = kindOf === 'image' || kindOf === 'video' || kindOf === 'audio' || (type === 'application/pdf' && navigator.pdfViewerEnabled);
    // Full downloads over 1 MB show the meter inside the dialog; a capped one may outlast the usual timeout.
    const get = async (headers, total = +x.size) => {
      const view = Xfer.meter('down', x.name, total, { cap: t('capdown'), max: t('max') });
      if (view) { clearTimeout(timer); dlg.querySelector('header').after(view.box); }
      try { return await Xfer.blob(await api(src, { signal: stop.signal, headers }), view); }
      finally { view?.box.remove(); }
    };
    const part = !media && +x.size > HEAD_BYTES;
    let raw = await get(part ? { Range: `bytes=0-${HEAD_BYTES - 1}` } : {}, part ? HEAD_BYTES : +x.size);
    // A ZIP keeps its index at the end, so listing it needs the whole file.
    if (raw.size < +x.size && new Uint8Array(await raw.slice(0, 2).arrayBuffer()).join() === '80,75') raw = await get({});
    if (stop.signal.aborted) return;
    const cut = raw.size < +x.size;
    const save = link('download', 'primary');
    let fetching = false;
    save.download = x.name;
    const offer = blob => { url = URL.createObjectURL(blob); save.href = url; };
    if (!cut) offer(new Blob([raw], { type: type || 'application/octet-stream' }));
    else {
      // Only the start was fetched: the rest is downloaded when actually asked for.
      save.href = '#';
      save.onclick = async e => {
        if (url) return;
        e.preventDefault();
        if (fetching) return;
        fetching = true;
        save.textContent = t('loading');
        try {
          const full = await get({});
          if (stop.signal.aborted) return;
          offer(full); save.textContent = t('download'); save.click();
        } catch (err) { save.textContent = why(err); }
        fetching = false;
      };
    }
    actions.replaceChildren(open, save);
    // Decode at most HEAD_BYTES unless it is an archive, so a large file is never copied twice.
    const fallback = async () => {
      const zip = new Uint8Array(await raw.slice(0, 2).arrayBuffer()).join() === '80,75';
      const part = zip ? raw : raw.slice(0, HEAD_BYTES);
      body.replaceChildren(...dataView(new Uint8Array(await part.arrayBuffer()), part.size < +x.size));
    };
    if (media && kindOf !== 'application') {
      const m = el(kindOf === 'image' ? 'img' : kindOf);
      if (kindOf === 'image') { m.alt = x.name; m.decoding = 'async'; } else { m.controls = true; m.playsInline = true; m.preload = 'metadata'; }
      m.onerror = fallback; // codec or format the browser cannot decode
      m.src = url;
      body.replaceChildren(m);
    } else if (media) {
      const f = el('iframe'); f.title = x.name; f.src = url; body.replaceChildren(f);
    } else await fallback();
  } catch (e) {
    // A closed dialog aborts silently; a timeout or HTTP error is shown.
    if (!stop.signal.aborted || stop.signal.reason?.name === 'TimeoutError') body.replaceChildren(el('p', why(stop.signal.aborted ? stop.signal.reason : e), 'wait'));
  } finally { clearTimeout(timer); }
}

// Small files are fetched with the session token; large ones go to the browser's own downloader, off the heap.
async function download(x) {
  const save = (href, name) => { const a = el('a'); a.href = href; if (name) a.download = name; a.rel = 'noopener'; a.click(); };
  if (!(+x.size < PREVIEW_MAX)) { if (x.webContentLink) save(x.webContentLink); else window.open(x.webViewLink, '_blank', 'noopener'); return; }
  const meter = Xfer.meter('down', x.name, +x.size, { cap: t('capdown'), max: t('max') });
  if (meter) document.querySelector('#xfers').append(meter.box); else note(t('loading'));
  try {
    const r = await api(`${G}/files/${encodeURIComponent(x.id)}?alt=media`, { signal: AbortSignal.timeout(PREVIEW_TIMEOUT * 5) });
    const url = URL.createObjectURL(new Blob([await Xfer.blob(r, meter)], { type: 'application/octet-stream' }));
    save(url, x.name);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (!meter) note('');
  } catch (e) { fail(e); }
  finally { meter?.box.remove(); }
}

// Tapping a file only opens this sheet: nothing is fetched until an action is chosen.
function fileActions(x) {
  const dlg = document.querySelector('#act'), google = x.mimeType.startsWith('application/vnd.google-apps.');
  const item = (key, name, fn, cls = '') => {
    const b = el('button', '', 'btn ' + cls); b.type = 'button';
    b.append(icon(name), el('span', t(key)));
    b.onclick = () => { dlg.close(); fn(); };
    return b;
  };
  // Rename, move and trash reuse the selection actions, so select just this file first.
  const only = fn => () => { sel = new Set([x.id]); draw(); fn(); };
  dlg.querySelector('.mark').replaceChildren(mark(x));
  dlg.querySelector('h2').textContent = x.name;
  dlg.querySelector('header small').textContent = [!google && size(x.size), !google && !canPreview(x) && t('toobig')].filter(Boolean).join(' · ');
  dlg.querySelector('.acts').replaceChildren(...[
    canPreview(x) && item('preview', 'image', () => preview(x), 'primary'),
    !google && item('download', 'download', () => download(x)),
    x.webViewLink && item('openin', 'google-drive', () => window.open(x.webViewLink, '_blank', 'noopener')),
    x.webViewLink && item('copylink', 'link', () => navigator.clipboard.writeText(x.webViewLink).then(() => note(t('copied')), fail)),
    can(x.id, 'canRename') && item('rename', 'pencil', only(rename)),
    can(x.id, 'canMoveItemWithinDrive') && item('move', 'folder-input', only(openMove)),
    can(x.id, 'canTrash') && item('del', 'trash-2', only(() => confirm(t('askdel').replace('{n}', 1)) && trash([x.id])), 'del'),
  ].filter(Boolean));
  dlg.showModal();
}
const sheet = document.querySelector('#act');
sheet.querySelector('.close').onclick = () => sheet.close();
sheet.querySelector('.close').ariaLabel = t('close');
sheet.onclick = e => { if (e.target === sheet) sheet.close(); };

const viewer = document.querySelector('#view');
viewer.querySelector('.close').onclick = () => viewer.close();
viewer.querySelector('.close').ariaLabel = t('close');
viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
