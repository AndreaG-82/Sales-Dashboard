/* Twincare Sales Dashboard: split client types, "Salon & Online" and "Distribution & Online".
   A manager or admin can type a client line (per brand) as a split type and enter the share of its business that is the
   first type (Salon or Distribution); Online gets the rest (stored as split_pct). Wherever client type is used, the
   line's figures are split by that share:
   - Dashboard and Clients page: filtering by Salon, Distribution or Online shows the line's share of every figure
     (purchases, previous FY, target, forecast); filtering by the split type itself shows the lines in full;
   - Contribution pie and month-by-month chart: the line counts towards both types by its share
     (the chart's figures come from the database function monthly_by_type);
   - Excel exports: the client type column reads e.g. "Salon & Online (70% salon / 30% online)".
   The % is entered in a small inline box (no pop-ups) with a live "x% online" readout.
   Other tabs (My month, Planning, Follow-up, client dashboard, exports) always use the full client lines.
   Uses window.TCApp. splitParts is pure and also runs in Node for testing. */
(function (root) {
  'use strict';
  const SPLITS = {'Salon & Online': 'Salon', 'Distribution & Online': 'Distribution'}; // split type -> first type
  const isSplit = (v) => Object.prototype.hasOwnProperty.call(SPLITS, v);
  const pctOf = (t) => (t && t.split_pct != null ? Number(t.split_pct) : null);
  const r2 = (x) => Math.round(x * 100) / 100;
  const FIELDS = ['py', 'cy', 'prev_fy', 'target', 'forecast'];

  // a client line as its client-type parts: [{type, share}]
  function partsOf(r, t) {
    if (r && r._part) return [{type: r.ctype, share: 1}];
    if (!t || !isSplit(t.client_type) || pctOf(t) == null) return [{type: r.ctype, share: 1}];
    const s = pctOf(t) / 100;
    return [{type: SPLITS[t.client_type], share: s}, {type: 'Online', share: 1 - s}];
  }
  // one scaled copy of a client line for one part
  function partRow(r, type, share) {
    const x = {...r, ctype: type, _part: true, share};
    for (const f of FIELDS) if (typeof r[f] === 'number') x[f] = r2(r[f] * share);
    if (typeof r.variance === 'number') x.variance = r2(x.cy - x.py);
    return x;
  }
  // rows with every Salon & Online line replaced by its Salon and Online parts
  function splitRows(rows, ctypes) {
    const out = [];
    for (const r of rows) {
      const p = partsOf(r, ctypes.get(r.brand + '|' + r.account));
      if (p.length === 1) out.push(r); else for (const x of p) out.push(partRow(r, x.type, x.share));
    }
    return out;
  }
  const splitTxt = (type, p) => `${+Number(p).toFixed(2)}% ${SPLITS[type].toLowerCase()} / ${+(100 - Number(p)).toFixed(2)}% online`;
  const label = (t) => (t && isSplit(t.client_type) && pctOf(t) != null ? `${t.client_type} (${splitTxt(t.client_type, pctOf(t))})` : t ? t.client_type : null);
  // "70", "70%", "70,5" -> 70 / 70.5; null when not a share between 0 and 100
  function parsePct(v) {
    if (v == null) return null;
    const n = Number(String(v).replace('%', '').replace(',', '.').trim());
    return isFinite(n) && n > 0 && n < 100 ? Math.round(n * 100) / 100 : null;
  }

  const api = {SPLITS, isSplit, pctOf, splitTxt, partsOf, partRow, splitRows, label, parsePct};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCSplit = api;

  // ---------------------------------------------------------------- browser only ----------------------------------------
  const A = () => window.TCApp;
  const app0 = A(); if (!app0) return;
  const {S} = app0;
  for (const t of Object.keys(SPLITS)) if (!app0.CTYPES.includes(t)) app0.CTYPES.push(t);

  // S.rows: the full client lines everywhere, except (1) the Dashboard and the Clients list while the Salon, Distribution
  // or Online filter is on, where split lines are replaced by their two parts, and (2) the Clients list while its
  // "Type set" or "Not set" button is on (S.ctSet), where only brand lines with or without a client type are kept
  let base = S.rows || [], ver = 0, cache = {base: null, map: null, ver: -1, rows: null}, watched = null;
  const watch = (m) => {
    if (!m || m === watched) return;
    watched = m;
    const set = m.set, del = m.delete, clr = m.clear;
    m.set = function () { ver++; return set.apply(this, arguments); };
    m.delete = function () { ver++; return del.apply(this, arguments); };
    m.clear = function () { ver++; return clr.apply(this, arguments); };
  };
  const PART_TYPES = ['Salon', 'Distribution', 'Online'];
  const splitView = () => (S.f && PART_TYPES.includes(S.f.ctype)) && (S.tab === 'dash' || (S.tab === 'clients' && !S.client));
  Object.defineProperty(S, 'rows', {
    configurable: true, enumerable: true,
    set(v) { base = v || []; },
    get() {
      const sv = splitView(), cs = S.tab === 'clients' && !S.client && (S.ctSet === 'set' || S.ctSet === 'notset') ? S.ctSet : '';
      if ((!sv && !cs) || !S.ctypes) return base;
      watch(S.ctypes);
      if (cache.base !== base || cache.map !== S.ctypes || cache.ver !== ver || cache.sv !== sv || cache.cs !== cs) {
        let rows = sv ? splitRows(base, S.ctypes) : base;
        // Clients page "Type set" / "Not set" buttons: keep only the brand lines whose client type is (not) set
        if (cs) rows = rows.filter((r) => (r._part || S.ctypes.has(r.brand + '|' + r.account)) === (cs === 'set'));
        cache = {base, map: S.ctypes, ver, sv, cs, rows};
      }
      return cache.rows;
    }
  });
  api.baseRows = () => base;

  // saving: the database function set_client_type takes the first type's share for a split type
  async function saveType(brand, account, type, pct) {
    const {sb, NOT_SET} = A();
    const args = {p_brand: brand, p_account: account, p_type: type || null};
    if (isSplit(type)) {
      const p = parsePct(pct);
      if (p == null) throw new Error(`enter the ${SPLITS[type].toLowerCase()} share as a % between 1 and 99`);
      args.p_split_pct = p; pct = p;
    }
    const {data, error} = await sb.rpc('set_client_type', args);
    if (error) throw error;
    const k = brand + '|' + account;
    if (type) S.ctypes.set(k, {brand, account, client_type: type, split_pct: isSplit(type) ? pct : null, updated_by: S.me.email, updated_at: new Date().toISOString()});
    else S.ctypes.delete(k);
    for (const r of base) if (r.brand === brand && r.account === account) r.ctype = type || NOT_SET;
    S.ctMonthly = null;
    return data;
  }
  app0.saveClientType = saveType;
  api.saveType = saveType;
  // exports (Month vs month report): the client type with its split
  app0.typeOf = (brand, account) => { const t = S.ctypes.get(brand + '|' + account); return t ? label(t) : A().NOT_SET; };

  // Inline % editor (no pop-ups): a number box with a live "x% online" readout. Enter or Save commits, Esc or Cancel
  // reverts. Used on the client dashboard; the Clients list builds the same box (editorHtml) into its own cells.
  const first = (type) => SPLITS[type] || 'Salon';
  function editorHtml(type, p, opts) {
    const v = p != null ? +p : 70, esc = A().esc;
    return `<span class="sp-ed" data-type="${esc(type)}"><input class="sp-in" type="number" inputmode="decimal" min="1" max="99" step="any" value="${v}" aria-label="% of business that is ${esc(first(type))}">` +
      `<span class="sp-lab">% ${esc(first(type).toLowerCase())} · <output class="sp-out">${+(100 - v).toFixed(2)}% online</output></span>` +
      (opts && opts.buttons ? '<button type="button" class="btn sp-ok">Save</button><button type="button" class="lnk sp-x">Cancel</button>' : '') + '</span>';
  }
  // live readout + inline validation; returns the valid % or null
  function readEditor(ed) {
    const inp = ed.querySelector('.sp-in'), out = ed.querySelector('.sp-out'), p = parsePct(inp.value);
    inp.setAttribute('aria-invalid', p == null ? 'true' : 'false');
    out.textContent = p == null ? 'enter 1–99' : `${+(100 - p).toFixed(2)}% online`;
    return p;
  }
  api.editorHtml = editorHtml; api.readEditor = readEditor;

  // client dashboard: choosing a split type opens the inline % editor instead of saving straight away
  const msg = (t, err) => { const m = document.getElementById('ctm'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
  function openEditor(sel, type, cur) {
    const host = sel.parentNode;
    host.querySelectorAll('.sp-ed, .sp-chg').forEach((x) => x.remove());
    const wrap = document.createElement('div'); wrap.innerHTML = editorHtml(type, cur, {buttons: true});
    const ed = wrap.firstChild; sel.after(ed);
    const inp = ed.querySelector('.sp-in'), ok = ed.querySelector('.sp-ok');
    const t0 = S.ctypes.get(sel.dataset.b + '|' + sel.dataset.a);
    const cancel = () => { sel.value = t0 ? t0.client_type : ''; ed.remove(); delete sel.dataset.sp; annotate(); msg(''); };
    const commit = async () => {
      const p = readEditor(ed); if (p == null) { inp.focus(); return; }
      ok.disabled = true; sel.disabled = true; msg('Saving…');
      try {
        await saveType(sel.dataset.b, sel.dataset.a, type, p);
        await A().render();
        msg(`Saved: ${sel.dataset.b} is now ${type}, ${splitTxt(type, p)}.`);
      } catch (e) { ok.disabled = false; sel.disabled = false; msg('Client type not saved: ' + e.message, true); }
    };
    inp.addEventListener('input', () => { ok.disabled = readEditor(ed) == null; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); cancel(); } });
    ok.onclick = commit; ed.querySelector('.sp-x').onclick = cancel;
    inp.focus(); inp.select();
    msg(`Enter the % that is ${first(type)}, then Save. Online gets the rest.`);
  }
  document.addEventListener('change', (e) => {
    const sel = e.target;
    if (!sel || !sel.matches || !sel.matches('select.ctsel') || !isSplit(sel.value)) return;
    e.stopPropagation(); // the dashboard's own handler would save without the share
    const cur = S.ctypes.get(sel.dataset.b + '|' + sel.dataset.a), type = sel.value;
    openEditor(sel, type, cur && cur.client_type === type ? pctOf(cur) : null);
  }, true);

  // show the split next to the client type on the client dashboard, with a way to change it
  function annotate() {
    if (S.tab !== 'clients' || !S.client) return;
    const canType = S.me && (S.me.role === 'admin' || S.me.role === 'manager');
    document.querySelectorAll('select.ctsel').forEach((sel) => {
      if (sel.dataset.sp) return;
      sel.dataset.sp = '1';
      const t = S.ctypes.get(sel.dataset.b + '|' + sel.dataset.a);
      if (!t || !isSplit(t.client_type) || sel.value !== t.client_type) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'lnk sp-chg';
      b.textContent = `${splitTxt(t.client_type, pctOf(t))} · change`;
      b.onclick = () => openEditor(sel, t.client_type, pctOf(t));
      sel.after(b);
    });
    if (canType) return;
    // read-only: the brand table shows the type as text
    const head = [...document.querySelectorAll('#main table.t thead th')].find((th) => th.textContent.trim() === 'Client type');
    if (!head) return;
    const table = head.closest('table'), ci = [...head.parentNode.children].indexOf(head);
    table.querySelectorAll('tbody tr').forEach((tr) => {
      const td = tr.children[ci], brand = tr.children[0] && tr.children[0].textContent.trim();
      if (!td || td.dataset.sp) return;
      td.dataset.sp = '1';
      const t = S.ctypes.get(brand + '|' + S.client);
      if (t && isSplit(t.client_type) && td.firstChild && td.firstChild.nodeType === 3) td.firstChild.textContent = label(t);
    });
  }

  // Excel exports: write the split into the Client type column (sheets with an Account column)
  function wrapWrite() {
    const X = window.XLSX;
    if (!X || X.writeFile.__split) return;
    const orig = X.writeFile;
    const w = function (wb) {
      try {
        for (const name of wb.SheetNames) {
          const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue;
          const rg = X.utils.decode_range(ws['!ref']);
          let hr = -1, cT = -1, cA = -1, cB = -1;
          for (let r = 0; r <= Math.min(rg.e.r, 8) && hr < 0; r++) {
            for (let c = rg.s.c; c <= rg.e.c; c++) {
              const v = ws[X.utils.encode_cell({r, c})]; const s = v && typeof v.v === 'string' ? v.v.trim() : '';
              if (s === 'Client type') { hr = r; cT = c; }
            }
          }
          if (hr < 0) continue;
          for (let c = rg.s.c; c <= rg.e.c; c++) {
            const v = ws[X.utils.encode_cell({r: hr, c})]; const s = v && typeof v.v === 'string' ? v.v.trim() : '';
            if (s === 'Account') cA = c; if (s === 'Brand') cB = c;
          }
          if (cA < 0) continue;
          const title = ws.A1 && typeof ws.A1.v === 'string' ? ws.A1.v.split(' – ')[0].trim() : '';
          for (let r = hr + 1; r <= rg.e.r; r++) {
            const cell = ws[X.utils.encode_cell({r, c: cT})];
            if (!cell || !isSplit(cell.v)) continue;
            const acc = ws[X.utils.encode_cell({r, c: cA})], bc = cB >= 0 ? ws[X.utils.encode_cell({r, c: cB})] : null;
            const account = acc ? String(acc.v).trim() : '';
            let t = S.ctypes.get((bc ? String(bc.v).trim() : title) + '|' + account);
            if (!t) { const hits = [...S.ctypes.values()].filter((x) => x.account === account && x.client_type === cell.v); if (hits.length === 1) t = hits[0]; }
            if (t && t.client_type === cell.v) { cell.v = label(t); delete cell.w; }
          }
        }
      } catch (e) { /* never block the download */ }
      return orig.apply(this, arguments);
    };
    w.__split = true;
    X.writeFile = w;
  }

  // dashboard filter: explain the split once when Salon, Distribution or Online is chosen
  function filterNote() {
    if (!splitView() || S.tab !== 'dash' || document.getElementById('sp-note')) return;
    const want = Object.keys(SPLITS).filter((k) => S.f.ctype === 'Online' || SPLITS[k] === S.f.ctype);
    const n = [...S.ctypes.values()].filter((t) => want.includes(t.client_type) && (!S.f.brand || t.brand === S.f.brand)).length;
    if (!n) return;
    const f = document.querySelector('#main .filters'); if (!f) return;
    const p = document.createElement('p'); p.className = 'note sp-note'; p.id = 'sp-note';
    p.innerHTML = `Includes the ${S.f.ctype.toLowerCase()} share of ${n} ${want.map((w) => w.replace('&', '&amp;')).join(' / ')} client line${n === 1 ? '' : 's'}${S.f.brand ? '' : ' across your brands'}.`;
    f.after(p);
  }

  const css = document.createElement('style');
  css.textContent = '.sp-chg{display:block;margin-top:.25rem;font-size:.75rem}.sp-note{border-left:3px solid var(--red);padding:.35rem .6rem;background:#fafafa}' +
    '.sp-ed{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem;margin-top:.3rem;font-size:.8rem}' +
    '.sp-in{width:4.2rem;font:inherit;font-variant-numeric:tabular-nums;padding:.3rem .4rem;min-height:32px;border:1px solid #000;border-radius:6px;text-align:right}' +
    '.sp-in:focus{outline:2px solid #000;outline-offset:1px}.sp-in[aria-invalid=true]{outline:2px solid var(--red);outline-offset:1px}' +
    '.sp-out{font-variant-numeric:tabular-nums;color:#4A4A4A}.sp-ed .btn{min-height:32px;padding:.25rem .7rem}' +
    '.sp-ed .btn:active,.sp-chg:active{transform:scale(.97);transition:transform 100ms ease-out}' +
    '@media (prefers-reduced-motion:reduce){.sp-ed .btn:active,.sp-chg:active{transform:none}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (tick || !A().S.me) return;
    tick = setTimeout(() => { tick = null; wrapWrite(); annotate(); filterNote(); }, 70);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
})(typeof globalThis !== 'undefined' ? globalThis : this);
