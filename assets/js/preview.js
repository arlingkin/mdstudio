// Lightbox preview for /drive files below PREVIEW_MAX. Input: a Drive file record; output: a <dialog>.
// Runs after drive.js and uses its helpers. File bytes are untrusted: only textContent and typed blob URLs.
'use strict';
const PREVIEW_MAX = 15 * 1024 * 1024, PREVIEW_TIMEOUT = 120000, TEXT_MAX = 200000, HEX_MAX = 4096, ZIP_MAX = 500;
// Extension fallback for uploads that Drive labels application/octet-stream.
const PREVIEW_TYPES = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', avif:'image/avif', bmp:'image/bmp', svg:'image/svg+xml',
  mp4:'video/mp4', m4v:'video/mp4', webm:'video/webm', mov:'video/quicktime', mp3:'audio/mpeg', m4a:'audio/mp4', ogg:'audio/ogg', wav:'audio/wav', flac:'audio/flac', pdf:'application/pdf' };

const canPreview = x => !x.mimeType.startsWith('application/vnd.google-apps.') && x.size !== undefined && +x.size < PREVIEW_MAX;
const previewType = x => /^(image|video|audio)\/|^application\/pdf$/.test(x.mimeType) ? x.mimeType : PREVIEW_TYPES[x.name.split('.').pop().toLowerCase()] || '';

// Returns the text when the bytes are clean UTF-8, else null.
function asText(bytes) {
  if (bytes.includes(0)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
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
function dataView(bytes) {
  const text = asText(bytes);
  if (text !== null) return [el('pre', text.slice(0, TEXT_MAX) + (text.length > TEXT_MAX ? '\n…' : '') || t('empty'))];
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
  dlg.onclose = () => { stop.abort(); body.replaceChildren(); if (url) URL.revokeObjectURL(url); };
  dlg.showModal();
  const timer = setTimeout(() => stop.abort(new DOMException('timeout', 'TimeoutError')), PREVIEW_TIMEOUT);
  try {
    const raw = await (await api(`${G}/files/${encodeURIComponent(x.id)}?alt=media`, { signal: stop.signal })).blob();
    const type = previewType(x), blob = new Blob([raw], { type: type || 'application/octet-stream' });
    const bytes = new Uint8Array(await raw.arrayBuffer());
    if (stop.signal.aborted) return;
    url = URL.createObjectURL(blob);
    const save = link('download', 'primary');
    save.href = url; save.download = x.name;
    actions.replaceChildren(open, save);
    const fallback = () => body.replaceChildren(...dataView(bytes));
    const kindOf = type.split('/')[0];
    if (kindOf === 'image' || kindOf === 'video' || kindOf === 'audio') {
      const m = el(kindOf === 'image' ? 'img' : kindOf);
      if (kindOf === 'image') m.alt = x.name; else { m.controls = true; m.playsInline = true; m.preload = 'metadata'; }
      m.onerror = fallback; // codec or format the browser cannot decode
      m.src = url;
      body.replaceChildren(m);
    } else if (type === 'application/pdf' && navigator.pdfViewerEnabled) {
      const f = el('iframe'); f.title = x.name; f.src = url; body.replaceChildren(f);
    } else fallback();
  } catch (e) {
    // A closed dialog aborts silently; a timeout or HTTP error is shown.
    if (!stop.signal.aborted || stop.signal.reason?.name === 'TimeoutError') body.replaceChildren(el('p', why(stop.signal.aborted ? stop.signal.reason : e), 'wait'));
  } finally { clearTimeout(timer); }
}

const viewer = document.querySelector('#view');
viewer.querySelector('.close').onclick = () => viewer.close();
viewer.querySelector('.close').ariaLabel = t('close');
viewer.onclick = e => { if (e.target === viewer) viewer.close(); };
