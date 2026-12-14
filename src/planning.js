/* Twincare Sales Dashboard: monthly planning module.
   Brands tab (brand and rep monthly targets vs actual vs client goals), client "same month last year" view
   with product detail, planning sheets for the Excel export, and product-line publishing. Uses window.TCApp from app.js.
   Client goals are set per brand (table client_brand_goals): one goal per client, month and brand, only for brands the client
   has bought and the user is linked to (enforced in the database). The view client_goals gives the client total per month
   (sum of the brand goals the user can see, plus any old unallocated total set before goals went per brand).
   Rep table: every rep code of a brand on the CFM cheat sheet is listed so it can get a target, including codes with no
   client lines yet (RPC brand_extra_reps: matched to the brand by the code's prefix, e.g. 7xx = Paul Mitchell, GWxx = Goldwell). */
(() => {
  'use strict';
  const A = () => window.TCApp;

  // ---------- shared helpers ----------
  const keyOf = (o) => Object.values(o).join('|');
  const monthNo = (key) => Number(key.slice(5));
  // Where a month key sits in the current financial year: {inFy, inData}
  function monthInfo(key) {
    const {fyMonths, months} = A();
    const idx = fyMonths().findIndex((x) => x.key === key);
    return {inFy: idx >= 0, inData: idx >= 0 && idx < months()};
  }
  const monthOptions = () => {
    const {fyMonths, nowKey} = A();
    const o = fyMonths().map((x) => x.key), cur = nowKey();
    if (!o.includes(cur)) o.push(cur);
    return o;
  };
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
  const num = (v) => { const raw = String(v ?? '').replace(/[\sR,]/gi, ''); if (!raw) return null; const n = Number(raw); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN; };
  const ratio = (a, b) => (b > 0 && a != null ? a / b : null);

  // ---------- target vs actual vs plan model ----------
  async function loadTargets(month) {
    const {sb} = A();
    const [b, r, g, x2] = await Promise.all([
      sb.from('brand_targets').select('*').eq('month', month),
      sb.from('rep_targets').select('*').eq('month', month),
      pageAll(() => sb.from('client_brand_goals').select('account,brand,goal').eq('month', month).order('account').order('brand')),
      sb.rpc('brand_extra_reps')
    ]);
    for (const x of [b, r]) if (x.error) throw x.error;
    // client goals by client + brand; extra = cheat-sheet rep codes of the brand with no client lines yet
    return {brandT: new Map(b.data.map((x) => [x.brand, Number(x.target)])), repT: new Map(r.data.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)])),
      bgoals: new Map(g.map((x) => [x.account + '|' + x.brand, Number(x.goal)])), extra: x2 && !x2.error && Array.isArray(x2.data) ? x2.data : []};
  }
  // Builds brand rows and brand x rep rows for a month from the user's visible data.
  function model(month, t) {
    const {S, r2} = A();
    const mo = monthNo(month), info = monthInfo(month);
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const repAcc = new Map(), repName = new Map();
    for (const r of S.rows) {
      if (r.rep_code === 'NOREP') continue;
      const k = r.brand + '|' + r.rep_code;
      if (!repAcc.has(k)) repAcc.set(k, new Set());
      repAcc.get(k).add(r.account); repName.set(r.rep_code, r.rep);
    }
    const brandSet = new Set(brands), noLines = new Set();
    for (const x of t.extra || []) {
      const k = x.brand + '|' + x.rep_code;
      if (!brandSet.has(x.brand) || repAcc.has(k)) continue;
      repAcc.set(k, new Set()); noLines.add(k);
      if (!repName.has(x.rep_code)) repName.set(x.rep_code, x.rep_name || x.rep_code);
    }
    const act = new Map(), ly = new Map(), bAct = new Map(), bLy = new Map();
    for (const m of S.monthly) {
      if (m.month_no !== mo) continue;
      const k = m.brand + '|' + m.rep_code;
      act.set(k, (act.get(k) || 0) + m.cy); ly.set(k, (ly.get(k) || 0) + (m.pfy || 0));
      bAct.set(m.brand, (bAct.get(m.brand) || 0) + m.cy); bLy.set(m.brand, (bLy.get(m.brand) || 0) + (m.pfy || 0));
    }
    const reps = [...repAcc.keys()].map((k) => {
      const [brand, code] = k.split('|');
      const accs = repAcc.get(k);
      let planned = 0, nGoals = 0;
      for (const a of accs) { const g = t.bgoals.get(a + '|' + brand); if (g != null) { planned += g; nGoals++; } }
      const tt = window.TCTargets.repTarget(brand, code, month, t.repT), target = tt.value;
      const actual = info.inData ? r2(act.get(k) || 0) : null;
      return {brand, code, rep: repName.get(code) || code, accounts: accs, clients: accs.size, noLines: noLines.has(k), ly: r2(ly.get(k) || 0), target, manual: tt.manual, planned: r2(planned), nGoals,
        planGap: target == null ? null : r2(planned - target), actual, achieved: ratio(actual, target), actGap: target == null || actual == null ? null : r2(actual - target)};
    }).sort((a, b) => a.brand.localeCompare(b.brand) || a.rep.localeCompare(b.rep));
    const bPlan = new Map();
    for (const [k, g] of t.bgoals) { const b = k.slice(k.indexOf('|') + 1); bPlan.set(b, (bPlan.get(b) || 0) + g); }
    const brandRows = brands.map((b) => {
      const rs = reps.filter((x) => x.brand === b);
      const alloc = r2(rs.reduce((s, x) => s + (x.target || 0), 0));
      const bt = window.TCTargets.brandTarget(b, month, t.brandT), target = bt.value;
      const noRep = window.TCTargets.calcRep(b, 'NOREP', month), repsTotal = r2(alloc + noRep), diff = r2(target - repsTotal);
      const flag = (bt.manual || rs.some((x) => x.manual)) && Math.abs(diff) > Math.max(1, Math.abs(target) * 0.005);
      const actual = info.inData ? r2(bAct.get(b) || 0) : null;
      const planned = r2(bPlan.get(b) || 0), repPlanned = r2(rs.reduce((s, x) => s + x.planned, 0));
      return {brand: b, repPlanned, ly: r2(bLy.get(b) || 0), target, manual: bt.manual, alloc, noRep, repsTotal, diff, flag, unalloc: r2(target - alloc), planned, actual,
        achieved: ratio(actual, target), actGap: target == null || actual == null ? null : r2(actual - target)};
    });
    // by person (rep name) across brands; each client goal counted for the brand it was set for
    const people = new Map();
    for (const x of reps) {
      let p = people.get(x.rep);
      if (!p) { p = {rep: x.rep, codes: new Set(), brands: new Set(), accounts: new Set(), pairs: new Set(), target: 0, hasTarget: false, actual: 0, ly: 0}; people.set(x.rep, p); }
      p.codes.add(x.code); p.brands.add(x.brand); x.accounts.forEach((a) => { p.accounts.add(a); p.pairs.add(a + '|' + x.brand); });
      if (x.target != null) { p.target += x.target; p.hasTarget = true; }
      p.actual += x.actual || 0; p.ly += x.ly;
    }
    const persons = [...people.values()].map((p) => {
      let planned = 0; for (const k of p.pairs) planned += t.bgoals.get(k) || 0;
      const target = p.hasTarget ? r2(p.target) : null, actual = info.inData ? r2(p.actual) : null;
      return {rep: p.rep, brands: [...p.brands].sort().join(', '), clients: p.accounts.size, ly: r2(p.ly), target, planned: r2(planned),
        planGap: target == null ? null : r2(planned - target), actual, achieved: ratio(actual, target), actGap: target == null || actual == null ? null : r2(actual - target)};
    }).sort((a, b) => a.rep.localeCompare(b.rep));
    return {info, brands, reps, brandRows, persons};
  }

  // ---------- Brands tab ----------
  async function renderBrands(main) {
    const {S, esc, rand, short, share, neg, kpi, ymLabel, nowKey, countUp, fillMeters, brandChips, bindChips, fmtDate} = A();
    if (!S.rows.length) { main.innerHTML = '<div class="card"><h2>No brands yet</h2><p class="note">No sales lines are linked to your access yet.</p></div>'; return; }
    const opts = monthOptions(), cur = nowKey();
    if (!S.bmonth || !opts.includes(S.bmonth)) S.bmonth = opts.includes(cur) ? cur : opts[opts.length - 1];
    const month = S.bmonth;
    main.innerHTML = '<div class="tc-loading">Loading targets…</div>';
    let t;
    try { t = await loadTargets(month); } catch (e) { main.innerHTML = `<p class="msg err">Could not load targets: ${esc(e.message)}</p>`; return; }
    if (S.tab !== 'brands' || S.bmonth !== month) return;
    const m = model(month, t);
    const edit = S.me.role === 'admin' || S.me.role === 'manager';
    const fb = S.f.brand && m.brands.includes(S.f.brand) ? S.f.brand : '';
    const bRows = m.brandRows.filter((b) => !fb || b.brand === fb), rRows = m.reps.filter((x) => !fb || x.brand === fb);
    const sum = (arr, k) => arr.reduce((s, x) => s + (x[k] || 0), 0);
    const tgt = sum(bRows, 'target'), alloc = sum(bRows, 'alloc'), planned = sum(rRows, 'planned'), actual = m.info.inData ? sum(bRows, 'actual') : null, ly = sum(bRows, 'ly');
    const st = S.settings, mName = ymLabel(month);
    const dataNote = m.info.inData ? (month === (st.as_at || '').slice(0, 7) ? `Actuals run to ${fmtDate(st.as_at)} (month to date).` : 'Full month actuals.') : `Actuals for ${mName} appear once an extract covering it is published${st.as_at ? ' (data runs to ' + fmtDate(st.as_at) + ')' : ''}.`;
    const meter = (v) => (v == null ? '' : `<div class="meter sm${v < 1 ? '' : ' ok'}"><i data-w="${Math.min(100, v * 100).toFixed(1)}%"></i></div>`);
    const gapCell = (v) => (v == null ? '<td>–</td>' : `<td class="${neg(v)}">${short(v, true)}</td>`);
    const inp = (cls, attrs, v, ph) => `<input type="text" inputmode="decimal" class="tin ${cls}" ${attrs} value="${v == null ? '' : v}" placeholder="${ph == null ? '–' : Math.round(ph)}" aria-label="Target" title="Empty = calculated target">`;
    const src = (x) => `<div class="mini">${x.manual ? '<b>Manual</b>' : 'Calculated'}</div>`;
    const nMan = bRows.filter((b) => b.manual).length + rRows.filter((x) => x.manual).length;
    main.innerHTML = `
      <section><p class="sub">Monthly targets by brand and by rep within each brand, tracked against actual purchases and against the client goals reps have planned. ${esc(dataNote)}</p></section>
      <div class="filters"><label>Month <select id="bm">${opts.map((o) => `<option value="${o}" ${o === month ? 'selected' : ''}>${ymLabel(o)}${o === cur ? ' (this month)' : ''}</option>`).join('')}</select></label>
        ${edit ? '<button class="btn red" id="bsave">Save targets</button><span class="msg" id="bmsg"></span>' : ''}</div>
      ${brandChips(m.brands)}
      <section class="kpis">
        ${kpi(`Brand target ${mName}`, tgt ? short(tgt) : '–', `${nMan} manual target${nMan === 1 ? '' : 's'}; the rest calculated`)}
        ${kpi('Actual', actual == null ? '–' : short(actual), actual == null ? 'Not in the latest extract yet' : `<span class="${tgt && actual < tgt ? 'neg' : ''}">${share(ratio(actual, tgt))}</span> of target`)}
        ${kpi('Shortfall vs target', actual == null || !tgt ? '–' : `<span class="${neg(actual - tgt)}">${short(actual - tgt, true)}</span>`, 'Actual less brand target')}
        ${kpi('Planned by reps', short(planned), `Client goals set · ${share(ratio(planned, alloc))} of rep targets`)}
        ${kpi('Plan shortfall', !alloc ? '–' : `<span class="${neg(planned - alloc)}">${short(planned - alloc, true)}</span>`, 'Client goals less rep targets')}
        ${kpi(`Same month last year`, short(ly), `${esc(L2(month))}`)}
      </section>
      <section class="card"><h2>Brand targets</h2><p class="note">A <b>manual</b> target typed here is the true target for ${esc(mName)}. With no manual target, the <b>calculated</b> target is used: ${esc(L2(month))} purchases × (1 + brand growth %), shown greyed in the box. <b>Reps + No rep</b> = rep targets plus the calculated target for “No rep” accounts; any difference from the brand target is flagged ⚠ when a manual target is involved. <b>Planned</b> = all client goals set for the brand. ${edit ? 'Type targets in rands and click Save targets; clear a box to go back to the calculated target.' : 'Managers and admins set targets.'}</p>
        <div class="scroll"><table class="t" id="tb-bt"><thead><tr><th class="l">Brand</th><th class="sec">Last year</th><th>Target</th><th class="sec">Reps + No rep</th><th>Difference</th><th>Actual</th><th>Achieved</th><th>Shortfall</th><th class="sec">Planned</th></tr></thead><tbody>
        ${bRows.map((b) => `<tr><td class="l">${esc(b.brand)}</td><td class="sec">${rand(b.ly)}</td><td>${edit ? inp('bt', `data-brand="${esc(b.brand)}" data-old="${b.manual ? b.target : ''}"`, b.manual ? b.target : null, b.target) : rand(b.target)}${src(b)}</td><td class="sec">${rand(b.repsTotal)}<div class="mini">reps ${rand(b.alloc)} · no rep ${rand(b.noRep)}</div></td><td class="${b.flag ? 'neg' : 'sec'}">${b.flag ? '⚠ ' : ''}${short(b.diff, true)}</td><td>${b.actual == null ? '–' : rand(b.actual)}</td><td>${share(b.achieved)}${meter(b.achieved)}</td>${gapCell(b.actGap)}<td class="sec">${rand(b.planned)}${b.planned !== b.repPlanned ? `<div class="mini">reps ${rand(b.repPlanned)}</div>` : ''}</td></tr>`).join('')}
        </tbody></table></div></section>
      <section class="card"><h2>Rep targets vs achievement vs plan</h2><p class="note">Per rep code within each brand. <b>Planned</b> = total of the monthly client goals set for this brand on that rep’s clients (goals are set per brand, so each goal counts only for its own brand). <b>Plan shortfall</b> = planned less target; <b>Shortfall</b> = actual less target. Every rep code of the brand on the CFM cheat sheet is listed, so each one can get a target, including codes with no sales yet (matched to the brand by the code, e.g. 7xx = Paul Mitchell, GWxx = Goldwell). Shared showroom and online codes (X, Z) show where they have sales.</p>
        <div class="scroll"><table class="t" id="tb-rt"><thead><tr><th class="l">Rep</th><th class="l">Brand</th><th class="sec">Clients</th><th class="sec">Last year</th><th>Target</th><th>Planned</th><th>Plan shortfall</th><th>Actual</th><th>Achieved</th><th>Shortfall</th></tr></thead><tbody>
        ${rRows.map((x) => `<tr><td class="l">${esc(x.rep)}<div class="mini">${esc(x.code)} · ${x.noLines ? 'no sales yet' : `${x.nGoals} goal${x.nGoals === 1 ? '' : 's'} set`}</div></td><td class="l">${esc(x.brand)}</td><td class="sec">${x.clients}</td><td class="sec">${rand(x.ly)}</td><td>${edit ? inp('rt', `data-brand="${esc(x.brand)}" data-code="${esc(x.code)}" data-old="${x.manual ? x.target : ''}"`, x.manual ? x.target : null, x.target) : rand(x.target)}${src(x)}</td><td>${rand(x.planned)}</td>${gapCell(x.planGap)}<td>${x.actual == null ? '–' : rand(x.actual)}</td><td>${share(x.achieved)}${meter(x.achieved)}</td>${gapCell(x.actGap)}</tr>`).join('') || '<tr><td class="l" colspan="10">No reps with their own clients in this selection.</td></tr>'}
        </tbody></table></div></section>`;
    const redraw = () => renderBrands(main);
    document.getElementById('bm').onchange = (e) => { S.bmonth = e.target.value; redraw(); };
    bindChips(main, redraw);
    if (edit) document.getElementById('bsave').onclick = async (e) => {
      const msg = document.getElementById('bmsg'); msg.className = 'msg';
      const ups = {b: [], r: []}, dels = {b: [], r: []};
      let bad = false;
      main.querySelectorAll('input.tin').forEach((i) => {
        const v = num(i.value), old = i.dataset.old === '' ? null : Number(i.dataset.old);
        if (Number.isNaN(v)) { bad = true; i.classList.add('bad'); return; }
        i.classList.remove('bad');
        if (v === old) return;
        const isB = i.classList.contains('bt');
        const base = isB ? {brand: i.dataset.brand, month} : {brand: i.dataset.brand, rep_code: i.dataset.code, month};
        if (v == null) dels[isB ? 'b' : 'r'].push(base);
        else ups[isB ? 'b' : 'r'].push({...base, target: v, updated_by: S.me.email, updated_at: new Date().toISOString()});
      });
      if (bad) { msg.className = 'msg err'; msg.textContent = 'Enter targets as rand amounts, e.g. 150000.'; return; }
      const n = ups.b.length + ups.r.length + dels.b.length + dels.r.length;
      if (!n) { msg.textContent = 'No changes to save.'; return; }
      e.target.disabled = true; msg.textContent = 'Saving…';
      const {sb} = A();
      const jobs = [];
      if (ups.b.length) jobs.push(sb.from('brand_targets').upsert(ups.b));
      if (ups.r.length) jobs.push(sb.from('rep_targets').upsert(ups.r));
      for (const d of dels.b) jobs.push(sb.from('brand_targets').delete().eq('brand', d.brand).eq('month', month));
      for (const d of dels.r) jobs.push(sb.from('rep_targets').delete().eq('brand', d.brand).eq('rep_code', d.rep_code).eq('month', month));
      const res = await Promise.all(jobs), err = res.find((x) => x.error);
      if (err) { e.target.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + err.error.message; return; }
      await window.TCTargets.load(true);
      await redraw();
      const m2 = document.getElementById('bmsg'); if (m2) m2.textContent = `Saved ${n} target${n === 1 ? '' : 's'}.`;
    };
    countUp(main); fillMeters(main);
  }
  const L2 = (month) => { const [y, m] = month.split('-').map(Number); return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y - 1}`; };

  // ---------- client dashboard: monthly turnover goal per brand ----------
  // Replaces the single goal box with one box per brand the user can see on this client (brands the client has bought);
  // the client total is the sum of the brand goals.
  async function brandGoalForm(main, account, month) {
    const {S, sb, esc, rand, ymLabel, r2} = A();
    const gf = main.querySelector('.goalform');
    if (!S.cdata.bgoals) {
      const {data, error} = await sb.from('client_brand_goals').select('*').eq('account', account).order('month').order('brand');
      if (S.client !== account || !S.cdata) return;
      S.cdata.bgoals = error ? [] : data;
    }
    for (const n of main.querySelectorAll('.plan .note, #c-cl')) {
      const p = n.id === 'c-cl' ? n.previousElementSibling : n;
      if (p && p.textContent.includes('one total')) p.innerHTML = p.innerHTML
        .replace(' The goal is one total for the client; goal, actual and same-month figures cover all the brands you can see.', ' The goal is set per brand; the turnover goal above is the client total of the brands you can see.')
        .replace('Goal marks show with all brands selected, because the goal is one total per client.', 'Goal marks show the client total, with all brands selected.');
    }
    if (!gf) return;
    const brands = [...new Set(S.rows.filter((r) => r.account === account).map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const mine = new Map(S.cdata.bgoals.filter((g) => g.month === month).map((g) => [g.brand, g]));
    const row = S.cdata.goals.get(month), legacy = row && row.unallocated ? Number(row.goal) - [...mine.values()].reduce((s, g) => s + Number(g.goal), 0) : 0;
    const box = document.createElement('div'); box.className = 'form bgform';
    box.innerHTML = `<p class="note">Turnover goal for ${esc(ymLabel(month))} by brand (R, excl. VAT). The client total is the sum of the brands.${legacy > 0.005 ? ` <b>${rand(legacy)}</b> was set earlier as one total for the client (not linked to a brand); it is replaced as soon as you save brand goals.` : ''}</p>
      ${brands.map((b) => { const g = mine.get(b); return `<label class="bgl"><span>${esc(b)}</span><input type="text" inputmode="decimal" class="tin bgi" data-brand="${esc(b)}" data-old="${g ? Number(g.goal) : ''}" value="${g ? Number(g.goal) : ''}" placeholder="–" aria-label="${esc(b)} goal"></label>`; }).join('')}
      <div class="bgt">Client total <b id="bgtot"></b></div>
      <div class="tools"><button class="btn red" id="bgs">Save brand goals</button></div>`;
    gf.replaceWith(box);
    const say = (t, err) => { const m = document.getElementById('cgm'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    const total = () => { let s = 0; box.querySelectorAll('input.bgi').forEach((i) => { const v = num(i.value); if (v) s += v; }); document.getElementById('bgtot').textContent = rand(r2(s)); };
    box.addEventListener('input', total); total();
    document.getElementById('bgs').onclick = async (e) => {
      const ups = [], dels = []; let bad = false;
      box.querySelectorAll('input.bgi').forEach((i) => {
        const v = num(i.value), old = i.dataset.old === '' ? null : Number(i.dataset.old);
        if (Number.isNaN(v)) { bad = true; i.classList.add('bad'); return; }
        i.classList.remove('bad');
        if (v === old || (v != null && old != null && Math.abs(v - old) < 0.005)) return;
        if (v == null) dels.push(i.dataset.brand); else ups.push({account, month, brand: i.dataset.brand, goal: v, updated_by: S.me.email, updated_at: new Date().toISOString()});
      });
      if (bad) return say('Enter goals as rand amounts, e.g. 25000.', true);
      if (!ups.length && !dels.length) return say('No changes to save.');
      e.target.disabled = true; say('Saving…');
      const jobs = [];
      if (ups.length) jobs.push(sb.from('client_brand_goals').upsert(ups));
      if (dels.length) jobs.push(sb.from('client_brand_goals').delete().eq('account', account).eq('month', month).in('brand', dels));
      const res = await Promise.all(jobs), err = res.find((x) => x.error);
      if (err) { e.target.disabled = false; return say('Goals not saved: ' + goalError(err.error), true); }
      S.cdata = null; A().render();
    };
  }
  const goalError = (e) => (/row-level security/i.test(e.message) ? 'goals can only be set for brands this client has bought and that you are linked to.' : e.message);

  // ---------- client: same month last year vs this year, with products; latest notes ----------
  async function clientExtras(main, account, month) {
    const {S, sb, esc, rand, short, pct, share, neg, ymLabel, r2} = A();
    const box = document.getElementById('cl-ly'), latest = document.getElementById('cl-latest');
    if (latest) {
      const notes = S.cdata.notes.slice(0, 3);
      latest.innerHTML = notes.length ? `<div class="latest"><span class="kl">Latest notes</span>${notes.map((n) => `<div class="ln"><span class="tag">${esc(n.kind)}</span> <b>${esc(ymLabel(n.month))}</b> · ${esc(n.author_name || n.author_email)}: ${esc(n.body.length > 160 ? n.body.slice(0, 160) + '…' : n.body)}</div>`).join('')}</div>` : '';
    }
    await brandGoalForm(main, account, month);
    if (!box || S.client !== account || !S.cdata) return;
    if (!S.cdata.products) {
      box.innerHTML = '<div class="tc-loading">Loading product detail…</div>';
      const {data, error} = await sb.from('product_lines').select('*').eq('account', account);
      if (S.client !== account || !S.cdata) return;
      S.cdata.products = error ? [] : data.map((p) => ({...p, qty: Number(p.qty), value: Number(p.value)}));
      if (!document.getElementById('cl-ly')) return;
    }
    const mo = monthNo(month), info = monthInfo(month), fb = S.f.brand;
    const lines = S.rows.filter((r) => r.account === account);
    const goalRow = S.cdata.goals.get(month), goal = goalRow ? Number(goalRow.goal) : null;
    const brands = [...new Set(lines.map((r) => r.brand))].sort();
    const bg = (b) => { const x = (S.cdata.bgoals || []).find((g) => g.month === month && g.brand === b); return x ? Number(x.goal) : null; };
    const per = brands.map((b) => {
      const ms = S.cdata.monthly.filter((r) => r.brand === b && r.month_no === mo);
      const ly = r2(ms.reduce((s, r) => s + (r.pfy || 0), 0)), cy = info.inData ? r2(ms.reduce((s, r) => s + r.cy, 0)) : null;
      const prods = S.cdata.products.filter((p) => p.brand === b && p.month === month);
      return {brand: b, ly, cy, change: cy == null ? null : r2(cy - ly), prods, goal: bg(b)};
    }).filter((x) => x.ly || x.cy || x.prods.length || x.goal != null);
    const totLy = r2(per.reduce((s, x) => s + x.ly, 0)), totCy = info.inData ? r2(per.reduce((s, x) => s + (x.cy || 0), 0)) : null;
    const haveProducts = S.cdata.products.some((p) => p.month === month);
    const prodTable = (prods) => {
      const m = new Map();
      for (const p of prods) {
        const k = p.product_code || p.product_name;
        const x = m.get(k) || {code: p.product_code, name: p.product_name, lq: 0, lv: 0, cq: 0, cv: 0};
        if (p.period === 'LY') { x.lq += p.qty; x.lv += p.value; } else { x.cq += p.qty; x.cv += p.value; }
        m.set(k, x);
      }
      const rows = [...m.values()].sort((a, b) => b.lv - a.lv || b.cv - a.cv);
      return `<table class="t sub-t"><thead><tr><th class="l">Product</th><th class="l sec">Code</th><th>LY qty</th><th>LY value</th><th>${info.inData ? 'TY qty' : ''}</th><th>${info.inData ? 'TY value' : ''}</th></tr></thead><tbody>
        ${rows.map((x) => `<tr><td class="l">${esc(x.name)}</td><td class="l sec">${esc(x.code)}</td><td>${x.lq ? r2(x.lq) : '–'}</td><td>${x.lv ? rand(x.lv) : '–'}</td><td>${info.inData ? (x.cq ? r2(x.cq) : '–') : ''}</td><td>${info.inData ? (x.cv ? rand(x.cv) : '–') : ''}</td></tr>`).join('')}</tbody></table>`;
    };
    const needVsLy = goal != null && totLy > 0 ? goal / totLy - 1 : null;
    box.innerHTML = `<h2>${esc(ymLabel(month))}: last year vs this year</h2>
      <p class="note">What this client bought in ${esc(L2(month))} compared with ${esc(ymLabel(month))}${info.inData ? ' so far' : ' (not in the latest extract yet)'} and the rep’s goal. Click a brand to see the products.${haveProducts ? '' : ' Product detail is kept for this month, next month and the latest data month; it refreshes with each extract.'}</p>
      <div class="lygoal"><div><span class="kl">Last year</span><span class="kv count">${rand(totLy)}</span></div><div><span class="kl">This year</span><span class="kv count">${totCy == null ? '–' : rand(totCy)}</span></div><div><span class="kl">Goal</span><span class="kv count">${goal == null ? '–' : rand(goal)}</span></div><div><span class="kl">Goal vs last year</span><span class="kv ${neg(needVsLy)}">${needVsLy == null ? '–' : pct(needVsLy)}</span></div></div>
      <div class="scroll"><table class="t" id="tb-ly"><thead><tr><th class="l">Brand</th><th>${esc(L2(month))}</th><th>${esc(ymLabel(month))}</th><th>Change</th><th>Goal</th><th class="l">Products</th></tr></thead><tbody>
      ${per.map((x, i) => `<tr class="click${fb && x.brand !== fb ? ' dim' : ''}" data-ly="${i}"><td class="l"><span class="tw">▸</span> ${esc(x.brand)}</td><td>${rand(x.ly)}</td><td>${x.cy == null ? '–' : rand(x.cy)}</td><td class="${neg(x.change)}">${x.change == null ? '–' : short(x.change, true)}</td><td>${x.goal == null ? '–' : rand(x.goal)}</td><td class="l">${x.prods.length ? new Set(x.prods.map((p) => p.product_code || p.product_name)).size + ' products' : '<span class="sub">no detail</span>'}</td></tr>
        <tr class="prow" data-lyp="${i}" hidden><td colspan="6">${x.prods.length ? prodTable(x.prods) : '<p class="note">No product detail stored for this month.</p>'}</td></tr>`).join('') || '<tr><td class="l" colspan="6">No purchases in either month.</td></tr>'}
      <tr class="tot"><td class="l">Total</td><td>${rand(totLy)}</td><td>${totCy == null ? '–' : rand(totCy)}</td><td class="${neg(totCy == null ? null : totCy - totLy)}">${totCy == null ? '–' : short(totCy - totLy, true)}</td><td>${goal == null ? '–' : rand(goal)}</td><td></td></tr>
      </tbody></table></div>`;
    box.querySelectorAll('tr[data-ly]').forEach((tr) => tr.onclick = (e) => {
      e.stopPropagation();
      const p = box.querySelector(`tr[data-lyp="${tr.dataset.ly}"]`); p.hidden = !p.hidden; tr.classList.toggle('open', !p.hidden);
    });
    A().countUp(box);
  }

  // ---------- Excel: planning sheets ----------
  async function exportSheets(X, wb, rows, f, h) {
    const {S, sb, ymLabel, r2} = A();
    const month = f.month, mo = monthNo(month), info = monthInfo(month);
    const accSet = new Set(rows.map((r) => r.account));
    const [cm, goals, bgoals, notes, prods, t] = await Promise.all([
      pageAll(() => sb.from('client_monthly').select('brand,account,month_no,cy,pfy').eq('month_no', mo).order('account').order('brand')),
      pageAll(() => sb.from('client_goals').select('*').eq('month', month).order('account')),
      pageAll(() => sb.from('client_brand_goals').select('account,brand,goal').eq('month', month).order('account').order('brand')),
      pageAll(() => sb.from('client_notes').select('*').eq('month', month).order('account').order('created_at')),
      pageAll(() => sb.from('product_lines').select('*').eq('month', month).order('account').order('brand').order('product_code')),
      loadTargets(month)
    ]);
    const inF = (b) => !f.brand || b === f.brand;
    const byAcc = new Map();
    for (const r of rows) {
      let a = byAcc.get(r.account);
      if (!a) { a = {client: r.client, account: r.account, segment: r.segment, reps: new Set(), brands: new Set(), ly: 0, cy: 0}; byAcc.set(r.account, a); }
      a.brands.add(r.brand); if (r.rep !== 'No rep') a.reps.add(r.rep);
    }
    for (const c of cm) { const a = byAcc.get(c.account); if (!a || !a.brands.has(c.brand) || !inF(c.brand)) continue; a.ly += Number(c.pfy || 0); a.cy += Number(c.cy || 0); }
    // goal = sum of the brand goals for the brands in the export (an old unallocated total only counts with all brands)
    const gMap = new Map(goals.map((g) => [g.account, g])), bgMap = new Map();
    for (const g of bgoals) { if (!bgMap.has(g.account)) bgMap.set(g.account, []); bgMap.get(g.account).push(g); }
    const goalOf = (a) => {
      const list = (bgMap.get(a.account) || []).filter((g) => a.brands.has(g.brand) && inF(g.brand)), v = gMap.get(a.account);
      const legacy = v && v.unallocated && !f.brand ? r2(Number(v.goal) - (bgMap.get(a.account) || []).reduce((s, g) => s + Number(g.goal), 0)) : 0;
      if (!list.length && !(legacy > 0.005)) return {goal: null, split: ''};
      return {goal: r2(list.reduce((s, g) => s + Number(g.goal), 0) + (legacy > 0.005 ? legacy : 0)),
        split: list.map((g) => `${g.brand} R ${Math.round(Number(g.goal)).toLocaleString('en-ZA')}`).concat(legacy > 0.005 ? [`Unallocated R ${Math.round(legacy).toLocaleString('en-ZA')}`] : []).join('; ')};
    };
    const nMap = new Map();
    for (const n of notes) { if (!accSet.has(n.account)) continue; if (!nMap.has(n.account)) nMap.set(n.account, []); nMap.get(n.account).push(n); }
    const plan = [...byAcc.values()].map((a) => {
      const g = goalOf(a), goal = g.goal, ly = r2(a.ly), cy = info.inData ? r2(a.cy) : null;
      return {...a, reps: [...a.reps].sort().join(', ') || 'No rep', brands: [...a.brands].sort().join(', '), ly, cy, goal, goalSplit: g.split,
        goalVsLy: goal != null && ly > 0 ? goal / ly - 1 : '', toGoal: goal != null && cy != null ? r2(cy - goal) : '',
        notes: (nMap.get(a.account) || []).map((n) => `${n.kind}: ${n.body}`).join(' | ')};
    }).filter((a) => a.ly || a.cy || a.goal != null || a.notes).sort((x, y) => (y.goal ?? -1) - (x.goal ?? -1) || y.ly - x.ly);
    const sub = `${ymLabel(month)} vs ${L2(month)}${info.inData ? '' : ' (this year not in the latest extract yet)'} · ${f.brand || 'all my brands'} · net, excl. VAT`;
    const tot = {ly: r2(plan.reduce((s, a) => s + a.ly, 0)), cy: info.inData ? r2(plan.reduce((s, a) => s + (a.cy || 0), 0)) : '', goal: r2(plan.reduce((s, a) => s + (a.goal || 0), 0))};
    const pCols = [
      ['Client', 'text', (r) => r.client, null, 36], ['Account', 'text', (r) => r.account, null, 12], ['Rep', 'text', (r) => r.reps, null, 22], ['Brands', 'text', (r) => r.brands, null, 28],
      [`${L2(month)} (last year)`, 'rand', (r) => r.ly, (x) => x.ly], [`${ymLabel(month)} (this year)`, 'rand', (r) => r.cy ?? '', (x) => x.cy],
      ['Goal', 'rand', (r) => r.goal ?? '', (x) => x.goal], ['Goal by brand', 'text', (r) => r.goalSplit, null, 34], ['Goal vs last year', 'pct', (r) => r.goalVsLy, null], ['This year less goal', 'rand', (r) => r.toGoal, null],
      ['Notes and plans', 'text', (r) => r.notes, null, 60]
    ];
    X.utils.book_append_sheet(wb, h.sheetOf(`Client planning – ${ymLabel(month)}`, sub, pCols, plan, tot), 'Client planning');
    const accName = new Map(rows.map((r) => [r.account, r.client]));
    const nRows = notes.filter((n) => accSet.has(n.account));
    const nCols = [['Client', 'text', (r) => accName.get(r.account) || '', null, 36], ['Account', 'text', (r) => r.account, null, 12], ['Month', 'text', (r) => ymLabel(r.month), null, 14],
      ['Type', 'text', (r) => r.kind, null, 8], ['By', 'text', (r) => r.author_name || r.author_email, null, 22], ['Added', 'text', (r) => new Date(r.created_at).toLocaleString('en-ZA'), null, 18], ['Note', 'text', (r) => r.body, null, 80]];
    X.utils.book_append_sheet(wb, h.sheetOf(`Notes and plans – ${ymLabel(month)}`, sub, nCols, nRows, null), 'Notes');
    const pr = prods.filter((p) => accSet.has(p.account) && inF(p.brand));
    const prCols = [['Client', 'text', (r) => accName.get(r.account) || '', null, 32], ['Account', 'text', (r) => r.account, null, 12], ['Brand', 'text', (r) => r.brand, null, 16],
      ['Period', 'text', (r) => (r.period === 'LY' ? L2(month) : ymLabel(month)), null, 16], ['Product code', 'text', (r) => r.product_code, null, 14], ['Product', 'text', (r) => r.product_name, null, 40],
      ['Quantity', 'int', (r) => Number(r.qty), null, 10], ['Value', 'rand', (r) => Number(r.value), null, 14]];
    X.utils.book_append_sheet(wb, h.sheetOf(`Products – ${ymLabel(month)} and ${L2(month)}`, sub, prCols, pr, null), 'Products');
    const m = model(month, t);
    const rr = m.reps.filter((x) => inF(x.brand));
    const tCols = [['Rep', 'text', (r) => r.rep, null, 24], ['Rep code', 'text', (r) => r.code, null, 10], ['Brand', 'text', (r) => r.brand, null, 18], ['Clients', 'int', (r) => r.clients, null, 8],
      ['Last year', 'rand', (r) => r.ly, null], ['Target', 'rand', (r) => r.target ?? '', null], ['Target source', 'text', (r) => (r.manual ? 'Manual' : 'Calculated'), null, 12], ['Planned (client goals)', 'rand', (r) => r.planned, null], ['Plan shortfall', 'rand', (r) => r.planGap ?? '', null],
      ['Actual', 'rand', (r) => r.actual ?? '', null], ['Achieved', 'pct', (r) => r.achieved ?? '', null], ['Shortfall', 'rand', (r) => r.actGap ?? '', null]];
    X.utils.book_append_sheet(wb, h.sheetOf(`Rep targets – ${ymLabel(month)}`, sub, tCols, rr, null), 'Rep targets');
    return {clients: plan.length, notes: nRows.length, products: pr.length};
  }

  // ---------- publishing product lines ----------
  async function publishProducts(lines, say) {
    const {sb, cnt} = A();
    const size = 5000; let count = 0;
    for (let i = 0; i === 0 || i < lines.length; i += size) {
      say(`Publishing product detail (${cnt(Math.min(i + size, lines.length))} of ${cnt(lines.length)})…`);
      const r = await sb.rpc('replace_product_lines', {p_rows: lines.slice(i, i + size), p_reset: i === 0});
      if (r.error) return {count, error: r.error.message};
      count = r.data;
    }
    return {count, error: null};
  }

  const css = document.createElement('style');
  css.textContent = '.bgform{display:flex;flex-direction:column;gap:.35rem;align-items:stretch}.bgform .note{margin:0}.bgl{display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-direction:row!important}.bgl span{font-weight:700;font-size:.85rem}.bgl input{width:9rem;text-align:right}.bgt{display:flex;justify-content:space-between;border-top:1px solid #ddd;padding-top:.35rem;font-size:.85rem}.pgb{display:flex;align-items:center;justify-content:flex-end;gap:.35rem;margin:.1rem 0}.pgb span{font-size:.72rem;color:#4A4A4A;white-space:nowrap;max-width:7rem;overflow:hidden;text-overflow:ellipsis}.pgb input{width:6.5rem}.pgt{text-align:right;font-weight:700}';
  document.head.appendChild(css);

  window.TCPlan = {renderBrands, clientExtras, exportSheets, publishProducts, model, monthOptions, keyOf, goalError};
})();
