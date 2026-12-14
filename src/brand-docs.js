/* Twincare Sales Dashboard: brand layer for the files the dashboard produces (twincare-brand skill, 2026 palette).
   Loaded straight after xlsx-js-style, before every page script, so it restyles each download at the moment it is written
   without changing any figures, sheets or file names.
   Excel (every workbook written through XLSX.writeFile / writeFileXLSX / write):
     - Century Gothic on every cell (cells without a style get Century Gothic 10);
     - colours mapped to the 2026 palette: black header fills -> Black 6 C #101820 (white text); stray greys -> #4A4A4A
       text, #E5E5E5 / Cloud Dancer #F0EEE9 fills; red fills behind white text -> 485 C #DA291C; red text -> 485 C;
       greens and ambers -> black / 7621 C. Other hues (each brand's own colour) are left alone (approved exception);
     - Excel's [Red] negative-number colour removed (the brand keeps under-target figures black, with the minus sign).
   PDF (jsPDF, the call-cycle download): text in Questrial (the approved open fallback for Century Gothic; one weight,
   so bold text gets a hairline outline in its own colour), colours mapped as above (done = Black 6 C, missed = 485 C, rescheduled =
   7621 C, still to come = dark grey), white pages kept for print. The font is fetched (pinned, hash-checked) the first time a
   PDF button is pressed; if it can't load, the PDF is made with the standard font. Visit squares in each brand's own
   colour are left alone. */
