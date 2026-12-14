/* Twincare sales extract processor.
   Reads the Evolution BIC "Twincare Sales Extract" (.xlsx) as a stream and the CFM cheat sheet,
   and returns the client, monthly, client-monthly, product, daily and daily product lines the dashboard stores.
   Sales before the previous financial year (an extract that goes further back) feed only the daily figures and the
   archive lines used by the Export to Excel date ranges; the dashboard figures always cover the previous and current FY. Runs in the browser; also in Node for testing.
   Separate customers: a few customer accounts (CustomerName, listed in SEPARATE below) are shown as their own client instead of
   being folded into their head account (MainAccount). They are keyed by their CustomerCode and always start as "No rep".
   Split by rep: a few head accounts with many locations (MainAccountName, listed in REP_SPLIT below) are shown as one client per
   rep code for any brand bought through more than one rep code in the previous or current FY. Each sales line goes to the rep
   code on it (both years); the copy is keyed "<head account>-<rep code>" and named "<client> – <rep name> (<rep code>)".
   Lines with no rep code stay on the head account as "No rep". Brands with a single rep stay on the head account as before.
   Split chosen on the dashboard: managers tick reps on a client's brand line (table rep_split_picks, passed in as
   opts.splitPicks = [{brand, account, rep_code}]). Sales lines of that brand and head account invoiced under a ticked rep code
   go to that rep's copy ("<head account>-<rep code>", same naming as above); lines under other rep codes stay on the head account. */
