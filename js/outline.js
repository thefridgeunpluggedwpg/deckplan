/* DeckPlan house outline (v1.4.0 preview): orthogonal house footprint drawn as points and lines.
   Stored as site.outline = { mode: 'rect' | 'draw', segs: [{ d: 'R'|'L'|'B'|'F', len: "36'-0\"" }, ...] }.
   Plan axes match the site plan: x to the right, y from the FRONT of the house to the REAR (Back = +y).
   The typed lengths are the source of truth; the points are always rebuilt from them. */
(function () {
  const DP = (window.DP = window.DP || {});
  const OL = (DP.OL = {});
  const V = { R: [1, 0], L: [-1, 0], B: [0, 1], F: [0, -1] };
  const NAME = { R: 'Right', L: 'Left', B: 'Back', F: 'Forward' };
  OL.V = V; OL.NAME = NAME;
  const EPS = 1e-6;
  const eq = (a, b) => Math.abs(a - b) < EPS;
  const fmtLen = (ft) => DP.fmt(ft, 16);
  OL.fmtLen = fmtLen;

  OL.defaultOutline = () => ({ mode: 'rect', segs: [] });
  /* feet -> a length string every field can read back (negative values fall back to plain decimal feet) */
  OL.ftStr = (ft) => (ft >= 0 ? DP.fmt(ft, 16) : String(+ft.toFixed(4)));

  /* segs -> { pts, closed } or null when a length cannot be read. pts has no duplicate end point. */
  OL.pointsFromSegs = function (segs) {
    const pts = [[0, 0]];
    let x = 0, y = 0;
    for (const s of segs || []) {
      const v = V[s && s.d], len = DP.parseLen(s && s.len);
      if (!v || !isFinite(len) || len <= 0) return null;
      x += v[0] * len; y += v[1] * len; pts.push([x, y]);
    }
    const closed = pts.length >= 5 && eq(x, 0) && eq(y, 0);
    if (closed) pts.pop();
    return { pts, closed };
  };
  OL.dirOf = function (a, b) {
    if (eq(a[1], b[1])) return b[0] > a[0] ? 'R' : 'L';
    if (eq(a[0], b[0])) return b[1] > a[1] ? 'B' : 'F';
    return null;
  };
  /* pts (+closed) -> segs with exact typed-style lengths */
  OL.segsFromPts = function (pts, closed) {
    const out = [], n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i], b = pts[(i + 1) % n], d = OL.dirOf(a, b);
      if (!d) return null;
      out.push({ d, len: fmtLen(Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])) });
    }
    return out;
  };
  const area2 = (p) => p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0);
  OL.area = (p) => Math.abs(area2(p)) / 2;
  OL.orientation = (p) => (area2(p) > 0 ? 1 : -1); // +1 = clockwise on screen (y down)

  function segsCross(a, b, c, d) { // orthogonal segments: proper or touching intersection, excluding shared end points handled by caller
    const loX = (p, q) => Math.min(p[0], q[0]) - EPS, hiX = (p, q) => Math.max(p[0], q[0]) + EPS;
    const loY = (p, q) => Math.min(p[1], q[1]) - EPS, hiY = (p, q) => Math.max(p[1], q[1]) + EPS;
    return loX(a, b) <= hiX(c, d) && loX(c, d) <= hiX(a, b) && loY(a, b) <= hiY(c, d) && loY(c, d) <= hiY(a, b);
  }
  OL.crossesAt = function (pts, closed, a, b, skipIdx) { // does segment a-b touch any existing edge other than the ones sharing an end?
    const n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      if (skipIdx && skipIdx.indexOf(i) >= 0) continue;
      if (segsCross(a, b, pts[i], pts[(i + 1) % n])) return true;
    }
    return false;
  };
  /* Validate a closed orthogonal polygon: right-angle edges, no zero edges, no self-touching. */
  OL.validate = function (pts) {
    const n = pts.length;
    if (n < 4 || n % 2) return { ok: false, why: 'A house outline needs at least 4 corners.' };
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if (!OL.dirOf(a, b)) return { ok: false, why: 'Every wall must run straight right, left, back or forward.' };
      if (eq(a[0], b[0]) && eq(a[1], b[1])) return { ok: false, why: 'A wall has zero length.' };
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return { ok: false, why: 'The outline crosses or touches itself.' };
    }
    // adjacent edges must turn (collinear neighbours are merged first by tidy)
    return { ok: true };
  };
  /* remove duplicate and collinear points; keeps the shape */
  OL.tidy = function (pts) {
    let p = pts.map((q) => q.slice()), changed = true;
    while (changed && p.length > 3) {
      changed = false;
      for (let i = 0; i < p.length; i++) {
        const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
        const dup = eq(a[0], b[0]) && eq(a[1], b[1]);
        const col = (eq(a[0], b[0]) && eq(b[0], c[0])) || (eq(a[1], b[1]) && eq(b[1], c[1]));
        if (dup || col) { p.splice(i, 1); changed = true; break; }
      }
    }
    return p;
  };

  /* Analyse the site's outline. Returns null (use the plain rectangle) or { pts, w, h, edges, area, why }.
     Points are moved so the bounding box starts at 0,0 (front-left corner of the house). */
  OL.analyze = function (site) {
    const o = site && site.outline;
    if (!o || o.mode !== 'draw') return null;
    const r = OL.pointsFromSegs(o.segs);
    if (!r || !r.closed) return null;
    const v = OL.validate(r.pts);
    if (!v.ok) return null;
    const minX = Math.min(...r.pts.map((q) => q[0])), minY = Math.min(...r.pts.map((q) => q[1]));
    const pts = r.pts.map(([x, y]) => [x - minX, y - minY]);
    const w = Math.max(...pts.map((q) => q[0])), h = Math.max(...pts.map((q) => q[1]));
    const cw = OL.orientation(pts); // +1 clockwise on screen: interior on the right of travel
    const edges = pts.map((a, i) => {
      const b = pts[(i + 1) % pts.length], d = OL.dirOf(a, b), vv = V[d];
      // outward normal = left of travel for clockwise (y down) polygons
      const nx = cw > 0 ? vv[1] : -vv[1], ny = cw > 0 ? -vv[0] : vv[0];
      const horiz = d === 'R' || d === 'L';
      const face = horiz ? (ny > 0 ? 'rear' : 'front') : nx > 0 ? 'right' : 'left';
      return { i, a, b, d, horiz, face, nx, ny, len: Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), pos: horiz ? a[1] : a[0], from: horiz ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), to: horiz ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]) };
    });
    return { pts, w, h, edges, area: OL.area(pts), cw };
  };
  /* Is house-coords point inside the outline? */
  OL.inside = function (pts, x, y) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  /* Where the deck meets the house. dOff = deck's left end measured from the house left corner (bounding box), L = deck length.
     Returns the wall y the deck sits on, the wall pieces it touches, the gaps along its back edge, and any bump-out that would run into the deck. */
  OL.deckContact = function (ol, dOff, L, attached) {
    const x0 = dOff, x1 = dOff + L;
    const rears = ol.edges.filter((e) => e.face === 'rear' && Math.min(e.to, x1) - Math.max(e.from, x0) > 1e-6);
    let wallY = ol.h;
    if (rears.length) {
      if (attached) {
        // the wall line (same y) that carries the most of the deck's length wins; a tie goes to the rearmost
        const tot = {};
        rears.forEach((e) => { const k = e.pos.toFixed(5); tot[k] = (tot[k] || 0) + Math.min(e.to, x1) - Math.max(e.from, x0); });
        wallY = rears.reduce((a, e) => (tot[e.pos.toFixed(5)] > tot[a.toFixed(5)] + EPS || (Math.abs(tot[e.pos.toFixed(5)] - tot[a.toFixed(5)]) <= EPS && e.pos > a) ? e.pos : a), rears[0].pos);
      } else wallY = Math.max(...rears.map((e) => e.pos));
    }
    const touch = attached ? rears.filter((e) => eq(e.pos, wallY)).map((e) => [Math.max(e.from, x0) - dOff, Math.min(e.to, x1) - dOff]).sort((a, b) => a[0] - b[0]) : [];
    // merge touching pieces that meet end to end
    const touchM = [];
    touch.forEach((t) => { const l = touchM[touchM.length - 1]; if (l && t[0] - l[1] < 1e-6) l[1] = t[1]; else touchM.push(t.slice()); });
    const gaps = [];
    if (attached) {
      let cur = 0;
      touchM.forEach(([a, b]) => { if (a - cur > 0.02) gaps.push([cur, a]); cur = Math.max(cur, b); });
      if (L - cur > 0.02) gaps.push([cur, L]);
    }
    const intrude = attached ? rears.filter((e) => e.pos > wallY + 0.02).map((e) => [Math.max(e.from, x0) - dOff, Math.min(e.to, x1) - dOff, e.pos - wallY]) : [];
    return { wallY, touch: touchM, gaps, intrude };
  };
  OL.describe = function (ol) { // plain-words wall list, from the front-left start, clockwise
    return ol.edges.map((e) => fmtLen(e.len) + ' ' + NAME[e.d].toUpperCase());
  };
})();
