/* DeckPlan UI: binds the form to state, renders live sheets, exports PDF via jsPDF + svg2pdf (vendored). */
(function () {
  const DP = window.DP;
  const IS_PREVIEW = /preview/i.test(location.pathname);
  const LIVE_KEY = 'deckplan.project.v1';
  const KEY = IS_PREVIEW ? 'deckplan.preview.project.v1' : LIVE_KEY; // the preview never writes to the live app's saved project
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  let st = load();
  let model = null, sheets = [], cur = 'A0', timer = 0;

  function load() {
    try {
      let raw = localStorage.getItem(KEY);
      if (raw == null && IS_PREVIEW) raw = localStorage.getItem(LIVE_KEY); // first preview run: start from the live project (read only)
      const j = JSON.parse(raw); if (j && j.v === 1) return merge(DP.defaultState(), j);
    } catch (e) { /* ignore */ }
    return DP.defaultState();
  }
  function merge(a, b) {
    for (const k in b) {
      const av = a[k], bv = b[k];
      if (Array.isArray(av) && !Array.isArray(bv)) continue; // saved value has the wrong shape: keep the default
      if (av && typeof av === 'object' && !Array.isArray(av) && !(bv && typeof bv === 'object' && !Array.isArray(bv)) && bv !== undefined && k in a && typeof av !== 'string') continue;
      if (bv && typeof bv === 'object' && !Array.isArray(bv) && av && typeof av === 'object' && !Array.isArray(av)) merge(av, bv); else a[k] = bv;
    }
    return a;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); }
    catch (e) { /* storage full or blocked: the Save button still works */ }
  }
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), st);
  function set(path, val) { const ks = path.split('.'); let o = st; ks.slice(0, -1).forEach((k) => { if (o[k] == null) o[k] = /^\d+$/.test(k) ? [] : {}; o = o[k]; }); o[ks[ks.length - 1]] = val; }

  function openList() {
    const ops = st.openings || (st.openings = []);
    $('#openList').innerHTML = ops.map((o, i) => `<fieldset class="opening"><legend>${o.type === 'door' ? 'Door' : 'Window'} ${i + 1}</legend>
      <div class="row2">
        <label>Type<select data-k="openings.${i}.type"><option value="door">Door to deck</option><option value="window">Basement window</option></select></label>
        <label>Name on drawings<input data-k="openings.${i}.label"></label>
        <label>From deck's left end<input data-k="openings.${i}.at" data-len></label>
        <label>Width<input data-k="openings.${i}.w" data-len></label>
        <label>Height<input data-k="openings.${i}.h" data-len></label>
        ${o.type === 'window' ? `<label class="check"><input type="checkbox" data-k="openings.${i}.bedroom" data-type="check"> Bedroom window</label>` : '<span></span>'}
      </div>
      <button type="button" class="ghost danger small" data-rmop="${i}">Remove</button></fieldset>`).join('') || '<p class="note">No doors or windows entered.</p>';
  }
  $('#btnAddDoor').addEventListener('click', () => { st.openings.push({ type: 'door', at: "2'", w: "3'", h: '6\'-8"', bedroom: false, label: 'DOOR' }); openList(); fillForm(); render(); });
  $('#btnAddWin').addEventListener('click', () => { st.openings.push({ type: 'window', at: "2'", w: "3'", h: "2'", bedroom: false, label: 'BASEMENT WINDOW' }); openList(); fillForm(); render(); });
  $('#openList').addEventListener('click', (e) => { const r = e.target.dataset.rmop; if (r == null) return; st.openings.splice(+r, 1); openList(); fillForm(); render(); });

  function fillForm() {
    if (!$('#openList').children.length || $$('#openList fieldset').length !== (st.openings || []).length) openList();
    $$('[data-k]').forEach((el) => {
      const v = get(el.dataset.k);
      if (el.dataset.type === 'check') el.checked = !!v;
      else el.value = v == null ? '' : String(v);
      if (el.hasAttribute('data-len')) showParsed(el);
    });
    syncVisibility();
    if (DP.outlineUI) DP.outlineUI.refresh();
  }
  function showParsed(el) {
    let s = el.nextElementSibling;
    if (!s || !s.classList.contains('parsed')) { s = document.createElement('span'); s.className = 'parsed'; el.after(s); }
    const raw = el.value.trim();
    if (!raw) { s.textContent = ''; el.classList.remove('bad'); return; }
    const ft = DP.parseLen(raw);
    if (!isFinite(ft)) { s.textContent = 'Not a length. Try 12\' or 12\'-6" or 3800mm'; el.classList.add('bad'); }
    else { s.textContent = '= ' + DP.fmt(ft) + '  ·  ' + DP.mm(ft) + ' mm'; el.classList.remove('bad'); }
  }
  function syncVisibility() {
    $$('.free-only').forEach((e) => (e.style.display = st.deck.attach === 'free' ? '' : 'none'));
    $$('.l-only').forEach((e) => (e.style.display = st.deck.shape === 'L' ? '' : 'none'));
    $$('.landing-only').forEach((e) => (e.style.display = st.stairs.on && st.stairs.landing && st.stairs.landing.on ? '' : 'none'));
    $$('.pile-only').forEach((e) => (e.style.display = st.found.type === 'screwpile' ? '' : 'none'));
    $$('.garage-only').forEach((e) => (e.style.display = st.site && st.site.garage && st.site.garage.on ? '' : 'none'));
    $$('.overhead-only').forEach((e) => (e.style.display = st.site && st.site.overhead ? '' : 'none'));
    $$('.raise-only').forEach((e) => (e.style.display = st.deck && st.deck.raiseGrade ? '' : 'none'));
  }

  $('#form').addEventListener('input', onEdit);
  $('#form').addEventListener('change', onEdit);
  function onEdit(e) {
    const el = e.target; if (!el.dataset || !el.dataset.k) return;
    let v = el.value;
    if (el.dataset.type === 'check') v = el.checked;
    else if (el.dataset.type === 'bool') v = v === 'true';
    else if (el.dataset.type === 'num') v = v === '' ? '' : +v;
    set(el.dataset.k, v);
    if (el.hasAttribute('data-len')) showParsed(el);
    // house-anchored door: typing its "from deck's left end" re-anchors it; moving the deck keeps it where it is on the house
    const mo = /^openings\.(\d+)\.at$/.exec(el.dataset.k);
    if (mo) { const o = st.openings[+mo[1]], at = DP.parseLen(v), off = DP.parseLen(st.deck.offset); if (o && o.houseX != null && isFinite(at) && isFinite(off)) o.houseX = DP.OL.ftStr(off + at); }
    if (el.dataset.k === 'deck.offset' && syncDoor()) {
      (st.openings || []).forEach((o, i) => { const inp = document.querySelector('[data-k="openings.' + i + '.at"]'); if (inp && o.houseX != null && document.activeElement !== inp) { inp.value = o.at; showParsed(inp); } });
    }
    if (/^site\.house[WD]$/.test(el.dataset.k) || el.dataset.k === 'deck.offset' || /^openings\.\d+\.(at|w)$/.test(el.dataset.k)) { if (DP.outlineUI) DP.outlineUI.refresh(); }
    if (el.dataset.k === 'decking.material') {
      const P = { composite: { thk: 1, boardW: 5.5, name: 'Composite deck boards 1" x 5 1/2"' }, pt: { thk: 1, boardW: 5.5, name: 'P.T. 5/4x6 deck boards 1" x 5 1/2"' }, pt2x6: { thk: 1.5, boardW: 5.5, name: 'P.T. 2x6 deck boards 1 1/2" x 5 1/2"' } }[v];
      if (P) { Object.keys(P).forEach((k) => set('decking.' + k, P[k])); fillForm(); }
    }
    if (/^openings\.\d+\.type$/.test(el.dataset.k)) { openList(); fillForm(); }
    syncVisibility();
    clearTimeout(timer); timer = setTimeout(render, 140);
  }

  function valid() {
    const req = ['deck.L', 'deck.W', 'deck.H', 'site.lotW', 'site.lotD', 'site.houseW', 'site.houseD', 'site.frontSB', 'site.leftSB'];
    if (st.deck.shape === 'L') req.push('deck.extW', 'deck.extD');
    if (st.stairs.on && st.stairs.landing && st.stairs.landing.on) req.push('stairs.landing.depth');
    if (st.deck.raiseGrade) req.push('deck.gradeRaise');
    (st.openings || []).forEach((o, i) => req.push('openings.' + i + '.at', 'openings.' + i + '.w', 'openings.' + i + '.h'));
    return req.every((k) => { const v = DP.parseLen(get(k)); return isFinite(v) && (v > 0 || /\.at$/.test(k) && v === 0); });
  }

  // A door placed on the back-wall grid is fixed to the house: its distance from the house's left edge is kept in houseX, and the
  // "from deck's left end" value the sheets use is worked out from it, so moving the deck never moves the door.
  function syncDoor() {
    const off = DP.parseLen(st.deck && st.deck.offset); let moved = false;
    (st.openings || []).forEach((o) => {
      if (o.houseX == null) return;
      const hx = DP.parseLen(o.houseX); if (!isFinite(hx) || !isFinite(off)) return;
      const at = DP.OL.ftStr(hx - off);
      if (o.at !== at) { o.at = at; moved = true; }
    });
    return moved;
  }
  function syncOutline() { // a drawn outline sets the house box (width x depth) so old versions and the rectangle fallback agree
    const o = st.site && st.site.outline;
    if (o && o.mode === 'draw') { const an = DP.OL.analyze(st.site); if (an) { st.site.houseW = DP.OL.fmtLen(an.w); st.site.houseD = DP.OL.fmtLen(an.h); } }
  }
  function render() {
    syncDoor();
    syncOutline();
    save();
    if (!valid()) { toast('Some lengths are missing or not readable. Fix the red fields.'); return; }
    try { model = DP.compute(st); sheets = DP.buildSheets(model, st); }
    catch (e) { console.error(e); toast('Could not draw with these numbers: ' + e.message); return; }
    $('#hdrAddr').textContent = (st.project.address || 'No address') + ' · ' + (model.shape ? 'L ' : '') + DP.fmt(model.L) + ' × ' + DP.fmt(model.Wt);
    if (!sheets.find((s) => s.num === cur)) cur = 'A0';
    $('#tabs').innerHTML = sheets.map((s) => `<button role="tab" aria-selected="${s.num === cur}" data-s="${s.num}">${s.num} ${esc(s.short || title(s.title))}</button>`).join('');
    showSheet();
    const estBtn = DP.isEstimateCopy(st);
    $('#btnPdf').textContent = estBtn ? 'Export estimate PDF' : 'Export final PDF';
    $('#btnPdf').title = estBtn ? 'Watermarked estimate copy — flattened so the mark cannot be removed' : 'Clean paid copy, vector, no watermark';
    // checks chip
    const c = model.checks; const ng = c.filter((x) => x.status === 'NG').length, vf = c.filter((x) => x.status === 'VERIFY').length, ok = c.filter((x) => x.status === 'OK').length;
    $('#chkChip').innerHTML = (ng ? `<span class="ng">${ng} fail</span> · ` : '') + `<span class="vf">${vf} to verify</span> · <span class="ok">${ok} pass</span>`;
    $('#checks').innerHTML = '<table><tr><th>Check</th><th>Required</th><th>This design</th><th></th><th>Source</th></tr>' + c.map((x) => `<tr><td>${esc(x.item)}</td><td>${esc(x.req)}</td><td>${esc(x.prov)}</td><td class="st-${x.status}">${x.status}</td><td>${esc(x.src)}</td></tr>`).join('') + '</table>';
    // notes
    const bt = DP.BEAM_TABLE.find((r) => model.sjlMax * 12 <= r.max + 0.01);
    $('#beamNote').innerHTML = `Clear joist span <b>${DP.fmt(model.clear)}</b>${model.allowedIn ? ' (City max ' + DP.fmt(model.allowedIn / 12) + ')' : ''}. ${model.beamsV.length} beam line(s), ${model.nPosts} posts each at <b>${DP.fmt(model.postSp)}</b>. Beam needs ${bt ? bt.opts.map(([p, s]) => p + '-' + s).join(' or ') + ' or bigger' : 'an engineer (beyond Table 2)'}.`;
    $('#stairNote').innerHTML = model.stair && model.landing ? `<b>${model.stair.nR} risers</b> at ${DP.fmtIn(model.stair.riseIn)}: ${model.stair.n1} down to the landing at ${DP.fmt(model.landing.H)}, then ${model.stair.n2} to grade. ${model.stair.nT} treads.` : model.stair ? `<b>${model.stair.nR} risers</b> at ${DP.fmtIn(model.stair.riseIn)}, ${model.stair.nT} treads, total run ${DP.fmt(model.stair.totalRun)}.` : '';
    const gn = $('#gradeNote');
    if (gn) gn.innerHTML = model.raiseOn
      ? `<b>${DP.fmt(model.Hexist)}</b> above existing grade, <b>${DP.fmt(model.Hfin)}</b> above finished grade (owner to raise ${DP.fmtIn(model.raiseFt * 12)}; VERIFY with the City). Permit, pile and guard rules use the finished-grade height.`
      : `${DP.fmt(model.H)} above existing grade. Turn on “Customer raises grade” if the owner will backfill after the deck is built.`;
  }
  const title = (t) => t.charAt(0) + t.slice(1).toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function showSheet() {
    const s = sheets.find((x) => x.num === cur) || sheets[0];
    $('#paper').innerHTML = s.svg;
    $$('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.s === s.num));
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; cur = b.dataset.s; showSheet(); });
  $('#paper').addEventListener('dblclick', () => $('#paper').classList.toggle('zoom'));
  $('#chkChip').addEventListener('click', () => { const c = $('#checks'); c.hidden = !c.hidden; });

  /* ---------- PDF ---------- */
  async function rasterizeSvg(el, ptW, ptH) {
    const E = DP.ESTIMATE || { dpi: 175, jpegQuality: 0.82 };
    const dpi = E.dpi || 175, q = E.jpegQuality || 0.82;
    const pxW = Math.round(ptW * dpi / 72), pxH = Math.round(ptH * dpi / 72);
    const clone = el.cloneNode(true);
    clone.setAttribute('width', String(pxW));
    clone.setAttribute('height', String(pxH));
    if (window.DP_FONT && window.DP_FONT.b64) {
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent = '@font-face{font-family:osifont;src:url("data:font/ttf;base64,' + window.DP_FONT.b64 + '") format("truetype");}';
      clone.insertBefore(style, clone.firstChild);
    }
    // Blob URL so in-SVG "#id" references (the logo <use>) resolve; a data: URL treats # as a fragment.
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Could not rasterize the sheet'));
      im.src = url;
    });
    URL.revokeObjectURL(url);
    const canvas = document.createElement('canvas');
    canvas.width = pxW; canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, pxW, pxH);
    ctx.drawImage(img, 0, 0, pxW, pxH);
    return canvas.toDataURL('image/jpeg', q);
  }
  async function pdf(list, filename, opts) {
    const { jsPDF } = window.jspdf;
    const letter = st.out.paper === 'letter';
    const estimate = DP.isEstimateCopy(st);
    const fmtA = letter ? [792, 612] : [1224, 792];
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: fmtA, compress: true });
    // embed the drafting font (osifont) so the PDF looks the same everywhere (clean/vector copies)
    if (window.DP_FONT && !estimate) {
      const F = window.DP_FONT;
      doc.addFileToVFS(F.file, F.b64);
      doc.addFont(F.file, F.name, 'normal'); // one weight; bold text is drawn with a thin outline
      doc.setFont(F.name, 'normal');
    }
    const stage = $('#pdfStage');
    // Printing: the sheet border (36..1206 x 18..774) is centred on the page and scaled to leave at least a 0.3" (letter) / 0.28" (tabloid) safe margin all round.
    // Tabloid prints at about 99.5% (true scale within printer tolerance); letter is a reduced print (about 64%).
    const margin = letter ? 22 : 20, BX0 = 36, BY0 = 18, BX1 = 1206, BY1 = 774;
    const k = Math.min((fmtA[0] - 2 * margin) / (BX1 - BX0), (fmtA[1] - 2 * margin) / (BY1 - BY0));
    const w = 1224 * k, h = 792 * k, x = fmtA[0] / 2 - ((BX0 + BX1) / 2) * k, y = fmtA[1] / 2 - ((BY0 + BY1) / 2) * k;
    pdf.lastLayout = { page: fmtA, k, marginPt: margin, marginIn: margin / 72 };
    // thin hairlines vanish on a home printer: nothing prints thinner than 0.3 pt on paper
    const printable = (svg) => svg.replace(/stroke-width="([0-9.]+)"/g, (m0, v) => 'stroke-width="' + Math.max(+v, 0.3 / k).toFixed(3) + '"');
    for (let i = 0; i < list.length; i++) {
      if (i) doc.addPage(fmtA, 'landscape');
      stage.innerHTML = printable(list[i].svg);
      const el = stage.querySelector('svg');
      if (estimate) {
        const data = await rasterizeSvg(el, w, h);
        doc.addImage(data, 'JPEG', x, y, w, h);
      } else {
        await doc.svg(el, { x, y, width: w, height: h });
      }
    }
    stage.innerHTML = '';
    const kind = estimate ? 'estimate copy (watermarked)' : 'final paid copy (clean)';
    doc.setProperties({ title: 'Deck Planner — ' + (st.project.address || 'deck permit drawings') + ' — ' + kind, subject: 'Residential deck, City of Winnipeg', author: st.project.drawnBy || 'Carpenter Johnny', creator: 'Deck Planner v1.5.1' });
    try { doc.viewerPreferences({ PrintScaling: 'None', FitWindow: true }); } catch (e) { /* older viewers ignore it */ }
    if (!(opts && opts.print)) doc.save(filename);
    return doc;
  }
  const slug = () => ((st.project.address || 'deck').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deck') + '-' + (st.project.date || '');
  function copyTag() { return DP.isEstimateCopy(st) ? 'ESTIMATE' : 'FINAL'; }
  function labelExport() { return DP.isEstimateCopy(st) ? 'Export estimate PDF' : 'Export final PDF'; }
  async function exportAll() {
    const b = $('#btnPdf'); b.disabled = true; b.textContent = 'Building PDF…';
    try {
      const reduced = st.out.paper === 'letter';
      const estimate = DP.isEstimateCopy(st);
      const list = DP.buildSheets(model, st, { reduced });
      await pdf(list, 'deck-permit-' + slug() + '-' + copyTag() + '.pdf');
      toast((estimate ? 'Estimate PDF saved: ' : 'Final PDF saved: ') + list.length + ' sheets (site plan, overhead plan, side elevation)' + (estimate ? ', watermarked and flattened.' : ', clean vector, no watermark.'));
    } catch (e) { console.error(e); toast('PDF export failed: ' + e.message); }
    b.disabled = false; b.textContent = labelExport();
  }
  $('#btnPdf').addEventListener('click', exportAll);
  async function printAll() {
    const b = $('#btnPrint'); b.disabled = true; b.textContent = 'Preparing…';
    const win = window.open('', '_blank'); // opened inside the tap so pop-up blockers allow it
    try {
      const reduced = st.out.paper === 'letter';
      const list = DP.buildSheets(model, st, { reduced });
      const name = 'deck-permit-' + slug() + '-' + copyTag() + '.pdf';
      const doc = await pdf(list, name, { print: true });
      if (win) { win.location.href = doc.output('bloburl'); toast('PDF opened in a new tab. Press Ctrl+P (Cmd+P) there. Set Scale to 100% / Actual size.'); }
      else { doc.save(name); toast('Pop-ups are blocked, so the PDF was saved instead. Open it and print at 100% / Actual size.'); }
    } catch (e) { console.error(e); if (win) win.close(); toast('Could not prepare the print: ' + e.message); }
    b.disabled = false; b.textContent = 'Print';
  }
  $('#btnPrint').addEventListener('click', printAll);
  $('#btnSave').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'deckplan-' + slug() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('#btnOpen').addEventListener('click', () => $('#fileOpen').click());
  $('#fileOpen').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (j.v !== 1) throw new Error('not a Deck Planner file'); st = merge(DP.defaultState(), j); fillForm(); render(); toast('Opened ' + f.name); }
    catch (err) { toast('Could not open that file: ' + err.message); }
    e.target.value = '';
  });
  $('#btnReset').addEventListener('click', () => { if (!confirm('Replace everything with the sample deck?')) return; st = DP.defaultState(); fillForm(); render(); });
  $$('.switch button').forEach((b) => b.addEventListener('click', () => { document.body.dataset.pane = b.dataset.pane; $$('.switch button').forEach((x) => x.setAttribute('aria-pressed', x === b)); }));
  document.body.dataset.pane = 'inputs';

  let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 4200); }

  window.DeckPlanApp = { get state() { return st; }, get model() { return model; }, get sheets() { return sheets; }, render, changed: () => { syncDoor(); fillForm(); render(); }, exportAll, pdf, set: (k, v) => { set(k, v); fillForm(); render(); } };
  if (IS_PREVIEW) $('#pvBadge').hidden = false;
  if (DP.outlineUI) DP.outlineUI.init();
  try { fillForm(); render(); } catch (e) { try { localStorage.setItem(KEY + '.unreadable', JSON.stringify(st)); } catch (e2) { /* ignore */ } st = DP.defaultState(); fillForm(); render(); }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return; // first install: nothing to refresh
      reloaded = true;
      try { save(); } catch (e) { /* ignore */ }
      location.reload(); // a new version took over: show it right away, no hard refresh needed
    });
    navigator.serviceWorker.register('sw.js').then((reg) => { reg.update().catch(() => {}); }).catch(() => {});
  }
})();
