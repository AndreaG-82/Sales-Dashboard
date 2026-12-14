/* Twincare Sales Dashboard: refresh layer v8 (loaded last; pairs with fx.css).
   Shared frame: sliding tab indicator, page transitions, tab bar keeps its scroll position.
   Dashboard: same-page updates morph from what is on screen (KPI numbers and charts) instead of replaying the
   page entrance; on phones the filters open in a bottom sheet that can be dragged closed.
   My month: hero with a pace ring, daily needed and a working-day strip; progress bars in its tables.
   Clients: list hero with group tiles and initials; each client's dashboard gets a hero with rings and table bars.
   Call cycle: hero with a visit status bar and visit-rate ring; calendar days get a busyness bar; the page keeps its
   height while it reloads after a visit is ticked or moved, so the scroll position doesn't jump.
   Planning: hero with a goal-coverage ring; a floating save bar counts unsaved goals and notes; edited goals are
   marked; search boxes keep the cursor while a page reloads its list.
   Follow-up: hero with a status bar and an on-track ring; status tiles (mirroring the page's own chips); goal bars.
   Visit exceptions: hero with a visits status bar, coverage and visit-rate rings; bars in the By rep table.
   Motion uses springs that start from the on-screen value, so any animation can be interrupted cleanly.
   Nothing here changes data or figures. */
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app || !window.MutationObserver || !window.requestAnimationFrame) return;
  const A = () => window.TCApp;
  const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const calm = () => mq('(prefers-reduced-motion: reduce)');
  const phone = () => mq('(max-width: 700px)');
  const nf = new Intl.NumberFormat('en-ZA', {maximumFractionDigits: 0});
  const isFx = (n) => n.nodeType === 1 && /(^|\s)fx-/.test(n.className || '');

  // ---------- spring ----------
  // z = damping ratio (1 = no overshoot), r = response in seconds, v = starting velocity in "distances per second".
  // step(p) gets progress 0 → 1 (it can pass 1 slightly when z < 1). Returns a stop function.
  function run(o) {
    const w = 2 * Math.PI / (o.r || 0.4), z = o.z == null ? 1 : o.z, v = o.v || 0;
    const wd = z < 1 ? w * Math.sqrt(1 - z * z) : 0;
    const d = (t) => (z < 1 ? Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w + v) / wd) * Math.sin(wd * t)) : (1 + (w + v) * t) * Math.exp(-w * t));
    let t0 = null, id = 0, dead = false;
    const finish = () => { o.step(1); if (o.done) o.done(); };
    if (calm()) { finish(); return () => {}; }
    o.step(0);
    const f = (now) => {
      if (dead || (o.alive && !o.alive())) return;
      if (t0 == null) t0 = now;
      const t = (now - t0) / 1000 - (o.delay || 0);
      if (t < 0) { id = requestAnimationFrame(f); return; }
      const x = d(t);
      if (t > 3 || (t > 0.05 && Math.abs(x) < 5e-4 && Math.abs(d(t + 0.016) - x) < 5e-4)) return finish();
      o.step(1 - x);
      id = requestAnimationFrame(f);
    };
    id = requestAnimationFrame(f);
    return () => { dead = true; cancelAnimationFrame(id); };
  }
  const lerp = (a, b, p) => a + (b - a) * p;
  const num = (el, a) => parseFloat(el.getAttribute(a)) || 0;

  // ---------- tab indicator ----------
  function placeInd(nav, instant) {
    let ind = nav.querySelector(':scope > .fx-ind');
    if (!ind) { ind = document.createElement('span'); ind.className = 'fx-ind'; ind.setAttribute('aria-hidden', 'true'); nav.appendChild(ind); nav.classList.add('fx-ind-on'); }
    const on = nav.querySelector('button.on');
    if (!on) { ind.style.opacity = '0'; return; }
    ind.style.opacity = '1';
    const tx = on.offsetLeft, tw = on.offsetWidth;
    const set = (x, wv) => { ind._x = x; ind._w = wv; ind.style.transform = `translate3d(${x}px,0,0)`; ind.style.width = wv + 'px'; };
    if (ind._stop) ind._stop();
    ind._busy = false;
    const fx = ind._x == null ? tx : ind._x, fw = ind._w == null ? tw : ind._w;
    if (instant || (fx === tx && fw === tw)) return set(tx, tw);
    ind._busy = true;
    ind._stop = run({z: 1, r: 0.38, step: (p) => set(lerp(fx, tx, p), lerp(fw, tw, p)), alive: () => ind.isConnected, done: () => { ind._busy = false; }});
  }
  function revealTab(nav, smooth) {
    const on = nav.querySelector('button.on'); if (!on) return;
    const l = nav.scrollLeft, r = l + nav.clientWidth;
    if (on.offsetLeft < l + 8 || on.offsetLeft + on.offsetWidth > r - 8) {
      const left = Math.max(0, on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
      if (smooth && !calm() && nav.scrollTo) nav.scrollTo({left, behavior: 'smooth'}); else nav.scrollLeft = left;
    }
  }
  let navMo = null;
  function setupNav(nav, oldNav, sameTab) {
    const old = oldNav && oldNav.querySelector('.fx-ind');
    if (oldNav) nav.scrollLeft = oldNav.scrollLeft;
    const ind = document.createElement('span'); ind.className = 'fx-ind'; ind.setAttribute('aria-hidden', 'true');
    if (old && old._x != null) { ind._x = old._x; ind._w = old._w; }
    nav.appendChild(ind); nav.classList.add('fx-ind-on');
    if (sameTab && old && old._x != null) {
      // same page re-rendered: stay put (tabs added a moment later would otherwise make it wobble)
      ind.style.transform = `translate3d(${ind._x}px,0,0)`; ind.style.width = ind._w + 'px'; ind.style.opacity = '1';
      setTimeout(() => { if (ind.isConnected && !ind._busy) placeInd(nav, true); }, 90);
    } else {
      placeInd(nav, !old);
      revealTab(nav, !!old);
    }
    if (navMo) navMo.disconnect();
    navMo = new MutationObserver((rs) => {
      const moved = rs.some((r) => r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].some((n) => !isFx(n)));
      const switched = rs.some((r) => r.type === 'attributes' && r.target !== nav);
      const ind = nav.querySelector(':scope > .fx-ind');
      if (moved && !switched) { placeInd(nav, !(ind && ind._busy)); revealTab(nav, true); } // tabs added after render: snap when idle, retarget when sliding, keep the active tab in view
      else if (switched) { placeInd(nav); revealTab(nav, true); }
    });
    navMo.observe(nav, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
  }
  const tabIndex = () => { const nav = app.querySelector('nav.tabs'); return nav ? [...nav.querySelectorAll('button')].findIndex((b) => b.classList.contains('on')) : -1; };

  // ---------- page transition ----------
  function enter(main, dir) {
    main.classList.remove('fx-in-r', 'fx-in-l');
    void main.offsetWidth;
    main.classList.add(dir < 0 ? 'fx-in-l' : 'fx-in-r');
    const h = (e) => { if (e.target === main) { main.classList.remove('fx-in-r', 'fx-in-l'); main.removeEventListener('animationend', h); } };
    main.addEventListener('animationend', h);
  }

  // ---------- KPI numbers ----------
  function parseNum(s) {
    s = String(s || '').replace(/\u00a0/g, ' ').trim();
    if (/%/.test(s)) return null;
    const m = /(\d[\d ,]*(?:\.\d+)?)\s*([mk])?/.exec(s); if (!m) return null;
    let v = Number(m[1].replace(/[ ,]/g, '')); if (!isFinite(v)) return null;
    v *= m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1;
    return {v: /^-/.test(s) ? -v : v, kind: /R/.test(s) ? 'r' : 'n'};
  }
  function digitNode(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) if (/\d/.test(n.nodeValue)) return n;
    return null;
  }
  // cd: text node -> its text before the page's own count-up zeroed it (from this batch of mutations)
  const kpiTexts = (root) => { const m = new Map(); if (root) root.querySelectorAll('.kpi').forEach((k) => { const l = k.querySelector('.kl'), v = k.querySelector('.kv'); if (l && v) m.set(l.textContent, v.textContent); }); return m; };
  function morphKpis(main, old, cd) {
    main.querySelectorAll('.kpi').forEach((k) => {
      const l = k.querySelector('.kl'), v = k.querySelector('.kv'); if (!l || !v) return;
      const tn = digitNode(v); if (!tn) return;
      const finalTxt = cd.has(tn) ? cd.get(tn) : tn.nodeValue;
      const fresh = document.createTextNode(finalTxt);
      tn.parentNode.replaceChild(fresh, tn); // stops the page's own count-up from zero
      const oldTxt = old.get(l.textContent); if (oldTxt == null) return;
      const a = parseNum(oldTxt), b = parseNum(finalTxt);
      if (!a || !b || a.kind !== b.kind || a.v === b.v) return;
      const signed = /\+/.test(finalTxt) || /\+/.test(oldTxt);
      const fmt = b.kind === 'r' ? (x) => A().short(x, signed) : (x) => nf.format(Math.round(x));
      run({z: 1, r: 0.5, step: (p) => { fresh.nodeValue = p >= 1 ? finalTxt : fmt(lerp(a.v, b.v, p)); }, alive: () => fresh.isConnected});
    });
  }

  // ---------- charts ----------
  function barGeom(root) {
    const m = new Map();
    if (root) root.querySelectorAll('g[data-brand]').forEach((g) => {
      const r = g.querySelector('rect.gbar'), lb = g.querySelectorAll('text')[1]; if (!r) return;
      m.set(g.dataset.brand, {y: num(r, 'y') + (g._fxdy || 0), x: num(r, 'x'), w: num(r, 'width'), lx: lb ? num(lb, 'x') : 0, op: g.hasAttribute('opacity') ? num(g, 'opacity') : 1});
    });
    return m;
  }
  function lineGeom(root) {
    const svg = root && (root.tagName === 'svg' ? root : root.querySelector('svg'));
    const ln = svg && svg.querySelector(':scope > line:last-of-type');
    return ln ? {x1: num(ln, 'x1'), x2: num(ln, 'x2')} : null;
  }
  function morphBars(el, oldRoot) {
    const old = barGeom(oldRoot), oldLine = lineGeom(oldRoot);
    const items = [...el.querySelectorAll('g[data-brand]')].map((g) => {
      const r = g.querySelector('rect.gbar'), lb = g.querySelectorAll('text')[1];
      if (!r) return null;
      const n = {y: num(r, 'y'), x: num(r, 'x'), w: num(r, 'width'), lx: lb ? num(lb, 'x') : 0, op: g.hasAttribute('opacity') ? num(g, 'opacity') : 1};
      let o = old.get(g.dataset.brand);
      if (!o) o = {y: n.y, x: r.classList.contains('bneg') ? n.x + n.w : n.x, w: 0, lx: n.lx, op: 0}; // new bar grows from its zero line
      return {g, r, lb, n, o};
    }).filter(Boolean);
    if (!items.length) return;
    const svg = el.querySelector('svg'), ln = svg && svg.querySelector(':scope > line:last-of-type');
    const nl = ln ? {x1: num(ln, 'x1'), x2: num(ln, 'x2')} : null;
    const step = (p) => {
      for (const {g, r, lb, n, o} of items) {
        const dy = (o.y - n.y) * (1 - p);
        g._fxdy = dy;
        if (Math.abs(dy) > 0.05) g.setAttribute('transform', `translate(0 ${dy})`); else g.removeAttribute('transform');
        r.setAttribute('x', lerp(o.x, n.x, p)); r.setAttribute('width', Math.max(0, lerp(o.w, n.w, p)));
        if (lb) lb.setAttribute('x', lerp(o.lx, n.lx, p));
        g.setAttribute('opacity', Math.max(0, Math.min(1, lerp(o.op, n.op, p))));
      }
      if (ln && nl && oldLine) { ln.setAttribute('x1', lerp(oldLine.x1, nl.x1, p)); ln.setAttribute('x2', lerp(oldLine.x2, nl.x2, p)); }
    };
    run({z: 1, r: 0.45, step, alive: () => el.isConnected && !!svg && svg.isConnected, done: () => items.forEach(({g}) => { g._fxdy = 0; })});
  }
  function morphCols(el, oldRoot) {
    const cols = [...el.querySelectorAll('rect.gcol')]; if (!cols.length) return;
    const oldCols = oldRoot ? [...oldRoot.querySelectorAll('rect.gcol')] : [];
    const same = oldCols.length === cols.length;
    const items = cols.map((r, i) => {
      const n = {y: num(r, 'y'), h: num(r, 'height')};
      const o = same ? {y: num(oldCols[i], 'y'), h: num(oldCols[i], 'height')} : {y: r.classList.contains('cneg') ? n.y : n.y + n.h, h: 0};
      return {r, n, o, delay: same ? 0 : i * 0.035};
    });
    const svg = el.querySelector('svg');
    const axis = svg ? [...svg.querySelectorAll(':scope > line, :scope > text')] : [];
    const step = (p) => {
      for (const {r, n, o, delay} of items) {
        const q = delay ? Math.max(0, Math.min(1.2, (p - delay) / (1 - delay))) : p;
        r.setAttribute('y', lerp(o.y, n.y, q)); r.setAttribute('height', Math.max(0, lerp(o.h, n.h, q)));
      }
      for (const a of axis) a.style.opacity = String(Math.min(1, 0.25 + p));
      if (el._fxLine) el._fxLine();
    };
    run({z: 1, r: same ? 0.45 : 0.6, step, alive: () => el.isConnected && !!svg && svg.isConnected, done: () => axis.forEach((a) => { a.style.opacity = ''; })});
  }
  function morphChart(el, oldRoot) {
    if (!el) return;
    if (el.querySelector('rect.gbar')) morphBars(el, oldRoot);
    else if (el.querySelector('rect.gcol')) morphCols(el, oldRoot);
  }

  // ---------- Dashboard: hero panel, rings, trend line, table bars, scroll reveal ----------
  const NS = 'http://www.w3.org/2000/svg', CIRC = 2 * Math.PI * 52;
  // copy of an element with the text it will finally show (the page's count-up may have zeroed it a moment ago)
  function finalClone(el, cd) {
    const c = el.cloneNode(true);
    const a = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), b = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let x, y;
    while ((x = a.nextNode()) && (y = b.nextNode())) if (cd.has(x)) y.nodeValue = cd.get(x);
    return c;
  }
  const pctOf = (s, word) => { const m = new RegExp('([+-]?\\d+(?:\\.\\d+)?)%\\s*' + word).exec(s || ''); return m ? parseFloat(m[1]) / 100 : null; };
  function parseAny(s) {
    s = String(s || '').replace(/\u00a0/g, ' ').trim();
    if (/%/.test(s)) { const m = /([+-]?\d+(?:\.\d+)?)\s*%/.exec(s); return m ? {v: parseFloat(m[1]), kind: 'p'} : null; }
    return parseNum(s);
  }
  // counts an element's single text from one value to another, keeping the dashboard's own number formats
  function tweenText(el, fromTxt, delay) {
    const node = el.childNodes.length === 1 && el.firstChild.nodeType === 3 ? el.firstChild : null; if (!node) return;
    const toTxt = node.nodeValue, b = parseAny(toTxt); if (!b) return;
    const a = fromTxt == null ? {v: 0, kind: b.kind} : parseAny(fromTxt);
    if (!a || a.kind !== b.kind || a.v === b.v) return;
    const signed = /\+/.test(toTxt) || /\+/.test(fromTxt || '');
    const fmt = b.kind === 'r' ? (x) => A().short(x, signed) : b.kind === 'p' ? (x) => (signed && x > 0 ? '+' : '') + x.toFixed(1) + '%' : (x) => nf.format(Math.round(x));
    run({z: 1, r: 0.6, delay, step: (p) => { node.nodeValue = p >= 1 ? toTxt : fmt(lerp(a.v, b.v, p)); }, alive: () => node.isConnected});
  }
  function ringSvg(mark, bad) {
    let tick = '';
    if (mark != null) {
      const a = (mark * 360 - 90) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      tick = `<line class="fx-tick" x1="${60 + 41 * c}" y1="${60 + 41 * s}" x2="${60 + 63 * c}" y2="${60 + 63 * s}"/>`;
    }
    return `<svg viewBox="-4 -4 128 128" aria-hidden="true"><circle class="fx-track" cx="60" cy="60" r="52"/><circle class="fx-arc${bad ? ' bad' : ''}" cx="60" cy="60" r="52" transform="rotate(-90 60 60)" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}"/>${tick}</svg>`;
  }
  function buildHero(main, cd, oldMain, entering) {
    const kpis = main.querySelector(':scope > .kpis'); if (!kpis) return;
    const ks = [...kpis.children].filter((k) => k.classList.contains('kpi')); if (ks.length < 4) return;
    const esc = A().esc;
    const get = (i) => { const c = finalClone(ks[i], cd); return {k: c.querySelector('.kl').textContent, v: c.querySelector('.kv').textContent.trim(), s: c.querySelector('.ks').innerHTML, st: c.querySelector('.ks').textContent}; };
    const P = get(0), D = get(1), T = get(2), F = get(3);
    const sec = main.querySelector(':scope > section:first-child'), take = sec && sec.querySelector('.take');
    const ach = pctOf(T.st, 'achieved'), tg = pctOf(T.st, 'time gone'), fvt = pctOf(F.st, 'of target');
    const ring = (key, K, p, mark, bad, word) => `<div class="fx-ring" data-r="${key}" data-p="${p == null ? '' : p}">
      <div class="fx-rw">${ringSvg(mark, bad)}<div class="fx-rc"><b data-n="${key}">${p == null ? '–' : (p * 100).toFixed(1) + '%'}</b><span>${word}</span></div></div>
      <div class="fx-rl">${esc(K.k)}<strong data-n="${key}v">${esc(K.v)}</strong><small>${K.s}</small></div></div>`;
    const h = document.createElement('section');
    h.className = 'fx-hero';
    h.innerHTML = `<div class="fx-hl"><div class="fx-hk">${esc(P.k)}</div><div class="fx-hbig" data-n="p">${esc(P.v)}</div><div class="fx-hsub">${P.s}</div>
      <div class="fx-hchg"><span class="fx-pill${/^-/.test(D.v) ? ' neg' : ''}" data-n="d">${esc(D.v)}</span><span>${esc(D.k)} · ${D.s}</span></div>
      ${take ? `<p class="fx-htake">${take.innerHTML}</p>` : ''}</div>
      <div class="fx-hr">${ring('t', T, ach, tg, ach != null && tg != null && ach < tg, 'achieved')}${ring('f', F, fvt, null, fvt != null && fvt < 1, 'of target')}</div>`;
    if (sec) sec.after(h); else main.prepend(h);
    if (take) take.classList.add('fx-hid');
    ks.slice(0, 4).forEach((k) => k.classList.add('fx-hid'));
    kpis.classList.add('fx-k3');
    const old = oldMain && oldMain.querySelector('.fx-hero');
    h.querySelectorAll('[data-n]').forEach((el) => {
      const o = old && old.querySelector(`[data-n="${el.dataset.n}"]`);
      if (o) tweenText(el, o.textContent, 0); else if (entering) tweenText(el, null, 0.2);
    });
    h.querySelectorAll('.fx-ring').forEach((rg) => {
      if (rg.dataset.p === '') return;
      const p = +rg.dataset.p, arc = rg.querySelector('.fx-arc');
      const set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
      const o = old && old.querySelector(`.fx-ring[data-r="${rg.dataset.r}"]`);
      const from = o ? (o._p != null ? o._p : (o.dataset.p === '' ? 0 : +o.dataset.p)) : 0;
      if (!o && !entering) return set(p);
      run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, p, q)), alive: () => arc.isConnected});
    });
  }
  // red trend line across this year's month columns; draw = animate it in
  function monthLine(el, draw) {
    const svg = el && el.querySelector('svg'); if (!svg || svg.querySelector('.fx-line')) return;
    const cy = [...svg.querySelectorAll('g')].map((g) => g.querySelectorAll('rect.gcol')[1]).filter(Boolean);
    if (cy.length < 2) return;
    const path = document.createElementNS(NS, 'path'); path.setAttribute('class', 'fx-line');
    const dots = cy.map(() => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('class', 'fx-dot'); c.setAttribute('r', '3.5'); return c; });
    svg.appendChild(path); dots.forEach((c) => svg.appendChild(c));
    const upd = () => {
      const pts = cy.map((r) => [num(r, 'x') + num(r, 'width') / 2, r.classList.contains('cneg') ? num(r, 'y') + num(r, 'height') : num(r, 'y')]);
      path.setAttribute('d', 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L'));
      pts.forEach((p, i) => { dots[i].setAttribute('cx', p[0]); dots[i].setAttribute('cy', p[1]); });
    };
    upd(); el._fxLine = upd;
    const lg = el.querySelector('.legend'), sp = lg && lg.children[1];
    if (lg && sp && !lg.querySelector('.fx-lg')) lg.insertAdjacentHTML('beforeend', `<span class="fx-lg"><i></i>${A().esc(sp.textContent.trim())} trend</span>`);
    if (draw && !calm()) {
      const len = path.getTotalLength ? path.getTotalLength() : 0;
      if (len) {
        path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
        path.getBoundingClientRect();
        path.style.transition = 'stroke-dashoffset 1.2s cubic-bezier(.22,1,.36,1) .6s';
        requestAnimationFrame(() => { path.style.strokeDashoffset = '0'; });
      }
      dots.forEach((c, i) => { c.style.animation = `fx-dot .35s cubic-bezier(.22,1,.36,1) ${0.65 + i * 0.09}s both`; });
    }
  }
  // mini progress bars under "Achieved" and "Fcst vs target" in the brand scorecard
  function tableBars(main) {
    const t = main.querySelector('#tb-brand'); if (!t) return;
    const heads = [...t.querySelectorAll('thead th')];
    const ia = heads.findIndex((h) => h.dataset.s === 'achieved'), ifc = heads.findIndex((h) => h.dataset.s === 'fc_vs_target');
    const hero = main.querySelector('.fx-ring[data-r="t"] small'), tg = hero ? pctOf(hero.textContent, 'time gone') : null;
    [...t.querySelectorAll('tbody tr')].forEach((tr, ri) => {
      [[ia, tg], [ifc, 1]].forEach(([ix, mark]) => {
        const td = tr.children[ix]; if (ix < 0 || !td) return;
        const v = parseFloat(td.textContent); if (!isFinite(v)) return;
        td.insertAdjacentHTML('beforeend', `<span class="fx-mb${td.classList.contains('neg') ? ' bad' : ''}"><i style="--w:${Math.max(0, Math.min(1, v / 100))};animation-delay:${Math.min(ri, 20) * 30}ms"></i>${mark != null && mark < 1 ? `<b style="left:${(mark * 100).toFixed(1)}%"></b>` : ''}</span>`);
      });
    });
  }
  // cards below the fold rise into view as you scroll (first visit to the page only)
  function reveal(main) {
    if (calm() || !('IntersectionObserver' in window)) return;
    const els = [...main.querySelectorAll(':scope > .card, :scope > section.card, :scope > .grid > .card, :scope > footer')];
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('fx-rev'); io.unobserve(e.target); } }), {rootMargin: '0px 0px -6% 0px'});
    const vh = window.innerHeight;
    els.forEach((el) => {
      if (el.getBoundingClientRect().top < vh * 0.9) return;
      const sib = el.parentElement.classList.contains('grid') ? [...el.parentElement.children].indexOf(el) : 0;
      el.style.transitionDelay = sib * 90 + 'ms';
      el.classList.add('fx-pre'); io.observe(el);
    });
  }
  function decorateDash(main, oldMain, cd, entering) {
    try {
      buildHero(main, cd, oldMain, entering);
      tableBars(main);
      monthLine(document.getElementById('c-mon'), entering);
      if (entering) reveal(main);
    } catch (e) { /* decoration must never break the dashboard */ }
  }

  // ---------- My month: hero with pace ring, daily needed and a working-day strip; table bars ----------
  // Every figure is copied from the page's own KPI cards; the strip uses the page's own working-day rules (TCPlan2)
  // and is only drawn when its counts agree with TCPlan2.monthDays.
  let mmPrev = null;
  function kpiBy(main, cd) {
    const m = new Map();
    main.querySelectorAll(':scope > .kpis > .kpi').forEach((k) => {
      const c = finalClone(k, cd), l = c.querySelector('.kl'), v = c.querySelector('.kv'), s2 = c.querySelector('.ks');
      if (l && v) m.set(l.textContent.trim(), {el: k, v: v.textContent.trim(), s: s2 ? s2.innerHTML : '', st: s2 ? s2.textContent.trim() : ''});
    });
    return m;
  }
  function workStrip(key) {
    const P = window.TCPlan2, S = A().S; if (!P || !key || !/^\d{4}-\d{2}$/.test(key)) return null;
    const [y, m] = key.split('-').map(Number), last = new Date(y, m, 0).getDate(), hol = P.holidays(y), ex = P.extraHolidays();
    const asAt = S.settings.as_at || '', ak = asAt.slice(0, 7), ad = Number(asAt.slice(8)) || 0;
    const now = new Date(), tk = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'), td = now.getDate();
    const days = [];
    for (let d = 1; d <= last; d++) {
      const dt = new Date(y, m - 1, d), s3 = key + '-' + String(d).padStart(2, '0');
      if (dt.getDay() === 0 || dt.getDay() === 6 || hol.has(s3) || ex.has(s3)) continue;
      days.push({d, done: key < ak || (key === ak && d <= ad), today: key === tk && d === td, label: dt.toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'})});
    }
    const md = P.monthDays(key);
    if (days.length !== md.tot || days.filter((x) => x.done).length !== md.done) return null; // must agree with the page's own count
    return {days, md};
  }
  function buildMonthHero(main, K, prev, entering) {
    const T = K.get('Target'), Ac = K.get('Actual'), E = K.get('Expected by now'), D = K.get('Daily needed');
    if (!T || !Ac || !E || !D) return null;
    const {esc, ymLabel, S} = A(), key = S.mmonth;
    const pm = /([+-]?\d+(?:\.\d+)?)%\s*of target/.exec(Ac.st), p = pm ? parseFloat(pm[1]) / 100 : null;
    const sw = workStrip(key), pace = sw && sw.md.tot ? sw.md.done / sw.md.tot : null;
    const hasPace = E.v !== '–' && /vs pace/.test(E.st);
    const h = document.createElement('section');
    h.className = 'fx-hero fx-mh';
    const strip = sw ? `<div class="fx-strip" role="img" aria-label="${sw.md.tot} working days; sales data in for ${sw.md.done}; ${sw.md.left} left from today">
        <div class="fx-days">${sw.days.map((x, i) => `<i class="${x.done ? 'd' : ''}${x.today ? ' t' : ''}" title="${esc(x.label)}${x.today ? ' (today)' : ''}" style="animation-delay:${(0.35 + i * 0.03).toFixed(2)}s"></i>`).join('')}</div>
        <div class="fx-sl"><span><i class="d"></i>Sales data in · ${sw.md.done} of ${sw.md.tot} working days</span>${sw.days.some((x) => x.today) ? '<span><i class="t"></i>Today</span>' : ''}<span>${sw.md.left} working day${sw.md.left === 1 ? '' : 's'} left from today</span></div></div>` : '';
    h.innerHTML = `<div class="fx-hl">
        <div class="fx-hk">Actual · ${esc(ymLabel(key))}</div>
        <div class="fx-hbig" data-n="a">${esc(Ac.v)}</div>
        <div class="fx-hsub">Target <b data-n="t">${esc(T.v)}</b></div><div class="fx-hsub2">${T.s}</div>
        <div class="fx-hchg">${hasPace ? `<span class="fx-pill${/class="neg"/.test(E.s) ? ' neg' : ''}">${esc(E.st.replace(/\s*vs pace\s*$/, ''))}</span><span>vs pace · expected by now <b data-n="e">${esc(E.v)}</b></span>` : `<span>${esc(E.st)}</span>`}</div>
        ${strip}</div>
      <div class="fx-hr"><div class="fx-ring" data-r="m" data-p="${p == null ? '' : p}"><div class="fx-rw">${ringSvg(p != null && pace != null && pace > 0 && pace < 1 ? pace : null, p != null && pace != null && p < pace)}<div class="fx-rc"><b>${pm ? esc(pm[1]) + '%' : '–'}</b><span>of target</span></div></div></div>
        <div class="fx-daily"><div class="fx-hk">Daily needed</div><div class="fx-dn" data-n="dn">${esc(D.v)}</div><div class="fx-hsub">${D.s}</div>${pace != null && pace > 0 && pace < 1 ? '<div class="fx-hsub2">Red tick on the ring = where you should be by now</div>' : ''}</div></div>`;
    const sec = main.querySelector(':scope > section:first-child');
    if (sec) sec.after(h); else main.prepend(h);
    [T, Ac, E, D].forEach((x) => x.el.classList.add('fx-hid'));
    main.querySelector(':scope > .kpis').classList.add('fx-k2');
    const meter = main.querySelector(':scope > .meter'); if (meter) meter.classList.add('fx-hid');
    const snap = {n: new Map(), p};
    h.querySelectorAll('[data-n]').forEach((el) => {
      snap.n.set(el.dataset.n, el.textContent);
      const from = prev && prev.hero ? prev.hero.n.get(el.dataset.n) : null;
      if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
    });
    const rg = h.querySelector('.fx-ring');
    if (p != null) {
      const arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
      const from = prev && prev.hero && prev.hero.p != null ? prev.hero.p : entering ? 0 : null;
      if (from == null) set(p); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, p, q)), alive: () => arc.isConnected});
    }
    return {snap, pace};
  }
  const firstNum = (td) => parseNum(td && td.firstChild ? td.firstChild.textContent : '');
  function monthTableBars(main, pace) {
    main.querySelectorAll(':scope > .grid > .card').forEach((card) => {
      const title = ((card.querySelector('h2') || {}).textContent || '').trim(), t = card.querySelector('table.t'); if (!t) return;
      const heads = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim());
      const ia = heads.indexOf('Actual'), it = heads.indexOf(/^By brand/.test(title) ? 'Target' : 'Goal'); if (ia < 0 || it < 0) return;
      [...t.querySelectorAll('tbody tr')].forEach((tr, ri) => {
        const ta = tr.children[ia], a = firstNum(ta), g = firstNum(tr.children[it]);
        if (!ta || !a || !g || !(g.v > 0)) return;
        const f = a.v / g.v;
        ta.insertAdjacentHTML('beforeend', `<span class="fx-mb${pace != null && f < pace ? ' bad' : ''}"><i style="--w:${Math.max(0, Math.min(1, f))};animation-delay:${Math.min(ri, 20) * 30}ms"></i>${pace != null && pace > 0 && pace < 1 ? `<b style="left:${(pace * 100).toFixed(1)}%"></b>` : ''}</span>`);
      });
    });
  }
  function decorateMonth(main, cd, entering) {
    try {
      const prev = entering ? null : mmPrev;
      const K = kpiBy(main, cd);
      const r = buildMonthHero(main, K, prev, entering);
      if (!entering && prev) morphKpis(main, prev.kpis, cd);
      monthTableBars(main, r ? r.pace : null);
      if (entering) reveal(main);
      mmPrev = {kpis: new Map([...K].map(([l, x]) => [l, x.v])), hero: r ? r.snap : null};
    } catch (e) { /* decoration must never break the page */ }
  }

  // ---------- Clients: list hero with group tiles; a client's dashboard hero with rings ----------
  // Tiles mirror the page's own group buttons (kept in the page, hidden, and still doing the filtering).
  // Initials are drawn from a data attribute, so client names in the page are untouched.
  let cPrev = null;
  const initials = (s) => (String(s || '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter((w) => w && !/^(the|and|of|pty|ltd|cc)$/i.test(w)).slice(0, 2).map((w) => w[0]).join('') || '?').toUpperCase();
  function fillTiles(main, count) {
    const h = main.querySelector(':scope > .fx-lh'), lf = main.querySelector('#lfil'); if (!h || !lf) return;
    const tiles = h.querySelector('.fx-tiles'), esc = A().esc;
    const btns = [...lf.querySelectorAll('[data-lf]')];
    const data = btns.map((b) => ({k: b.dataset.lf, n: (b.querySelector('b') || {}).textContent || '', label: (b.firstChild ? b.firstChild.textContent : '').trim(), on: b.classList.contains('on')}));
    let ts = [...tiles.querySelectorAll('.fx-tile')];
    if (ts.length !== data.length || ts.some((t, i) => t.dataset.flf !== data[i].k)) {
      tiles.innerHTML = data.map((d) => `<button type="button" class="fx-tile" data-flf="${esc(d.k)}"><b>${esc(d.n)}</b><span>${esc(d.label)}</span></button>`).join('');
      ts = [...tiles.querySelectorAll('.fx-tile')];
      ts.forEach((t) => t.addEventListener('click', (e) => { e.stopPropagation(); const b = [...lf.querySelectorAll('[data-lf]')].find((x) => x.dataset.lf === t.dataset.flf); if (b) b.click(); }));
      if (count) ts.forEach((t, i) => tweenText(t.querySelector('b'), null, 0.15 + i * 0.05));
    }
    ts.forEach((t, i) => {
      const b = t.querySelector('b'); if (!count && b.textContent !== data[i].n) b.textContent = data[i].n;
      t.querySelector('span').textContent = data[i].label;
      t.classList.toggle('on', data[i].on); t.setAttribute('aria-pressed', String(data[i].on));
    });
  }
  function decorateList(main, entering) {
    try {
      const lf = main.querySelector('#lfil'); if (!lf || main.querySelector(':scope > .fx-lh')) return false;
      const {S, esc} = A();
      const scope = [S.f.brand || 'All my brands', S.f.rep, S.f.ctype].filter(Boolean).join(' · ');
      const h = document.createElement('section');
      h.className = 'fx-hero fx-lh';
      h.innerHTML = `<div class="fx-hl"><div class="fx-hk">Clients · ${esc(scope)}</div><div class="fx-lt">Find a client</div><div class="fx-hsub">Tap a group to filter the list, or search below. Tap a client to open their dashboard.</div></div><div class="fx-tiles" role="group" aria-label="Show clients"></div>`;
      const sec = main.querySelector(':scope > section:first-child');
      if (sec) sec.after(h); else main.prepend(h);
      fillTiles(main, entering);
      lf.classList.add('fx-hid');
      decorateRows(main);
      return true;
    } catch (e) { return false; /* decoration must never break the page */ }
  }
  function decorateRows(main) {
    main.querySelectorAll('#lbody td.l:first-child > b').forEach((b) => { if (!b.dataset.ini) b.dataset.ini = initials(b.textContent); });
  }
  function clientTableBars(main) {
    main.querySelectorAll(':scope > section.card').forEach((card) => {
      const t = card.querySelector('table.t'); if (!t || !/^Brands for this client/.test(((card.querySelector('h2') || {}).textContent || '').trim())) return;
      const ix = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim()).indexOf('Fcst vs target'); if (ix < 0) return;
      [...t.querySelectorAll('tbody tr')].forEach((tr, ri) => {
        const td = tr.children[ix]; if (!td) return;
        const v = parseFloat(td.textContent); if (!isFinite(v)) return;
        td.insertAdjacentHTML('beforeend', `<span class="fx-mb${td.classList.contains('neg') ? ' bad' : ''}"><i style="--w:${Math.max(0, Math.min(1, v / 100))};animation-delay:${Math.min(ri, 20) * 30}ms"></i></span>`);
      });
    });
  }
  function decorateClient(main, cd, entering, oldNodes) {
    try {
      const {S, esc} = A(), acc = S.client;
      const prev = !entering && cPrev && cPrev.acc === acc ? cPrev : null;
      const K = kpiBy(main, cd), find = (re) => { const e = [...K].find(([l]) => re.test(l)); return e ? {k: e[0], ...e[1]} : null; };
      const P = find(/^Purchases /), D = find(/^Change on /), T = find(/^Target /), G = find(/^Goal /);
      const nm = main.querySelector('.cl-name'); if (nm) nm.dataset.ini = initials(nm.textContent);
      if (P && D && T && G) {
        const ach = pctOf(T.st, 'achieved'), tg = pctOf(T.st, 'time gone'), gm = /([+-]?\d+(?:\.\d+)?)%\s*achieved/.exec(G.st), gp = gm ? parseFloat(gm[1]) / 100 : null;
        const ring = (key, K2, p, mark, bad, word) => `<div class="fx-ring" data-r="${key}" data-p="${p == null ? '' : p}">
          <div class="fx-rw">${ringSvg(mark, bad)}<div class="fx-rc"><b data-n="${key}">${p == null ? '–' : (p * 100).toFixed(1) + '%'}</b><span>${word}</span></div></div>
          <div class="fx-rl">${esc(K2.k)}<strong data-n="${key}v">${esc(K2.v)}</strong><small>${K2.s}</small></div></div>`;
        const h = document.createElement('section');
        h.className = 'fx-hero fx-ch';
        h.innerHTML = `<div class="fx-hl"><div class="fx-hk">${esc(P.k)}</div><div class="fx-hbig" data-n="p">${esc(P.v)}</div><div class="fx-hsub">${P.s}</div>
          <div class="fx-hchg"><span class="fx-pill${/^-/.test(D.v) ? ' neg' : ''}" data-n="d">${esc(D.v)}</span><span>${esc(D.k)} · ${D.s}</span></div></div>
          <div class="fx-hr">${ring('t', T, ach, tg, ach != null && tg != null && ach < tg, 'achieved')}${ring('g', G, gp, null, gp != null && gp < 1, 'of goal')}</div>`;
        main.querySelector(':scope > .cl-head').after(h);
        [P, D, T, G].forEach((x) => x.el.classList.add('fx-hid'));
        main.querySelector(':scope > .kpis').classList.add('fx-k2');
        const snap = {n: new Map(), p: new Map()};
        h.querySelectorAll('[data-n]').forEach((el) => {
          snap.n.set(el.dataset.n, el.textContent);
          const from = prev ? prev.hero.n.get(el.dataset.n) : null;
          if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
        });
        h.querySelectorAll('.fx-ring').forEach((rg) => {
          if (rg.dataset.p === '') return;
          const p = +rg.dataset.p, arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
          snap.p.set(rg.dataset.r, p);
          const from = prev && prev.hero.p.has(rg.dataset.r) ? prev.hero.p.get(rg.dataset.r) : entering ? 0 : null;
          if (from == null) set(p); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, p, q)), alive: () => arc.isConnected});
        });
        if (prev) morphKpis(main, prev.kpis, cd);
        cPrev = {acc, kpis: new Map([...K].map(([l, x]) => [l, x.v])), hero: snap};
      }
      clientTableBars(main);
      if (!entering) {
        let old = null; for (const n of oldNodes) { if (n.nodeType === 1) { const c = n.id === 'c-cl' ? n : n.querySelector && n.querySelector('#c-cl'); if (c) { old = c; break; } } }
        morphChart(document.getElementById('c-cl'), old);
      } else reveal(main);
    } catch (e) { /* decoration must never break the page */ }
  }

  // ---------- Call cycle: hero with status bar and visit-rate ring; calendar busyness bars ----------
  // Counts come from the page's own KPI cards; "still to come" = planned less visited, missed and rescheduled
  // (the four statuses cover every visit). Day bars use each day's own visit count badge.
  let cyPrev = null;
  const todayIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function decorateCycle(main, cd, entering) {
    try {
      const {esc} = A(), K = kpiBy(main, cd);
      const P = K.get('Visits planned'), Vd = K.get('Visited'), M = K.get('Missed'), R = K.get('Rescheduled');
      const sel = main.querySelector('#ccm');
      if (P && Vd && M && R) {
        const prev = entering ? null : cyPrev;
        const n = (x) => { const q = parseNum(x.v); return q ? q.v : 0; };
        const tot = n(P), done = n(Vd), missed = n(M), res = n(R), plan = Math.max(0, tot - done - missed - res);
        const vm = /(\d+(?:\.\d+)?)%\s*of visits due/.exec(Vd.st), vp = vm ? parseFloat(vm[1]) / 100 : null;
        const monthTxt = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.replace(/\s*\(this month\)\s*$/, '') : '';
        const seg = (cls, v, label) => `<i class="s-${cls}" style="width:${tot ? (v / tot * 100).toFixed(2) : 0}%" title="${label}: ${nf.format(v)}"></i>`;
        const h = document.createElement('section');
        h.className = 'fx-hero fx-cyh';
        h.innerHTML = `<div class="fx-hl"><div class="fx-hk">Call cycle · ${esc(monthTxt)}</div><div class="fx-hbig" data-n="p">${esc(P.v)}</div><div class="fx-hsub">Visits planned · ${P.s}</div>
          <div class="fx-sbar" role="img" aria-label="${done} visited, ${missed} missed, ${res} rescheduled, ${plan} still to come">${seg('done', done, 'Visited')}${seg('missed', missed, 'Missed')}${seg('resched', res, 'Rescheduled')}${seg('plan', plan, 'Still to come')}</div>
          <div class="fx-sleg"><span><i class="s-done"></i>Visited <b data-n="d">${esc(Vd.v)}</b></span><span><i class="s-missed"></i>Missed <b data-n="m">${esc(M.v)}</b></span><span><i class="s-resched"></i>Rescheduled <b data-n="r">${esc(R.v)}</b></span><span><i class="s-plan"></i>Still to come <b data-n="s">${nf.format(plan)}</b></span></div></div>
          <div class="fx-hr"><div class="fx-ring" data-r="v" data-p="${vp == null ? '' : vp}"><div class="fx-rw">${ringSvg(null, vp != null && vp < 0.8)}<div class="fx-rc"><b>${vm ? esc(vm[1]) + '%' : '–'}</b><span>visit rate</span></div></div></div>
            <div class="fx-daily"><div class="fx-hk">Missed</div><div class="fx-dn${missed ? ' neg' : ''}" data-n="mm">${esc(M.v)}</div><div class="fx-hsub">${M.s}</div><div class="fx-hsub2">Visit rate = visited ÷ visits due so far (${esc(Vd.st)})</div></div></div>`;
        const sec = main.querySelector(':scope > section:first-child');
        if (sec) sec.after(h); else main.prepend(h);
        [P, Vd, M, R].forEach((x) => x.el.classList.add('fx-hid'));
        main.querySelector(':scope > .kpis').classList.add('fx-k2');
        const snap = {n: new Map(), p: vp};
        h.querySelectorAll('[data-n]').forEach((el) => {
          snap.n.set(el.dataset.n, el.textContent);
          const from = prev ? prev.n.get(el.dataset.n) : null;
          if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
        });
        if (vp != null) {
          const rg = h.querySelector('.fx-ring'), arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
          const from = prev && prev.p != null ? prev.p : entering ? 0 : null;
          if (from == null) set(vp); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, vp, q)), alive: () => arc.isConnected});
        }
        cyPrev = snap;
      }
      // calendar: past days, busyness bar per day, ripple-in on first visit
      const month = sel ? sel.value : '', t = todayIso();
      const days = [...main.querySelectorAll('.cc-grid .cc-day:not(.cc-out)')];
      const counts = days.map((d) => { const i = d.querySelector('.cc-dh i'); return i ? parseInt(i.textContent, 10) || 0 : 0; });
      const max = Math.max(1, ...counts);
      days.forEach((d, i) => {
        const b = d.querySelector('.cc-dh b'), s3 = month && b ? month + '-' + String(b.textContent.trim()).padStart(2, '0') : '';
        if (s3) d.dataset.fxd = s3;
        if (s3 && s3 < t && !d.classList.contains('cc-off')) d.classList.add('fx-past');
        if (counts[i]) d.insertAdjacentHTML('afterbegin', `<span class="fx-heat" style="--h:${(counts[i] / max).toFixed(3)}" aria-hidden="true"></span>`);
        if (entering) d.style.animationDelay = Math.min(i, 30) * 22 + 'ms';
      });
      if (entering) reveal(main);
    } catch (e) { /* decoration must never break the page */ }
  }

  // ---------- Planning: hero with goal coverage, floating save bar for unsaved changes ----------
  // Figures come from the page's own KPI cards; coverage = clients with a goal ÷ clients (both counts as shown).
  // The save bar only counts and presses the page's own Save button; saving itself is unchanged.
  let plPrev = null;
  const intOf = (t) => Number(String(t).replace(/[^\d]/g, ''));
  const rawGoal = (v) => String(v || '').replace(/[\sR,]/gi, '');
  function planDirty(main) {
    let goals = 0;
    main.querySelectorAll('input.pg').forEach((i) => {
      const changed = rawGoal(i.value) !== rawGoal(i.dataset.old);
      i.classList.toggle('fx-dirty', changed); if (changed) goals++;
    });
    const notes = [...main.querySelectorAll('input.pn')].filter((i) => i.value.trim()).length;
    const bar = main.querySelector(':scope > .fx-savebar'); if (!bar) return;
    const n = goals + notes;
    bar.querySelector('.fx-sbt').innerHTML = n ? `<b>${goals}</b> unsaved goal change${goals === 1 ? '' : 's'}${notes ? ` · <b>${notes}</b> note${notes === 1 ? '' : 's'}` : ''}` : 'No unsaved changes';
    bar.classList.toggle('on', n > 0);
    bar.dataset.n = String(n);
  }
  function decoratePlanning(main, cd, entering) {
    try {
      const {esc} = A(), K = kpiBy(main, cd);
      const G = K.get('Goals set'), Sg = K.get('Suggested total'), L = [...K].find(([l]) => l !== 'Goals set' && l !== 'Suggested total');
      const sel = main.querySelector('#pm2');
      if (G && Sg && L) {
        const prev = entering ? null : plPrev;
        const cm = /([\d\s\u00a0,]+)\s+of\s+([\d\s\u00a0,]+)\s+clients/.exec(G.st), a = cm ? intOf(cm[1]) : null, b = cm ? intOf(cm[2]) : null;
        const cov = a != null && b ? a / b : null;
        const monthTxt = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.replace(/\s*\(this month\)\s*$/, '') : '';
        const h = document.createElement('section');
        h.className = 'fx-hero fx-plh';
        h.innerHTML = `<div class="fx-hl"><div class="fx-hk">Planning · ${esc(monthTxt)}</div><div class="fx-hbig" data-n="g">${esc(G.v)}</div><div class="fx-hsub">Goals set · ${G.s}</div>
          <div class="fx-pstats"><div><span>${esc(L[0])}</span><b data-n="l">${esc(L[1].v)}</b><small>${L[1].s}</small></div><div><span>Suggested total</span><b data-n="s">${esc(Sg.v)}</b><small>${Sg.s}</small></div></div></div>
          <div class="fx-hr"><div class="fx-ring" data-r="c" data-p="${cov == null ? '' : cov}"><div class="fx-rw">${ringSvg(null, false)}<div class="fx-rc"><b>${cov == null ? '–' : Math.round(cov * 100) + '%'}</b><span>with a goal</span></div></div></div>
            <div class="fx-daily"><div class="fx-hk">Clients with a goal</div><div class="fx-dn">${a == null ? '–' : `${nf.format(a)} <small>of ${nf.format(b)}</small>`}</div><div class="fx-hsub2">Goals are set per brand; type them below and save once for everything.</div></div></div>`;
        const sec = main.querySelector(':scope > section:first-child');
        if (sec) sec.after(h); else main.prepend(h);
        main.querySelector(':scope > .kpis').classList.add('fx-hid');
        const snap = {n: new Map(), p: cov};
        h.querySelectorAll('[data-n]').forEach((el) => {
          snap.n.set(el.dataset.n, el.textContent);
          const from = prev ? prev.n.get(el.dataset.n) : null;
          if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
        });
        if (cov != null) {
          const rg = h.querySelector('.fx-ring'), arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
          const from = prev && prev.p != null ? prev.p : entering ? 0 : null;
          if (from == null) set(cov); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, cov, q)), alive: () => arc.isConnected});
        }
        plPrev = snap;
      }
      // floating save bar: appears once anything is typed; its button presses the page's own Save
      const save = main.querySelector('#psave');
      if (save && !main.querySelector(':scope > .fx-savebar')) {
        const bar = document.createElement('div');
        bar.className = 'fx-savebar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
        bar.innerHTML = '<span class="fx-sbt">No unsaved changes</span><button type="button" class="btn red">Save</button>';
        bar.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); const sv = main.querySelector('#psave'); if (sv && !sv.disabled) sv.click(); });
        main.appendChild(bar);
        if (!main._fxPlan) { main._fxPlan = true; main.addEventListener('input', (e) => { if (e.target.closest && e.target.closest('input.pg, input.pn')) planDirty(main); }); }
        const fill = main.querySelector('#pfill'); if (fill) fill.addEventListener('click', () => setTimeout(() => planDirty(main), 0));
        planDirty(main);
      }
      if (entering) reveal(main);
    } catch (e) { /* decoration must never break the page */ }
  }
  // ---------- Follow-up: hero with status mix and on-track ring; status tiles; goal progress bars ----------
  // Counts come from the page's own status chips (kept in the page, hidden, and still doing the filtering).
  // On track ring = (On track + Goal reached) ÷ clients with a goal and sales data. Bars use each row's own cells.
  let fuPrev = null;
  const FU = [['No net purchases yet', 'f-none'], ['Behind pace', 'f-behind'], ['No goal set', 'f-nogoal'], ['Awaiting data', 'f-wait'], ['On track', 'f-ok'], ['Goal reached', 'f-done']];
  function fuTiles(main) {
    const h = main.querySelector(':scope > .fx-fuh'); if (!h) return;
    const {esc} = A(), wrap = h.querySelector('.fx-tiles');
    const chips = [...main.querySelectorAll('[data-fs]')], fo = main.querySelector('#fuonly');
    const items = chips.map((b) => ({k: 'fs:' + b.dataset.fs, n: (b.querySelector('span') || {}).textContent || '', label: b.dataset.fs || 'All clients', on: b.classList.contains('on'), cls: (FU.find((x) => x[0] === b.dataset.fs) || [])[1] || ''}));
    if (fo) items.push({k: 'fo', n: (fo.querySelector('span') || {}).textContent || '', label: '📝 With a call follow-up', on: fo.classList.contains('on'), cls: 'f-fu'});
    wrap.innerHTML = items.map((d) => `<button type="button" class="fx-tile ${d.cls}${d.on ? ' on' : ''}" data-ft="${esc(d.k)}" aria-pressed="${d.on}"><b>${esc(d.n)}</b><span>${esc(d.label)}</span></button>`).join('');
    wrap.querySelectorAll('[data-ft]').forEach((t) => t.addEventListener('click', (e) => {
      e.stopPropagation();
      const k = t.dataset.ft, b = k === 'fo' ? main.querySelector('#fuonly') : chips.find((c) => 'fs:' + c.dataset.fs === k);
      if (b) b.click();
    }));
  }
  function decorateFollowup(main, entering) {
    try {
      const {esc} = A();
      const chips = [...main.querySelectorAll('[data-fs]')]; if (!chips.length) return;
      const cntOf = (b) => intOf((b.querySelector('span') || {}).textContent || '0');
      const allB = chips.find((b) => b.dataset.fs === ''), total = allB ? cntOf(allB) : 0;
      const by = new Map(chips.filter((b) => b.dataset.fs).map((b) => [b.dataset.fs, cntOf(b)]));
      const g = (k) => by.get(k) || 0;
      const withGoal = total - g('No goal set') - g('Awaiting data'), good = g('On track') + g('Goal reached');
      const p = withGoal > 0 ? good / withGoal : null;
      const fo = main.querySelector('#fuonly'), nFu = fo ? cntOf(fo) : 0;
      const sel = main.querySelector('#fm'), monthTxt = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.replace(/\s*\(this month\)\s*$/, '') : '';
      const prev = entering ? null : fuPrev;
      const segs = FU.filter(([k]) => g(k)).map(([k, c]) => `<i class="${c}" style="width:${(g(k) / Math.max(1, total) * 100).toFixed(2)}%" title="${esc(k)}: ${nf.format(g(k))}"></i>`).join('');
      const leg = FU.filter(([k]) => g(k)).map(([k, c]) => `<span><i class="${c}"></i>${esc(k)} <b>${nf.format(g(k))}</b></span>`).join('');
      const h = document.createElement('section');
      h.className = 'fx-hero fx-fuh';
      h.innerHTML = `<div class="fx-hl"><div class="fx-hk">Follow-up · ${esc(monthTxt)}</div><div class="fx-hbig" data-n="t">${nf.format(total)}</div><div class="fx-hsub">clients with a goal, plan or call follow-up</div>
          <div class="fx-sbar fx-fbar" role="img" aria-label="${esc(FU.filter(([k]) => g(k)).map(([k]) => k + ' ' + g(k)).join(', '))}">${segs}</div><div class="fx-sleg">${leg}</div></div>
        <div class="fx-hr"><div class="fx-ring" data-r="o" data-p="${p == null ? '' : p}"><div class="fx-rw">${ringSvg(null, p != null && p < 0.5)}<div class="fx-rc"><b>${p == null ? '–' : Math.round(p * 100) + '%'}</b><span>on track</span></div></div></div>
          <div class="fx-daily"><div class="fx-hk">With a call follow-up</div><div class="fx-dn" data-n="f">${nf.format(nFu)}</div><div class="fx-hsub2">On track = on track or goal reached (${nf.format(good)}) ÷ clients with a goal and sales data (${nf.format(Math.max(0, withGoal))}).</div></div></div>
        <div class="fx-tiles fx-ftiles" role="group" aria-label="Show clients by status"></div>`;
      const sec = main.querySelector(':scope > section:first-child');
      if (sec) sec.after(h); else main.prepend(h);
      [...main.querySelectorAll(':scope > .chips')].forEach((c) => { if (c.querySelector('[data-fs], #fuonly')) c.classList.add('fx-hid'); });
      fuTiles(main);
      const snap = {n: new Map(), p};
      h.querySelectorAll('[data-n]').forEach((el) => {
        snap.n.set(el.dataset.n, el.textContent);
        const from = prev ? prev.n.get(el.dataset.n) : null;
        if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
      });
      if (p != null) {
        const rg = h.querySelector('.fx-ring'), arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
        const from = prev && prev.p != null ? prev.p : entering ? 0 : null;
        if (from == null) set(p); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, p, q)), alive: () => arc.isConnected});
      }
      fuPrev = snap;
      // goal progress bar in the Actual cell, grey marker at "Expected by now"
      const t = main.querySelector('.card table.t');
      if (t) {
        const heads = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim());
        const ig = heads.indexOf('Goal'), ie = heads.indexOf('Expected by now'), ia = heads.indexOf('Actual');
        if (ig >= 0 && ie >= 0 && ia >= 0) [...t.querySelectorAll('tbody tr')].forEach((tr, ri) => {
          const tdA = tr.children[ia], gv = firstNum(tr.children[ig]), ev = firstNum(tr.children[ie]), av = firstNum(tdA);
          if (!tdA || !gv || !(gv.v > 0) || !av) return;
          const mk = ev ? ev.v / gv.v : null;
          tdA.insertAdjacentHTML('beforeend', `<span class="fx-mb${ev && av.v < ev.v ? ' bad' : ''}"><i style="--w:${Math.max(0, Math.min(1, av.v / gv.v))};animation-delay:${Math.min(ri, 20) * 30}ms"></i>${mk != null && mk > 0 && mk < 1 ? `<b style="left:${(mk * 100).toFixed(1)}%"></b>` : ''}</span>`);
        });
      }
      if (entering) reveal(main);
    } catch (e) { /* decoration must never break the page */ }
  }

  // ---------- Visit exceptions: hero with visits status bar, coverage and visit-rate rings; By rep bars ----------
  // Figures come from the page's own KPI cards; "still to come" = visits less visited, missed and rescheduled.
  let vxPrev = null;
  function decorateExceptions(main, cd, entering) {
    try {
      const {esc} = A(), kp = main.querySelector(':scope > .kpis'); if (!kp) return;
      const ks = [...kp.querySelectorAll(':scope > .kpi')]; if (ks.length < 6) return;
      const K = kpiBy(main, cd), first = finalClone(ks[0], cd);
      const C = {k: first.querySelector('.kl').textContent.trim(), v: first.querySelector('.kv').textContent.trim(), st: first.querySelector('.ks').textContent.trim()};
      const B = K.get('Booked'), N = K.get('Not booked'), V = K.get('Visited'), M = K.get('Missed'), R = K.get('Rescheduled');
      if (!B || !N || !V || !M || !R) return;
      const n = (x) => { const q = parseNum(x); return q ? q.v : 0; };
      const cm = /([\d.]+)%\s*coverage/.exec(B.st), cov = cm ? parseFloat(cm[1]) / 100 : null;
      const vm = /rate\s+([\d.]+)%/.exec(V.st), vr = vm ? parseFloat(vm[1]) / 100 : null;
      const tm = /of\s+([\d\s\u00a0,]+)\s+visits/.exec(V.st), tot = tm ? intOf(tm[1]) : null;
      const done = n(V.v), missed = n(M.v), res = n(R.v), plan = tot == null ? null : Math.max(0, tot - done - missed - res);
      const prev = entering ? null : vxPrev;
      const seg = (cls, v, label) => `<i class="s-${cls}" style="width:${tot ? (v / tot * 100).toFixed(2) : 0}%" title="${label}: ${nf.format(v)}"></i>`;
      const h = document.createElement('section');
      h.className = 'fx-hero fx-vxh';
      h.innerHTML = `<div class="fx-hl"><div class="fx-hk">Visit exceptions · ${esc(C.st)}</div><div class="fx-hbig" data-n="c">${esc(C.v)}</div><div class="fx-hsub">${esc(C.k)} · booked <b data-n="b">${esc(B.v)}</b> · not booked <b class="${n(N.v) ? 'neg' : ''}" data-n="nb">${esc(N.v)}</b></div>
          ${tot != null ? `<div class="fx-sbar" role="img" aria-label="${done} visited, ${missed} missed, ${res} rescheduled, ${plan} still to come">${seg('done', done, 'Visited')}${seg('missed', missed, 'Missed')}${seg('resched', res, 'Rescheduled')}${seg('plan', plan, 'Still to come')}</div>
          <div class="fx-sleg"><span>Visits <b data-n="t">${nf.format(tot)}</b></span><span><i class="s-done"></i>Visited <b data-n="d">${esc(V.v)}</b></span><span><i class="s-missed"></i>Missed <b data-n="m">${esc(M.v)}</b></span><span><i class="s-resched"></i>Rescheduled <b data-n="r">${esc(R.v)}</b></span><span><i class="s-plan"></i>Still to come <b data-n="s">${nf.format(plan)}</b></span></div>` : ''}</div>
        <div class="fx-hr">
          <div class="fx-ring" data-r="c" data-p="${cov == null ? '' : cov}"><div class="fx-rw">${ringSvg(null, false)}<div class="fx-rc"><b>${cm ? esc(cm[1]) + '%' : '–'}</b><span>coverage</span></div></div><div class="fx-rl">Booked<small>${esc(B.v)} of ${esc(C.v)} clients have a visit planned</small></div></div>
          <div class="fx-ring" data-r="v" data-p="${vr == null ? '' : vr}"><div class="fx-rw">${ringSvg(null, vr != null && vr < 0.8)}<div class="fx-rc"><b>${vm ? esc(vm[1]) + '%' : '–'}</b><span>visit rate</span></div></div><div class="fx-rl">Visited<small>${esc(V.st)}</small></div></div>
        </div>`;
      const sec = main.querySelector(':scope > section:first-child');
      if (sec && sec !== kp) sec.after(h); else kp.before(h);
      kp.classList.add('fx-hid');
      const snap = {n: new Map(), p: new Map()};
      h.querySelectorAll('[data-n]').forEach((el) => {
        snap.n.set(el.dataset.n, el.textContent);
        const from = prev ? prev.n.get(el.dataset.n) : null;
        if (from != null) tweenText(el, from, 0); else if (entering) tweenText(el, null, 0.2);
      });
      h.querySelectorAll('.fx-ring').forEach((rg) => {
        if (rg.dataset.p === '') return;
        const p = +rg.dataset.p, arc = rg.querySelector('.fx-arc'), set = (v) => { rg._p = v; arc.setAttribute('stroke-dashoffset', CIRC * (1 - Math.max(0, Math.min(1, v)))); };
        snap.p.set(rg.dataset.r, p);
        const from = prev && prev.p.has(rg.dataset.r) ? prev.p.get(rg.dataset.r) : entering ? 0 : null;
        if (from == null) set(p); else run({z: 1, r: entering ? 1.1 : 0.55, delay: entering ? 0.3 : 0, step: (q) => set(lerp(from, p, q)), alive: () => arc.isConnected});
      });
      vxPrev = snap;
      // By rep: bars under Coverage and Visit rate
      main.querySelectorAll(':scope > section.card').forEach((card) => {
        if (!/^By rep/.test(((card.querySelector('h2') || {}).textContent || '').trim())) return;
        const t = card.querySelector('table.t'); if (!t) return;
        const heads = [...t.querySelectorAll('thead th')].map((x) => x.textContent.trim());
        const cols = [heads.indexOf('Coverage'), heads.indexOf('Visit rate')].filter((i) => i >= 0);
        [...t.querySelectorAll('tbody tr')].forEach((tr, ri) => cols.forEach((ix) => {
          const td = tr.children[ix]; if (!td) return;
          const v = parseFloat(td.textContent); if (!isFinite(v)) return;
          td.insertAdjacentHTML('beforeend', `<span class="fx-mb${td.classList.contains('neg') ? ' bad' : ''}"><i style="--w:${Math.max(0, Math.min(1, v / 100))};animation-delay:${Math.min(ri, 20) * 30}ms"></i></span>`);
        }));
      });
      if (entering) reveal(main);
    } catch (e) { /* decoration must never break the page */ }
  }

  // search and text boxes keep the cursor when a page reloads its list while you type
  let lastFocus = null;
  const noteFocus = (e) => { const t = e.target; if (t && t.id && t.matches && t.matches('main input[type=search], main input[type=text]')) lastFocus = {id: t.id, at: Date.now()}; };
  document.addEventListener('focusin', noteFocus); document.addEventListener('input', noteFocus);
  function restoreFocus(main) {
    if (!lastFocus || Date.now() - lastFocus.at > 4000) return;
    const ae = document.activeElement; if (ae && ae !== document.body && main.contains(ae)) return;
    const el = document.getElementById(lastFocus.id); if (!el || !main.contains(el)) return;
    try { el.focus({preventScroll: true}); const n = el.value.length; el.setSelectionRange(n, n); } catch (x) { /* some inputs don't take a selection */ }
  }

  // ---------- phone filter sheet (Dashboard) ----------
  let sheetOpen = false, scrim = null;
  const sheetEl = () => document.querySelector('#app[data-fx="dash"] main > .filters');
  const sheetH = (f) => Math.max(1, f.offsetHeight + 24);
  function setY(f, y) {
    f._y = y; f.style.transform = `translate3d(0,${y}px,0)`;
    if (scrim) scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - y / sheetH(f))));
  }
  function slide(f, from, to, v, done) {
    if (f._stop) f._stop();
    const dist = to - from;
    if (!dist) { setY(f, to); if (done) done(); return; }
    f._stop = run({z: 0.86, r: 0.32, v: -(v || 0) / dist, step: (p) => setY(f, lerp(from, to, p)), alive: () => f.isConnected, done});
  }
  function openSheet() {
    const f = sheetEl(); if (!f) return;
    if (!scrim) { scrim = document.createElement('div'); scrim.className = 'fx-scrim'; scrim.addEventListener('click', () => closeSheet()); document.body.appendChild(scrim); }
    sheetOpen = true; document.body.classList.add('fx-sheet');
    const b = app.querySelector('.fx-fbtn'); if (b) b.setAttribute('aria-expanded', 'true');
    slide(f, f._y == null || !f._y ? sheetH(f) : f._y, 0, 0);
  }
  function shut() {
    sheetOpen = false; document.body.classList.remove('fx-sheet');
    const f = sheetEl(); if (f) { f.style.transform = ''; f._y = null; }
    if (scrim) scrim.style.opacity = '0';
    const b = app.querySelector('.fx-fbtn'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function closeSheet(v) {
    const f = sheetEl();
    if (!f || !sheetOpen) return shut();
    sheetOpen = false;
    slide(f, f._y || 0, sheetH(f), v || 0, () => { if (!sheetOpen) shut(); });
  }
  function bindDrag(f) {
    const h = f.querySelector('.fx-sh'); if (!h) return;
    h.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.fx-done') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (f._stop) f._stop();
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      const y0 = e.clientY, base = f._y || 0, hist = [{t: e.timeStamp, y: e.clientY}];
      const move = (ev) => {
        let y = base + ev.clientY - y0;
        if (y < 0) y = -Math.pow(-y, 0.7); // rubber band past the top
        setY(f, y);
        hist.push({t: ev.timeStamp, y: ev.clientY}); if (hist.length > 6) hist.shift();
      };
      const up = () => {
        h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
        const a = hist[0], b = hist[hist.length - 1];
        const v = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0; // px per second, + = downwards
        const y = f._y || 0, H = sheetH(f);
        if (y + v * 0.2 > H * 0.35 || v > 900) closeSheet(v); else slide(f, y, 0, v);
      };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
  }
  function setupSheet(main) {
    const f = main.querySelector(':scope > .filters'); if (!f) return;
    const S = A().S, esc = A().esc;
    const on = [S.f.brand, S.f.rep, S.f.ctype].filter(Boolean);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'fx-fbtn'; btn.setAttribute('aria-expanded', String(sheetOpen));
    btn.innerHTML = `<span><b>Filters</b><span class="fx-fsum">${on.length ? esc(on.join(' · ')) : 'All my brands · all reps · all client types'}</span></span>${on.length ? `<b class="fx-fcount">${on.length}</b>` : '<span class="fx-chev" aria-hidden="true">›</span>'}`;
    btn.addEventListener('click', openSheet);
    f.before(btn);
    const head = document.createElement('div');
    head.className = 'fx-sh';
    head.innerHTML = '<span class="fx-grab" aria-hidden="true"></span><div class="fx-shrow"><b>Filters</b><button type="button" class="fx-done">Done</button></div>';
    head.querySelector('.fx-done').addEventListener('click', () => closeSheet());
    f.prepend(head);
    f.setAttribute('role', 'dialog'); f.setAttribute('aria-label', 'Filters');
    bindDrag(f);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen) closeSheet(); });

  // ---------- render watcher ----------
  let lastTab = null, lastIdx = -1, lastView = null, pend = null, stillT = 0, steadyT = 0, lastMainH = 0;
  const READY = {mymonth: '#mm', cycle: '.cc-grid', planning: '#tb-plan', followup: '[data-fs]', vexc: ':scope > .kpis'};
  const CHARTS = ['c-var', 'c-fc', 'c-mon', 'c-cl'];
  const viewOf = (S) => (S.tab === 'clients' ? (S.client ? 'c:' + S.client : 'list') : S.tab);
  function onRender(recs) {
    const api = A(); if (!api || !api.S) return;
    let full = false, oldMain = null, oldNav = null, mainSwap = false, lfil = false, lbody = false, listBuilt = false;
    const oldNodes = [];
    const cd = new Map(), charts = new Map();
    for (const r of recs) {
      if (r.type === 'characterData') { if (!cd.has(r.target)) cd.set(r.target, r.oldValue); continue; }
      const t = r.target;
      if (t === app) {
        for (const n of r.addedNodes) if (n.nodeType === 1 && n.matches('header.hd')) full = true;
        for (const n of r.removedNodes) if (n.nodeType === 1) { if (n.tagName === 'MAIN') oldMain = n; else if (n.matches('nav.tabs')) oldNav = n; }
      } else if (t.id === 'main') {
        if ([...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType !== 1 || !isFx(n))) mainSwap = true;
        oldNodes.push(...r.removedNodes);
      } else if (t.id === 'lfil') { lfil = true;
      } else if (t.id === 'lbody') { lbody = true;
      } else if (t.nodeType === 1 && CHARTS.includes(t.id)) {
        if (!charts.has(t)) charts.set(t, null);
        for (const n of r.removedNodes) if (n.nodeType === 1 && (n.tagName === 'svg' || n.querySelector && n.querySelector('svg'))) charts.set(t, n);
      }
    }
    const main = document.getElementById('main');
    if (!main || !app.querySelector('nav.tabs')) { // sign-in and password screens
      if (sheetOpen) shut();
      delete app.dataset.fx; app.classList.remove('fx-still');
      lastTab = null; lastIdx = -1; lastView = null; pend = null;
      return;
    }
    const S = api.S, tab = S.tab;
    if (full) setupNav(app.querySelector('nav.tabs'), oldNav, lastTab !== null && tab === lastTab);
    if (full || mainSwap) {
      app.dataset.fx = tab;
      const idx = tabIndex(), view = viewOf(S), entering = view !== lastView;
      const arrived = pend === view && !!main.querySelector(READY[tab] || ':scope > .cl-head');
      // a page reloading its figures in place: keep its height so the scroll position doesn't jump
      const loadingOnly = main.children.length === 1 && main.firstElementChild.classList.contains('tc-loading');
      if (loadingOnly && !entering && !full && lastMainH) main.style.minHeight = lastMainH + 'px';
      else if (!loadingOnly) main.style.minHeight = '';
      if (lastTab === null) {
        clearTimeout(stillT); app.classList.remove('fx-still');
        stillT = setTimeout(() => app.classList.add('fx-still'), 1400);
        clearTimeout(steadyT); steadyT = setTimeout(() => app.classList.add('fx-steady'), 1200);
      } else if (tab !== lastTab) {
        if (sheetOpen) shut();
        clearTimeout(stillT); app.classList.remove('fx-still');
        enter(main, idx - lastIdx);
        stillT = setTimeout(() => app.classList.add('fx-still'), 1400);
      } else if (entering) {
        // same tab, another view: the client list and a client's dashboard push and pop sideways
        clearTimeout(stillT); app.classList.remove('fx-still');
        enter(main, S.client ? 1 : -1);
        stillT = setTimeout(() => app.classList.add('fx-still'), 1400);
      } else if (arrived) {
        // the page's figures arrived after loading: let their entrance play
        clearTimeout(stillT); app.classList.remove('fx-still');
        stillT = setTimeout(() => app.classList.add('fx-still'), 1600);
      } else {
        clearTimeout(stillT); app.classList.add('fx-still');
      }
      if (entering) pend = tab === 'mymonth' || tab === 'cycle' || tab === 'planning' || tab === 'followup' || tab === 'vexc' || view.startsWith('c:') ? view : null;
      if (tab === 'mymonth' && main.querySelector('#mm') && main.querySelector(':scope > .kpis') && !main.querySelector(':scope > .fx-hero')) {
        decorateMonth(main, cd, pend === view);
        pend = null;
      }
      if (view.startsWith('c:') && main.querySelector(':scope > .cl-head') && main.querySelector(':scope > .kpis') && !main.querySelector(':scope > .fx-hero')) {
        decorateClient(main, cd, pend === view, oldNodes);
        pend = null;
      }
      if (tab === 'cycle' && main.querySelector('.cc-grid') && main.querySelector(':scope > .kpis') && !main.querySelector(':scope > .fx-hero')) {
        decorateCycle(main, cd, pend === view);
        pend = null;
      }
      if (tab === 'planning' && main.querySelector('#tb-plan') && main.querySelector(':scope > .kpis') && !main.querySelector(':scope > .fx-hero')) {
        decoratePlanning(main, cd, pend === view);
        pend = null;
      }
      if (tab === 'followup' && main.querySelector('[data-fs]') && !main.querySelector(':scope > .fx-hero')) {
        decorateFollowup(main, pend === view);
        pend = null;
      }
      if (tab === 'vexc' && main.querySelector(':scope > .kpis') && !main.querySelector(':scope > .fx-hero')) {
        decorateExceptions(main, cd, pend === view);
        pend = null;
      }
      if (view === 'list' && !main.querySelector(':scope > .fx-lh')) listBuilt = decorateList(main, entering);
      if (!loadingOnly && !entering) restoreFocus(main);
      if (tab === 'dash' && full) {
        // the hero reads the final figures first; only then do the KPI cards and charts start moving from the old ones
        decorateDash(main, oldMain, cd, entering);
        if (!entering) {
          morphKpis(main, kpiTexts(oldMain), cd);
          for (const id of CHARTS) { const el = document.getElementById(id); morphChart(el, oldMain && oldMain.querySelector('#' + id)); }
        }
        setupSheet(main);
      }
      if (tab !== 'dash' && sheetOpen) shut();
      lastTab = tab; lastIdx = idx; lastView = view;
      if (!loadingOnly) lastMainH = main.offsetHeight;
    } else if (charts.size && (tab === 'dash' || tab === 'clients')) {
      // a chart redrawn on its own (window resize, client-type months arriving)
      const still = app.classList.contains('fx-still');
      for (const [el, oldRoot] of charts) {
        if (still) morphChart(el, oldRoot);
        if (el.id === 'c-mon') monthLine(el, !still);
      }
    }
    if (tab === 'clients' && !S.client) { if (lfil && !listBuilt) fillTiles(main, false); if (lbody || full) decorateRows(main); }
  }
  new MutationObserver(onRender).observe(app, {childList: true, subtree: true, characterData: true, characterDataOldValue: true});

  // if the dashboard drew itself before this file loaded, redraw once so the refresh applies from the start
  const kick = () => setTimeout(() => { if (app.querySelector('header.hd') && !app.dataset.fx && A() && typeof A().render === 'function') A().render(); }, 0);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', kick); else kick();

  let rz = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      const nav = app.querySelector('nav.tabs'); if (nav) placeInd(nav, true);
      if (sheetOpen && !phone()) shut();
    }, 120);
  });
})();
