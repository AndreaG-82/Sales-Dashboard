/* Twincare Sales Dashboard: "More" dropdown in the tab bar.
   Visit exceptions, Brands, Reps, Export to Excel, Users and Data & extract leave the tab bar and sit in one "More" menu;
   Dashboard, My month, Clients, Planning, Follow-up, Call cycle, Focus doors and Education stay as tabs.
   Each person only sees the menu items their role already allows; with nothing to show (e.g. reps), there is no More button.
   The menu is its own nav.tabs placed outside #app, so the scrolling tab bar never clips it and every add-on that marks the
   open tab (nav.tabs button.on) keeps working. The More button is underlined while the open page is one of its items.
   The original tab buttons are moved, not copied, so their own click handlers are unchanged. */
(() => {
  'use strict';
  // [data attribute, value] in menu order
  const ITEMS = [['vtab', 'vexc'], ['tab', 'brands'], ['tab', 'norep'], ['tab', 'export'], ['tab', 'users'], ['tab', 'data']];
  const rank = (b) => ITEMS.findIndex(([a, v]) => b.dataset[a] === v);
  const isItem = (b) => rank(b) >= 0;
  let panel = null, nav = null;

  // ---------- styles ----------
  const css = document.createElement('style');
  css.id = 'tc-more-css';
  css.textContent = [
    '.tc-more-btn{display:inline-flex;align-items:center;gap:.35rem}',
    '.tc-more-btn[hidden]{display:none!important}',
    '.tc-more-btn .tc-caret{display:inline-block;font-size:.72em;line-height:1;transition:transform .2s ease}',
    '.tc-more-btn[aria-expanded="true"] .tc-caret{transform:rotate(180deg)}',
    'nav.tabs.tc-more-panel{position:fixed!important;top:0;left:0;z-index:1000!important;display:none!important;flex-direction:column!important;flex-wrap:nowrap!important;align-items:stretch!important;justify-content:flex-start!important;gap:0!important;',
    '  width:max-content;min-width:220px;max-width:calc(100vw - 16px);max-height:calc(100vh - 90px);height:auto!important;overflow-x:hidden!important;overflow-y:auto!important;',
    '  margin:0!important;padding:.35rem 0!important;background:#fff!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;',
    '  border:1px solid var(--line,#E5E5E5)!important;border-top:3px solid var(--red,#F9423A)!important;border-radius:0;box-shadow:0 16px 36px -14px rgba(16,24,32,.45)!important}',
    'nav.tabs.tc-more-panel.open{display:flex!important;animation:tcMoreIn .16s ease-out}',
    'nav.tabs.tc-more-panel button{width:100%;text-align:left;margin:0;border:0!important;border-radius:0;padding:.75rem 1.15rem!important;min-height:44px;box-shadow:none}',
    '@media (hover:hover){nav.tabs.tc-more-panel button:hover{background:var(--canvas,#F0EEE9);color:var(--ink,#000)}}',
    'nav.tabs.tc-more-panel button:focus-visible{outline:2px solid var(--red,#F9423A);outline-offset:-2px}',
    'nav.tabs.tc-more-panel button.on{color:var(--ink,#000)!important;box-shadow:inset 4px 0 0 var(--red,#F9423A)!important;background:var(--tint,rgba(249,66,58,.08))}',
    '@keyframes tcMoreIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){nav.tabs.tc-more-panel.open{animation:none}.tc-more-btn .tc-caret{transition:none}}',
    '@media print{nav.tabs.tc-more-panel{display:none!important}}'
  ].join('\n');
  document.head.appendChild(css);

  // ---------- the menu ----------
  function ensurePanel() {
    if (panel && panel.isConnected) return panel;
    panel = document.createElement('nav');
    panel.className = 'tabs tc-more-panel';
    panel.id = 'tc-more-panel';
    panel.setAttribute('aria-label', 'More pages');
    // a choice closes the menu (the item's own handler has already run by the time the click bubbles here)
    panel.addEventListener('click', (e) => { if (e.target.closest('button')) close(false); });
    panel.addEventListener('keydown', (e) => {
      const list = visible();
      const i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0])?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (list[i - 1] || list[list.length - 1])?.focus(); }
    });
    document.body.appendChild(panel);
    return panel;
  }
  const moreBtn = () => (nav && nav.isConnected ? nav.querySelector(':scope > .tc-more-btn') : null);
  const visible = () => (panel ? [...panel.querySelectorAll('button')].filter((b) => getComputedStyle(b).display !== 'none') : []);
  const isOpen = () => !!(panel && panel.classList.contains('open'));

  function place() {
    const b = moreBtn(); if (!b || !isOpen()) return;
    const r = b.getBoundingClientRect(), pw = panel.offsetWidth, vw = document.documentElement.clientWidth;
    let left = r.right - pw; // right edge lines up with the More button
    if (left < 8) left = Math.min(r.left, vw - pw - 8);
    panel.style.left = Math.max(8, left) + 'px';
    panel.style.top = Math.round(r.bottom + 4) + 'px';
  }
  function open() {
    const b = moreBtn(); if (!b) return;
    sync();
    if (!visible().length) return;
    panel.classList.add('open'); b.setAttribute('aria-expanded', 'true');
    place();
    const on = panel.querySelector('button.on'); (on || visible()[0]).focus({preventScroll: true});
  }
  function close(refocus) {
    if (!isOpen()) return;
    panel.classList.remove('open');
    const b = moreBtn(); if (b) { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus({preventScroll: true}); }
  }

  // More button: handled at window level (capture) so the tab bar's own click listeners never see it as "another tab"
  window.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.tc-more-btn');
    if (b) { e.preventDefault(); e.stopPropagation(); if (isOpen()) close(false); else open(); return; }
    if (isOpen() && !e.target.closest('#tc-more-panel')) close(false);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(true); });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, {passive: true});

  // ---------- keep the tab bar and the menu in step ----------
  function sync() {
    const n = document.querySelector('#app nav.tabs');
    if (!n) { close(false); if (panel) panel.replaceChildren(); nav = null; return; }
    const p = ensurePanel();
    if (n !== nav) { nav = n; close(false); p.replaceChildren(); } // the app redrew the page: start the menu afresh
    // educators get their own tab bar with none of these pages
    if (n.dataset.edu === '1') { if (p.firstChild) p.replaceChildren(); const b = moreBtn(); if (b) b.remove(); return; }
    // move the menu pages out of the tab bar (a fresh copy replaces an older one)
    for (const b of n.querySelectorAll('button')) {
      if (!isItem(b)) continue;
      const k = rank(b), dup = [...p.children].find((x) => x !== b && rank(x) === k);
      if (dup) dup.remove();
      p.appendChild(b);
    }
    // menu order
    const kids = [...p.children];
    const sorted = [...kids].sort((a, b) => rank(a) - rank(b));
    if (sorted.some((x, i) => x !== kids[i])) sorted.forEach((x) => p.appendChild(x));
    // the More button, always after the last tab
    let m = moreBtn();
    if (!m) {
      m = document.createElement('button');
      m.type = 'button'; m.className = 'tc-more-btn';
      m.setAttribute('aria-haspopup', 'true'); m.setAttribute('aria-expanded', 'false'); m.setAttribute('aria-controls', 'tc-more-panel');
      m.innerHTML = 'More <span class="tc-caret" aria-hidden="true">▾</span>';
      n.appendChild(m);
    }
    const tabs = [...n.children].filter((x) => x.tagName === 'BUTTON');
    if (tabs[tabs.length - 1] !== m) tabs[tabs.length - 1].after(m);
    const show = visible().length > 0;
    if (m.hidden === show) m.hidden = !show;
    if (!show) close(false);
    // underline More while one of its pages is open
    const on = !!p.querySelector('button.on');
    if (m.classList.contains('on') !== on) m.classList.toggle('on', on);
  }

  let pending = false;
  new MutationObserver(() => { try { sync(); } catch (e) { console.warn('More menu:', e); } })
    .observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
  // also after any stylesheet that hides a tab for a role (e.g. Export for reps) has loaded
  window.addEventListener('load', () => { if (!pending) { pending = true; setTimeout(() => { pending = false; try { sync(); } catch (e) { /* never break the page */ } }, 300); } });
  window.TCMore = {sync, open, close};
})();
