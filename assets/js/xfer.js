// Transfers for /drive with a speed readout and a speed cap. Input: a File to upload or a Response to read.
// Caps are per direction, in bytes per second (0 = none), and apply from the next chunk when changed mid-transfer.
'use strict';
const Xfer = (() => {
  const METER_MIN = 1024 * 1024, BLOCK = 256 * 1024, FAST_CHUNK = 32 * BLOCK, WINDOW_MS = 2500;
  const STEPS = [128, 256, 512, 1024, 2048, 5120, 0].map(k => k * 1024);
  const read = dir => { try { return +localStorage.getItem('mdstudio-cap-' + dir) || 0; } catch { return 0; } };
  const caps = { up: read('up'), down: read('down') };
  const bytes = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
  // Holds the average at the cap by waiting after each piece.
  function pacer(dir) {
    let due = 0;
    return async n => {
      if (!caps[dir]) return;
      due = Math.max(due, performance.now() - 250) + n / caps[dir] * 1000;
      const wait = due - performance.now();
      if (wait > 0) await new Promise(ok => setTimeout(ok, wait));
    };
  }
  // A pill with a spinning progress ring; tapping it reveals the cap slider. Returns null for small files.
  function meter(dir, name, total, words) {
    if (!(total > METER_MIN)) return null;
    const box = make('div', 'xfer ' + dir), head = make('div', 'xhead'), speed = make('output', 'xspeed', '…');
    const ring = make('button', 'xring'), pct = make('span', 'xpct', '0%'), info = make('div', 'xinfo');
    const foot = make('div', 'xfoot'), done = make('small', 'xdone'), range = make('input', 'xcap'), cap = make('span', 'xlimit');
    const samples = [[performance.now(), 0]];
    ring.type = 'button'; ring.ariaLabel = words.cap; ring.title = words.cap; ring.ariaExpanded = 'false';
    ring.append(pct);
    info.append(make('b', '', name), done);
    head.append(ring, info, speed);
    foot.hidden = true;
    ring.onclick = () => { foot.hidden = !foot.hidden; ring.ariaExpanded = String(!foot.hidden); };
    range.type = 'range'; range.min = 0; range.max = STEPS.length - 1; range.ariaLabel = words.cap;
    const at = STEPS.indexOf(caps[dir]);
    range.value = at < 0 ? STEPS.length - 1 : at;
    const label = () => { cap.textContent = caps[dir] ? bytes(caps[dir]) + '/s' : words.max; };
    range.oninput = () => {
      caps[dir] = STEPS[range.value]; label();
      try { localStorage.setItem('mdstudio-cap-' + dir, caps[dir]); } catch {}
    };
    label();
    foot.append(range, cap);
    box.append(head, foot);
    const state = make('small', 'xstate'), acts = make('div', 'xacts');
    state.setAttribute('role', 'status');
    info.append(state);
    box.append(acts);
    return {
      box,
      /** Shows a status line and replaces the card's buttons. `end` stops the spinner. */
      status(text, buttons = [], end = false) {
        state.textContent = text;
        acts.replaceChildren(...buttons);
        box.classList.toggle('end', end);
        if (end) speed.textContent = '';
      },
      set(n) {
        const now = performance.now();
        samples.push([now, n]);
        while (samples.length > 2 && now - samples[0][0] > WINDOW_MS) samples.shift();
        const [t0, n0] = samples[0];
        if (now - t0 > 200) speed.textContent = bytes(Math.max(0, n - n0) / (now - t0) * 1000) + '/s';
        const p = Math.min(100, Math.round(n / total * 100));
        ring.style.setProperty('--p', p); pct.textContent = p + '%';
        done.textContent = `${bytes(n)} / ${bytes(total)}`;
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
    const pace = pacer('up');
    let at = 0;
    for (;;) {
      const end = Math.min(file.size, at + (caps.up ? BLOCK : FAST_CHUNK));
      const x = await put(url, file.slice(at, end), file.size ? `bytes ${at}-${end - 1}/${file.size}` : '', n => view?.set(at + n));
      if (x.status === 200 || x.status === 201) { view?.set(file.size); return; }
      // 308: Drive wants more. Range says how much it kept, which may be less than was sent.
      if (x.status !== 308) throw new Error('Drive ' + x.status);
      const kept = /-(\d+)$/.exec(x.getAllResponseHeaders().toLowerCase().includes('range:') ? x.getResponseHeader('Range') : '');
      const next = kept ? +kept[1] + 1 : end;
      if (next <= at) throw new Error('Drive 308');
      await pace(next - at);
      view?.set(next); // progress events can be missing on fast or cached links
      at = next;
    }
  }
  // Reads a response body piece by piece; slowing the reads slows the download itself.
  async function stream(response, view, write) {
    const reader = response.body.getReader(), pace = pacer('down');
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return n;
      await write(value);
      n += value.length;
      view?.set(n);
      await pace(value.length);
    }
  }
  // Pieces are folded into Blobs as they arrive, so the browser can move them off the JS heap.
  async function blob(response, view) {
    const done = [];
    let parts = [], held = 0;
    await stream(response, view, value => {
      parts.push(value); held += value.length;
      if (held >= FAST_CHUNK) { done.push(new Blob(parts)); parts = []; held = 0; }
    });
    return new Blob([...done, ...parts]);
  }
  return { meter, upload, blob, stream };
})();
