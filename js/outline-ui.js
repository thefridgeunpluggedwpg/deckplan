/* DeckPlan house outline editor (v1.4.0 preview): a grid canvas for phone, tablet and desktop.
   Touch: tap to add corners, tap a wall to select it, pinch / two-finger drag / zoom buttons, on-screen keypad for lengths.
   Mouse: click to add, hover highlight, wheel zoom, drag to pan, Enter closes, Esc deselects, Delete/Backspace removes a corner, Ctrl+Z undoes.
   Orthogonal walls only. The typed lengths are the saved data; the corners are always rebuilt from them. */
(function () {
  const DP = window.DP, OL = DP.OL;
  const $ = (s, el = document) => el.querySelector(s);
  let pts = [], closed = false, sel = null, hover = null, ghost = null, undo = [], bound = false, big = false, kp = null;
  let W = 340, H = 300;
  let view = { s: 10, ox: 20, oy: 20, manual: false };

  const S = () => window.DeckPlanApp.state.site;
  const coarse = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const wide = () => window.innerWidth >= 900;
  const snapStep = () => { const v = $('#olSnap'); return v ? +v.value : 0.5; };
  const snap = (v) => Math.round(v / snapStep()) * snapStep();
  const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  const clone = (p) => p.map((q) => q.slice());
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toast(msg) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3600); }
  function buzz() { try { navigator.vibrate && navigator.vibrate(18); } catch (e) { /* ignore */ } }

  /* ---- state <-> memory ---- */
  function pull() { // rebuild corners from the stored lengths unless memory already matches them
    const o = S().outline;
    const mem = pts.length >= 2 ? JSON.stringify(OL.segsFromPts(pts, closed)) : '[]';
    const stored = JSON.stringify(((o && o.segs) || []).map((q) => ({ d: q.d, len: q.len })));
    if (mem === stored) return;
    const r = OL.pointsFromSegs((o && o.segs) || []);
    if (r) { pts = r.pts; closed = r.closed; } else { pts = []; closed = false; }
    sel = null; undo = []; view.manual = false;
  }
  function push() { // memory -> state
    const segs = pts.length >= 2 ? OL.segsFromPts(pts, closed) : [];
    const o = S().outline || (S().outline = { mode: 'draw', segs: [] });
    o.mode = 'draw'; o.segs = segs || [];
    window.DeckPlanApp.changed();
  }
  const snapshot = () => { undo.push({ pts: clone(pts), closed, sel: sel && { ...sel } }); if (undo.length > 80) undo.shift(); };

  /* ---- view (1 svg unit = 1 css pixel) ---- */
  function fit() {
    let x0 = 0, y0 = 0, x1 = 30, y1 = 18;
    if (pts.length) { x0 = Math.min(...pts.map((q) => q[0])); x1 = Math.max(...pts.map((q) => q[0])); y0 = Math.min(...pts.map((q) => q[1])); y1 = Math.max(...pts.map((q) => q[1])); }
    const w = Math.max(x1 - x0, 24) + 8, h = Math.max(y1 - y0, 14) + 8;
    const s = Math.min(W / w, H / h);
    view = { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s, manual: false };
  }
  function emptyView() { const s = Math.max(8, Math.min(W / 34, H / 26)); view = { s, ox: 2 * s, oy: 2 * s, manual: false }; }
  function ensureView() { // while drawing the grid stays put so a tap lands where the finger is; it only zooms out when a corner would leave the canvas
    if (view.manual) return;
    if (!pts.length) { emptyView(); return; }
    const inside = pts.every((q) => { const P = [view.ox + q[0] * view.s, view.oy + q[1] * view.s]; return P[0] >= 14 && P[0] <= W - 14 && P[1] >= 14 && P[1] <= H - 14; });
    if (closed || !inside) fit();
  }
  function zoomBy(f, cx, cy) {
    const s2 = Math.max(3, Math.min(160, view.s * f)), r = s2 / view.s;
    view.ox = cx - (cx - view.ox) * r; view.oy = cy - (cy - view.oy) * r; view.s = s2; view.manual = true;
  }
  const px = (p) => [view.ox + p[0] * view.s, view.oy + p[1] * view.s];
  const wd = (x, y) => [(x - view.ox) / view.s, (y - view.oy) / view.s];

  /* ---- drawing ---- */
  function draw(keepRows) {
    const svg = $('#olSvg'); if (!svg || !svg.clientWidth) return;
    ensureView();
    const t = coarse() ? 1.25 : 1;
    let h = '';
    const steps = [0.5, 1, 2, 5, 10, 20], step = steps.find((q) => q * view.s >= 14) || 20;
    const a = wd(0, 0), b = wd(W, H);
    for (let x = Math.ceil(a[0] / step) * step; x <= b[0]; x += step) { const X = px([x, 0])[0]; h += '<line x1="' + X + '" y1="0" x2="' + X + '" y2="' + H + '" class="' + (Math.abs(x % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    for (let y = Math.ceil(a[1] / step) * step; y <= b[1]; y += step) { const Y = px([0, y])[1]; h += '<line x1="0" y1="' + Y + '" x2="' + W + '" y2="' + Y + '" class="' + (Math.abs(y % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    h += '<text x="8" y="16" class="lab">FRONT (street) ↑</text><text x="' + (W - 8) + '" y="' + (H - 8) + '" class="lab" text-anchor="end">REAR (deck side) ↓</text>';
    const n = pts.length, m = closed ? n : n - 1;
    if (closed && n >= 3) h += '<polygon class="fill" points="' + pts.map((q) => px(q).join(',')).join(' ') + '"/>';
    for (let i = 0; i < m; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % n]);
      const on = sel && sel.kind === 'seg' && sel.i === i, hv = hover && hover.kind === 'seg' && hover.i === i;
      h += '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + B[0] + '" y2="' + B[1] + '" class="wall' + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      const len = Math.abs(pts[(i + 1) % n][0] - pts[i][0]) + Math.abs(pts[(i + 1) % n][1] - pts[i][1]);
      const txt = DP.fmt(len, 4), plen = Math.hypot(A[0] - B[0], A[1] - B[1]);
      if (plen < txt.length * 6.5 + 10) continue; // too short to label; the list has it
      const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, vert = Math.abs(A[0] - B[0]) < 0.5, cls = 'dimt' + (on || hv ? ' on' : '');
      h += vert ? '<text x="' + (mx + 5) + '" y="' + my + '" class="' + cls + '" transform="rotate(-90 ' + (mx + 5) + ' ' + my + ')" text-anchor="middle">' + esc(txt) + '</text>'
        : '<text x="' + mx + '" y="' + (my - 6) + '" class="' + cls + '" text-anchor="middle">' + esc(txt) + '</text>';
    }
    if (ghost && !closed && n) {
      const A = px(pts[n - 1]), G = px(ghost);
      h += '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + G[0] + '" y2="' + G[1] + '" class="ghost"/><circle cx="' + G[0] + '" cy="' + G[1] + '" r="5" class="ghostpt"/>';
      const len = Math.abs(ghost[0] - pts[n - 1][0]) + Math.abs(ghost[1] - pts[n - 1][1]);
      h += '<text x="' + (G[0] + 10) + '" y="' + (G[1] - 8) + '" class="dimt on">' + esc(DP.fmt(len, 4)) + '</text>';
    }
    pts.forEach((q, i) => {
      const P = px(q), on = sel && sel.kind === 'pt' && sel.i === i, hv = hover && hover.kind === 'pt' && hover.i === i, first = i === 0 && !closed && n >= 3;
      h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + ((first ? 10 : on || hv ? 8 : 6) * t) + '" class="pt' + (on ? ' on' : hv ? ' hov' : '') + (first ? ' first' : '') + '"/>';
    });
    if (!n) h += '<text x="' + W / 2 + '" y="' + H / 2 + '" class="hint" text-anchor="middle">' + (coarse() ? 'Tap' : 'Click') + ' to place the first corner</text>';
    svg.innerHTML = h;
    svg.style.cursor = hover ? 'pointer' : closed ? 'default' : 'crosshair';
    const has = (id, on) => { const el = $('#' + id); if (el) el.disabled = !on; };
    has('olUndo', undo.length > 0); has('olDelPt', pts.length > 0); has('olClear', pts.length > 0);
    has('olBump', !!(closed && sel && sel.kind === 'seg')); has('olCut', !!(closed && sel && sel.kind === 'seg'));
    const msg = $('#olMsg');
    if (msg) {
      const ol = OL.analyze({ outline: { mode: 'draw', segs: S().outline.segs } });
      msg.className = 'note' + (ol ? '' : ' ol-warn');
      const verb = coarse() ? 'Tap' : 'Click';
      msg.innerHTML = !pts.length ? verb + ' the grid to drop corners one after another. Walls snap straight.'
        : !closed ? (n >= 3 ? verb + ' the big green first corner' + (coarse() ? '' : ' (or press Enter)') + ' to close the shape.' : 'Keep going. ' + verb + ' a wall to type its length.') + ' Until it is closed, the drawings use the simple rectangle.'
        : ol ? 'Closed: <b>' + DP.fmt(ol.w) + ' × ' + DP.fmt(ol.h) + '</b> overall, ' + ol.edges.length + ' walls. ' + verb + ' a wall (or its number in the list) to type its length.' : 'This outline is not valid yet: ' + esc(OL.validate(pts).why || 'check the walls') + '.';
    }
    if (!keepRows) rows();
  }
  function rows() {
    const box = $('#olSegs'); if (!box) return;
    const segs = pts.length >= 2 ? OL.segsFromPts(pts, closed) || [] : [];
    const arrow = { R: '→', L: '←', B: '↓', F: '↑' };
    const mode = coarse() ? 'none' : 'text';
    box.innerHTML = segs.map((q, i) => '<div class="olrow' + (sel && sel.kind === 'seg' && sel.i === i ? ' on' : '') + '" data-i="' + i + '"><span class="olno">' + (i + 1) + '</span><span class="oldir">' + arrow[q.d] + ' ' + OL.NAME[q.d] + '</span><input data-ol="' + i + '" value="' + esc(q.len) + '" inputmode="' + mode + '" enterkeyhint="done" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Wall ' + (i + 1) + ' length"></div>').join('');
    if (kp) { const inp = $('#olSegs input[data-ol="' + kp.i + '"]'); if (inp) { inp.focus({ preventScroll: true }); kpShow(inp); } }
  }

  /* ---- keypad (touch) ---- */
  function kpShow(inp) {
    const k = $('#olKeypad'); if (!k) return;
    kp = { i: +inp.dataset.ol }; k.hidden = false; document.body.classList.add('kp-open');
    const dir = OL.segsFromPts(pts, closed)[kp.i];
    $('#olKpTitle').textContent = 'Wall ' + (kp.i + 1) + (dir ? ' · ' + OL.NAME[dir.d] : '');
    kpParsed(inp);
    const row = inp.closest('.olrow'); if (row) row.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
  function kpHide() { const k = $('#olKeypad'); if (k) k.hidden = true; kp = null; document.body.classList.remove('kp-open'); }
  function kpParsed(inp) { const ft = DP.parseLen(inp.value); $('#olKpVal').textContent = inp.value || ' '; $('#olKpParsed').textContent = !inp.value ? '' : isFinite(ft) ? '= ' + DP.fmt(ft, 16) : 'not a length yet'; }
  function kpKey(key) {
    const inp = kp && $('#olSegs input[data-ol="' + kp.i + '"]'); if (!inp) return;
    if (key === 'back') inp.value = inp.value.slice(0, -1);
    else if (key === 'clear') inp.value = '';
    else if (key === 'space') inp.value += ' ';
    else if (key === 'prev' || key === 'next' || key === 'done') {
      const i = kp.i, to = key === 'prev' ? i - 1 : key === 'next' ? i + 1 : -1, count = document.querySelectorAll('#olSegs input').length;
      if (key === 'done') { kpHide(); } else if (to >= 0 && to < count) kp = { i: to }; else kp = { i };
      lenInputChanged(i, inp.value, inp);
      if (key === 'done') { const cur = document.activeElement; if (cur && cur.blur) cur.blur(); }
      return;
    } else inp.value += key;
    kpParsed(inp);
  }

  /* ---- editing ---- */
  function lenInputChanged(i, raw, el) {
    const ft = DP.parseLen(raw);
    if (!isFinite(ft) || ft <= 0 || ft > 300) { el.classList.add('bad'); toast('Not a length. Try 8\' or 8\'-6"'); return; }
    el.classList.remove('bad');
    const n = pts.length, bI = (i + 1) % n, d = OL.dirOf(pts[i], pts[bI]), v = OL.V[d];
    const old = Math.abs(pts[bI][0] - pts[i][0]) + Math.abs(pts[bI][1] - pts[i][1]), delta = ft - old;
    if (Math.abs(delta) < 1e-9) { el.value = OL.fmtLen(ft); rows(); return; }
    const dirs0 = pts.map((q, k) => OL.dirOf(q, pts[(k + 1) % n]));
    // Moving a wall shifts the walls that follow it; one later wall running the same way takes up the change so the shape stays closed.
    const attempt = (from, to, sgn) => {
      const t = clone(pts);
      for (let k = from; k <= to; k++) { t[k][0] += v[0] * delta * sgn; t[k][1] += v[1] * delta * sgn; }
      const okDir = t.every((q, k) => { if (!closed && k === n - 1) return true; return OL.dirOf(q, t[(k + 1) % n]) === dirs0[k]; });
      return okDir && (!closed || OL.validate(t).ok) ? t : null;
    };
    let trial = null;
    if (!closed) trial = attempt(i + 1, n - 1, 1);
    else {
      // a notch or bump (out and back the same distance) keeps both sides equal when its depth is typed
      const k2 = i + 2, len2 = k2 < n ? Math.abs(pts[(k2 + 1) % n][0] - pts[k2][0]) + Math.abs(pts[(k2 + 1) % n][1] - pts[k2][1]) : -1;
      if (k2 < n && dirs0[k2] === OL.dirOf([0, 0], [-v[0], -v[1]]) && Math.abs(len2 - old) < 1e-6) trial = attempt(i + 1, k2, 1);
      for (let k = n - 1; k >= i + 2 && !trial; k--) if ((k - i) % 2 === 0) trial = attempt(i + 1, k, 1);
      for (let q = 0; q <= i - 2 && !trial; q++) if ((i - q) % 2 === 0) trial = attempt(q + 1, i, -1);
    }
    if (!trial) { el.value = OL.fmtLen(old); toast('That length would flip or cross another wall. Change the neighbouring wall first.'); buzz(); return; }
    snapshot(); pts = trial; sel = { kind: 'seg', i }; push(); draw();
  }
  function addPoint(w) {
    const last = pts[pts.length - 1];
    let p;
    if (!last) p = [snap(w[0]), snap(w[1])];
    else {
      p = orthoFrom(last, w);
      if (near(p, last)) { toast('Move farther from the last corner.'); return; }
      if (OL.crossesAt(pts, false, last, p, [pts.length - 2])) { toast('That wall would cross the outline.'); buzz(); return; }
    }
    snapshot(); pts.push(p); sel = { kind: 'pt', i: pts.length - 1 }; ghost = null; push(); draw();
  }
  function orthoFrom(last, w) { const x = snap(w[0]), y = snap(w[1]), dx = x - last[0], dy = y - last[1]; return Math.abs(dx) >= Math.abs(dy) ? [x, last[1]] : [last[0], y]; }
  function closeShape() {
    if (pts.length < 3 || closed) return;
    const last = pts[pts.length - 1], first = pts[0];
    const trial = clone(pts);
    if (near(last, first)) trial.pop();
    else if (!(Math.abs(last[0] - first[0]) < 1e-6 || Math.abs(last[1] - first[1]) < 1e-6)) {
      const prev = trial[trial.length - 2], horizPrev = Math.abs(prev[1] - last[1]) < 1e-6;
      trial.push(horizPrev ? [last[0], first[1]] : [first[0], last[1]]);
    }
    const tidy = OL.tidy(trial), v = OL.validate(tidy);
    if (!v.ok) { toast(v.why); buzz(); return; }
    snapshot(); pts = tidy; closed = true; sel = null; ghost = null; view.manual = false; push(); draw(); toast('Closed. ' + (coarse() ? 'Tap' : 'Click') + ' a wall to type its exact length.');
  }
  function hitTest(cx, cy, touch) {
    const rp = touch ? 22 : 12, rs = touch ? 20 : 9;
    let bp = null, bs = null;
    pts.forEach((q, i) => { const P = px(q), d = Math.hypot(P[0] - cx, P[1] - cy), r = i === 0 && !closed && pts.length >= 3 ? rp + 6 : rp; if (d <= r && (!bp || d < bp.d)) bp = { kind: 'pt', i, d }; });
    const n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % n]);
      const l2 = (B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2; if (!l2) continue;
      let t = ((cx - A[0]) * (B[0] - A[0]) + (cy - A[1]) * (B[1] - A[1])) / l2; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(cx - (A[0] + t * (B[0] - A[0])), cy - (A[1] + t * (B[1] - A[1])));
      if (d <= rs && (!bs || d < bs.d)) bs = { kind: 'seg', i, d };
    }
    if (bp && (!bs || bp.d <= 10 || bp.d <= bs.d)) return bp;
    return bs;
  }
  function onTap(cx, cy, touch) {
    const h = hitTest(cx, cy, touch);
    if (h && h.kind === 'pt') {
      if (!closed && h.i === 0 && pts.length >= 3) { closeShape(); return; }
      sel = { kind: 'pt', i: h.i }; draw(); return;
    }
    if (h && h.kind === 'seg') {
      sel = { kind: 'seg', i: h.i }; draw();
      const inp = $('#olSegs input[data-ol="' + h.i + '"]');
      if (inp) { inp.focus({ preventScroll: true }); if (!coarse()) inp.select(); const row = inp.closest('.olrow'); if (row) row.scrollIntoView({ block: 'nearest' }); }
      return;
    }
    if (closed) { sel = null; draw(); return; }
    addPoint(wd(cx, cy));
  }
  function delPoint() {
    if (!pts.length) return;
    const k = sel && sel.kind === 'pt' ? sel.i : pts.length - 1;
    snapshot();
    if (!closed) { pts.splice(k, 1); sel = null; }
    else {
      let t = clone(pts); t.splice(k, 1);
      const len = t.length, a = t[(k - 1 + len) % len], b = t[k % len];
      if (!(Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6)) {
        const before = t[(k - 2 + len) % len], horizPrev = Math.abs(before[1] - a[1]) < 1e-6;
        t.splice(k === 0 ? len : k, 0, horizPrev ? [b[0], a[1]] : [a[0], b[1]]);
      }
      t = OL.tidy(t);
      if (!OL.validate(t).ok) { undo.pop(); toast('Removing that corner would break the outline. Use Undo or Clear.'); buzz(); return; }
      pts = t; sel = null;
    }
    if (pts.length < 5) closed = pts.length >= 4 && closed;
    push(); draw();
  }
  function doUndo() { const u = undo.pop(); if (!u) return; pts = u.pts; closed = u.closed; sel = u.sel; push(); draw(); }
  function jog(out) {
    if (!(closed && sel && sel.kind === 'seg')) return;
    const n = pts.length, i = sel.i, A = pts[i], B = pts[(i + 1) % n], d = OL.dirOf(A, B), v = OL.V[d];
    const len = Math.abs(B[0] - A[0]) + Math.abs(B[1] - A[1]);
    if (len < 3) { toast('That wall is too short for a jog. Make it 3\' or longer first.'); return; }
    const jw = Math.max(1, Math.min(6, Math.round(len / 3 * 2) / 2)), depth = 2, off = Math.round(((len - jw) / 2) * 2) / 2;
    const ol = OL.analyze({ outline: { mode: 'draw', segs: OL.segsFromPts(pts, true) } });
    const e = ol && ol.edges[i]; if (!e) return;
    const k = out ? 1 : -1, nrm = [e.nx * k * depth, e.ny * k * depth];
    const p1 = [A[0] + v[0] * off, A[1] + v[1] * off], p2 = [p1[0] + nrm[0], p1[1] + nrm[1]];
    const p3 = [p2[0] + v[0] * jw, p2[1] + v[1] * jw], p4 = [p1[0] + v[0] * jw, p1[1] + v[1] * jw];
    const t = clone(pts); t.splice(i + 1, 0, p1, p2, p3, p4);
    const tt = OL.tidy(t);
    if (!OL.validate(tt).ok) { toast('A jog does not fit on that wall.'); buzz(); return; }
    snapshot(); pts = tt; sel = null; push(); draw(); toast((out ? 'Bump-out' : 'Cut-in') + ' added: ' + DP.fmt(jw) + ' wide, ' + DP.fmt(depth) + ' deep. Type the real numbers in the list.');
  }
  function seedRect() {
    const w = DP.parseLen(S().houseW), d = DP.parseLen(S().houseD);
    const ww = isFinite(w) && w > 0 ? w : 36, dd = isFinite(d) && d > 0 ? d : 30;
    pts = [[0, 0], [ww, 0], [ww, dd], [0, dd]]; closed = true; sel = null; undo = []; view.manual = false;
  }

  /* ---- big canvas ---- */
  function setBig(on) {
    big = !!on;
    const ed = $('#olEditor'); if (!ed) return;
    ed.classList.toggle('big', big); document.body.classList.toggle('ol-open', big);
    $('#olExpand').textContent = big ? 'Done · back to drawings' : 'Bigger canvas';
    if (!big) kpHide();
    view.manual = false; sizeSvg();
  }
  function sizeSvg() {
    const svg = $('#olSvg'); if (!svg || !svg.clientWidth) return;
    W = Math.round(svg.clientWidth); H = Math.round(svg.clientHeight);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    draw();
  }

  /* ---- wiring ---- */
  function refresh() {
    const ed = $('#olEditor'); if (!ed) return;
    const o = S().outline || (S().outline = { mode: 'rect', segs: [] });
    const draws = o.mode === 'draw';
    $('#olMode').value = draws ? 'draw' : 'rect';
    ed.hidden = !draws;
    [...document.querySelectorAll('.rect-only')].forEach((e) => (e.style.display = draws ? 'none' : ''));
    if (!draws && big) setBig(false);
    const ro = $('#olReadout');
    if (draws) {
      pull();
      const an = OL.analyze(S());
      if (ro) ro.textContent = an ? 'House box from the outline: ' + DP.fmt(an.w) + ' wide × ' + DP.fmt(an.h) + ' deep (used for setbacks).' : 'Close the outline to use it. Until then the rectangle is used.';
      if (!document.activeElement || !document.activeElement.dataset || document.activeElement.dataset.ol == null) { sizeSvg(); } else draw(true);
    }
  }
  function bind() {
    if (bound) return; bound = true;
    const svg = $('#olSvg');
    $('#olMode').addEventListener('change', (e) => {
      const o = S().outline || (S().outline = { mode: 'rect', segs: [] });
      if (e.target.value === 'draw') {
        o.mode = 'draw';
        if (!(o.segs && o.segs.length)) { seedRect(); o.segs = OL.segsFromPts(pts, true); }
        window.DeckPlanApp.changed();
        if (wide() && !coarse()) setBig(true);
      } else { o.mode = 'rect'; window.DeckPlanApp.changed(); }
    });
    // pointer: one finger / mouse = tap or pan, two fingers = pinch + pan, wheel = zoom
    const ptrs = new Map(); let g = null;
    const loc = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (kp) { const inp = $('#olSegs input[data-ol="' + kp.i + '"]'); const i = kp.i; kpHide(); if (inp && document.activeElement === inp) inp.blur(); if (inp) lenInputChanged(i, inp.value, inp); }
      try { svg.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      ptrs.set(e.pointerId, loc(e));
      if (ptrs.size === 1) g = { start: loc(e), moved: false, pinched: false, touch: e.pointerType !== 'mouse', last: loc(e) };
      else if (g) { g.pinched = true; const [a, b] = [...ptrs.values()]; g.d = Math.hypot(a[0] - b[0], a[1] - b[1]); g.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
    });
    svg.addEventListener('pointermove', (e) => {
      const p = loc(e);
      if (!ptrs.has(e.pointerId)) { // mouse hover
        if (e.pointerType !== 'mouse') return;
        const h = hitTest(p[0], p[1], false), key = JSON.stringify(h && [h.kind, h.i]);
        let gh = null; if (!h && !closed && pts.length) gh = orthoFrom(pts[pts.length - 1], wd(p[0], p[1]));
        if (key !== svg._hk || JSON.stringify(gh) !== JSON.stringify(ghost)) { svg._hk = key; hover = h; ghost = gh; draw(true); }
        return;
      }
      ptrs.set(e.pointerId, p);
      if (!g) return;
      if (ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (g.d && d > 4) { zoomBy(d / g.d, mid[0], mid[1]); view.ox += mid[0] - g.mid[0]; view.oy += mid[1] - g.mid[1]; draw(true); }
        g.d = d; g.mid = mid; g.moved = true; return;
      }
      if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) < 7) return;
      g.moved = true; view.ox += p[0] - g.last[0]; view.oy += p[1] - g.last[1]; view.manual = true; g.last = p; hover = null; ghost = null; draw(true);
    });
    const end = (e, cancel) => {
      if (!ptrs.has(e.pointerId)) return;
      const p = loc(e); ptrs.delete(e.pointerId);
      if (g && ptrs.size === 0) { const tap = !cancel && !g.moved && !g.pinched; const touch = g.touch; g = null; if (tap) onTap(p[0], p[1], touch); }
    };
    svg.addEventListener('pointerup', (e) => end(e, false));
    svg.addEventListener('pointercancel', (e) => end(e, true));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && (hover || ghost)) { hover = null; ghost = null; svg._hk = null; draw(true); } });
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const p = loc(e); zoomBy(Math.exp(-e.deltaY * 0.0018), p[0], p[1]); draw(true); }, { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    const zc = (f) => () => { zoomBy(f, W / 2, H / 2); draw(true); };
    $('#olZoomIn').addEventListener('click', zc(1.3)); $('#olZoomOut').addEventListener('click', zc(1 / 1.3));
    $('#olFit').addEventListener('click', () => { view.manual = false; if (!pts.length) emptyView(); else fit(); draw(true); });
    $('#olUndo').addEventListener('click', doUndo);
    $('#olDelPt').addEventListener('click', delPoint);
    $('#olClear').addEventListener('click', () => { if (!pts.length) return; snapshot(); pts = []; closed = false; sel = null; view.manual = false; push(); draw(); });
    $('#olBump').addEventListener('click', () => jog(true));
    $('#olCut').addEventListener('click', () => jog(false));
    $('#olRect').addEventListener('click', () => { snapshot(); seedRect(); push(); draw(); });
    $('#olSnap').addEventListener('change', draw);
    $('#olExpand').addEventListener('click', () => setBig(!big));
    const segs = $('#olSegs');
    segs.addEventListener('change', (e) => { const el = e.target; if (el.dataset && el.dataset.ol != null && !coarse()) lenInputChanged(+el.dataset.ol, el.value, el); });
    segs.addEventListener('focusin', (e) => {
      const el = e.target; if (!(el.dataset && el.dataset.ol != null)) return;
      const i = +el.dataset.ol;
      if (!(sel && sel.kind === 'seg' && sel.i === i)) { sel = { kind: 'seg', i }; draw(true); [...segs.querySelectorAll('.olrow')].forEach((r) => r.classList.toggle('on', +r.dataset.i === i)); }
      if (coarse()) kpShow(el);
    });
    segs.addEventListener('input', (e) => { if (kp && e.target.dataset.ol != null) kpParsed(e.target); });
    segs.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.blur(); } });
    // keypad: pointerdown is prevented so the wall box keeps focus
    const keypad = $('#olKeypad');
    keypad.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    keypad.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { kpKey(b.dataset.k); buzz(); } });
    // keyboard shortcuts (mouse users)
    document.addEventListener('keydown', (e) => {
      const ed = $('#olEditor'); if (!ed || ed.hidden) return;
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (e.key === 'Enter') { if (!closed && pts.length >= 3) { e.preventDefault(); closeShape(); } }
      else if (e.key === 'Escape') { if (sel) { sel = null; draw(); } else if (big) setBig(false); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delPoint(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
      else if (e.key === '+' || e.key === '=') { zoomBy(1.2, W / 2, H / 2); draw(true); }
      else if (e.key === '-') { zoomBy(1 / 1.2, W / 2, H / 2); draw(true); }
    });
    if (window.ResizeObserver) new ResizeObserver(() => { if (!$('#olEditor').hidden) sizeSvg(); }).observe(svg);
    window.addEventListener('resize', () => { if (big && !wide() === false) { /* keep */ } });
  }
  DP.outlineUI = { refresh, init() { bind(); refresh(); }, _view: () => ({ ...view, W, H }), _setBig: setBig };
})();
