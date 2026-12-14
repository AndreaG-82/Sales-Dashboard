/* Twincare Sales Dashboard: data agent + accuracy agent.
   Before publishing: checks the processed extract (reconciliation, dates, mappings, changes vs live data); serious issues block publishing,
   minor ones must be ticked off. After publishing: runs the server accuracy check (run_data_checks) and records a report.
   Admins and managers see the latest result as a badge in the header. Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const sum = (arr, f) => arr.reduce((s, r) => s + (Number(r[f]) || 0), 0);
  const R = (v) => 'R ' + Math.round(v).toLocaleString('en-ZA');

  // ---------- pre-publish checks on the processed extract ----------
  function preChecks(res) {
    const {S} = A(), out = [], add = (level, check, detail) => out.push({level, check, detail});
    const m = res.meta, s = res.stats, c = res.clients, cm = res.clientMonthly || [], ml = res.monthly || [], pl = res.productLines || [];
    if (!c.length) add('fail', 'Client lines found', 'None; the extract or cheat sheet is wrong');
    const d1 = Math.abs(sum(c, 'py') - sum(cm, 'py')) + Math.abs(sum(c, 'cy') - sum(cm, 'cy')) + Math.abs(sum(c, 'prev_fy') - sum(cm, 'pfy'));
    add(d1 <= 1 ? 'pass' : 'fail', 'Client totals = client monthly totals', 'Difference ' + R(d1));
    const d2 = Math.abs(sum(ml, 'py') + sum(ml, 'cy') + sum(ml, 'pfy') - sum(cm, 'py') - sum(cm, 'cy') - sum(cm, 'pfy'));
    add(d2 <= 1 ? 'pass' : 'fail', 'Brand monthly totals = client monthly totals', 'Difference ' + R(d2));
    if (s.hasProducts) {
      const mk = m.as_at.slice(0, 7), mo = Number(m.as_at.slice(5, 7));
      const d3 = Math.abs(sum(pl.filter((p) => p.period === 'CY' && p.month === mk), 'value') - sum(cm.filter((x) => x.month_no === mo), 'cy'));
      add(d3 <= 1 ? 'pass' : 'fail', `Product lines = monthly total (${mk})`, 'Difference ' + R(d3));
    } else add('warn', 'Product detail', 'ProductCode, ProductName or ActualQuantity column missing; product views will be empty');
    const today = new Date().toISOString().slice(0, 10);
    if (m.as_at > today) add('fail', 'Data date', `Data to ${m.as_at} is in the future`);
    else {
      const age = Math.round((Date.parse(today) - Date.parse(m.as_at)) / 864e5);
      add(age > 10 ? 'warn' : 'pass', 'Data date', `Data to ${m.as_at} (${age} days old)`);
    }
    if (S.settings.as_at && m.as_at < S.settings.as_at) add('warn', 'Newer than live data', `This extract runs to ${m.as_at}, but the live data already runs to ${S.settings.as_at}`);
    const unmapped = s.unmapped.filter((u) => Math.abs(u.value) >= 1000);
    add(unmapped.length ? 'warn' : 'pass', 'All item groups mapped to a brand', unmapped.length ? unmapped.map((u) => `${u.group} ${R(u.value)}`).join(', ') + ' left out' : 'Nothing material left out');
    const unnamed = [...new Set(c.filter((x) => x.rep === 'Rep ' + x.rep_code).map((x) => x.rep_code))];
    add(unnamed.length ? 'warn' : 'pass', 'Every rep code has a name', unnamed.length ? unnamed.join(', ') + ' (add to REP NAME tab)' : 'All named');
    add(s.brandsWithoutGrowth.length ? 'warn' : 'pass', 'Every brand has a growth %', s.brandsWithoutGrowth.join(', ') || 'All set');
    add(s.brandsWithoutClass.length ? 'warn' : 'pass', 'Every brand has class thresholds', s.brandsWithoutClass.join(', ') || 'All set');
    // previous-year figures should not move within the same financial year
    if (S.rows.length && S.settings.fy_label === m.fy_label) {
      const live = new Map(), next = new Map();
      for (const r of S.rows) live.set(r.brand, (live.get(r.brand) || 0) + r.prev_fy);
      for (const r of c) next.set(r.brand, (next.get(r.brand) || 0) + r.prev_fy);
      const moved = [...live].filter(([b, v]) => next.has(b) && v > 0 && Math.abs(next.get(b) - v) / v > 0.005).map(([b, v]) => `${b} ${((next.get(b) / v - 1) * 100).toFixed(1)}%`);
      add(moved.length ? 'warn' : 'pass', 'Previous-year figures unchanged', moved.length ? 'Changed: ' + moved.join(', ') + ' (check the extract and cheat sheet)' : 'Stable for the brands you can see');
    }
    const noRep = sum(c.filter((x) => x.rep_code === 'NOREP'), 'cy') / (sum(c, 'cy') || 1) * 100;
    add(noRep <= 10 ? 'pass' : 'warn', '"No rep" share of this year', noRep.toFixed(1) + '% before saved assignments are re-applied');
    return out;
  }
  const icon = {pass: '✓', warn: '!', fail: '✕'};
  const listHtml = (checks) => `<ul class="agent-list">${checks.map((x) => `<li class="${x.level}"><span class="ai">${icon[x.level]}</span><b>${A().esc(x.check)}</b> <span class="mini">${A().esc(x.detail)}</span></li>`).join('')}</ul>`;

  function guardPublish() {
    const btn = document.getElementById('fpub'), {S} = A();
    if (!btn || btn.dataset.agent || !S.proc) return;
    btn.dataset.agent = '1';
    const checks = preChecks(S.proc.res), fails = checks.filter((x) => x.level === 'fail'), warns = checks.filter((x) => x.level === 'warn');
    const box = document.createElement('div'); box.className = 'agent-box'; box.id = 'agent-pre';
    box.innerHTML = `<h3 class="h3">Accuracy agent: ${fails.length ? 'publishing blocked' : warns.length ? 'review the warnings' : 'all checks passed'}</h3>${listHtml(checks)}
      ${fails.length ? '<p class="msg err">Fix the extract or cheat sheet and process again. Nothing has been changed.</p>' : warns.length ? '<label class="agent-ok"><input type="checkbox" id="agent-ack"> I have reviewed these warnings and want to publish</label>' : ''}`;
    btn.closest('.tools').before(box);
    if (fails.length) { btn.disabled = true; btn.title = 'Blocked by the accuracy agent'; }
    else if (warns.length) { btn.disabled = true; document.getElementById('agent-ack').onchange = (e) => { btn.disabled = !e.target.checked; }; }
  }

  // ---------- after publishing / on the Data tab: server checks ----------
  let last = null, badgeLoaded = false, ranFor = '';
  async function loadLast() {
    const {sb} = A();
    const {data} = await sb.from('data_checks').select('*').order('run_at', {ascending: false}).limit(1);
    last = data && data[0] ? data[0] : null; badgeLoaded = true; badge();
  }
  async function runServer(box) {
    const {sb} = A();
    if (box) box.innerHTML = '<div class="tc-loading">Accuracy agent checking the live data…</div>';
    const {data, error} = await sb.rpc('run_data_checks');
    if (error) { if (box) box.innerHTML = `<p class="msg err">Check failed to run: ${A().esc(error.message)}</p>`; return; }
    await loadLast(); showReport(box);
  }
  function showReport(box) {
    if (!box) return;
    const {esc, fmtDate} = A();
    if (!last) { box.innerHTML = '<h2>Accuracy check</h2><p class="note">No check has run yet.</p><button class="btn" id="agent-run">Run checks now</button>'; }
    else {
      const t = new Date(last.run_at).toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
      box.innerHTML = `<h2>Accuracy check: <span class="agent-st ${last.status}">${last.status === 'pass' ? 'Passed' : last.status === 'warn' ? 'Passed with warnings' : 'Failed'}</span></h2>
        <p class="note">Live data to ${last.as_at ? esc(fmtDate(last.as_at)) : '–'} · checked ${esc(t)} by ${esc(last.run_by)}. Reconciliations must match to the rand; warnings point to cheat-sheet or rep fixes.</p>
        ${listHtml(last.report)}<button class="btn ghost" id="agent-run">Run checks now</button>`;
    }
    box.querySelector('#agent-run').onclick = () => runServer(box);
  }
  function dataTab() {
    const {S} = A();
    if (S.tab !== 'data') return;
    const main = document.getElementById('main'); if (!main) return;
    const pm = document.getElementById('pm'), justPublished = pm && /^Published/.test(pm.textContent) && ranFor !== pm.textContent;
    let box = document.getElementById('agent-report');
    if (box && !justPublished) return;
    if (!box) {
      box = document.createElement('section'); box.className = 'card'; box.id = 'agent-report';
      const first = main.querySelector('section.card:nth-of-type(2)'); if (first) first.after(box); else main.prepend(box);
    }
    if (justPublished) { ranFor = pm.textContent; runServer(box); }
    else if (badgeLoaded) showReport(box); else loadLast().then(() => showReport(box));
  }
  function badge() {
    const {S} = A();
    if (!S.me || !['admin', 'manager'].includes(S.me.role)) return;
    const who = document.querySelector('header.hd .who'); if (!who) return;
    if (!badgeLoaded) { badgeLoaded = true; loadLast(); return; }
    let b = document.getElementById('agent-badge');
    if (!last) { if (b) b.remove(); return; }
    const txt = last.status === 'pass' ? '✓ Data checked' : last.status === 'warn' ? '! Data check: warnings' : '✕ Data check failed';
    if (b && b.textContent === txt) return; // unchanged: don't touch the page (avoids re-triggering the observer)
    if (!b) { b = document.createElement('span'); b.id = 'agent-badge'; who.after(b); }
    b.className = 'agent-badge ' + last.status; b.textContent = txt;
    b.title = 'Accuracy agent, ' + new Date(last.run_at).toLocaleString('en-ZA');
  }
  // the publish message appears just after the Data tab re-renders, so look again shortly after each change
  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S.me) return;
    guardPublish(); badge();
    if (!tick) tick = setTimeout(() => { tick = null; guardPublish(); dataTab(); badge(); }, 120);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCAgents = {preChecks, runServer};
})();
