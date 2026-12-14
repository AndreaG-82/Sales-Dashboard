/* Twincare Sales Dashboard: Product report (period vs period).
   A separate report on the Export to Excel tab: product purchases for one brand (optionally one rep) in a current period,
   compared with a previous period (by default the same dates a year earlier). One workbook with a product summary, a
   client-by-product sheet and an About sheet. Figures come from daily product totals (product_daily), read only through
   range_product_compare, which applies the same access rules as the rest of the dashboard.
   The later of the two periods is always treated as the current one (2 Dec 2026), so dates entered the wrong way round
   can't reverse the change, growth and status. Two statuses (2 Dec 2026): Sales (R), on value, and Product (Qty), on units.
   The main Excel export no longer has a Products sheet. Publishing: the daily product totals are published after an
   admin publishes a new extract (when the publish message appears), with a manual button on the Data & extract tab as a
   fallback. Uses window.TCApp and window.TCPlan. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const P = {pending: null, pmBefore: '', bounds: null, busy: false, status: '', from: '', to: '', cfrom: '', cto: ''};
  const pad = (n) => String(n).padStart(2, '0');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const yearBack = (s) => { const [y, m, d] = s.split('-').map(Number); return `${y - 1}-${pad(m)}-${pad(m === 2 && d === 29 ? 28 : d)}`; };
  const dmy = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  const span = (a, b) => `${dmy(a)} – ${dmy(b)}`;
  // short period for headings: '1 Mar – 31 Oct 2025', or '1 Oct 25 – 31 Oct 26' across years
  const shortSpan = (a, b) => {
    const [ya, ma, da] = a.split('-').map(Number), [yb, mb, db] = b.split('-').map(Number);
    return ya === yb ? `${da} ${MON[ma - 1]} – ${db} ${MON[mb - 1]} ${yb}` : `${da} ${MON[ma - 1]} ${String(ya).slice(2)} – ${db} ${MON[mb - 1]} ${String(yb).slice(2)}`;
  };
  const r2 = (x) => Math.round(x * 100) / 100;

  // ---------- calculations (pure; tested in Node) ----------
  // the later period is always the current one: later start date, or the same start and a later end date
  function orderPeriods(o) {
    const later = o.cfrom > o.from || (o.cfrom === o.from && o.cto > o.to);
    return later ? {...o, from: o.cfrom, to: o.cto, cfrom: o.from, cto: o.to, swapped: true} : {...o, swapped: false};
  }
  function statusOf(x) {
    const ly = x.lv !== 0 ? x.lv : x.lq, cy = x.cv !== 0 ? x.cv : x.cq;
    if (ly > 0 && cy <= 0) return 'Not bought this period';
    if (ly <= 0 && cy > 0) return 'New product';
    if (ly > 0 && cy > 0) return cy > ly ? 'Growth' : cy < ly ? 'Decline' : 'No change';
    return 'Credits only';
  }
  // product status on units only (net of returns)
  function statusQty(lq, cq) {
    if (lq > 0 && cq <= 0) return 'Not bought this period';
    if (lq <= 0 && cq > 0) return 'New product';
    if (lq > 0 && cq > 0) return cq > lq ? 'Growth' : cq < lq ? 'Decline' : 'No change';
    return 'Credits only';
  }
  // data: range_product_compare rows {b,a,p,n,lq,lv,cq,cv} (l = previous period, c = current period); who: brand|account -> {client, rep}
  function buildLines(data, who) {
    const out = [];
    for (const x of data) {
      const w = who.get(x.b + '|' + x.a); if (!w) continue;
      const lq = Number(x.lq) || 0, lv = Number(x.lv) || 0, cq = Number(x.cq) || 0, cv = Number(x.cv) || 0;
      if (!lq && !lv && !cq && !cv) continue;
      out.push({client: w.client, account: x.a, rep: w.rep, brand: x.b, code: x.p, product: x.n, lq, lv, cq, cv,
        dq: r2(cq - lq), dv: r2(cv - lv), growth: lv > 0 ? cv / lv - 1 : null, status: statusOf({lq, lv, cq, cv}), statusQ: statusQty(lq, cq)});
    }
    out.sort((a, b) => a.client.localeCompare(b.client) || (b.cv - a.cv) || (b.lv - a.lv) || a.code.localeCompare(b.code));
    return out;
  }
  function summarize(lines) {
    const m = new Map();
    for (const l of lines) {
      const k = l.code || l.product;
      let s = m.get(k);
      if (!s) { s = {code: l.code, product: l.product, lq: 0, lv: 0, cq: 0, cv: 0, lc: new Set(), cc: new Set()}; m.set(k, s); }
      s.lq += l.lq; s.lv += l.lv; s.cq += l.cq; s.cv += l.cv;
      if (l.lv > 0 || l.lq > 0) s.lc.add(l.account); if (l.cv > 0 || l.cq > 0) s.cc.add(l.account);
    }
    return [...m.values()].map((s) => {
      const lq = r2(s.lq), lv = r2(s.lv), cq = r2(s.cq), cv = r2(s.cv);
      return {code: s.code, product: s.product, lq, lv, cq, cv, dq: r2(cq - lq), dv: r2(cv - lv), growth: lv > 0 ? cv / lv - 1 : null,
        lclients: s.lc.size, cclients: s.cc.size, status: statusOf({lq, lv, cq, cv}), statusQ: statusQty(lq, cq)};
    }).sort((a, b) => (b.cv - a.cv) || (b.lv - a.lv) || a.code.localeCompare(b.code));
  }
  function totalsOf(rows) {
    let lq = 0, lv = 0, cq = 0, cv = 0;
    for (const r of rows) { lq += r.lq; lv += r.lv; cq += r.cq; cv += r.cv; }
    return {lq: r2(lq), lv: r2(lv), cq: r2(cq), cv: r2(cv), dq: r2(cq - lq), dv: r2(cv - lv), growth: lv > 0 ? cv / lv - 1 : null};
  }

  // same sheet style as the main export
  function sheetOf(X, title, subtitle, cols, data, totals) {
    const font = {name: 'Century Gothic', sz: 10};
    const st = {title: {font: {...font, sz: 14, bold: true}}, subtitle: {font: {...font, sz: 9, color: {rgb: '666666'}}},
      head: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '000000'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}},
      total: {fill: {fgColor: {rgb: 'EDEDED'}}}};
    const fmt = {rand: '"R "#,##0;[Red]-"R "#,##0;"-"', pct: '0.0%;[Red]-0.0%;"-"', int: '#,##0;[Red]-#,##0;"-"', text: '@'};
    const aoa = [[title], [subtitle], [], cols.map((c) => c[0]), ...data.map((r) => cols.map((c) => c[2](r)))];
    if (totals) aoa.push(cols.map((c, i) => (i === 0 ? 'Total' : c[3] ? c[3](totals) : '')));
    const ws = X.utils.aoa_to_sheet(aoa);
    const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
    set(0, 0, st.title); set(1, 0, st.subtitle);
    cols.forEach((c, ci) => set(3, ci, st.head));
    for (let ri = 4; ri < aoa.length; ri++) cols.forEach((c, ci) => {
      const cell = ws[X.utils.encode_cell({r: ri, c: ci})]; if (!cell) return;
      const isTot = totals && ri === aoa.length - 1;
      cell.s = {font: {...font, bold: !!isTot}, numFmt: fmt[c[1]] || undefined, alignment: {horizontal: c[1] === 'text' ? 'left' : 'right'}};
      if (isTot) cell.s.fill = st.total.fill;
    });
    ws['!cols'] = cols.map((c) => ({wch: c[4] || (c[1] === 'text' ? 18 : 14)}));
    ws['!rows'] = [{hpt: 20}, {hpt: 14}, {hpt: 6}, {hpt: 44}];
    ws['!autofilter'] = {ref: X.utils.encode_range({s: {r: 3, c: 0}, e: {r: 3 + data.length, c: cols.length - 1}})};
    ws['!freeze'] = {xSplit: 0, ySplit: 4};
    return ws;
  }
  // o: {brand, rep, from, to, cfrom, cto, email, asAt}; from/to = current period, cfrom/cto = previous period
  function buildWorkbook(X, data, who, o) {
    const lines = buildLines(data, who), sum = summarize(lines);
    const tP = `(${shortSpan(o.from, o.to)})`, cP = `(${shortSpan(o.cfrom, o.cto)})`;
    const sub = `${o.brand} · ${o.rep || 'All reps'} · current period ${span(o.from, o.to)} vs previous period ${span(o.cfrom, o.cto)} · net, excl. VAT`;
    const num = (lab, k, t) => [lab, t, (r) => r[k], (x) => x[k], t === 'int' ? 11 : 14];
    const sCols = [['Product code', 'text', (r) => r.code, null, 13], ['Product', 'text', (r) => r.product, null, 46],
      num(`Qty ${cP}`, 'lq', 'int'), num(`Value ${cP}`, 'lv', 'rand'), num(`Qty ${tP}`, 'cq', 'int'), num(`Value ${tP}`, 'cv', 'rand'),
      num('Qty change', 'dq', 'int'), num('Value change', 'dv', 'rand'), ['Growth', 'pct', (r) => r.growth ?? '', (x) => x.growth ?? '', 9],
      [`Clients ${cP}`, 'int', (r) => r.lclients, null, 10], [`Clients ${tP}`, 'int', (r) => r.cclients, null, 10], ['Status – Sales (R)', 'text', (r) => r.status, null, 22], ['Status – Product (Qty)', 'text', (r) => r.statusQ, null, 22]];
    const cCols = [['Client', 'text', (r) => r.client, null, 40], ['Account', 'text', (r) => r.account, null, 12], ['Rep', 'text', (r) => r.rep, null, 22],
      ['Product code', 'text', (r) => r.code, null, 13], ['Product', 'text', (r) => r.product, null, 44],
      num(`Qty ${cP}`, 'lq', 'int'), num(`Value ${cP}`, 'lv', 'rand'), num(`Qty ${tP}`, 'cq', 'int'), num(`Value ${tP}`, 'cv', 'rand'),
      num('Qty change', 'dq', 'int'), num('Value change', 'dv', 'rand'), ['Growth', 'pct', (r) => r.growth ?? '', (x) => x.growth ?? '', 9], ['Status – Sales (R)', 'text', (r) => r.status, null, 22], ['Status – Product (Qty)', 'text', (r) => r.statusQ, null, 22]];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, sheetOf(X, `${o.brand} – product purchases by product`, sub, sCols, sum, totalsOf(sum)), 'Product summary');
    X.utils.book_append_sheet(wb, sheetOf(X, `${o.brand} – product purchases by client`, sub, cCols, lines, totalsOf(lines)), 'By client');
    const about = X.utils.aoa_to_sheet([
      ['Twincare Sales Dashboard – Product report'], [],
      ['Exported by', o.email || ''], ['Exported at', new Date().toLocaleString('en-ZA')], ['Data to', o.asAt || ''],
      ['Brand', o.brand], ['Rep', o.rep || 'All reps'],
      ['Current period', `${span(o.from, o.to)} (both dates included)`], ['Previous period', `${span(o.cfrom, o.cto)} (both dates included)`], [],
      ['Definitions'],
      ['Values', 'ActualValue: excl. VAT, net of credit notes. Quantities: ActualQuantity, net of returns.'],
      ['Periods', 'The later of the two periods is always the current one. Change = current − previous; Growth = current ÷ previous − 1.'],
      ['Product summary', 'One line per product, all clients added together; clients = number of clients who bought it in each period.'],
      ['By client', 'One line per client and product.'],
      ['Status – Sales (R)', 'On value (excl. VAT): Growth: bought in both periods, current value higher; Decline: current value lower; No change: the same; New product: current period only; Not bought this period: previous period only; Credits only: no net purchases. Lines with no value (e.g. free stock) are judged on quantity.'],
      ['Status – Product (Qty)', 'On units (net of returns): Growth: bought in both periods, more units in the current period; Decline: fewer units; No change: the same units; New product: current period only; Not bought this period: previous period only; Credits only: no net units.'],
      ['Access', 'Only clients you have access to are included (managers: their brands; reps: their own clients).']
    ]);
    about.A1.s = {font: {name: 'Century Gothic', sz: 14, bold: true}}; about['!cols'] = [{wch: 24}, {wch: 100}];
    X.utils.book_append_sheet(wb, about, 'About');
    return {wb, lines: lines.length, products: sum.length};
  }

  // ---------- data ----------
  async function loadBounds() {
    const {data, error} = await A().sb.rpc('product_daily_bounds');
    if (error) throw error;
    const x = data && data[0];
    return x && Number(x.line_count) > 0 ? {first: x.first_date, last: x.last_date, lines: Number(x.line_count), total: Number(x.total)} : {lines: 0};
  }
  async function whoFor(brand, rep) {
    const {S, sb} = A();
    const who = new Map();
    for (const r of S.rows) if (r.brand === brand && (!rep || r.rep === rep)) who.set(r.brand + '|' + r.account, {client: r.client, rep: r.rep});
    if (!rep) { // clients who bought only before the previous FY (export-only lines)
      const {data} = await sb.from('archive_lines').select('brand,account,client,rep').eq('brand', brand);
      for (const a of data || []) if (!who.has(a.brand + '|' + a.account)) who.set(a.brand + '|' + a.account, {client: a.client, rep: a.rep});
    }
    return who;
  }
  async function runReport(o0) {
    const {S, sb} = A();
    const o = orderPeriods(o0);
    const {data, error} = await sb.rpc('range_product_compare', {p_from: o.from, p_to: o.to, p_ly_from: o.cfrom, p_ly_to: o.cto, p_brand: o.brand});
    if (error) throw error;
    const who = await whoFor(o.brand, o.rep);
    const res = buildWorkbook(window.XLSX, Array.isArray(data) ? data : [], who, {...o, email: S.me.email, asAt: S.settings.as_at});
    res.swapped = o.swapped;
    if (!res.lines) return res;
    const fname = `Twincare products ${o.brand} ${o.from} to ${o.to} vs ${o.cfrom} to ${o.cto}.xlsx`.replace(/[\\/:*?"<>|]/g, ' ');
    window.XLSX.writeFile(res.wb, fname);
    return res;
  }

  // ---------- Export tab: the report card ----------
  async function addCard() {
    const {S, esc, cnt} = A();
    const host = document.querySelector('#main .xr-card');
    if (!host || document.getElementById('pr-card')) return;
    const card = document.createElement('section');
    card.className = 'card'; card.id = 'pr-card';
    card.innerHTML = '<h2>Product report</h2><div class="tc-loading">Checking the product figures…</div>';
    host.after(card);
    let b;
    try { b = await loadBounds(); P.bounds = b; } catch (e) { card.innerHTML = `<h2>Product report</h2><p class="msg err">Product figures unavailable: ${esc(e.message)}</p>`; return; }
    if (!document.body.contains(card)) return;
    if (!b.lines) {
      card.innerHTML = `<h2>Product report</h2><p class="note pr-wait"><b>Not available yet.</b> The product figures are added when the extract is published again${S.me.role === 'admin' ? ' (Data &amp; extract tab → process both files → Publish; or “Publish product figures” there after processing).' : '. Ask your admin to publish the extract again.'}</p>`;
      return;
    }
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((x, y) => x.localeCompare(y));
    if (!P.to || P.to > b.last || P.to < b.first) P.to = b.last;
    if (!P.from || P.from > P.to || P.from < b.first) P.from = P.to.slice(0, 8) + '01';
    if (!P.cfrom || !P.cto) { P.cfrom = yearBack(P.from); P.cto = yearBack(P.to); }
    const curBrand = S.f && S.f.brand && brands.includes(S.f.brand) ? S.f.brand : brands[0];
    const repsFor = (br) => [...new Set(S.rows.filter((r) => r.brand === br).map((r) => r.rep))].sort((x, y) => (x === 'No rep') - (y === 'No rep') || x.localeCompare(y));
    const dateIn = (id, v) => `<input type="date" id="${id}" value="${v}" min="${b.first}" max="${b.last}" required>`;
    card.innerHTML = `<h2>Product report: period vs period</h2>
      <p class="note">Products a brand’s clients bought in the current period compared with a previous period, by product and by client. The previous period defaults to the same dates a year earlier; change it to compare any two periods. The later of the two periods is always treated as the current one. Product figures run from ${esc(dmy(b.first))} to ${esc(dmy(b.last))}. Only clients you have access to are included.</p>
      <div class="form pr-form">
        <label>Brand <select id="pr-b">${brands.map((x) => `<option ${x === curBrand ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label>Rep <select id="pr-r"></select></label>
      </div>
      <div class="pr-periods">
        <fieldset><legend>Current period</legend><label>From ${dateIn('pr-f', P.from)}</label><label>To ${dateIn('pr-t', P.to)}</label></fieldset>
        <fieldset><legend>Previous period</legend><label>From ${dateIn('pr-cf', P.cfrom)}</label><label>To ${dateIn('pr-ct', P.cto)}</label>
          <button type="button" class="btn ghost pr-ly" id="pr-ly">Same dates last year</button></fieldset>
      </div>
      <div class="tools"><button class="btn red" id="pr-go">Download product report</button></div>
      <div class="msg" id="pr-m"></div>`;
    const $ = (id) => document.getElementById(id);
    const fillReps = () => { $('pr-r').innerHTML = '<option value="">All reps</option>' + repsFor($('pr-b').value).map((x) => `<option>${esc(x)}</option>`).join(''); };
    fillReps(); $('pr-b').onchange = fillReps;
    const keep = () => { P.from = $('pr-f').value; P.to = $('pr-t').value; P.cfrom = $('pr-cf').value; P.cto = $('pr-ct').value; };
    for (const id of ['pr-f', 'pr-t', 'pr-cf', 'pr-ct']) $(id).onchange = keep;
    $('pr-ly').onclick = () => { keep(); if (P.from && P.to) { $('pr-cf').value = P.cfrom = yearBack(P.from); $('pr-ct').value = P.cto = yearBack(P.to); } };
    $('pr-go').onclick = async (ev) => {
      keep();
      const m = $('pr-m'); m.className = 'msg';
      let o = {brand: $('pr-b').value, rep: $('pr-r').value, from: P.from, to: P.to, cfrom: P.cfrom, cto: P.cto};
      const bad = !o.from || !o.to || !o.cfrom || !o.cto ? 'Choose all four dates.'
        : o.from > o.to ? 'Current period: the start date is after the end date.' : o.cfrom > o.cto ? 'Previous period: the start date is after the end date.' : '';
      if (bad) { m.className = 'msg err'; m.textContent = bad; return; }
      // dates entered the wrong way round: move them to the right boxes so the screen matches the report
      const ord = orderPeriods(o);
      if (ord.swapped) {
        $('pr-f').value = P.from = ord.from; $('pr-t').value = P.to = ord.to; $('pr-cf').value = P.cfrom = ord.cfrom; $('pr-ct').value = P.cto = ord.cto;
        o = {brand: o.brand, rep: o.rep, from: ord.from, to: ord.to, cfrom: ord.cfrom, cto: ord.cto};
      }
      const sw = ord.swapped ? ` The previous-period dates were the later ones, so the periods were swapped: ${span(o.from, o.to)} is the current period.` : '';
      const note = [o.from, o.cfrom].some((d) => d < b.first) ? ` Note: product figures start on ${dmy(b.first)}, so dates before that show nothing.` : '';
      try {
        ev.target.disabled = true; m.textContent = 'Preparing your product report…';
        const res = await runReport(o);
        m.textContent = (res.lines ? `Downloaded ${cnt(res.products)} products and ${cnt(res.lines)} client lines for ${o.brand}.` : `No product purchases for ${o.brand}${o.rep ? ' (' + o.rep + ')' : ''} in either period.`) + sw + note;
      } catch (e) { m.className = 'msg err'; m.textContent = 'Report failed: ' + (e.message || e); }
      finally { ev.target.disabled = false; }
    };
  }

  // ---------- main export: no Products sheet ----------
  function wrapPlan() {
    const T = window.TCPlan;
    if (!T || !T.exportSheets || T.exportSheets.__tcProducts) return;
    const orig = T.exportSheets;
    const wrapped = async function (X, wb, rows, f) {
      const res = await orig.apply(this, arguments);
      if (f && f.from && f.to && wb.Sheets.Products) {
        delete wb.Sheets.Products; wb.SheetNames = wb.SheetNames.filter((n) => n !== 'Products'); wb.__tcProducts = true;
      }
      return res;
    };
    wrapped.__tcProducts = true;
    T.exportSheets = wrapped;
  }
  function wrapWrite() {
    const X = window.XLSX;
    if (!X || X.writeFile.__tcProducts) return;
    const orig = X.writeFile;
    const w = function (wb) {
      try {
        const ab = wb && wb.__tcProducts && wb.Sheets.About;
        if (ab) {
          const rows = X.utils.sheet_to_json(ab, {header: 1, defval: ''});
          const i = rows.findIndex((r) => r[0] === 'Planning sheets');
          if (i >= 0) ab[X.utils.encode_cell({r: i, c: 1})] = {t: 's', v: 'Client planning, Notes and Rep targets cover the planning month chosen, not the dates. Product purchases by period are in the separate Product report on the Export to Excel tab.'};
        }
      } catch (e) { /* never block the download */ }
      try { datedHeadings(X, wb); } catch (e) { /* headings are a nicety; never block the download */ }
      return orig.apply(this, arguments);
    };
    w.__tcProducts = true;
    X.writeFile = w;
  }

  // main export: year headings ('2025', '2026', '2025/26') also show the dates they cover, read from the About sheet
  const MONI = {Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12};
  const parseSpan = (txt) => {
    const m = /(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) to (\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/.exec(String(txt || ''));
    if (!m || !MONI[m[2]] || !MONI[m[5]]) return null;
    const iso = (d, mo, y) => `${y}-${pad(MONI[mo])}-${pad(Number(d))}`;
    return {from: iso(m[1], m[2], m[3]), to: iso(m[4], m[5], m[6])};
  };
  function datedHeadings(X, wb) {
    const ab = wb && wb.Sheets && wb.Sheets.About; if (!ab || wb.__tcDated) return;
    const rows = X.utils.sheet_to_json(ab, {header: 1, defval: ''});
    const cy = parseSpan((rows.find((r) => r[0] === 'This year') || [])[1]), ly = parseSpan((rows.find((r) => r[0] === 'Last year') || [])[1]);
    if (!cy || !ly) return;
    const lyY = ly.from.slice(0, 4), cyY = cy.from.slice(0, 4);
    const label = (p) => { const s = shortSpan(p.from, p.to); return p.from.slice(0, 4) === p.to.slice(0, 4) ? s.slice(0, -5) : s; };
    const isYear = /^(\d{4})(\/\d{2})?( \(no data\))?$/;
    for (const name of wb.SheetNames) {
      if (name === 'About') continue;
      const ws = wb.Sheets[name]; let hit = false;
      for (let c = 0; c < 40; c++) {
        const cell = ws[X.utils.encode_cell({r: 3, c})]; if (!cell || typeof cell.v !== 'string') continue;
        const m = isYear.exec(cell.v.trim()); if (!m) continue;
        const p = m[1] === lyY ? ly : m[1] === cyY ? cy : null; if (!p) continue;
        cell.v = `${cell.v.trim()}\n${label(p)}`; delete cell.w; hit = true;
      }
      if (hit) { ws['!rows'] = ws['!rows'] || []; ws['!rows'][3] = {hpt: 44}; }
    }
    wb.__tcDated = true;
  }

  // ---------- publishing the daily product figures (admin) ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#fpub');
    if (!b || b.disabled || !window.TCApp) return;
    const {S} = A();
    if (S.proc && S.proc.res && Array.isArray(S.proc.res.productDaily)) {
      P.pending = S.proc.res; P.pmBefore = (document.getElementById('pm') || {}).textContent || '';
      waitForPublish(Date.now());
    }
  }, true);
  // starts when the main publish says "Published" (the same signal the daily figures use)
  function waitForPublish(t0) {
    if (!P.pending) return;
    const pm = document.getElementById('pm'), t = pm ? pm.textContent : '';
    if (t !== P.pmBefore && /^Published/.test(t)) return publishProducts(P.pending);
    if (/^Publish failed/.test(t) || Date.now() - t0 > 30 * 60e3) { P.pending = null; return; }
    setTimeout(() => waitForPublish(t0), 600);
  }
  function say(t, err) {
    P.status = t; P.statusErr = !!err;
    const dd = document.getElementById('pstat');
    if (dd) { dd.innerHTML = ''; const s = document.createElement('span'); if (err) s.className = 'neg'; s.textContent = t; dd.append(s); }
  }
  async function publishProducts(res) {
    P.pending = null;
    if (P.busy) return; P.busy = true;
    try {
      const {sb, cnt, fmtDate} = A(), s = res.stats, rows = res.productDaily || [], names = res.productNames || [];
      if (!rows.length) return say('No product detail in this extract (ProductCode, ProductName or ActualQuantity missing).', true);
      const diff = Math.abs((s.productDailyTotal || 0) - (s.dailyAll || 0));
      if (diff > Math.max(5, Math.abs(s.dailyAll || 0) * 1e-6)) return say(`Not published: product figures total R ${Math.round(s.productDailyTotal).toLocaleString('en-ZA')} but the daily figures total R ${Math.round(s.dailyAll).toLocaleString('en-ZA')}.`, true);
      say('Publishing product names…');
      const nr = await sb.rpc('replace_product_names', {p_rows: names});
      if (nr.error) return say('Not published: ' + nr.error.message, true);
      const size = 5000; let count = 0;
      for (let i = 0; i < rows.length; i += size) {
        say(`Publishing product figures (${cnt(Math.min(i + size, rows.length))} of ${cnt(rows.length)})…`);
        const r = await sb.rpc('replace_product_daily', {p_rows: rows.slice(i, i + size), p_reset: i === 0});
        if (r.error) return say('Not finished: ' + r.error.message + '. Use “Publish product figures” to try again.', true);
        count = r.data;
      }
      const b = await loadBounds().catch(() => null);
      P.bounds = b;
      const ok = b && Math.abs(b.total - s.productDailyTotal) <= 1;
      say(ok ? `${cnt(count)} lines, ${fmtDate(b.first)} to ${fmtDate(b.last)}: published and reconciled to the daily figures.` : 'Published, but the stored total differs from the extract: publish again.', !ok);
    } catch (e) { say('Not published: ' + (e.message || e), true); }
    finally { P.busy = false; }
  }

  // ---------- Data tab: status + manual publish ----------
  async function dataStatus() {
    const {S, fmtDate, cnt} = A();
    if (S.tab !== 'data') return;
    const dl = document.querySelector('#main dl.info'); if (!dl) return;
    let dd = document.getElementById('pstat');
    if (!dd) {
      const dt = document.createElement('dt'); dd = document.createElement('dd'); dd.id = 'pstat';
      dt.textContent = 'Product figures'; dd.textContent = 'Checking…'; dl.append(dt, dd);
      if (P.busy || P.status) say(P.status, P.statusErr);
      else {
        try {
          const b = await loadBounds(); P.bounds = b;
          dd.innerHTML = b.lines ? `${cnt(b.lines)} lines, ${fmtDate(b.first)} to ${fmtDate(b.last)} (Product report)` + (S.settings.as_at && b.last !== S.settings.as_at ? ' <span class="neg">— older than the live data; publish the product figures again</span>' : '')
            : '<span class="neg">Not loaded yet: process the extract and publish (or use “Publish product figures”)</span>';
        } catch (e) { dd.textContent = 'Could not check: ' + e.message; }
      }
    }
    // manual button: admin, with a processed extract in this browser
    const res = S.proc && S.proc.res;
    if (S.me.role === 'admin' && res && Array.isArray(res.productDaily) && res.productDaily.length && !document.getElementById('ppub')) {
      const btn = document.createElement('button');
      btn.className = 'btn ghost'; btn.id = 'ppub'; btn.type = 'button'; btn.textContent = 'Publish product figures';
      btn.title = 'Loads the product figures from the processed extract for the Product report';
      btn.onclick = () => { if (!P.busy) publishProducts(res); };
      dd.after(btn);
    }
  }

  const css = document.createElement('style');
  css.textContent = '.pr-form{margin-top:.25rem}.pr-periods{display:flex;flex-wrap:wrap;gap:1rem;margin:.8rem 0}.pr-periods fieldset{flex:1 1 18rem;border:1px solid #d6d6d6;border-radius:3px;padding:.6rem .8rem;display:flex;flex-wrap:wrap;gap:.6rem;align-items:flex-end;margin:0}.pr-periods legend{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:0 .3rem}.pr-periods label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem}.pr-periods input[type=date]{font:inherit;padding:.45rem .5rem;border:2px solid #000;border-radius:3px;background:#fff;color:#000}.pr-periods input[type=date]:focus-visible{outline:3px solid var(--red,#F9423A);outline-offset:2px}.pr-ly{font-size:.85rem}.pr-wait{border-left:3px solid var(--red,#F9423A);padding:.5rem .8rem;background:#fafafa}#ppub{margin:.4rem 0 .6rem}@media (max-width:600px){#pr-go{width:100%}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; wrapPlan(); wrapWrite(); const {S} = A(); if (S.tab === 'export') addCard(); if (S.tab === 'data') dataStatus(); }, 80);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCProducts = {buildLines, summarize, totalsOf, statusOf, statusQty, orderPeriods, buildWorkbook, publishProducts};
})();
