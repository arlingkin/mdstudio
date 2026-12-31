// Draws the 1200x630 note share card as a PNG with node:zlib only.
// In: { title, body, path }. Out: Buffer. Characters outside the baked Latin set (emoji, CJK) are skipped.
const zlib = require('node:zlib');
const atlas = require('./_ogfont');

const W = 1200, H = 630, PAD = 72, MAX_W = W - PAD * 2, BODY_LINE = 36, BODY_END = 533, SCAN_CHARS = 6000;
const BG = [10, 16, 32], INK = [240, 244, 252], MUTED = [178, 190, 214], ACCENT = [217, 255, 89], GLOW = [120, 166, 255], RULE = [36, 48, 78];
const pixels = zlib.inflateSync(Buffer.from(atlas.data, 'base64'));

/** Markdown/HTML -> plain paragraphs, keeping list items and headings on their own lines. */
const paragraphs = md => {
  const text = md.slice(0, SCAN_CHARS)
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    .replace(/```[\s\S]*?(```|$)|<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\2>/gi, '\n\n')
    .replace(/<\/?(p|div|br|h[1-6]|li|ul|ol|tr|table|details|summary|center)\b[^>]*>/gi, '\n\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }[e]));
  const out = [];
  let open = false;
  for (let line of text.split('\n')) {
    line = line.replace(/^\s*>+\s?/, '').replace(/^\s*\[![A-Z]+\]/, '').trim();
    if (!line || /^[-*_=|: ]{3,}$/.test(line)) { open = false; continue; }
    const heading = /^#{1,6}\s+/.test(line), item = /^([-*+]|\d+\.)\s+/.test(line);
    line = line.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+(\[[ xX]\]\s*)?/, '• ')
      .replace(/\*\*|__|~~|==|`|\*|\|/g, ' ').replace(/(^|\s)_+|_+(?=\s|$)/g, '$1').replace(/\s+/g, ' ').replace(/ ([.,;:!?)])/g, '$1').trim();
    if (!line) continue;
    if (open && !heading && !item) out[out.length - 1] += ' ' + line; else out.push(line);
    open = !heading;
  }
  return out;
};

const isIndonesian = s => {
  const count = re => (s.match(re) || []).length;
  return count(/\b(yang|dan|di|ke|dengan|untuk|ini|itu|tidak|adalah|dari|atau|bisa|saya|kamu|catatan)\b/gi) >
    count(/\b(the|and|is|are|of|to|with|for|this|that|you|it)\b/gi);
};

const clean = (font, s) => Array.from(String(s)).filter(ch => atlas.fonts[font][ch]).join('').replace(/\s+/g, ' ').trim();
const width = (font, s) => Array.from(s).reduce((n, ch) => n + (atlas.fonts[font][ch]?.[0] || 0), 0);

/** Greedy wrap into at most `max` lines; a cut last line ends with an ellipsis. */
const wrap = (font, paras, max) => {
  const lines = [];
  let cut = false;
  for (const p of paras) {
    let line = '';
    for (let word of clean(font, p).split(' ')) {
      if (!word) continue;
      const next = line ? line + ' ' + word : word;
      if (width(font, next) <= MAX_W) { line = next; continue; }
      if (line) lines.push(line);
      // Break an over-long word one glyph at a time, stopping once the card is full.
      if (width(font, word) > MAX_W) {
        let part = '', used = 0;
        for (const ch of word) {
          const w = width(font, ch);
          if (used + w > MAX_W) { lines.push(part); part = ''; used = 0; if (lines.length >= max) break; }
          part += ch; used += w;
        }
        word = part;
      }
      line = word;
      if (lines.length >= max) break;
    }
    if (lines.length >= max) { cut = true; break; }
    if (line) lines.push(line);
  }
  if (lines.length > max) cut = true;
  lines.length = Math.min(lines.length, max);
  if (cut && lines.length) {
    let last = lines[lines.length - 1];
    while (width(font, last + '…') > MAX_W) last = last.slice(0, -1);
    lines[lines.length - 1] = last.replace(/[\s.,;:]+$/, '') + '…';
  }
  return { lines, cut };
};

const canvas = () => {
  const px = Buffer.alloc(W * H * 3);
  const blend = (x, y, color, alpha) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    for (let k = 0; k < 3; k++) px[i + k] = Math.round(px[i + k] + (color[k] - px[i + k]) * alpha);
  };
  // Background: navy with a soft accent glow in the top right corner.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const glow = Math.max(0, 1 - Math.hypot(x - W, y) / 720) ** 2 * .35;
    for (let k = 0; k < 3; k++) px[(y * W + x) * 3 + k] = Math.round(BG[k] + (GLOW[k] - BG[k]) * glow);
  }
  const rect = (x, y, w, h, color, r = 0) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const dx = Math.max(r - i - .5, i + .5 - (w - r), 0), dy = Math.max(r - j - .5, j + .5 - (h - r), 0);
      blend(x + i, y + j, color, r ? Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + .5)) : 1);
    }
  };
  const text = (font, s, x, baseline, color) => {
    for (const ch of s) {
      const [adv, ox, oy, w, h, at] = atlas.fonts[font][ch];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const a = pixels[at + j * w + i];
        if (a) blend(Math.round(x) + ox + i, baseline + oy + j, color, a / 255);
      }
      x += adv;
    }
  };
  const icon = (x, y) => {
    const [w, h, at] = atlas.icon;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = at + (j * w + i) * 4;
      blend(x + i, y + j, pixels.subarray(p, p + 3), pixels[p + 3] / 255);
    }
  };
  return { px, rect, text, icon };
};

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  let crc = 0xffffffff;
  for (const b of body) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
};
const png = px => {
  const row = W * 3, raw = Buffer.alloc((row + 1) * H);
  for (let y = 0; y < H; y++) {
    const at = y * (row + 1);
    raw[at] = 1; // "Sub" filter: flat areas compress well
    for (let i = 0; i < row; i++) raw[at + 1 + i] = px[y * row + i] - (i >= 3 ? px[y * row + i - 3] : 0);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 8 })), chunk('IEND', Buffer.alloc(0))]);
};

/** @param {{title?: string, body: string, path: string}} note @returns {Buffer} PNG */
const render = ({ title, body, path }) => {
  const paras = paragraphs(body);
  // Untitled notes use their first line; a repeated heading is not printed twice.
  const head = clean('title', title || paras[0] || path) || path;
  if (paras[0] && clean('title', paras[0]).toLowerCase() === head.toLowerCase()) paras.shift();
  const c = canvas(), t = wrap('title', [head], 2);
  c.rect(0, 0, 10, H, ACCENT);
  c.icon(PAD, 46);
  c.text('ui', 'mdstudio', PAD + 68, 81, INK);
  let y = 168;
  for (const line of t.lines) { c.text('title', line, PAD, y, INK); y += 64; }
  c.rect(PAD, y - 32, 72, 5, ACCENT, 2);
  y += 20;
  const b = wrap('body', paras, Math.floor((BODY_END - y) / BODY_LINE) + 1);
  for (const line of b.lines) { c.text('body', line, PAD, y, MUTED); y += BODY_LINE; }
  c.rect(PAD, 552, MAX_W, 2, RULE);
  c.text('ui', clean('ui', path), PAD, 596, ACCENT);
  if (b.cut || t.cut) {
    const more = isIndonesian(head + ' ' + paras.join(' ')) ? 'Baca selengkapnya →' : 'Read more →';
    const w = Math.ceil(width('ui', more)) + 44;
    c.rect(W - PAD - w, 564, w, 50, ACCENT, 25);
    c.text('ui', more, W - PAD - w + 22, 598, BG);
  }
  return png(c.px);
};

module.exports = { render, paragraphs };
