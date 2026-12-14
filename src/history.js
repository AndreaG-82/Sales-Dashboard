/* Twincare Sales Dashboard: brand history (sales that are not in the Evolution extract).
   For a brand whose earlier sales are not in the extract (e.g. milk_shake before October 2026), an admin loads a
   monthly history file once on the Data & extract tab: one row per client (MainAccount) and rep code, one column per month.
   It is saved in brand_history and added to every extract refresh in the admin's browser, the same way the CFM cheat
   sheet feeds each refresh:
   - only months before the brand's first month in the extract are used, so the extract always takes over;
   - each month is dated the 1st, so a part-month comparison counts last year's full month;
   - a client line keeps a rep only when the extract and the history agree on one rep code; otherwise "No rep";
   - there are no products or quantities for history months;
   - a row with no MainAccount uses its CustomerCode as the client code (as the extract does for such accounts);
   - a client with no sales in the file is still saved, as one R0 line in the file's last month, so it shows for its rep
     (an R0 line never changes the rep of a client line the extract already has).
   Uses window.TCApp and window.TCProcess. Pure functions (parseHistory, mergeHistory) also run in Node for testing. */
(function (root) {
  'use strict';
  const r2 = (x) => Math.round(x * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');
  const ym = (y, m) => `${y}-${pad(m)}`;
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const MON3 = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
  const NAME_COLS = ['salon', 'mainaccountname', 'client', 'clientname', 'customername', 'accountname', 'customer'];
  const REP_COLS = ['repcode'];

  // a column heading as a month ('YYYY-MM'), or null: 'Mar-25', 'Mar 2025', 'March 2025', '2025-03', or an Excel date
  function monthOf(h) {
    if (h == null || h === '') return null;
    if (typeof h === 'number') {
      if (h < 20000 || h > 80000) return null;
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(h) * 864e5);
      return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    if (h instanceof Date) return isNaN(h) ? null : ym(h.getFullYear(), h.getMonth() + 1);
    const s = String(h).trim();
    let m = /^([A-Za-z]{3})[A-Za-z]*[\s\-\/'.]*(\d{2}|\d{4})$/.exec(s);
    if (m && MON3[m[1].toLowerCase()]) { let y = Number(m[2]); if (y < 100) y += 2000; return ym(y, MON3[m[1].toLowerCase()]); }
    m = /^(\d{4})[-\/](\d{1,2})(?:[-\/]\d{1,2})?$/.exec(s);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return ym(Number(m[1]), Number(m[2]));
    return null;
  }

  // rows: the first sheet as an array of arrays (SheetJS sheet_to_json header:1, raw:true)
  function parseHistory(rows) {
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 20); i++) if ((rows[i] || []).some((c) => norm(c) === 'mainaccount')) { hi = i; break; }
    if (hi < 0) throw new Error('No "MainAccount" column found. The file needs a MainAccount column (the head account, as in the extract).');
    const head = rows[hi];
    const find = (names) => { for (let c = 0; c < head.length; c++) if (names.includes(norm(head[c]))) return c; return -1; };
    const cAcc = find(['mainaccount']), cName = find(NAME_COLS), cRep = find(REP_COLS), cCust = find(['customercode']);
    const mcols = [], ignoredCols = [];
    for (let c = 0; c < head.length; c++) {
      if (c === cAcc || c === cName || c === cRep || c === cCust) continue;
      const k = monthOf(head[c]);
      if (k) { if (mcols.some((x) => x.k === k)) throw new Error(`The month ${k} appears in two columns.`); mcols.push({c, k}); }
      else if (String(head[c] ?? '').trim()) ignoredCols.push(String(head[c]).trim());
    }
    if (!mcols.length) throw new Error('No month columns found. Use headings such as "Mar-25" or "March 2025".');
    if (cRep < 0) throw new Error('No "Rep Code" column found.');
    const agg = new Map(), rowsByAcc = new Map(), repsByAcc = new Map(), nameByAcc = new Map();
    const ignored = [], bad = [], byCode = [], zeroRep = new Map();
    let negatives = 0, zeroRows = 0, dataRows = 0;
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      let acc = String(r[cAcc] ?? '').trim();
      const code = cCust >= 0 ? String(r[cCust] ?? '').trim() : '';
      if (!acc && code) { acc = code; byCode.push(code); } // no MainAccount: the CustomerCode is the client code
      let rowTotal = 0, any = false;
      const vals = mcols.map(({c, k}) => {
        const raw = r[c];
        if (raw === '' || raw == null) return {k, v: 0};
        const v = typeof raw === 'number' ? raw : Number(String(raw).replace(/[\sR,]/gi, ''));
        if (!isFinite(v)) { bad.push({row: i + 1, month: k, value: String(raw)}); return {k, v: 0}; }
        if (v !== 0) any = true;
        rowTotal += v;
        return {k, v};
      });
      if (!acc) { if (any) ignored.push({row: i + 1, total: r2(rowTotal)}); continue; }
      dataRows++;
      const rep = cRep >= 0 ? String(r[cRep] ?? '').trim() : '';
      const name = cName >= 0 ? String(r[cName] ?? '').trim() : '';
      if (name && !nameByAcc.get(acc)) nameByAcc.set(acc, name);
      rowsByAcc.set(acc, (rowsByAcc.get(acc) || 0) + 1);
      if (rep) { if (!repsByAcc.has(acc)) repsByAcc.set(acc, new Set()); repsByAcc.get(acc).add(rep); }
      if (!any) { zeroRows++; if (!zeroRep.has(acc)) zeroRep.set(acc, new Set()); if (rep) zeroRep.get(acc).add(rep); continue; }
      for (const {k, v} of vals) {
        if (!v) continue;
        if (v < 0) negatives++;
        const key = acc + '\u0001' + rep + '\u0001' + k;
        agg.set(key, (agg.get(key) || 0) + v);
      }
    }
    const out = [], monthTotals = new Map(mcols.map(({k}) => [k, 0]));
    for (const [key, v] of agg) {
      const [account, rep_code, k] = key.split('\u0001');
      const value = r2(v); if (!value) continue;
      out.push({account, client: nameByAcc.get(account) || '', rep_code, month: k + '-01', value});
      monthTotals.set(k, monthTotals.get(k) + value);
    }
    const months = mcols.map((x) => x.k).sort();
    // clients with no sales anywhere in the file: one R0 line in the last month, so they still show for their rep
    const sold = new Set(out.map((x) => x.account)), zeroOnly = [];
    for (const [account, reps] of zeroRep) {
      if (sold.has(account)) continue;
      zeroOnly.push(account);
      for (const rep_code of (reps.size ? [...reps] : [''])) out.push({account, client: nameByAcc.get(account) || '', rep_code, month: months[months.length - 1] + '-01', value: 0});
    }
    out.sort((a, b) => a.account.localeCompare(b.account) || a.rep_code.localeCompare(b.rep_code) || a.month.localeCompare(b.month));
    return {
      rows: out, headerRow: hi + 1, months, monthTotals: months.map((k) => ({month: k, total: r2(monthTotals.get(k))})),
      total: r2(out.reduce((s, x) => s + x.value, 0)), accounts: new Set(out.map((x) => x.account)).size, dataRows, zeroRows, negatives,
      repCodes: [...new Set(out.map((x) => x.rep_code).filter(Boolean))].sort(),
      noRep: new Set(out.filter((x) => !x.rep_code).map((x) => x.account)).size,
      duplicates: [...rowsByAcc].filter(([, n]) => n > 1).map(([account, n]) => ({account, client: nameByAcc.get(account) || '', rows: n})),
      multiRep: [...repsByAcc].filter(([, s]) => s.size > 1).map(([account, s]) => ({account, client: nameByAcc.get(account) || '', reps: [...s].sort()})),
      ignored, bad, ignoredCols, zeroOnly, byCode
    };
  }

  // Adds stored history (rows {brand, account, client, rep_code, month 'YYYY-MM-01', value}) to a processed extract.
  // res is the processor result; it is changed in place and returned. Only months before the brand's first month in the
  // extract (and not after the data date) are used.
  function mergeHistory(res, hist, cheat, DISPLAY) {
    const info = [];
    res.stats.history = info;
    res.archiveLines = res.archiveLines || [];
    if (!hist || !hist.length) return res;
    const m = res.meta, asAtYm = m.as_at.slice(0, 7);
    const brandsOfCheat = new Set(Object.values(cheat.brandList || {}));
    const cheatKey = (brand) => { for (const cb of brandsOfCheat) if (((DISPLAY || {})[cb] || cb) === brand) return cb; return null; };
    const repName = (c) => (cheat.reps && cheat.reps[c]) || 'Rep ' + c;
    const repLabel = (c) => (c === 'NOREP' ? 'No rep' : repName(c));
    const seg = (name) => (/\bTPO\b/i.test(name) ? 'TPO' : 'Salon');
    const byBrand = new Map();
    for (const h of hist) { if (!byBrand.has(h.brand)) byBrand.set(h.brand, []); byBrand.get(h.brand).push(h); }

    for (const [brand, rows] of byBrand) {
      let first = null;
      for (const d of res.dailyLines) if (d.b === brand && (first === null || d.d < first)) first = d.d;
      const cut = first ? first.slice(0, 7) : null;
      const used = [], skipped = new Set();
      for (const h of rows) { const k = String(h.month).slice(0, 7); if ((!cut || k < cut) && k <= asAtYm) used.push(h); else skipped.add(k); }
      const allMonths = [...new Set(rows.map((h) => String(h.month).slice(0, 7)))].sort();
      const usedMonths = [...new Set(used.map((h) => String(h.month).slice(0, 7)))].sort();
      const note = {brand, months: allMonths.length, usedFrom: usedMonths[0] || null, usedTo: usedMonths[usedMonths.length - 1] || null,
        usedMonths: usedMonths.length, skipped: [...skipped].sort(), extractFrom: first, total: 0, currentTotal: 0, accounts: 0, newLines: 0, merged: 0, repChanged: 0, archived: 0, zeroLines: 0};
      info.push(note);
      if (!used.length) continue;
      const cb = cheatKey(brand);
      const th = (cb && cheat.classes && cheat.classes[cb]) || {a: null, b: null};
      const g = cb && cheat.growth && cb in cheat.growth ? cheat.growth[cb] : null;

      // per account: windows, reps and months
      const acc = new Map(), daily = new Map();
      for (const h of used) {
        const account = String(h.account).trim(), d = String(h.month).slice(0, 10), v = Number(h.value) || 0, mo = Number(d.slice(5, 7));
        let a = acc.get(account);
        if (!a) { a = {account, client: h.client || '', reps: new Set(), oldReps: new Set(), zeroReps: new Set(), listed: false, py: 0, cy: 0, fy: 0, old: 0, months: new Map()}; acc.set(account, a); }
        if (!a.client && h.client) a.client = h.client;
        if (!v) { if (d >= m.py_start) { a.listed = true; if (h.rep_code) a.zeroReps.add(h.rep_code); } continue; } // an R0 client line from the file
        daily.set(account + '|' + d, (daily.get(account + '|' + d) || 0) + v);
        note.total += v;
        if (d < m.py_start) { a.old += v; if (h.rep_code) a.oldReps.add(h.rep_code); continue; }
        note.currentTotal += v;
        if (h.rep_code) a.reps.add(h.rep_code);
        const inPy = d >= m.py_start && d <= m.py_end, inCy = d >= m.cy_start && d <= m.cy_end, inPf = d >= m.prev_fy_start && d <= m.prev_fy_end;
        if (inPy) a.py += v; if (inCy) a.cy += v; if (inPf) a.fy += v;
        if (inPy || inCy || inPf) {
          const t = a.months.get(mo) || {py: 0, cy: 0, pfy: 0};
          if (inPy) t.py += v; if (inCy) t.cy += v; if (inPf) t.pfy += v;
          a.months.set(mo, t);
        }
      }
      note.accounts = acc.size; note.total = r2(note.total); note.currentTotal = r2(note.currentTotal);

      // client lines
      const lineOf = new Map(); res.clients.forEach((c) => { if (c.brand === brand) lineOf.set(c.account, c); });
      const archOf = new Map(); (res.archiveLines || []).forEach((c, i) => { if (c.brand === brand) archOf.set(c.account, i); });
      const dropArch = new Set();
      for (const a of acc.values()) {
        const hasCur = r2(a.py) !== 0 || r2(a.cy) !== 0 || r2(a.fy) !== 0 || a.months.size > 0 || a.listed;
        const c = lineOf.get(a.account);
        if (!c) {
          if (!hasCur) {
            if (r2(a.old) !== 0 && !archOf.has(a.account)) {
              const rc = a.oldReps.size === 1 ? [...a.oldReps][0] : 'NOREP';
              res.archiveLines.push({brand, account: a.account, client: a.client, rep_code: rc, rep: repLabel(rc), segment: seg(a.client), class_a: th.a, class_b: th.b, growth_req: g});
              archOf.set(a.account, res.archiveLines.length - 1); note.archived++;
            }
            continue;
          }
          const reps = new Set(a.reps.size ? a.reps : a.zeroReps); // an R0 client takes the rep(s) on its file row
          if (archOf.has(a.account)) { // bought in the extract only before the previous FY: becomes a dashboard line
            const ar = res.archiveLines[archOf.get(a.account)];
            if (ar.rep_code && ar.rep_code !== 'NOREP') reps.add(ar.rep_code); else if (ar.rep_code === 'NOREP') reps.add('\u0000');
            dropArch.add(archOf.get(a.account));
          }
          const rc = reps.size === 1 && !reps.has('\u0000') ? [...reps][0] : 'NOREP';
          const line = {brand, account: a.account, client: a.client, rep_code: rc, rep: repLabel(rc), segment: seg(a.client),
            py: r2(a.py), cy: r2(a.cy), prev_fy: r2(a.fy), class_a: th.a, class_b: th.b, growth_req: g};
          res.clients.push(line); lineOf.set(a.account, line); note.newLines++;
          if (!a.months.size && r2(a.py) === 0 && r2(a.cy) === 0 && r2(a.fy) === 0) note.zeroLines++;
        } else {
          let rc = c.rep_code;
          if (rc !== 'NOREP' && a.reps.size) { const s = new Set(a.reps); s.add(rc); rc = s.size === 1 ? rc : 'NOREP'; }
          if (rc !== c.rep_code) { c.rep_code = rc; c.rep = repLabel(rc); note.repChanged++; }
          c.py = r2(c.py + a.py); c.cy = r2(c.cy + a.cy); c.prev_fy = r2(c.prev_fy + a.fy);
          note.merged++;
        }
      }
      if (dropArch.size) res.archiveLines = res.archiveLines.filter((x, i) => !dropArch.has(i));

      // client monthly: add history months, then align rep code and segment with the client line
      const cmOf = new Map(); res.clientMonthly.forEach((r) => { if (r.brand === brand) cmOf.set(r.account + '|' + r.month_no, r); });
      for (const a of acc.values()) {
        for (const [mo, t] of a.months) {
          let r = cmOf.get(a.account + '|' + mo);
          if (!r) { r = {brand, account: a.account, rep_code: '', segment: '', month_no: mo, py: 0, cy: 0, pfy: 0}; res.clientMonthly.push(r); cmOf.set(a.account + '|' + mo, r); }
          r.py = r2(r.py + t.py); r.cy = r2(r.cy + t.cy); r.pfy = r2(r.pfy + t.pfy);
        }
      }
      for (const r of cmOf.values()) { const c = lineOf.get(r.account); if (c) { r.rep_code = c.rep_code; r.segment = c.segment; } }
      res.clientMonthly = res.clientMonthly.filter((r) => r.brand !== brand || r.py !== 0 || r.cy !== 0 || r.pfy !== 0);

      // brand monthly lines for this brand, rebuilt from its client monthly lines (so a changed rep moves with its figures)
      const mon = new Map();
      for (const r of res.clientMonthly) {
        if (r.brand !== brand) continue;
        const k = r.rep_code + '|' + r.segment + '|' + r.month_no;
        let x = mon.get(k);
        if (!x) { x = {brand, rep_code: r.rep_code, rep: repLabel(r.rep_code), segment: r.segment, month_no: r.month_no, py: 0, cy: 0, pfy: 0}; mon.set(k, x); }
        x.py += r.py; x.cy += r.cy; x.pfy += r.pfy;
      }
      res.monthly = res.monthly.filter((r) => r.brand !== brand).concat([...mon.values()].map((x) => ({...x, py: r2(x.py), cy: r2(x.cy), pfy: r2(x.pfy)}))
        .filter((x) => x.py !== 0 || x.cy !== 0 || x.pfy !== 0));

      // daily lines (one per client per month, dated the 1st) for date-range exports
      for (const [k, v] of daily) {
        const val = r2(v); if (!val) continue;
        const [account, d] = k.split('|');
        res.dailyLines.push({b: brand, a: account, d, v: val});
        if (d >= m.py_start) res.stats.dailyTotal = r2(res.stats.dailyTotal + val);
        if (d < res.stats.dailyFrom) res.stats.dailyFrom = d;
      }
    }

    // refresh the totals shown in the preview and used by the checks (products stay extract-only: stats.dailyAll is unchanged)
    const s = res.stats, sum = (arr, f) => r2(arr.reduce((t, r) => t + (Number(r[f]) || 0), 0));
    s.py = sum(res.clients, 'py'); s.cy = sum(res.clients, 'cy'); s.prevFy = sum(res.clients, 'prev_fy');
    s.clientLines = res.clients.length; s.monthlyLines = res.monthly.length; s.clientMonthlyLines = res.clientMonthly.length;
    s.dailyLines = res.dailyLines.length; s.archiveLines = (res.archiveLines || []).length;
    s.noRep = res.clients.filter((c) => c.rep_code === 'NOREP').length;
    s.brandsWithoutGrowth = [...new Set(res.clients.filter((c) => c.growth_req == null).map((c) => c.brand))];
    s.brandsWithoutClass = [...new Set(res.clients.filter((c) => c.class_a == null).map((c) => c.brand))];
    return res;
  }

  const api = {parseHistory, mergeHistory, monthOf};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCHistory = api;

  // ---------------------------------------------------------------- browser only ----------------------------------------
  const A = () => window.TCApp;
  const H = {parsed: null, file: '', brand: '', stored: null, catalog: null};
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ymText = (k) => (k ? `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}` : '–');

  async function loadAll() {
    const {sb} = A(), out = [], size = 1000;
    for (let from = 0; ; from += size) {
      const {data, error} = await sb.from('brand_history').select('brand,account,client,rep_code,month,value')
        .order('brand').order('account').order('rep_code').order('month').range(from, from + size - 1);
      if (error) throw new Error('Brand history could not be read: ' + error.message);
      out.push(...data);
      if (data.length < size) break;
    }
    return out.map((r) => ({...r, value: Number(r.value)}));
  }

  // every extract refresh: add the stored history after the extract is processed
  function wrapProcessor() {
    const P = window.TCProcess;
    if (!P || P.processExtract.__hist) return;
    const orig = P.processExtract;
    const w = async function (opts) {
      const res = await orig.apply(this, arguments);
      if (opts && opts.progress) opts.progress('Adding brand history', 0.97);
      const hist = await loadAll();
      return mergeHistory(res, hist, opts.cheat, P.DISPLAY || {});
    };
    w.__hist = true;
    P.processExtract = w;
  }
  wrapProcessor();

  // ---------- Data & extract tab ----------
  async function loadStored() {
    const {sb} = A();
    const {data, error} = await sb.from('brand_history_files').select('*').order('brand');
    if (error) throw error;
    H.stored = data || [];
  }
  async function brandList() {
    const {S, sb} = A();
    if (!H.catalog) { const {data} = await sb.rpc('admin_catalog'); H.catalog = (data && data.brands) || []; }
    return [...new Set([...H.catalog, ...S.rows.map((r) => r.brand)])].sort((a, b) => a.localeCompare(b));
  }
  function storedHtml() {
    const {esc, rand, cnt, fmtDate} = A();
    if (!H.stored) return '<div class="tc-loading">Checking saved history…</div>';
    if (!H.stored.length) return '<p class="note">No brand history saved yet.</p>';
    return `<div class="scroll"><table class="t"><thead><tr><th class="l">Brand</th><th class="l">File</th><th class="l">Months</th><th>Clients</th><th>Lines</th><th>Total</th><th class="l">Saved</th><th></th></tr></thead><tbody>
      ${H.stored.map((x) => `<tr><td class="l"><b>${esc(x.brand)}</b></td><td class="l">${esc(x.file_name || '')}</td><td class="l">${esc(ymText(String(x.first_month || '').slice(0, 7)))} – ${esc(ymText(String(x.last_month || '').slice(0, 7)))}</td>
        <td>${cnt(x.accounts)}</td><td>${cnt(x.lines)}</td><td>${rand(Number(x.total))}</td><td class="l">${esc(x.loaded_by || '')}<div class="mini">${x.loaded_at ? esc(fmtDate(String(x.loaded_at).slice(0, 10))) : ''}</div></td>
        <td><button class="btn ghost" data-hdel="${esc(x.brand)}">Remove</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  async function addCard() {
    const {S, esc} = A();
    if (S.tab !== 'data' || S.me.role !== 'admin' || document.getElementById('hist-card')) return;
    const fgo = document.getElementById('fgo'); if (!fgo) return;
    const host = fgo.closest('section.card');
    const card = document.createElement('section'); card.className = 'card'; card.id = 'hist-card';
    card.innerHTML = `<h2>Brand history (sales not in the extract)</h2>
      <p class="note">For a brand whose earlier sales are not in the Evolution extract. Load its history once: one row per client (<b>MainAccount</b>, or its <b>CustomerCode</b> where MainAccount is blank) with its <b>Rep Code</b>, and one column per month (e.g. “Mar-25”), net of credits, excl. VAT. Clients with no sales in the file are kept as R0 clients for their rep. It is saved and added every time the extract is processed, like the CFM cheat sheet. The extract always takes over from the brand’s first month in the extract. History months are monthly totals, so a part-month comparison counts last year’s full month, and there is no product detail for them. Loading a new file for a brand replaces its saved history.</p>
      <div id="hist-list">${storedHtml()}</div>
      <div class="form" style="margin-top:.75rem"><label>Brand<select id="hb"><option value="">Loading brands…</option></select></label>
        <label>History file (.xlsx)<input type="file" id="hf" accept=".xlsx"></label><button class="btn" id="hgo">Check file</button></div>
      <div class="msg" id="hm"></div><div id="hpv"></div>`;
    host.after(card);
    document.getElementById('hgo').onclick = checkFile;
    bindList();
    try {
      const brands = await brandList();
      const sel = document.getElementById('hb'); if (!sel) return;
      const pick = H.brand || (S.f.brand && brands.includes(S.f.brand) ? S.f.brand : '');
      sel.innerHTML = `<option value="">Choose the brand</option>${brands.map((b) => `<option ${b === pick ? 'selected' : ''}>${esc(b)}</option>`).join('')}`;
    } catch (e) { /* the brand list is a convenience */ }
    if (!H.stored) { try { await loadStored(); } catch (e) { H.stored = []; } const l = document.getElementById('hist-list'); if (l) { l.innerHTML = storedHtml(); bindList(); } }
  }
  function bindList() {
    document.querySelectorAll('[data-hdel]').forEach((b) => b.onclick = async () => {
      const brand = b.dataset.hdel;
      if (!confirm(`Remove the saved ${brand} history? The dashboard keeps its current figures until the extract is processed and published again.`)) return;
      const {error} = await A().sb.rpc('delete_brand_history', {p_brand: brand});
      if (error) { alert('Not removed: ' + error.message); return; }
      await loadStored(); const l = document.getElementById('hist-list'); if (l) { l.innerHTML = storedHtml(); bindList(); }
      say(`${brand} history removed. Process and publish the extract to take it off the dashboard.`);
    });
  }
  function say(t, err) { const m = document.getElementById('hm'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } }

  async function checkFile() {
    const {S, esc, rand, cnt} = A();
    const f = document.getElementById('hf').files[0], brand = document.getElementById('hb').value, pv = document.getElementById('hpv');
    pv.innerHTML = ''; H.parsed = null;
    if (!brand) return say('Choose the brand first.', true);
    if (!f) return say('Choose the history file.', true);
    H.brand = brand;
    try {
      const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), {type: 'array'});
      const ws = wb.Sheets[wb.SheetNames[0]];
      const p = parseHistory(window.XLSX.utils.sheet_to_json(ws, {header: 1, defval: '', raw: true}));
      if (!p.rows.length) return say('The file has no values to load.', true);
      H.parsed = p; H.file = f.name;
      const known = new Set(S.rows.map((r) => r.account)), onBrand = new Set(S.rows.filter((r) => r.brand === brand).map((r) => r.account));
      const accs = [...new Set(p.rows.map((x) => x.account))];
      const notOnSite = accs.filter((a) => !known.has(a)).length, notOnBrand = accs.filter((a) => !onBrand.has(a)).length;
      const repNames = new Map(); for (const r of S.rows) if (r.rep_code !== 'NOREP') repNames.set(r.rep_code, r.rep);
      try { const {data} = await A().sb.rpc('admin_catalog'); for (const x of (data && data.reps) || []) if (!repNames.has(x.code)) repNames.set(x.code, x.name); } catch (e) { /* optional */ }
      const unnamed = p.repCodes.filter((c) => !repNames.has(c));
      const issues = [];
      if (p.ignored.length) issues.push(`<li class="warn"><b>Left out:</b> ${p.ignored.length} row${p.ignored.length === 1 ? '' : 's'} with values but no MainAccount or CustomerCode (row ${p.ignored.map((x) => `${x.row}: ${rand(x.total)}`).join('; row ')}). Usually a total row.</li>`);
      if (p.bad.length) issues.push(`<li class="warn"><b>Not numbers, left out:</b> ${p.bad.slice(0, 8).map((x) => `row ${x.row} ${esc(x.month)} “${esc(x.value)}”`).join(', ')}${p.bad.length > 8 ? '…' : ''}</li>`);
      if (p.duplicates.length) issues.push(`<li class="warn"><b>On more than one row (added together):</b> ${p.duplicates.map((x) => `${esc(x.client || x.account)} (${esc(x.account)}, ${x.rows} rows)`).join(', ')}</li>`);
      if (p.multiRep.length) issues.push(`<li class="warn"><b>More than one rep for a client:</b> ${p.multiRep.map((x) => `${esc(x.account)} (${esc(x.reps.join(', '))})`).join(', ')}. These lines show as “No rep” until a manager assigns them.</li>`);
      if (p.noRep) issues.push(`<li class="warn"><b>No rep code:</b> ${p.noRep} client${p.noRep === 1 ? '' : 's'}.</li>`);
      if (unnamed.length) issues.push(`<li class="warn"><b>Rep codes not known yet:</b> ${esc(unnamed.join(', '))}. Add them to the REP NAME tab of the CFM cheat sheet.</li>`);
      if (p.negatives) issues.push(`<li class="pass"><b>Credits:</b> ${p.negatives} negative month value${p.negatives === 1 ? '' : 's'}, kept (figures are net of credits).</li>`);
      if (p.byCode.length) issues.push(`<li class="pass"><b>No MainAccount, CustomerCode used:</b> ${cnt(p.byCode.length)} row${p.byCode.length === 1 ? '' : 's'} (e.g. ${esc(p.byCode.slice(0, 5).join(', '))}${p.byCode.length > 5 ? '…' : ''}).</li>`);
      if (p.zeroOnly.length) issues.push(`<li class="pass"><b>Clients with no sales:</b> ${cnt(p.zeroOnly.length)}, saved as R0 clients with their rep so they show on the dashboard.</li>`);
      if (p.ignoredCols.length) issues.push(`<li class="pass"><b>Columns not used:</b> ${esc(p.ignoredCols.join(', '))}</li>`);
      pv.innerHTML = `<dl class="info" style="margin-top:.75rem">
          <dt>Brand</dt><dd><b>${esc(brand)}</b></dd><dt>File</dt><dd>${esc(f.name)} (headings on row ${p.headerRow})</dd>
          <dt>Months</dt><dd>${esc(ymText(p.months[0]))} – ${esc(ymText(p.months[p.months.length - 1]))} (${p.months.length})</dd>
          <dt>Clients</dt><dd>${cnt(p.accounts)} (${cnt(accs.length - notOnBrand)} already ${esc(brand)} clients on the dashboard; ${cnt(notOnSite)} not on the dashboard yet)</dd>
          <dt>Lines to save</dt><dd>${cnt(p.rows.length)} client × rep × month values</dd><dt>Total</dt><dd><b>${rand(p.total)}</b></dd></dl>
        ${issues.length ? `<ul class="agent-list">${issues.join('')}</ul>` : ''}
        <div class="scroll"><table class="t" style="max-width:28rem"><thead><tr><th class="l">Month</th><th>Total</th></tr></thead><tbody>
          ${p.monthTotals.map((x) => `<tr><td class="l">${esc(ymText(x.month))}</td><td>${rand(x.total)}</td></tr>`).join('')}
          <tr><td class="l"><b>Total</b></td><td><b>${rand(p.total)}</b></td></tr></tbody></table></div>
        <p class="note">Check the totals against your file. Months the extract already covers for ${esc(brand)} are skipped automatically when the extract is processed.</p>
        <div class="tools"><button class="btn red" id="hsave">Save ${esc(brand)} history</button></div>`;
      say(`Checked ${cnt(p.dataRows)} client rows.`);
      document.getElementById('hsave').onclick = saveHistory;
    } catch (e) { say('Could not read the file: ' + (e.message || e), true); }
  }

  async function saveHistory(ev) {
    const {sb, rand, cnt} = A(), p = H.parsed; if (!p) return;
    ev.target.disabled = true; say('Saving…');
    const {data, error} = await sb.rpc('replace_brand_history', {p_brand: H.brand, p_rows: p.rows, p_file: H.file});
    if (error) { ev.target.disabled = false; return say('Not saved: ' + error.message, true); }
    const ok = Math.abs(Number(data.total) - p.total) <= 0.01 && Number(data.lines) === p.rows.length;
    await loadStored(); const l = document.getElementById('hist-list'); if (l) { l.innerHTML = storedHtml(); bindList(); }
    document.getElementById('hpv').innerHTML = '';
    say(ok ? `Saved ${cnt(data.lines)} lines for ${H.brand}, ${rand(Number(data.total))}, matching the file. Now process and publish the extract (above) to add it to the dashboard.`
      : `Saved, but the stored figures (${cnt(data.lines)} lines, ${rand(Number(data.total))}) differ from the file (${cnt(p.rows.length)} lines, ${rand(p.total)}). Check the file and save again.`, !ok);
    H.parsed = null;
  }

  // processing preview + accuracy agent: show what the history added
  function annotate() {
    const {S, esc, rand, cnt} = A();
    const res = S.proc && S.proc.res; if (!res || !res.stats.history || !res.stats.history.length) return;
    const dl = document.querySelector('#pv dl.info');
    if (dl && !document.getElementById('hist-pv')) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dd.id = 'hist-pv';
      dt.textContent = 'Brand history added';
      dd.innerHTML = res.stats.history.map((h) => h.usedMonths
        ? `<b>${esc(h.brand)}</b>: ${esc(ymText(h.usedFrom))} – ${esc(ymText(h.usedTo))} (${h.usedMonths} months, ${rand(h.total)}, ${cnt(h.accounts)} clients; ${cnt(h.newLines)} new client lines${h.zeroLines ? ` (${cnt(h.zeroLines)} with no sales yet)` : ''}${h.repChanged ? `, ${cnt(h.repChanged)} now “No rep” because the extract and history reps differ` : ''})${h.skipped.length ? `; ${h.skipped.length} month${h.skipped.length === 1 ? '' : 's'} skipped (the extract covers ${esc(h.brand)} from ${esc(ymText(h.extractFrom ? h.extractFrom.slice(0, 7) : ''))})` : ''}`
        : `<b>${esc(h.brand)}</b>: nothing added (the extract already covers every history month)`).join('<br>');
      dl.append(dt, dd);
    }
    const list = document.querySelector('#agent-pre ul.agent-list');
    if (list && !document.getElementById('hist-agent')) {
      const li = document.createElement('li'); li.id = 'hist-agent';
      const okAll = res.stats.history.every((h) => h.usedMonths > 0);
      li.className = okAll ? 'pass' : 'warn';
      li.innerHTML = `<span class="ai">${okAll ? '✓' : '!'}</span><b>Brand history added</b> <span class="mini">${res.stats.history.map((h) => `${esc(h.brand)} ${h.usedMonths ? `${esc(ymText(h.usedFrom))}–${esc(ymText(h.usedTo))} ${rand(h.total)}` : 'not used'}`).join('; ')}; included in the reconciliations above</span>`;
      list.append(li);
    }
  }

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; wrapProcessor(); const {S} = A(); if (S.tab === 'data' && S.me.role === 'admin') { addCard(); annotate(); } }, 90);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
})(typeof globalThis !== 'undefined' ? globalThis : this);
