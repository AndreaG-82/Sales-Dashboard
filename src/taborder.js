/* Twincare Sales Dashboard: tab order (Dec 2026).
   Call cycle sits straight after Planning, and Focus doors after Follow-up / Prospecting.
   visits.js and focus.js add those tabs once per tab bar; this only moves them when they are out of place,
   so it never fights the other add-ons. Educators have their own tab bar and are left alone. */
(() => {
  'use strict';
  function order() {
    const nav = document.querySelector('#app nav.tabs');
    if (!nav || nav.dataset.edu === '1') return;
    const plan = nav.querySelector(':scope > [data-tab="planning"]');
    const cyc = nav.querySelector(':scope > [data-vtab="cycle"]');
    if (plan && cyc && plan.nextElementSibling !== cyc) plan.after(cyc);
    const foc = nav.querySelector(':scope > [data-ftab]');
    const anchor = nav.querySelector(':scope > [data-ptab]') || nav.querySelector(':scope > [data-tab="followup"]');
    if (foc && anchor) {
      // keep Focus doors after Prospecting and anything that follows it there (e.g. Leave for reps), before More
      let a = anchor;
      while (a.nextElementSibling && a.nextElementSibling !== foc && (a.nextElementSibling.dataset.ltab !== undefined)) a = a.nextElementSibling;
      const before = [...nav.children].indexOf(foc) < [...nav.children].indexOf(anchor);
      if (before) a.after(foc);
    }
  }
  // runs right after each change (before the screen is painted), so the tabs never visibly jump
  new MutationObserver(() => { try { order(); } catch (e) { console.warn('Tab order:', e); } })
    .observe(document.body, {childList: true, subtree: true});
  window.TCTabOrder = {order};
})();
