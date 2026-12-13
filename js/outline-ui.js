/* DeckPlan back-wall blueprint grid (v1.4.2).
   The grid is always on screen. It starts with the house as a straight line of 4 labelled points on the back wall:
   Left corner, Door left, Door right, Right corner. A straight back = those 4 points left in line. A stepped back comes from
   double-tapping to add dots and dragging them. Tap a dot to select it, drag it (6" snap); walls stay square.
   A small X / Y row under the grid is typeable. Plain tap never moves the view; pan starts after 10 px; no momentum. */
(function () {
  const DP = window.DP, OL = DP.OL;
  const $ = (s, el = document) => el.querySelector(s);
  let pts = [], sel = -1, selD = null, hover = -1, hoverD = null, undo = [], bound = false, big = false;
  const closed = true;
  let door = { l: 0, r: 3, set: false };
  let dragInfo = null;
  let W = 340, H = 300;
  let view = { s: 10, ox: 20, oy: 20, manual: false };
  let viewReady = false;
  const EPS = 1e-6;

  const App = () => window.DeckPlanApp;
  const S = () => App().state.site;
  const coarse = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const snap = (v) => Math.round(v * 2) / 2;
  const clone = (p) => p.map((q) => q.slice());
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toast(msg) { const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3200); }
  function buzz() { try { navigator.vibrate && navigator.vibrate(18); } catch (e) { /* ignore */ } }
  const fmt = (ft) => DP.fmt(Math.abs(ft), 16);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /* standard door widths (feet): 32", 34", 36" exterior swing doors, 6' and 8' patio sliders. No 5 ft doors. */
  const STD_DOOR = [32 / 12, 34 / 12, 3, 6, 8];
  const isStdDoor = (w) => STD_DOOR.some((q) => Math.abs(q - w) < 0.02);
  function snapDoorWidth(w, maxW) {
    let best = null, bd = Infinity;
    STD_DOOR.forEach((q) => { if (q <= maxW + EPS && Math.abs(q - w) < bd - 1e-9) { bd = Math.abs(q - w); best = q; } });
    return best == null ? clamp(w, 1, Math.max(1, maxW)) : best;
  }
  let hoverW = -1;
  const minXOf = () => Math.min(...pts.map((q) => q[0]));

  /* ---- geometry: the back wall and its four named points ---- */
  const aligned = (a, b) => Math.abs(a[0] - b[0]) < EPS || Math.abs(a[1] - b[1]) < EPS;
  function prevOf(i) { const n = pts.length; return (i - 1 + n) % n; }
  function nextOf(i) { const n = pts.length; return (i + 1) % n; }
  function geom() {
    const n = pts.length, cw = OL.orientation(pts), rear = [];
    for (let i = 0; i < n; i++) {
      const A = pts[i], B = pts[(i + 1) % n];
      if (Math.abs(A[1] - B[1]) < EPS && Math.abs(A[0] - B[0]) > EPS) {
        const dx = B[0] - A[0], ny = cw > 0 ? -dx : dx; // outward normal y; +y is the back of the house
        if (ny > 0) rear.push({ i, a: A, b: B, y: A[1], x0: Math.min(A[0], B[0]), x1: Math.max(A[0], B[0]) });
      }
    }
    if (!rear.length) { // odd shape: use the lowest horizontal wall
      let best = null;
      for (let i = 0; i < n; i++) { const A = pts[i], B = pts[(i + 1) % n]; if (Math.abs(A[1] - B[1]) < EPS && (!best || A[1] > best.y)) best = { i, a: A, b: B, y: A[1], x0: Math.min(A[0], B[0]), x1: Math.max(A[0], B[0]) }; }
      if (best) rear.push(best);
    }
    let L = 0, R = 0, lx = Infinity, rx = -Infinity;
    rear.forEach((e) => [e.i, (e.i + 1) % n].forEach((k) => { if (pts[k][0] < lx - EPS || (Math.abs(pts[k][0] - lx) < EPS && pts[k][1] > pts[L][1])) { lx = pts[k][0]; L = k; } if (pts[k][0] > rx + EPS || (Math.abs(pts[k][0] - rx) < EPS && pts[k][1] > pts[R][1])) { rx = pts[k][0]; R = k; } }));
    const maxY = rear.length ? Math.max(...rear.map((e) => e.y)) : Math.max(...pts.map((q) => q[1]));
    return { rear, L, R, maxY, straight: rear.length <= 1 || rear.every((e) => Math.abs(e.y - rear[0].y) < EPS) };
  }
  let G = null;
  function backY(x) { let y = null; (G || geom()).rear.forEach((e) => { if (x >= e.x0 - EPS && x <= e.x1 + EPS) y = y == null ? e.y : Math.max(y, e.y); }); return y == null ? (G || geom()).maxY : y; }
  const plainRect = () => { const t = OL.tidy(pts); return t.length === 4 && OL.validate(t).ok; };
  const isCol = (i) => { const n = pts.length, a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n]; return aligned(a, b) && aligned(b, c) && aligned(a, c); };
  const tidyEq = (a, b) => { const x = OL.tidy(a), y = OL.tidy(b); return x.length === y.length && sameShape(x, y); };
  // editor-side cleanup: drop duplicate points and zero-length bits, KEEP points that sit in line on a wall (added by double-tap)
  function dedupe(list) { const out = []; list.forEach((q) => { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > EPS) out.push(q.slice()); }); while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= EPS) out.pop(); return out; }
  const validShape = (list) => { const t = OL.tidy(list); return t.length >= 4 && OL.validate(t).ok; };
  function nameOf(i) { const g = G || geom(); return i === g.L ? 'Left corner' : i === g.R ? 'Right corner' : 'Dot ' + (i + 1); }

  /* ---- state <-> memory ---- */
  function stateToPts() {
    const o = S().outline;
    if (o && o.mode === 'draw' && o.segs && o.segs.length) { const r = OL.pointsFromSegs(o.segs); if (r && r.closed && OL.validate(r.pts).ok) return r.pts; }
    const w = DP.parseLen(S().houseW), d = DP.parseLen(S().houseD);
    if (isFinite(w) && w > 0 && isFinite(d) && d > 0) return [[0, 0], [w, 0], [w, d], [0, d]];
    return null;
  }
  function sameShape(a, b) {
    if (a.length !== b.length) return false;
    const ax = Math.min(...a.map((q) => q[0])), ay = Math.min(...a.map((q) => q[1])), bx = Math.min(...b.map((q) => q[0])), by = Math.min(...b.map((q) => q[1]));
    return a.every((q, i) => Math.abs(q[0] - ax - (b[i][0] - bx)) < 0.003 && Math.abs(q[1] - ay - (b[i][1] - by)) < 0.003);
  }
  let lastRect = null; // the plain rectangle (width, depth) before any steps, so the clear (X) icon can return to it
  function noteRect() { if (pts.length && plainRect()) lastRect = { w: Math.max(...pts.map((q) => q[0])) - minXOf(), d: Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1])) }; }
  function pull() {
    const want = stateToPts();
    if (!want) { if (!pts.length) pts = [[0, 0], [36, 0], [36, 30], [0, 30]]; return; }
    if (pts.length && sameShape(pts, want)) return;
    if (pts.length && tidyEq(pts, want)) return; // same outline, only extra points sitting in line on a wall
    // the memory might be the same shape drawn from a different start corner: compare segments
    if (pts.length) { const o = S().outline; if (o && o.mode === 'draw' && o.segs && o.segs.length && JSON.stringify(OL.segsFromPts(pts, true)) === JSON.stringify(o.segs.map((q) => ({ d: q.d, len: q.len })))) return; }
    if (pts.length > 4 && o && o.mode === 'draw' && o.segs && o.segs.length) { const r = OL.pointsFromSegs(o.segs); if (r && tidyEq(pts, r.pts)) return; }
    pts = want; sel = -1; selD = null; undo = []; viewReady = false; view.manual = false; noteRect();
  }
  function doorFromState() {
    const st = App().state, op = (st.openings || []).find((o) => o.type === 'door');
    const at = op ? DP.parseLen(op.at) : NaN, w = op ? DP.parseLen(op.w) : NaN, off = DP.parseLen(st.deck && st.deck.offset);
    const mx = minXOf();
    if (op && isFinite(at) && isFinite(w) && w > 0) { const l = mx + (isFinite(off) ? off : 0) + at; return { l, r: l + w, set: true }; }
    const g = geom(), mid = (pts[g.L][0] + pts[g.R][0]) / 2, l = snap(mid - 1.5);
    return { l, r: l + 3, set: false };
  }
  function clampDoor() {
    const g = geom(), xl = pts[g.L][0], xr = pts[g.R][0];
    if (door.r < door.l) { const t = door.l; door.l = door.r; door.r = t; }
    if (xr - xl < 1) return;
    door.l = clamp(door.l, xl, xr - 1); door.r = clamp(door.r, door.l + 1, xr);
  }
  function writeDoor() {
    const st = App().state; if (!door.set) return;
    st.openings = st.openings || [];
    let op = st.openings.find((o) => o.type === 'door');
    if (!op) { op = { type: 'door', at: "0", w: "3'", h: '6\'-8"', bedroom: false, label: 'DOOR' }; st.openings.push(op); }
    const x = door.l - minXOf(), off = DP.parseLen(st.deck && st.deck.offset);
    op.houseX = OL.ftStr(x); op.w = OL.ftStr(door.r - door.l); op.at = OL.ftStr(x - (isFinite(off) ? off : 0));
  }
  function push() {
    const o = S().outline || (S().outline = { mode: 'rect', segs: [] });
    if (door.set) clampDoor();
    if (plainRect()) {
      const tp = OL.tidy(pts);
      const w = Math.max(...tp.map((q) => q[0])) - Math.min(...tp.map((q) => q[0])), d = Math.max(...tp.map((q) => q[1])) - Math.min(...tp.map((q) => q[1]));
      o.mode = 'rect'; o.segs = [];
      const cw = DP.parseLen(S().houseW), cd = DP.parseLen(S().houseD);
      if (!isFinite(cw) || Math.abs(cw - w) > 0.003) S().houseW = OL.ftStr(w);
      if (!isFinite(cd) || Math.abs(cd - d) > 0.003) S().houseD = OL.ftStr(d);
    } else { o.mode = 'draw'; o.segs = OL.segsFromPts(OL.tidy(pts), true) || []; }
    noteRect(); writeDoor();
    App().changed();
  }
  const snapshot = () => { undo.push({ pts: clone(pts), door: { ...door }, sel: -1 }); if (undo.length > 80) undo.shift(); };

  /* ---- view (1 svg unit = 1 css pixel). It only changes when the user pans / zooms or presses Recenter. ---- */
  function fit() {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padT = 34, padB = Math.min(118, H * 0.36), padS = 46;
    const aw = Math.max(60, W - 2 * padS), ah = Math.max(60, H - padT - padB);
    const s = Math.min(aw / Math.max(x1 - x0, 8), ah / Math.max(y1 - y0, 6), 40);
    view = { s, ox: W / 2 - ((x0 + x1) / 2) * s, oy: padT + (ah - (y1 - y0) * s) / 2 - y0 * s, manual: false };
  }
  function ensureView() { if (!viewReady) { viewReady = true; fit(); } }
  function zoomBy(f, cx, cy) {
    const s2 = clamp(view.s * f, 2.5, 160), r = s2 / view.s;
    view.ox = cx - (cx - view.ox) * r; view.oy = cy - (cy - view.oy) * r; view.s = s2; view.manual = true;
  }
  const px = (p) => [view.ox + p[0] * view.s, view.oy + p[1] * view.s];
  const wd = (x, y) => [(x - view.ox) / view.s, (y - view.oy) / view.s];

  /* ---- drawing ---- */
  function cornerKinds() {
    const n = pts.length, cw = OL.orientation(pts), out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      out.push(cross * cw > 0 ? 'out' : 'in');
    }
    return out;
  }
  const doorPt = (side) => { const x = side === 'l' ? door.l : door.r; return [x, backY(x)]; };

  function draw() {
    const svg = $('#olSvg'); if (!svg || !svg.clientWidth || !pts.length) return;
    ensureView();
    G = geom();
    const n = pts.length, plain = plainRect(), cw = OL.orientation(pts);
    const FONT = 'osifont, ui-monospace, monospace';
    let h = '';
    const placed = []; // boxes of everything already drawn, so later labels can dodge them
    const hits = (b, pad) => placed.some((q) => b.x < q.x + q.w + pad + 2 && b.x + b.w + pad + 2 > q.x && b.y < q.y + q.h + pad + 2 && b.y + b.h + pad + 2 > q.y);
    const inView = (b) => b.x >= 1 && b.y >= 1 && b.x + b.w <= W - 1 && b.y + b.h <= H - 1;
    // blueprint grid: fine 1 ft lines, slightly stronger 5 ft lines
    const steps = [1, 2, 5, 10, 20], step = steps.find((q) => q * view.s >= 9) || 20;
    const a = wd(0, 0), b = wd(W, H);
    for (let x = Math.ceil(a[0] / step) * step; x <= b[0]; x += step) { const X = px([x, 0])[0]; h += '<line x1="' + X + '" y1="0" x2="' + X + '" y2="' + H + '" class="' + (Math.abs(x % 5) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    for (let y = Math.ceil(a[1] / step) * step; y <= b[1]; y += step) { const Y = px([0, y])[1]; h += '<line x1="0" y1="' + Y + '" x2="' + W + '" y2="' + Y + '" class="' + (Math.abs(y % 5) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    h += '<text x="8" y="14" class="lab">FRONT (street) ↑</text><text x="' + (W - 8) + '" y="' + (H - 8) + '" class="lab" text-anchor="end">REAR (deck side) ↓</text>';
    placed.push({ x: 4, y: 2, w: 92, h: 16 }); placed.push({ x: W - 100, y: H - 18, w: 98, h: 16 });
    h += '<polygon class="fill" points="' + pts.map((q) => px(q).join(',')).join(' ') + '"/>';
    const rearIdx = new Set(G.rear.map((e) => e.i));
    for (let i = 0; i < n; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % n]);
      h += '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + B[0] + '" y2="' + B[1] + '" class="wall' + (rearIdx.has(i) ? ' rear' : '') + (hoverW === i ? ' hov' : '') + (dragInfo && dragInfo.wall === i ? ' on' : '') + '"/>';
    }
    // dots and door markers first, so labels can avoid them
    pts.forEach((q) => { const P = px(q); placed.push({ x: P[0] - 8, y: P[1] - 8, w: 16, h: 16 }); });
    ['l', 'r'].forEach((sd) => { const P = px(doorPt(sd)); placed.push({ x: P[0] - 9, y: P[1] - 9, w: 18, h: 18 }); });

    const xl = pts[G.L][0], xr = pts[G.R][0], dl = Math.min(door.l, door.r), dr = Math.max(door.l, door.r);
    const yBack = px([0, G.maxY])[1];
    placed.push({ x: 0, y: yBack + 12, w: W, h: H }); // dimension rows live here: keep segment labels and tags out
    // name tags: Left corner, Right corner, and ONE combined door tag centred over the door
    const tagSvg = []; let doorBelow = false; const houseBoxes = [];
    const tag = (cx, cyTop, txt, cls, anchorX) => {
      const w = txt.length * 6.1 + 12, left = clamp(cx, w / 2 + 3, W - w / 2 - 3) - w / 2;
      let yb = cyTop; // bottom of the tag
      if (false) for (let k = 0; k < 6; k++) { const bb = { x: left, y: yb - 15, w, h: 15 }; if (!hits(bb, 2)) break; yb -= 17; }
      const bb = { x: left, y: yb - 15, w, h: 15 }; placed.push(bb); if (cls === 'house') houseBoxes.push(bb);
      let s = '<g class="tag ' + cls + (cls === 'door' && !door.set ? ' unset' : '') + '">';
      if (cls === 'door' && anchorX != null) s += '<line x1="' + anchorX + '" y1="' + (cyTop + 12) + '" x2="' + (left + w / 2) + '" y2="' + yb + '" class="lead"/>';
      if (cls === 'door' && doorBelow) s += '<line x1="' + (left + w / 2) + '" y1="' + (cyTop - 12) + '" x2="' + (left + w / 2) + '" y2="' + (yb - 15) + '" class="lead"/>';
      s += '<rect x="' + left + '" y="' + (yb - 15) + '" width="' + w + '" height="15" rx="2"/><text x="' + (left + w / 2) + '" y="' + (yb - 4) + '" text-anchor="middle">' + esc(txt) + '</text></g>';
      tagSvg.push(s);
    };
    { const P = px(pts[G.L]); tag(P[0], P[1] - 14, 'Left corner', 'house'); }
    { const P = px(pts[G.R]); tag(P[0], P[1] - 14, 'Right corner', 'house'); }
    { const mx = (dl + dr) / 2, P = px([mx, backY(mx)]);
      const wD = 'Door left · Door right'.length * 6.1 + 12, lD = clamp(P[0], wD / 2 + 3, W - wD / 2 - 3) - wD / 2;
      const above = { x: lD, y: P[1] - 22 - 15, w: wD, h: 15 };
      const clash = houseBoxes.some((q) => above.x < q.x + q.w + 2 && above.x + above.w + 2 > q.x && above.y < q.y + q.h + 2 && above.y + above.h + 2 > q.y);
      doorBelow = false;
      tag(P[0], clash ? Math.min(...houseBoxes.map((q) => q.y)) - 3 : P[1] - 12, 'Door left · Door right', 'door', P[0]); }

    // IN / OUT corner tags (stepped shapes only), small muted technical tags
    if (!plain && !small0()) {
      const kinds = cornerKinds(), cx = pts.reduce((s, q) => s + px(q)[0], 0) / n, cy = pts.reduce((s, q) => s + px(q)[1], 0) / n;
      pts.forEach((q, i) => {
        if (isCol(i)) return; // a point sitting in line on a wall is not a corner
        const P = px(q), A = px(pts[(i - 1 + n) % n]), C = px(pts[(i + 1) % n]);
        const unit = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [(v[0] - u[0]) / l, (v[1] - u[1]) / l]; };
        const d1 = unit(A, P), d2 = unit(P, C), nrm = (d) => (cw > 0 ? [d[1], -d[0]] : [-d[1], d[0]]);
        const o1 = nrm(d1), o2 = nrm(d2); let vx = o1[0] + o2[0], vy = o1[1] + o2[1]; const L = Math.hypot(vx, vy);
        if (L < 0.2) { vx = P[0] - cx; vy = P[1] - cy; const l2 = Math.hypot(vx, vy) || 1; vx /= l2; vy /= l2; } else { vx /= L; vy /= L; }
        const out = kinds[i] === 'out', w = 22, hh = 11;
        let bb = null, bx = 0, by = 0;
        const dirs = [[vx, vy], [vx, 0], [0, vy], [-vy, vx], [vy, -vx]].filter((d) => Math.hypot(d[0], d[1]) > 0.1).map((d) => { const l = Math.hypot(d[0], d[1]); return [d[0] / l, d[1] / l]; });
        outer: for (const dist of [24, 33, 43, 54]) for (const d of dirs) {
          bx = P[0] + d[0] * dist; by = P[1] + d[1] * dist;
          const t = { x: bx - w / 2, y: by - hh / 2, w, h: hh };
          if (!hits(t, 1.5) && inView(t)) { bb = t; break outer; }
        }
        if (!bb) { bx = P[0] + vx * 20; by = P[1] + vy * 20; bb = { x: bx - w / 2, y: by - hh / 2, w, h: hh }; }
        placed.push(bb);
        h += '<g class="kind ' + (out ? 'out' : 'in') + '"><rect x="' + bb.x + '" y="' + bb.y + '" width="' + w + '" height="' + hh + '" rx="2"/><text x="' + bx + '" y="' + (by + 3.2) + '" text-anchor="middle">' + (out ? 'OUT' : 'IN') + '</text></g>';
      });
    }
    // every wall segment shows its own length, outside the shape, live while dragging; labels dodge each other
    for (let i = 0; i < n; i++) {
      const a0 = pts[i], b0 = pts[(i + 1) % n], A = px(a0), B = px(b0);
      const txt = fmt(Math.hypot(b0[0] - a0[0], b0[1] - a0[1])), plen = Math.hypot(A[0] - B[0], A[1] - B[1]);
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      let nx = dy / L, ny = -dx / L; if (cw < 0) { nx = -nx; ny = -ny; }
      const vert = Math.abs(dx) < Math.abs(dy);
      const tw = txt.length * 6.2 + 4, th = 12;
      const fs = plen < 22 ? 10 : 11.5;
      const bw = tw, bh = th; // all segment lengths are written horizontally
      let chosen = null;
      const slides = [0, 0.3, -0.3, 0.6, -0.6].map((f) => f * plen);
      outer: for (const dist of [13, 25, 37]) for (const sl of slides) {
        const cxp = (A[0] + B[0]) / 2 + nx * dist + (dx / L) * sl, cyp = (A[1] + B[1]) / 2 + ny * dist + (dy / L) * sl;
        const t = { x: cxp - bw / 2, y: cyp - bh / 2, w: bw, h: bh };
        if (!hits(t, 1.5) && inView(t)) { chosen = { t, cxp, cyp }; break outer; }
      }
      if (!chosen) { // last resort: just inside the wall
        let cxp = (A[0] + B[0]) / 2 - nx * 16, cyp = (A[1] + B[1]) / 2 - ny * 16;
        for (const d of [16, 28, 40]) { const t = { x: (A[0] + B[0]) / 2 - nx * d - bw / 2, y: (A[1] + B[1]) / 2 - ny * d - bh / 2, w: bw, h: bh }; cxp = (A[0] + B[0]) / 2 - nx * d; cyp = (A[1] + B[1]) / 2 - ny * d; if (!hits(t, 1)) break; }
        chosen = { t: { x: cxp - bw / 2, y: cyp - bh / 2, w: bw, h: bh }, cxp, cyp };
      }
      placed.push(chosen.t);
      h += '<text x="' + chosen.cxp + '" y="' + (chosen.cyp + fs * 0.36) + '" class="dimt segdim" data-seg="' + i + '" font-size="' + fs + '" text-anchor="middle"' + '>' + esc(txt) + '</text>';
    }
    // dimension rows under the back wall. Lane 1: Left corner -> Door left, door width, Door right -> Right corner. Lane 2: house width.
    const row1 = yBack + 40, row2 = yBack + 74;
    const X = (x) => px([x, 0])[0];
    const ext = (x, y1, y2) => '<line x1="' + X(x) + '" y1="' + y1 + '" x2="' + X(x) + '" y2="' + y2 + '" class="ext"/>';
    const tick = (x, y) => '<line x1="' + (x - 3.5) + '" y1="' + (y + 3.5) + '" x2="' + (x + 3.5) + '" y2="' + (y - 3.5) + '" class="chn tick"/>';
    const dimLine = (xa, xb, y) => { const A = X(xa), B = X(xb); return '<line x1="' + A + '" y1="' + y + '" x2="' + B + '" y2="' + y + '" class="chn"/>' + tick(A, y) + tick(B, y); };
    const dimText = (xa, xb, y, txt, cls, allowBelow) => {
      const A = X(xa), B = X(xb), w = Math.abs(B - A), tw = txt.length * 6.3 + 6, cxm = (A + B) / 2;
      const x = clamp(cxm, tw / 2 + 2, W - tw / 2 - 2);
      const cands = [{ y: y - 5, base: y - 5 }];
      if (allowBelow) cands.push({ y: y + 14, base: y + 14 });
      cands.push({ y: y - 18, base: y - 18 });
      let c = cands[0];
      for (const k of cands) { const bb = { x: x - tw / 2, y: k.base - 10, w: tw, h: 12 }; if (!hits(bb, 1) && (w >= tw || k !== cands[0] || true)) { if (w >= tw || k !== cands[0]) { c = k; break; } } }
      if (w < tw && c === cands[0]) c = cands[1] || cands[0];
      placed.push({ x: x - tw / 2, y: c.base - 10, w: tw, h: 12 });
      let s = '';
      if (w < tw) { // narrow span: small ticks outside with the text beside / above
        s += '<line x1="' + (Math.min(A, B) - 7) + '" y1="' + y + '" x2="' + Math.min(A, B) + '" y2="' + y + '" class="chn"/><line x1="' + Math.max(A, B) + '" y1="' + y + '" x2="' + (Math.max(A, B) + 7) + '" y2="' + y + '" class="chn"/>';
      }
      return s + '<text x="' + x + '" y="' + c.base + '" class="cdim ' + (cls || '') + '" text-anchor="middle">' + esc(txt) + '</text>';
    };
    {
      const inside = dl >= xl - EPS && dr <= xr + EPS;
      h += ext(xl, yBack + 4, row2 + 5) + ext(xr, yBack + 4, row2 + 5);
      if (inside) {
        h += ext(dl, px([0, backY(dl)])[1] + 4, row1 + 6) + ext(dr, px([0, backY(dr)])[1] + 4, row1 + 6);
        h += dimLine(xl, dl, row1) + dimLine(dl, dr, row1) + dimLine(dr, xr, row1);
        // side offsets first, then the door width (which moves up a step if the door is narrow)
        h += dimText(xl, dl, row1, fmt(dl - xl), '', false) + dimText(dr, xr, row1, fmt(xr - dr), '', false);
        h += dimText(dl, dr, row1, fmt(dr - dl), 'door' + (door.set ? '' : ' unset'), false);
      }
      h += dimLine(xl, xr, row2);
      h += dimText(xl, xr, row2, 'House width ' + fmt(xr - xl), 'tot', true);
    }
    // live X / Y box while dragging
    if (dragInfo) {
      const rows = [];
      if (dragInfo.door) { rows.push((dragInfo.door === 'l' ? 'Door left' : 'Door right') + ' from ' + (dragInfo.door === 'l' ? 'Left corner' : 'Right corner') + ': ' + fmt(dragInfo.door === 'l' ? door.l - xl : xr - door.r)); rows.push('Door width: ' + fmt(dr - dl)); }
      else if (dragInfo.wall != null) { rows.push('Wall ' + fmt(Math.hypot(pts[(dragInfo.wall + 1) % n][0] - pts[dragInfo.wall][0], pts[(dragInfo.wall + 1) % n][1] - pts[dragInfo.wall][1]))); }
      else if (sel >= 0 && pts[sel]) {
        const P = pts[sel], add = (j, t) => { const Q = pts[j]; rows.push(t + '  X ' + fmt(P[0] - Q[0]) + '   Y ' + fmt(P[1] - Q[1])); };
        add(prevOf(sel), 'From previous:'); add(nextOf(sel), 'To next:');
      }
      if (rows.length) {
        const anchor = dragInfo.door ? px(doorPt(dragInfo.door)) : dragInfo.wall != null ? [(px(pts[dragInfo.wall])[0] + px(pts[(dragInfo.wall + 1) % n])[0]) / 2, (px(pts[dragInfo.wall])[1] + px(pts[(dragInfo.wall + 1) % n])[1]) / 2] : px(pts[sel] || pts[0]);
        const wBox = Math.max(...rows.map((r) => r.length)) * 6.6 + 16, hBox = rows.length * 20 + 10;
        let bx = anchor[0] + 26, by = anchor[1] - hBox - 26;
        if (bx + wBox > W - 4) bx = anchor[0] - 26 - wBox;
        if (bx < 4) bx = 4; if (by < 4) by = anchor[1] + 26; if (by + hBox > H - 4) by = H - 4 - hBox;
        h += '<g class="dragbox"><rect x="' + bx + '" y="' + by + '" width="' + wBox + '" height="' + hBox + '" rx="3"/>';
        rows.forEach((r, k) => { h += '<text x="' + (bx + 8) + '" y="' + (by + 20 + k * 20) + '">' + esc(r) + '</text>'; });
        h += '</g>';
      }
    }
    // dots: crisp drafting markers (the 44 px touch area is invisible)
    pts.forEach((q, i) => {
      const P = px(q), on = sel === i, hv = hover === i;
      h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + (on || hv ? 6 : 4.5) + '" class="pt' + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="1.3" class="ptdot' + (on ? ' on' : '') + '"/>';
      if (on) h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="11" class="ptring"/>';
    });
    // door markers
    ['l', 'r'].forEach((sd) => {
      const P = px(doorPt(sd)), on = selD === sd, hv = hoverD === sd, r = on || hv ? 7.5 : 6;
      h += '<path d="M' + P[0] + ' ' + (P[1] - r) + 'L' + (P[0] + r) + ' ' + P[1] + 'L' + P[0] + ' ' + (P[1] + r) + 'L' + (P[0] - r) + ' ' + P[1] + 'Z" class="dpt' + (door.set ? '' : ' unset') + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      if (on) h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="12" class="ptring"/>';
    });
    h += tagSvg.join('');
    svg.innerHTML = h;
    resolveOverlaps();
    resolveDoorTag();
    svg.style.cursor = hover >= 0 || hoverD || hoverW >= 0 ? 'move' : 'default';
    const has = (id, on) => { const el = $('#' + id); if (el) el.disabled = !on; };
    has('olUndo', undo.length > 0); has('olDelPt', sel >= 0); has('olClear', true);
    panel();
    doorBar();
    const hint = $('#olHint');
    if (hint) {
      const jogs = Math.max(0, G.rear.length - 1), verb = coarse() ? 'Double-tap' : 'Double-click';
      const status = G.straight ? '<b class="olstat st-ok">Straight back</b>' : '<b class="olstat st-step">Stepped back · ' + jogs + ' step' + (jogs > 1 ? 's' : '') + '</b>';
      const valid = OL.validate(OL.tidy(pts)).ok;
      const odd = door.set && !isStdDoor(dr - dl);
      hint.innerHTML = valid ? status + ' ' + (door.set ? '' : 'Drag Door left and Door right onto the door. ') + 'Double-tap a wall to add a point, then drag to reshape.' + (odd ? ' <b class="olverify">VERIFY door width ' + esc(fmt(dr - dl)) + ': not a standard size.</b>' : '') : '<span class="ol-warn">The outline crosses itself. Undo or reset.</span>';
    }
  }
  function small0() { return view.s < 2.2; }
  /* After layout, nudge segment length labels that still overlap a name tag, a corner tag or another label. */
  function resolveDoorTag() {
    const svg = $('#olSvg'); if (!svg) return;
    const g = svg.querySelector('.tag.door'); if (!g) return;
    const dt = g.querySelector('rect'), tx = g.querySelector('text'), lead = g.querySelector('line');
    const R = (e) => { const b = e.getBBox(); return { x: b.x - 2, y: b.y - 2, w: b.width + 4, h: b.height + 4 }; };
    const ov = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const hit = () => [...svg.querySelectorAll('.segdim, .kind rect, .tag.house rect, .cdim')].some((e) => ov(R(dt), R(e)));
    if (!hit()) return;
    const shift = (d) => { dt.setAttribute('y', parseFloat(dt.getAttribute('y')) + d); tx.setAttribute('y', parseFloat(tx.getAttribute('y')) + d); if (lead) lead.setAttribute('y2', parseFloat(lead.getAttribute('y2')) + d); };
    for (let d = 3; d <= 40; d += 3) { shift(-d); if (!hit()) return; shift(d); }
  }
  function resolveOverlaps() {
    const svg = $('#olSvg'); if (!svg) return;
    const isPt = (e) => /^(circle|polygon|path|rect)$/.test(e.tagName) && (e.classList.contains('ptdot') || e.classList.contains('ptring') || e.classList.contains('dpt'));
    const boxes = () => [...svg.querySelectorAll('.tag rect, .kind rect, .segdim, .cdim, .ptdot, .ptring, .dpt')];
    const R = (e) => { const b = e.getBBox(); const pad = isPt(e) ? 1 : 3.5; return { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 }; };
    const ov = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const labels = [...svg.querySelectorAll('.segdim')];
    const fixed = boxes().filter((e) => !e.classList.contains('segdim'));
    const hitsAny = (lab) => { const me = R(lab); return boxes().some((e) => e !== lab && ov(me, R(e))); };
    const move = (lab, dx, dy) => {
      lab.setAttribute('x', parseFloat(lab.getAttribute('x')) + dx); lab.setAttribute('y', parseFloat(lab.getAttribute('y')) + dy);
      const tr = lab.getAttribute('transform') || ''; const m = /rotate\(-90 ([\d.-]+) ([\d.-]+)\)/.exec(tr);
      if (m) lab.setAttribute('transform', 'rotate(-90 ' + (parseFloat(m[1]) + dx) + ' ' + (parseFloat(m[2]) + dy) + ')');
    };
    const x0 = labels.map((l) => [l.getAttribute('x'), l.getAttribute('y'), l.getAttribute('transform')]);
    labels.forEach((lab, k) => {
      if (!hitsAny(lab)) return;
      const rot = /rotate/.test(lab.getAttribute('transform') || '');
      const cx = W / 2, cy = H / 2; const bb = lab.getBBox();
      const away = rot ? (bb.x + bb.width / 2 < cx ? -1 : 1) : (bb.y + bb.height / 2 < cy ? -1 : 1);
      const cands = [];
      for (let d = 4; d <= 60; d += 4) { cands.push(rot ? [away * d, 0] : [0, away * d]); cands.push(rot ? [-away * d, 0] : [0, -away * d]); }
      for (let d = 6; d <= 90; d += 6) { cands.push(rot ? [0, -d] : [d, 0]); cands.push(rot ? [0, d] : [-d, 0]); }
      let done = false;
      for (const [dx, dy] of cands) {
        move(lab, dx, dy);
        const me = R(lab);
        const inView = me.x > -2 && me.y > -2 && me.x + me.w < W + 2 && me.y + me.h < H + 2;
        if (inView && !hitsAny(lab)) { done = true; break; }
        move(lab, -dx, -dy);
      }
      if (!done) { lab.setAttribute('x', x0[k][0]); lab.setAttribute('y', x0[k][1]); if (x0[k][2]) lab.setAttribute('transform', x0[k][2]); }
    });
  }

  /* ---- quick door sizes: 36" door, 6' slider, 8' slider ---- */
  function setDoorWidth(w) {
    const g = geom(), xl = pts[g.L][0], xr = pts[g.R][0];
    if (w > xr - xl - 0.5) { toast('That door is wider than the house.'); return; }
    let l = door.l, r = l + w;
    if (r > xr) { r = xr; l = r - w; }
    if (l < xl) { l = xl; r = l + w; }
    snapshot(); door = { l, r, set: true }; selD = null; push(); draw(); buzz();
  }
  function doorBar() {
    const bar = $('#olDoorSizes'); if (!bar) return;
    const w = Math.abs(door.r - door.l);
    [...bar.querySelectorAll('button[data-w]')].forEach((b) => { const on = door.set && Math.abs(parseFloat(b.dataset.w) - w) < 0.02; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }

  /* ---- dimension row under the canvas ---- */
  function panel() {
    const box = $('#olDim'); if (!box) return;
    const on = (sel >= 0 && !!pts[sel]) || !!selD;
    box.hidden = !on;
    if (!on) { hideKp(); return; }
    const xi = $('#olDimX'), yi = $('#olDimY'), act = document.activeElement;
    let title, xv, yv, yOff = false;
    if (selD) {
      const g = G || geom(), xl = pts[g.L][0];
      title = selD === 'l' ? 'Door left from Left corner' : 'Door right from Door left (door width)';
      xv = selD === 'l' ? fmt(door.l - xl) : fmt(door.r - door.l); yv = '–'; yOff = true;
    } else {
      const j = prevOf(sel), P = pts[sel], Q = pts[j];
      title = nameOf(sel) + ' from ' + nameOf(j); xv = fmt(P[0] - Q[0]); yv = fmt(P[1] - Q[1]);
    }
    $('#olDimTitle').textContent = title;
    xi.disabled = false; yi.disabled = yOff;
    if (act !== xi) xi.value = xv;
    if (act !== yi) yi.value = yv;
  }
  function applyField(axis, raw, el) {
    const ft = DP.parseLen(String(raw).replace(/^-/, ''));
    if (!isFinite(ft) || ft < 0 || ft > 300) { el.classList.add('bad'); return; }
    el.classList.remove('bad');
    if (selD) {
      if (axis !== 0) return;
      const g = geom(), xl = pts[g.L][0], xr = pts[g.R][0];
      const nl = selD === 'l' ? clamp(xl + ft, xl, door.r - 1) : door.l, nr = selD === 'r' ? clamp(door.l + ft, door.l + 1, xr) : door.r;
      if (Math.abs(nl - door.l) < EPS && Math.abs(nr - door.r) < EPS) return;
      snapshot(); door.l = nl; door.r = nr; door.set = true; push(); draw(); return;
    }
    if (sel < 0) return;
    const j = prevOf(sel), P = pts[sel], Q = pts[j], cur = P[axis] - Q[axis], sign = cur < 0 ? -1 : 1, target = Q[axis] + sign * ft;
    if (Math.abs(target - P[axis]) < EPS) { el.value = fmt(cur); return; }
    const want = P.slice(); want[axis] = target;
    const trial = movedTo(sel, want);
    if (!trial) { toast('That would make the outline cross itself.'); buzz(); el.value = fmt(cur); return; }
    snapshot(); pts = trial.pts; sel = trial.sel; push(); draw();
  }

  /* ---- moving a dot: its neighbours follow so walls stay square ---- */
  function movedTo(i, target) {
    const old = pts[i], n = pts.length;
    if (isCol(i)) {
      const pv = pts[(i - 1 + n) % n], horiz = Math.abs(pv[1] - old[1]) < EPS;
      const off = horiz ? target[1] - old[1] : target[0] - old[0];
      if (Math.abs(off) < EPS) { // sliding along the wall
        const t = clone(pts); t[i] = horiz ? [target[0], old[1]] : [old[0], target[1]];
        const a0 = t[(i - 1 + n) % n], c0 = t[(i + 1) % n];
        const lo = horiz ? Math.min(a0[0], c0[0]) : Math.min(a0[1], c0[1]), hi = horiz ? Math.max(a0[0], c0[0]) : Math.max(a0[1], c0[1]);
        const v = horiz ? t[i][0] : t[i][1];
        if (v < lo + 0.25 || v > hi - 0.25) return null;
        return { pts: t, sel: i };
      }
      // pulled off the wall: a rectangular step / jut starts at this point and runs toward the farther end of the wall
      const nx = pts[(i + 1) % n];
      const axis = horiz ? 0 : 1;
      const dPrev = Math.abs(old[axis] - pv[axis]), dNext = Math.abs(nx[axis] - old[axis]);
      let dir = Math.sign(nx[axis] - old[axis]) || 1, room = dNext; // run the step in the direction of travel, so it never folds back over the wall
      if (room < 1.5 && dPrev > room) { dir = Math.sign(pv[axis] - old[axis]); room = dPrev; }
      const wdt = Math.min(4, Math.max(0.5, snap(room - 0.5)));
      const far = old[axis] + dir * Math.min(wdt, room);
      const mk = (v, off) => horiz ? [v, off] : [off, v];
      const lineC = horiz ? old[1] : old[0], newC = horiz ? target[1] : target[0];
      const along = horiz ? target[0] : target[1];
      const t = clone(pts);
      t.splice(i, 1, mk(old[axis], lineC), mk(old[axis], newC), mk(along, newC), mk(far, newC), mk(far, lineC));
      const dd = dedupe(t);
      if (!validShape(dd)) return null;
      const idx = dd.findIndex((q) => Math.abs(q[0] - (horiz ? along : newC)) < EPS && Math.abs(q[1] - (horiz ? newC : along)) < EPS);
      return { pts: dd, sel: idx };
    }
    const t = clone(pts);
    t[i] = [target[0], target[1]];
    const follow = (k) => {
      if (Math.abs(pts[k][1] - old[1]) < EPS && Math.abs(pts[k][0] - old[0]) >= EPS) t[k][1] = target[1];
      else if (Math.abs(pts[k][0] - old[0]) < EPS && Math.abs(pts[k][1] - old[1]) >= EPS) t[k][0] = target[0];
    };
    follow((i - 1 + n) % n); follow((i + 1) % n);
    const tt = dedupe(t);
    if (tt.length < 4 || !validShape(tt)) return null;
    const idx = tt.findIndex((q) => Math.abs(q[0] - target[0]) < EPS && Math.abs(q[1] - target[1]) < EPS);
    return { pts: tt, sel: idx };
  }

  /* ---- adding a dot (double-tap): a step out of / into the nearest wall ---- */
  function addDot(w) {
    const p = [snap(w[0]), snap(w[1])], m = pts.length;
    let best = -1, bd = Infinity, foot = null;
    for (let i = 0; i < m; i++) {
      const A = pts[i], B = pts[(i + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
      let f, d;
      if (horiz) { const cx = clamp(p[0], Math.min(A[0], B[0]), Math.max(A[0], B[0])); f = [cx, A[1]]; d = Math.hypot(p[0] - cx, p[1] - A[1]); }
      else { const cy = clamp(p[1], Math.min(A[1], B[1]), Math.max(A[1], B[1])); f = [A[0], cy]; d = Math.hypot(p[0] - A[0], p[1] - cy); }
      if (d < bd) { bd = d; best = i; foot = f; }
    }
    if (best < 0) return;
    const A = pts[best], B = pts[(best + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
    let f = horiz ? [snap(foot[0]), A[1]] : [A[0], snap(foot[1])];
    // stay on the wall and away from its ends
    if (horiz) f[0] = clamp(f[0], Math.min(A[0], B[0]), Math.max(A[0], B[0])); else f[1] = clamp(f[1], Math.min(A[1], B[1]), Math.max(A[1], B[1]));
    if (pts.some((q) => Math.hypot(q[0] - f[0], q[1] - f[1]) < 0.26)) { toast('There is already a point there.'); return; }
    const t = clone(pts); t.splice(best + 1, 0, f);
    snapshot(); pts = t; sel = best + 1; selD = null;
    push(); draw(); buzz();
  }
  /* ---- moving a wall: the whole segment slides perpendicular to itself; neighbours stretch and stay square ---- */
  function moveWall(i, orig, dx, dy) {
    const n = orig.length, A = orig[i], B = orig[(i + 1) % n], j = (i + 1) % n, pv = orig[(i - 1 + n) % n], nx = orig[(j + 1) % n];
    const horiz = Math.abs(A[1] - B[1]) < EPS;
    const t = orig.map((q) => q.slice());
    if (horiz) { const y = snap(A[1] + dy); t[i][1] = y; t[j][1] = y; } else { const x = snap(A[0] + dx); t[i][0] = x; t[j][0] = x; }
    const colPrev = horiz ? Math.abs(pv[1] - A[1]) < EPS : Math.abs(pv[0] - A[0]) < EPS;
    const colNext = horiz ? Math.abs(nx[1] - B[1]) < EPS : Math.abs(nx[0] - B[0]) < EPS;
    // build the new ring, inserting an elbow where a neighbour continues in line
    const out = [];
    for (let k = 0; k < n; k++) {
      if (k === i && colPrev) out.push(A.slice());
      out.push(t[k].slice());
      if (k === j && colNext) out.push(B.slice());
    }
    const dd = dedupe(out);
    if (dd.length < 4 || !validShape(dd)) return null;
    return dd;
  }
  function wallAt(cx, cy, touch) {
    const r = touch ? 16 : 9; let best = -1, bd = r;
    for (let i = 0; i < pts.length; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % pts.length]);
      const vx = B[0] - A[0], vy = B[1] - A[1], L2 = vx * vx + vy * vy || 1;
      const u = clamp(((cx - A[0]) * vx + (cy - A[1]) * vy) / L2, 0, 1), d = Math.hypot(cx - (A[0] + u * vx), cy - (A[1] + u * vy));
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function nearestIdx(list, p) { let b = -1, bd = Infinity; list.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; b = i; } }); return b; }

  function hitAt(cx, cy, touch) {
    const r = touch ? 24 : 14; let best = null, bd = r;
    ['l', 'r'].forEach((sd) => { const P = px(doorPt(sd)), d = Math.hypot(P[0] - cx, P[1] - cy); if (d <= bd) { bd = d; best = { k: 'door', s: sd }; } });
    pts.forEach((q, i) => { const P = px(q), d = Math.hypot(P[0] - cx, P[1] - cy); if (d < bd - 0.01 || (d <= bd && !best)) { bd = d; best = { k: 'dot', i }; } });
    if (!best) { const w = wallAt(cx, cy, touch); if (w >= 0) best = { k: 'wall', i: w }; }
    return best;
  }
  function delDot() {
    if (sel < 0) return;
    const k = sel; snapshot();
    let t = clone(pts); t.splice(k, 1);
    const len = t.length, a = t[(k - 1 + len) % len], b = t[k % len];
    if (!aligned(a, b)) { const before = t[(k - 2 + len) % len], horizPrev = Math.abs(before[1] - a[1]) < EPS; t.splice(k === 0 ? len : k, 0, horizPrev ? [b[0], a[1]] : [a[0], b[1]]); }
    t = OL.tidy(t);
    if (t.length < 4 || !OL.validate(t).ok) { undo.pop(); toast('That dot is needed. Delete an extra step dot, or use Undo.'); buzz(); return; }
    pts = t; sel = -1; push(); draw();
  }
  function doUndo() { const u = undo.pop(); if (!u) return; pts = u.pts; door = u.door; sel = -1; selD = null; dragInfo = null; push(); draw(); }
  function resetStraight() {
    snapshot();
    // back to the plain rectangle the project had before any steps (or, for a stepped project just opened, the main block: Right corner's depth)
    const g = geom(), minY = Math.min(...pts.map((q) => q[1]));
    const w = lastRect ? lastRect.w : Math.max(...pts.map((q) => q[0])) - minXOf(), d = lastRect ? lastRect.d : pts[g.R][1] - minY;
    const mx = minXOf(); pts = [[mx, 0], [mx + w, 0], [mx + w, d], [mx, d]]; sel = -1; selD = null; viewReady = false;
    push(); draw(); toast('Back wall reset to straight.');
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
    commitField(inp);
  }
  function commitField(inp) { if (!inp || !inp.id) return; if (inp.id === 'olDimX') applyField(0, inp.value, inp); else if (inp.id === 'olDimY') applyField(1, inp.value, inp); }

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
    const w0 = W, h0 = H;
    W = Math.round(svg.clientWidth); H = Math.round(svg.clientHeight);
    if ((W !== w0 || H !== h0) && !view.manual) viewReady = false;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    draw();
  }

  /* ---- wiring ---- */
  function refresh() {
    const ed = $('#olEditor'); if (!ed) return;
    const o = S().outline || (S().outline = { mode: 'rect', segs: [] });
    pull();
    if (!dragInfo) door = doorFromState();
    [...document.querySelectorAll('.rect-only')].forEach((e) => (e.style.display = o.mode === 'draw' ? 'none' : ''));
    sizeSvg();
  }
  function bind() {
    if (bound) return; bound = true;
    const svg = $('#olSvg');
    const ptrs = new Map(); let g = null, lastTap = null, inGrid = false;
    document.addEventListener('pointerdown', (e) => { inGrid = !!(e.target && e.target.closest && e.target.closest('#olEditor')); }, true);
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
        g = { start: p, last: p, moved: false, touch, hit: hitAt(p[0], p[1], touch), drag: null, blocked: false, pinched: false };
      } else if (g) {
        if (g.drag) { pts = g.drag.orig; door = g.drag.odoor; dragInfo = null; undo.pop(); } // a second finger cancels a dot drag
        g.pinched = true; g.drag = null;
        const [a, b] = [...ptrs.values()]; g.d = Math.hypot(a[0] - b[0], a[1] - b[1]); g.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        draw();
      }
    });
    svg.addEventListener('pointermove', (e) => {
      const p = loc(e);
      if (!ptrs.has(e.pointerId)) {
        if (e.pointerType !== 'mouse') return;
        const h = hitAt(p[0], p[1], false), hi = h && h.k === 'dot' ? h.i : -1, hd = h && h.k === 'door' ? h.s : null, hw = h && h.k === 'wall' ? h.i : -1;
        if (hi !== hover || hd !== hoverD || hw !== hoverW) { hover = hi; hoverD = hd; hoverW = hw; draw(); }
        return;
      }
      ptrs.set(e.pointerId, p);
      if (!g) return;
      if (ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (g.d && d > 4) { zoomBy(d / g.d, mid[0], mid[1]); view.ox += mid[0] - g.mid[0]; view.oy += mid[1] - g.mid[1]; draw(); }
        g.d = d; g.mid = mid; return;
      }
      if (g.blocked) return;
      if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) < THRESH) return;
      if (!g.moved) {
        g.moved = true; g.last = p;
        if (g.hit && g.hit.k === 'dot') { sel = g.hit.i; selD = null; g.hit = null; draw(); } // a single point never drags; only a wall segment (between two points) or a door edge reshapes
        if (g.hit) { snapshot(); g.drag = { hit: g.hit, orig: clone(pts), odoor: { ...door }, changed: false, k: g.hit.k === 'dot' ? g.hit.i : -1 }; if (g.hit.k === 'dot') { sel = g.hit.i; selD = null; } else if (g.hit.k === 'door') { selD = g.hit.s; sel = -1; } else { sel = -1; selD = null; } }
      }
      if (g.drag) {
        const w = wd(p[0], p[1]);
        if (g.drag.hit.k === 'door') {
          const sd = g.drag.hit.s, gm = geom(), xl = pts[gm.L][0], xr = pts[gm.R][0], x = snap(w[0]);
          door = { ...g.drag.odoor, set: true };
          if (sd === 'l') { const w = snapDoorWidth(g.drag.odoor.r - x, g.drag.odoor.r - xl); door.l = g.drag.odoor.r - w; door.r = g.drag.odoor.r; }
          else { const w = snapDoorWidth(x - g.drag.odoor.l, xr - g.drag.odoor.l); door.r = g.drag.odoor.l + w; door.l = g.drag.odoor.l; }
          g.drag.changed = true; dragInfo = { door: sd }; draw(); return;
        }
        if (g.drag.hit.k === 'wall') {
          const w0 = wd(g.start[0], g.start[1]), i = g.drag.hit.i;
          const r = moveWall(i, g.drag.orig, w[0] - w0[0], w[1] - w0[1]);
          pts = r || g.drag.orig.map((q) => q.slice());
          if (r) g.drag.changed = true;
          dragInfo = { wall: i }; draw(); return;
        }
        const k = g.drag.k, target = [snap(w[0]), snap(w[1])];
        pts = clone(g.drag.orig); sel = k;
        const r = movedTo(k, target);
        if (r) { pts = r.pts; sel = r.sel >= 0 ? r.sel : k; g.drag.i = sel; g.drag.changed = true; }
        dragInfo = {}; draw(); return;
      }
      view.ox += p[0] - g.last[0]; view.oy += p[1] - g.last[1]; view.manual = true; g.last = p; draw(); // pan: follows the finger only, no momentum
    });
    const end = (e, cancel) => {
      if (!ptrs.has(e.pointerId)) return;
      const p = loc(e); ptrs.delete(e.pointerId);
      if (!g) return;
      if (ptrs.size > 0) { g.blocked = true; g.pinched = true; return; }
      const gg = g; g = null;
      if (gg.drag) {
        dragInfo = null;
        if (gg.drag.changed) { if (gg.drag.hit.k === 'dot') sel = gg.drag.i; push(); } else undo.pop();
        draw(); return;
      }
      const tap = !cancel && !gg.moved && !gg.pinched && !gg.blocked;
      if (!tap) { draw(); return; }
      const h = hitAt(p[0], p[1], gg.touch), now = Date.now();
      if (h && h.k !== 'wall') { lastTap = null; if (h.k === 'dot') { sel = h.i; selD = null; } else { selD = h.s; sel = -1; } draw(); return; }
      // a wall hit still counts as a tap on the grid, so a double-tap on a wall can add a point
      if (lastTap && now - lastTap.t < 380 && Math.hypot(p[0] - lastTap.p[0], p[1] - lastTap.p[1]) < 30) { lastTap = null; addDot(wd(p[0], p[1])); return; }
      lastTap = { t: now, p };
      if (sel >= 0 || selD) { sel = -1; selD = null; draw(); }
    };
    svg.addEventListener('pointerup', (e) => end(e, false));
    svg.addEventListener('pointercancel', (e) => end(e, true));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && (hover >= 0 || hoverD)) { hover = -1; hoverD = null; draw(); } });
    svg.addEventListener('dblclick', (e) => e.preventDefault());
    ['touchstart', 'touchmove'].forEach((t) => svg.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false }));
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const p = loc(e); zoomBy(Math.exp(-e.deltaY * 0.0018), p[0], p[1]); draw(); }, { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    const zc = (f) => () => { zoomBy(f, W / 2, H / 2); draw(); };
    $('#olZoomIn').addEventListener('click', zc(1.3)); $('#olZoomOut').addEventListener('click', zc(1 / 1.3));
    $('#olFit').addEventListener('click', () => { viewReady = true; fit(); draw(); });
    $('#olUndo').addEventListener('click', doUndo);
    $('#olDelPt').addEventListener('click', delDot);
    $('#olClear').addEventListener('click', resetStraight);
    const dbar = $('#olDoorSizes');
    if (dbar) dbar.addEventListener('click', (e) => { const b = e.target.closest('button[data-w]'); if (b) setDoorWidth(parseFloat(b.dataset.w)); });
    $('#olExpand').addEventListener('click', () => setBig(!big));
    ['olDimX', 'olDimY'].forEach((id) => {
      const inp = $('#' + id);
      inp.addEventListener('focus', () => { if (coarse()) showKp(inp); else inp.select(); });
      inp.addEventListener('input', () => { if (!coarse()) commitField(inp); });
      inp.addEventListener('change', () => { commitField(inp); panel(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commitField(inp); inp.blur(); panel(); } if (e.key === 'Escape') inp.blur(); });
      inp.addEventListener('blur', () => { setTimeout(() => { if (!kpField) panel(); }, 50); });
    });
    const keypad = $('#olKeypad');
    keypad.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    keypad.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { kpKey(b.dataset.k); buzz(); } });
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (e.key === 'Escape') { if (sel >= 0 || selD) { sel = -1; selD = null; draw(); } else if (big) setBig(false); return; }
      if (!inGrid) return; // shortcuts only while the grid is the thing being used
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delDot(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
      else if (e.key === '+' || e.key === '=') { zoomBy(1.2, W / 2, H / 2); draw(); }
      else if (e.key === '-') { zoomBy(1 / 1.2, W / 2, H / 2); draw(); }
    });
    if (window.ResizeObserver) new ResizeObserver(() => sizeSvg()).observe(svg);
  }
  DP.outlineUI = {
    refresh, init() { bind(); refresh(); }, _view: () => ({ ...view, W, H }), _setBig: setBig,
    _state: () => { const g = geom(); return { pts: clone(pts), closed, sel, selD, door: { ...door }, straight: g.straight, L: g.L, R: g.R }; },
  };
})();
