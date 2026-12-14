/* Twincare Sales Dashboard: every rep on the CFM cheat sheet.
   When an admin chooses the CFM cheat sheet on Data & extract, its REP NAME tab (rep code, rep name) is saved in full
   (table cheat_reps, RPC save_cheat_reps), so reps without sales are known too. The Brands tab lists them under their brand
   (planning.js, RPC brand_extra_reps). Loaded right after processor.js (wraps TCProcess.readCheatSheet); uses window.TCApp at run time. */
(() => {
  'use strict';
  const A = () => window.TCApp;

  // ---------- 1. keep the cheat sheet's rep list ----------
  const P = window.TCProcess;
  if (P && typeof P.readCheatSheet === 'function' && !P.__cheatReps) {
    const orig = P.readCheatSheet;
    P.readCheatSheet = function () {
      const res = orig.apply(this, arguments);
      try { save(res && res.reps); } catch (e) { /* the refresh itself must never fail because of this */ }
      return res;
    };
    P.__cheatReps = true;
  }
  async function save(reps) {
    const app = A();
    if (!reps || !app || !app.sb || !app.S || !app.S.me || app.S.me.role !== 'admin') return;
    const rows = Object.entries(reps).map(([c, n]) => ({c: String(c).trim(), n: String(n == null ? '' : n).trim()})).filter((r) => r.c);
    if (!rows.length) return;
    const {error} = await app.sb.rpc('save_cheat_reps', {p: rows});
    if (error) console.warn('Cheat-sheet rep list not saved:', error.message);
  }

})();
