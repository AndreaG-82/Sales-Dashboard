/* Twincare Sales Dashboard: Export to Excel tab, "Month vs month" report.
   One brand, or "All my brands" for users with more than one brand (optionally one rep): each month in the chosen range is set against the same month a year later,
   e.g. March 2025 vs March 2026, April 2025 vs April 2026 … Only months where both years fall inside the range are
   reported; if the range holds no such pair (e.g. a range inside one year), each month is set against the same month a
   year earlier. If the range sits inside one year and the same months a year earlier are not in the data (e.g. a full
   financial year March 2025 to February 2026), each month is set against the same month a year later instead
   (March 2025 vs March 2026 … February 2026 vs February 2027); later months with no data yet are left blank and the
   totals' change and growth use only the months that have a later-year figure.
   A range of over a year that runs to the latest month (e.g. March 2025 to November 2026) also adds the rest of the earlier
   financial year (December 2025 to February 2026, later side blank), so the earlier year shows in full.
   When the last month with data is not complete, its later side runs to the last date in the extract and is
   set against the whole of that month a year earlier (e.g. 1–13 Nov 2026 vs all of Nov 2025).
   Figures: client totals through month_client_totals (same access rules as the dashboard): whole months, and the latest month
   to the last date with data, come from the dashboard's own monthly figures (client_monthly), so they always match the
   dashboard, even if the daily figures are incomplete, and include months loaded from a monthly history file (milk_shake);
   any other dates use the daily figures. The last date with data is the dashboard's data date.
   Workbook: Monthly summary, Clients (one row per client, month pairs side by side), About. All my brands: the summary is
   the total of all the brands; an "All brands" sheet has one row per client per brand (with a Brand column), followed by
   one sheet per brand. Uses window.TCApp, XLSX. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const M = {bounds: null, busy: false};
  const pad = (n) => String(n).padStart(2, '0');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ymAdd = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${pad(m)}`; };
  const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  const ymName = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MON[m - 1]} ${y}`; };
  const ymLong = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONL[m - 1]} ${y}`; };
  const monthsIn = (a, b) => { const out = []; for (let k = a; k <= b; k = ymAdd(k, 1)) out.push(k); return out; };

  // month pairs for a range of months [a..b]; last = last day with data (YYYY-MM-DD)
  // modes: 'within' (both years inside the range), 'previous' (same months a year earlier), 'next' (same months a year later)
  function pairsFor(a, b, last, firstData) {
    const months = monthsIn(a, b), lastYm = last.slice(0, 7);
    let pairs = months.filter((m) => ymAdd(m, -12) >= a).map((m) => [ymAdd(m, -12), m]);
    let mode = 'within';
    if (!pairs.length) { pairs = months.filter((m) => ymAdd(m, -12) >= firstData.slice(0, 7)).map((m) => [ymAdd(m, -12), m]); mode = 'previous'; }
    if (!pairs.length) { pairs = months.filter((m) => m <= lastYm).map((m) => [m, ymAdd(m, 12)]); mode = 'next'; }
    // a 'within' range that runs to the latest month: complete the earlier financial year (to February); the later side of those months has no data yet
    if (mode === 'within' && b === lastYm) { let ly = pairs[pairs.length - 1][0]; while (ly.slice(5) !== '02') { ly = ymAdd(ly, 1); pairs.push([ly, ymAdd(ly, 12)]); } }
    // dates for each side; a month that is not complete yet runs to the last date with data, against the whole month a year earlier
    // in 'next' mode a later month after the last month with data is "future": no figures, shown blank
    return {mode, pairs: pairs.map(([ly, cy]) => {
      const future = cy > lastYm;
      const partial = !future && cy === lastYm && Number(last.slice(8, 10)) < lastDay(cy);
      const dTo = partial ? Number(last.slice(8, 10)) : lastDay(cy), lyTo = partial ? lastDay(ly) : Math.min(dTo, lastDay(ly));
      return {ly, cy, partial, future, dTo, lyFrom: `${ly}-01`, lyTo: `${ly}-${pad(lyTo)}`, cyFrom: `${cy}-01`, cyTo: `${cy}-${pad(dTo)}`};
    }).filter((p) => p.future || p.cy <= lastYm)};
  }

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
  async function loadBounds() {
    if (M.bounds) return M.bounds;
    const {data, error} = await A().sb.rpc('daily_range_bounds');
    if (error) throw error;
    const x = data && data[0];
    M.bounds = x && x.line_count > 0 ? {first: x.first_date, last: x.last_date, lines: Number(x.line_count)} : {first: null, last: null, lines: 0};
    // the dashboard's data date: whole months come from its monthly figures, so they run to that date even if the daily figures stop earlier
    const asAt = A().S.settings.as_at;
    if (M.bounds.lines && asAt && asAt > M.bounds.last) M.bounds.last = asAt;
    return M.bounds;
  }

  // ---------- workbook ----------
  function build(X, o, plan, maps, lines) {
    const {fmtDate, r2} = A();
    const font = {name: 'Century Gothic', sz: 10};
    const st = {
      title: {font: {...font, sz: 14, bold: true}},
      subtitle: {font: {...font, sz: 9, color: {rgb: '666666'}}},
      head: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '000000'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}},
      headCy: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: 'C8102E'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}},
      total: {font: {...font, bold: true}, fill: {fgColor: {rgb: 'EDEDED'}}}
    };
    const fmt = {rand: '"R "#,##0;[Red]-"R "#,##0;"-"', pct: '0.0%;[Red]-0.0%;"-"', int: '#,##0', text: '@'};
    const sheetOf = (title, subtitle, cols, data, totals) => {
      const aoa = [[title], [subtitle], [], cols.map((c) => c[0]), ...data.map((r) => cols.map((c) => c[2](r)))];
      if (totals) aoa.push(cols.map((c, i) => (i === 0 ? 'Total' : c[3] ? c[3](totals) : '')));
      const ws = X.utils.aoa_to_sheet(aoa);
      const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
      set(0, 0, st.title); set(1, 0, st.subtitle);
      cols.forEach((c, ci) => set(3, ci, c[5] ? st.headCy : st.head));
      for (let ri = 4; ri < aoa.length; ri++) cols.forEach((c, ci) => {
        const cell = ws[X.utils.encode_cell({r: ri, c: ci})]; if (!cell) return;
        const isTot = totals && ri === aoa.length - 1;
        cell.s = {font: {...font, bold: !!isTot}, numFmt: fmt[c[1]] || undefined, alignment: {horizontal: c[1] === 'text' ? 'left' : 'right'}};
        if (isTot) cell.s.fill = st.total.fill;
      });
      ws['!cols'] = cols.map((c) => ({wch: c[4] || (c[1] === 'text' ? 18 : 13)}));
      ws['!rows'] = [{hpt: 20}, {hpt: 14}, {hpt: 6}, {hpt: 32}];
      ws['!autofilter'] = {ref: X.utils.encode_range({s: {r: 3, c: 0}, e: {r: 3 + data.length, c: cols.length - 1}})};
      ws['!freeze'] = {xSplit: 2, ySplit: 4};
      return ws;
    };
    const growth = (ly, cy) => (cy === null || cy === undefined ? '' : ly > 0 ? cy / ly - 1 : '');
    const fut = plan.pairs.map((p) => !!p.future), anyFuture = fut.some(Boolean);
    const lab = (p, side) => {
      const ym = side === 'ly' ? p.ly : p.cy;
      if (side === 'cy' && p.future) return `${ymName(ym)}\n(no data yet)`;
      return p.partial ? `${ymName(ym)}\n(${side === 'ly' ? 'full month' : '1–' + p.dTo})` : ymName(ym);
    };
    // totals: tly = all earlier months; tcy = later months with data; tlyM = earlier months that have a later-year figure (for change and growth)
    const sums = (v) => ({
      tly: r2(v.reduce((s, x) => s + x.ly, 0)),
      tcy: r2(v.reduce((s, x) => s + (x.cy || 0), 0)),
      tlyM: r2(v.reduce((s, x, i) => s + (fut[i] ? 0 : x.ly), 0))
    });
    // client rows
    const rows = lines.map((c) => {
      const k = c.brand + '|' + c.account;
      const r = {...c, v: plan.pairs.map((p, i) => ({ly: r2(maps[i].ly.get(k) || 0), cy: fut[i] ? null : r2(maps[i].cy.get(k) || 0)}))};
      Object.assign(r, sums(r.v));
      return r;
    }).filter((r) => r.v.some((x) => x.ly !== 0 || (x.cy || 0) !== 0)).sort((a, b) => b.tcy - a.tcy || b.tly - a.tly);
    const totalsOf = (rs) => {
      const t = {v: plan.pairs.map((p, i) => ({ly: r2(rs.reduce((s, r) => s + r.v[i].ly, 0)), cy: fut[i] ? null : r2(rs.reduce((s, r) => s + (r.v[i].cy || 0), 0))}))};
      Object.assign(t, sums(t.v));
      return t;
    };
    const tot = totalsOf(rows);
    // clients buying: distinct accounts (a client on several brands counts once in the All my brands summary)
    const buying = (pick) => new Set(rows.filter(pick).map((r) => r.account)).size;
    const first = plan.pairs[0], lastP = plan.pairs[plan.pairs.length - 1], partP = plan.pairs.find((p) => p.partial);
    const lastWith = [...plan.pairs].reverse().find((p) => !p.future);
    const span = `${ymName(first.ly)}–${ymName(lastP.ly)} vs ${ymName(first.cy)}–${ymName(lastP.cy)}`;
    const futNote = anyFuture ? ` · later-year months after ${ymName(lastWith ? lastWith.cy : first.cy)} have no data yet (blank)` : '';
    const subtitle = `${o.label} · ${o.rep || 'All reps'} · month vs month: ${span}${partP ? ` (${ymName(partP.cy)} to ${fmtDate(partP.cyTo)}, compared with all of ${ymName(partP.ly)})` : ''}${futNote} · data to ${fmtDate(M.bounds.last)} · net, excl. VAT`;

    const cCols = [
      ['Client', 'text', (r) => r.client, null, 38], ['Account', 'text', (r) => r.account, null, 11], ['Rep', 'text', (r) => r.rep, null, 20],
      ['Client type', 'text', (r) => A().typeOf(r.brand, r.account), null, 16], ['Class', 'text', (r) => r.class || '', null, 7]
    ];
    if (o.all) cCols.splice(2, 0, ['Brand', 'text', (r) => r.brand, null, 18]);
    plan.pairs.forEach((p, i) => {
      cCols.push([lab(p, 'ly'), 'rand', (r) => r.v[i].ly, (t) => t.v[i].ly]);
      cCols.push([lab(p, 'cy'), 'rand', (r) => r.v[i].cy, (t) => t.v[i].cy, 13, true]);
      cCols.push([`${MON[Number(p.cy.slice(5)) - 1]} growth`, 'pct', (r) => growth(r.v[i].ly, r.v[i].cy), (t) => growth(t.v[i].ly, t.v[i].cy), 10]);
    });
    cCols.push([`Total\n${ymName(first.ly)}–${ymName(lastP.ly)}`, 'rand', (r) => r.tly, (t) => t.tly, 15]);
    cCols.push([`Total\n${ymName(first.cy)}–${ymName(lastP.cy)}${anyFuture ? '\n(to date)' : ''}`, 'rand', (r) => r.tcy, (t) => t.tcy, 15, true]);
    if (anyFuture) cCols.push([`Earlier year,\nmatching months\n${ymName(first.ly)}–${ymName(lastWith ? lastWith.ly : first.ly)}`, 'rand', (r) => r.tlyM, (t) => t.tlyM, 16]);
    cCols.push([anyFuture ? 'Change\n(matching months)' : 'Change', 'rand', (r) => r2(r.tcy - r.tlyM), (t) => r2(t.tcy - t.tlyM), anyFuture ? 14 : undefined]);
    cCols.push([anyFuture ? 'Growth\n(matching months)' : 'Growth', 'pct', (r) => growth(r.tlyM, r.tcy), (t) => growth(t.tlyM, t.tcy), anyFuture ? 12 : 10]);

    const sRows = plan.pairs.map((p, i) => ({
      month: MONL[Number(p.cy.slice(5)) - 1] + (p.partial ? ` (1–${p.dTo} vs full month)` : '') + (p.future ? ' (later year: no data yet)' : ''), lyM: ymName(p.ly), cyM: ymName(p.cy), ly: tot.v[i].ly, cy: tot.v[i].cy, future: p.future,
      bl: buying((r) => r.v[i].ly > 0), bc: p.future ? null : buying((r) => r.v[i].cy > 0)
    }));
    const sTot = {ly: tot.tly, cy: tot.tcy, lyM: tot.tlyM, bl: buying((r) => r.tly > 0), bc: buying((r) => r.tcy > 0)};
    const sCols = [
      ['Month', 'text', (r) => r.month, null, anyFuture ? 34 : 18], ['Earlier year', 'text', (r) => r.lyM, () => `${ymName(first.ly)}–${ymName(lastP.ly)}`, 16],
      ['Purchases', 'rand', (r) => r.ly, (t) => t.ly, 15], ['Later year', 'text', (r) => r.cyM, () => `${ymName(first.cy)}–${ymName(lastP.cy)}${anyFuture ? ' (to date)' : ''}`, anyFuture ? 24 : 16],
      ['Purchases ', 'rand', (r) => r.cy, (t) => t.cy, 15, true],
      ['Change', 'rand', (r) => (r.future ? null : r2(r.cy - r.ly)), (t) => r2(t.cy - t.lyM), 14],
      ['Growth', 'pct', (r) => growth(r.ly, r.cy), (t) => growth(t.lyM, t.cy), 10],
      ['Clients buying\n(earlier)', 'int', (r) => r.bl, (t) => t.bl, 12], ['Clients buying\n(later)', 'int', (r) => r.bc, (t) => t.bc, 12, true]
    ];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, sheetOf(`${o.label} – month vs month summary`, subtitle, sCols, sRows, sTot), 'Monthly summary');
    X.utils.book_append_sheet(wb, sheetOf(`${o.label} – clients, month vs month`, subtitle, cCols, rows, tot), o.all ? 'All brands' : 'Clients');
    if (o.all) { // one sheet per brand, same columns without the Brand column
      const bCols = cCols.filter((c) => c[0] !== 'Brand'), used = new Set(['Monthly summary', 'All brands', 'About']);
      for (const br of o.brands) {
        const rs = rows.filter((r) => r.brand === br); if (!rs.length) continue;
        let nm = br.replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Brand', n = 2;
        while (used.has(nm)) nm = `${nm.slice(0, 28)} ${n++}`;
        used.add(nm);
        X.utils.book_append_sheet(wb, sheetOf(`${br} – clients, month vs month`, subtitle.replace(o.label, br), bCols, rs, totalsOf(rs)), nm);
      }
    }
    const compared = plan.mode === 'within'
      ? `Each month is set against the same month a year later, where both fall in the months chosen: ${span}. Months whose partner month falls outside the months chosen are left out.${anyFuture ? ` The months chosen run to the latest month, so the earlier financial year is completed to ${ymLong(lastP.ly)} (full year ${ymName(first.ly)}–${ymName(lastP.ly)}).` : ''}`
      : plan.mode === 'next'
        ? `The months chosen fall within one year and the same months a year earlier are not in the data, so each is set against the same month a year later: ${span}.`
        : `The months chosen fall within one year, so each is set against the same month a year earlier: ${span}.`;
    const about = X.utils.aoa_to_sheet([
      ['Twincare Sales Dashboard – month vs month report'], [],
      ['Exported by', A().S.me.email], ['Exported at', new Date().toLocaleString('en-ZA')], ['Data to', fmtDate(M.bounds.last)],
      ['Brand', o.all ? `All my brands: ${o.brands.join(', ')}` : o.brand], ['Rep', o.rep || 'All reps'], ['Months chosen', `${ymLong(o.from)} to ${ymLong(o.to)}`],
      ['Compared', compared],
      ...(partP ? [['Latest month', `${ymLong(partP.cy)} has data to ${fmtDate(partP.cyTo)} (the last date in the extract); it is set against the whole of ${ymLong(partP.ly)} (${fmtDate(partP.lyFrom)} to ${fmtDate(partP.lyTo)}), so its change and growth compare part of a month with a full month.`]] : []),
      ...(anyFuture ? [['No data yet', `Later-year months after ${ymLong(lastWith ? lastWith.cy : first.cy)} have not happened yet, so they are left blank. The earlier-year total covers every earlier month shown; the total change and growth compare the later-year purchases to date with the matching earlier months only (${ymName(first.ly)}–${ymName(lastWith ? lastWith.ly : first.ly)}).`]] : []),
      [], ['Definitions'],
      ['Values', 'ActualValue: excl. VAT, net of credit notes, by invoice date'],
      ['Figures', 'Whole months (and the latest month to date) come from the dashboard’s monthly figures, so they match the dashboard and the client dashboards, including brands loaded from a monthly history file (milk_shake).'],
      ['Clients', 'Client lines for the brand you have access to (and the rep chosen); clients with no net purchases in any of the months are left out. Rep as on the dashboard (one rep code served the client, otherwise “No rep” or the rep a manager assigned).'],
      ['Client type', 'Set per client per brand by managers and admins (client dashboard or Clients page); “Not set” = not typed yet'],
      ['Growth', 'Later month ÷ earlier month − 1; blank when the earlier month is zero or negative, or the later month has no data yet'],
      ['Clients buying', 'Clients with net purchases above zero in that month' + (o.all ? '; a client buying several of your brands counts once' : '')],
      ...(o.all ? [['All brands', 'One row per client per brand (a client on two brands has two rows), with the Brand column to filter on; each brand also has its own sheet']] : [])
    ]);
    about.A1.s = st.title; about['!cols'] = [{wch: 16}, {wch: 100}];
    X.utils.book_append_sheet(wb, about, 'About');
    return {wb, rows: rows.length};
  }

  async function runReport(o) {
    const {S, sb} = A();
    const b = await loadBounds();
    const plan = pairsFor(o.from, o.to, b.last, (S.settings.prev_fy_start && S.settings.prev_fy_start < b.first ? S.settings.prev_fy_start : b.first));
    if (!plan.pairs.length) throw new Error('No month pairs in that range. Choose months that have data, for example March 2025 to February 2026.');
    o.all = o.brand === '*';
    o.brands = o.all ? [...new Set(S.rows.map((r) => r.brand))].sort((x, y) => x.localeCompare(y)) : [o.brand];
    o.label = o.all ? 'All my brands' : o.brand;
    const inB = new Set(o.brands);
    const lines = S.rows.filter((r) => inB.has(r.brand) && (!o.rep || r.rep === o.rep))
      .map((r) => ({brand: r.brand, account: r.account, client: r.client, rep: r.rep, segment: r.segment, class: r.class}));
    if (!lines.length) return {rows: 0, plan};
    const get = async (a, z) => new Map((await pageAll(() => { const q = sb.rpc('month_client_totals', {p_from: a, p_to: z}); return (o.all ? q : q.eq('brand', o.brand)).order('brand').order('account'); }))
      .map((t) => [t.brand + '|' + t.account, Number(t.value)]));
    const maps = [];
    for (const p of plan.pairs) { const [ly, cy] = await Promise.all([get(p.lyFrom, p.lyTo), p.future ? Promise.resolve(new Map()) : get(p.cyFrom, p.cyTo)]); maps.push({ly, cy}); }
    const X = window.XLSX;
    const res = build(X, o, plan, maps, lines);
    if (!res.rows) return {rows: 0, plan};
    const fname = `Twincare month vs month ${o.label}${o.rep ? ' ' + o.rep : ''} ${o.from} to ${o.to}.xlsx`.replace(/[\\/:*?"<>|]/g, ' ');
    X.writeFile(res.wb, fname);
    return {rows: res.rows, plan};
  }

  // ---------- Export tab: the report card ----------
  async function addCard() {
    const {S, esc, cnt} = A();
    const host = document.querySelector('#main .xr-card');
    if (!host || document.getElementById('mm-card')) return;
    const card = document.createElement('section');
    card.className = 'card'; card.id = 'mm-card';
    card.innerHTML = '<h2>Month vs month report</h2><div class="tc-loading">Checking the months available…</div>';
    (document.getElementById('pr-card') || host).after(card);
    let b;
    try { b = await loadBounds(); } catch (e) { card.innerHTML = `<h2>Month vs month report</h2><p class="msg err">Months unavailable: ${esc(e.message)}</p>`; return; }
    if (!document.body.contains(card)) return;
    if (!b.lines) { card.innerHTML = '<h2>Month vs month report</h2><p class="note">Not available yet: it needs the daily figures, which are added when the extract is published again.</p>'; return; }
    const st = S.settings, firstData = st.prev_fy_start && st.prev_fy_start < b.first ? st.prev_fy_start : b.first;
    const months = monthsIn(firstData.slice(0, 7), b.last.slice(0, 7));
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((x, y) => x.localeCompare(y));
    const multi = brands.length > 1;
    const curBrand = S.f && S.f.brand && brands.includes(S.f.brand) ? S.f.brand : multi ? '*' : brands[0];
    const repsFor = (br) => [...new Set(S.rows.filter((r) => br === '*' || r.brand === br).map((r) => r.rep))].sort((x, y) => (x === 'No rep') - (y === 'No rep') || x.localeCompare(y));
    const opt = (v, sel, txt) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(txt)}</option>`;
    const defFrom = months[0], defTo = months[months.length - 1];
    const lastYm = b.last.slice(0, 7), partialLast = Number(b.last.slice(8)) < lastDay(lastYm);
    card.innerHTML = `<h2>Month vs month report</h2>
      <p class="note">Client purchases for one brand${multi ? ' or <b>All my brands</b>' : ''}, month against month: each month in the range is set against the same month a year later (for example March 2025 vs March 2026, April 2025 vs April 2026 and so on). Months whose partner month is outside the range are left out. If the range sits inside one year, each month is compared with the same month a year earlier. If those earlier months are not in the data (for example a full financial year, March 2025 to February 2026), each month is compared with the same month a year later instead, and later months with no data yet are left blank. A range that runs to the latest month also adds the rest of the earlier financial year (to February), later side blank, so you get that year in full.${partialLast ? ` <b>${esc(ymLong(lastYm))}</b> shows purchases to ${esc(A().fmtDate(b.last))}, the last date in the extract, against the whole of ${esc(ymLong(ymAdd(lastYm, -12)))}.` : ''}${multi ? ' <b>All my brands</b> gives the total of your brands on the summary, an “All brands” sheet with a Brand column, and one sheet per brand.' : ''}</p>
      <div class="form mm-form">
        <label>Brand <select id="mm-b">${multi ? opt('*', curBrand, `All my brands (${brands.length})`) : ''}${brands.map((x) => opt(x, curBrand, x)).join('')}</select></label>
        <label>Rep <select id="mm-r"></select></label>
        <label>From month <select id="mm-f">${months.map((m) => opt(m, defFrom, ymLong(m))).join('')}</select></label>
        <label>To month <select id="mm-t">${months.map((m) => opt(m, defTo, ymLong(m) + (m === b.last.slice(0, 7) && Number(b.last.slice(8)) < lastDay(m) ? ` (month to date, to ${A().fmtDate(b.last)})` : ''))).join('')}</select></label>
      </div>
      <p class="note" id="mm-sum"></p>
      <div class="tools"><button class="btn red" id="mm-go">Download month vs month</button></div>
      <p class="msg" id="mm-m"></p>`;
    const $ = (id) => document.getElementById(id);
    const fillReps = () => { $('mm-r').innerHTML = '<option value="">All reps</option>' + repsFor($('mm-b').value).map((x) => `<option>${esc(x)}</option>`).join(''); };
    const summary = () => {
      const f = $('mm-f').value, t = $('mm-t').value;
      if (f > t) { $('mm-sum').textContent = 'The From month is after the To month.'; return; }
      const p = pairsFor(f, t, b.last, firstData);
      const nFut = p.pairs.filter((x) => x.future).length;
      $('mm-sum').textContent = p.pairs.length
        ? `${p.pairs.length} month pair${p.pairs.length === 1 ? '' : 's'}: ${p.pairs.map((x) => `${ymName(x.ly)} vs ${ymName(x.cy)}`).join(', ')}${p.mode === 'previous' ? ' (compared with the same months a year earlier)' : ''}${p.mode === 'next' ? ' (compared with the same months a year later)' : ''}.${nFut ? ` ${nFut} later month${nFut === 1 ? ' has' : 's have'} no data yet and will be blank.` : ''}`
        : 'No month pairs in that range: choose months that have data.';
    };
    fillReps(); summary();
    $('mm-b').onchange = fillReps; $('mm-f').onchange = summary; $('mm-t').onchange = summary;
    $('mm-go').onclick = async (ev) => {
      const m = $('mm-m'); m.className = 'msg';
      const o = {brand: $('mm-b').value, rep: $('mm-r').value, from: $('mm-f').value, to: $('mm-t').value};
      const lbl = o.brand === '*' ? 'all your brands' : o.brand;
      if (o.from > o.to) { m.className = 'msg err'; m.textContent = 'The From month is after the To month.'; return; }
      try {
        ev.target.disabled = true; m.textContent = 'Preparing your month vs month report…';
        const res = await runReport(o);
        m.textContent = res.rows ? `Downloaded ${cnt(res.rows)} ${o.brand === '*' ? 'client-brand rows' : 'clients'} for ${lbl}, ${res.plan.pairs.length} month pairs.` : `No purchases for ${lbl}${o.rep ? ' (' + o.rep + ')' : ''} in those months.`;
      } catch (e) { m.className = 'msg err'; m.textContent = 'Report failed: ' + (e.message || e); }
      finally { ev.target.disabled = false; }
    };
  }

  const css = document.createElement('style');
  css.textContent = '.mm-form{display:flex;flex-wrap:wrap;gap:.75rem 1rem;margin:.6rem 0}.mm-form label{display:flex;flex-direction:column;gap:.3rem;min-width:11rem;flex:1 1 11rem}#mm-sum{margin:.2rem 0 .6rem}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; if (A().S.tab === 'export') addCard(); }, 120);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCMonthly = {pairsFor, runReport};
})();