(function (root) {
  'use strict';

  // Display names for cheat-sheet brand names (official casing). Others keep the cheat-sheet name.
  const DISPLAY = {
    'MOROCCANOIL': 'Moroccanoil', 'OLAPLEX': 'OLAPLEX', 'PAUL MITCHELL': 'Paul Mitchell', 'KEVIN MURPHY': 'Kevin Murphy',
    'JOICO': 'JOICO', 'GOLDWELL': 'Goldwell', 'BIOSENSE': 'Biosense', 'KMS': 'KMS', 'KERASILK': 'Kerasilk',
    'REF': 'REF Stockholm', 'EVO': 'evo', 'ITELY': 'It&ly Hair Fashion', 'IT\u2019S A 10': "It's a 10 Haircare",
    "IT'S A 10": "It's a 10 Haircare", 'DESIGN.ME': 'DESIGNME', 'L3VEL3': 'L3VEL3', 'NIISM': 'NISIM', 'VARIS': 'Varis',
    'SHARPLINES': 'Sharplines', 'GODDESS': 'Goddess Maintenance Company', 'GUINOT': 'Guinot', 'MATIS': 'Matis',
    'SCREAMING BEAUTY': 'Screaming Beauty', 'MILKSHAKE': 'milk_shake'
  };
  // GROWTH tab brand names that differ from BRAND LIST names.
  const GROWTH_ALIAS = {
    'DESIGN ME': 'DESIGN.ME', 'EVO HAIR': 'EVO', 'ITSA 10': 'IT\u2019S A 10', 'LEVEL 3': 'L3VEL3', 'REF INT': 'REF', 'NISIM': 'NIISM'
  };
  const REQUIRED = ['MainAccount', 'MainAccountName', 'TxDate', 'ItemGroup', 'ActualValue', 'RepCode'];
  const PRODUCT_COLS = ['ProductCode', 'ProductName', 'ActualQuantity']; // optional: product detail for client planning
  // Customer accounts shown as separate clients (any brand), by CustomerName; needs the CustomerCode / CustomerName columns.
  const SEPARATE = ['SPLUSH INTERNATIONAL (PTY) LTD - OLAPLEX TAKEALOT', 'SPLUSH INTERNATIONAL (PTY) LTD - TAKEALOT'];
  // Where one separate customer has a code per brand, all of that brand's sales go to its own code (cheat-sheet brand names).
  const SEPARATE_HOME = {'SPLUSH INTERNATIONAL (PTY) LTD - TAKEALOT': {GOLDWELL: '1TSP001', KMS: '3KNS001'}};
  // Head accounts (MainAccountName) with one account but many locations: split into one client per rep code (see above).
  const REP_SPLIT = ['DIS-CHEM PHARMACIES LTD', 'THE SORBET EXPERIENCE (PTY) LTD (CORPORATE STORES)', 'HAIR CLINIC INTERNATIONAL',
    'MAISON SERENITE (CBD)', 'THE BODYSENSE BOUTIQUE (CBD)'];

  const up = (s) => String(s == null ? '' : s).trim().toUpperCase();
  const r2 = (x) => Math.round(x * 100) / 100;
  // names compare in capitals, with dashes and spacing tidied, so small typing differences in Evolution still match
  const normName = (s) => up(s).replace(/[\u2010-\u2015]/g, '-').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ');
  const SEP = new Set(SEPARATE.map(normName));
  const HOME = new Map(Object.entries(SEPARATE_HOME).map(([k, v]) => [normName(k), v]));
  const RSPLIT = new Set(REP_SPLIT.map(normName));
  // account key and client name of a head account's copy for one rep code
  const repSplitKey = (acc, code) => String(acc).trim() + '-' + String(code).trim().replace(/[^A-Za-z0-9]/g, '');
  const repSplitName = (client, code, name) => String(client).trim() + ' \u2013 ' + (name || 'Rep ' + code) + ' (' + code + ')';
  // {account, client} when this customer is shown separately, otherwise null; brand = cheat-sheet brand name (optional)
  const separateKey = (mainAcc, custCode, custName, brand) => {
    const nm = normName(custName); if (!nm || !SEP.has(nm)) return null;
    const home = HOME.get(nm), homeCode = home && brand ? home[up(brand)] : null;
    const code = homeCode || String(custCode == null ? '' : custCode).trim(), main = String(mainAcc == null ? '' : mainAcc).trim();
    const account = code && up(code) !== up(main) ? code : main + '-' + nm.split(' - ').pop().replace(/[^A-Z0-9]/g, '');
    return {account, client: String(custName).trim()};
  };
  const colIndex = (letters) => { let n = 0; for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n - 1; };
  const unesc = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) =>
    e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" :
    e[1] === 'x' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10)));

  // ---- dates (Excel serial days, 1900 system) ----
  const EPOCH = Date.UTC(1899, 11, 30);
  const toYMD = (serial) => { const d = new Date(EPOCH + serial * 864e5); return {y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate()}; };
  const toSerial = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5);
  const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = (serial) => { const t = toYMD(serial); return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`; };

  // ---- streaming unzip helpers ----
  async function unzipSelect(source, wantFn, fflate) {
    const out = {};
    const uz = new fflate.Unzip();
    uz.register(fflate.UnzipInflate);
    uz.onfile = (f) => {
      if (!wantFn(f.name)) return;
      const parts = [];
      f.ondata = (err, dat, final) => {
        if (err) throw err;
        parts.push(dat);
        if (final) {
          let len = 0; for (const p of parts) len += p.length;
          const all = new Uint8Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
          out[f.name] = all;
        }
      };
      f.start();
    };
    for await (const chunk of source()) uz.push(chunk);
    uz.push(new Uint8Array(0), true);
    return out;
  }

  async function streamEntry(source, name, fflate, onText) {
    const uz = new fflate.Unzip();
    uz.register(fflate.UnzipInflate);
    const dec = new TextDecoder('utf-8');
    let err = null;
    uz.onfile = (f) => {
      if (f.name !== name) return;
      f.ondata = (e, dat, final) => {
        if (e) { err = e; return; }
        try { onText(dec.decode(dat, {stream: !final}), final); } catch (x) { err = x; }
      };
      f.start();
    };
    for await (const chunk of source()) { uz.push(chunk); if (err) throw err; }
    uz.push(new Uint8Array(0), true);
    if (err) throw err;
  }

  function parseSharedStrings(xml) {
    const out = [];
    const siRe = /<si>([\s\S]*?)<\/si>/g, tRe = /<t(?:\s[^>]*)?>([^<]*)<\/t>/g;
    let m;
    while ((m = siRe.exec(xml))) {
      let s = '', t; tRe.lastIndex = 0;
      while ((t = tRe.exec(m[1]))) s += t[1];
      out.push(unesc(s));
    }
    return out;
  }

  function firstSheetPath(workbookXml, relsXml) {
    const sh = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbookXml);
    if (!sh) throw new Error('No worksheet found in the extract.');
    const relRe = /<Relationship\b([^>]*)\/?>/g; let m;
    while ((m = relRe.exec(relsXml))) {
      const id = /\bId="([^"]+)"/.exec(m[1]), tg = /\bTarget="([^"]+)"/.exec(m[1]);
      if (id && tg && id[1] === sh[1]) { const t = tg[1].replace(/^\//, ''); return t.startsWith('xl/') ? t : 'xl/' + t; }
    }
    throw new Error('Could not locate the first worksheet.');
  }

  // ---- cheat sheet (small; read with SheetJS) ----
  function readCheatSheet(buf, XLSX) {
    const wb = XLSX.read(buf, {type: 'array'});
    const sheet = (name) => {
      const n = wb.SheetNames.find((s) => up(s) === name);
      if (!n) throw new Error(`The cheat sheet has no "${name}" tab.`);
      return XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, defval: '', raw: true});
    };
    const brandList = {}; // item group -> cheat brand (upper)
    for (const r of sheet('BRAND LIST').slice(1)) { const g = String(r[0]).trim(); if (g) brandList[g] = up(r[1]); }
    const digits = (s) => { const d = String(s).replace(/[^0-9]/g, ''); return d ? Number(d) : null; };
    const classes = {};
    for (const r of sheet('CLASSIFICATION').slice(1)) {
      const b = up(r[0]); if (!b) continue;
      const bTxt = String(r[2]);
      classes[b] = {a: digits(r[1]), b: digits(bTxt.includes('-') ? bTxt.split('-').pop() : bTxt)};
    }
    const reps = {};
    for (const r of sheet('REP NAME').slice(1)) { const c = String(r[0]).trim(); if (c) reps[c] = String(r[1] == null ? '' : r[1]).trim(); }
    const growth = {};
    let hasGrowth = true;
    try {
      for (const r of sheet('GROWTH').slice(1)) {
        const raw = up(r[1]); if (!raw || r[2] === '' || r[2] == null) continue;
        const b = GROWTH_ALIAS[raw] || raw;
        if (!(b in growth)) growth[b] = Number(r[2]);
      }
    } catch (e) { hasGrowth = false; }
    return {brandList, classes, reps, growth, hasGrowth};
  }

  // ---- main ----
  async function processExtract(opts) {
    const {source, cheat, fflate, progress = () => {}, today = new Date()} = opts;
    progress('Reading workbook structure', 0);
    const small = await unzipSelect(source, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml', fflate);
    const td = new TextDecoder('utf-8');
    if (!small['xl/workbook.xml']) throw new Error('This file does not look like an Excel (.xlsx) workbook.');
    const sheetPath = firstSheetPath(td.decode(small['xl/workbook.xml']), td.decode(small['xl/_rels/workbook.xml.rels'] || new Uint8Array()));
    const sst = small['xl/sharedStrings.xml'] ? parseSharedStrings(td.decode(small['xl/sharedStrings.xml'])) : [];
    progress('Reading sales lines', 0.05);

    // column store
    let cap = 1 << 20, n = 0;
    let aBrand = new Int16Array(cap), aAcc = new Int32Array(cap), aRep = new Int32Array(cap), aDay = new Int32Array(cap), aVal = new Float64Array(cap);
    let aProd = new Int32Array(cap), aQty = new Float64Array(cap);
    const grow = () => {
      cap *= 2;
      const g = (A, old) => { const x = new A(cap); x.set(old); return x; };
      aBrand = g(Int16Array, aBrand); aAcc = g(Int32Array, aAcc); aRep = g(Int32Array, aRep); aDay = g(Int32Array, aDay); aVal = g(Float64Array, aVal);
      aProd = g(Int32Array, aProd); aQty = g(Float64Array, aQty);
    };
    const prods = [], prodIdx = new Map(), prodName = [];
    const brands = [], brandIdx = new Map(); // cheat upper -> idx
    const accounts = [], accIdx = new Map(), accName = [];
    const repCodes = [], repIdx = new Map();
    const sepAcc = new Set(); // account indexes of separately shown customers
    const unmapped = new Map();
    let header = null, col = null, rowsRead = 0, maxDay = -1, minDay = 1e9;

    const cellRe = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    const vRe = /<v>([^<]*)<\/v>/, isRe = /<t(?:\s[^>]*)?>([^<]*)<\/t>/;
    const valOf = (attrs, inner) => {
      if (inner == null) return '';
      const t = / t="(\w+)"/.exec(attrs);
      const type = t ? t[1] : 'n';
      if (type === 'inlineStr') { const m = isRe.exec(inner); return m ? unesc(m[1]) : ''; }
      const m = vRe.exec(inner); if (!m) return '';
      if (type === 's') return sst[Number(m[1])] ?? '';
      if (type === 'str') return unesc(m[1]);
      return m[1];
    };

    const handleRow = (rowXml) => {
      const vals = {};
      cellRe.lastIndex = 0; let m;
      while ((m = cellRe.exec(rowXml))) {
        const ci = colIndex(m[1]);
        if (header === null || col.wanted.has(ci)) vals[ci] = valOf(m[2], m[3]);
      }
      if (header === null) {
        header = vals;
        const byName = {};
        for (const k in vals) byName[String(vals[k]).trim()] = Number(k);
        const missing = REQUIRED.filter((c) => !(c in byName));
        if (missing.length) throw new Error('The extract is missing columns: ' + missing.join(', '));
        col = {acc: byName.MainAccount, name: byName.MainAccountName, day: byName.TxDate, grp: byName.ItemGroup, val: byName.ActualValue, rep: byName.RepCode,
          pc: byName.ProductCode, pn: byName.ProductName, qty: byName.ActualQuantity, cc: byName.CustomerCode, cn: byName.CustomerName};
        col.hasProducts = PRODUCT_COLS.every((c) => c in byName);
        col.hasCustomer = 'CustomerName' in byName;
        col.wanted = new Set([col.acc, col.name, col.day, col.grp, col.val, col.rep].concat(col.hasProducts ? [col.pc, col.pn, col.qty] : [])
          .concat(col.hasCustomer ? [col.cn].concat(col.cc != null ? [col.cc] : []) : []));
        return;
      }
      rowsRead++;
      const day = Math.floor(Number(vals[col.day]));
      if (!isFinite(day) || day <= 0) return;
      if (day > maxDay) maxDay = day;
      if (day < minDay) minDay = day;
      const grp = String(vals[col.grp] ?? '').trim();
      const value = Number(vals[col.val]) || 0;
      const cb = cheat.brandList[grp];
      if (!cb) { unmapped.set(grp, (unmapped.get(grp) || 0) + value); return; }
      let bi = brandIdx.get(cb); if (bi === undefined) { bi = brands.length; brands.push(cb); brandIdx.set(cb, bi); }
      let acc = String(vals[col.acc] ?? '').trim(); if (!acc) return;
      let accNm = String(vals[col.name] ?? '').trim();
      const sk = col.hasCustomer ? separateKey(acc, col.cc != null ? vals[col.cc] : '', vals[col.cn], cb) : null;
      if (sk) { acc = sk.account; accNm = sk.client; }
      let ai = accIdx.get(acc); if (ai === undefined) { ai = accounts.length; accounts.push(acc); accIdx.set(acc, ai); accName.push(accNm); }
      else if (!accName[ai]) accName[ai] = accNm;
      if (sk) sepAcc.add(ai);
      const rc = String(vals[col.rep] ?? '').trim();
      let ri = -1;
      if (rc) { ri = repIdx.get(rc); if (ri === undefined) { ri = repCodes.length; repCodes.push(rc); repIdx.set(rc, ri); } }
      let pi = -1, qty = 0;
      if (col.hasProducts) {
        const pc = String(vals[col.pc] ?? '').trim();
        if (pc) { pi = prodIdx.get(pc); if (pi === undefined) { pi = prods.length; prods.push(pc); prodIdx.set(pc, pi); prodName.push(String(vals[col.pn] ?? '').trim()); } else if (!prodName[pi]) prodName[pi] = String(vals[col.pn] ?? '').trim(); }
        qty = Number(vals[col.qty]) || 0;
      }
      if (n >= cap) grow();
      aBrand[n] = bi; aAcc[n] = ai; aRep[n] = ri; aDay[n] = day; aVal[n] = value; aProd[n] = pi; aQty[n] = qty; n++;
    };

    let buf = '', seen = 0;
    await streamEntry(source, sheetPath, fflate, (text, final) => {
      buf += text; seen += text.length;
      const end = buf.lastIndexOf('</row>');
      if (end < 0 && !final) return;
      const upto = end < 0 ? buf.length : end + 6;
      const chunk = buf.slice(0, upto); buf = buf.slice(upto);
      let s = 0;
      while (true) {
        const a = chunk.indexOf('<row', s); if (a < 0) break;
        const gt = chunk.indexOf('>', a);
        if (chunk[gt - 1] === '/') { s = gt + 1; continue; }
        const b = chunk.indexOf('</row>', gt); if (b < 0) break;
        handleRow(chunk.slice(gt + 1, b)); s = b + 6;
      }
      if ((seen & 0xffffff) < text.length) progress(`Reading sales lines (${rowsRead.toLocaleString('en-ZA')} so far)`, 0.05 + Math.min(0.8, rowsRead / 1e6 * 0.8));
    });
    if (header === null) throw new Error('The extract has no rows.');
    if (maxDay < 0) throw new Error('No transaction dates found in the extract.');
    progress('Calculating', 0.9);

    // periods
    const last = toYMD(maxDay);
    const fyY = last.m >= 3 ? last.y : last.y - 1;
    const cyStart = toSerial(fyY, 3, 1), cyEnd = maxDay;
    const pyStart = toSerial(fyY - 1, 3, 1), pyEnd = toSerial(last.y - 1, last.m, Math.min(last.d, daysIn(last.y - 1, last.m)));
    const pfStart = pyStart, pfEnd = cyStart - 1;
    const months = ((last.m - 3 + 12) % 12) + 1;
    if (minDay > pyStart + 14) throw new Error(`The extract starts on ${iso(minDay)}; it must start on or close to ${iso(pyStart)} to cover the previous financial year.`);

    // split by rep: brand lines of the listed head accounts with more than one rep code in the previous or current FY
    // move each sales line (all dates) to the head account's copy for the rep code on it; lines without a rep code stay put
    const rsHead = new Set(), rsCopy = new Map(); // head account indexes; copy account index -> {head, code}
    accounts.forEach((acc, ai) => { if (!sepAcc.has(ai) && RSPLIT.has(normName(accName[ai]))) rsHead.add(ai); });
    // reps ticked on the dashboard for a brand line: "<display brand>|<head account>|<rep code>"
    const pickSet = new Set((opts.splitPicks || []).map((p) => String(p.brand).trim() + '|' + String(p.account).trim() + '|' + String(p.rep_code).trim()));
    const pickHead = new Set();
    if (rsHead.size || pickSet.size) {
      const repsOf = new Map();
      if (rsHead.size) for (let i = 0; i < n; i++) {
        if (!rsHead.has(aAcc[i]) || aRep[i] < 0 || aDay[i] < pyStart) continue;
        const key = aBrand[i] * 4194304 + aAcc[i];
        let s = repsOf.get(key); if (!s) { s = new Set(); repsOf.set(key, s); } s.add(aRep[i]);
      }
      const copyIdx = new Map();
      for (let i = 0; i < n; i++) {
        if (aRep[i] < 0) continue;
        const picked = pickSet.size > 0 && !sepAcc.has(aAcc[i]) && !rsCopy.has(aAcc[i]) &&
          pickSet.has((DISPLAY[brands[aBrand[i]]] || brands[aBrand[i]]) + '|' + accounts[aAcc[i]] + '|' + repCodes[aRep[i]]);
        if (picked) pickHead.add(aAcc[i]);
        else {
          if (!rsHead.has(aAcc[i])) continue;
          const s = repsOf.get(aBrand[i] * 4194304 + aAcc[i]); if (!s || s.size < 2) continue;
        }
        const ck = aAcc[i] + '|' + aRep[i];
        let ci = copyIdx.get(ck);
        if (ci === undefined) {
          const head = aAcc[i], code = repCodes[aRep[i]], acc = repSplitKey(accounts[head], code);
          ci = accIdx.get(acc);
          if (ci === undefined) { ci = accounts.length; accounts.push(acc); accIdx.set(acc, ci); accName.push(repSplitName(accName[head], code, cheat.reps[code])); }
          copyIdx.set(ck, ci); rsCopy.set(ci, {head, code});
        }
        aAcc[i] = ci;
      }
    }

    // brand x account aggregation
    const agg = new Map();
    for (let i = 0; i < n; i++) {
      const key = aBrand[i] * 4194304 + aAcc[i];
      let a = agg.get(key);
      if (!a) { a = {b: aBrand[i], a: aAcc[i], py: 0, cy: 0, fy: 0, old: 0, reps: new Set(), oldReps: new Set()}; agg.set(key, a); }
      const d = aDay[i], v = aVal[i];
      // older history never changes the dashboard: its reps are kept apart and only used for archive lines
      if (d < pyStart) { a.old += v; if (aRep[i] >= 0) a.oldReps.add(aRep[i]); continue; }
      if (d >= pyStart && d <= pyEnd) a.py += v;
      if (d >= cyStart && d <= cyEnd) a.cy += v;
      if (d >= pfStart && d <= pfEnd) a.fy += v;
      if (aRep[i] >= 0) a.reps.add(aRep[i]);
    }
    const repName = (code) => { const nm = cheat.reps[code]; return nm ? nm : 'Rep ' + code; };
    const display = (cb) => DISPLAY[cb] || cb;
    const clients = [], assigned = new Map(), archiveLines = [], archived = new Set();
    for (const [key, a] of agg) {
      const py = r2(a.py), cy = r2(a.cy), fy = r2(a.fy);
      if (py === 0 && cy === 0 && fy === 0) {
        // bought only before the previous FY: kept for Export to Excel date ranges, never shown on the dashboard
        if (r2(a.old) === 0) continue;
        const cb = brands[a.b], client = accName[a.a], repCode = a.oldReps.size === 1 && !sepAcc.has(a.a) ? repCodes[[...a.oldReps][0]] : 'NOREP';
        const th = cheat.classes[cb] || {a: null, b: null};
        archived.add(key);
        archiveLines.push({brand: display(cb), account: accounts[a.a], client, rep_code: repCode, rep: repCode === 'NOREP' ? 'No rep' : repName(repCode),
          segment: /\bTPO\b/i.test(client) ? 'TPO' : 'Salon', class_a: th.a, class_b: th.b, growth_req: cb in cheat.growth ? cheat.growth[cb] : null});
        continue;
      }
      const cb = brands[a.b];
      const repCode = a.reps.size === 1 && !sepAcc.has(a.a) ? repCodes[[...a.reps][0]] : 'NOREP'; // separate customers start as No rep
      const client = accName[a.a];
      const segment = /\bTPO\b/i.test(client) ? 'TPO' : 'Salon';
      const th = cheat.classes[cb] || {a: null, b: null};
      const g = cb in cheat.growth ? cheat.growth[cb] : null;
      assigned.set(key, {repCode, segment});
      clients.push({brand: display(cb), account: accounts[a.a], client, rep_code: repCode, rep: repCode === 'NOREP' ? 'No rep' : repName(repCode),
        segment, py, cy, prev_fy: fy, class_a: th.a, class_b: th.b, growth_req: g});
    }
    // monthly by brand x rep x segment x month: comparison periods (py, cy) plus the full previous FY (pfy)
    const mon = new Map(), cmon = new Map();
    for (let i = 0; i < n; i++) {
      const d = aDay[i];
      const inPy = d >= pyStart && d <= pyEnd, inCy = d >= cyStart && d <= cyEnd, inPf = d >= pfStart && d <= pfEnd;
      if (!inPy && !inCy && !inPf) continue;
      const key = aBrand[i] * 4194304 + aAcc[i];
      const as = assigned.get(key); if (!as) continue;
      const mo = toYMD(d).m;
      const k = aBrand[i] + '|' + as.repCode + '|' + as.segment + '|' + mo;
      let r = mon.get(k);
      if (!r) { r = {brand: display(brands[aBrand[i]]), rep_code: as.repCode, rep: as.repCode === 'NOREP' ? 'No rep' : repName(as.repCode), segment: as.segment, month_no: mo, py: 0, cy: 0, pfy: 0}; mon.set(k, r); }
      if (inPy) r.py += aVal[i]; if (inCy) r.cy += aVal[i]; if (inPf) r.pfy += aVal[i];
      // per client: brand x account x month (for the client dashboard)
      const ck = key + '|' + mo;
      let c = cmon.get(ck);
      if (!c) { c = {brand: r.brand, account: accounts[aAcc[i]], rep_code: as.repCode, segment: as.segment, month_no: mo, py: 0, cy: 0, pfy: 0}; cmon.set(ck, c); }
      if (inPy) c.py += aVal[i]; if (inCy) c.cy += aVal[i]; if (inPf) c.pfy += aVal[i];
    }
    const keep = (r) => r.py !== 0 || r.cy !== 0 || r.pfy !== 0;
    const monthly = [...mon.values()].map((r) => ({...r, py: r2(r.py), cy: r2(r.cy), pfy: r2(r.pfy)})).filter(keep);
    const clientMonthly = [...cmon.values()].map((r) => ({...r, py: r2(r.py), cy: r2(r.cy), pfy: r2(r.pfy)})).filter(keep);

    // daily totals per client line (brand x account x day), from the first date in the extract to the latest date,
    // for exports over any start and end date. Short keys keep the upload small: b = brand, a = account, d = date, v = value.
    const dAgg = new Map();
    for (let i = 0; i < n; i++) {
      const d = aDay[i];
      if (d > maxDay) continue;
      const key = aBrand[i] * 4194304 + aAcc[i];
      if (!assigned.has(key) && !archived.has(key)) continue;
      const dk = key * 65536 + (d - minDay);
      dAgg.set(dk, (dAgg.get(dk) || 0) + aVal[i]);
    }
    const dailyLines = [];
    let dailyTotal = 0, dailyFirst = null;
    for (const [dk, v] of dAgg) {
      const val = r2(v); if (val === 0) continue;
      const key = Math.floor(dk / 65536), d = minDay + (dk - key * 65536);
      const bi = Math.floor(key / 4194304), ai = key - bi * 4194304;
      dailyLines.push({b: display(brands[bi]), a: accounts[ai], d: iso(d), v: val});
      if (d >= pyStart) dailyTotal += val; // the check against the client totals covers the previous and current FY only
      if (dailyFirst === null || d < dailyFirst) dailyFirst = d;
    }

    // product lines for the planning months: this month, next month and the latest data month,
    // each for this year (CY) and the same month last year (LY)
    const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
    const plan = new Set();
    const addPlan = (y, m) => { plan.add(ym(y, m)); };
    const ty = today.getFullYear(), tm = today.getMonth() + 1;
    addPlan(ty, tm); addPlan(tm === 12 ? ty + 1 : ty, tm === 12 ? 1 : tm + 1); addPlan(last.y, last.m);
    const want = new Map(); // 'YYYY-MM' -> {period, month}
    for (const k of plan) {
      const [y, m] = k.split('-').map(Number);
      want.set(k, {period: 'CY', month: k});
      want.set(ym(y - 1, m), {period: 'LY', month: k});
    }
    const prodAgg = new Map();
    if (col.hasProducts) {
      for (let i = 0; i < n; i++) {
        const t = toYMD(aDay[i]), w = want.get(ym(t.y, t.m)); if (!w) continue;
        const key = aBrand[i] * 4194304 + aAcc[i];
        const as = assigned.get(key); if (!as) continue;
        const pk = key + '|' + aProd[i] + '|' + w.period + '|' + w.month;
        let p = prodAgg.get(pk);
        if (!p) { p = {account: accounts[aAcc[i]], brand: display(brands[aBrand[i]]), rep_code: as.repCode, period: w.period, month: w.month,
          product_code: aProd[i] >= 0 ? prods[aProd[i]] : '', product_name: aProd[i] >= 0 ? prodName[aProd[i]] : '(no product code)', qty: 0, value: 0}; prodAgg.set(pk, p); }
        p.qty += aQty[i]; p.value += aVal[i];
      }
    }
    const productLines = [...prodAgg.values()].map((p) => ({...p, qty: r2(p.qty), value: r2(p.value)})).filter((p) => p.qty !== 0 || p.value !== 0);

    // product totals per client line per day (brand x account x product x day), from the first date in the extract,
    // for the Products sheet of date-range exports. Same client lines as the daily totals, so the two reconcile.
    // Short keys: b = brand, a = account, d = date, p = product code, q = quantity, v = value. Names go separately.
    const productDaily = [], productNames = [];
    let productDailyTotal = 0;
    if (col.hasProducts) {
      const pdAgg = new Map();
      for (let i = 0; i < n; i++) {
        const key = aBrand[i] * 4194304 + aAcc[i];
        if (!assigned.has(key) && !archived.has(key)) continue;
        const pk = key + '|' + aProd[i] + '|' + aDay[i];
        let p = pdAgg.get(pk);
        if (!p) { p = {k: key, p: aProd[i], d: aDay[i], q: 0, v: 0}; pdAgg.set(pk, p); }
        p.q += aQty[i]; p.v += aVal[i];
      }
      for (const p of pdAgg.values()) {
        const q = r2(p.q), v = r2(p.v); if (q === 0 && v === 0) continue;
        const bi = Math.floor(p.k / 4194304), ai = p.k - bi * 4194304;
        productDaily.push({b: display(brands[bi]), a: accounts[ai], d: iso(p.d), p: p.p >= 0 ? prods[p.p] : '', q, v});
        productDailyTotal += v;
      }
      prods.forEach((c, i) => productNames.push({c, n: prodName[i] || c}));
    }

    const sum = (arr, f) => r2(arr.reduce((s, r) => s + r[f], 0));
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const fyLabel = (y) => `FY ${String(y).slice(2)}/${String(y + 1).slice(2)}`;
    const meta = {
      as_at: iso(maxDay), first_date: iso(minDay), months: String(months),
      cy_start: iso(cyStart), cy_end: iso(cyEnd), py_start: iso(pyStart), py_end: iso(pyEnd), prev_fy_start: iso(pfStart), prev_fy_end: iso(pfEnd),
      py_year: String(last.y - 1), cy_year: String(last.y), fy_label: fyLabel(fyY), prev_fy_label: fyLabel(fyY - 1),
      period_label: `1 March – ${last.d} ${monthNames[last.m - 1]}`, growth_loaded: cheat.hasGrowth ? 'yes' : 'no'
    };
    const stats = {
      rowsRead, brandLines: n, clientLines: clients.length, monthlyLines: monthly.length, clientMonthlyLines: clientMonthly.length,
      productLines: productLines.length, hasProducts: !!col.hasProducts, planMonths: [...plan].sort(),
      dailyLines: dailyLines.length, dailyTotal: r2(dailyTotal), dailyAll: sum(dailyLines, 'v'), dailyFrom: iso(Math.min(pyStart, dailyFirst ?? pyStart)), dailyTo: iso(maxDay),
      archiveLines: archiveLines.length,
      productDaily: productDaily.length, productDailyTotal: r2(productDailyTotal), productNames: productNames.length,
      noRep: clients.filter((c) => c.rep_code === 'NOREP').length,
      py: sum(clients, 'py'), cy: sum(clients, 'cy'), prevFy: sum(clients, 'prev_fy'),
      unmapped: [...unmapped].map(([g, v]) => ({group: g, value: r2(v)})).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
      brandsWithoutGrowth: [...new Set(clients.filter((c) => c.growth_req == null).map((c) => c.brand))],
      brandsWithoutClass: [...new Set(clients.filter((c) => c.class_a == null).map((c) => c.brand))],
      customerColumns: !!col.hasCustomer,
      separateAccounts: [...sepAcc].map((ai) => ({account: accounts[ai], client: accName[ai],
        brands: [...new Set(clients.filter((c) => c.account === accounts[ai]).map((c) => c.brand))].sort()})),
      // split by rep: each listed head account found, with its rep copies (brands, figures) and what stays on the head account
      repSplitAccounts: [...new Set([...rsHead, ...pickHead])].map((hi) => {
        const copies = [...rsCopy].filter(([, v]) => v.head === hi).map(([ci, v]) => {
          const ls = clients.filter((c) => c.account === accounts[ci]);
          return {account: accounts[ci], client: accName[ci], rep_code: v.code, brands: ls.map((c) => c.brand).sort(), py: sum(ls, 'py'), cy: sum(ls, 'cy')};
        }).sort((x, y) => x.client.localeCompare(y.client));
        const stay = clients.filter((c) => c.account === accounts[hi]);
        return {account: accounts[hi], client: accName[hi], copies,
          headBrands: stay.map((c) => c.brand + (c.rep_code === 'NOREP' ? ' (No rep)' : '')).sort(),
          splitBrands: [...new Set(copies.flatMap((c) => c.brands))].sort()};
      }).sort((x, y) => x.client.localeCompare(y.client))
    };
    progress('Done', 1);
    return {clients, monthly, clientMonthly, productLines, dailyLines, archiveLines, productDaily, productNames, meta, stats};
  }

  const api = {processExtract, readCheatSheet, DISPLAY, SEPARATE, SEPARATE_HOME, separateKey, normName, REP_SPLIT, repSplitKey, repSplitName};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TCProcess = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
