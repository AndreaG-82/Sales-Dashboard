/* Twincare Sales Dashboard: 12-month targets on the Brands tab.
   Managers and admins type brand and rep targets for a whole financial year (March to February) in one grid, one brand at
   a time, for the current FY or the next one. Saves to the same tables as the monthly Brands view (brand_targets,
   rep_targets), so a figure typed here is the same manual target the monthly view, My month, the scorecard, the 6pm email
   and the exports already use. An empty box means no manual target: in the current FY the calculated target
   (last year's same month x (1 + brand growth %)) is shown greyed and counts in the totals; the next FY has no calculated
   figure until that year starts and its sales extract and CFM cheat sheet are loaded. Executives see the grid read-only.
   Every rep code of the brand is listed (as on the monthly view), including codes with no sales yet. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const G = {open: false, fy: 'cur', brand: '', data: null, sig: '', dirty: false, extra: null, msg: '', chip: null};
  const role = () => (A() && A().S.me ? A().S.me.role : '');
  const canEdit = () => role() === 'admin' || role() === 'manager';
  const r2 = (x) => Math.round(x * 100) / 100;
  const num = (v) => { const raw = String(v ?? '').replace(/[\sR,]/gi, ''); if (!raw) return null; const n = Number(raw); return isFinite(n) && n >= 0 ? r2(n) : NaN; };

  // ---------- financial years ----------
  function fyKeys(which) {
    const {fyMonths, ymKey} = A(), add = which === 'next' ? 1 : 0;
    return fyMonths().map((x) => ({key: ymKey(x.y + add, x.m), m: x.m, y: x.y + add}));
  }
  const fyName = (ks) => `Mar ${ks[0].y} – Feb ${ks[11].y}`;
  const colName = (k) => `${SHORT[k.m - 1]} ${String(k.y).slice(2)}`;

  // ---------- data ----------
  async function extras() {
    if (G.extra) return G.extra;
    const {data, error} = await A().sb.rpc('brand_extra_reps');
    G.extra = !error && Array.isArray(data) ? data : [];
    return G.extra;
  }
  // every rep code of the brand: codes on the user's client lines, plus cheat-sheet codes with no sales yet
  function repsOf(brand, extra) {
    const map = new Map();
    for (const r of A().S.rows) if (r.brand === brand && r.rep_code !== 'NOREP' && !map.has(r.rep_code)) map.set(r.rep_code, {code: r.rep_code, rep: r.rep || r.rep_code, noLines: false});
    for (const x of extra) if (x.brand === brand && !map.has(x.rep_code)) map.set(x.rep_code, {code: x.rep_code, rep: x.rep_name || x.rep_code, noLines: true});
    return [...map.values()].sort((a, b) => a.rep.localeCompare(b.rep) || a.code.localeCompare(b.code));
  }
  async function load(brand, ks) {
    const {sb} = A(), keys = ks.map((k) => k.key);
    const [b, r, ex] = await Promise.all([
      sb.from('brand_targets').select('month,target').eq('brand', brand).in('month', keys),
      sb.from('rep_targets').select('rep_code,month,target').eq('brand', brand).in('month', keys),
      extras()]);
    if (b.error) throw b.error;
    if (r.error) throw r.error;
    return {bt: new Map(b.data.map((x) => [x.month, Number(x.target)])), rt: new Map(r.data.map((x) => [x.rep_code + '|' + x.month, Number(x.target)])), reps: repsOf(brand, ex)};
  }
  // reference row: last FY by month (current FY grid) or this FY to date by month (next FY grid)
  function reference(brand, which) {
    const {S, months} = A(), done = months(), out = new Array(12).fill(null);
    const idxOf = (mo) => (mo >= 3 ? mo - 3 : mo + 9);
    for (const m of S.monthly) {
      if (m.brand !== brand) continue;
      const i = idxOf(m.month_no);
      if (which === 'next') { if (i < done) out[i] = (out[i] || 0) + (m.cy || 0); }
      else out[i] = (out[i] || 0) + (m.pfy || 0);
    }
    return out.map((v) => (v == null ? null : r2(v)));
  }

  // ---------- grid ----------
  function cardHtml() {
    const {S, esc, rand, short} = A();
    const edit = canEdit(), ks = fyKeys(G.fy), cur = G.fy === 'cur', d = G.data;
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const T = window.TCTargets;
    const calcB = (k) => (cur ? T.calcBrand(G.brand, k.key) : null);
    const calcR = (code, k) => (cur ? T.calcRep(G.brand, code, k.key) : null);
    const cell = (row, code, k, manual, calc) => {
      if (!edit) return `<td class="${manual != null ? 'fyt-man' : 'fyt-calc'}">${manual != null ? rand(manual) : calc != null ? rand(calc) : '–'}</td>`;
      return `<td><input type="text" inputmode="decimal" class="tin fyt-in" data-row="${row}" ${code ? `data-code="${esc(code)}"` : ''} data-month="${k.key}" data-old="${manual ?? ''}" data-calc="${calc ?? ''}" value="${manual ?? ''}" placeholder="${calc != null ? Math.round(calc) : '–'}" aria-label="${esc((code ? code + ' ' : 'Brand ') + colName(k))} target" autocomplete="off"></td>`;
    };
    const ref = reference(G.brand, G.fy), refTot = ref.reduce((s, v) => s + (v || 0), 0);
    const prev = fyKeys('cur');
    const refLabel = cur ? `Last year<div class="mini">${esc(`Mar ${prev[0].y - 1} – Feb ${prev[11].y - 1}`)} purchases</div>` : `This FY to date<div class="mini">${esc(fyName(prev))} purchases</div>`;
    const reps = d.reps;
    const span = 14;
    return `<h2>12-month targets · ${esc(G.brand)}</h2>
      <p class="note">${edit ? 'Type a target in rands for each month of the financial year, for the brand and for each rep, then click <b>Save 12-month targets</b>. You can paste a row of 12 figures straight from Excel into the first box. Clear a box to remove its manual target.' : 'Brand and rep targets for each month of the financial year. Managers and admins set them.'}
        ${cur ? 'A <b>greyed</b> figure is the calculated target (last year’s same month × (1 + brand growth %)), used where no manual target is saved.' : 'The next financial year has no calculated targets yet: they come from that year’s sales extract and CFM cheat sheet once it starts, so only the months you type here count until then.'}
        These are the same targets as the monthly view below, so a change here shows there straight away.</p>
      <div class="filters fyt-bar"><label>Financial year <select id="fyt-fy"><option value="cur" ${cur ? 'selected' : ''}>${esc(fyName(fyKeys('cur')))} (current)</option><option value="next" ${!cur ? 'selected' : ''}>${esc(fyName(fyKeys('next')))} (next)</option></select></label>
        <label>Brand <select id="fyt-brand">${brands.map((b) => `<option value="${esc(b)}" ${b === G.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        ${edit ? '<button class="btn red" id="fyt-save" type="button">Save 12-month targets</button>' : ''}<button class="btn ghost" id="fyt-close" type="button">Close</button><span class="msg" id="fyt-msg">${esc(G.msg)}</span></div>
      <div class="scroll fyt-scroll"><table class="t fyt" id="fyt-table"><thead><tr><th class="l">Target</th>${ks.map((k) => `<th>${colName(k)}</th>`).join('')}<th class="fyt-totc">Full year</th></tr></thead><tbody>
        <tr class="fyt-ref"><td class="l">${refLabel}</td>${ref.map((v) => `<td>${v == null ? '–' : short(v)}</td>`).join('')}<td class="fyt-totc">${short(refTot)}</td></tr>
        <tr class="fyt-b" data-row="b"><td class="l"><b>Brand target</b><div class="mini">${esc(G.brand)}</div></td>${ks.map((k) => cell('b', '', k, d.bt.has(k.key) ? d.bt.get(k.key) : null, calcB(k))).join('')}<td class="fyt-totc fyt-tot"></td></tr>
        <tr class="fyt-sep"><td class="l" colspan="${span}">Rep targets (${reps.length})</td></tr>
        ${reps.map((x) => `<tr class="fyt-r" data-row="r" data-code="${esc(x.code)}"><td class="l">${esc(x.rep)}<div class="mini">${esc(x.code)}${x.noLines ? ' · no sales yet' : ''}</div></td>${ks.map((k) => cell('r', x.code, k, d.rt.has(x.code + '|' + k.key) ? d.rt.get(x.code + '|' + k.key) : null, calcR(x.code, k))).join('')}<td class="fyt-totc fyt-tot"></td></tr>`).join('') || `<tr><td class="l" colspan="${span}">No rep codes for this brand.</td></tr>`}
        ${cur ? `<tr class="fyt-nr"><td class="l">No rep accounts<div class="mini">calculated, not set here</div></td>${ks.map((k) => { const v = T.calcRep(G.brand, 'NOREP', k.key); return `<td data-v="${v}">${short(v)}</td>`; }).join('')}<td class="fyt-totc fyt-tot"></td></tr>` : ''}
        <tr class="fyt-sum"><td class="l">Reps${cur ? ' + No rep' : ''}</td>${ks.map(() => '<td></td>').join('')}<td class="fyt-totc"></td></tr>
        <tr class="fyt-diff"><td class="l">Brand less reps<div class="mini">⚠ = manual targets don’t add up</div></td>${ks.map(() => '<td></td>').join('')}<td class="fyt-totc"></td></tr>
      </tbody></table></div>`;
  }

  // effective value of a box: typed figure, else the calculated (greyed) one, else 0
  function val(i) {
    const v = num(i.value);
    if (Number.isNaN(v)) return {v: 0, man: false, bad: true};
    if (v != null) return {v, man: true};
    return {v: i.dataset.calc === '' ? 0 : Number(i.dataset.calc), man: false};
  }
  function recalc(card) {
    const {short, rand} = A(), edit = canEdit();
    const tbl = card.querySelector('#fyt-table'); if (!tbl) return;
    const readCell = (td) => {
      const i = td.querySelector('input');
      if (i) { const x = val(i); i.classList.toggle('bad', !!x.bad); return x; }
      return {v: Number(td.dataset.v || 0), man: false};
    };
    const bRow = tbl.querySelector('tr.fyt-b'), rRows = [...tbl.querySelectorAll('tr.fyt-r')], nr = tbl.querySelector('tr.fyt-nr');
    const sumRow = tbl.querySelector('tr.fyt-sum'), diffRow = tbl.querySelector('tr.fyt-diff');
    const bVals = [], sums = new Array(12).fill(0), anyMan = new Array(12).fill(false);
    // read-only grid: values come from the data, not inputs
    const roVal = (row, code, i) => {
      const k = fyKeys(G.fy)[i], d = G.data, T = window.TCTargets, cur = G.fy === 'cur';
      if (row === 'b') return d.bt.has(k.key) ? {v: d.bt.get(k.key), man: true} : {v: cur ? T.calcBrand(G.brand, k.key) : 0, man: false};
      return d.rt.has(code + '|' + k.key) ? {v: d.rt.get(code + '|' + k.key), man: true} : {v: cur ? T.calcRep(G.brand, code, k.key) : 0, man: false};
    };
    const rowVals = (tr, row, code) => [...tr.children].slice(1, 13).map((td, i) => (edit ? readCell(td) : roVal(row, code, i)));
    const setTot = (tr, arr) => { const t = arr.reduce((s, x) => s + x.v, 0); const c = tr.querySelector('.fyt-tot'); if (c) { c.textContent = short(t); c.title = rand(t); } return t; };
    const b = rowVals(bRow, 'b'); bVals.push(...b); b.forEach((x, i) => { if (x.man) anyMan[i] = true; });
    const bTot = setTot(bRow, b);
    let rTot = 0;
    for (const tr of rRows) {
      const vals = rowVals(tr, 'r', tr.dataset.code);
      vals.forEach((x, i) => { sums[i] += x.v; if (x.man) anyMan[i] = true; });
      rTot += setTot(tr, vals);
    }
    if (nr) { const vals = [...nr.children].slice(1, 13).map((td) => ({v: Number(td.dataset.v || 0)})); vals.forEach((x, i) => { sums[i] += x.v; }); rTot += setTot(nr, vals); }
    const sTds = [...sumRow.children], dTds = [...diffRow.children];
    for (let i = 0; i < 12; i++) {
      sTds[i + 1].textContent = short(sums[i]); sTds[i + 1].title = rand(sums[i]);
      const diff = r2(bVals[i].v - sums[i]), flag = anyMan[i] && Math.abs(diff) > Math.max(1, Math.abs(bVals[i].v) * 0.005);
      dTds[i + 1].textContent = (flag ? '⚠ ' : '') + short(diff, true); dTds[i + 1].title = rand(diff);
      dTds[i + 1].className = flag ? 'neg' : 'sec';
    }
    sTds[13].textContent = short(rTot); sTds[13].title = rand(rTot);
    const dt = r2(bTot - rTot); dTds[13].textContent = short(dt, true); dTds[13].title = rand(dt);
  }

  async function build(card) {
    const {esc} = A();
    const ks = fyKeys(G.fy), sig = G.fy + '|' + G.brand + '|' + ks[0].key;
    if (!G.data || G.sig !== sig) {
      card.innerHTML = '<div class="tc-loading">Loading 12-month targets…</div>';
      try { G.data = await load(G.brand, ks); G.sig = sig; }
      catch (e) { card.innerHTML = `<h2>12-month targets</h2><p class="msg err">Could not load targets: ${esc(e.message)}</p>`; return; }
      if (!card.isConnected || G.sig !== sig) return;
    }
    card.innerHTML = cardHtml();
    G.msg = ''; G.dirty = false;
    bind(card);
    recalc(card);
  }

  function bind(card) {
    const confirmLose = () => !G.dirty || window.confirm('You have targets that are not saved yet. Leave them without saving?');
    card.querySelector('#fyt-fy').onchange = (e) => { if (!confirmLose()) { e.target.value = G.fy; return; } G.fy = e.target.value; build(card); };
    card.querySelector('#fyt-brand').onchange = (e) => { if (!confirmLose()) { e.target.value = G.brand; return; } G.brand = e.target.value; build(card); };
    card.querySelector('#fyt-close').onclick = () => { if (!confirmLose()) return; G.open = false; G.dirty = false; card.remove(); paintToggle(); };
    if (!canEdit()) return;
    card.querySelectorAll('input.fyt-in').forEach((i) => {
      i.addEventListener('input', () => { G.dirty = true; recalc(card); });
      // a row of figures pasted from Excel fills this box and the ones to its right
      i.addEventListener('paste', (e) => {
        const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
        const parts = txt.replace(/\r/g, '').split('\n')[0].split('\t');
        if (parts.length < 2) return;
        e.preventDefault();
        const row = [...i.closest('tr').querySelectorAll('input.fyt-in')], at = row.indexOf(i);
        parts.forEach((p, n) => { if (row[at + n]) row[at + n].value = p.trim(); });
        G.dirty = true; recalc(card);
      });
    });
    card.querySelector('#fyt-save').onclick = (e) => save(card, e.target);
  }

  async function save(card, btn) {
    const {S, sb} = A(), msg = card.querySelector('#fyt-msg');
    msg.className = 'msg';
    const ups = {b: [], r: []}, dels = {b: [], r: []}, stamp = new Date().toISOString();
    let bad = 0;
    card.querySelectorAll('input.fyt-in').forEach((i) => {
      const v = num(i.value), old = i.dataset.old === '' ? null : Number(i.dataset.old);
      if (Number.isNaN(v)) { bad++; i.classList.add('bad'); return; }
      i.classList.remove('bad');
      if (v === old) return;
      const isB = i.dataset.row === 'b', base = isB ? {brand: G.brand, month: i.dataset.month} : {brand: G.brand, rep_code: i.dataset.code, month: i.dataset.month};
      if (v == null) dels[isB ? 'b' : 'r'].push(base);
      else ups[isB ? 'b' : 'r'].push({...base, target: v, updated_by: S.me.email, updated_at: stamp});
    });
    if (bad) { msg.className = 'msg err'; msg.textContent = `Enter targets as rand amounts, e.g. 150000 (${bad} box${bad === 1 ? '' : 'es'} to fix).`; return; }
    const n = ups.b.length + ups.r.length + dels.b.length + dels.r.length;
    if (!n) { msg.textContent = 'No changes to save.'; return; }
    btn.disabled = true; msg.textContent = 'Saving…';
    const jobs = [];
    if (ups.b.length) jobs.push(sb.from('brand_targets').upsert(ups.b));
    if (ups.r.length) jobs.push(sb.from('rep_targets').upsert(ups.r));
    if (dels.b.length) jobs.push(sb.from('brand_targets').delete().eq('brand', G.brand).in('month', dels.b.map((d) => d.month)));
    for (const d of dels.r) jobs.push(sb.from('rep_targets').delete().eq('brand', G.brand).eq('rep_code', d.rep_code).eq('month', d.month));
    const res = await Promise.all(jobs), err = res.find((x) => x.error);
    if (err) { btn.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + err.error.message; return; }
    G.dirty = false; G.data = null; G.msg = `Saved ${n} target${n === 1 ? '' : 's'} for ${G.brand}.`;
    await window.TCTargets.load(true).catch(() => {});
    // redraw the Brands page so the monthly view shows the new targets; the grid comes back open with fresh figures
    const main = document.getElementById('main');
    if (main && A().S.tab === 'brands') await window.TCPlan.renderBrands(main); else build(card);
  }

  // ---------- wiring on the Brands tab ----------
  function paintToggle() {
    const b = document.getElementById('fyt-btn');
    if (b) { b.classList.toggle('on', G.open); b.setAttribute('aria-expanded', String(G.open)); }
  }
  function attach() {
    const app = A(); if (!app || !app.S || !app.S.me || app.S.tab !== 'brands' || !window.TCTargets || !window.TCPlan) return;
    const main = document.getElementById('main'); if (!main || !main.querySelector('#tb-bt')) return;
    const bar = main.querySelector(':scope > .filters') || main.querySelector('.filters'); if (!bar) return;
    if (!document.getElementById('fyt-btn')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'fyt-btn'; b.className = 'btn ghost fyt-toggle';
      b.textContent = canEdit() ? '📅 Set 12-month targets' : '📅 12-month targets';
      b.setAttribute('aria-controls', 'fyt-card');
      b.onclick = () => {
        const c = document.getElementById('fyt-card');
        if (c) { if (G.dirty && !window.confirm('You have targets that are not saved yet. Close without saving?')) return; G.open = false; G.dirty = false; c.remove(); }
        else { G.open = true; attach(); const c = document.getElementById('fyt-card'); if (c && c.scrollIntoView) c.scrollIntoView({behavior: 'smooth', block: 'start'}); }
        paintToggle();
      };
      const sel = bar.querySelector('label');
      if (sel) sel.after(b); else bar.prepend(b);
    }
    paintToggle();
    if (!G.open || document.getElementById('fyt-card')) return;
    const brands = [...new Set(app.S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    if (!brands.length) return;
    // follow the page's brand chip when it changes; otherwise keep the brand picked in the grid
    if (app.S.f.brand !== G.chip) { G.chip = app.S.f.brand; if (G.chip && brands.includes(G.chip)) G.brand = G.chip; }
    if (!brands.includes(G.brand)) G.brand = brands[0];
    const card = document.createElement('section');
    card.className = 'card fyt-card'; card.id = 'fyt-card';
    bar.after(card);
    build(card);
  }

  const css = document.createElement('style');
  css.id = 'fyt-css';
  css.textContent = [
    '.fyt-card{margin-top:1rem;border-top:3px solid var(--red,#F9423A)}',
    '.fyt-card .fyt-bar{margin:.6rem 0 .8rem}',
    '.fyt-toggle.on{background:#000;color:#fff;border-color:#000}',
    '.fyt-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}',
    'table.t.fyt{min-width:1180px}',
    'table.t.fyt th,table.t.fyt td{padding:.3rem .35rem}',
    'table.t.fyt th:first-child,table.t.fyt td.l:first-child{position:sticky;left:0;z-index:1;background:#fff;box-shadow:1px 0 0 var(--line,#E5E5E5);min-width:10.5rem;max-width:14rem;white-space:normal}',
    'table.t.fyt th:first-child{z-index:2}',
    'table.t.fyt input.fyt-in{width:100%;min-width:5.4rem;box-sizing:border-box;text-align:right;padding:.35rem .4rem;border:1px solid var(--line,#E5E5E5);border-radius:0;background:#fff;font-variant-numeric:tabular-nums;min-height:36px}',
    'table.t.fyt input.fyt-in::placeholder{color:#9a9a9a}',
    'table.t.fyt input.fyt-in:focus{outline:2px solid var(--red,#F9423A);outline-offset:-1px;border-color:transparent}',
    'table.t.fyt input.fyt-in.bad{border-color:var(--red-7621,#AB2328);background:var(--tint,rgba(249,66,58,.08))}',
    'table.t.fyt td.fyt-calc{color:#8a8a8a}',
    'table.t.fyt td.fyt-man{font-weight:700}',
    'table.t.fyt .fyt-totc{font-weight:700;border-left:2px solid #000}',
    'table.t.fyt tr.fyt-ref td{color:var(--muted,#4A4A4A);background:var(--canvas,#F0EEE9)}',
    'table.t.fyt tr.fyt-ref td.l:first-child{background:var(--canvas,#F0EEE9)}',
    'table.t.fyt tr.fyt-b td{background:var(--tint,rgba(249,66,58,.08))}',
    'table.t.fyt tr.fyt-b td.l:first-child{background:#FEEDEB}',
    'table.t.fyt tr.fyt-sep td{font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:.7rem;color:var(--muted,#4A4A4A);padding-top:.8rem;text-align:left;border-bottom:1px solid #000}',
    'table.t.fyt tr.fyt-nr td{color:var(--muted,#4A4A4A)}',
    'table.t.fyt tr.fyt-sum td{font-weight:700;border-top:2px solid #000}',
    'table.t.fyt tr.fyt-diff td{font-weight:700}',
    'table.t.fyt tr.fyt-diff td.neg{color:var(--red-7621,#AB2328)}',
    '@media (max-width:700px){table.t.fyt th:first-child,table.t.fyt td.l:first-child{min-width:8.5rem}.fyt-card .fyt-bar .btn{flex:1 1 auto}}'
  ].join('\n');
  document.head.appendChild(css);

  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { try { attach(); } catch (e) { console.warn('12-month targets:', e); } }, 60); })
    .observe(document.body, {childList: true, subtree: true});
  window.addEventListener('beforeunload', (e) => { if (G.dirty) { e.preventDefault(); e.returnValue = ''; } });
  window.TCFyTargets = {attach, state: G};
})();
