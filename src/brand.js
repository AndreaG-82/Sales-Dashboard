/* Twincare Sales Dashboard: brand layer (with brand.css).
   1. Header logo: the reversed (white) Twincare logo, transparent, on the rich black header (logo-white.png); the
      login card keeps the standard logo on white.
   2. Client screen order: all annual figures first, then monthly, then Top 15, each under a section heading:
        ANNUAL   - client name and email button, the figures row (purchases, change, previous FY, target, forecast,
                   goal), and "Brands for this client" (annual targets per brand);
        MONTHLY  - month by month chart, monthly plan (goal, notes), last year's same month, and any other client
                   cards (visits, call reports);
        TOP 15   - Top 15 products, last 90 days.
      Other modules add their cards at different times (Top 15 loads after the page), so the order is re-applied
      whenever the page changes; only cards out of place are moved. Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;

  function logo() {
    const img = document.querySelector('#app > header.hd > img');
    if (!img || img.classList.contains('tc-rev')) return;
    img.src = 'logo-white.png?v=2'; img.classList.add('tc-rev'); img.alt = 'Twincare International';
  }

  const h2 = (el) => { const h = el.querySelector && el.querySelector(':scope > h2'); return h ? h.textContent.trim() : ''; };
  function rank(el) {
    const c = el.classList;
    if (c.contains('crumbs')) return 0;
    if (c.contains('cl-head')) return 1;
    if (el.dataset.co === 'annual') return 2;
    if (c.contains('kpis')) return 3;
    if (/^Brands for this client/i.test(h2(el)) || /\bannual\b/i.test(h2(el))) return 4;
    if (el.dataset.co === 'monthly') return 5;
    if (el.dataset.co === 'top15') return 7;
    if (el.id === 't15-card') return 8;
    return 6;
  }
  function heading(main, key, html) {
    let el = main.querySelector(`:scope > .co-sec[data-co="${key}"]`);
    if (!el) { el = document.createElement('div'); el.className = 'co-sec'; el.dataset.co = key; el.setAttribute('role', 'heading'); el.setAttribute('aria-level', '2'); main.append(el); }
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  function order() {
    const app = A(); if (!app || !app.S || app.S.tab !== 'clients' || !app.S.client) return;
    const main = document.getElementById('main'); if (!main || !main.querySelector(':scope > .cl-head')) return;
    const {L, esc} = app;
    heading(main, 'annual', `Annual <small>${esc(L().fy)}</small>`);
    heading(main, 'monthly', 'Monthly <small>month by month, plan and notes</small>');
    const t15 = main.querySelector(':scope > #t15-card'), th = main.querySelector(':scope > .co-sec[data-co="top15"]');
    if (t15) heading(main, 'top15', 'Top 15'); else if (th) th.remove();
    const kids = [...main.children];
    const want = kids.map((el, i) => ({el, i, r: rank(el)})).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.el);
    for (let i = 0; i < want.length; i++) if (main.children[i] !== want[i]) main.insertBefore(want[i], main.children[i]);
  }

  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => { tick = null; logo(); try { order(); } catch (e) { console.warn('Client screen order:', e.message || e); } }, 30);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
  window.TCBrand = {order, rank};
})();
