/* Twincare Sales Dashboard: Export to Excel tab.
   One export only: the year-to-date workbook layout (brand summary, one sheet per brand, client planning, notes, products,
   rep targets, about), with the purchase columns compared by financial year (March to end February): this year = From to To, last year =
   the same dates in the previous financial year. When From and To fall in different financial years, the latest
   financial year's part (its 1 March to To) is compared with the same dates a year earlier, next to the previous
   financial year in full. Choices on the page: Brand, Rep, Planning month, From and To (drop-down calendars).
   Date figures come from daily totals per client line (daily_lines), read only through range_client_totals,
   which applies the same access rules as the rest of the dashboard. Also publishes the daily totals after an
   admin publishes a new extract, and shows their status on the Data & extract tab. Uses window.TCApp, TCPlan, TCTargets. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const R = {bounds: null, from: '', to: '', pending: null, open: null, view: null};
  const pad = (n) => String(n).padStart(2, '0');
  const monthStart = (s) => s.slice(0, 8) + '01';
  const clamp = (s) => { const b = R.bounds; if (!b || !s) return s; return s < b.minFrom ? b.minFrom : s > b.last ? b.last : s; };
  // same date one year earlier (29 Feb becomes 28 Feb)
  const yearBack = (s) => { const [y, m, d] = s.split('-').map(Number); return `${y - 1}-${pad(m)}-${pad(m === 2 && d === 29 ? 28 : d)}`; };
  const yearOn = (s) => { const [y, m, d] = s.split('-').map(Number); return `${y + 1}-${pad(m)}-${pad(m === 2 && d === 29 ? 28 : d)}`; };
  // financial years run 1 March to end February
  const fyStart = (s) => { const [y, m] = s.split('-').map(Number); return `${m >= 3 ? y : y - 1}-03-01`; };
  const fyName = (s) => { const y = Number(fyStart(s).slice(0, 4)); return `FY ${String(y).slice(2)}/${String(y + 1).slice(2)}`; };
  // the dates compared: From to To, or, when they span financial years, the latest financial year's part (1 March to To);
  // last year = the same dates in the financial year before
  const compareSpan = (from, to) => {
    const s = fyStart(to), cFrom = from < s ? s : from;
    return {from: cFrom, to, pyFrom: yearBack(cFrom), pyTo: yearBack(to), split: from < s};
  };
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  async function loadBounds(force) {
    if (R.bounds && !force) return R.bounds;
    const {data, error} = await A().sb.rpc('daily_range_bounds');
    if (error) throw error;
    const x = data && data[0];
    R.bounds = x && x.line_count > 0 ? {first: x.first_date, last: x.last_date, lines: Number(x.line_count)} : {first: null, last: null, lines: 0};
    return R.bounds;
  }

  // ---------- drop-down calendar ----------
  // which: 'from' | 'to'. Both calendars allow any day with data, in any order: picking an end date before the start date
  // moves the start to the 1st of that month (or the first day with data), and the other way round for the start date.
  function limits() {
    const b = R.bounds;
    // where last year's same dates have no data, the last-year columns are left blank
    return {min: b.minFrom, max: b.last};
  }
  function calendarHtml(which) {
    const {esc} = A();
    const lim = limits(which), sel = which === 'from' ? R.from : R.to;
    const [vy, vm] = R.view.split('-').map(Number);
    const first = new Date(vy, vm - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(vy, vm, 0).getDate();
    const minYm = lim.min.slice(0, 7), maxYm = lim.max.slice(0, 7), ym = R.view;
    // month list for the jump selector
    const opts = []; let [y, m] = minYm.split('-').map(Number); const [y2, m2] = maxYm.split('-').map(Number);
    while (y < y2 || (y === y2 && m <= m2)) { const k = `${y}-${pad(m)}`; opts.push(`<option value="${k}" ${k === ym ? 'selected' : ''}>${MON[m - 1]} ${y}</option>`); m++; if (m > 12) { m = 1; y++; } }
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
    for (let d = 1; d <= days; d++) {
      const iso = `${ym}-${pad(d)}`, off = iso < lim.min || iso > lim.max;
      const inRange = R.from && R.to && iso >= R.from && iso <= R.to;
      const cls = ['cal-day', iso === sel ? 'sel' : '', inRange ? 'inr' : '', iso === R.from ? 'rs' : '', iso === R.to ? 're' : ''].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" data-day="${iso}" ${off ? 'disabled' : ''} aria-label="${d} ${MON[vm - 1]} ${vy}"${iso === sel ? ' aria-pressed="true"' : ''}>${d}</button>`;
    }
    return `<div class="cal-head">
        <button type="button" class="cal-nav" data-nav="-1" ${ym <= minYm ? 'disabled' : ''} aria-label="Previous month">‹</button>
        <select class="cal-month" aria-label="Month">${opts.join('')}</select>
        <button type="button" class="cal-nav" data-nav="1" ${ym >= maxYm ? 'disabled' : ''} aria-label="Next month">›</button>
      </div>
      <div class="cal-grid">${DOW.map((d) => `<span class="cal-dow">${d}</span>`).join('')}${cells}</div>
      <p class="cal-foot">${which === 'from' ? 'Choose the first day to include.' : 'Choose the last day to include.'} Available: ${esc(A().fmtDate(R.bounds.minFrom))} to ${esc(A().fmtDate(R.bounds.last))}. Last-year figures exist from ${esc(A().fmtDate(R.bounds.lyFrom))}.</p>`;
  }
  function shiftView(n) { let [y, m] = R.view.split('-').map(Number); m += n; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } R.view = `${y}-${pad(m)}`; }
  function openCal(which) {
    closeCal();
    const pop = document.getElementById('cal-' + which), btn = document.getElementById('dp-' + which);
    if (!pop || !btn) return;
    const lim = limits(which), cur = (which === 'from' ? R.from : R.to) || lim.max;
    R.open = which; R.view = (cur < lim.min ? lim.min : cur > lim.max ? lim.max : cur).slice(0, 7);
    const paint = () => {
      pop.innerHTML = calendarHtml(which);
      pop.querySelectorAll('[data-nav]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); shiftView(Number(b.dataset.nav)); paint(); });
      pop.querySelector('.cal-month').onchange = (e) => { R.view = e.target.value; paint(); };
      pop.querySelectorAll('[data-day]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); pick(which, b.dataset.day); });
    };
    paint();
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
    const s = pop.querySelector('.cal-day.sel') || pop.querySelector('.cal-day:not([disabled])');
    if (s) s.focus();
  }
  function closeCal() {
    for (const w of ['from', 'to']) {
      const pop = document.getElementById('cal-' + w), btn = document.getElementById('dp-' + w);
      if (pop) pop.hidden = true; if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    R.open = null;
  }
  function pick(which, iso) {
    if (which === 'from') { R.from = clamp(iso); if (!R.to || R.to < R.from) R.to = R.from; }
    else { R.to = clamp(iso); if (!R.from || R.from > R.to) R.from = clamp(monthStart(R.to)); }
    closeCal(); paintButtons();
    if (which === 'from') document.getElementById('dp-to')?.focus();
  }
  function paintButtons() {
    const {fmtDate} = A();
    const f = document.getElementById('dp-from-v'), t = document.getElementById('dp-to-v'), s = document.getElementById('dp-sum');
    if (f) f.textContent = R.from ? fmtDate(R.from) : 'Choose a date';
    if (t) t.textContent = R.to ? fmtDate(R.to) : 'Choose a date';
    if (s && R.from && R.to) {
      const days = Math.round((Date.UTC(...R.to.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0))) - Date.UTC(...R.from.split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)))) / 864e5) + 1;
      const cs = compareSpan(R.from, R.to), fd = A().fmtDate;
      const noLy = R.bounds && R.bounds.dataStart && cs.pyFrom < R.bounds.dataStart;
      s.textContent = (cs.split
        ? `${days} days selected, across two financial years. Compared by financial year: ${fyName(cs.from)} ${fd(cs.from)} to ${fd(cs.to)} against ${fyName(cs.pyFrom)} ${fd(cs.pyFrom)} to ${fd(cs.pyTo)}, with ${fyName(cs.pyFrom)} in full alongside.`
        : `${days} day${days === 1 ? '' : 's'} selected (both dates included), compared with ${fd(cs.pyFrom)} to ${fd(cs.pyTo)} (${fyName(cs.pyFrom)}).`) +
        (noLy ? ` The data starts on ${A().fmtDate(R.bounds.dataStart)}, so the last-year columns will be blank and marked “no data”.` : '');
    }
  }
  document.addEventListener('click', (e) => { if (R.open && !e.target.closest('.dp')) closeCal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && R.open) { const w = R.open; closeCal(); document.getElementById('dp-' + w)?.focus(); } });

  // ---------- Export tab ----------
  async function enhanceExport() {
    const {S, esc} = A();
    const go = document.getElementById('xgo');
    if (!go || go.dataset.range) return;
    go.dataset.range = '1';
    const card = go.closest('.card');
    card.classList.add('xr-card'); // cards scroll sideways on phones (overflow-x:auto), which would clip the drop-down calendars
    const lab = (id) => { const el = document.getElementById(id); return el ? el.closest('label') : null; };
    const brandL = lab('xb'), repL = lab('xr'), monL = lab('xmo');
    const xm = document.getElementById('xm');
    card.innerHTML = `<h2>Export to Excel</h2>
      <p class="note">Choose the brand, rep, planning month and dates, then download. The workbook has a brand summary, one sheet per brand with every client line (previous financial year, last year, this year, change, target, forecast, class, rep and status), and client planning, notes, products and rep targets for the planning month. Figures are compared by financial year (March to end February): <b>this year</b> is the dates you choose and <b>last year</b> is the same dates in the previous financial year. If your dates cross into a new financial year, the new year's part (from 1 March) is compared with the same dates a year earlier, and the previous financial year is shown in full. Only data you have access to is included.</p>
      <div class="form xr-form" id="xr-form"></div>
      <div id="rng"><div class="tc-loading">Checking the dates available…</div></div>
      <div class="tools xr-go"><button class="btn red" id="xrgo" disabled>Download Excel</button></div>`;
    const top = document.getElementById('xr-form');
    for (const l of [brandL, repL, monL]) if (l) top.append(l);
    card.append(xm);
    const wrap = document.getElementById('rng'), rgo = document.getElementById('xrgo');

    let b;
    try { b = await loadBounds(true); } catch (e) { wrap.innerHTML = `<p class="msg err">Dates unavailable: ${esc(e.message)}</p>`; return; }
    if (!document.body.contains(wrap)) return;
    const wait = (why) => { wrap.innerHTML = `<p class="note xr-wait">${why}</p>`; };
    if (!b.lines) return wait(`<b>Exports are not switched on yet.</b> They need the daily figures, which are added when the latest extract is published again${S.me.role === 'admin' ? ' (Data &amp; extract tab → process both files → Publish).' : '. Ask your admin to publish the extract again.'}`);
    // the extract starts on the first day of the previous financial year, even when the first sale is a few days later
    const st = S.settings, dataStart = st.prev_fy_start && st.prev_fy_start < b.first ? st.prev_fy_start : b.first;
    b.dataStart = dataStart; b.minFrom = dataStart; b.lyFrom = yearOn(dataStart) < b.last ? yearOn(dataStart) : b.last;
    if (!R.to || R.to > b.last || R.to < b.minFrom) R.to = b.last;
    // default: financial year to date, the same period as the year-to-date workbook
    if (!R.from || R.from > R.to || R.from < b.minFrom) R.from = st.cy_start && st.cy_start >= b.lyFrom && st.cy_start <= R.to ? st.cy_start : monthStart(R.to) < b.minFrom ? b.minFrom : monthStart(R.to);
    wrap.innerHTML = `<div class="xr-dates">
        <div class="dp"><span class="dp-l" id="dp-from-l">From</span>
          <button type="button" class="dp-btn" id="dp-from" aria-haspopup="dialog" aria-expanded="false" aria-controls="cal-from" aria-describedby="dp-from-l"><span id="dp-from-v"></span><i aria-hidden="true">▾</i></button>
          <div class="cal" id="cal-from" role="dialog" aria-label="Choose the start date" hidden></div></div>
        <div class="dp"><span class="dp-l" id="dp-to-l">To</span>
          <button type="button" class="dp-btn" id="dp-to" aria-haspopup="dialog" aria-expanded="false" aria-controls="cal-to" aria-describedby="dp-to-l"><span id="dp-to-v"></span><i aria-hidden="true">▾</i></button>
          <div class="cal" id="cal-to" role="dialog" aria-label="Choose the end date" hidden></div></div>
      </div><p class="note" id="dp-sum"></p>`;
    for (const w of ['from', 'to']) document.getElementById('dp-' + w).onclick = (e) => { e.stopPropagation(); if (R.open === w) closeCal(); else openCal(w); };
    paintButtons();
    rgo.disabled = !S.rows.length;
    rgo.onclick = async (ev) => {
      const {fmtDate, cnt, ymLabel} = A();
      xm.className = 'msg';
      if (!R.from || !R.to) { xm.className = 'msg err'; xm.textContent = 'Choose a start date and an end date.'; return; }
      if (R.from > R.to) { xm.className = 'msg err'; xm.textContent = 'The start date is after the end date.'; return; }
      try {
        ev.target.disabled = true; xm.textContent = 'Preparing your workbook…';
        const f = {brand: document.getElementById('xb').value, rep: document.getElementById('xr').value, seg: '', month: document.getElementById('xmo').value, plan: true, from: R.from, to: R.to};
        const n = await exportPeriod(f);
        const cs = compareSpan(f.from, f.to);
        xm.textContent = n ? `Downloaded ${cnt(n)} client lines: ${fyName(cs.from)} ${fmtDate(cs.from)} to ${fmtDate(cs.to)} against ${fyName(cs.pyFrom)} ${fmtDate(cs.pyFrom)} to ${fmtDate(cs.pyTo)}, plus planning sheets for ${ymLabel(f.month)}.` : 'No purchases match that selection in either year.';
      } catch (e) { xm.className = 'msg err'; xm.textContent = 'Export failed: ' + (e.message || e); }
      finally { ev.target.disabled = false; }
    };
  }

  // ---------- data ----------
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
  // ---------- workbook (same layout as the year-to-date export) ----------
  // Same calculations as the dashboard (app.js): summarize, byBrand and the manual-target adjustment.
  function summarize(rows) {
    const {r2} = A();
    let py = 0, cy = 0, fy = 0, tg = 0, fc = 0;
    for (const r of rows) { py += r.py; cy += r.cy; fy += r.prev_fy; tg += r.target; fc += r.forecast; }
    return {py: r2(py), cy: r2(cy), variance: r2(cy - py), growth: py > 0 ? cy / py - 1 : null, prev_fy: r2(fy), target: r2(tg), forecast: r2(fc),
      growth_req: fy > 0 ? tg / fy - 1 : null, achieved: tg > 0 ? cy / tg : null, fc_vs_target: tg > 0 ? fc / tg : null, gap: r2(fc - tg),
      clients_py: rows.filter((u) => u.py > 0).length, clients_cy: rows.filter((u) => u.cy > 0).length,
      new_clients: rows.filter((u) => u.py <= 0 && u.cy > 0).length, lost_clients: rows.filter((u) => u.py > 0 && u.cy <= 0).length};
  }
  function adjusted(k, rows, opt) {
    const {r2} = A();
    const a = window.TCTargets ? window.TCTargets.fyAdjust(rows, opt) : 0;
    if (!a) return k;
    const tg = r2(k.target + a);
    return {...k, target: tg, achieved: tg > 0 ? k.cy / tg : null, fc_vs_target: tg > 0 ? k.forecast / tg : null, gap: r2(k.forecast - tg), growth_req: k.prev_fy > 0 ? tg / k.prev_fy - 1 : null, adj: a};
  }
  const dayMonth = (s) => { const [, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
  const shortDay = (s) => { const [, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1].slice(0, 3)}`; };
  const spanLabel = (a, b) => (a.slice(0, 4) === b.slice(0, 4) ? `${shortDay(a)} – ${shortDay(b)} ${b.slice(0, 4)}` : `${shortDay(a)} ${a.slice(0, 4)} – ${shortDay(b)} ${b.slice(0, 4)}`);
  const yearLabel = (a, b) => (a.slice(0, 4) === b.slice(0, 4) ? a.slice(0, 4) : `${a.slice(0, 4)}/${b.slice(2, 4)}`);

  async function exportPeriod(f) {
    const {S, sb, fmtDate, r2, L, TG} = A();
    const X = window.XLSX, l = L(), st = S.settings;
    // compared by financial year: see compareSpan
    const cs = compareSpan(f.from, f.to), pyFrom = cs.pyFrom, pyTo = cs.pyTo;
    // last year's same dates start before the data: last-year figures are not available, so they are left blank
    const dataStart = (R.bounds && R.bounds.dataStart) || st.prev_fy_start || '';
    const noLy = !!dataStart && pyFrom < dataStart;
    // clients who bought only before the previous FY: added when the dates reach back that far (Export only, never the dashboard)
    let older = [];
    if (st.prev_fy_start && pyFrom < st.prev_fy_start) {
      const have = new Set(S.rows.map((r) => r.brand + '|' + r.account));
      older = (await pageAll(() => sb.from('archive_lines').select('*').order('brand').order('account')))
        .filter((a) => !have.has(a.brand + '|' + a.account))
        .map((a) => ({...a, archive: true, py: 0, cy: 0, prev_fy: 0, target: 0, forecast: 0, fc_vs_target: null, class: 'NA',
          class_a: a.class_a == null ? null : Number(a.class_a), class_b: a.class_b == null ? null : Number(a.class_b), growth_req: a.growth_req == null ? null : Number(a.growth_req)}));
    }
    const scope = S.rows.concat(older).filter((r) => (!f.brand || r.brand === f.brand) && (!f.rep || r.rep === f.rep));
    if (!scope.length) return 0;
    const get = async (a, b) => new Map((await pageAll(() => sb.rpc('range_client_totals', {p_from: a, p_to: b}).order('brand').order('account'))).map((t) => [t.brand + '|' + t.account, Number(t.value)]));
    const [cyMap, pyMap] = await Promise.all([get(cs.from, cs.to), get(pyFrom, pyTo)]);
    // period purchases replace the year-to-date columns; previous FY, target, forecast and class stay as on the dashboard
    const rows = scope.map((r) => {
      const k = r.brand + '|' + r.account, py = r2(pyMap.get(k) || 0), cy = r2(cyMap.get(k) || 0);
      if (noLy) return {...r, py: null, cy, variance: null, growth: null, status: 'No data last year'};
      const status = py <= 0 && cy > 0 ? 'New' : py > 0 && cy <= 0 ? 'Lost' : py <= 0 ? 'No net purchases' : cy >= py ? 'Growth' : 'Decline';
      return {...r, py, cy, variance: r2(cy - py), growth: py > 0 ? cy / py - 1 : null, status};
    }).filter((r) => (r.py || 0) !== 0 || r.cy !== 0);
    if (!rows.length) return 0;
    const lPy = `${fyName(pyFrom)}${noLy ? ' (no data)' : ''}\n${spanLabel(pyFrom, pyTo)}`, lCy = `${fyName(cs.from)}\n${spanLabel(cs.from, cs.to)}`;
    const lPfy = `${l.pfy}\nfull year`;
    const blank = (k) => (noLy ? {...k, py: null, variance: null, growth: null, new_clients: null, lost_clients: null} : k);
    const font = {name: 'Century Gothic', sz: 10};
    const styles = {
      title: {font: {...font, sz: 14, bold: true}},
      subtitle: {font: {...font, sz: 9, color: {rgb: '666666'}}},
      head: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '000000'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}},
      total: {font: {...font, bold: true}, fill: {fgColor: {rgb: 'EDEDED'}}}
    };
    const fmt = {rand: '"R "#,##0;[Red]-"R "#,##0;"-"', pct: '0.0%;[Red]-0.0%;"-"', int: '#,##0', text: '@'};
    const sheetOf = (title, subtitle, cols, data, totals) => {
      const aoa = [[title], [subtitle], [], cols.map((c) => c[0]), ...data.map((r) => cols.map((c) => c[2](r)))];
      if (totals) aoa.push(cols.map((c, i) => (i === 0 ? 'Total' : c[3] ? c[3](totals) : '')));
      const ws = X.utils.aoa_to_sheet(aoa);
      const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
      set(0, 0, styles.title); set(1, 0, styles.subtitle);
      cols.forEach((c, ci) => set(3, ci, styles.head));
      for (let ri = 4; ri < aoa.length; ri++) cols.forEach((c, ci) => {
        const ref = X.utils.encode_cell({r: ri, c: ci}); const cell = ws[ref]; if (!cell) return;
        const isTot = totals && ri === aoa.length - 1;
        cell.s = {...(isTot ? styles.total : {}), font: {...font, bold: !!isTot}, numFmt: fmt[c[1]] || undefined, alignment: {horizontal: c[1] === 'text' ? 'left' : 'right'}};
        if (isTot) cell.s.fill = styles.total.fill;
      });
      ws['!cols'] = cols.map((c) => ({wch: c[4] || (c[1] === 'text' ? 18 : 14)}));
      ws['!rows'] = [{hpt: 20}, {hpt: 14}, {hpt: 6}, {hpt: 30}];
      ws['!autofilter'] = {ref: X.utils.encode_range({s: {r: 3, c: 0}, e: {r: 3 + data.length, c: cols.length - 1}})};
      return ws;
    };
    const filtersTxt = [f.brand || 'All my brands', f.rep || 'All reps'].join(' · ');
    const subtitle = `${fyName(cs.from)} ${spanLabel(cs.from, cs.to)} vs ${fyName(pyFrom)} ${spanLabel(pyFrom, pyTo)}${cs.split ? ` (dates chosen ${fmtDate(f.from)} to ${fmtDate(f.to)} span two financial years; ${l.pfy} also shown in full)` : ''}${noLy ? ` (last year: no data before ${fmtDate(dataStart)})` : ''} · data to ${st.as_at ? fmtDate(st.as_at) : '–'} · ${filtersTxt} · net, excl. VAT`;
    const wb = X.utils.book_new();
    // summary: clients counted once per brand (as in the year-to-date export)
    const xo = {rep: f.rep, seg: ''};
    const brands = [...new Set(rows.map((r) => r.brand))];
    const cur = (rs) => rs.filter((r) => !r.archive);
    const sum = brands.map((b) => { const br = rows.filter((r) => r.brand === b); return blank(adjusted({brand: b, ...summarize(br)}, cur(br), xo)); }).sort((a, b) => b.cy - a.cy);
    const tot = blank(adjusted(summarize(rows), cur(rows), xo));
    const sCols = [
      ['Brand', 'text', (r) => r.brand, null, 24], [lPy, 'rand', (r) => r.py ?? '', (t) => t.py ?? ''], [lCy, 'rand', (r) => r.cy, (t) => t.cy],
      ['Change', 'rand', (r) => r.variance ?? '', (t) => t.variance ?? ''], ['Growth', 'pct', (r) => r.growth ?? '', (t) => t.growth ?? ''],
      [lPfy, 'rand', (r) => r.prev_fy, (t) => t.prev_fy], ['Growth req', 'pct', (r) => r.growth_req ?? '', (t) => t.growth_req ?? ''],
      [`Target ${l.fy}`, 'rand', (r) => r.target, (t) => t.target], ['Achieved', 'pct', (r) => r.achieved ?? '', (t) => t.achieved ?? ''],
      [`Forecast ${l.fy}`, 'rand', (r) => r.forecast, (t) => t.forecast], ['Fcst vs target', 'pct', (r) => r.fc_vs_target ?? '', (t) => t.fc_vs_target ?? ''],
      ['Clients', 'int', (r) => r.clients_cy, (t) => t.clients_cy], ['New', 'int', (r) => r.new_clients ?? '', (t) => t.new_clients ?? ''], ['Lost', 'int', (r) => r.lost_clients ?? '', (t) => t.lost_clients ?? '']
    ];
    X.utils.book_append_sheet(wb, sheetOf('Brand summary', subtitle, sCols, sum, tot), 'Brand summary');
    const cCols = [
      ['Client', 'text', (r) => r.client, null, 40], ['Account', 'text', (r) => r.account, null, 12], ['Rep', 'text', (r) => r.rep, null, 22],
      ['Client type', 'text', (r) => r.ctype || A().typeOf(r.brand, r.account), null, 16], ['Class', 'text', (r) => r.class, null, 7],
      [lPfy, 'rand', (r) => r.prev_fy, (t) => t.prev_fy], [lPy, 'rand', (r) => r.py ?? '', (t) => t.py ?? ''], [lCy, 'rand', (r) => r.cy, (t) => t.cy],
      ['Change', 'rand', (r) => r.variance ?? '', (t) => t.variance ?? ''], ['Growth', 'pct', (r) => r.growth ?? '', (t) => t.growth ?? ''],
      [`Target ${l.fy}`, 'rand', (r) => r.target, (t) => t.target], [`Forecast ${l.fy}`, 'rand', (r) => r.forecast, (t) => t.forecast],
      ['Fcst vs target', 'pct', (r) => r.fc_vs_target ?? '', (t) => t.fc_vs_target ?? ''], ['Status', 'text', (r) => r.status, null, 14]
    ];
    const used = new Set(['Brand summary', 'About', 'Client planning', 'Notes', 'Products', 'Rep targets']);
    for (const b of sum) {
      const br = rows.filter((r) => r.brand === b.brand).sort((x, y) => y.cy - x.cy);
      let name = b.brand.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim(); let i = 2;
      while (used.has(name)) name = (b.brand.slice(0, 28) + ' ' + i++).replace(/[\[\]:*?\/\\]/g, ' ');
      used.add(name);
      X.utils.book_append_sheet(wb, sheetOf(b.brand + ' – clients', subtitle, cCols, br, blank(summarize(br))), name);
    }
    const about = X.utils.aoa_to_sheet([
      ['Twincare Sales Dashboard export'], [],
      ['Exported by', S.me.email], ['Exported at', new Date().toLocaleString('en-ZA')], ['Data to', st.as_at || ''], ['Extract file', st.extract_file || ''],
      ['Filters', filtersTxt], ['Dates chosen', `${fmtDate(f.from)} to ${fmtDate(f.to)}${cs.split ? ` – these span two financial years, so the latest financial year's part is compared (below) and ${l.pfy} is shown in full` : ''}`],
      ['This year', `${fyName(cs.from)}: ${fmtDate(cs.from)} to ${fmtDate(cs.to)} (both dates included)`], ['Last year', `${fyName(pyFrom)}: ${fmtDate(pyFrom)} to ${fmtDate(pyTo)} (the same dates in the previous financial year)${noLy ? ` – no data: the extract starts on ${fmtDate(dataStart)}, so last-year, change, growth, status, new and lost are left blank` : ''}`],
      ['Planning month', A().ymLabel(f.month)], [],
      ['Definitions'],
      ['Values', 'ActualValue: excl. VAT, net of credit notes'],
      ['Comparison', `Financial years run 1 March to end February. The ${fyName(pyFrom)} and ${fyName(cs.from)} date columns, change, growth, status, clients, new and lost use the dates above. Client lines with no net purchases in either period are left out.`],
      ['Target', `${l.pfy} purchases × (1 + brand growth requirement from the CFM cheat sheet); brand summary adjusted for manual monthly targets (manual less calculated). A full-year figure, not affected by the dates.`],
      ['Forecast', `Full-year forecast as on the dashboard (${l.cy} purchases so far ÷ months elapsed × 12). Not affected by the dates.`],
      ['Achieved', `Purchases in the chosen dates ÷ full-year target (time gone for the year: ${(TG() * 100).toFixed(1)}%)`],
      ['Class', `Per brand on ${l.pfy} purchases; NA = no ${l.pfy} purchases`],
      ['Rep', 'One rep code served the client for the brand; otherwise “No rep” (or the rep a manager assigned)'],
      ['Client type', 'Set per client per brand by managers and admins (client dashboard or Clients page); “Not set” = not typed yet'],
      ['Older clients', `Client lines with no purchases since ${st.prev_fy_start ? fmtDate(st.prev_fy_start) : 'the previous financial year'} are included when the dates reach back that far; their previous FY, target and forecast are zero and their class is NA.`],
      ['Planning sheets', 'Client planning, Notes, Products and Rep targets cover the planning month chosen, not the dates.']
    ]);
    about.A1.s = styles.title; about['!cols'] = [{wch: 16}, {wch: 80}];
    await window.TCPlan.exportSheets(X, wb, rows.filter((r) => !r.archive), f, {sheetOf});
    X.utils.book_append_sheet(wb, about, 'About');
    const fname = `Twincare sales ${f.brand || 'all brands'} ${f.from} to ${f.to}.xlsx`.replace(/[\\/:*?"<>|]/g, ' ');
    X.writeFile(wb, fname);
    return rows.length;
  }

  // ---------- publishing the daily figures (admin, after Publish) ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#fpub');
    if (!b || b.disabled) return;
    const {S} = A();
    if (S.proc && S.proc.res && S.proc.res.dailyLines) { R.pending = S.proc.res; waitForPublish(Date.now()); }
  }, true);
  function waitForPublish(t0) {
    const pm = document.getElementById('pm'), txt = pm ? pm.textContent : '';
    if (/^Published/.test(txt)) return publishDaily(R.pending);
    if (/^Publish failed/.test(txt) || Date.now() - t0 > 15 * 60e3) { R.pending = null; return; }
    setTimeout(() => waitForPublish(t0), 600);
  }
  function dailyMsg() {
    let el = document.getElementById('dmsg');
    if (!el) { const pm = document.getElementById('pm'); if (!pm) return null; el = document.createElement('div'); el.id = 'dmsg'; el.className = 'msg'; pm.after(el); }
    return el;
  }
  async function publishDaily(res) {
    R.pending = null;
    const {sb, cnt} = A(), s = res.stats, rows = res.dailyLines;
    const say = (t, err) => { const el = dailyMsg(); if (el) { el.className = 'msg' + (err ? ' err' : ''); el.textContent = t; } };
    const expect = Math.round((s.prevFy + s.cy) * 100) / 100;
    if (Math.abs(expect - s.dailyTotal) > 1) return say(`Daily figures not published: they total R ${Math.round(s.dailyTotal).toLocaleString('en-ZA')} but the client lines total R ${Math.round(expect).toLocaleString('en-ZA')}. Date-range exports keep the previous daily figures.`, true);
    const size = 5000; let count = 0;
    for (let i = 0; i === 0 || i < rows.length; i += size) {
      say(`Publishing daily figures for date-range exports (${cnt(Math.min(i + size, rows.length))} of ${cnt(rows.length)})…`);
      const r = await sb.rpc('replace_daily_lines', {p_rows: rows.slice(i, i + size), p_reset: i === 0});
      if (r.error) return say('Daily figures not finished: ' + r.error.message + '. Publish again to complete them.', true);
      count = r.data;
    }
    // clients who bought only before the previous FY (when the extract goes further back): Export to Excel only
    let arch = 0;
    if (Array.isArray(res.archiveLines)) {
      const al = res.archiveLines;
      for (let i = 0; i === 0 || i < al.length; i += size) {
        const r = await sb.rpc('replace_archive_lines', {p_rows: al.slice(i, i + size), p_reset: i === 0});
        if (r.error) return say('Daily figures published, but the older-client list did not finish: ' + r.error.message + '. Publish again to complete it.', true);
        arch = r.data;
      }
    }
    R.bounds = null;
    say(`Published ${cnt(count)} daily lines (${A().fmtDate(s.dailyFrom)} to ${A().fmtDate(s.dailyTo)}) for date-range exports; they reconcile to the client totals.${arch ? ` ${cnt(arch)} older client lines (no purchases since ${A().fmtDate(res.meta.prev_fy_start)}) kept for exports only.` : ''}`);
  }

  // ---------- Data tab: daily figures status ----------
  async function dataStatus() {
    const {S, fmtDate, cnt} = A();
    if (S.tab !== 'data' || document.getElementById('dstat')) return;
    const dl = document.querySelector('#main dl.info'); if (!dl) return;
    const dt = document.createElement('dt'), dd = document.createElement('dd'); dd.id = 'dstat';
    dt.textContent = 'Daily figures'; dd.textContent = 'Checking…'; dl.append(dt, dd);
    try {
      const b = await loadBounds(true);
      dd.innerHTML = b.lines ? `${cnt(b.lines)} lines, ${fmtDate(b.first)} to ${fmtDate(b.last)} (for date-range exports)` + (S.settings.as_at && b.last !== S.settings.as_at ? ' <span class="neg">— older than the live data; publish the extract again</span>' : '')
        : '<span class="neg">Not loaded yet; process and publish the extract again to enable date-range exports</span>';
    } catch (e) { dd.textContent = 'Could not check: ' + e.message; }
  }

  const css = document.createElement('style');
  css.textContent = '.card.xr-card{overflow:visible}.xr-form{margin-top:.25rem}.xr-dates{display:flex;flex-wrap:wrap;gap:1rem;margin:.9rem 0 .2rem}.dp{position:relative;display:flex;flex-direction:column;gap:.3rem;min-width:13rem;flex:1 1 13rem;max-width:20rem}.dp-l{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.dp-btn{display:flex;align-items:center;justify-content:space-between;gap:.75rem;font:inherit;font-size:1rem;padding:.65rem .8rem;background:#fff;color:#000;border:2px solid #000;border-radius:3px;cursor:pointer;text-align:left}.dp-btn:hover,.dp-btn[aria-expanded=true]{border-color:var(--red,#F9423A)}.dp-btn:focus-visible{outline:3px solid var(--red,#F9423A);outline-offset:2px}.dp-btn i{font-style:normal;color:var(--red,#F9423A);font-size:.9rem}.cal{position:absolute;top:100%;left:0;z-index:30;margin-top:.35rem;width:18.5rem;max-width:calc(100vw - 2rem);background:#fff;border:1px solid #000;border-radius:3px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:.7rem;animation:calIn .14s ease-out}.cal[hidden]{display:none}@keyframes calIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){.cal{animation:none}}.cal-head{display:flex;align-items:center;gap:.4rem;margin-bottom:.5rem}.cal-month{flex:1;font:inherit;font-weight:700;padding:.3rem;border:1px solid #ccc;border-radius:3px;background:#fff}.cal-nav{font:inherit;font-size:1.2rem;line-height:1;width:2rem;height:2rem;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer}.cal-nav:disabled{opacity:.3;cursor:default}.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}.cal-dow{font-size:.7rem;font-weight:700;text-align:center;color:#4A4A4A;padding:.2rem 0}.cal-day{font:inherit;font-size:.85rem;height:2.1rem;border:0;border-radius:3px;background:transparent;cursor:pointer;color:#000}.cal-day:hover:not(:disabled){background:#eee}.cal-day.inr{background:#fde3e1}.cal-day.rs,.cal-day.re,.cal-day.sel{background:var(--red,#F9423A);color:#fff;font-weight:700}.cal-day:disabled{color:#c4c4c4;cursor:default}.cal-day:focus-visible{outline:2px solid #000;outline-offset:1px}.cal-foot{font-size:.72rem;color:#4A4A4A;margin:.5rem 0 0}.xr-go{margin-top:.6rem}.xr-go .btn{min-width:13rem}.xr-wait{border-left:3px solid var(--red,#F9423A);padding:.5rem .8rem;background:#fafafa;margin:.9rem 0}@media (max-width:600px){.dp{max-width:none}.xr-go .btn{width:100%}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; const {S} = A(); if (S.tab === 'export') enhanceExport(); if (S.tab === 'data') dataStatus(); }, 60);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCRange = {exportPeriod, loadBounds};
})();
