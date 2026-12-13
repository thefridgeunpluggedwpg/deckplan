/* DeckPlan back-wall blueprint grid (v1.4.2).
   The grid is always on screen. It starts with the house as a straight line of 4 labelled points on the back wall:
   House L, Door L, Door R, House R. A straight back = those 4 points left in line. A stepped back comes from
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
    return { rear, L, R, maxY, straight: rear.length <= 1 };
  }
  let G = null;
  function backY(x) { let y = null; (G || geom()).rear.forEach((e) => { if (x >= e.x0 - EPS && x <= e.x1 + EPS) y = y == null ? e.y : Math.max(y, e.y); }); return y == null ? (G || geom()).maxY : y; }
  const plainRect = () => pts.length === 4 && OL.validate(pts).ok;
  function nameOf(i) { const g = G || geom(); return i === g.L ? 'House L' : i === g.R ? 'House R' : 'Dot ' + (i + 1); }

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
    // the memory might be the same shape drawn from a different start corner: compare segments
    if (pts.length) { const o = S().outline; if (o && o.mode === 'draw' && o.segs && o.segs.length && JSON.stringify(OL.segsFromPts(pts, true)) === JSON.stringify(o.segs.map((q) => ({ d: q.d, len: q.len })))) return; }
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
      const w = Math.max(...pts.map((q) => q[0])) - minXOf(), d = Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1]));
      o.mode = 'rect'; o.segs = [];
      const cw = DP.parseLen(S().houseW), cd = DP.parseLen(S().houseD);
      if (!isFinite(cw) || Math.abs(cw - w) > 0.003) S().houseW = OL.ftStr(w);
      if (!isFinite(cd) || Math.abs(cd - d) > 0.003) S().houseD = OL.ftStr(d);
    } else { o.mode = 'draw'; o.segs = OL.segsFromPts(pts, true) || []; }
    noteRect(); writeDoor();
    App().changed();
  }
  const snapshot = () => { undo.push({ pts: clone(pts), door: { ...door }, sel: -1 }); if (undo.length > 80) undo.shift(); };

  /* ---- view (1 svg unit = 1 css pixel). It only changes when the user pans / zooms or presses Recenter. ---- */
  function fit() {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padT = 28, padB = Math.min(104, H * 0.34), padS = 28;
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
    const t = coarse() ? 1.25 : 1, n = pts.length, small = view.s < 3.5, plain = plainRect();
    let h = '';
    const steps = [0.5, 1, 2, 5, 10, 20], step = steps.find((q) => q * view.s >= 14) || 20;
    const a = wd(0, 0), b = wd(W, H);
    for (let x = Math.ceil(a[0] / step) * step; x <= b[0]; x += step) { const X = px([x, 0])[0]; h += '<line x1="' + X + '" y1="0" x2="' + X + '" y2="' + H + '" class="' + (Math.abs(x % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    for (let y = Math.ceil(a[1] / step) * step; y <= b[1]; y += step) { const Y = px([0, y])[1]; h += '<line x1="0" y1="' + Y + '" x2="' + W + '" y2="' + Y + '" class="' + (Math.abs(y % 10) < 1e-6 ? 'g10' : 'g1') + '"/>'; }
    h += '<text x="8" y="14" class="lab">FRONT (street) ↑</text><text x="' + (W - 8) + '" y="' + (H - 8) + '" class="lab" text-anchor="end">REAR (deck side) ↓</text>';
    h += '<polygon class="fill" points="' + pts.map((q) => px(q).join(',')).join(' ') + '"/>';
    const rearIdx = new Set(G.rear.map((e) => e.i));
    for (let i = 0; i < n; i++) {
      const A = px(pts[i]), B = px(pts[(i + 1) % n]);
      h += '<line x1="' + A[0] + '" y1="' + A[1] + '" x2="' + B[0] + '" y2="' + B[1] + '" class="wall' + (rearIdx.has(i) ? ' rear' : '') + '"/>';
    }
    // wall lengths (the straight back wall is measured by the dimension rows below it instead)
    for (let i = 0; i < n && !dragInfo; i++) {
      if (G.straight && rearIdx.has(i)) continue;
      const a0 = pts[i], b0 = pts[(i + 1) % n], A = px(a0), B = px(b0);
      const txt = fmt(Math.hypot(b0[0] - a0[0], b0[1] - a0[1])), plen = Math.hypot(A[0] - B[0], A[1] - B[1]);
      if (small || plen < 26) continue;
      const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      let nx = dy / L, ny = -dx / L; if (OL.orientation(pts) < 0) { nx = -nx; ny = -ny; }
      h += '<text x="' + (mx + nx * 13) + '" y="' + (my + ny * 13 + 4) + '" class="dimt" text-anchor="middle">' + esc(txt) + '</text>';
    }
    // IN / OUT badges on the corners of each step (only when the shape is not a plain rectangle)
    if (!plain && !dragInfo && !small) {
      const kinds = cornerKinds(), cx = pts.reduce((s, q) => s + px(q)[0], 0) / n, cy = pts.reduce((s, q) => s + px(q)[1], 0) / n;
      pts.forEach((q, i) => {
        if (i === 0 || i === 1 || i === G.L || i === G.R) return; // the four outer house corners are not jogs: tag only the steps
        const P = px(q), A = px(pts[(i - 1 + n) % n]), C = px(pts[(i + 1) % n]);
        const unit = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [(v[0] - u[0]) / l, (v[1] - u[1]) / l]; };
        const d1 = unit(A, P), d2 = unit(P, C), nrm = (d) => (OL.orientation(pts) > 0 ? [d[1], -d[0]] : [-d[1], d[0]]);
        const o1 = nrm(d1), o2 = nrm(d2); let vx = o1[0] + o2[0], vy = o1[1] + o2[1]; const L = Math.hypot(vx, vy);
        if (L < 0.2) { vx = P[0] - cx; vy = P[1] - cy; const l2 = Math.hypot(vx, vy) || 1; vx /= l2; vy /= l2; } else { vx /= L; vy /= L; }
        const bx = P[0] + vx * 24, by = P[1] + vy * 24, out = kinds[i] === 'out';
        h += '<g class="kind ' + (out ? 'out' : 'in') + '"><rect x="' + (bx - 13) + '" y="' + (by - 7) + '" width="26" height="14" rx="7"/><text x="' + bx + '" y="' + (by + 3.5) + '" text-anchor="middle">' + (out ? 'OUT' : 'IN') + '</text></g>';
      });
    }
    // dimension rows under the back wall: House L -> Door L, door width, Door R -> House R, then the whole house width
    const xl = pts[G.L][0], xr = pts[G.R][0], dl = Math.min(door.l, door.r), dr = Math.max(door.l, door.r);
    const yBack = px([0, G.maxY])[1], row1 = yBack + 42, row2 = yBack + 68;
    const X = (x) => px([x, 0])[0];
    const ext = (x, y1, y2) => '<line x1="' + X(x) + '" y1="' + y1 + '" x2="' + X(x) + '" y2="' + y2 + '" class="ext"/>';
    const seg = (xa, xb, y, txt, cls) => {
      const A = X(xa), B = X(xb), w = Math.abs(B - A), tw = txt.length * 6.4 + 6, cxm = (A + B) / 2;
      let s = '<line x1="' + A + '" y1="' + y + '" x2="' + B + '" y2="' + y + '" class="chn"/><line x1="' + A + '" y1="' + (y - 4) + '" x2="' + A + '" y2="' + (y + 4) + '" class="chn"/><line x1="' + B + '" y1="' + (y - 4) + '" x2="' + B + '" y2="' + (y + 4) + '" class="chn"/>';
      s += '<text x="' + clamp(cxm, tw / 2 + 2, W - tw / 2 - 2) + '" y="' + (w >= tw ? y - 6 : y + 15) + '" class="cdim ' + (cls || '') + '" text-anchor="middle">' + esc(txt) + '</text>';
      return s;
    };
    if (!small || view.s >= 2.5) {
      const inside = dl >= xl - EPS && dr <= xr + EPS;
      if (inside) {
        h += ext(xl, yBack + 4, row2 + 5) + ext(xr, yBack + 4, row2 + 5) + ext(dl, px([0, backY(dl)])[1] + 4, row1 + 5) + ext(dr, px([0, backY(dr)])[1] + 4, row1 + 5);
        h += seg(xl, dl, row1, fmt(dl - xl)) + seg(dl, dr, row1, fmt(dr - dl), 'door' + (door.set ? '' : ' unset')) + seg(dr, xr, row1, fmt(xr - dr));
      } else h += ext(xl, yBack + 4, row2 + 5) + ext(xr, yBack + 4, row2 + 5);
      h += seg(xl, xr, row2, 'House width ' + fmt(xr - xl), 'tot');
    }
    // live X / Y box while dragging
    if (dragInfo) {
      const rows = [];
      if (dragInfo.door) { rows.push('Door ' + dragInfo.door.toUpperCase() + ' from House ' + (dragInfo.door === 'l' ? 'L' : 'R') + ': ' + fmt(dragInfo.door === 'l' ? door.l - xl : xr - door.r)); rows.push('Door width: ' + fmt(dr - dl)); }
      else if (sel >= 0 && pts[sel]) {
        const P = pts[sel], add = (j, tag) => { const Q = pts[j]; rows.push(tag + '  X ' + fmt(P[0] - Q[0]) + '   Y ' + fmt(P[1] - Q[1])); };
        add(prevOf(sel), 'From previous:'); add(nextOf(sel), 'To next:');
      }
      if (rows.length) {
        const anchor = dragInfo.door ? px(doorPt(dragInfo.door)) : px(pts[sel]);
        const wBox = Math.max(...rows.map((r) => r.length)) * 7.2 + 16, hBox = rows.length * 20 + 10;
        let bx = anchor[0] + 26, by = anchor[1] - hBox - 26;
        if (bx + wBox > W - 4) bx = anchor[0] - 26 - wBox;
        if (bx < 4) bx = 4; if (by < 4) by = anchor[1] + 26; if (by + hBox > H - 4) by = H - 4 - hBox;
        h += '<g class="dragbox"><rect x="' + bx + '" y="' + by + '" width="' + wBox + '" height="' + hBox + '" rx="7"/>';
        rows.forEach((r, k) => { h += '<text x="' + (bx + 8) + '" y="' + (by + 20 + k * 20) + '">' + esc(r) + '</text>'; });
        h += '</g>';
      }
    }
    // dots
    pts.forEach((q, i) => {
      const P = px(q), on = sel === i, hv = hover === i, anchor = i === G.L || i === G.R;
      h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + ((on || hv ? 9.5 : anchor ? 8 : 6) * t) + '" class="pt' + (anchor ? ' anchor' : '') + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      if (on) h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + (16 * t) + '" class="ptring"/>';
    });
    // door markers
    ['l', 'r'].forEach((sd) => {
      const P = px(doorPt(sd)), on = selD === sd, hv = hoverD === sd, r = (on || hv ? 10 : 8.5) * t;
      h += '<path d="M' + P[0] + ' ' + (P[1] - r) + 'L' + (P[0] + r) + ' ' + P[1] + 'L' + P[0] + ' ' + (P[1] + r) + 'L' + (P[0] - r) + ' ' + P[1] + 'Z" class="dpt' + (door.set ? '' : ' unset') + (on ? ' on' : hv ? ' hov' : '') + '"/>';
      if (on) h += '<circle cx="' + P[0] + '" cy="' + P[1] + '" r="' + (17 * t) + '" class="ptring"/>';
    });
    // name tags above the four points
    const tg = [{ x: xl, y: pts[G.L][1], t: 'House L', c: 'house' }, { x: door.l, y: backY(door.l), t: 'Door L', c: 'door' }, { x: door.r, y: backY(door.r), t: 'Door R', c: 'door' }, { x: xr, y: pts[G.R][1], t: 'House R', c: 'house' }];
    tg.sort((p, q) => p.x - q.x);
    const rights = [-1e9, -1e9, -1e9, -1e9];
    tg.forEach((q) => {
      const P = px([q.x, q.y]), w = q.t.length * 6.3 + 12; const left = clamp(P[0], w / 2 + 2, W - w / 2 - 2) - w / 2;
      let lv = 0; while (lv < 3 && rights[lv] > left - 3) lv++;
      rights[lv] = left + w;
      const y = P[1] - 20 - lv * 17;
      h += '<g class="tag ' + q.c + (q.c === 'door' && !door.set ? ' unset' : '') + '"><rect x="' + left + '" y="' + (y - 11) + '" width="' + w + '" height="15" rx="7.5"/><text x="' + (left + w / 2) + '" y="' + y + '" text-anchor="middle">' + esc(q.t) + '</text></g>';
    });
    svg.innerHTML = h;
    svg.style.cursor = hover >= 0 || hoverD ? 'move' : 'default';
    const has = (id, on) => { const el = $('#' + id); if (el) el.disabled = !on; };
    has('olUndo', undo.length > 0); has('olDelPt', sel >= 0); has('olClear', true);
    panel();
    const hint = $('#olHint');
    if (hint) {
      const jogs = Math.max(0, G.rear.length - 1), verb = coarse() ? 'Double-tap' : 'Double-click';
      const status = G.straight ? '<b class="olstat st-ok">Straight back</b>' : '<b class="olstat st-step">Stepped back · ' + jogs + ' step' + (jogs > 1 ? 's' : '') + '</b>';
      const valid = OL.validate(pts).ok;
      hint.innerHTML = valid ? status + ' ' + (door.set ? '' : 'Drag Door L and Door R onto the door. ') + verb + ' to add a point.' : '<span class="ol-warn">The outline crosses itself. Undo or reset.</span>';
    }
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
      title = selD === 'l' ? 'Door L from House L' : 'Door R from Door L (door width)';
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
    const t = clone(pts), old = pts[i];
    t[i] = [target[0], target[1]];
    const follow = (k) => {
      if (Math.abs(pts[k][1] - old[1]) < EPS && Math.abs(pts[k][0] - old[0]) >= EPS) t[k][1] = target[1];
      else if (Math.abs(pts[k][0] - old[0]) < EPS && Math.abs(pts[k][1] - old[1]) >= EPS) t[k][0] = target[0];
    };
    follow(prevOf(i)); follow(nextOf(i));
    const tt = OL.tidy(t);
    if (tt.length < 4 || !OL.validate(tt).ok) return null;
    const idx = tt.findIndex((q) => Math.abs(q[0] - target[0]) < EPS && Math.abs(q[1] - target[1]) < EPS);
    return { pts: tt, sel: idx };
  }

  /* ---- adding a dot (double-tap): a step out of / into the nearest wall ---- */
  function addDot(w) {
    const p = [snap(w[0]), snap(w[1])], m = pts.length;
    if (pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.26)) { toast('There is already a dot there.'); return; }
    let best = -1, bd = Infinity, foot = null;
    for (let i = 0; i < m; i++) {
      const A = pts[i], B = pts[(i + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
      let f, d;
      if (horiz) { const cx = clamp(p[0], Math.min(A[0], B[0]), Math.max(A[0], B[0])); f = [cx, A[1]]; d = Math.hypot(p[0] - cx, p[1] - A[1]); }
      else { const cy = clamp(p[1], Math.min(A[1], B[1]), Math.max(A[1], B[1])); f = [A[0], cy]; d = Math.hypot(p[0] - A[0], p[1] - cy); }
      if (d < bd) { bd = d; best = i; foot = f; }
    }
    const A = pts[best], B = pts[(best + 1) % m], horiz = Math.abs(A[1] - B[1]) < EPS;
    const onLine = horiz ? Math.abs(p[1] - A[1]) < EPS : Math.abs(p[0] - A[0]) < EPS;
    if (onLine) { toast('Double-tap just above or below the wall to add a step.'); return; }
    const dA = Math.hypot(foot[0] - A[0], foot[1] - A[1]), dB = Math.hypot(foot[0] - B[0], foot[1] - B[1]);
    if (Math.min(dA, dB) < 0.26) { toast('Add the point a little away from the corner.'); return; }
    let ins;
    if (dA <= dB) ins = [horiz ? [A[0], p[1]] : [p[0], A[1]], p, foot];
    else ins = [foot, p, horiz ? [B[0], p[1]] : [p[0], B[1]]];
    const t = clone(pts); t.splice(best + 1, 0, ...ins);
    const tidy = OL.tidy(t);
    if (tidy.length < 4 || !OL.validate(tidy).ok) { toast('That point would make the outline cross itself.'); buzz(); return; }
    snapshot(); pts = tidy; sel = nearestIdx(pts, p); selD = null;
    push(); draw(); buzz();
  }
  function nearestIdx(list, p) { let b = -1, bd = Infinity; list.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; b = i; } }); return b; }

  function hitAt(cx, cy, touch) {
    const r = touch ? 24 : 14; let best = null, bd = r;
    ['l', 'r'].forEach((sd) => { const P = px(doorPt(sd)), d = Math.hypot(P[0] - cx, P[1] - cy); if (d <= bd) { bd = d; best = { k: 'door', s: sd }; } });
    pts.forEach((q, i) => { const P = px(q), d = Math.hypot(P[0] - cx, P[1] - cy); if (d < bd - 0.01 || (d <= bd && !best)) { bd = d; best = { k: 'dot', i }; } });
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
    // back to the plain rectangle the project had before any steps (or, for a stepped project just opened, the main block: House R's depth)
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
        const h = hitAt(p[0], p[1], false), hi = h && h.k === 'dot' ? h.i : -1, hd = h && h.k === 'door' ? h.s : null;
        if (hi !== hover || hd !== hoverD) { hover = hi; hoverD = hd; draw(); }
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
        if (g.hit) { snapshot(); g.drag = { hit: g.hit, orig: clone(pts), odoor: { ...door }, changed: false, k: g.hit.k === 'dot' ? g.hit.i : -1 }; if (g.hit.k === 'dot') { sel = g.hit.i; selD = null; } else { selD = g.hit.s; sel = -1; } }
      }
      if (g.drag) {
        const w = wd(p[0], p[1]);
        if (g.drag.hit.k === 'door') {
          const sd = g.drag.hit.s, gm = geom(), xl = pts[gm.L][0], xr = pts[gm.R][0], x = snap(w[0]);
          door = { ...g.drag.odoor, set: true };
          if (sd === 'l') door.l = clamp(x, xl, door.r - 1); else door.r = clamp(x, door.l + 1, xr);
          g.drag.changed = true; dragInfo = { door: sd }; draw(); return;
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
      if (h) { lastTap = null; if (h.k === 'dot') { sel = h.i; selD = null; } else { selD = h.s; sel = -1; } draw(); return; }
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
