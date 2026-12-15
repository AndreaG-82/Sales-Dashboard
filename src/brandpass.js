// Twincare Sales Dashboard: brand pass (15 Dec 2026, twincare-brand 2026 palette).
// One type scale and the brand palette across every page, including the styles each feature adds itself:
//  - font sizes snap to the scale 12 / 13 / 14 / 16 / 20 / 24 / 28 / 32 / 40 px (nothing below 12 px; 16 px inputs kept)
//  - Regular and Bold only (semi-bold 600 becomes Bold 700)
//  - off-palette colours become palette colours: stray reds -> 485 C / 7621 C, greens and ambers -> black, grey
//    and Cloud Dancer (statuses keep their meaning through icons, see the rules below), stray greys -> #4A4A4A / #E5E5E5
// Visit-chip brand colours are untouched (approved exception). Charts drawn in SVG attributes are untouched.
// Works on the site's stylesheets, on <style> blocks added by each page, and on inline style attributes.
(function () {
  'use strict';
  const remMap = (v) => v <= .75 ? .75 : v <= .84 ? .8125 : v <= .92 ? .875 : v <= 1.1 ? 1 : v <= 1.3 ? 1.25 : v <= 1.5 ? 1.5 : v <= 1.85 ? 1.75 : v <= 2.2 ? 2 : 2.5;
  const pxMap = (v) => v <= 12.4 ? 12 : v <= 13.4 ? 13 : (v >= 15 && v <= 17.5) ? 16 : (v >= 20 && v <= 25) ? 24 : v;
  const size = (num, unit) => { const v = parseFloat(num); if (!isFinite(v)) return null;
    if (unit === 'rem') return String(remMap(v)).replace(/^0\./, '.') + 'rem';
    if (unit === 'px') return pxMap(v) + 'px'; return null; };
  const RED7621 = '#AB2328', RED485 = '#DA291C', CANVAS = '#F0EEE9', GREY = '#4A4A4A', LINE = '#E5E5E5';
  const C = {a1150e: RED7621, a01d16: RED7621, b3241c: RED7621, d0021b: RED7621, c8102e: RED485, d52b1e: RED485,
    '1f5c2e': '#000', '1b5e20': '#000', '2f8a46': '#000', '5aa36b': '#000',
    e7f4ea: CANVAS, e6f0e8: CANVAS, eaf6ec: CANVAS, e8f5e9: CANVAS,
    d9a400: GREY, e9c96a: GREY, '6b5000': GREY, '8a6d00': GREY, '7a5b00': GREY, '7a5c00': GREY, '7a5200': GREY, '7a4b00': GREY,
    fff6dd: CANVAS, fff4c2: CANVAS, fff3cd: CANVAS, fff8e1: CANVAS, fff8e6: CANVAS, fff4e0: CANVAS, fff4d6: CANVAS,
    111: '#000', '1a1a1a': '#000', 333: '#000', '3a3a3a': '#000',
    444: GREY, 555: GREY, 666: GREY, '6b6b6b': GREY, '6e6e6e': GREY, 777: GREY,
    fafafa: CANVAS, f6f6f6: CANVAS, f7f7f7: CANVAS, f4f4f4: CANVAS, f3f3f3: CANVAS, f1f1f1: CANVAS, f0f0f0: CANVAS, f4efe6: CANVAS,
    e3e3e3: LINE, eee: LINE, efefef: LINE, ededed: LINE, ececec: LINE, e9e9e9: LINE, e7e7e7: LINE, e6e6e6: LINE, e2e2e2: LINE, ddd: LINE, d9d9d9: LINE, d6d6d6: LINE};
  const GREYTXT = new Set(['999', '9a9a9a', '8a8a8a', '888', '8c8c8c', 'aaa', 'bbb']);
  const long = (h) => h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const RGB = {}; // the same map keyed by rgb(), as the browser reports colours from stylesheets
  const toRgb = (h) => { h = long(h); return 'rgb(' + [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ') + ')'; };
  for (const k in C) RGB[toRgb(k)] = C[k];
  const GREYRGB = new Set([...GREYTXT].map(toRgb));
  const hexRe = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![0-9a-fA-F])/g;
  const rgbRe = /rgb\(\s*\d+,\s*\d+,\s*\d+\s*\)/g;
  const swap = (val, isText) => val
    .replace(hexRe, (m, h) => { h = h.toLowerCase(); return isText && GREYTXT.has(h) ? GREY : (C[h] || m); })
    .replace(rgbRe, (m) => { const k = m.replace(/\s+/g, ' ').replace(/\(\s*/, '(').replace(/,\s*/g, ', '); return isText && GREYRGB.has(k) ? GREY : (RGB[k] || m); });

  // CSS text (<style> blocks): the same rules as text
  function fixText(css) {
    return css
      .replace(/(font-size:\s*)([0-9]*\.?[0-9]+)(rem|px)\b/g, (m, p, n, u) => p + (size(n, u) || n + u))
      .replace(/font-weight:\s*600\b/g, 'font-weight:700')
      .replace(/\bfont:\s*600(\s+)([0-9.]+)px/g, (m, s, n) => 'font:700' + s + pxMap(parseFloat(n)) + 'px')
      .replace(/(^|[;{\s])color:\s*#([0-9a-fA-F]{3,6})\b/g, (m, a, h) => GREYTXT.has(h.toLowerCase()) ? a + 'color:' + GREY : m)
      .replace(hexRe, (m, h) => C[h.toLowerCase()] || m);
  }
  // one CSSStyleDeclaration (a stylesheet rule or an inline style)
  const COLOURY = /color|background|border|shadow|outline|fill|stroke|decoration/;
  function fixDecl(st) {
    if (!st || !st.length) return;
    for (let i = 0; i < st.length; i++) {
      const p = st[i], v = st.getPropertyValue(p), pr = st.getPropertyPriority(p); let n = v;
      if (p === 'font-size') { const m = v.match(/^\s*([0-9]*\.?[0-9]+)(rem|px)\s*$/); if (m) n = size(m[1], m[2]) || v; }
      else if (p === 'font-weight') { if (v.trim() === '600') n = '700'; }
      else if (COLOURY.test(p) && /#|rgb/.test(v)) n = swap(v, p === 'color');
      if (n !== v) st.setProperty(p, n, pr);
    }
  }
  function fixRules(rules) {
    if (!rules) return;
    for (const r of rules) { if (r.style) fixDecl(r.style); if (r.cssRules) fixRules(r.cssRules); }
  }
  const done = new WeakSet();
  function fixSheet(sheet) {
    if (!sheet || done.has(sheet)) return;
    const own = sheet.ownerNode;
    if (own && own.id === 'tc-brandpass-css') return;
    let rules; try { rules = sheet.cssRules; } catch (e) { return; } // other origins (CDNs) are left alone
    done.add(sheet); fixRules(rules);
  }
  function fixStyleEl(el) {
    if (el.id === 'tc-brandpass-css' || el.id === 'tc-tidy-css') return;
    const t = el.textContent, n = fixText(t);
    if (n !== t) { el.dataset.bp = '1'; el.textContent = n; }
  }
  const fixInline = (el) => { const a = el.getAttribute && el.getAttribute('style'); if (a && /font|#|rgb/.test(a)) fixDecl(el.style); }; // animation frames (transforms) are skipped
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.tagName === 'STYLE') return fixStyleEl(node);
    if (node.tagName === 'LINK') { if (node.sheet) fixSheet(node.sheet); else node.addEventListener('load', () => fixSheet(node.sheet), {once: true}); return; }
    fixInline(node);
    if (node.firstElementChild) node.querySelectorAll('[style]').forEach(fixInline);
  }
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') {
        if (m.target.tagName === 'STYLE') { if (m.target.dataset.bp !== '1' || fixText(m.target.textContent) !== m.target.textContent) fixStyleEl(m.target); continue; }
        m.addedNodes.forEach(scan);
      } else if (m.type === 'attributes') fixInline(m.target);
    }
  });
  function boot() {
    document.querySelectorAll('style').forEach(fixStyleEl);
    for (const s of document.styleSheets) fixSheet(s);
    document.querySelectorAll('link[rel="stylesheet"]').forEach(scan);
    if (document.body) document.body.querySelectorAll('[style]').forEach(fixInline);
    mo.observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['style']});
  }
  // brand rules added in this pass: statuses in palette + icon, and small type fixes
  const own = document.createElement('style'); own.id = 'tc-brandpass-css';
  own.textContent = 'body{line-height:1.45;-webkit-font-smoothing:antialiased}\n' +
    '.note,.sub{line-height:1.5}.card h2{font-size:.875rem}\n' +
    '.ci-st.ci-ok{box-shadow:inset 3px 0 0 #000}.ci-st.ci-ok::before{content:"✓ ";font-weight:700}\n' +
    '.ci-st.ci-warn{box-shadow:inset 3px 0 0 #4A4A4A}.ci-st.ci-warn::before{content:"! ";font-weight:700}\n' +
    '.ci-st.ci-bad{box-shadow:inset 3px 0 0 #AB2328}\n' +
    '.pp-bs.pp-approved::before,.pr-st-ok::before,.st-done::before{content:"✓ "}\n' +
    '.pp-bs.pp-declined{background:#DA291C}.pp-bs.pp-declined::before{content:"✕ "}\n' +
    '.pp-bs.pp-pending,.pr-st.pp-wait{border-style:dashed}\n' +
    '.st-resched::before{content:"↻ "}\n' +
    '.st-resched,.fd-decl,.agent-st.warn,.agent-badge.warn{border:1px dashed #4A4A4A}\n' +
    '.fd-decl::before{content:"▼ ";font-size:.8em}\n' +
    '.pw-sec b.t,.pw-angle,.pw-warn,.pw-claim,.pw-foot{font-size:.75rem}\n' +
    '.pw-sec b.t,.pw-foot{color:#4A4A4A}.pw-angle{background:#101820}\n' +
    '.pw-warn{color:#000;background:#F0EEE9;border:1px dashed #4A4A4A}\n' +
    'a.btn{text-decoration:none}.hd button{font-size:.8125rem}';
  (document.head || document.documentElement).appendChild(own);
  boot();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { for (const s of document.styleSheets) fixSheet(s); document.querySelectorAll('[style]').forEach(fixInline); });
  window.addEventListener('load', () => { for (const s of document.styleSheets) fixSheet(s); });
  window.TCBrandPass = {fixText, size};
})();
