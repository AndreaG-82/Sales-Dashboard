/* Twincare Sales Dashboard: 🗺 Map tab (salon opportunity map, Dec 2026).
   Shows map.html (heat map of Twincare salons, over-supplied areas, untapped salons from Google) inside the dashboard.
   Since Dec 2026 the map lives on the Prospecting tab in the main tab bar (prospectsmgr.js: Prospects | Map switch) for
   reps (their own salons and area only), managers, executives and admins (every salon); educators keep their own
   🗺 Map tab in their tab bar. The map runs on its own page because Google's map
   script needs looser security headers than the dashboard; it signs in with the same session.
   Clicking "Open client" / "Open prospect" on the map opens it here (window message tc-map-open). Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const M = {open: false};
  const label = '🗺 Map';

  function injectTab() {
    const {S} = A();
    const nav = document.querySelector('#app nav.tabs'); if (!nav) return;
    let b = document.querySelector('[data-maptab]');
    // everyone but educators finds the map on the Prospecting tab: no separate Map tab or More item
    if (nav.dataset.edu !== '1') { if (b) b.remove(); M.open = false; return; }
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.dataset.maptab = '1'; b.textContent = label; b.onclick = () => openTab(); }
    if (b.parentElement !== nav) nav.appendChild(b);
    if (M.open && S.tab === 'salonmap') mark();
  }
  const mark = () => {
    document.querySelectorAll('nav.tabs button').forEach((x) => { const on = !!x.dataset.maptab; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
    const b = document.querySelector('[data-maptab]');
    const m = document.querySelector('#app nav.tabs > .tc-more-btn');
    if (m && b && b.closest('#tc-more-panel') && !m.classList.contains('on')) m.classList.add('on');
  };
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('nav.tabs button');
    if (x && !x.dataset.maptab && !x.classList.contains('tc-more-btn')) M.open = false;
  }, true);

  function size() {
    const f = document.getElementById('mp-frame'); if (!f) return;
    const top = f.getBoundingClientRect().top + window.scrollY;
    f.style.height = Math.max(560, window.innerHeight - Math.max(0, top - window.scrollY) - 12) + 'px';
  }
  function paint(main) {
    main.innerHTML = '<div id="mp-wrap"><iframe id="mp-frame" src="map.html?embed=1&v=1" title="Salon map" allow="geolocation"></iframe></div>';
    size();
  }
  // the Prospecting tab draws the map inside its own page
  function paintInto(el) {
    if (!el) return;
    if (!el.querySelector('#mp-frame')) el.innerHTML = '<div id="mp-wrap"><iframe id="mp-frame" src="map.html?embed=1&v=1" title="Salon map" allow="geolocation"></iframe></div>';
    size();
  }
  function openTab() {
    const {S} = A();
    M.open = true; S.tab = 'salonmap'; S.client = null; mark();
    const main = document.getElementById('main'); if (!main) return; main.onclick = null;
    paint(main);
  }
  window.addEventListener('resize', size);

  // the map asks to open a client or prospect
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'tc-map-open' && typeof e.data.account === 'string' && /^[A-Za-z0-9-]{2,30}$/.test(e.data.account)) {
      M.open = false; A().openClient(e.data.account);
    }
    if (e.data.type === 'tc-map-prospect' && window.TCProspects) window.TCProspects.load(true);
  });

  const css = document.createElement('style');
  css.textContent = '#mp-wrap{margin:0 -4px}#mp-frame{display:block;width:100%;border:0;border-radius:4px;background:#F0EEE9;box-shadow:0 1px 4px rgba(0,0,0,.12)}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      try {
        injectTab();
        const {S} = A();
        if (M.open && S.tab === 'salonmap' && !S.client) {
          const main = document.getElementById('main');
          if (main && !document.getElementById('mp-frame')) { mark(); paint(main); }
        }
      } catch (e) { console.warn('Map tab:', e); }
    }, 60);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCMapTab = {open: openTab, paint: paintInto, size};
})();