(() => {
  'use strict';
  // ---------- palette ----------
  const P = {red: 'F9423A', r485: 'DA291C', r7621: 'AB2328', black6: '101820', black: '000000', grey: '4A4A4A', line: 'E5E5E5', canvas: 'F0EEE9', white: 'FFFFFF'};
  const hex = (r, g, b) => [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  const rgb = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  const norm = (c) => { // 'RGB' | 'RRGGBB' | 'AARRGGBB' | '#...' -> 'RRGGBB' (or null)
    let s = String(c || '').replace(/^#/, '').toUpperCase();
    if (/^[0-9A-F]{3}$/.test(s)) s = s.split('').map((x) => x + x).join('');
    if (/^[0-9A-F]{8}$/.test(s)) s = s.slice(2);
    return /^[0-9A-F]{6}$/.test(s) ? s : null;
  };
  const PALETTE = new Set(Object.values(P).concat(['EF483F']));
  // known off-palette colours used in the dashboard's files
  const KNOWN = {D9A400: 'r7621', '2F8A46': 'black6', C8102E: 'r485', FF0000: 'r485', '00B050': 'black6', '008000': 'black6', FFC000: 'r7621', FFFF00: 'canvas', FFF6DD: 'canvas', FFE3E1: 'canvas', FDECEB: 'canvas'};
  // kind: 'text' (font colour), 'fill' (cell or shape fill), 'line' (borders and rules)
  function mapColour(h, kind) {
    if (!h) return h;
    if (KNOWN[h]) { const k = KNOWN[h]; return kind === 'text' && k === 'black6' ? P.black : kind === 'text' && k === 'canvas' ? P.black : P[k]; }
    const [r, g, b] = rgb(h), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn <= 18) { // a neutral grey
      const l = (r + g + b) / 3;
      if (kind === 'text') return l >= 250 ? P.white : l < 40 ? P.black : P.grey;
      if (kind === 'fill') return l >= 250 ? P.white : l >= 236 ? P.canvas : l >= 170 ? P.line : l >= 60 ? P.grey : P.black6;
      return l >= 250 ? P.white : l >= 170 ? P.line : l >= 60 ? P.grey : P.black;
    }
    if (kind === 'text' && h === P.black6) return P.black; // Black 6 C is never a text colour
    if (PALETTE.has(h)) return h === P.red && kind === 'text' ? P.r485 : h;
    if (r > 150 && g < 110 && b < 110 && r - g > 90) return kind === 'text' ? P.r485 : kind === 'fill' ? P.r485 : P.red; // stray reds
    return h; // any other hue: a brand's own colour, left as it is
  }

  // ---------- Excel ----------
  const FONT = 'Century Gothic';
  function styleCell(cell) {
    if (!cell || typeof cell !== 'object') return;
    if (!cell.s) { if (cell.v !== undefined && cell.v !== null && cell.v !== '') cell.s = {font: {name: FONT, sz: 10}}; return; }
    const s = cell.s = {...cell.s};
    s.font = {...(s.font || {}), name: FONT};
    let fill = null;
    if (s.fill) {
      s.fill = {...s.fill};
      for (const k of ['fgColor', 'bgColor']) {
        const c = s.fill[k] && norm(s.fill[k].rgb);
        if (c) { const m = mapColour(c, 'fill'); s.fill[k] = {...s.fill[k], rgb: m}; if (k === 'fgColor') fill = m; }
      }
    }
    if (s.font.color && norm(s.font.color.rgb)) {
      let m = mapColour(norm(s.font.color.rgb), 'text');
      if (fill && (fill === P.black6 || fill === P.r485 || fill === P.grey) && m !== P.white) m = P.white; // light text on dark fills
      s.font.color = {...s.font.color, rgb: m};
    }
    if (s.border) {
      s.border = {...s.border};
      for (const side of Object.keys(s.border)) {
        const b = s.border[side], c = b && b.color && norm(b.color.rgb);
        if (c) s.border[side] = {...b, color: {...b.color, rgb: mapColour(c, 'line')}};
      }
    }
    if (typeof s.numFmt === 'string' && /\[(Red|Green|Blue|Yellow|Magenta|Cyan|Color\s*\d+)\]/i.test(s.numFmt)) s.numFmt = s.numFmt.replace(/\[(Red|Green|Blue|Yellow|Magenta|Cyan|Color\s*\d+)\]/gi, '');
    if (typeof cell.z === 'string' && /\[(Red|Green)\]/i.test(cell.z)) cell.z = cell.z.replace(/\[(Red|Green)\]/gi, '');
  }
  function brandWorkbook(wb) {
    try {
      if (!wb || !wb.Sheets || wb.__tcBrand2026) return wb;
      for (const name of Object.keys(wb.Sheets)) {
        const ws = wb.Sheets[name];
        for (const ref of Object.keys(ws)) if (ref[0] !== '!') styleCell(ws[ref]);
      }
      Object.defineProperty(wb, '__tcBrand2026', {value: true, enumerable: false});
    } catch (e) { console.warn('Brand styling skipped:', e); }
    return wb;
  }
  function patchXlsx(X) {
    if (!X || X.__tcBrand2026) return;
    for (const fn of ['writeFile', 'writeFileXLSX', 'write', 'writeXLSX']) {
      const orig = X[fn];
      if (typeof orig === 'function') X[fn] = function (wb, ...rest) { return orig.call(this, brandWorkbook(wb), ...rest); };
    }
    try { Object.defineProperty(X, '__tcBrand2026', {value: true}); } catch (e) { /* frozen: ignore */ }
  }
  patchXlsx(window.XLSX);

  // ---------- PDF (jsPDF) ----------
  let font = null, fontLoading = null;
  // Questrial (Open Font License) from the Google Fonts repository at a pinned commit, checked against its hash
  // (the same file the client email's charts use); the site's content policy allows this one URL
  const fontUrl = 'https://cdn.jsdelivr.net/gh/google/fonts@8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/questrial/Questrial-Regular.ttf';
  const fontSri = 'sha384-hXiN8xrwU2veiUEfEeqTmwHhEctj9sEGhDE0pHbo+LgkiA5GwhYqgw8w1mY18BIA';
  function loadFont() {
    if (font) return Promise.resolve(font);
    if (!fontLoading) fontLoading = fetch(fontUrl, {integrity: fontSri, mode: 'cors', credentials: 'omit'}).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); font = btoa(s); return font; })
      .catch((e) => { console.warn('PDF font not loaded, using the standard font:', e); font = ''; return font; });
    return fontLoading;
  }
  const PDF_STATUS = {'6E6E6E': P.grey, D9A400: P.r7621, '2F8A46': P.black6, C8102E: P.r485}; // call-cycle status colours
  function pdfColour(args, kind) {
    // jsPDF colour arguments: (gray) 0-255, (r,g,b), ('#rrggbb'), or (c,m,y,k) - CMYK is left alone
    let h = null;
    if (args.length === 1 && typeof args[0] === 'number') h = hex(args[0], args[0], args[0]);
    else if (args.length === 1 && typeof args[0] === 'string') h = norm(args[0]);
    else if (args.length >= 3 && args.length < 4 && args.every((v) => typeof v === 'number')) h = hex(args[0], args[1], args[2]);
    if (!h) return args;
    let m = PDF_STATUS[h] || mapColour(h, kind);
    if (kind === 'text' && m === P.black6) m = P.black;
    return m === h ? args : rgb(m);
  }
  function patchDoc(doc) {
    if (!doc || doc.__tcBrand2026) return doc;
    const rawDraw = doc.setDrawColor, rawWidth = doc.setLineWidth;
    const wrap = (name, kind) => { const o = doc[name]; if (typeof o === 'function') doc[name] = function (...a) { return o.apply(this, pdfColour(a, kind)); }; };
    wrap('setTextColor', 'text'); wrap('setFillColor', 'fill'); wrap('setDrawColor', 'line');
    if (font) {
      try {
        doc.addFileToVFS('Questrial-Regular.ttf', font);
        doc.addFont('Questrial-Regular.ttf', 'Questrial', 'normal');
        doc.addFont('Questrial-Regular.ttf', 'Questrial', 'bold');
        const sf = doc.setFont, tx = doc.text;
        let bold = false; // Questrial has one weight: bold text gets a hairline outline in its own colour
        doc.setFont = function (name, style, weight) {
          if (/^(helvetica|arial|times|courier)$/i.test(String(name || ''))) { bold = /bold/i.test(String(style || '')); return sf.call(this, 'Questrial', bold ? 'bold' : 'normal'); }
          bold = false; return sf.call(this, name, style, weight);
        };
        doc.text = function (text, x, y, options, transform) {
          if (!bold || (options != null && typeof options !== 'object')) return tx.call(this, text, x, y, options, transform);
          const o = {...(options || {})}; if (!o.renderingMode) o.renderingMode = 'fillThenStroke';
          const lw = this.getLineWidth(), dc = this.getDrawColor();
          rawWidth.call(this, this.getFontSize() * 0.03 / this.internal.scaleFactor); rawDraw.call(this, this.getTextColor());
          try { return tx.call(this, text, x, y, o, transform); } finally { rawWidth.call(this, lw); rawDraw.call(this, dc); }
        };
        sf.call(doc, 'Questrial', 'normal');
      } catch (e) { console.warn('PDF font not applied:', e); }
    }
    try { Object.defineProperty(doc, '__tcBrand2026', {value: true}); } catch (e) { /* ignore */ }
    return doc;
  }
  function wrapJsPDF(lib) {
    if (!lib || !lib.jsPDF || lib.jsPDF.__tcBrand2026) return lib;
    const Orig = lib.jsPDF;
    const Branded = function (...a) { return patchDoc(new Orig(...a)); };
    Object.setPrototypeOf(Branded, Orig); Branded.prototype = Orig.prototype;
    Object.defineProperty(Branded, '__tcBrand2026', {value: true});
    try { lib.jsPDF = Branded; } catch (e) { return lib; }
    return lib;
  }
  // catch the PDF library when it is loaded (the page loads it on demand)
  let jspdfLib = window.jspdf;
  if (jspdfLib) wrapJsPDF(jspdfLib);
  try {
    Object.defineProperty(window, 'jspdf', {configurable: true, enumerable: true,
      get() { return wrapJsPDF(jspdfLib); }, set(v) { jspdfLib = v; }}); // the UMD bundle sets an empty object, then fills it
  } catch (e) { /* ignore */ }
  // the font is fetched when a PDF button is first pressed; the click goes ahead once it has loaded (or failed)
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button[id*="pdf" i]');
    if (!b || font !== null) return;
    e.stopPropagation(); e.preventDefault();
    loadFont().then(() => b.click());
  }, true);

  window.TCBrandDocs = {brandWorkbook, patchXlsx, mapColour, patchDoc, wrapJsPDF, loadFont, palette: P};
})();
