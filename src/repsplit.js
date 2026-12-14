/* Split by rep (e.g. DIS-CHEM PHARMACIES LTD, THE SORBET EXPERIENCE (PTY) LTD (CORPORATE STORES)).
   The extract processor shows the head accounts listed in TCProcess.REP_SPLIT as one client per rep code ("<head>-<rep code>")
   for every brand bought through more than one rep code. This add-on:
   - keeps those head accounts out of the main & colour split for the split brands (the split is read by head account),
   - lists the split on the Data page after processing, so the admin can check it before publishing, and
   - shows managers the goal entered on the head line before the split (table rep_split_goals: unallocated, not counted)
     beside each rep copy's goal box on Planning and the client dashboard, until that rep enters their own goal.
   Client types are copied from the head line to each rep copy in the database when the copy is first published. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  const RS = {parked: null, loading: null, cdMonth: null, checked: null};

  const css = document.createElement('style');
  css.textContent = `.rs-old{font-size:.72rem;color:#8a6d00;background:#fff4c2;border-radius:8px;padding:1px 7px;margin-top:3px;display:inline-block;white-space:normal;max-width:16rem;text-align:left}
  #rs-check ul{margin:.3rem 0 0 1.1rem;padding:0}#rs-check li{margin:.1rem 0}`;
  document.head.appendChild(css);

  // ---------- processing: leave split brand lines out of the main & colour split ----------
  (function hookProcess() {
    const P = window.TCProcess;
    if (!P || !P.processExtract || !P.processExtract.sepHooked || !P.REP_SPLIT) return setTimeout(hookProcess, 200);
    if (P.processExtract.rsHooked) return;
    const orig = P.processExtract;
    P.processExtract = async function () {
      const res = await orig.apply(this, arguments);
      try { tidySplit(res); } catch (e) { console.warn('Split by rep:', e); }
      return res;
    };
    P.processExtract.rsHooked = true; P.processExtract.sepHooked = true; P.processExtract.csHooked = true;
  })();
  function tidySplit(res) {
    if (!res || !Array.isArray(res.accountSplit) || !res.stats || !res.stats.repSplitAccounts) return;
    const drop = new Set();
    res.stats.repSplitAccounts.forEach((h) => h.splitBrands.forEach((b) => drop.add(b + '|' + h.account)));
    if (!drop.size) return;
    let rows = res.accountSplit.filter((r) => !drop.has(r.brand + '|' + r.account));
    const withColour = new Set(rows.filter((r) => r.kind === 'colour').map((r) => r.brand + '|' + r.account));
    rows = rows.filter((r) => withColour.has(r.brand + '|' + r.account));
    res.accountSplit = rows;
    if (res.stats) res.stats.accountSplitLines = rows.length;
  }

  // ---------- Data page: what was split ----------
  function scanData() {
    const app = A(); if (!app || !app.S) return;
    const res = app.S.proc && app.S.proc.res, pm = document.getElementById('pm');
    if (!res || !pm || RS.checked === res || document.getElementById('rs-check')) return;
    RS.checked = res;
    const list = (res.stats && res.stats.repSplitAccounts) || [], esc = app.esc, rand = app.rand;
    const el = document.createElement('div'); el.id = 'rs-check'; el.className = 'msg';
    if (!list.length) {
      el.textContent = 'Split by rep: none of the listed accounts (' + window.TCProcess.REP_SPLIT.join('; ') + ') bought in this extract\u2019s period.';
    } else {
      el.innerHTML = '<b>Split by rep code</b> (brands bought through more than one rep): ' + list.map((h) => {
        const live = h.copies.filter((c) => c.brands.length);
        return `<div style="margin-top:.4rem"><b>${esc(h.client)}</b> (${esc(h.account)})${h.splitBrands.length ? ' \u2013 split: ' + esc(h.splitBrands.join(', ')) : ' \u2013 nothing to split'}` +
          (live.length ? '<ul>' + live.map((c) => `<li>${esc(c.client)}: ${esc(c.brands.join(', '))} \u00b7 this FY ${rand(c.cy)} \u00b7 last year ${rand(c.py)}</li>`).join('') + '</ul>' : '') +
          (h.headBrands.length ? `<div class="mini">Stays on ${esc(h.account)}: ${esc(h.headBrands.join(', '))}</div>` : '') + '</div>';
      }).join('') + '<div class="mini" style="margin-top:.3rem">Each rep row gets the client type set on the account before the split. Goals set before the split are kept as unallocated for managers until each rep enters their own.</div>';
    }
    pm.before(el);
  }

  // ---------- goals set before the split (managers, admins and executives can read them) ----------
  function loadParked() {
    if (RS.loading) return RS.loading;
    RS.loading = (async () => {
      const {data, error} = await A().sb.from('rep_split_goals').select('account,brand,month,goal').order('account');
      if (error) throw error;
      const m = new Map(); (data || []).forEach((r) => m.set(r.account + '|' + r.brand + '|' + r.month, Number(r.goal)));
      RS.parked = m; schedule(); return m;
    })().catch((e) => { console.warn('Split by rep goals:', e); RS.parked = new Map(); return RS.parked; });
    return RS.loading;
  }
  const headOf = (acc) => { const P = window.TCProcess; const i = String(acc || '').lastIndexOf('-'); return i > 0 && P && P.REP_SPLIT ? acc.slice(0, i) : null; };
  function markGoals() {
    const app = A(); if (!app || !app.S || !RS.parked || !RS.parked.size) return;
    const S = app.S;
    document.querySelectorAll('input.pg[data-acc][data-brand]:not([data-rs]), input.bgi[data-brand]:not([data-rs])').forEach((inp) => {
      inp.dataset.rs = '1';
      const acc = inp.classList.contains('pg') ? inp.dataset.acc : S.client, head = headOf(acc); if (!head) return;
      const month = inp.classList.contains('pg') ? S.pmonth : (RS.cdMonth || (S.settings && String(S.settings.as_at || '').slice(0, 7)));
      const g = RS.parked.get(head + '|' + inp.dataset.brand + '|' + month); if (g == null) return;
      const tip = document.createElement('div'); tip.className = 'rs-old';
      tip.textContent = 'Before the split by rep: ' + app.rand(g) + ' for all reps together (unallocated, not counted). Enter this rep\u2019s own goal.';
      const show = () => { tip.style.display = String(inp.value || '').trim() === '' ? '' : 'none'; };
      inp.addEventListener('input', show); show();
      (inp.closest('.cs-split') || inp).insertAdjacentElement('afterend', tip);
    });
  }

  // remember the month of the client dashboard goal form
  (function hookExtras() {
    // wait for the main & colour hook so both keep working
    const P = window.TCPlan; if (!P || !P.clientExtras || !P.clientExtras.csHooked) return setTimeout(hookExtras, 200);
    if (P.clientExtras.rsHooked) return;
    const orig = P.clientExtras;
    P.clientExtras = function (main, account, month) { RS.cdMonth = month; schedule(); return orig.apply(this, arguments); };
    P.clientExtras.rsHooked = true; P.clientExtras.csHooked = true;
  })();

  let t = null;
  function schedule() {
    clearTimeout(t);
    t = setTimeout(() => {
      try { scanData(); } catch (e) { console.warn('Split by rep:', e); }
      const app = A(); if (!app || !app.S || !app.sb) return;
      if (!RS.parked) { if (app.S.me) loadParked(); return; }
      try { markGoals(); } catch (e) { console.warn('Split by rep goals:', e); }
    }, 150);
  }
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true});
})();
