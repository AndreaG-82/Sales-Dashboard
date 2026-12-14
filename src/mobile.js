/* Twincare Sales Dashboard: phones and tablets (iPhone, Android, iPad, Android tablets). Loaded before the other
   scripts so it can also steady their window listeners. Laptops and desktops are unchanged unless noted.
   v1 (16 Nov 2026): Planning crashed iPhone Safari ("A problem repeatedly occurred"): 400 rows, each with its own
     fade-in animation (every animated row becomes a graphics layer), under a blurred tab bar.
     - no row fade-in and no tab-bar blur on touch screens and narrow windows;
     - Planning shows 50 clients at a time with "Show more" (rows are hidden, not removed: Save, Fill suggestions,
       visit dates and search work as before);
     - Planning no longer adds a duplicate typing listener to the page on every redraw.
   v2 (16 Nov 2026), phone and tablet review of every screen:
     - all text boxes, drop-downs and note boxes use 16px text, so iPhone no longer zooms in when one is tapped
       (Planning notes, call report notes and dates, client type boxes, Visit exceptions dates, brand chooser);
     - pop-ups (call report, brand chooser, visit calendar) fit the visible screen, so Save is never hidden behind
       the browser's toolbar, and scrolling inside them doesn't scroll the page behind;
     - bigger tap targets for visit dates (tick, change, remove), brand chips, note Delete links and calendar arrows;
     - on tablets the client name column stays fixed while a wide table scrolls sideways (phones already had it);
     - the tab bar scrolls the open tab into view after each tap (it used to jump back to the first tab);
     - on touch screens, window "resize" handlers run only when the width really changes, not when the browser's
       address bar shows or hides while scrolling: charts no longer redraw and re-animate while scrolling, and
       the visit-date calendar no longer closes by itself on Android;
     - no "lift" effect on KPI tiles after tapping them. */
(() => {
  'use strict';
  const TOUCH = '(hover: none) and (pointer: coarse)';
  const touch = () => window.matchMedia(TOUCH).matches;
  const small = () => touch() || window.innerWidth <= 820;
  const STEP = 50;
  const M = '@media ' + TOUCH + ', (max-width: 820px)';

  // ---------- styles ----------
  const css = document.createElement('style');
  css.id = 'tc-mobile';
  css.textContent = [
    // lighter rendering
    M + '{table.t tbody tr,table.t tr.prow:not([hidden]) td{animation:none!important}',
    'nav.tabs{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;background:#fff!important}',
    // 16px text in every box: iOS Safari zooms into any field with smaller text
    'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),select,textarea{font-size:16px!important}',
    // pop-ups fit the visible screen (dvh = the screen area not covered by the browser bars)
    'html body .cr-box{max-height:calc(100dvh - 24px);overscroll-behavior:contain}',
    'html body .bs-box{max-height:calc(100dvh - 32px);overscroll-behavior:contain}',
    'html body .cal.vcal{max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain}',
    // tap targets
    'html body .vchip button{min-height:36px}html body .vchip .vdel,html body .vchip .vmove{min-width:34px}',
    'html body .vadd{min-height:36px}html body .chips button{min-height:36px}',
    'html body .lnk{min-height:32px;padding:.35rem .5rem}html body .cal-nav{width:2.5rem;height:2.5rem}',
    'html body .cal-day{min-height:2.4rem}}',
    // tablets: client name column stays put while the table scrolls sideways (phones get this from styles.css)
    '@media ' + TOUCH + ' and (min-width: 701px){table.t td.l:first-child,table.t:not(.pb-table) th:first-child{position:sticky;left:0;background:#fff;z-index:1;box-shadow:1px 0 0 var(--line)}',
    'table.t th:first-child{z-index:2}table.pb-table th:first-child{position:sticky;left:0;z-index:2}',
    'table.pb-table tbody tr:nth-child(even) td.l:first-child{background:#f7f7f7}}',
    // touch screens keep :hover after a tap; no lift on KPI tiles
    '@media (hover: none){html body .kpi:hover{transform:none;box-shadow:none}}',
    // Planning "Show more"
    '.mob-more{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem;margin:.7rem 0 0;font-size:.8rem}.mob-more .btn{min-height:40px}'
  ].join('');
  document.head.appendChild(css);

  // ---------- Planning list: 50 clients at a time on small screens ----------
  function pagePlanning() {
    const tb = document.getElementById('tb-plan');
    if (!tb || tb.dataset.mob) return;
    tb.dataset.mob = '1';
    if (!small() || !tb.tBodies[0]) return;
    const rows = [...tb.tBodies[0].rows];
    if (rows.length <= STEP) return;
    let shown = STEP;
    for (let i = STEP; i < rows.length; i++) rows[i].style.display = 'none';
    const bar = document.createElement('div'), note = document.createElement('span'), btn = document.createElement('button');
    bar.className = 'mob-more'; btn.type = 'button'; btn.className = 'btn';
    const paint = () => {
      note.textContent = `Showing ${shown} of ${rows.length} clients. Search finds any client.`;
      btn.textContent = `Show ${Math.min(STEP, rows.length - shown)} more`;
      btn.hidden = shown >= rows.length;
    };
    btn.onclick = () => {
      const to = Math.min(rows.length, shown + STEP);
      for (let i = shown; i < to; i++) rows[i].style.display = '';
      shown = to; paint();
    };
    bar.append(note, btn); paint();
    (tb.closest('.scroll') || tb).after(bar);
  }

  // ---------- tab bar: keep the open tab in view ----------
  function tabsIntoView() {
    const nav = document.querySelector('nav.tabs'); if (!nav) return;
    const on = nav.querySelector('button.on'); if (!on) return;
    const key = on.dataset.tab || on.dataset.vtab || on.textContent;
    if (nav.dataset.mobOn === key) return;
    nav.dataset.mobOn = key;
    if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
  }

  const app = document.getElementById('app');
  // runs before the browser paints, so hidden Planning rows are never drawn
  if (app) new MutationObserver(() => { try { pagePlanning(); tabsIntoView(); } catch (e) { /* never break the page */ } })
    .observe(app, {childList: true, subtree: true});

  // ---------- listeners ----------
  const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  const seen = new WeakMap(), resized = new WeakMap();
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    try {
      // touch screens: run window resize handlers only when the width changes (not when the address bar moves)
      if (type === 'resize' && this === window && typeof fn === 'function' && touch()) {
        let w = resized.get(fn);
        if (!w) {
          let lastW = window.innerWidth;
          w = function (e) { const nw = window.innerWidth; if (nw === lastW) return undefined; lastW = nw; return fn.call(this, e); };
          resized.set(fn, w);
        }
        return add.call(this, type, w, opts);
      }
      // Planning adds the same typing listener to #main on every redraw: replace the old copy instead of stacking
      if (type === 'input' && typeof fn === 'function' && opts === undefined && this instanceof Element && this.id === 'main') {
        let m = seen.get(this); if (!m) { m = new Map(); seen.set(this, m); }
        const src = String(fn), old = m.get(src);
        if (old && old !== fn) remove.call(this, type, old);
        m.set(src, fn);
      }
    } catch (e) { /* never block a listener */ }
    return add.call(this, type, fn, opts);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opts) {
    return remove.call(this, type, (type === 'resize' && resized.has(fn)) ? resized.get(fn) : fn, opts);
  };
})();
