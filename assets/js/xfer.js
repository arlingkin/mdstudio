// Transfers for /drive with progress and speed. Input: a File to upload or a Response to read. No speed caps.
'use strict';
const Xfer = (() => {
  const METER_MIN = 1024 * 1024, CHUNK = 8 * 1024 * 1024, WINDOW_MS = 2500;
  const bytes = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
  const icon = name => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '/assets/icons/sprite.svg#' + name); s.append(u); return s;
  };
  const iconButton = (name, label, cls) => { const b = make('button', cls); b.type = 'button'; b.ariaLabel = label; b.title = label; b.append(icon(name)); return b; };
  // Minimized cards move to a bottom-corner stack; a tap on the ring brings them back.
  function dock(box, mini) {
    box.classList.toggle('mini', mini);
    const id = mini ? 'xmini' : 'xfers';
    let host = document.getElementById(id);
    if (!host) { host = make('div', ''); host.id = id; document.body.append(host); }
    host.append(box);
  }
  // A card with a progress ring, minimize and close. Returns null for small files.
  function meter(dir, name, total, words) {
    if (!(total > METER_MIN)) return null;
    const box = make('div', 'xfer ' + dir), head = make('div', 'xhead'), info = make('div', 'xinfo');
    const ring = make('button', 'xring'), pct = make('span', 'xpct', '0%'), done = make('small', 'xdone');
    const state = make('small', 'xstate'), acts = make('div', 'xacts');
    const min = iconButton('minus', words.min, 'xbtn xmin'), close = iconButton('x', words.close, 'xbtn xclose');
    const samples = [[performance.now(), 0]];
    let sent = '', rate = '';
    const line = () => { done.textContent = rate ? `${sent} · ${rate}` : sent; };
    ring.type = 'button'; ring.ariaLabel = words.min; ring.title = name;
    ring.append(pct);
    info.append(make('b', '', name), done);
    head.append(ring, info, min, close);
    state.setAttribute('role', 'status');
    close.hidden = true;
    box.append(head, state, acts);
    min.onclick = () => dock(box, true);
    close.onclick = () => box.remove();
    ring.onclick = () => dock(box, !box.classList.contains('mini'));
    return {
      box,
      /** Shows a status line and replaces the card's buttons. `end` stops the spinner and offers close. */
      status(text, buttons = [], end = false, ok = false) {
        state.textContent = text;
        acts.replaceChildren(...buttons);
        box.classList.toggle('end', end);
        close.hidden = !end;
        if (ok) pct.replaceChildren(icon('check'));
        if (end) { rate = ''; line(); }
      },
      set(n) {
        // Nobody sees a hidden tab: skip the DOM work, but keep the final state.
        if (document.hidden && n < total) return;
        const now = performance.now();
        samples.push([now, n]);
        while (samples.length > 2 && now - samples[0][0] > WINDOW_MS) samples.shift();
        const [t0, n0] = samples[0];
        if (now - t0 > 200) rate = bytes(Math.max(0, n - n0) / (now - t0) * 1000) + '/s';
        const p = Math.min(100, Math.round(n / total * 100));
        ring.style.setProperty('--p', p); pct.textContent = p + '%';
        sent = `${bytes(n)} / ${bytes(total)}`; line();
      },
    };
  }
  // One PUT of a resumable session. XHR, because fetch reports no upload progress.
  const put = (url, blob, range, progress) => new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    if (range) x.setRequestHeader('Content-Range', range);
    x.upload.onprogress = e => progress(e.loaded);
    x.onload = () => ok(x);
    x.onerror = () => no(new TypeError('network'));
    x.send(blob);
  });
  async function upload(url, file, view) {
    let at = 0;
    for (;;) {
      const end = Math.min(file.size, at + CHUNK);
      const x = await put(url, file.slice(at, end), file.size ? `bytes ${at}-${end - 1}/${file.size}` : '', n => view?.set(at + n));
      if (x.status === 200 || x.status === 201) { view?.set(file.size); return; }
      // 308: Drive wants more. Range says how much it kept, which may be less than was sent.
      if (x.status !== 308) throw new Error('Drive ' + x.status);
      const kept = /-(\d+)$/.exec(x.getAllResponseHeaders().toLowerCase().includes('range:') ? x.getResponseHeader('Range') : '');
      const next = kept ? +kept[1] + 1 : end;
      if (next <= at) throw new Error('Drive 308');
      view?.set(next); // progress events can be missing on fast or cached links
      at = next;
    }
  }
  // Pieces are folded into Blobs as they arrive, so the browser can move them off the JS heap.
  async function blob(response, view) {
    const reader = response.body.getReader(), done = [];
    let parts = [], held = 0, n = 0;
    for (;;) {
      const piece = await reader.read();
      if (piece.done) return new Blob([...done, ...parts]);
      parts.push(piece.value); held += piece.value.length; n += piece.value.length;
      if (held >= CHUNK) { done.push(new Blob(parts)); parts = []; held = 0; }
      view?.set(n);
    }
  }
  return { meter, upload, blob };
})();
