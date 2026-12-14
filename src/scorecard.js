/* Twincare Sales Dashboard: rep scorecard on My month, just below the month figures (target, actual, expected by now ...) (reps see their own; managers pick a rep, or see a team table).
   - Month target vs achievement (pie): rep monthly target = manual rep target where set, otherwise last year's same month x (1 + brand growth %)
     (TCTargets.repTarget, per brand and rep code); achievement = purchases in the month so far (monthly_lines).
   - Annual target vs achievement (pie): FY target of the rep's client lines, adjusted for manual monthly rep targets; achievement = FY to date.
   - Strike rate: visits ticked "Placed order" in the call report / visits completed in the month, customers only:
     prospect-account visits (codes PRSP-…) count as calls seen but not in the strike rate.
   - Calls vs required month to date (up to yesterday): Monday-Thursday 8 calls a day, Friday 2; weekends and SA public holidays need none.
     Each visit counts once per brand. Calls are the visits the rep planned (their login), linked to rep codes through rep_directory.
     Leave days (annual, sick or unpaid; pending or approved, from leave.js / window.TCLeave) need no calls.
   window.TCScore.figures is also used by the weekly management report (weeklyreport.js).
   Follows the My month month, rep and brand selection. Uses window.TCApp, TCTargets, TCPlan2. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return iso(d); };
  const PER_DAY = {1: 8, 2: 8, 3: 8, 4: 8, 5: 2}; // Monday..Friday
  const isP = (acc) => /^PRSP-\d+$/.test(String(acc || '')); // prospect account (not a customer yet)
  let dir = null, visitsCache = {key: '', list: []};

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
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  // calls required for a month between day 1 and the given last date (inclusive); off = the person's leave days
  function required(month, upTo, off) {
    const [y, m] = month.split('-').map(Number), last = new Date(y, m, 0).getDate();
    let n = 0;
    for (let d = 1; d <= last; d++) {
      const s = `${month}-${pad(d)}`; if (s > upTo) break;
      const dw = new Date(y, m - 1, d).getDay();
      if (PER_DAY[dw] && !holiday(s) && !(off && off.has(s))) n += PER_DAY[dw];
    }
    return n;
  }
  async function loadDir() { if (dir) return dir; const {data, error} = await A().sb.rpc('rep_directory'); if (error) throw error; dir = data || []; return dir; }
  async function loadVisits(month) {
    const key = month + '|' + (A().S.f.brand || '');
    if (visitsCache.key === key) return visitsCache.list;
    const list = await pageAll(() => A().sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id'));
    visitsCache = {key, list};
    return list;
  }

  // ---------- figures for one rep (name as in the sales data) ----------
  function figures(rep, month, visits, rMan, brandOpt) {
    const {S, fyMonths, months, r2, TG} = A();
    const brand = brandOpt != null ? brandOpt : S.f.brand || '';
    const lines = S.rows.filter((r) => r.rep === rep && r.rep_code !== 'NOREP' && (!brand || r.brand === brand));
    const pairs = [...new Set(lines.map((r) => r.brand + '|' + r.rep_code))];
    const codes = new Set(lines.map((r) => r.rep_code));
    const idx = fyMonths().findIndex((x) => x.key === month), inData = idx >= 0 && idx < months(), mo = Number(month.slice(5));
    let mTarget = 0, manual = 0;
    for (const p of pairs) { const [b, c] = p.split('|'); const t = window.TCTargets.repTarget(b, c, month, rMan); mTarget += t.value || 0; if (t.manual) manual++; }
    let mActual = 0;
    if (inData) for (const x of S.monthly) if (x.month_no === mo && pairs.includes(x.brand + '|' + x.rep_code)) mActual += x.cy;
    const fyAdj = window.TCTargets.fyAdjust(lines, {rep});
    const yTarget = r2(lines.reduce((s, r) => s + r.target, 0) + fyAdj), yActual = r2(lines.reduce((s, r) => s + r.cy, 0));
    const emails = new Set((dir || []).filter((d) => codes.has(d.rep_code)).map((d) => d.email));
    const vs = visits.filter((v) => emails.has(v.planned_by) && (!brand || v.brand === brand));
    const done = vs.filter((v) => v.visited), cust = done.filter((v) => !isP(v.account)), orders = cust.filter((v) => (v.tasks || []).includes('Placed order'));
    const y = yesterday(), t = today();
    const callsMtd = done.filter((v) => v.visit_date <= y).length, callsToday = done.filter((v) => v.visit_date === t).length;
    const pros = done.filter((v) => isP(v.account) && v.visit_date <= y).length;
    const off = window.TCLeave ? window.TCLeave.offDays([...emails]) : new Set();
    const leaveDays = [...off].filter((d) => d.slice(0, 7) === month && PER_DAY[new Date(d + 'T00:00:00').getDay()] && !holiday(d)).length;
    const req = required(month, y, off), reqMonth = required(month, '9999-12-31', off);
    const days = window.TCPlan2 ? window.TCPlan2.monthDays(month) : {tot: 0, done: 0, left: 0};
    const remain = Math.max(0, mTarget - (inData ? mActual : 0));
    return {rep, lines: lines.length, login: emails.size > 0, mTarget: r2(mTarget), manual, pairs: pairs.length, mActual: inData ? r2(mActual) : null, inData,
      yTarget, yActual, tg: TG(), done: cust.length, orders: orders.length, strike: cust.length ? orders.length / cust.length : null,
      callsMtd, callsToday, pros, req, reqMonth, leaveDays, planned: vs.length, days, daily: days.left ? r2(remain / days.left) : null};
  }

  // ---------- drawing ----------
  function pie(achieved, target, label) {
    const {esc} = A();
    const f = target > 0 ? Math.max(0, achieved) / target : null, R = 52, C = 60;
    let svg = `<svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="${esc(label)}: ${f == null ? 'no target' : Math.round(f * 100) + '% achieved'}">`;
    if (f == null) svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#EFEFEF" stroke="#bbb"/>`;
    else if (f >= 0.9999) svg += `<circle class="sc-sl" cx="${C}" cy="${C}" r="${R}" fill="#000"/>`;
    else if (f <= 0) svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#E5E5E5"/>`;
    else {
      const a0 = -Math.PI / 2, a1 = a0 + f * 2 * Math.PI, pt = (a) => `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`;
      svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#E5E5E5"/><path class="sc-sl" d="M ${C} ${C} L ${pt(a0)} A ${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${pt(a1)} Z" fill="#000" stroke="#fff" stroke-width="1.5"/>`;
    }
    return svg + '</svg>';
  }
  const pctTxt = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  function meter(v, pace) {
    const w = v == null ? 0 : Math.min(100, v * 100);
    return `<div class="sc-meter"><i style="width:${w.toFixed(1)}%"></i>${pace != null ? `<b style="left:${Math.min(100, pace * 100).toFixed(1)}%" title="Pace"></b>` : ''}</div>`;
  }
  function cardOne(x, month) {
    const {esc, rand, short, ymLabel, fmtDate, S} = A();
    const mPct = x.mTarget > 0 && x.mActual != null ? x.mActual / x.mTarget : null, yPct = x.yTarget > 0 ? x.yActual / x.yTarget : null;
    const mPace = x.days.tot ? x.days.done / x.days.tot : null;
    const callPct = x.req ? x.callsMtd / x.req : null;
    const behind = (v, p) => v != null && p != null && v < p;
    return `<div class="sc-grid">
      <div class="sc-tile"><h3>Month target · ${esc(ymLabel(month))}</h3><div class="sc-pie">${pie(x.mActual || 0, x.mTarget, 'Month target')}
        <div><div class="sc-big ${behind(mPct, mPace) ? 'neg' : ''}">${x.mTarget > 0 ? (x.mActual == null ? '–' : pctTxt(mPct)) : 'No target'}</div>
        <div class="sc-l">${x.mActual == null ? 'Not in the latest extract yet' : `${rand(x.mActual)} of ${rand(x.mTarget)}`}</div>
        <div class="sc-s">${x.mTarget > 0 ? (x.manual && x.manual < x.pairs ? 'Part manual, part calculated target' : x.manual ? 'Manual target' : 'Calculated target') : ''}${mPace != null && x.mActual != null ? ` · ${pctTxt(mPace)} of working days gone` : ''}${x.daily != null && x.mActual != null && x.mActual < x.mTarget ? `<br>Needs ${rand(x.daily)} a working day` : x.mActual != null && x.mTarget > 0 && x.mActual >= x.mTarget ? '<br><b>Target reached</b>' : ''}</div></div></div></div>
      <div class="sc-tile"><h3>Annual target · ${esc(A().L().fy)}</h3><div class="sc-pie">${pie(x.yActual, x.yTarget, 'Annual target')}
        <div><div class="sc-big ${behind(yPct, x.tg) ? 'neg' : ''}">${x.yTarget > 0 ? pctTxt(yPct) : 'No target'}</div>
        <div class="sc-l">${rand(x.yActual)} of ${rand(x.yTarget)}</div><div class="sc-s">${pctTxt(x.tg)} of the year gone${S.settings.as_at ? ' · data to ' + esc(fmtDate(S.settings.as_at)) : ''}</div></div></div></div>
      <div class="sc-tile"><h3>Strike rate · month</h3>${x.login ? `<div class="sc-big">${pctTxt(x.strike)}</div>${meter(x.strike)}
        <div class="sc-l">${x.orders} order${x.orders === 1 ? '' : 's'} from ${x.done} completed visit${x.done === 1 ? '' : 's'}</div><div class="sc-s">Orders = customer visits ticked “Placed order” in the call report; prospect visits count as calls, not here</div>`
        : '<p class="sc-s">No dashboard login linked to this rep’s codes yet, so visits can’t be counted. Ask your admin to add the rep as a user.</p>'}</div>
      <div class="sc-tile"><h3>Calls · seen vs needed · MTD</h3>${x.login ? `<div class="sc-two"><div><span class="sc-k">Seen</span><span class="sc-big ${x.req && x.callsMtd < x.req ? 'neg' : ''}">${x.callsMtd}</span></div><div><span class="sc-k">Needed</span><span class="sc-big">${x.req}</span></div></div>${meter(callPct)}
        <div class="sc-l">${x.req ? (x.callsMtd >= x.req ? `<b>${x.callsMtd - x.req} ahead</b>` : `<b class="neg">${x.req - x.callsMtd} short</b>`) + ' to yesterday' : 'Nothing needed yet this month'}${x.callsToday ? ` · +${x.callsToday} seen today` : ''}${x.pros ? ` · incl. ${x.pros} prospect call${x.pros === 1 ? '' : 's'}` : ''}</div>
        <div class="sc-s">Mon–Thu 8 calls a day, Fri 2; weekends, public holidays${x.leaveDays ? ` and ${x.leaveDays} leave day${x.leaveDays === 1 ? '' : 's'}` : ' and leave days'} excluded. Full month: ${x.reqMonth} calls (${x.planned} visits planned).</div>`
        : '<p class="sc-s">No dashboard login linked to this rep’s codes yet.</p>'}</div>
    </div>`;
  }
  function teamTable(list, month) {
    const {esc, rand} = A();
    const cls = (v, p) => (v != null && p != null && v < p ? 'neg' : '');
    return `<p class="note">Choose a rep above to see their full scorecard. Calls needed to yesterday per rep: Mon–Thu 8 a day, Fri 2, less each rep’s leave days.</p>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Rep</th><th>Month target</th><th>Month actual</th><th>Achieved</th><th class="sec">Annual target</th><th class="sec">Year to date</th><th>Annual achieved</th><th>Strike rate</th><th>Calls seen</th><th>Calls needed</th><th>Short / ahead</th></tr></thead><tbody>
      ${list.map((x) => { const m = x.mTarget > 0 && x.mActual != null ? x.mActual / x.mTarget : null, y = x.yTarget > 0 ? x.yActual / x.yTarget : null, c = x.req && x.login ? x.callsMtd / x.req : null, mp = x.days.tot ? x.days.done / x.days.tot : null;
        return `<tr class="click" data-screp="${esc(x.rep)}"><td class="l">${esc(x.rep)}${x.login ? '' : '<div class="mini">no dashboard login</div>'}</td><td>${rand(x.mTarget)}</td><td>${x.mActual == null ? '–' : rand(x.mActual)}</td><td class="${cls(m, mp)}">${pctTxt(m)}</td><td class="sec">${rand(x.yTarget)}</td><td class="sec">${rand(x.yActual)}</td><td class="${cls(y, x.tg)}">${pctTxt(y)}</td><td>${x.login ? pctTxt(x.strike) + `<div class="mini">${x.orders}/${x.done}</div>` : '–'}</td><td class="${c != null && c < 1 ? 'neg' : ''}">${x.login ? x.callsMtd + (x.callsToday ? `<div class="mini">+${x.callsToday} today</div>` : '') : '–'}</td><td>${x.login ? x.req : '–'}</td><td class="${x.login && x.callsMtd < x.req ? 'neg' : ''}">${!x.login ? '–' : x.callsMtd >= x.req ? '+' + (x.callsMtd - x.req) : '−' + (x.req - x.callsMtd)}</td></tr>`; }).join('') || '<tr><td class="l" colspan="11">No reps with their own clients in this selection.</td></tr>'}
      </tbody></table></div>`;
  }

  // ---------- placing the card on My month ----------
  let busy = false;
  async function place() {
    const {S, esc, ymLabel} = A();
    if (S.tab !== 'mymonth' || busy) return;
    const mm = document.getElementById('mm'), kp = document.querySelector('#main section.kpis');
    if (!mm || !kp || !window.TCTargets || !window.TCPlan2) return;
    const month = S.mmonth || mm.value, person = S.me.role === 'rep' ? '' : S.mperson || '';
    const sig = [month, person, S.f.brand || '', S.me.role].join('|'), old = document.getElementById('sc-card');
    if (old && old.dataset.sig === sig) return;
    if (old) old.remove();
    const card = document.createElement('section'); card.className = 'card sc-card'; card.id = 'sc-card'; card.dataset.sig = sig;
    card.innerHTML = '<h2>Rep scorecard</h2><div class="tc-loading">Loading scorecard…</div>';
    kp.after(card);
    busy = true;
    let visits, rMan;
    try {
      const [, v, rt] = await Promise.all([loadDir(), loadVisits(month), pageAll(() => A().sb.from('rep_targets').select('*').eq('month', month).order('brand')), window.TCLeave ? window.TCLeave.ready() : null]);
      visits = v; rMan = new Map(rt.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)]));
    }
    catch (e) { card.innerHTML = `<h2>Rep scorecard</h2><p class="msg err">${esc(e.message)}</p>`; busy = false; return; }
    busy = false;
    if (!document.body.contains(card)) return;
    const rep = S.me.role === 'rep' ? null : person;
    let body, title;
    if (S.me.role === 'rep' || rep) {
      const name = rep || [...new Set(S.rows.filter((r) => r.rep_code !== 'NOREP').map((r) => r.rep))].sort()[0] || '';
      const reps = S.me.role === 'rep' ? [...new Set(S.rows.filter((r) => r.rep_code !== 'NOREP').map((r) => r.rep))] : [name];
      // a rep with several names in the sales data (one per code) is shown as one scorecard
      const xs = reps.map((n) => figures(n, month, visits, rMan));
      const x = xs.length === 1 ? xs[0] : merge(xs);
      title = `Rep scorecard · ${esc(S.me.role === 'rep' ? (S.me.full_name || S.me.email) : name)}`;
      body = cardOne(x, month);
    } else {
      const reps = [...new Set(S.rows.filter((r) => r.rep_code !== 'NOREP' && (!S.f.brand || r.brand === S.f.brand)).map((r) => r.rep))].sort((a, b) => a.localeCompare(b));
      title = 'Rep scorecard · all reps';
      body = teamTable(reps.map((n) => figures(n, month, visits, rMan)), month);
    }
    card.innerHTML = `<h2>${title}${S.f.brand ? ' · ' + esc(S.f.brand) : ''}</h2>${body}`;
    card.onclick = (e) => {
      const tr = e.target.closest('tr[data-screp]'); if (!tr) return;
      e.stopPropagation(); S.mperson = tr.dataset.screp; A().render();
    };
  }
  // combine several sales-data names for one rep (e.g. one name per brand code)
  function merge(xs) {
    const {r2} = A(), s = (k) => xs.reduce((t, x) => t + (x[k] || 0), 0), any = xs.some((x) => x.inData), b = xs[0];
    const vis = xs.find((x) => x.login) || b; // visits are per login, so take them once
    const mT = r2(s('mTarget')), mA = any ? r2(s('mActual')) : null;
    return {...b, mTarget: mT, mActual: mA, manual: s('manual'), pairs: s('pairs'), yTarget: r2(s('yTarget')), yActual: r2(s('yActual')),
      login: xs.some((x) => x.login), done: vis.done, orders: vis.orders, strike: vis.strike, callsMtd: vis.callsMtd, callsToday: vis.callsToday, pros: vis.pros, planned: vis.planned,
      req: vis.req, reqMonth: vis.reqMonth, leaveDays: vis.leaveDays,
      daily: b.days.left ? r2(Math.max(0, mT - (mA || 0)) / b.days.left) : null};
  }

  const css = document.createElement('style');
  css.textContent = '.sc-card{border-top:4px solid var(--red,#F9423A)}.sc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:.8rem}' +
    '.sc-tile{border:1px solid #e5e5e5;border-radius:4px;padding:.7rem .8rem}.sc-tile h3{margin:0 0 .5rem;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em}' +
    '.sc-pie{display:flex;align-items:center;gap:.8rem}.sc-pie svg{flex:none}.sc-big{font-size:1.7rem;font-weight:700;line-height:1.1}.sc-big small{font-size:.9rem;font-weight:400;color:#4A4A4A}' +
    '.sc-l{font-size:.85rem;margin-top:.15rem}.sc-two{display:flex;gap:1.6rem}.sc-two>div{display:flex;flex-direction:column}.sc-k{font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#4A4A4A}.sc-s{font-size:.72rem;color:#4A4A4A;margin-top:.25rem}' +
    '.sc-meter{position:relative;height:10px;background:#E5E5E5;border-radius:5px;margin:.45rem 0 .3rem;overflow:visible}.sc-meter i{position:absolute;left:0;top:0;bottom:0;background:#000;border-radius:5px;transition:width .6s ease-out}' +
    '.sc-meter b{position:absolute;top:-3px;width:2px;height:16px;background:var(--red,#F9423A)}.sc-sl{animation:scIn .5s ease-out both}@keyframes scIn{from{opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.sc-sl{animation:none}.sc-meter i{transition:none}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; place(); }, 60);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
  // visit changes (call reports) should show straight away
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.cr-act [data-cr]')) visitsCache = {key: '', list: []}; }, true);

  window.TCScore = {required, figures, merge, loadDir, pageAll, PER_DAY};
})();
