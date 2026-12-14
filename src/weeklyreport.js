/* Twincare Sales Dashboard: weekly management report (Excel), on the Export to Excel page.
   Admins, executives and managers (their own brands only, as everywhere) download one workbook, one table per sheet,
   formatted to copy straight into PowerPoint:
   1 Summary            headline figures
   2 YTD by brand       FY target, target to date, YTD actual, % of target to date, % of FY target
   3 YTD by rep         the same per brand and rep (rep targets: manual rep target, otherwise calculated)
   4 MTD by brand       month target, expected by now, month to date actual, % of target, % of expected
   5 MTD by rep         the same per brand and rep
   6 Rep activity MTD   per rep: visits completed, orders, strike rate, calls seen vs needed (leave adjusted), leave days
   7 Calls by brand     calls seen vs needed per brand (each rep's own requirement, as on the scorecard's brand filter)
   8 Educators MTD      per educator: education hours strike rate (confirmed hours vs Mon-Thu 6 h / Fri 4 h, less public
                        holidays and leave) to date and for the full month, class tickets sold vs target, orders placed
   Targets follow the dashboard's target engine (TCTargets: manual where set, otherwise last year's same month x (1 + brand
   growth %)); "target to date" = the financial year's months before the latest extract month plus that month's target
   pro-rated by working days to the extract date. Sales come from the latest extract; calls and education to yesterday/today.
   Strike rate, calls and leave come from the scorecard (TCScore.figures) and TCLeave, so the figures match My month.
   Uses window.TCApp, TCTargets, TCPlan2, TCScore, TCLeave, TCEdu, XLSX (xlsx-js-style). */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const ROLES = ['admin', 'executive', 'manager'];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const today = () => iso(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return iso(d); };
  const dTxt = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'long', year: 'numeric'});
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  const div = (a, b) => (b ? a / b : null);
  const W = {brand: ''};

  // ---------- figures ----------
  async function build(brandSel) {
    const {S, sb, fyMonths, months, nowKey, r2} = A();
    const T = window.TCTargets, P = window.TCPlan2, SC = window.TCScore;
    if (!T || !P || !SC || !SC.figures) throw new Error('The dashboard is still loading. Try again in a moment.');
    const month = nowKey(), mo = Number(month.slice(5));
    const keys = fyMonths(), nData = months(), lastIdx = nData - 1, cm = keys.findIndex((k) => k.key === month);
    const el = P.elapsed ? P.elapsed(S.settings) : nData;
    const frac = Math.max(0, Math.min(1, el - lastIdx)); // share of the latest extract month gone (working days)
    const inData = cm >= 0 && cm <= lastIdx;
    const mFrac = cm === lastIdx ? frac : cm >= 0 && cm < lastIdx ? 1 : 0;
    const brands = (brandSel ? [brandSel] : [...new Set(S.rows.map((r) => r.brand))]).sort((a, b) => a.localeCompare(b));
    await T.load();
    const [visits, rt] = await Promise.all([
      SC.pageAll(() => sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id')),
      SC.pageAll(() => sb.from('rep_targets').select('*').eq('month', month).order('brand')),
      SC.loadDir(), window.TCLeave ? window.TCLeave.ready() : null]);
    const rMan = new Map(rt.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)]));
    const toDate = (mt) => { let s = 0; for (let i = 0; i < lastIdx; i++) s += mt[i]; return s + (mt[lastIdx] || 0) * frac; };

    // brands
    const brandRows = brands.map((b) => {
      const lines = S.rows.filter((r) => r.brand === b);
      const fy = r2(lines.reduce((s, r) => s + (r.target || 0), 0) + T.fyAdjust(lines));
      const mt = keys.map((k) => T.brandTarget(b, k.key).value || 0);
      const ytd = r2(lines.reduce((s, r) => s + (r.cy || 0), 0)), ytdT = r2(toDate(mt));
      let mtd = 0; if (inData) for (const x of S.monthly) if (x.brand === b && x.month_no === mo) mtd += x.cy || 0;
      const mT = cm >= 0 ? mt[cm] : 0;
      return {brand: b, fy, ytdT, ytd, ytdPct: div(ytd, ytdT), fyPct: div(ytd, fy), mT: r2(mT), mExp: r2(mT * mFrac), mtd: inData ? r2(mtd) : null,
        mPct: inData ? div(mtd, mT) : null, mExpPct: inData ? div(mtd, mT * mFrac) : null, manual: T.brandTarget(b, month).manual};
    });

    // reps per brand
    const repRows = [];
    for (const b of brands) {
      const names = [...new Set(S.rows.filter((r) => r.brand === b && r.rep_code !== 'NOREP').map((r) => r.rep))].sort((a, c) => a.localeCompare(c));
      for (const n of names) {
        const lines = S.rows.filter((r) => r.brand === b && r.rep === n && r.rep_code !== 'NOREP'), codes = [...new Set(lines.map((r) => r.rep_code))];
        const fy = r2(lines.reduce((s, r) => s + (r.target || 0), 0) + T.fyAdjust(lines, {rep: n}));
        const mt = keys.map((k) => codes.reduce((s, c) => s + (T.repTarget(b, c, k.key).value || 0), 0));
        const ytd = r2(lines.reduce((s, r) => s + (r.cy || 0), 0)), ytdT = r2(toDate(mt));
        let mtd = 0; if (inData) for (const x of S.monthly) if (x.brand === b && x.month_no === mo && codes.includes(x.rep_code)) mtd += x.cy || 0;
        const mT = cm >= 0 ? mt[cm] : 0;
        repRows.push({brand: b, rep: n, codes: codes.join(', '), fy, ytdT, ytd, ytdPct: div(ytd, ytdT), fyPct: div(ytd, fy), mT: r2(mT), mExp: r2(mT * mFrac),
          mtd: inData ? r2(mtd) : null, mPct: inData ? div(mtd, mT) : null, mExpPct: inData ? div(mtd, mT * mFrac) : null});
      }
    }

    // rep activity (strike rate, calls) per rep, all their brands in the selection; calls by brand
    const repNames = [...new Set(repRows.map((r) => r.rep))].sort((a, c) => a.localeCompare(c));
    const act = repNames.map((n) => {
      const xs = brands.length === 1 ? [SC.figures(n, month, visits, rMan, brands[0])] : [SC.figures(n, month, visits, rMan, '')];
      const x = xs[0];
      return {rep: n, brands: [...new Set(repRows.filter((r) => r.rep === n).map((r) => r.brand))].join(', '), login: x.login, done: x.done, orders: x.orders,
        strike: x.strike, seen: x.callsMtd, need: x.req, needMonth: x.reqMonth, leave: x.leaveDays || 0, pros: x.pros, planned: x.planned};
    });
    const callBrand = brands.map((b) => {
      const names = [...new Set(repRows.filter((r) => r.brand === b).map((r) => r.rep))];
      let seen = 0, need = 0, done = 0, orders = 0, withLogin = 0;
      for (const n of names) { const x = SC.figures(n, month, visits, rMan, b); if (!x.login) continue; withLogin++; seen += x.callsMtd; need += x.req; done += x.done; orders += x.orders; }
      return {brand: b, reps: names.length, withLogin, seen, need, pct: div(seen, need), done, orders, strike: div(orders, done)};
    });

    // educators
    const edu = await educators(brands, month);
    return {month, asAt: S.settings.as_at || '', brandSel, brands, brandRows, repRows, act, callBrand, edu, inData, frac, mFrac, fyLabel: A().L().fy};
  }

  async function educators(brands, month) {
    const {S, sb} = A(), HOURS = (window.TCEdu && window.TCEdu.HOURS) || {1: 6, 2: 6, 3: 6, 4: 6, 5: 4};
    const {data: dir, error} = await sb.rpc('edu_directory'); if (error) return [];
    const head = String((S.settings || {}).edu_head || '').toLowerCase() === S.me.email;
    const bset = new Set(brands);
    const list = (dir || []).filter((d) => (S.me.role === 'admin' && !W.brand) || (head && !W.brand) || d.brands.some((b) => bset.has(b)));
    if (!list.length) return [];
    const [y, m] = month.split('-').map(Number), last = new Date(y, m, 0).getDate(), from = `${month}-01`, to = `${month}-${pad(last)}`, t = today();
    const rows = await window.TCScore.pageAll(() => sb.from('edu_bookings').select('*').in('educator_email', list.map((d) => d.email)).gte('day', from).lte('day', to).order('day'));
    const out = [];
    for (const d of list) {
      const {data: offRaw} = await sb.rpc('leave_days_for', {p_email: d.email, p_from: from, p_to: to});
      const off = new Set((offRaw || []).map((x) => String(x).slice(0, 10)));
      let benchTD = 0, benchM = 0, leave = 0;
      for (let i = 1; i <= last; i++) {
        const s = `${month}-${pad(i)}`, dw = dOf(s).getDay();
        if (!HOURS[dw] || holiday(s)) continue;
        if (off.has(s)) { leave++; continue; }
        benchM += HOURS[dw]; if (s <= t) benchTD += HOURS[dw];
      }
      const mine = rows.filter((b) => b.educator_email === d.email && (!W.brand || b.brand === W.brand));
      const conf = mine.filter((b) => b.status === 'confirmed');
      const hTD = conf.filter((b) => b.day <= t).reduce((s, b) => s + b.duration_min, 0) / 60, hM = conf.reduce((s, b) => s + b.duration_min, 0) / 60;
      const sem = mine.filter((b) => b.kind === 'seminar' && b.status !== 'cancelled');
      const target = sem.reduce((s, b) => s + (Number(b.ticket_target) || 0), 0), sold = sem.reduce((s, b) => s + (Number(b.tickets_sold) || 0), 0);
      const orders = mine.filter((b) => b.done && b.day <= t && (b.tasks || []).includes('Placed order')).length;
      const waiting = mine.filter((b) => b.status === 'tentative').length;
      out.push({name: d.full_name || d.email, brands: d.brands.join(', '), hTD: Math.round(hTD * 100) / 100, benchTD, strikeTD: div(hTD, benchTD), hM: Math.round(hM * 100) / 100, benchM, strikeM: div(hM, benchM),
        classes: sem.length, target, sold, tixPct: div(sold, target), orders, leave, waiting});
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------- workbook ----------
  function workbook(R) {
    const X = window.XLSX; if (!X) throw new Error('The Excel library has not loaded. Refresh the page and try again.');
    const font = {name: 'Century Gothic', sz: 10};
    const ST = {
      title: {font: {...font, sz: 14, bold: true}},
      sub: {font: {...font, sz: 9, color: {rgb: '4A4A4A'}}},
      head: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '101820'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true},
        border: {bottom: {style: 'medium', color: {rgb: 'DA291C'}}}},
      note: {font: {...font, sz: 8, italic: true, color: {rgb: '4A4A4A'}}, alignment: {wrapText: false}},
    };
    const FMT = {rand: '"R" #,##0;[Red]-"R" #,##0', pct: '0%', int: '#,##0', num: '#,##0.0'};
    const wb = X.utils.book_new();
    const monthName = A().ymLabel(R.month);
    const scope = R.brandSel || (R.brands.length === 1 ? R.brands[0] : `All my brands (${R.brands.length})`);
    const subLine = `${scope} · sales to ${R.asAt ? dTxt(R.asAt) : 'the latest extract'} · calls to ${dTxt(yesterday())} · produced ${dTxt(today())}`;
    // cols: [header, key, type, width, redIf(row) -> bool]
    function add(name, title, cols, rows, opts = {}) {
      const aoa = [[title], [subLine], [], cols.map((c) => c[0])];
      for (const r of rows) aoa.push(cols.map((c) => { const v = typeof c[1] === 'function' ? c[1](r) : r[c[1]]; return v == null || (typeof v === 'number' && !isFinite(v)) ? '' : v; }));
      if (opts.notes) { aoa.push([]); for (const n of opts.notes) aoa.push([n]); }
      const ws = X.utils.aoa_to_sheet(aoa);
      ws['!cols'] = cols.map((c) => ({wch: c[3] || 14}));
      ws['!merges'] = [{s: {r: 0, c: 0}, e: {r: 0, c: Math.max(0, cols.length - 1)}}, {s: {r: 1, c: 0}, e: {r: 1, c: Math.max(0, cols.length - 1)}}];
      ws['!rows'] = [{hpt: 22}, {hpt: 14}, {hpt: 6}, {hpt: 30}];
      const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
      set(0, 0, ST.title); set(1, 0, ST.sub);
      cols.forEach((c, i) => set(3, i, ST.head));
      rows.forEach((row, k) => {
        const r = 4 + k, tot = !!row._total, band = k % 2 === 1 && !tot;
        cols.forEach((c, i) => {
          const ref = X.utils.encode_cell({r, c: i}); if (!ws[ref]) ws[ref] = {t: 's', v: ''};
          const red = c[4] && c[4](row);
          ws[ref].s = {font: {...font, bold: tot || (i === 0 && !!opts.boldFirst), color: red ? {rgb: 'DA291C'} : undefined}, numFmt: FMT[c[2]] || undefined,
            alignment: {horizontal: c[2] === 'text' ? 'left' : 'right', vertical: 'center'},
            fill: tot ? {fgColor: {rgb: 'EDEDED'}} : band ? {fgColor: {rgb: 'F7F6F3'}} : undefined,
            border: tot ? {top: {style: 'thin', color: {rgb: '101820'}}} : {bottom: {style: 'hair', color: {rgb: 'E5E5E5'}}}};
        });
      });
      if (opts.notes) opts.notes.forEach((n, i) => set(4 + rows.length + 1 + i, 0, ST.note));
      X.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    }
    const sum = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const behind = (k, pace) => (r) => r[k] != null && pace != null && r[k] < pace;
    const short = (k) => (r) => r[k] != null && r[k] < 1;

    // totals
    const B = R.brandRows;
    const tot = {brand: 'Total', _total: true, fy: sum(B, 'fy'), ytdT: sum(B, 'ytdT'), ytd: sum(B, 'ytd'), mT: sum(B, 'mT'), mExp: sum(B, 'mExp'), mtd: R.inData ? sum(B, 'mtd') : null};
    tot.ytdPct = div(tot.ytd, tot.ytdT); tot.fyPct = div(tot.ytd, tot.fy); tot.mPct = R.inData ? div(tot.mtd, tot.mT) : null; tot.mExpPct = R.inData ? div(tot.mtd, tot.mExp) : null;
    const tg = A().TG();
    const callsSeen = sum(R.act.filter((a) => a.login), 'seen'), callsNeed = sum(R.act.filter((a) => a.login), 'need');
    const doneAll = sum(R.act.filter((a) => a.login), 'done'), ordAll = sum(R.act.filter((a) => a.login), 'orders');
    const eh = sum(R.edu, 'hTD'), eb = sum(R.edu, 'benchTD');

    // 1 summary
    add('Summary', `Weekly management report · ${monthName}`, [['Measure', 'k', 'text', 46], ['Value', 'v', 'text', 22], ['Target / needed', 't', 'text', 22], ['Achieved', 'p', 'pct', 12, (r) => r.bad]], [
      {k: `Year to date sales (${R.fyLabel})`, v: rnd(tot.ytd), t: `${rnd(tot.ytdT)} to date`, p: tot.ytdPct, bad: tot.ytdPct != null && tot.ytdPct < 1},
      {k: 'Full financial year target', v: rnd(tot.ytd), t: rnd(tot.fy), p: tot.fyPct, bad: tot.fyPct != null && tot.fyPct < tg},
      {k: `Month to date sales (${monthName})`, v: R.inData ? rnd(tot.mtd) : 'Not in the extract yet', t: rnd(tot.mT), p: tot.mPct, bad: tot.mPct != null && tot.mPct < R.mFrac},
      {k: 'Month to date vs expected by now', v: R.inData ? rnd(tot.mtd) : '–', t: rnd(tot.mExp), p: tot.mExpPct, bad: tot.mExpPct != null && tot.mExpPct < 1},
      {k: 'Rep calls seen vs needed (month to date)', v: String(callsSeen), t: String(callsNeed), p: div(callsSeen, callsNeed), bad: callsSeen < callsNeed},
      {k: 'Rep strike rate (orders / completed customer visits)', v: `${ordAll} orders`, t: `${doneAll} visits`, p: div(ordAll, doneAll), bad: false},
      ...(R.edu.length ? [{k: 'Educator education hours (strike rate, month to date)', v: `${Math.round(eh * 10) / 10} h`, t: `${eb} h`, p: div(eh, eb), bad: div(eh, eb) != null && div(eh, eb) < 0.9},
        {k: 'Class tickets sold vs target (this month)', v: String(sum(R.edu, 'sold')), t: String(sum(R.edu, 'target')), p: div(sum(R.edu, 'sold'), sum(R.edu, 'target')), bad: div(sum(R.edu, 'sold'), sum(R.edu, 'target')) != null && div(sum(R.edu, 'sold'), sum(R.edu, 'target')) < 0.9},
        {k: 'Orders placed at education bookings (month to date)', v: String(sum(R.edu, 'orders')), t: '', p: null}] : []),
    ], {boldFirst: true, notes: [`Time gone in the financial year: ${Math.round(tg * 100)}%. Red = behind (sales behind target to date or pace, calls short, educators under 90%).`,
      'Targets: manual brand/rep targets where set, otherwise last year’s same month × (1 + brand growth %).']});

    // 2 YTD by brand
    add('YTD by brand', `Year to date by brand · ${R.fyLabel}`, [['Brand', 'brand', 'text', 26], ['FY target', 'fy', 'rand', 16], ['Target to date', 'ytdT', 'rand', 16], ['YTD actual', 'ytd', 'rand', 16],
      ['Gap to date', (r) => r.ytd - r.ytdT, 'rand', 15], ['% of target to date', 'ytdPct', 'pct', 12, short('ytdPct')], ['% of FY target', 'fyPct', 'pct', 12, behind('fyPct', tg)]], [...B, tot],
    {boldFirst: true, notes: [`Target to date = FY months before the latest extract month + that month pro-rated by working days (${Math.round(R.frac * 100)}% gone). % of FY target is red when behind the ${Math.round(tg * 100)}% of the year gone.`]});

    // 3 YTD by rep
    const repT = brandTotals(R.repRows, ['fy', 'ytdT', 'ytd', 'mT', 'mExp', 'mtd']);
    add('YTD by rep', `Year to date by rep · ${R.fyLabel}`, [['Brand', 'brand', 'text', 22], ['Rep', 'rep', 'text', 26], ['Rep code', 'codes', 'text', 12], ['FY target', 'fy', 'rand', 15], ['Target to date', 'ytdT', 'rand', 15],
      ['YTD actual', 'ytd', 'rand', 15], ['Gap to date', (r) => r.ytd - r.ytdT, 'rand', 14], ['% of target to date', 'ytdPct', 'pct', 12, short('ytdPct')], ['% of FY target', 'fyPct', 'pct', 12, behind('fyPct', tg)]], repT,
    {notes: ['Rep targets = manual rep targets where set, otherwise calculated. Client lines on “No rep” are not in any rep’s figures, so the reps of a brand may not add up to the brand total.']});

    // 4 MTD by brand
    add('MTD by brand', `Month to date by brand · ${monthName}`, [['Brand', 'brand', 'text', 26], ['Month target', 'mT', 'rand', 16], ['Target source', (r) => (r._total ? '' : r.manual ? 'Manual' : 'Calculated'), 'text', 12],
      ['Expected by now', 'mExp', 'rand', 16], ['MTD actual', 'mtd', 'rand', 16], ['Gap to expected', (r) => (r.mtd == null ? null : r.mtd - r.mExp), 'rand', 15], ['% of month target', 'mPct', 'pct', 12, behind('mPct', R.mFrac)], ['% of expected', 'mExpPct', 'pct', 12, short('mExpPct')]], [...B, tot],
    {boldFirst: true, notes: [`Expected by now = month target × working days gone to the extract date (${Math.round(R.mFrac * 100)}%).${R.inData ? '' : ' This month is not in the latest extract yet.'}`]});

    // 5 MTD by rep
    add('MTD by rep', `Month to date by rep · ${monthName}`, [['Brand', 'brand', 'text', 22], ['Rep', 'rep', 'text', 26], ['Month target', 'mT', 'rand', 15], ['Expected by now', 'mExp', 'rand', 15], ['MTD actual', 'mtd', 'rand', 15],
      ['Gap to expected', (r) => (r.mtd == null ? null : r.mtd - r.mExp), 'rand', 14], ['% of month target', 'mPct', 'pct', 12, behind('mPct', R.mFrac)], ['% of expected', 'mExpPct', 'pct', 12, short('mExpPct')]], repT.map((r) => ({...r, mPct: r.mtd == null ? null : div(r.mtd, r.mT), mExpPct: r.mtd == null ? null : div(r.mtd, r.mExp)})));

    // 6 rep activity
    const at = {rep: 'Total (reps with a login)', _total: true, done: doneAll, orders: ordAll, strike: div(ordAll, doneAll), seen: callsSeen, need: callsNeed, needMonth: sum(R.act.filter((a) => a.login), 'needMonth'), leave: sum(R.act, 'leave'), planned: sum(R.act, 'planned')};
    add('Rep activity MTD', `Rep strike rate and calls · ${monthName}`, [['Rep', 'rep', 'text', 26], ['Brands', 'brands', 'text', 26], ['Completed customer visits', (r) => (r.login === false ? null : r.done), 'int', 12], ['Orders', (r) => (r.login === false ? null : r.orders), 'int', 9],
      ['Strike rate', (r) => (r.login === false ? null : r.strike), 'pct', 10], ['Calls seen', (r) => (r.login === false ? null : r.seen), 'int', 10], ['Calls needed to date', (r) => (r.login === false ? null : r.need), 'int', 11, (r) => r.login !== false && r.seen < r.need],
      ['Short (-) / ahead', (r) => (r.login === false ? null : r.seen - r.need), 'int', 11, (r) => r.login !== false && r.seen < r.need], ['Calls seen %', (r) => (r.login === false ? null : div(r.seen, r.need)), 'pct', 10, (r) => r.login !== false && r.seen < r.need],
      ['Leave days', 'leave', 'int', 9], ['Full month needed', (r) => (r.login === false ? null : r.needMonth), 'int', 11], ['Note', (r) => (r.login === false ? 'No dashboard login: visits can’t be counted' : r.pros ? `incl. ${r.pros} prospect call(s)` : ''), 'text', 30]], [...R.act, at],
    {boldFirst: true, notes: ['Strike rate = customer visits ticked “Placed order” / completed customer visits (prospect visits count as calls, not in the strike rate).',
      'Calls needed = Monday–Thursday 8 a day, Friday 2, to yesterday; weekends, public holidays and the rep’s leave days need none.']});

    // 7 calls by brand
    const cb = R.callBrand, ct = {brand: 'Total', _total: true, reps: sum(cb, 'reps'), withLogin: sum(cb, 'withLogin'), seen: sum(cb, 'seen'), need: sum(cb, 'need'), done: sum(cb, 'done'), orders: sum(cb, 'orders')};
    ct.pct = div(ct.seen, ct.need); ct.strike = div(ct.orders, ct.done);
    add('Calls by brand', `Calls seen vs needed by brand · ${monthName}`, [['Brand', 'brand', 'text', 26], ['Reps', 'reps', 'int', 8], ['Reps with a login', 'withLogin', 'int', 10], ['Calls seen', 'seen', 'int', 11], ['Calls needed to date', 'need', 'int', 12],
      ['Short (-) / ahead', (r) => r.seen - r.need, 'int', 11, (r) => r.seen < r.need], ['Calls seen %', 'pct', 'pct', 11, short('pct')], ['Completed customer visits', 'done', 'int', 12], ['Orders', 'orders', 'int', 9], ['Strike rate', 'strike', 'pct', 10]], [...cb, ct],
    {boldFirst: true, notes: ['Calls seen = visits completed for the brand (a visit logged for two brands counts once for each). Calls needed = each rep’s own daily requirement (leave adjusted), as on the scorecard’s brand filter, so a rep on several brands counts in full under each.']});

    // 8 educators
    if (R.edu.length) {
      const E = R.edu, et = {name: 'Total', _total: true, hTD: sum(E, 'hTD'), benchTD: sum(E, 'benchTD'), hM: sum(E, 'hM'), benchM: sum(E, 'benchM'), classes: sum(E, 'classes'), target: sum(E, 'target'), sold: sum(E, 'sold'), orders: sum(E, 'orders'), leave: sum(E, 'leave'), waiting: sum(E, 'waiting')};
      et.strikeTD = div(et.hTD, et.benchTD); et.strikeM = div(et.hM, et.benchM); et.tixPct = div(et.sold, et.target);
      const u90 = (k) => (r) => r[k] != null && r[k] < 0.9;
      add('Educators MTD', `Educators · ${monthName}`, [['Educator', 'name', 'text', 24], ['Brands', 'brands', 'text', 24], ['Hours confirmed to date', 'hTD', 'num', 12], ['Hours needed to date', 'benchTD', 'num', 12], ['Strike rate to date', 'strikeTD', 'pct', 11, u90('strikeTD')],
        ['Hours confirmed (month)', 'hM', 'num', 12], ['Hours needed (month)', 'benchM', 'num', 12], ['Strike rate (month)', 'strikeM', 'pct', 11, u90('strikeM')], ['Classes', 'classes', 'int', 9], ['Ticket target', 'target', 'int', 10],
        ['Tickets sold', 'sold', 'int', 10], ['Tickets %', 'tixPct', 'pct', 10, u90('tixPct')], ['Orders placed', 'orders', 'int', 10], ['Leave days', 'leave', 'int', 9], ['Waiting to confirm', 'waiting', 'int', 10]], [...E, et],
      {boldFirst: true, notes: ['Strike rate = confirmed education hours (bookings and classes) / hours needed: Monday–Thursday 6 h, Friday 4 h (28 a week), less public holidays and leave days. Target 90%.',
        'Tickets = class tickets sold vs the ticket target for this month’s classes (target 90%). Orders = completed education bookings ticked “Placed order”.']});
    }
    return wb;
  }
  const rnd = (v) => 'R ' + Math.round(v || 0).toLocaleString('en-ZA').replace(/,/g, ' ');
  // rows grouped by brand with a brand subtotal after each brand
  function brandTotals(rows, keys) {
    const out = [];
    for (const b of [...new Set(rows.map((r) => r.brand))]) {
      const rs = rows.filter((r) => r.brand === b); out.push(...rs);
      const t = {brand: `${b} total (reps)`, rep: '', codes: '', _total: true};
      for (const k of keys) t[k] = rs.some((r) => r[k] != null) ? rs.reduce((s, r) => s + (Number(r[k]) || 0), 0) : null;
      t.ytdPct = div(t.ytd, t.ytdT); t.fyPct = div(t.ytd, t.fy); t.mPct = t.mtd == null ? null : div(t.mtd, t.mT); t.mExpPct = t.mtd == null ? null : div(t.mtd, t.mExp);
      out.push(t);
    }
    return out;
  }

  // ---------- the card on Export to Excel ----------
  function place() {
    const {S, esc} = A();
    if (S.tab !== 'export' || !ROLES.includes(S.me.role)) return;
    const main = document.getElementById('main'); if (!main || document.getElementById('wr-card') || !main.firstElementChild || main.querySelector('.tc-loading')) return;
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    if (W.brand && !brands.includes(W.brand)) W.brand = '';
    const card = document.createElement('section'); card.className = 'card wr-card'; card.id = 'wr-card';
    card.innerHTML = `<h2>Weekly management report</h2>
      <p class="note">One Excel workbook, one table per sheet, ready to copy into PowerPoint: year to date and month to date target vs achieved by brand and by rep, rep strike rate and calls (month to date), calls by brand, and educators (education hours strike rate, class tickets vs target, orders placed). Sales are as at the latest extract${S.settings.as_at ? ` (${esc(dTxt(S.settings.as_at))})` : ''}; calls to yesterday.</p>
      <div class="filters"><label>Brand <select id="wr-brand"><option value="">${brands.length > 1 ? `All my brands (${brands.length})` : esc(brands[0] || '')}</option>${brands.length > 1 ? brands.map((b) => `<option ${b === W.brand ? 'selected' : ''}>${esc(b)}</option>`).join('') : ''}</select></label></div>
      <div class="tools"><button type="button" class="btn red" id="wr-go">Download weekly report</button></div><div class="msg" id="wr-msg"></div>`;
    main.prepend(card);
    card.querySelector('#wr-brand').onchange = (e) => { W.brand = e.target.value; };
    card.querySelector('#wr-go').onclick = async (e) => {
      const m = card.querySelector('#wr-msg'), b = e.target;
      b.disabled = true; m.className = 'msg'; m.textContent = 'Building the report…';
      try {
        const R = await build(W.brand);
        const wb = workbook(R);
        const name = `Twincare weekly report ${W.brand ? W.brand.replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ' : ''}${today()}.xlsx`;
        window.XLSX.writeFile(wb, name);
        m.textContent = `Downloaded ${name}.`;
      } catch (err) { m.className = 'msg err'; m.textContent = 'The report could not be built: ' + (err.message || err); }
      finally { b.disabled = false; }
    };
  }

  const css = document.createElement('style');
  css.textContent = '.wr-card{border-top:4px solid var(--red,#F9423A)}.wr-card .filters{margin:.5rem 0}@media (max-width:600px){.wr-card .btn{width:100%}}';
  document.head.appendChild(css);
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => { tick = null; if (window.TCApp && A().S && A().S.me) { try { place(); } catch (e) { console.warn('Weekly report:', e); } } }, 80);
  }).observe(document.body, {childList: true, subtree: true});
  window.TCWeekly = {build, workbook};
})();
