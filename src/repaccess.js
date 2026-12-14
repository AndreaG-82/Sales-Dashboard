/* Rep access rules (screens). Reps only ever see their own clients (enforced in the database by rep code) and cannot
   export data: no Export to Excel tab and no Follow-up Excel download. Their own call cycle PDF on the Call cycle page stays.
   Client types and their % are set by managers and admins only (also enforced in the database).
   The export data functions in the database return nothing to reps as well, so this is a second lock, not the only one. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  const isRep = () => { const a = A(); return !!(a && a.S && a.S.me && a.S.me.role === 'rep'); };
  let styled = false;

  function apply() {
    if (!isRep()) return;
    if (!styled) {
      const css = document.createElement('style'); css.id = 'rep-access';
      css.textContent = 'nav.tabs button[data-tab="export"],button#fx{display:none!important}';
      document.head.appendChild(css); styled = true;
    }
    const {S, render} = A();
    if (S.tab === 'export') { S.tab = 'dash'; if (typeof render === 'function') render(); }
  }

  // any Excel download is refused for reps, whichever screen asks for it
  (function guardWrite() {
    const X = window.XLSX; if (!X || !X.writeFile) return setTimeout(guardWrite, 300);
    if (X.writeFile.__repGuard) return;
    const orig = X.writeFile;
    const w = function () {
      if (isRep()) throw new Error('Exports are not available for reps. You can download your call cycle as a PDF on the Call cycle page.');
      return orig.apply(this, arguments);
    };
    Object.keys(orig).forEach((k) => { w[k] = orig[k]; });
    w.__repGuard = true;
    X.writeFile = w;
    // other add-ons may wrap writeFile later; they call through to this guard, so it always runs
  })();

  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 30); }).observe(document.documentElement, {childList: true, subtree: true});
})();
