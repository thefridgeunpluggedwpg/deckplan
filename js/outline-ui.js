/* DeckPlan house outline editor (v1.4.1): simple dots-and-lines grid.
   Double-tap (double-click) on empty grid = add a dot. Dots join in order; with 3+ dots the outline closes back to the first dot.
   Tap a dot to select it, drag it to move it (6" snap). Walls stay square: the two neighbours follow the dot.
   A small panel under the canvas shows the selected dot's X and Y distance from the previous dot, editable.
   Pan only starts after a 10 px move, no momentum, and lifting one finger of a pinch never moves the view. */
(function () {
  const DP = window.DP, OL = DP.OL;
  const $ = (s, el = document) => el.querySelector(s);
  let pts = [], closed = false, sel = -1, hover = -1, undo = [], bound = false, big = false;
  let dragInfo = null; // live drag labels
  let W = 340, H = 300;
  let view = { s: 10, ox: 20, oy: 20, manual: false };
  const EPS = 1e-6;

  const S = () => window.DeckPlanApp.state.site;
  const coarse = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const wide = () => window.innerWidth >= 900;
  const snap = (v) => Math.round(v * 2) / 2;
  const clone = (p) => p.map((q) => q.slice());
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toast(msg) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3200); }
  function buzz() { try { navigator.vibrate && navigator.vibrate(18); } catch (e) { /* ignore */ } }
  const fmt = (ft) => DP.fmt(Math.abs(ft), 16);

  /* ---- state <-> memory ---- */
  function pull() {
    const o = S().outline;
    const mem = pts.length >= 2 ? JSON.stringify(OL.segsFromPts(pts, closed)) : '[]';
    const stored = JSON.stringify(((o && o.segs) || []).map((q) => ({ d: q.d, len: q.len })));
    if (mem === stored) return;
    const r = OL.pointsFromSegs((o && o.segs) || []);
    if (r) { pts = r.pts; closed = r.closed; } else { pts = []; closed = false; }
    sel = -1; undo = []; view.manual = false;
  }
  function push() {
    const segs = pts.length >= 2 ? OL.segsFromPts(pts, closed) : [];
    const o = S().outline || (S().outline = { mode: 'draw', segs: [] });
    o.mode = 'draw'; o.segs = segs || [];
    window.DeckPlanApp.changed();
  }
  const snapshot = () => { undo.push({ pts: clone(pts), closed, sel }); if (undo.length > 80) undo.shift(); };

  /* ---- view (1 svg unit = 1 css pixel). The view only changes when the user pans/zooms or presses Fit. ---- */
  function fit() {
    let x0 = 0, y0 = 0, x1 = 30, y1 = 18;
    if (pts.length) { x0 = Math.min(...pts.map((q) => q[0])); x1 = Math.max(...pts.map((q) => q[0])); y0 = Math.min(...pts.map((q) => q[1])); y1 = Math.max(...pts.map((q) => q[1])); }
    const w = Math.max(x1 - x0, 24) + 8, h = Math.max(y1 - y0, 14) + 8;
    const s = Math.min(W / w, H / h);
    view = { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s, manual: false };
  }
  function emptyView() { const s = Math.max(8, Math.min(W / 34, H / 26)); view = { s, ox: 2 * s, oy: 2 * s, manual: false }; }
  let viewReady = false;
  function ensureView() { if (!viewReady) { viewReady = true; if (pts.length) fit(); else emptyView(); } }
  function zoomBy(f, cx, cy) {
    const s2 = Math.max(3, Math.min(160, view.s * f)), r = s2 / view.s;
    view.ox = cx - (cx - view.ox) * r; view.oy = cy - (cy - view.oy) * r; view.s = s2; view.manual = true;
  }
  const px = (p) => [view.ox + p[0] * view.s, view.oy + p[1] * view.s];
  const wd = (x, y) => [(x - view.ox) / view.s, (y - view.oy) / view.s];

  /* ---- geometry helpers ---- */
  const aligned = (a, b) => Math.abs(a[0] - b[0]) < EPS || Math.abs(a[1] - b[1]) < EPS;
  // elbow between a and b when they are not in line; keep the direction of travel of the wall that arrives at a
  function elbow(prev, a, b) {
    if (aligned(a, b)) return null;
    if (prev) { const horiz = Math.abs(prev[1] - a[1]) < EPS; return horiz ? [b[0], a[1]] : [a[0], b[1]]; }
    return [b[0], a[1]];
  }
  function prevOf(i) { const n = pts.length; if (closed) return (i - 1 + n) % n; return i > 0 ? i - 1 : -1; }
  function nextOf(i) { const n = pts.length; if (closed) return (i + 1) % n; return i < n - 1 ? i + 1 : -1; }

  /* ---- drawing ---- */
  function clampX(x, half) { return Math.max(half + 4, Math.min(W - half - 4, x)); }
  function dimLabel(x, y, text, cls) { x = clampX(x, text.length * 4); y = Math.max(14, Math.min(H - 6, y)); return '<text x="' + x + '" y="' + y + '" class="dragdim ' + (cls || '') + '" text-anchor="middle">' + esc(text) + '</text>'; }
  function draw() {
    const svg = $('#olSvg'); if (!svg || !svg.clientWidth) return;
    ensureView();
    const t = coarse() ? 1.25 : 1;
    let h = '';
    const steps = [0.5, 1, 2, 5, 10, 20], step = steps.find((q) => q * view.s >= 14) || 20;
    const a = wd(0, 0), b = wd(W, H);
    for (let x = Math.ceil(a[0] / step) * step; x <= b[0]; x += step) { const X = px([x, 0])[0]; h += '<line x1="' + X + '" y1="0" x2="' + X + '" y2="' + H + '" class="' + (Math.abs(x % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    for (let y = Math.ceil(a[1] / step) * step; y <= b[1]; y += step) { const Y = px([0, y])[1]; h += '<line x1="0" y1="' + Y + '" x2="' + W + '" y2="' + Y + '" class="' + (Math.abs(y % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    h += '<text x="' + (W / 2) + '" y="14" class="lab" text-anchor="middle">FRONT (street) ↑</text><text x="' + (W - 8) + '" y="' + (H - 8) + '" class="lab" text-anchor="end">REAR (deck side) ↓</text>';
    const n = pts.length, m = closed ? n : n - 1;
    if (closed && n >= 3) h += '<polygon class="fill" points="' + pts.map((q) => px(q).join(',')).join(' ') + '"/>';
    // segment lengths; once the shape is closed each corner gets an OUT (convex, bump-out) or IN (concave, cut-in) badge
    const kinds = closed && n >= 4 ? cornerKinds() : null;
    const small = view.s < 5;
    for (let i = 0; i < m; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % n]);
      h += '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + B[0] + '" y2="' + B[1] + '" class="wall"/>';
    }
    for (let i = 0; i < m && !dragInfo; i++) {
      const a0 = pts[i], b0 = pts[(i + 1) % n], A = px(a0), B = px(b0);
      const len = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
      const txt = fmt(len), plen = Math.hypot(A[0] - B[0], A[1] - B[1]);
      if (small || plen < 26) continue; // zoomed far out or too short: hide
      const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      let nx = dy / L, ny = -dx / L; // outward normal for clockwise (y down) travel
      if (closed && n >= 3 && OL.orientation(pts) < 0) { nx = -nx; ny = -ny; }
      if (!closed) { if (ny > 0 || (Math.abs(ny) < 1e-6 && nx < 0)) { nx = -nx; ny = -ny; } } // open chain: label above / left
      // closed: left of travel is outside for clockwise(y down)? interior is right of travel when clockwise, so outside is left.
      const off = 13, lx = mx + nx * off, ly = my + ny * off;
      const vert = Math.abs(dx) < 0.5;
      h += '<text x="' + lx + '" y="' + (ly + 4) + '" class="dimt" text-anchor="middle">' + esc(txt) + '</text>';
    }
    if (kinds && !dragInfo && !small) {
      const cx = pts.reduce((s, q) => s + px(q)[0], 0) / n, cy = pts.reduce((s, q) => s + px(q)[1], 0) / n;
      pts.forEach((q, i) => {
        const P = px(q);
        const A = px(pts[(i - 1 + n) % n]), C = px(pts[(i + 1) % n]);
        const unit = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [(v[0] - u[0]) / l, (v[1] - u[1]) / l]; };
        const d1 = unit(A, P), d2 = unit(P, C);
        const nrm = (d) => (OL.orientation(pts) > 0 ? [d[1], -d[0]] : [-d[1], d[0]]);
        const o1 = nrm(d1), o2 = nrm(d2); let vx = o1[0] + o2[0], vy = o1[1] + o2[1]; const L = Math.hypot(vx, vy);
        if (L < 0.2) { vx = P[0] - cx; vy = P[1] - cy; const l2 = Math.hypot(vx, vy) || 1; vx /= l2; vy /= l2; } else { vx /= L; vy /= L; }
        const bx = P[0] + vx * 24, by = P[1] + vy * 24, out = kinds[i] === 'out';
        const w = 26, hh = 14;
        h += '<g class="kind ' + (out ? 'out' : 'in') + '"><rect x="' + (bx - w / 2) + '" y="' + (by - hh / 2) + '" width="' + w + '" height="' + hh + '" rx="7"/><text x="' + bx + '" y="' + (by + 3.5) + '" text-anchor="middle">' + (out ? 'OUT' : 'IN') + '</text></g>';
      });
    }
    // live X / Y labels while dragging: distance from the previous dot and to the next dot, split into X and Y
    if (dragInfo && sel >= 0 && pts[sel]) {
      const P = pts[sel], Pp = px(P);
      const rows = [];
      const add = (j, tag) => {
        if (j < 0) return;
        const Q = pts[j], dx = Math.abs(P[0] - Q[0]), dy = Math.abs(P[1] - Q[1]);
        rows.push(tag + '  X ' + fmt(dx) + '   Y ' + fmt(dy));
      };
      add(prevOf(sel), 'From previous:'); add(nextOf(sel), 'To next:');
      if (rows.length) {
        const wBox = Math.max(...rows.map((r) => r.length)) * 7.2 + 16, hBox = rows.length * 20 + 10;
        let bx = Pp[0] + 26, by = Pp[1] - hBox - 26;
        if (bx + wBox > W - 4) bx = Pp[0] - 26 - wBox;
        if (bx < 4) bx = 4;
        if (by < 4) by = Pp[1] + 26;
        if (by + hBox > H - 4) by = H - 4 - hBox;
        let g = '<g class="dragbox"><rect x="' + bx + '" y="' + by + '" width="' + wBox + '" height="' + hBox + '" rx="7"/>';
        rows.forEach((r, k) => { g += '<text x="' + (bx + 8) + '" y="' + (by + 20 + k * 20) + '">' + esc(r) + '</text>'; });
        h += g + '</g>';
      }
    }
    pts.forEach((q, i) => {
      const P = px(q), on = sel === i, hv = hover === i;
      h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + ((on || hv ? 9 : 6.5) * t) + '" class="pt' + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      if (on) h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + (15 * t) + '" class="ptring"/>';
    });
    if (!n) h += '<text x="' + W / 2 + '" y="' + H / 2 + '" class="hint" text-anchor="middle">Double-' + (coarse() ? 'tap' : 'click') + ' to add a point</text>';
    svg.innerHTML = h;
    svg.style.cursor = hover >= 0 ? 'move' : 'default';
    const has = (id, on) => { const el = $('#' + id); if (el) el.disabled = !on; };
    has('olUndo', undo.length > 0); has('olDelPt', sel >= 0 && pts.length > 0); has('olClear', pts.length > 0);
    panel();
    const hint = $('#olHint');
    if (hint) {
      const ol = OL.analyze({ outline: { mode: 'draw', segs: S().outline.segs } });
      hint.textContent = !n ? 'Double-' + (coarse() ? 'tap' : 'click') + ' to add a point'
        : !closed ? 'Double-' + (coarse() ? 'tap' : 'click') + ' to add the next point. ' + (n < 3 ? '' : '') + 'Tap a dot, then drag it.'
        : ol ? 'Tap a dot, then drag it. Double-' + (coarse() ? 'tap' : 'click') + ' to add a point.' : 'The outline crosses itself. Drag a dot back or use Undo.';
    }
  }

  /* ---- dimension panel under the canvas ---- */
  let panelFor = -1;
  function panel() {
    const box = $('#olDim'); if (!box) return;
    const on = sel >= 0 && !!pts[sel];
    box.hidden = !on;
    if (!on) { panelFor = -1; hideKp(); return; }
    const j = prevOf(sel);
    const P = pts[sel], Q = j >= 0 ? pts[j] : null;
    $('#olDimTitle').textContent = 'Dot ' + (sel + 1) + (Q ? ' from dot ' + (j + 1) : '');
    const xi = $('#olDimX'), yi = $('#olDimY');
    xi.disabled = yi.disabled = !Q;
    const act = document.activeElement;
    if (act !== xi) xi.value = Q ? fmt(P[0] - Q[0]) : '–';
    if (act !== yi) yi.value = Q ? fmt(P[1] - Q[1]) : '–';
    panelFor = sel;
  }
  // type X / Y: move the selected dot so its distance from the previous dot matches; neighbours follow to keep walls square
  function applyField(axis, raw, el) {
    if (sel < 0) return;
    const j = prevOf(sel); if (j < 0) return;
    let ft = DP.parseLen(String(raw).replace(/^-/, ''));
    if (!isFinite(ft) || ft < 0 || ft > 300) { el.classList.add('bad'); return; }
    el.classList.remove('bad');
    const P = pts[sel], Q = pts[j];
    const cur = P[axis] - Q[axis];
    const sign = cur < 0 ? -1 : 1;
    const target = Q[axis] + sign * ft;
    if (Math.abs(target - P[axis]) < EPS) { el.value = fmt(cur); return; }
    const want = P.slice(); want[axis] = target;
    const trial = movedTo(sel, want);
    if (!trial) { toast('That would make the outline cross itself.'); buzz(); el.value = fmt(cur); return; }
    snapshot(); pts = trial.pts; sel = trial.sel; push(); draw();
  }

  /* ---- moving a dot: neighbours follow so walls stay square ---- */
  function movedTo(i, target) {
    const n = pts.length, t = clone(pts);
    const old = pts[i];
    t[i] = [target[0], target[1]];
    const follow = (k) => {
      if (k < 0) return;
      if (Math.abs(pts[k][1] - old[1]) < EPS && Math.abs(pts[k][0] - old[0]) >= EPS) t[k][1] = target[1]; // horizontal wall: neighbour keeps its x, follows y
      else if (Math.abs(pts[k][0] - old[0]) < EPS && Math.abs(pts[k][1] - old[1]) >= EPS) t[k][0] = target[0]; // vertical wall
      else { /* diagonal or zero wall: leave neighbour, handled below */ }
    };
    follow(prevOf(i)); follow(nextOf(i));
    // zero-length or diagonal neighbours: just keep them attached on their axis if possible
    const tt = closed ? OL.tidy(t) : t;
    if (closed) { if (tt.length < 4 || !OL.validate(tt).ok) return null; }
    else { for (let k = 1; k < tt.length; k++) if (Math.hypot(tt[k][0] - tt[k - 1][0], tt[k][1] - tt[k - 1][1]) < EPS) return null; }
    let s = i;
    if (closed) { // tidy may drop points; find the moved dot again
      const idx = tt.findIndex((q) => Math.abs(q[0] - target[0]) < EPS && Math.abs(q[1] - target[1]) < EPS);
      s = idx >= 0 ? idx : -1;
    }
    return { pts: tt, sel: s };
  }

  function cornerKinds() {
    const n = pts.length, cw = OL.orientation(pts), out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      out.push(cross * cw > 0 ? 'out' : 'in');
    }
    return out;
  }

  function nearestIdx(list, p) { let b = -1, bd = Infinity; list.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; b = i; } }); return b; }

  /* ---- adding a dot ---- */
  function addDot(w) {
    const p = [snap(w[0]), snap(w[1])];
    const n = pts.length;
    if (n && pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.26)) { toast('There is already a dot there.'); return; }
    let t = clone(pts), newIdx;
    if (!closed) {
      if (n === 0) { t = [p]; newIdx = 0; }
      else {
        const last = pts[n - 1], e = elbow(n >= 2 ? pts[n - 2] : null, last, p);
        if (e) t.push(e);
        t.push(p); newIdx = t.length - 1;
      }
      let willClose = false, closeElbow = null;
      if (t.length >= 3) {
        const first = t[0], last = t[t.length - 1];
        closeElbow = elbow(t[t.length - 2], last, first);
        willClose = true;
      }
      snapshot();
      pts = t;
      if (willClose) {
        const tt = closeElbow ? pts.concat([closeElbow]) : pts.slice();
        const tidy = OL.tidy(tt);
        if (tidy.length >= 4 && OL.validate(tidy).ok) { pts = tidy; closed = true; newIdx = nearestIdx(pts, p); }
      }
      sel = newIdx; push(); draw(); buzz();
      return;
    }
    // closed: the new dot is added on the wall nearest to it.
    //  - on the wall line: it becomes a plain extra dot on that wall
    //  - off the wall: the wall steps out (or in) at the new dot, from the dot to the wall's end corner (drag dots to shape it)
    const m = pts.length;
    let best = -1, bd = Infinity, foot = null;
    for (let i = 0; i < m; i++) {
      const A = pts[i], B = pts[(i + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
      let f, d;
      if (horiz) { const lo = Math.min(A[0], B[0]), hi = Math.max(A[0], B[0]); const cx = Math.max(lo, Math.min(hi, p[0])); f = [cx, A[1]]; d = Math.hypot(p[0] - cx, p[1] - A[1]); }
      else { const lo = Math.min(A[1], B[1]), hi = Math.max(A[1], B[1]); const cy = Math.max(lo, Math.min(hi, p[1])); f = [A[0], cy]; d = Math.hypot(p[0] - A[0], p[1] - cy); }
      if (d < bd) { bd = d; best = i; foot = f; }
    }
    const A = pts[best], B = pts[(best + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
    const ins = [];
    const onLine = horiz ? Math.abs(p[1] - A[1]) < EPS : Math.abs(p[0] - A[0]) < EPS;
    if (onLine) ins.push(p);
    else {
      if (Math.hypot(foot[0] - A[0], foot[1] - A[1]) > EPS) ins.push(foot);
      ins.push(p);
      const c2 = horiz ? [B[0], p[1]] : [p[0], B[1]];
      if (Math.hypot(c2[0] - p[0], c2[1] - p[1]) > EPS && Math.hypot(c2[0] - B[0], c2[1] - B[1]) > EPS) ins.push(c2);
      else if (Math.hypot(c2[0] - B[0], c2[1] - B[1]) < EPS) { /* p is in line with B: fine */ }
    }
    t = clone(pts); t.splice(best + 1, 0, ...ins);
    let tidy = OL.tidy(t);
    if (!onLine && Math.hypot((horiz ? [B[0], p[1]] : [p[0], B[1]])[0] - B[0], (horiz ? [B[0], p[1]] : [p[0], B[1]])[1] - B[1]) < EPS) {
      // p is aligned with the end corner B: B moves to p
      const t2 = clone(pts); const Bi = (best + 1) % m; t2[Bi] = p.slice();
      // keep neighbours square
      const nb = (Bi + 1) % m; if (horiz) t2[nb][1] = p[1]; else t2[nb][0] = p[0];
      tidy = OL.tidy(t2);
    }
    if (tidy.length < 4 || !OL.validate(tidy).ok) { toast('That point would make the outline cross itself.'); buzz(); return; }
    snapshot(); pts = tidy; closed = true;
    sel = nearestIdx(pts, p);
    push(); draw(); buzz();
  }

  function hitDot(cx, cy, touch) {
    const r = touch ? 24 : 14; let best = -1, bd = r;
    pts.forEach((q, i) => { const P = px(q), d = Math.hypot(P[0] - cx, P[1] - cy); if (d <= bd) { bd = d; best = i; } });
    return best;
  }
  function delDot() {
    if (sel < 0 || !pts.length) return;
    const k = sel;
    snapshot();
    if (!closed) { pts.splice(k, 1); sel = -1; if (pts.length < 2) closed = false; push(); draw(); return; }
    let t = clone(pts); t.splice(k, 1);
    const len = t.length;
    if (len >= 2) {
      const a = t[(k - 1 + len) % len], b = t[k % len];
      if (!aligned(a, b)) {
        const before = t[(k - 2 + len) % len], horizPrev = Math.abs(before[1] - a[1]) < EPS;
        t.splice(k === 0 ? len : k, 0, horizPrev ? [b[0], a[1]] : [a[0], b[1]]);
      }
    }
    t = OL.tidy(t);
    if (t.length < 4 || !OL.validate(t).ok) { undo.pop(); toast('That dot cannot be deleted. Use Undo or Clear.'); buzz(); return; }
    pts = t; sel = -1; push(); draw();
  }
  function doUndo() { const u = undo.pop(); if (!u) return; pts = u.pts; closed = u.closed; sel = -1; dragInfo = null; push(); draw(); }
  function seedRect() {
    const w = DP.parseLen(S().houseW), d = DP.parseLen(S().houseD);
    const ww = isFinite(w) && w > 0 ? w : 36, dd = isFinite(d) && d > 0 ? d : 30;
    pts = [[0, 0], [ww, 0], [ww, dd], [0, dd]]; closed = true; sel = -1; undo = []; view.manual = false; viewReady = false;
  }

  /* ---- keypad for the X / Y fields (phones) ---- */
  let kpField = null;
  function showKp(inp) { const k = $('#olKeypad'); if (!k || !coarse()) return; kpField = inp; k.hidden = false; }
  function hideKp() { const k = $('#olKeypad'); if (k) k.hidden = true; kpField = null; }
  function kpKey(key) {
    const inp = kpField; if (!inp) return;
    if (key === 'back') inp.value = inp.value.slice(0, -1);
    else if (key === 'done') { const f = inp; hideKp(); f.blur(); commitField(f); return; }
    else inp.value += key;
    commitField(inp, true);
  }
  function commitField(inp, live) {
    if (!inp || !inp.id) return;
    if (inp.id === 'olDimX') applyField(0, inp.value, inp);
    else if (inp.id === 'olDimY') applyField(1, inp.value, inp);
  }

  /* ---- big canvas ---- */
  function setBig(on) {
    big = !!on;
    const ed = $('#olEditor'); if (!ed) return;
    ed.classList.toggle('big', big); document.body.classList.toggle('ol-open', big);
    $('#olExpand').textContent = big ? 'Done' : 'Bigger canvas';
    viewReady = false; sizeSvg();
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
    if (draws) { pull(); sizeSvg(); }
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

    const ptrs = new Map(); let g = null;
    let lastTap = null; // double-tap detection
    const loc = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const THRESH = 10;

    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
      if (kpField) { const f = kpField; hideKp(); f.blur(); }
      try { svg.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      ptrs.set(e.pointerId, loc(e));
      if (ptrs.size === 1) {
        const p = loc(e), touch = e.pointerType !== 'mouse';
        const d = hitDot(p[0], p[1], touch);
        g = { start: p, last: p, moved: false, touch, dot: d, drag: null, blocked: false, pinched: false, t0: Date.now(), snapped: false };
      } else if (g) {
        // second finger: pinch. Cancel any dot drag / tap.
        if (g.drag) { /* keep what was dragged */ }
        g.pinched = true; g.drag = null; dragInfo = null;
        const [a, b] = [...ptrs.values()]; g.d = Math.hypot(a[0] - b[0], a[1] - b[1]); g.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    });

    svg.addEventListener('pointermove', (e) => {
      const p = loc(e);
      if (!ptrs.has(e.pointerId)) { // mouse hover
        if (e.pointerType !== 'mouse') return;
        const d = hitDot(p[0], p[1], false); if (d !== hover) { hover = d; draw(); }
        return;
      }
      ptrs.set(e.pointerId, p);
      if (!g) return;
      if (ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (g.d && d > 4) { zoomBy(d / g.d, mid[0], mid[1]); view.ox += mid[0] - g.mid[0]; view.oy += mid[1] - g.mid[1]; draw(); }
        g.d = d; g.mid = mid; return;
      }
      if (g.blocked) return; // leftover finger after a pinch: ignored until all fingers are up
      const dist = Math.hypot(p[0] - g.start[0], p[1] - g.start[1]);
      if (!g.moved && dist < THRESH) return;
      if (!g.moved) { g.moved = true; g.last = p; if (g.dot >= 0) { sel = g.dot; snapshot(); g.drag = { i: g.dot, k: g.dot, orig: clone(pts), changed: false }; } }
      if (g.drag) {
        const w = wd(p[0], p[1]); const target = [snap(w[0]), snap(w[1])];
        const k = g.drag.k;
        // recompute from the drag start each time so neighbours follow correctly
        pts = clone(g.drag.orig); sel = k;
        const r = movedTo(k, target);
        if (r) { pts = r.pts; sel = r.sel >= 0 ? r.sel : k; g.drag.i = sel; g.drag.changed = true; }
        dragInfo = {}; draw();
        return;
      }
      // pan (no momentum: the view only follows the finger while it is down)
      view.ox += p[0] - g.last[0]; view.oy += p[1] - g.last[1]; view.manual = true; g.last = p; draw();
    });

    const end = (e, cancel) => {
      if (!ptrs.has(e.pointerId)) return;
      const p = loc(e); ptrs.delete(e.pointerId);
      if (!g) return;
      if (ptrs.size > 0) { // a finger lifted while another stays down: ignore what is left, never re-anchor into a pan
        g.blocked = true; g.pinched = true; return;
      }
      const gg = g; g = null;
      if (gg.drag) {
        dragInfo = null;
        if (gg.drag.changed) { sel = gg.drag.i; push(); } else undo.pop();
        draw(); return;
      }
      const tap = !cancel && !gg.moved && !gg.pinched && !gg.blocked;
      if (!tap) { draw(); return; }
      const touch = gg.touch;
      const d = hitDot(p[0], p[1], touch);
      const now = Date.now();
      if (d >= 0) { sel = d; lastTap = null; draw(); return; }
      // empty space: single tap does nothing (deselects); double tap adds a dot
      if (lastTap && now - lastTap.t < 380 && Math.hypot(p[0] - lastTap.p[0], p[1] - lastTap.p[1]) < 30) { lastTap = null; addDot(wd(p[0], p[1])); return; }
      lastTap = { t: now, p };
      if (sel >= 0) { sel = -1; draw(); }
    };
    svg.addEventListener('pointerup', (e) => end(e, false));
    svg.addEventListener('pointercancel', (e) => end(e, true));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && hover >= 0) { hover = -1; draw(); } });
    svg.addEventListener('dblclick', (e) => e.preventDefault());
    ['touchstart', 'touchmove'].forEach((t) => svg.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false }));
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const p = loc(e); zoomBy(Math.exp(-e.deltaY * 0.0018), p[0], p[1]); draw(); }, { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    const zc = (f) => () => { zoomBy(f, W / 2, H / 2); draw(); };
    $('#olZoomIn').addEventListener('click', zc(1.3)); $('#olZoomOut').addEventListener('click', zc(1 / 1.3));
    $('#olFit').addEventListener('click', () => { viewReady = true; if (!pts.length) emptyView(); else fit(); draw(); });
    $('#olUndo').addEventListener('click', doUndo);
    $('#olDelPt').addEventListener('click', delDot);
    $('#olClear').addEventListener('click', () => { if (!pts.length) return; snapshot(); pts = []; closed = false; sel = -1; viewReady = false; push(); draw(); });
    $('#olExpand').addEventListener('click', () => setBig(!big));
    ['olDimX', 'olDimY'].forEach((id) => {
      const inp = $('#' + id);
      inp.addEventListener('focus', () => { if (coarse()) showKp(inp); else inp.select(); });
      inp.addEventListener('input', () => { if (!coarse()) commitField(inp, true); });
      inp.addEventListener('change', () => { commitField(inp); panel(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commitField(inp); inp.blur(); panel(); } if (e.key === 'Escape') inp.blur(); });
      inp.addEventListener('blur', () => { setTimeout(() => { if (!kpField) panel(); }, 50); });
    });
    const keypad = $('#olKeypad');
    keypad.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    keypad.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { kpKey(b.dataset.k); buzz(); } });
    document.addEventListener('keydown', (e) => {
      const ed = $('#olEditor'); if (!ed || ed.hidden) return;
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (e.key === 'Escape') { if (sel >= 0) { sel = -1; draw(); } else if (big) setBig(false); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delDot(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
      else if (e.key === '+' || e.key === '=') { zoomBy(1.2, W / 2, H / 2); draw(); }
      else if (e.key === '-') { zoomBy(1 / 1.2, W / 2, H / 2); draw(); }
    });
    if (window.ResizeObserver) new ResizeObserver(() => { if (!$('#olEditor').hidden) sizeSvg(); }).observe(svg);
  }
  DP.outlineUI = { refresh, init() { bind(); refresh(); }, _view: () => ({ ...view, W, H }), _setBig: setBig, _state: () => ({ pts: clone(pts), closed, sel }) };
})();
