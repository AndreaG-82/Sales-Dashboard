/* Twincare Sales Dashboard: month module.
   SA working days, "My month" (target, planned, actual, daily rate), Planning list (bulk client goals with suggestions),
   Follow-up (goal/plan clients behind pace, with call-report follow-up notes and next booked visits), No rep assignment, and rep-target suggestions on the Brands tab. Uses window.TCApp.
   Client goals are per brand (client_brand_goals); a client's goal = the sum of its brand goals for the brands in view. */
(() => {
  'use strict';
  const A = () => window.TCApp;

  // ---------- South African public holidays (Public Holidays Act; a Sunday holiday moves to Monday) ----------
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function easter(y) { // Anonymous Gregorian algorithm
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  const hcache = new Map();
  function holidays(y) {
    if (hcache.has(y)) return hcache.get(y);
    const s = new Set();
    for (const [m, d] of [[1, 1], [3, 21], [4, 27], [5, 1], [6, 16], [8, 9], [9, 24], [12, 16], [12, 25], [12, 26]]) {
      const dt = new Date(y, m - 1, d); s.add(iso(dt));
      if (dt.getDay() === 0) { const mon = new Date(y, m - 1, d + 1); s.add(iso(mon)); }
    }
    const e = easter(y);
    s.add(iso(new Date(e.getFullYear(), e.getMonth(), e.getDate() - 2))); // Good Friday
    s.add(iso(new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1))); // Family Day
    hcache.set(y, s); return s;
  }
  // once-off holidays declared by government (e.g. election day), kept by admins on the Data & extract tab
  let exCache = {raw: null, set: new Set()};
  function extraHolidays() {
    const raw = (window.TCApp && window.TCApp.S.settings.extra_holidays) || '';
    if (raw !== exCache.raw) exCache = {raw, set: new Set(raw.split(/[\s,;]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)))};
    return exCache.set;
  }
  const isWork = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !holidays(d.getFullYear()).has(iso(d)) && !extraHolidays().has(iso(d));
  // working days in month (y, m 1-12) between day a and day b inclusive
  function wd(y, m, a = 1, b = 31) {
    const last = new Date(y, m, 0).getDate(); let n = 0;
    for (let d = Math.max(1, a); d <= Math.min(last, b); d++) if (isWork(new Date(y, m - 1, d))) n++;
    return n;
  }
  // FY months elapsed to the data date, counting the last month by working days (e.g. 8.5)
  function elapsed(st) {
    const M = Number(st.months) || 0;
    if (!st.as_at || !M) return M;
    const [y, m, d] = st.as_at.split('-').map(Number);
    const tot = wd(y, m), done = wd(y, m, 1, d);
    return tot ? Math.round((M - 1 + Math.min(1, done / tot)) * 100) / 100 : M;
  }
  // working-day position of a month key: total, done (to the data date), left (from today)
  function monthDays(key) {
    const {S} = A();
    const [y, m] = key.split('-').map(Number), tot = wd(y, m);
    const asAt = S.settings.as_at || '', ak = asAt.slice(0, 7);
    const done = key < ak ? tot : key > ak ? 0 : wd(y, m, 1, Number(asAt.slice(8)));
    const now = new Date(), nk = iso(now).slice(0, 7);
    const left = key < nk ? 0 : key > nk ? tot : wd(y, m, now.getDate(), 31);
    return {tot, done, left};
  }

  // ---------- shared data helpers ----------
  async function pageAll(build) {
    const out = [], size = 1000;
    for (let from = 0; ; from += size) {
      const {data, error} = await build().range(from, from + size - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    return out;
  }
  const monthNo = (k) => Number(k.slice(5));
  const inData = (k) => { const {fyMonths, months} = A(); const i = fyMonths().findIndex((x) => x.key === k); return i >= 0 && i < months(); };
  const lyLabel = (k) => { const {ymLabel} = A(); const [y, m] = k.split('-').map(Number); return ymLabel(`${y - 1}-${String(m).padStart(2, '0')}`); };
  const monthSelect = (id, val) => { const {ymLabel, nowKey} = A(); const cur = nowKey(); return `<select id="${id}">${window.TCPlan.monthOptions().map((o) => `<option value="${o}" ${o === val ? 'selected' : ''}>${ymLabel(o)}${o === cur ? ' (this month)' : ''}</option>`).join('')}</select>`; };
  const pickMonth = (k) => { const {nowKey} = A(); const o = window.TCPlan.monthOptions(); return k && o.includes(k) ? k : o.includes(nowKey()) ? nowKey() : o[o.length - 1]; };
  const persons = () => { const {S} = A(); return [...new Set(S.rows.filter((r) => r.rep_code !== 'NOREP').map((r) => r.rep))].sort((a, b) => a.localeCompare(b)); };
  // client lines in scope: brand chip + selected person (reps only ever see their own)
  const scopeRows = (person) => { const {S} = A(); return S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!person || r.rep === person)); };
  async function monthData(key) {
    const {sb} = A();
    const [cm, g, bg, n] = await Promise.all([
      pageAll(() => sb.from('client_monthly').select('brand,account,rep_code,cy,pfy').eq('month_no', monthNo(key)).order('account').order('brand')),
      pageAll(() => sb.from('client_goals').select('account,goal,brands,unallocated').eq('month', key).eq('unallocated', true).order('account')),
      pageAll(() => sb.from('client_brand_goals').select('account,brand,goal').eq('month', key).order('account').order('brand')),
      pageAll(() => sb.from('client_notes').select('account,kind,body,created_at').eq('month', key).order('account'))
    ]);
    const acc = new Map();
    for (const c of cm) { const k = c.account + '|' + c.brand; acc.set(k, {cy: Number(c.cy || 0), ly: Number(c.pfy || 0)}); }
    const notes = new Map(); for (const x of n) { if (!notes.has(x.account)) notes.set(x.account, []); notes.get(x.account).push(x); }
    // legacy = a total set before goals went per brand (replaced as soon as brand goals are saved for that client and month)
    const bgoals = new Map(bg.map((x) => [x.account + '|' + x.brand, Number(x.goal)])), bsum = new Map();
    for (const x of bg) bsum.set(x.account, (bsum.get(x.account) || 0) + Number(x.goal));
    const legacy = new Map(g.map((x) => [x.account, Math.round((Number(x.goal) - (bsum.get(x.account) || 0)) * 100) / 100]).filter((x) => x[1] > 0.005));
    return {acc, bgoals, legacy, notes};
  }
  // per-account month figures for the given client lines
  function perAccount(rows, md, key) {
    const {r2} = A(); const has = inData(key), m = new Map();
    for (const r of rows) {
      let a = m.get(r.account);
      if (!a) { a = {account: r.account, client: r.client, reps: new Set(), ly: 0, cy: 0, sug: 0, brands: 0, bl: [], bgoal: 0, nGoal: 0}; m.set(r.account, a); }
      const v = md.acc.get(r.account + '|' + r.brand) || {cy: 0, ly: 0}, g = md.bgoals.get(r.account + '|' + r.brand);
      // suggestion: last year's same month x (1 + growth %); a manual client annual target is spread by last year's pattern,
      // or evenly over the 12 months when the client bought nothing last financial year (clienttarget.js)
      const sg = window.TCClientTargets ? window.TCClientTargets.monthSug(r, v.ly) : v.ly * (1 + (r.growth_req || 0));
      a.ly += v.ly; a.cy += v.cy; a.sug += sg; a.brands++;
      a.bl.push({brand: r.brand, ly: v.ly, raw: Math.max(0, sg), fixed: !!(window.TCClientTargets && window.TCClientTargets.get(r.brand, r.account)),
        sug: Math.max(0, Math.round(sg / 100) * 100), goal: g == null ? null : g});
      if (g != null) { a.bgoal += g; a.nGoal++; }
      if (r.rep !== 'No rep') a.reps.add(r.rep);
    }
    // an old unallocated total counts only when no brand chip is selected
    const {S} = A();
    return [...m.values()].map((a) => {
      const legacy = !S.f.brand && md.legacy.has(a.account) ? md.legacy.get(a.account) : 0;
      return {...a, ly: r2(a.ly), cy: has ? r2(a.cy) : null, sug: Math.max(0, Math.round(a.sug / 100) * 100), legacy,
        bl: a.bl.sort((x, y) => x.brand.localeCompare(y.brand)),
        goal: a.nGoal || legacy ? r2(a.bgoal + legacy) : null, notes: md.notes.get(a.account) || [], rep: [...a.reps].sort().join(', ') || 'No rep'};
    });
  }
  const personFilter = (S, id) => S.me.role === 'rep' ? '' : `<label>Rep <select id="${id}"><option value="">All reps</option>${persons().map((p) => `<option ${p === S.mperson ? 'selected' : ''}>${A().esc(p)}</option>`).join('')}</select></label>`;

  // ---------- month targets (shared by My month and Planning) ----------
  // True monthly target per brand for the client lines in view: the brand target for managers, executives and admins looking
  // at all reps, otherwise the sum of the rep targets of the rep codes in view; manual where saved, otherwise calculated
  // (last year's same month x (1 + brand growth %)).
  function monthTargets(rows, person, key, rt, bt) {
    const {S, r2} = A(), TT = window.TCTargets, useBrand = !person && S.me.role !== 'rep';
    const bMan = new Map(bt.map((x) => [x.brand, Number(x.target)])), rMan = new Map(rt.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)]));
    const tOf = (b) => {
      if (useBrand) return TT.brandTarget(b, key, bMan);
      const parts = [...new Set(rows.filter((r) => r.brand === b && r.rep_code !== 'NOREP').map((r) => r.rep_code))].map((c) => TT.repTarget(b, c, key, rMan));
      return {value: r2(parts.reduce((s, x) => s + x.value, 0)), manual: parts.some((x) => x.manual)};
    };
    const brands = [...new Set(rows.map((r) => r.brand))].sort();
    const tBy = new Map(brands.map((b) => [b, tOf(b)]));
    const target = r2([...tBy.values()].reduce((s, x) => s + x.value, 0));
    const nMan = [...tBy.values()].filter((x) => x.manual).length;
    return {useBrand, tBy, target, nMan, brands};
  }
  // Planning suggestions follow the month's true target, brand by brand: a client with a manager-set annual target keeps its
  // share of that target, and the rest of the brand (or rep) target is spread over the other clients in proportion to their
  // own suggestion (last year's same month x (1 + growth %)), in whole R 100s that add up exactly (largest remainder).
  // Where none of those clients bought in the same month last year there is nothing to spread by, so that part is reported.
  function scaleToTarget(accs, tBy) {
    const {r2} = A(), lines = new Map(), out = new Map();
    for (const a of accs) for (const x of a.bl) { if (!lines.has(x.brand)) lines.set(x.brand, []); lines.get(x.brand).push(x); }
    for (const [b, ls] of lines) {
      const t = tBy.get(b); if (!t) continue;
      const fixedSum = ls.filter((x) => x.fixed).reduce((s, x) => s + x.sug, 0);
      const flex = ls.filter((x) => !x.fixed), base = flex.filter((x) => x.raw > 0), baseSum = base.reduce((s, x) => s + x.raw, 0);
      const units = Math.max(0, Math.round((t.value - fixedSum) / 100));
      for (const x of flex) x.sug = 0;
      if (baseSum > 0 && units > 0) {
        const sh = base.map((x) => { const q = units * x.raw / baseSum; return {x, f: Math.floor(q), r: q - Math.floor(q)}; });
        let left = units - sh.reduce((s, y) => s + y.f, 0);
        for (const y of sh.slice().sort((p, q) => q.r - p.r || q.x.raw - p.x.raw)) { if (left <= 0) break; y.f++; left--; }
        for (const y of sh) y.x.sug = y.f * 100;
      }
      out.set(b, {unspread: baseSum > 0 ? 0 : r2(units * 100)});
    }
    for (const a of accs) a.sug = a.bl.reduce((s, x) => s + x.sug, 0);
    return out;
  }

  // ---------- My month ----------
  async function renderMyMonth(main) {
    const {S, sb, esc, rand, short, share, neg, kpi, ymLabel, brandChips, bindChips, countUp, fillMeters, fmtDate, r2, openClient} = A();
    S.mmonth = pickMonth(S.mmonth); const key = S.mmonth;
    main.innerHTML = '<div class="tc-loading">Loading your month…</div>';
    let md, rt, bt;
    try {
      [md, rt, bt] = await Promise.all([monthData(key), pageAll(() => sb.from('rep_targets').select('*').eq('month', key).order('brand')), pageAll(() => sb.from('brand_targets').select('*').eq('month', key).order('brand'))]);
    } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
    if (S.tab !== 'mymonth' || S.mmonth !== key) return;
    const person = S.me.role === 'rep' ? '' : S.mperson || '';
    const rows = scopeRows(person), has = inData(key), days = monthDays(key);
    // true monthly target per brand: manual where saved, otherwise calculated (last year's same month x (1 + growth %))
    const {useBrand, tBy, target, nMan, brands} = monthTargets(rows, person, key, rt, bt);
    const tSource = `${useBrand ? 'Brand' : 'Rep'} targets: ${nMan} of ${tBy.size} brand${tBy.size === 1 ? '' : 's'} manual, the rest calculated`;
    const accs = perAccount(rows, md, key);
    const planned = r2(accs.reduce((s, a) => s + (a.goal || 0), 0));
    const actual = has ? r2(accs.reduce((s, a) => s + a.cy, 0)) : null, ly = r2(accs.reduce((s, a) => s + a.ly, 0));
    const expected = days.tot ? r2(target * days.done / days.tot) : 0;
    const remain = actual == null ? target : Math.max(0, r2(target - actual));
    const daily = days.left ? r2(remain / days.left) : null;
    const st = S.settings;
    const perBrand = brands.map((b) => {
      const t = tBy.get(b).value, man = tBy.get(b).manual;
      const lines = rows.filter((r) => r.brand === b);
      let a = 0, l = 0; for (const r of lines) { const v = md.acc.get(r.account + '|' + b); if (v) { a += v.cy; l += v.ly; } }
      return {b, t: r2(t), man, a: has ? r2(a) : null, l: r2(l), gap: has ? r2(a - t) : null, daily: days.left && t ? r2(Math.max(0, t - (has ? a : 0)) / days.left) : null};
    });
    const focus = accs.filter((a) => a.goal != null).map((a) => ({...a, gap: r2((a.cy || 0) - a.goal)})).sort((x, y) => x.gap - y.gap).slice(0, 12);
    main.innerHTML = `
      <section><p class="sub">${esc(ymLabel(key))}: ${days.tot} working days (SA public holidays excluded). ${has ? `Sales data runs to ${esc(fmtDate(st.as_at))}: ${days.done} of ${days.tot} working days.` : 'No sales for this month in the latest extract yet.'} ${days.left ? `${days.left} working day${days.left === 1 ? '' : 's'} left from today.` : ''}</p></section>
      <div class="filters"><label>Month ${monthSelect('mm', key)}</label>${personFilter(S, 'mp')}</div>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis">
        ${kpi('Target', target ? short(target) : '–', target ? tSource : 'No sales in the same month last year to calculate from')}
        ${kpi('Actual', actual == null ? '–' : short(actual), actual == null ? 'Awaiting extract' : `${share(target ? actual / target : null)} of target`)}
        ${kpi('Expected by now', target && has ? short(expected) : '–', target && has ? `<span class="${actual < expected ? 'neg' : ''}">${short(actual - expected, true)}</span> vs pace` : 'Target × working days done')}
        ${kpi('Daily needed', daily == null ? '–' : short(daily), days.left ? `${short(remain)} left ÷ ${days.left} working days` : 'Month closed')}
        ${kpi('Planned', short(planned), `<span class="${neg(planned - target)}">${target ? short(planned - target, true) : '–'}</span> vs target · ${accs.filter((a) => a.goal != null).length} client goals`)}
        ${kpi('Same month last year', short(ly), esc(lyLabel(key)))}
      </section>
      ${target ? `<div class="meter${has && actual >= target ? ' ok' : ''}" title="Actual vs target"><i data-w="${Math.min(100, has ? actual / target * 100 : 0).toFixed(1)}%"></i></div>` : ''}
      <div class="grid">
        <section class="card"><h2>By brand</h2><p class="note">Target = the manual target where one is set, otherwise last year’s same month × (1 + brand growth %). Daily needed = (target less actual) ÷ working days left from today.</p>
          <div class="scroll"><table class="t"><thead><tr><th class="l">Brand</th><th>Target</th><th>Actual</th><th>Shortfall</th><th class="sec">Last year</th><th>Daily needed</th></tr></thead><tbody>
          ${perBrand.map((x) => `<tr><td class="l">${esc(x.b)}</td><td>${x.t ? rand(x.t) : '–'}<div class="mini">${x.man ? '<b>Manual</b>' : 'Calculated'}</div></td><td>${x.a == null ? '–' : rand(x.a)}</td><td class="${neg(x.gap)}">${x.gap == null || !x.t ? '–' : short(x.gap, true)}</td><td class="sec">${rand(x.l)}</td><td>${x.daily == null ? '–' : rand(x.daily)}</td></tr>`).join('')}
          </tbody></table></div></section>
        <section class="card"><h2>Focus clients</h2><p class="note">Clients with a goal this month, biggest gap first. Click to open.</p>
          <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th>Goal</th><th>Actual</th><th>Gap</th></tr></thead><tbody>
          ${focus.map((a) => `<tr class="click" data-acc="${esc(a.account)}"><td class="l">${esc(a.client)}<div class="mini">${esc(a.rep)}</div></td><td>${rand(a.goal)}</td><td>${a.cy == null ? '–' : rand(a.cy)}</td><td class="${neg(a.gap)}">${short(a.gap, true)}</td></tr>`).join('') || '<tr><td class="l" colspan="4">No client goals set for this month yet. Use the Planning tab.</td></tr>'}
          </tbody></table></div></section>
      </div>`;
    const redraw = () => renderMyMonth(main);
    document.getElementById('mm').onchange = (e) => { S.mmonth = e.target.value; redraw(); };
    const mp = document.getElementById('mp'); if (mp) mp.onchange = (e) => { S.mperson = e.target.value; redraw(); };
    bindChips(main, redraw);
    main.onclick = (e) => { const tr = e.target.closest('tr[data-acc]'); if (tr) openClient(tr.dataset.acc); };
    countUp(main); fillMeters(main);
  }

  // ---------- Planning list ----------
  // The month's data is kept (pcache), so searching, the brand chips and the Rep filter redraw without going back to the
  // database; opening the tab, changing the month and saving load it fresh. Search starts at 3 letters, after a short pause
  // in typing, and shows or hides the rows already on the page. It only redraws (from the kept data) when a match isn't on
  // the page yet, and then carries over anything typed but not saved (goals, Main/Colour goals, plans), so nothing is lost.
  let pcache = null;
  const PQ_MIN = 3;
  const pqOf = (v) => { const t = String(v || '').trim().toLowerCase(); return t.length >= PQ_MIN ? t : ''; };
  // unsaved entries on the Planning page: goal boxes, Main/Colour boxes (acctsplit.js) and plan notes
  function unsaved(main) {
    const out = {pg: new Map(), cs: new Map(), pn: new Map(), accs: new Set()};
    main.querySelectorAll('#tb-plan input.pg').forEach((i) => { if (!i.readOnly && i.value !== (i.dataset.old || '')) { out.pg.set(i.dataset.acc + '|' + i.dataset.brand, i.value); out.accs.add(i.dataset.acc); } });
    main.querySelectorAll('#tb-plan .cs-split').forEach((b) => b.querySelectorAll('input.cs-g').forEach((i) => { if (i.dataset.old !== undefined && i.value !== i.dataset.old) { out.cs.set(b.dataset.acc + '|' + b.dataset.brand + '|' + i.dataset.part, i.value); out.accs.add(b.dataset.acc); } }));
    main.querySelectorAll('#tb-plan input.pn').forEach((i) => { if (i.value.trim()) { out.pn.set(i.dataset.acc, i.value); out.accs.add(i.dataset.acc); } });
    return out;
  }
  function restoreUnsaved(main, c) {
    const tb = main.querySelector('#tb-plan'); if (!tb || !c) return;
    tb.querySelectorAll('input.pg').forEach((i) => { const k = i.dataset.acc + '|' + i.dataset.brand; if (c.pg.has(k)) { i.value = c.pg.get(k); i.dispatchEvent(new Event('input', {bubbles: true})); } });
    tb.querySelectorAll('input.pn').forEach((i) => { if (c.pn.has(i.dataset.acc)) i.value = c.pn.get(i.dataset.acc); });
    if (!c.cs.size) return;
    // Main/Colour boxes are added by acctsplit.js a moment after the page draws: put the values back once they are filled
    const left = new Map(c.cs); let tries = 0;
    const put = () => {
      if (!document.body.contains(tb)) return;
      tb.querySelectorAll('.cs-split').forEach((b) => b.querySelectorAll('input.cs-g').forEach((i) => {
        const k = b.dataset.acc + '|' + b.dataset.brand + '|' + i.dataset.part;
        if (left.has(k) && i.dataset.old !== undefined) { i.value = left.get(k); left.delete(k); i.dispatchEvent(new Event('input', {bubbles: true})); }
      }));
      if (left.size && ++tries < 80) setTimeout(put, 100);
    };
    put();
  }
  if (!document.getElementById('ps-css')) {
    const css = document.createElement('style'); css.id = 'ps-css';
    css.textContent = '#tb-plan tr.ps-off{display:none!important}#tb-plan.ps-q tbody tr:not(.ps-off){display:table-row!important}.ps-qon .mob-more{display:none!important}#phint{font-size:.75rem}';
    document.head.appendChild(css);
  }
  // The target card keeps the label text "Suggested total" so the Planning hero (fx.js) still finds it, and shows "Target"
  // on screen instead, on the card and in the hero.
  if (!document.getElementById('pt-css')) {
    const css = document.createElement('style'); css.id = 'pt-css';
    css.textContent = '.kpi.pl-tgt .kl .pl-lb,.fx-plh .fx-pstats>div:nth-child(2)>span{visibility:hidden;position:relative;display:inline-block}' +
      ".kpi.pl-tgt .kl .pl-lb::after,.fx-plh .fx-pstats>div:nth-child(2)>span::after{content:'Target';visibility:visible;position:absolute;left:0;top:0;white-space:nowrap}";
    document.head.appendChild(css);
  }
  async function renderPlanning(main, opt = {}) {
    const {S, sb, esc, rand, short, neg, ymLabel, brandChips, bindChips, countUp, r2, cnt} = A();
    S.pmonth = pickMonth(S.pmonth); const key = S.pmonth;
    let md, tg;
    if (opt.cached && pcache && pcache.key === key && pcache.user === S.me.email) ({md, tg} = pcache);
    else {
      main.innerHTML = '<div class="tc-loading">Loading planning list…</div>';
      try {
        const [m, rt, bt] = await Promise.all([monthData(key),
          pageAll(() => sb.from('rep_targets').select('brand,rep_code,target').eq('month', key).order('brand').order('rep_code')),
          pageAll(() => sb.from('brand_targets').select('brand,target').eq('month', key).order('brand'))]);
        md = m; tg = {rt, bt};
      } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
      pcache = {key, user: S.me.email, md, tg};
    }
    if (S.tab !== 'planning' || S.pmonth !== key) return;
    const edit = true; // every role can add goals and notes
    const person = S.me.role === 'rep' ? '' : S.mperson || '';
    const prow = scopeRows(person);
    const all = perAccount(prow, md, key).sort((a, b) => b.ly - a.ly || a.client.localeCompare(b.client));
    // suggestions spread the month's true target (the rep target, or the brand target with all reps) over the clients
    const T = monthTargets(prow, person, key, tg.rt, tg.bt), spread = scaleToTarget(all, T.tBy);
    const unspread = r2([...spread.values()].reduce((s, x) => s + x.unspread, 0));
    for (const a of all) { a.ck = String(a.client).toLowerCase(); a.ak = String(a.account).toLowerCase(); }
    // door filters, as on the Dashboard's Doors to watch (doors.js): Top 20 doors lists best to worst on last FY purchases
    const DF = window.TCDoors ? window.TCDoors.planFlags(prow) : null, door = DF ? S.pdoor || '' : '';
    if (door === 'top') all.sort((x, y) => (DF.rank(x.account) || 1e9) - (DF.rank(y.account) || 1e9));
    const match = (a, qq) => (!door || DF.has(door, a.account)) && (!qq || a.ck.includes(qq) || a.ak.includes(qq));
    const q = pqOf(S.pq);
    const want = all.filter((a) => match(a, q)).slice(0, 400), wantSet = new Set(want.map((a) => a.account));
    // rows with unsaved entries stay on the page (hidden when they don't match the search), so Save still includes them
    const keep = opt.carry ? opt.carry.accs : new Set();
    const list = all.filter((a) => wantSet.has(a.account) || keep.has(a.account));
    const countTxt = (qq, n) => `Showing ${cnt(n)} of ${cnt(all.length)} clients${door ? ` in “${window.TCDoors.planLabel(door)}”` : ''}${qq ? ` matching “${qq}”` : ''}, ${door === 'top' ? `biggest ${A().L().pfy} buyers first` : 'biggest last-year buyers first'}.`;
    const tot = (k) => r2(all.reduce((s, a) => s + (a[k] || 0), 0));
    const goalsSet = tot('goal'), toPlan = r2(T.target - goalsSet), tWho = T.useBrand ? 'Brand' : 'Rep', nB = T.tBy.size;
    const tSrc = !T.target ? 'No target: nothing bought in the same month last year' : nB === 1 ? `${tWho} target, ${T.nMan ? 'manual' : 'calculated'}` : `${tWho} targets: ${T.nMan} of ${nB} brands manual`;
    const planTxt = !T.target ? '' : toPlan > 0 ? ` · <span class="neg">${short(toPlan)} still to plan</span>` : toPlan < 0 ? ` · ${short(-toPlan)} planned above target` : ' · fully planned';
    main.innerHTML = `
      <section><p class="sub">Type each client’s ${esc(ymLabel(key))} turnover goal and, if you like, a plan or note, then click <b>Save</b> once for everything. <b>Suggested</b> spreads the month’s <b>target</b> over the clients: the ${T.useBrand ? 'brand target (choose a rep to plan against that rep’s own target)' : 'rep target'} where a manager has set one, otherwise ${esc(lyLabel(key))} × (1 + brand growth %). Each client’s share follows its ${esc(lyLabel(key))} purchases × (1 + growth %), in R 100s that add up to the target; a client with a manager-set annual target keeps its share of that target. Goals are set <b>per brand</b>; each client’s goal is the total of its brand goals.</p></section>
      <div class="filters"><label>Month ${monthSelect('pm2', key)}</label>${personFilter(S, 'pp')}${DF ? window.TCDoors.planSelect(door) : ''}<input type="search" id="pq" placeholder="Search client or account (3+ letters)" value="${esc(S.pq || '')}" autocomplete="off"><span class="msg" id="phint" aria-live="polite"></span>
        ${edit ? '<button class="btn ghost" id="pfill">Fill suggestions into empty goals</button><button class="btn red" id="psave">Save goals and notes</button><span class="msg" id="pmsg"></span>' : ''}</div>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis">
        <div class="kpi"><div class="kl">${esc(lyLabel(key))}</div><div class="kv">${short(tot('ly'))}</div><div class="ks">${cnt(all.filter((a) => a.ly > 0).length)} clients bought</div></div>
        <div class="kpi pl-tgt"><div class="kl"><span class="pl-lb">Suggested total</span></div><div class="kv">${T.target ? short(T.target) : '–'}</div><div class="ks">${esc(tSrc)}${planTxt}</div></div>
        <div class="kpi"><div class="kl">Goals set</div><div class="kv">${short(goalsSet)}</div><div class="ks">${cnt(all.filter((a) => a.goal != null).length)} of ${cnt(all.length)} clients</div></div>
      </section>
      <section class="card${q ? ' ps-qon' : ''}"><h2>Clients</h2><p class="note"><span id="pcount">${esc(countTxt(q, want.length))}</span>${S.f.brand ? ` Figures and goals are for ${esc(S.f.brand)} only.` : ''}${unspread ? ` ${short(unspread)} of the target is not in the suggestions: none of the clients without their own target bought in ${esc(lyLabel(key))}.` : ''}</p>
        <div class="scroll"><table class="t${q ? ' ps-q' : ''}" id="tb-plan"><thead><tr><th class="l">Client</th><th>${esc(lyLabel(key))}</th><th>${esc(ymLabel(key))}</th><th>Suggested</th><th>Goal</th><th class="l">${edit ? 'Add plan or note' : 'Notes'}</th></tr></thead><tbody>
        ${list.map((a) => `<tr data-pacc="${esc(a.account)}"${wantSet.has(a.account) ? '' : ' class="ps-off"'}><td class="l"><a href="#" data-open="${esc(a.account)}">${esc(a.client)}</a><div class="mini">${door === 'top' ? `#${DF.rank(a.account)} · ` : ''}${esc(a.account)} · ${esc(a.rep)}${door ? ` · ${esc(A().L().pfy)} ${rand(r2(DF.fy(a.account)))}` : ''}</div></td><td>${rand(a.ly)}</td><td>${a.cy == null ? '–' : rand(a.cy)}</td><td>${rand(a.sug)}${a.bl.length > 1 ? `<div class="mini">${a.bl.map((x) => `${esc(x.brand)} ${rand(x.sug)}`).join('<br>')}</div>` : ''}</td>
          <td>${edit ? a.bl.map((x) => `<label class="pgb"><span title="${esc(x.brand)}">${esc(x.brand)}</span><input type="text" inputmode="decimal" class="tin pg" data-acc="${esc(a.account)}" data-brand="${esc(x.brand)}" data-sug="${x.sug}" data-old="${x.goal ?? ''}" value="${x.goal ?? ''}" placeholder="–" aria-label="${esc(x.brand)} goal"></label>`).join('') + (a.bl.length > 1 ? `<div class="mini pgt" data-tot="${esc(a.account)}">Total ${a.goal == null ? '–' : rand(a.goal)}</div>` : '') : a.goal == null ? '–' : rand(a.goal)}${a.legacy ? `<div class="mini">Unallocated ${rand(a.legacy)} (old total, replaced when brand goals are saved)</div>` : ''}</td>
          <td class="l notecell">${edit ? `<input type="text" class="pn" data-acc="${esc(a.account)}" maxlength="4000" placeholder="e.g. visit 12th, present Xmas sets" aria-label="Plan or note">` : ''}${a.notes.length ? `<span class="mini" title="${esc(a.notes.map((n) => n.kind + ': ' + n.body).join(' | '))}">${a.notes.length} saved: ${esc((a.notes[a.notes.length - 1].body || '').slice(0, 50))}</span>` : edit ? '' : '<span class="sub">–</span>'}</td></tr>`).join('')}
        </tbody></table></div></section>`;
    const redraw = (o) => renderPlanning(main, o || {}), quick = () => redraw({cached: true});
    document.getElementById('pm2').onchange = (e) => { S.pmonth = e.target.value; redraw(); };
    const pp = document.getElementById('pp'); if (pp) pp.onchange = (e) => { S.mperson = e.target.value; quick(); };
    // a door filter keeps typed goals and notes (rows outside the filter stay on the page, hidden, so Save still includes them)
    const pd = document.getElementById('pdoor'); if (pd) pd.onchange = (e) => { S.pdoor = e.target.value; redraw({cached: true, carry: unsaved(main)}); };
    // search: waits for 3 letters and a short pause, then shows or hides the rows already on the page
    const box = document.getElementById('pq'), hint = document.getElementById('phint'), card = box && main.querySelector('#tb-plan').closest('.card');
    let tq, shownQ = q;
    const find = () => {
      if (!document.body.contains(box)) return;
      const nq = pqOf(box.value);
      if (nq === shownQ) return;
      S.pq = box.value;
      const hits = all.filter((a) => match(a, nq)).slice(0, 400);
      const tb = document.getElementById('tb-plan'), rowsBy = new Map();
      for (const tr of tb.tBodies[0].rows) if (tr.dataset.pacc) rowsBy.set(tr.dataset.pacc, tr);
      if (hits.every((a) => rowsBy.has(a.account))) {
        const on = new Set(hits.map((a) => a.account));
        rowsBy.forEach((tr, acc) => tr.classList.toggle('ps-off', !on.has(acc)));
        tb.classList.toggle('ps-q', !!nq); if (card) card.classList.toggle('ps-qon', !!nq);
        shownQ = nq;
        const pc = document.getElementById('pcount'); if (pc) pc.textContent = countTxt(nq, hits.length);
        return;
      }
      // a match isn't on the page yet: redraw from the kept data, keeping unsaved entries and the cursor in the search box
      renderPlanning(main, {cached: true, carry: unsaved(main), focus: box.selectionStart == null ? box.value.length : box.selectionStart});
    };
    box.oninput = () => {
      const raw = box.value.trim();
      hint.textContent = raw && raw.length < PQ_MIN ? `Keep typing: search starts at ${PQ_MIN} letters.` : '';
      clearTimeout(tq); tq = setTimeout(find, 300);
    };
    box.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tq); find(); } };
    bindChips(main, quick);
    main.querySelectorAll('[data-open]').forEach((x) => x.onclick = (e) => { e.preventDefault(); A().openClient(x.dataset.open); });
    if (edit) {
      main.addEventListener('input', (e) => {
        const i = e.target.closest && e.target.closest('input.pg'); if (!i) return;
        const box = main.querySelector(`.pgt[data-tot="${CSS.escape(i.dataset.acc)}"]`); if (!box) return;
        let t = 0, any = false; i.closest('td').querySelectorAll('input.pg').forEach((x) => { const v = Number(x.value.replace(/[\sR,]/gi, '')); if (x.value.trim() && isFinite(v)) { t += v; any = true; } });
        box.textContent = 'Total ' + (any ? rand(r2(t)) : '–');
      });
      document.getElementById('pfill').onclick = () => { let n = 0; main.querySelectorAll('#tb-plan tr:not(.ps-off) input.pg').forEach((i) => { if (!i.value && Number(i.dataset.sug) > 0) { i.value = i.dataset.sug; i.classList.add('filled'); n++; } }); document.getElementById('pmsg').textContent = `${n} suggestion${n === 1 ? '' : 's'} filled in. Check them, then click Save goals.`; };
      document.getElementById('psave').onclick = async (e) => {
        const msg = document.getElementById('pmsg'); msg.className = 'msg';
        const ups = [], dels = []; let bad = false;
        main.querySelectorAll('input.pg').forEach((i) => {
          const raw = i.value.replace(/[\sR,]/gi, ''), v = raw === '' ? null : Number(raw), old = i.dataset.old === '' ? null : Number(i.dataset.old);
          if (v != null && (!isFinite(v) || v < 0)) { bad = true; i.classList.add('bad'); return; }
          i.classList.remove('bad');
          if (v === old || (v != null && old != null && Math.abs(v - old) < 0.005)) return;
          if (v == null) dels.push({account: i.dataset.acc, brand: i.dataset.brand}); else ups.push({account: i.dataset.acc, month: key, brand: i.dataset.brand, goal: r2(v), updated_by: S.me.email, updated_at: new Date().toISOString()});
        });
        if (bad) { msg.className = 'msg err'; msg.textContent = 'Enter goals as rand amounts, e.g. 25000.'; return; }
        const notes = [...main.querySelectorAll('input.pn')].filter((i) => i.value.trim()).map((i) => ({account: i.dataset.acc, month: key, kind: 'Plan', body: i.value.trim(), author_email: S.me.email, author_name: S.me.full_name || null}));
        if (!ups.length && !dels.length && !notes.length) { msg.textContent = 'No changes to save.'; return; }
        e.target.disabled = true; msg.textContent = 'Saving…';
        const jobs = [];
        for (let i = 0; i < ups.length; i += 500) jobs.push(sb.from('client_brand_goals').upsert(ups.slice(i, i + 500)));
        const byBrand = new Map(); for (const d of dels) { if (!byBrand.has(d.brand)) byBrand.set(d.brand, []); byBrand.get(d.brand).push(d.account); }
        for (const [b, accs] of byBrand) jobs.push(sb.from('client_brand_goals').delete().eq('month', key).eq('brand', b).in('account', accs));
        if (notes.length) jobs.push(sb.from('client_notes').insert(notes));
        const res = await Promise.all(jobs), err = res.find((x) => x.error);
        if (err) { e.target.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + window.TCPlan.goalError(err.error); return; }
        await redraw();
        const m2 = document.getElementById('pmsg'); if (m2) m2.textContent = `Saved ${ups.length + dels.length} brand goal${ups.length + dels.length === 1 ? '' : 's'} and ${notes.length} note${notes.length === 1 ? '' : 's'}.`;
      };
    }
    if (opt.carry) restoreUnsaved(main, opt.carry);
    if (opt.focus != null && box) { box.focus(); const p = Math.min(opt.focus, box.value.length); try { box.setSelectionRange(p, p); } catch (e) { /* not supported on this input type */ } }
    countUp(main);
  }

  // ---------- Follow-up ----------
  // Lists clients with a goal, a plan or a call-report follow-up note for the month, with each client's latest follow-up
  // (from the call report's "Follow-up plan") and next booked visit. Follow-up notes and visits follow the brand rule.
  const dayOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  async function renderFollowUp(main) {
    const {S, sb, esc, rand, short, neg, ymLabel, brandChips, bindChips, fmtDate, r2, cnt, openClient} = A();
    S.fmonth = pickMonth(S.fmonth); const key = S.fmonth;
    main.innerHTML = '<div class="tc-loading">Loading follow-up list…</div>';
    let md, fuN, nxV;
    try {
      [md, fuN, nxV] = await Promise.all([monthData(key),
        pageAll(() => sb.from('client_notes').select('id,account,brand,body,created_at,author_name,author_email').eq('month', key).eq('kind', 'Follow-up').order('created_at', {ascending: false}).order('id')),
        pageAll(() => sb.from('client_visits').select('id,account,brand,visit_date').gte('visit_date', iso(new Date())).eq('visited', false).order('visit_date').order('id'))]);
    } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
    if (S.tab !== 'followup' || S.fmonth !== key) return;
    const person = S.me.role === 'rep' ? '' : S.mperson || '';
    const has = inData(key), days = monthDays(key), frac = days.tot ? days.done / days.tot : 0;
    const lines = scopeRows(person), inView = new Set(lines.map((r) => r.account + '|' + r.brand));
    const fuBy = new Map(), nextBy = new Map();
    for (const n of fuN) if (inView.has(n.account + '|' + n.brand)) { if (!fuBy.has(n.account)) fuBy.set(n.account, []); fuBy.get(n.account).push(n); }
    for (const x of nxV) if (inView.has(x.account + '|' + x.brand) && !nextBy.has(x.account)) nextBy.set(x.account, x);
    const rows = perAccount(lines, md, key).filter((a) => a.goal != null || a.notes.some((n) => n.kind === 'Plan') || fuBy.has(a.account)).map((a) => {
      const exp = a.goal != null ? r2(a.goal * frac) : null;
      const status = !has ? 'Awaiting data' : a.goal == null ? 'No goal set' : a.cy >= a.goal ? 'Goal reached' : a.cy <= 0 ? 'No net purchases yet' : a.cy < exp ? 'Behind pace' : 'On track';
      return {...a, exp, gap: a.goal != null && a.cy != null ? r2(a.cy - a.goal) : null, status, fu: fuBy.get(a.account) || [], next: nextBy.get(a.account) || null};
    });
    const order = {'No net purchases yet': 0, 'Behind pace': 1, 'No goal set': 2, 'Awaiting data': 3, 'On track': 4, 'Goal reached': 5};
    rows.sort((x, y) => order[x.status] - order[y.status] || (x.gap ?? 0) - (y.gap ?? 0));
    const counts = {}; for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
    const fs = S.fstatus && counts[S.fstatus] ? S.fstatus : '';
    const nFu = rows.filter((r) => r.fu.length && (!fs || r.status === fs)).length;
    if (!nFu) S.fonly = false;
    const shown = rows.filter((r) => (!fs || r.status === fs) && (!S.fonly || r.fu.length));
    const planOf = (a) => (a.notes.find((n) => n.kind === 'Plan') || {}).body || '';
    const cell = (a) => {
      const p = planOf(a), f = a.fu[0];
      return `${p ? `<div class="fu-p"><b>Plan</b> ${esc(p)}</div>` : ''}${f ? `<div class="fu-n"><b>Follow-up</b> ${esc(f.body)}<div class="mini">${esc(f.brand || '')} · ${esc(f.author_name || f.author_email || '')} · ${esc(dayOf(f.created_at))}${a.fu.length > 1 ? ` · ${a.fu.length - 1} more in the Excel download` : ''}</div></div>` : ''}${a.next ? `<div class="fu-v">📅 Next visit ${esc(dayOf(a.next.visit_date))}</div>` : ''}${!p && !f && !a.next ? '<span class="sub">–</span>' : ''}`;
    };
    main.innerHTML = `
      <section><p class="sub">Clients with a goal, plan or call follow-up for ${esc(ymLabel(key))}, checked against purchases ${has ? `to ${esc(fmtDate(S.settings.as_at))} (${days.done} of ${days.tot} working days, so ${Math.round(frac * 100)}% of each goal is expected by now)` : '(no sales for this month in the latest extract yet)'}. Follow-ups come from the “Follow-up plan” on call reports; the next visit is the client’s next booked date on the Call cycle. Publish each week’s extract to keep it current.</p></section>
      <div class="filters"><label>Month ${monthSelect('fm', key)}</label>${personFilter(S, 'fp')}<button class="btn ghost" id="fx">Download Excel</button></div>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <div class="chips" role="group" aria-label="Status">${['', ...Object.keys(order).filter((k) => counts[k])].map((k) => `<button type="button" data-fs="${k}" class="${k === fs ? 'on' : ''}">${k || 'All'} <span>${k ? counts[k] : rows.length}</span></button>`).join('')}</div>
      ${nFu ? `<div class="chips" role="group" aria-label="Call follow-ups"><button type="button" id="fuonly" class="${S.fonly ? 'on' : ''}" aria-pressed="${!!S.fonly}">📝 With a call follow-up <span>${nFu}</span></button></div>` : ''}
      <section class="card"><h2>Follow-up list</h2><p class="note">${cnt(shown.length)} clients${S.fonly ? ' with a call follow-up' : ''}. Expected = goal × share of working days done. Click a client to open their dashboard.</p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Status</th><th>Goal</th><th>Expected by now</th><th>Actual</th><th>Gap to goal</th><th class="l">Plan, follow-up &amp; next visit</th></tr></thead><tbody>
        ${shown.map((a) => `<tr class="click" data-acc="${esc(a.account)}"><td class="l">${esc(a.client)}<div class="mini">${esc(a.rep)}</div></td><td class="l"><span class="st st${order[a.status]}">${a.status}</span></td><td>${a.goal == null ? '–' : rand(a.goal)}</td><td>${a.exp == null || !has ? '–' : rand(a.exp)}</td><td>${a.cy == null ? '–' : rand(a.cy)}</td><td class="${neg(a.gap)}">${a.gap == null ? '–' : short(a.gap, true)}</td><td class="l fu-cell">${cell(a)}</td></tr>`).join('') || '<tr><td class="l" colspan="7">No client goals, plans or call follow-ups for this month yet.</td></tr>'}
        </tbody></table></div></section>`;
    const redraw = () => renderFollowUp(main);
    document.getElementById('fm').onchange = (e) => { S.fmonth = e.target.value; redraw(); };
    const fp = document.getElementById('fp'); if (fp) fp.onchange = (e) => { S.mperson = e.target.value; redraw(); };
    bindChips(main, redraw);
    main.querySelectorAll('[data-fs]').forEach((b) => b.onclick = () => { S.fstatus = b.dataset.fs; redraw(); });
    const fo = document.getElementById('fuonly'); if (fo) fo.onclick = () => { S.fonly = !S.fonly; redraw(); };
    main.onclick = (e) => { const tr = e.target.closest('tr[data-acc]'); if (tr) openClient(tr.dataset.acc); };
    document.getElementById('fx').onclick = () => {
      const X = window.XLSX;
      const aoa = [[`Follow-up – ${ymLabel(key)}`], [has ? `Purchases to ${fmtDate(S.settings.as_at)}; expected = goal × ${Math.round(frac * 100)}% of working days done` : 'No sales for this month in the extract yet'], [],
        ['Client', 'Account', 'Rep', 'Status', 'Goal', 'Expected by now', 'Actual', 'Gap to goal', 'Plans and notes', 'Call follow-ups', 'Next visit'],
        ...shown.map((a) => [a.client, a.account, a.rep, a.status, a.goal ?? '', has ? a.exp ?? '' : '', a.cy ?? '', a.gap ?? '', a.notes.filter((n) => n.kind !== 'Follow-up').map((n) => n.kind + ': ' + n.body).join(' | '),
          a.fu.map((n) => `${n.body} (${n.brand || ''}, ${n.author_name || n.author_email || ''}, ${String(n.created_at).slice(0, 10)})`).join(' | '), a.next ? a.next.visit_date : ''])];
      const ws = X.utils.aoa_to_sheet(aoa); ws['!cols'] = [{wch: 36}, {wch: 12}, {wch: 22}, {wch: 16}, {wch: 12}, {wch: 14}, {wch: 12}, {wch: 12}, {wch: 60}, {wch: 60}, {wch: 12}];
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Follow-up');
      X.writeFile(wb, `Twincare follow-up ${key}.xlsx`);
    };
  }
  if (!document.getElementById('fu-css')) {
    const css = document.createElement('style'); css.id = 'fu-css';
    css.textContent = 'table.t td.fu-cell{white-space:normal;min-width:14rem;max-width:26rem;font-size:.75rem;line-height:1.35}.fu-cell>div{margin:.1rem 0}.fu-cell b{font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;margin-right:.25rem}' +
      '.fu-n{border-left:3px solid var(--red);padding-left:.4rem}.fu-v{font-weight:700}@media (max-width:700px){table.t td.fu-cell{min-width:12rem}}';
    document.head.appendChild(css);
  }

  // ---------- No rep assignment ----------
  async function renderNoRep(main) {
    const {S, sb, esc, rand, cnt} = A();
    const edit = S.me.role === 'admin' || S.me.role === 'manager';
    const {data: asg} = await sb.from('rep_assignments').select('*');
    if (S.tab !== 'norep') return;
    const assigned = new Map((asg || []).map((x) => [x.brand + '|' + x.account, x]));
    const lines = S.rows.filter((r) => (r.rep_code === 'NOREP' || assigned.has(r.brand + '|' + r.account)) && (!S.f.brand || r.brand === S.f.brand)).sort((a, b) => (b.cy + b.prev_fy) - (a.cy + a.prev_fy));
    const repsBy = new Map(); for (const r of S.rows) if (r.rep_code !== 'NOREP') { if (!repsBy.has(r.brand)) repsBy.set(r.brand, new Map()); repsBy.get(r.brand).set(r.rep_code, r.rep); }
    const open = lines.filter((r) => r.rep_code === 'NOREP');
    main.innerHTML = `
      <section><p class="sub">Client lines served by more than one rep code in the extract are listed as “No rep”, so they don’t count towards any rep’s targets or planning. ${edit ? 'Assign each one to the rep who should own it. Assignments are kept and re-applied every time a new extract is published, unless the extract itself then shows a single rep.' : 'Managers and admins can assign them.'}</p></section>
      ${A().brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis"><div class="kpi"><div class="kl">Still “No rep”</div><div class="kv">${cnt(open.length)}</div><div class="ks">${rand(open.reduce((s, r) => s + r.cy, 0))} this year</div></div>
        <div class="kpi"><div class="kl">Assigned</div><div class="kv">${cnt(lines.length - open.length)}</div><div class="ks">${rand(lines.filter((r) => r.rep_code !== 'NOREP').reduce((s, r) => s + r.cy, 0))} this year</div></div></section>
      <section class="card"><h2>Lines to assign</h2><p class="msg" id="nmsg"></p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Brand</th><th class="sec">Prev FY</th><th>This year</th><th class="l">Rep</th></tr></thead><tbody>
        ${lines.slice(0, 400).map((r) => { const a = assigned.get(r.brand + '|' + r.account), opts = [...(repsBy.get(r.brand) || new Map())].sort((x, y) => x[1].localeCompare(y[1]));
          return `<tr><td class="l">${esc(r.client)}<div class="mini">${esc(r.account)}</div></td><td class="l">${esc(r.brand)}</td><td class="sec">${rand(r.prev_fy)}</td><td>${rand(r.cy)}</td>
          <td class="l">${edit ? `<select class="nr" data-b="${esc(r.brand)}" data-a="${esc(r.account)}"><option value="">No rep</option>${opts.map(([c, n]) => `<option value="${esc(c)}" ${a && a.rep_code === c ? 'selected' : ''}>${esc(n)} (${esc(c)})</option>`).join('')}</select>${a ? `<div class="mini">Assigned by ${esc(a.assigned_by)}</div>` : ''}` : esc(r.rep)}</td></tr>`; }).join('') || '<tr><td class="l" colspan="5">Nothing to assign for this selection.</td></tr>'}
        </tbody></table></div></section>`;
    A().bindChips(main, () => renderNoRep(main));
    main.querySelectorAll('select.nr').forEach((s) => s.onchange = async () => {
      const msg = document.getElementById('nmsg'); msg.className = 'msg'; msg.textContent = 'Saving…'; s.disabled = true;
      const {data, error} = await sb.rpc('assign_rep', {p_brand: s.dataset.b, p_account: s.dataset.a, p_code: s.value || null});
      if (error) { s.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + error.message; return; }
      await A().reload(); await renderNoRep(main);
      const m2 = document.getElementById('nmsg'); if (m2) m2.textContent = `Saved: ${s.dataset.b} line now with ${data}.`;
    });
  }

  // ---------- Brands tab: suggest rep targets from last year's share ----------
  function enhanceBrands() {
    const {S} = A();
    if (S.tab !== 'brands') return;
    const save = document.getElementById('bsave'); if (!save || document.getElementById('bsug')) return;
    const b = document.createElement('button'); b.className = 'btn ghost'; b.id = 'bsug'; b.textContent = 'Suggest rep targets';
    b.title = 'Split each brand target across its reps by their share of last year’s same month';
    save.before(b);
    b.onclick = () => {
      const mo = monthNo(S.bmonth), ly = new Map(), tot = new Map();
      for (const m of S.monthly) if (m.month_no === mo && m.rep_code !== 'NOREP') { ly.set(m.brand + '|' + m.rep_code, (ly.get(m.brand + '|' + m.rep_code) || 0) + (m.pfy || 0)); tot.set(m.brand, (tot.get(m.brand) || 0) + (m.pfy || 0)); }
      let n = 0, skipped = 0;
      document.querySelectorAll('input.tin.bt').forEach((bi) => {
        const t = Number(bi.value.replace(/[\sR,]/gi, '')), brand = bi.dataset.brand;
        if (!t || !(tot.get(brand) > 0)) { if (t) skipped++; return; }
        document.querySelectorAll('input.tin.rt').forEach((ri) => {
          if (ri.dataset.brand !== brand || ri.value) return;
          ri.value = Math.round(t * (ly.get(brand + '|' + ri.dataset.code) || 0) / tot.get(brand) / 100) * 100; ri.classList.add('filled'); n++;
        });
      });
      const msg = document.getElementById('bmsg'); if (msg) msg.textContent = `${n} rep target${n === 1 ? '' : 's'} suggested from last year’s share${skipped ? `; ${skipped} brand${skipped === 1 ? '' : 's'} had no named-rep sales last year` : ''}. Empty boxes only; check, then Save targets.`;
    };
  }
  function extraHolidaysCard() {
    const {S, sb, esc} = A();
    if (S.tab !== 'data' || !S.me || S.me.role !== 'admin' || document.getElementById('xhol')) return;
    const main = document.getElementById('main'), first = main && main.querySelector('section.card'); if (!first) return;
    const box = document.createElement('section'); box.className = 'card'; box.id = 'xhol';
    const list = [...extraHolidays()].sort();
    const day = (k) => new Date(k + 'T00:00:00').toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});
    box.innerHTML = `<h2>Extra public holidays</h2><p class="note">Regular SA public holidays are built in (Public Holidays Act; a Sunday holiday moves to Monday; Easter calculated each year). Add once-off days the government declares, such as an election day, as YYYY-MM-DD separated by commas. All working-day figures (time gone, forecast, My month, Follow-up) use them straight away.</p>
      <div class="form"><label>Dates<input type="text" id="xhol-in" value="${esc(list.join(', '))}" placeholder="e.g. 2026-11-04"></label><button class="btn" id="xhol-save">Save holidays</button></div>
      <p class="note">${list.length ? 'Current: ' + list.map((k) => esc(day(k))).join(' · ') : 'None added.'}</p><div class="msg" id="xhol-msg"></div>`;
    first.after(box);
    document.getElementById('xhol-save').onclick = async (e) => {
      const msg = document.getElementById('xhol-msg'); msg.className = 'msg';
      const parts = document.getElementById('xhol-in').value.split(/[\s,;]+/).filter(Boolean);
      const bad = parts.filter((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x) || isNaN(Date.parse(x + 'T00:00:00')));
      if (bad.length) { msg.className = 'msg err'; msg.textContent = 'Use YYYY-MM-DD dates. Not valid: ' + bad.join(', '); return; }
      e.target.disabled = true;
      const {error} = await sb.from('settings').upsert({key: 'extra_holidays', value: [...new Set(parts)].sort().join(',')});
      if (error) { e.target.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + error.message; return; }
      await A().reload(); A().render();
    };
  }
  new MutationObserver(() => { if (window.TCApp) { enhanceBrands(); extraHolidaysCard(); } }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCPlan2 = {elapsed, wd, holidays, extraHolidays, monthDays, renderMyMonth, renderPlanning, renderFollowUp, renderNoRep};
})();
