/* Separate customers (e.g. SPLUSH INTERNATIONAL (PTY) LTD - TAKEALOT and - OLAPLEX TAKEALOT).
   The extract processor shows the customers listed in TCProcess.SEPARATE as their own clients, keyed by CustomerCode,
   instead of folding them into their head account. This add-on:
   - keeps them out of the head account's main & colour split (the split is read from the extract by head account), and
   - lists them on the Data page after processing, so the admin can check them before publishing.
   Their client type (Pure Player) is set in the database when they are first published; managers can still change it. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  let checked = null;

  (function hookProcess() {
    const P = window.TCProcess;
    // wait for the main & colour hook so this one runs after it
    if (!P || !P.processExtract || !P.processExtract.csHooked || !P.separateKey) return setTimeout(hookProcess, 200);
    if (P.processExtract.sepHooked) return;
    const orig = P.processExtract;
    P.processExtract = async function () {
      const res = await orig.apply(this, arguments);
      try { tidySplit(res, P); } catch (e) { console.warn('Separate customers:', e); }
      return res;
    };
    P.processExtract.sepHooked = true;
    P.processExtract.csHooked = true;
  })();

  function tidySplit(res, P) {
    if (!res || !Array.isArray(res.accountSplit)) return;
    const sep = new Set(P.SEPARATE.map(P.normName));
    const isSep = (name) => sep.has(P.normName(name));
    let rows = res.accountSplit.filter((r) => !isSep(r.sub_name));
    // a brand line keeps its split only while it still has a colour account
    const withColour = new Set(rows.filter((r) => r.kind === 'colour').map((r) => r.brand + '|' + r.account));
    rows = rows.filter((r) => withColour.has(r.brand + '|' + r.account));
    res.accountSplit = rows;
    if (Array.isArray(res.colourAccounts)) res.colourAccounts = res.colourAccounts.filter((c) => !isSep(c.name));
    if (res.stats) { res.stats.accountSplitLines = rows.length; if (res.colourAccounts) res.stats.colourAccounts = res.colourAccounts.length; }
  }

  // Data page: list the separately shown customers found in the processed extract
  function scan() {
    const app = A(); if (!app || !app.S) return;
    const res = app.S.proc && app.S.proc.res, pm = document.getElementById('pm');
    if (!res || !pm || checked === res || document.getElementById('sep-check')) return;
    checked = res;
    const st = res.stats || {}, list = st.separateAccounts || [], esc = app.esc;
    const el = document.createElement('div'); el.id = 'sep-check'; el.className = 'msg';
    if (!st.customerColumns) {
      el.className = 'msg err';
      el.textContent = 'Separate customers: this extract has no CustomerName column, so the Takealot accounts stay under SPLUSH INTERNATIONAL (PTY) LTD.';
    } else if (!list.length) {
      el.textContent = 'Separate customers: none of the listed customers (' + window.TCProcess.SEPARATE.join('; ') + ') bought in this extract\u2019s period.';
    } else {
      el.innerHTML = '<b>Shown as separate clients:</b> ' + list.map((s) => `${esc(s.client)} (${esc(s.account)})${s.brands.length ? ' \u2013 ' + esc(s.brands.join(', ')) : ''}`).join('; ') +
        '. They start as No rep, with client type Pure Player.';
    }
    pm.before(el);
  }
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 150); }).observe(document.documentElement, {childList: true, subtree: true});
})();
