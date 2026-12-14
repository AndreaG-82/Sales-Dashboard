/* Main & colour accounts.
   Some head accounts (MainAccount) have a separate colour-only account: a CustomerCode ending in "C" that differs from the
   head account code. The extract processor splits each such brand x head-account line into its customer codes
   (table account_split, published after Publish), so the dashboard can show both accounts:
   - My month, Clients and other client lists: a "Main + Colour" tag; tapping it shows the split (main, colour, no code).
   - Client dashboard: a Main & colour accounts card.
   - Planning and the client dashboard goal form: Main and Colour goal boxes per brand (table client_account_goals);
     the brand goal becomes Main + Colour, so all brand-goal reports keep working. Goals entered before the split show
     "Not split" until re-entered. Brand and rep targets are not affected.
   - Export to Excel: an extra "Main & colour accounts" sheet. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  const CS = {data: null, loading: null, goals: new Map(), cdMonth: null, pending: null, checked: null};
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const KIND = {main: 'Main account', colour: 'Colour account', unalloc: 'No customer code'};
  const ORDER = {main: 0, colour: 1, unalloc: 2};
  const BOX = new WeakMap(); // Main/Colour box -> its brand goal input
  const num = (s) => { const raw = String(s == null ? '' : s).replace(/[\sR,]/gi, ''); if (raw === '') return null; const v = Number(raw); return isFinite(v) ? v : NaN; };
  const r2 = (x) => Math.round(x * 100) / 100;
  const R = (v) => (v == null ? '\u2013' : A().rand(v));
  const asAt = () => { const s = A() && A().S.settings && A().S.settings.as_at; return s ? String(s) : new Date().toISOString().slice(0, 10); };
  const curKey = () => asAt().slice(0, 7);
  const curMo = () => Number(asAt().slice(5, 7));

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = `
  .cs-chip{display:inline-block;margin-left:6px;padding:1px 7px;border:1px solid #D52B1E;border-radius:10px;background:#fff;color:#D52B1E;font:600 11px/16px 'Century Gothic',CenturyGothic,AppleGothic,sans-serif;cursor:pointer;vertical-align:middle;white-space:nowrap}
  .cs-chip:hover,.cs-chip:focus{background:#D52B1E;color:#fff;outline:none}
  .cs-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1000;display:flex;align-items:center;justify-content:center;padding:12px}
  .cs-box{background:#fff;color:#111;max-width:760px;width:100%;max-height:88vh;overflow:auto;border-radius:10px;padding:16px 18px;box-shadow:0 12px 40px rgba(0,0,0,.3);animation:csIn .18s ease-out}
  @keyframes csIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  .cs-box h3{margin:0 0 2px;font-size:17px}.cs-box .cs-sub{color:#666;font-size:12px;margin-bottom:10px}
  .cs-close{float:right;border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:#444}
  .cs-tw{overflow-x:auto;margin:8px 0 14px}.cs-t{border-collapse:collapse;width:100%;font-size:12.5px;min-width:560px}
  .cs-t th,.cs-t td{padding:5px 6px;border-bottom:1px solid #e6e6e6;text-align:right;white-space:nowrap}.cs-t th{background:#111;color:#fff;font-weight:600}
  .cs-t td.l,.cs-t th.l{text-align:left}.cs-t tr.cs-tot td{font-weight:700;border-top:2px solid #111}.cs-t .cs-c td:first-child{color:#D52B1E;font-weight:600}
  .cs-b{font-weight:700;margin-top:6px;border-left:4px solid #D52B1E;padding-left:8px}.cs-ns{display:inline-block;font-size:11px;color:#8a6d00;background:#fff4c2;border-radius:8px;padding:0 6px;margin-left:4px}
  .cs-split{display:flex;flex-direction:column;align-items:flex-end;gap:.2rem;margin:.15rem 0 .35rem}.cs-split .cs-row{display:flex;align-items:center;justify-content:flex-end;gap:.35rem;margin:0}
  .cs-split .cs-lb{font-size:.72rem;color:#4A4A4A;white-space:nowrap}.cs-split input.cs-g{width:6.5rem}.cs-split input.bad{border-color:#D52B1E}
  input.cs-sum{background:#f4f4f4;font-weight:600}.cs-note{font-size:11.5px;color:#666;margin-top:4px}
  #cs-panel .cs-t{min-width:520px}
  @media (max-width:600px){.cs-box{padding:12px;max-height:92vh}.cs-t{font-size:12px}}`;
  document.head.appendChild(css);

  // ---------- data ----------
  async function pageAll(q) { const out = []; for (let from = 0; ; from += 1000) { const {data, error} = await q().range(from, from + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; }
  function load(force) {
    if (CS.loading && !force) return CS.loading;
    CS.loading = (async () => {
      const rows = await pageAll(() => A().sb.from('account_split').select('brand,account,sub_code,sub_name,kind,month_no,py,cy,pfy').order('account').order('brand').order('sub_code').order('month_no'));
      const by = new Map();
      for (const r of rows) {
        let a = by.get(r.account); if (!a) { a = new Map(); by.set(r.account, a); }
        let b = a.get(r.brand); if (!b) { b = new Map(); a.set(r.brand, b); }
        let c = b.get(r.sub_code); if (!c) { c = {code: r.sub_code, name: r.sub_name || '', kind: r.kind, m: {}}; b.set(r.sub_code, c); }
        c.m[r.month_no] = {py: Number(r.py) || 0, cy: Number(r.cy) || 0, pfy: Number(r.pfy) || 0};
      }
      // keep only brand lines that really have a colour account
      for (const [acc, a] of by) { for (const [br, b] of a) if (![...b.values()].some((c) => c.kind === 'colour')) a.delete(br); if (!a.size) by.delete(acc); }
      CS.data = by; schedule();
      return by;
    })().catch((e) => { console.warn('Main & colour accounts:', e); CS.loading = null; setTimeout(schedule, 5000); return null; });
    return CS.loading;
  }
  async function goalsFor(month, force) {
    if (CS.goals.has(month) && !force) return CS.goals.get(month);
    const p = (async () => {
      const rows = await pageAll(() => A().sb.from('client_account_goals').select('account,brand,part,goal').eq('month', month).order('account').order('brand').order('part'));
      const m = new Map(); rows.forEach((r) => m.set(r.account + '|' + r.brand + '|' + r.part, Number(r.goal))); return m;
    })().catch((e) => { console.warn('account goals', e); return new Map(); });
    CS.goals.set(month, p); return p;
  }
  const brandsOf = (acc) => { const a = CS.data && CS.data.get(acc); return a ? [...a.keys()].sort((x, y) => x.localeCompare(y)) : []; };
  const hasSplit = (acc, brand) => !!(CS.data && CS.data.get(acc) && CS.data.get(acc).get(brand));
  const rowOf = (acc, brand) => (A().S.rows || []).find((r) => r.account === acc && (!brand || r.brand === brand));
  function lines(acc, brand) {
    const b = CS.data.get(acc).get(brand), mo = curMo(), g = Number((rowOf(acc, brand) || {}).growth_req);
    const out = [...b.values()].sort((x, y) => ORDER[x.kind] - ORDER[y.kind] || x.code.localeCompare(y.code)).map((c) => {
      let py = 0, cy = 0, pfy = 0; for (const k in c.m) { py += c.m[k].py; cy += c.m[k].cy; pfy += c.m[k].pfy; }
      const t = c.m[mo] || {py: 0, cy: 0, pfy: 0};
      return {code: c.code, name: c.name, kind: c.kind, py: r2(py), cy: r2(cy), pfy: r2(pfy), mCy: r2(t.cy), mLy: r2(t.pfy),
        fyTarget: isFinite(g) ? r2(pfy * (1 + g)) : null, mTarget: isFinite(g) ? r2(t.pfy * (1 + g)) : null};
    });
    return {lines: out, growth: isFinite(g) ? g : null};
  }
  const sum = (arr, f) => r2(arr.reduce((s, x) => s + (x[f] == null ? 0 : x[f]), 0));

  // ---------- split table (popup and client dashboard) ----------
  async function splitHtml(acc) {
    const {esc} = A(), month = curKey(), goals = await goalsFor(month);
    let bg = new Map();
    try { const {data} = await A().sb.from('client_brand_goals').select('brand,goal').eq('account', acc).eq('month', month); (data || []).forEach((r) => bg.set(r.brand, Number(r.goal))); } catch (e) { /* goals are optional here */ }
    const mo = curMo();
    return brandsOf(acc).map((brand) => {
      const {lines: ls, growth} = lines(acc, brand);
      const gm = goals.get(acc + '|' + brand + '|main'), gc = goals.get(acc + '|' + brand + '|colour'), split = gm != null || gc != null;
      const goalOf = (k) => (k === 'main' ? gm : k === 'colour' ? gc : null);
      const firstOf = {}; ls.forEach((l, i) => { if (firstOf[l.kind] == null) firstOf[l.kind] = i; });
      const body = ls.map((l, i) => `<tr class="${l.kind === 'colour' ? 'cs-c' : ''}"><td class="l">${esc(KIND[l.kind])}<div class="mini">${esc(l.code || 'blank on the extract')}${l.name ? ' \u00b7 ' + esc(l.name) : ''}</div></td>
        <td>${R(l.mCy)}</td><td>${R(l.mLy)}</td><td>${R(l.mTarget)}</td><td>${split && firstOf[l.kind] === i ? R(goalOf(l.kind)) : '\u2013'}</td><td>${R(l.cy)}</td><td>${R(l.py)}</td><td>${R(l.pfy)}</td><td>${R(l.fyTarget)}</td></tr>`).join('');
      const tot = {mCy: sum(ls, 'mCy'), mLy: sum(ls, 'mLy'), cy: sum(ls, 'cy'), py: sum(ls, 'py'), pfy: sum(ls, 'pfy'), mT: growth == null ? null : sum(ls, 'mTarget'), fT: growth == null ? null : sum(ls, 'fyTarget')};
      const goalTot = split ? r2((gm || 0) + (gc || 0)) : bg.get(brand);
      return `<div class="cs-b">${esc(brand)}${!split && bg.has(brand) ? '<span class="cs-ns">Goal not split</span>' : ''}</div>
        <div class="cs-tw"><table class="cs-t"><thead><tr><th class="l">Account</th><th>${MON[mo - 1]} so far</th><th>${MON[mo - 1]} last year</th><th>${MON[mo - 1]} target</th><th>${MON[mo - 1]} goal</th><th>FY to date</th><th>Same period LY</th><th>Previous FY</th><th>FY target</th></tr></thead>
        <tbody>${body}<tr class="cs-tot"><td class="l">Client total</td><td>${R(tot.mCy)}</td><td>${R(tot.mLy)}</td><td>${R(tot.mT)}</td><td>${R(goalTot)}</td><td>${R(tot.cy)}</td><td>${R(tot.py)}</td><td>${R(tot.pfy)}</td><td>${R(tot.fT)}</td></tr></tbody></table></div>`;
    }).join('') + `<div class="cs-note">Figures excl. VAT, net of credits, to ${esc(asAt())}. Targets = last year \u00d7 (1 + brand growth %). \u201cNo customer code\u201d = extract lines without a CustomerCode. Brand and rep targets are not split.</div>`;
  }
  async function openPopup(acc) {
    const {esc} = A(), r = rowOf(acc) || {};
    const ov = document.createElement('div'); ov.className = 'cs-ov';
    ov.innerHTML = `<div class="cs-box" role="dialog" aria-label="Main and colour accounts"><button class="cs-close" aria-label="Close">\u00d7</button>
      <h3>${esc(r.client || acc)}</h3><div class="cs-sub">Head account ${esc(acc)} \u00b7 main and colour (C) accounts</div><div class="cs-in">Loading\u2026</div>
      <div class="tools"><button class="btn red cs-open">Open client dashboard</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.cs-close')) close(); });
    ov.querySelector('.cs-open').onclick = () => { close(); A().openClient(acc); };
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
    try { ov.querySelector('.cs-in').innerHTML = await splitHtml(acc); } catch (e) { ov.querySelector('.cs-in').textContent = 'Could not load the split: ' + e.message; }
  }
  document.addEventListener('click', (e) => {
    const c = e.target.closest && e.target.closest('.cs-chip'); if (!c) return;
    e.preventDefault(); e.stopPropagation(); openPopup(c.dataset.acc);
  }, true);

  // ---------- page scan ----------
  let timer = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(scan, 120); }
  function scan() {
    const app = A(); if (!app || !app.S || !app.S.me) return;
    if (CS.user !== app.S.me.email) { CS.user = app.S.me.email; CS.data = null; CS.loading = null; CS.goals.clear(); }
    if (!CS.data) { load(); return; }
    const {S, esc} = app;
    // tags on client rows
    document.querySelectorAll('tr[data-acc]:not([data-cs])').forEach((tr) => {
      tr.dataset.cs = '1'; if (!CS.data.has(tr.dataset.acc)) return;
      const td = tr.querySelector('td'); if (!td) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cs-chip'; b.dataset.acc = tr.dataset.acc;
      b.title = 'Show the main and colour accounts'; b.textContent = 'Main + Colour';
      const anchor = td.querySelector('b') || td.firstChild; if (anchor && anchor.nextSibling) td.insertBefore(b, anchor.nextSibling); else td.appendChild(b);
    });
    // client dashboard card
    const main = document.getElementById('main');
    if (main && S.tab === 'clients' && S.client && CS.data.has(S.client) && !document.getElementById('cs-panel')) {
      const card = document.createElement('div'); card.className = 'card'; card.id = 'cs-panel'; card.dataset.acc = S.client;
      card.innerHTML = '<h2>Main & colour accounts</h2><div class="cs-in">Loading\u2026</div>';
      const first = main.querySelector('.card'); if (first && first.nextSibling) main.insertBefore(card, first.nextSibling); else main.appendChild(card);
      splitHtml(S.client).then((h) => { const x = card.querySelector('.cs-in'); if (x) x.innerHTML = h; }).catch((e) => { card.querySelector('.cs-in').textContent = e.message; });
    }
    // goal boxes: Planning (input.pg, month S.pmonth) and client dashboard form (input.bgi, month from clientExtras)
    document.querySelectorAll('input.pg[data-acc][data-brand]:not([data-cs]), input.bgi[data-brand]:not([data-cs])').forEach((inp) => {
      inp.dataset.cs = '1';
      const acc = inp.classList.contains('pg') ? inp.dataset.acc : S.client, month = inp.classList.contains('pg') ? S.pmonth : (CS.cdMonth || curKey());
      if (!acc || !month || !hasSplit(acc, inp.dataset.brand)) return;
      addSplitBoxes(inp, acc, inp.dataset.brand, month);
    });
    // Data page: list of colour accounts found in the processed extract
    const res = S.proc && S.proc.res, pm = document.getElementById('pm');
    if (res && pm && CS.checked !== res && !document.getElementById('cs-check')) {
      CS.checked = res;
      const el = document.createElement('div'); el.id = 'cs-check'; el.className = 'msg';
      if (!res.accountSplit) el.textContent = res.accountSplitError ? 'Main & colour accounts could not be read (' + res.accountSplitError + '); the rest of the data is fine and the split keeps its last figures.' : 'Main & colour accounts: this extract has no CustomerCode column, so the main/colour split will not be updated.';
      else {
        const ca = res.colourAccounts || [], heads = new Set(ca.map((c) => c.account));
        el.innerHTML = `<b>Main & colour accounts:</b> ${ca.length} colour (C) account line${ca.length === 1 ? '' : 's'} found under ${heads.size} head account${heads.size === 1 ? '' : 's'}; they are published with the data.` +
          (ca.length ? `<details><summary>Show the list</summary><div class="cs-tw"><table class="cs-t"><thead><tr><th class="l">Client (head account)</th><th class="l">Brand</th><th class="l">Colour code</th><th class="l">Colour account name</th></tr></thead><tbody>${ca.slice().sort((x, y) => x.client.localeCompare(y.client) || x.brand.localeCompare(y.brand)).map((c) => `<tr><td class="l">${esc(c.client)} (${esc(c.account)})</td><td class="l">${esc(c.brand)}</td><td class="l">${esc(c.code)}</td><td class="l">${esc(c.name)}</td></tr>`).join('')}</tbody></table></div></details>` : '');
      }
      pm.before(el);
    }
  }
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true});
  setInterval(() => { if (!CS.data && A() && A().S && A().S.me) scan(); }, 700);

  // ---------- Main / Colour goal boxes ----------
  async function addSplitBoxes(inp, acc, brand, month) {
    const box = document.createElement('div'); box.className = 'cs-split';
    box.dataset.acc = acc; box.dataset.brand = brand; box.dataset.month = month;
    box.innerHTML = `<label class="cs-row"><span class="cs-lb">Main account</span><input type="text" inputmode="decimal" class="tin cs-g" data-part="main" placeholder="\u2013" aria-label="${A().esc(brand)} main account goal"></label>
      <label class="cs-row"><span class="cs-lb">Colour account</span><input type="text" inputmode="decimal" class="tin cs-g" data-part="colour" placeholder="\u2013" aria-label="${A().esc(brand)} colour account goal"></label>`;
    (inp.closest('label') || inp).after(box); BOX.set(box, inp);
    const w = inp.offsetWidth; if (w) box.querySelectorAll('input.cs-g').forEach((x) => { x.style.width = w + 'px'; });
    const gs = await goalsFor(month);
    const gm = gs.get(acc + '|' + brand + '|main'), gc = gs.get(acc + '|' + brand + '|colour');
    const [im, ic] = box.querySelectorAll('input.cs-g');
    im.value = gm == null ? '' : gm; ic.value = gc == null ? '' : gc; im.dataset.old = im.value; ic.dataset.old = ic.value;
    if (inp.disabled) { im.disabled = ic.disabled = true; }
    if (gm != null || gc != null) { inp.readOnly = true; inp.classList.add('cs-sum'); inp.title = 'Main + Colour'; }
    else if (inp.value.trim()) { const t = document.createElement('div'); t.className = 'cs-row'; t.innerHTML = '<span class="cs-ns" title="Goal entered before the main/colour split. Enter the Main and Colour goals to split it.">Not split \u2013 enter Main and Colour</span>'; box.appendChild(t); }
  }
  document.addEventListener('input', (e) => {
    const i = e.target.closest && e.target.closest('input.cs-g'); if (!i) return;
    const box = i.closest('.cs-split'), inp = BOX.get(box); if (!inp) return;
    const vals = [...box.querySelectorAll('input.cs-g')].map((x) => num(x.value));
    vals.forEach((v, k) => box.querySelectorAll('input.cs-g')[k].classList.toggle('bad', Number.isNaN(v) || v < 0));
    if (vals.some((v) => Number.isNaN(v))) return;
    const ns = box.querySelector('.cs-ns'); if (ns) ns.closest('.cs-row').remove();
    if (vals.every((v) => v == null)) { inp.readOnly = false; inp.classList.remove('cs-sum'); inp.title = ''; inp.value = inp.dataset.old || ''; }
    else { inp.readOnly = true; inp.classList.add('cs-sum'); inp.title = 'Main + Colour'; inp.value = String(r2((vals[0] || 0) + (vals[1] || 0))); }
    inp.dispatchEvent(new Event('input', {bubbles: true}));
  });
  // save the split together with the existing Save buttons (Planning: #psave, client dashboard: #bgs)
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('#psave, #bgs'); if (!b || b.disabled) return;
    const scope = b.id === 'psave' ? document.getElementById('main') : (b.closest('.bgform') || document.getElementById('main'));
    if (!scope) return;
    const boxes = [...scope.querySelectorAll('.cs-split')]; if (!boxes.length) return;
    let bad = false; const ups = [], dels = [], {S} = A();
    for (const box of boxes) for (const i of box.querySelectorAll('input.cs-g')) {
      const v = num(i.value), old = num(i.dataset.old);
      if (Number.isNaN(v) || (v != null && v < 0)) { bad = true; i.classList.add('bad'); continue; }
      if (v === old || (v != null && old != null && Math.abs(v - old) < 0.005)) continue;
      const k = {account: box.dataset.acc, month: box.dataset.month, brand: box.dataset.brand, part: i.dataset.part};
      if (v == null) dels.push(k); else ups.push({...k, goal: r2(v), updated_by: S.me.email, updated_at: new Date().toISOString()});
    }
    const say = (t, err) => { let m = document.getElementById('cs-msg'); if (!m) { m = document.createElement('div'); m.id = 'cs-msg'; b.after(m); } m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };
    if (bad) { e.preventDefault(); e.stopImmediatePropagation(); say('Enter Main and Colour goals as rand amounts, e.g. 25000.', true); return; }
    if (!ups.length && !dels.length) return;
    const {sb} = A(), errs = [];
    if (ups.length) { const r = await sb.from('client_account_goals').upsert(ups); if (r.error) errs.push(r.error.message); }
    for (const d of dels) { const r = await sb.from('client_account_goals').delete().match(d); if (r.error) errs.push(r.error.message); }
    const months = new Set(ups.concat(dels).map((x) => x.month)); months.forEach((m) => CS.goals.delete(m));
    if (errs.length) say('Main/Colour goals not saved: ' + errs[0], true);
    else { say(`Main/Colour goals saved (${ups.length + dels.length} change${ups.length + dels.length === 1 ? '' : 's'}).`); boxes.forEach((box) => box.querySelectorAll('input.cs-g').forEach((i) => { i.dataset.old = i.value; })); }
  }, true);

  // remember the month of the client dashboard goal form
  (function hookExtras() {
    const P = window.TCPlan; if (!P || !P.clientExtras) return setTimeout(hookExtras, 200);
    if (P.clientExtras.csHooked) return;
    const orig = P.clientExtras;
    P.clientExtras = function (main, account, month) { CS.cdMonth = month; schedule(); return orig.apply(this, arguments); };
    P.clientExtras.csHooked = true;
    // Export to Excel: add a Main & colour accounts sheet
    const origX = P.exportSheets;
    P.exportSheets = async function (X, wb, rows, f) {
      const out = await origX.apply(this, arguments);
      try { await addSheet(X, wb, f || {}); } catch (err) { console.warn('Main & colour sheet', err); }
      return out;
    };
  })();
  async function addSheet(X, wb, f) {
    await load(); if (!CS.data || !CS.data.size) return;
    const {S} = A(), month = f.month || curKey(), goals = await goalsFor(month), mo = Number(String(month).slice(5, 7)) || curMo();
    const aoa = [['Main & colour accounts'], [`Head accounts with a separate colour (C) account. Figures excl. VAT, net of credits, by financial year to ${asAt()}; the From/To dates do not apply to this sheet. Goal month: ${month}.`], [],
      ['Client', 'Head account', 'Brand', 'Rep', 'Account', 'Customer code', 'Account name', 'Previous FY', 'FY target', 'Same period LY', 'FY to date', 'Growth %', `${MON[mo - 1]} last year`, `${MON[mo - 1]} target`, `${MON[mo - 1]} actual`, `${MON[mo - 1]} goal`]];
    const accs = [...CS.data.keys()].sort((a, b) => ((rowOf(a) || {}).client || a).localeCompare((rowOf(b) || {}).client || b));
    for (const acc of accs) for (const brand of brandsOf(acc)) {
      if (f.brand && f.brand !== brand) continue;
      const row = rowOf(acc, brand) || {};
      if (f.rep && row.rep_code !== f.rep && row.rep !== f.rep) continue;
      const g = Number(row.growth_req), b = CS.data.get(acc).get(brand);
      const gm = goals.get(acc + '|' + brand + '|main'), gc = goals.get(acc + '|' + brand + '|colour'), seen = {};
      [...b.values()].sort((x, y) => ORDER[x.kind] - ORDER[y.kind] || x.code.localeCompare(y.code)).forEach((c) => {
        let py = 0, cy = 0, pfy = 0; for (const k in c.m) { py += c.m[k].py; cy += c.m[k].cy; pfy += c.m[k].pfy; }
        const t = c.m[mo] || {py: 0, cy: 0, pfy: 0}, goal = seen[c.kind] ? null : (c.kind === 'main' ? gm : c.kind === 'colour' ? gc : null); seen[c.kind] = 1;
        aoa.push([row.client || acc, acc, brand, row.rep || '', KIND[c.kind], c.code || '(blank)', c.name || '', r2(pfy), isFinite(g) ? r2(pfy * (1 + g)) : null, r2(py), r2(cy), py ? r2((cy - py) / Math.abs(py)) : null,
          r2(t.pfy), isFinite(g) ? r2(t.pfy * (1 + g)) : null, r2(t.cy), goal == null ? (gm == null && gc == null && c.kind !== 'unalloc' && !seen.ns ? (seen.ns = 1, 'Not split') : null) : goal]);
      });
    }
    if (aoa.length <= 4) return;
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{wch: 34}, {wch: 12}, {wch: 16}, {wch: 18}, {wch: 16}, {wch: 14}, {wch: 30}].concat(Array(9).fill({wch: 13}));
    const red = {font: {bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '111111'}}};
    for (let c = 0; c < 16; c++) { const ref = X.utils.encode_cell({r: 3, c}); if (ws[ref]) ws[ref].s = red; }
    if (ws.A1) ws.A1.s = {font: {bold: true, sz: 14, color: {rgb: 'D52B1E'}}};
    for (let r = 4; r < aoa.length; r++) for (let c = 7; c < 16; c++) { const ref = X.utils.encode_cell({r, c}); if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = c === 11 ? '0.0%' : '#,##0.00'; }
    X.utils.book_append_sheet(wb, ws, 'Main & colour');
  }

  // ---------- reading the main / colour split from the extract (Data page) ----------
  // The standard extract processor is left unchanged. After it finishes, the same file is read once more for the
  // CustomerCode column; brand names, periods and client lines follow the processor's own rules.
  const DISPLAY = {
    'MOROCCANOIL': 'Moroccanoil', 'OLAPLEX': 'OLAPLEX', 'PAUL MITCHELL': 'Paul Mitchell', 'KEVIN MURPHY': 'Kevin Murphy',
    'JOICO': 'JOICO', 'GOLDWELL': 'Goldwell', 'BIOSENSE': 'Biosense', 'KMS': 'KMS', 'KERASILK': 'Kerasilk',
    'REF': 'REF Stockholm', 'EVO': 'evo', 'ITELY': 'It&ly Hair Fashion', 'IT\u2019S A 10': "It's a 10 Haircare",
    "IT'S A 10": "It's a 10 Haircare", 'DESIGN.ME': 'DESIGNME', 'L3VEL3': 'L3VEL3', 'NIISM': 'NISIM', 'VARIS': 'Varis',
    'SHARPLINES': 'Sharplines', 'GODDESS': 'Goddess Maintenance Company', 'GUINOT': 'Guinot', 'MATIS': 'Matis',
    'SCREAMING BEAUTY': 'Screaming Beauty', 'MILKSHAKE': 'milk_shake'
  };
  const colIndex = (letters) => { let n = 0; for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n - 1; };
  const unesc = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) =>
    e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" :
    e[1] === 'x' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10)));
  const EPOCH = Date.UTC(1899, 11, 30);
  const toYMD = (serial) => { const d = new Date(EPOCH + serial * 864e5); return {y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate()}; };
  const toSerial = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5);
  const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  async function zipFiles(source, fflate, want) {
    const out = {}, uz = new fflate.Unzip(); uz.register(fflate.UnzipInflate);
    uz.onfile = (f) => {
      if (!want(f.name)) return;
      const parts = [];
      f.ondata = (err, dat, final) => {
        if (err) throw err; parts.push(dat);
        if (final) { let len = 0; for (const p of parts) len += p.length; const all = new Uint8Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } out[f.name] = all; }
      };
      f.start();
    };
    for await (const chunk of source()) uz.push(chunk);
    uz.push(new Uint8Array(0), true);
    return out;
  }
  async function zipStream(source, name, fflate, onText) {
    const uz = new fflate.Unzip(); uz.register(fflate.UnzipInflate);
    const dec = new TextDecoder('utf-8'); let err = null;
    uz.onfile = (f) => {
      if (f.name !== name) return;
      f.ondata = (e, dat, final) => { if (e) { err = e; return; } try { onText(dec.decode(dat, {stream: !final}), final); } catch (x) { err = x; } };
      f.start();
    };
    for await (const chunk of source()) { uz.push(chunk); if (err) throw err; }
    uz.push(new Uint8Array(0), true);
    if (err) throw err;
  }
  function sharedStrings(xml) {
    const out = [], siRe = /<si>([\s\S]*?)<\/si>/g, tRe = /<t(?:\s[^>]*)?>([^<]*)<\/t>/g; let m;
    while ((m = siRe.exec(xml))) { let s = '', t; tRe.lastIndex = 0; while ((t = tRe.exec(m[1]))) s += t[1]; out.push(unesc(s)); }
    return out;
  }
  function sheetOne(workbookXml, relsXml) {
    const sh = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbookXml); if (!sh) throw new Error('No worksheet found in the extract.');
    const relRe = /<Relationship\b([^>]*)\/?>/g; let m;
    while ((m = relRe.exec(relsXml))) {
      const id = /\bId="([^"]+)"/.exec(m[1]), tg = /\bTarget="([^"]+)"/.exec(m[1]);
      if (id && tg && id[1] === sh[1]) { const t = tg[1].replace(/^\//, ''); return t.startsWith('xl/') ? t : 'xl/' + t; }
    }
    throw new Error('Could not locate the first worksheet.');
  }
  async function readSplit(opts, res) {
    const {source, cheat, fflate, progress = () => {}} = opts;
    progress('Reading main & colour accounts', 0.92);
    const small = await zipFiles(source, fflate, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml');
    const td = new TextDecoder('utf-8');
    const sheetPath = sheetOne(td.decode(small['xl/workbook.xml']), td.decode(small['xl/_rels/workbook.xml.rels'] || new Uint8Array()));
    const sst = small['xl/sharedStrings.xml'] ? sharedStrings(td.decode(small['xl/sharedStrings.xml'])) : [];
    let cap = 1 << 20, n = 0;
    let aB = new Int16Array(cap), aA = new Int32Array(cap), aS = new Int32Array(cap), aD = new Int32Array(cap), aV = new Float64Array(cap);
    const grow = () => { cap *= 2; const g = (T, o) => { const x = new T(cap); x.set(o); return x; }; aB = g(Int16Array, aB); aA = g(Int32Array, aA); aS = g(Int32Array, aS); aD = g(Int32Array, aD); aV = g(Float64Array, aV); };
    const brands = [], bIdx = new Map(), accs = [], aIdx = new Map(), accName = [], subs = [], sIdx = new Map(), subName = [];
    let header = null, col = null, maxDay = -1, noCode = false;
    const cellRe = /<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, vRe = /<v>([^<]*)<\/v>/, isRe = /<t(?:\s[^>]*)?>([^<]*)<\/t>/;
    const valOf = (attrs, inner) => {
      if (inner == null) return '';
      const t = / t="(\w+)"/.exec(attrs), type = t ? t[1] : 'n';
      if (type === 'inlineStr') { const m = isRe.exec(inner); return m ? unesc(m[1]) : ''; }
      const m = vRe.exec(inner); if (!m) return '';
      if (type === 's') return sst[Number(m[1])] ?? '';
      if (type === 'str') return unesc(m[1]);
      return m[1];
    };
    const STOP = {};
    const handleRow = (rowXml) => {
      const vals = {}; cellRe.lastIndex = 0; let m;
      while ((m = cellRe.exec(rowXml))) { const ci = colIndex(m[1]); if (header === null || col.wanted.has(ci)) vals[ci] = valOf(m[2], m[3]); }
      if (header === null) {
        header = vals; const by = {}; for (const k in vals) by[String(vals[k]).trim()] = Number(k);
        if (!('CustomerCode' in by)) { noCode = true; throw STOP; }
        col = {acc: by.MainAccount, name: by.MainAccountName, day: by.TxDate, grp: by.ItemGroup, val: by.ActualValue, cc: by.CustomerCode, cn: by.CustomerName};
        col.wanted = new Set([col.acc, col.name, col.day, col.grp, col.val, col.cc].concat(col.cn != null ? [col.cn] : []));
        return;
      }
      const day = Math.floor(Number(vals[col.day])); if (!isFinite(day) || day <= 0) return;
      if (day > maxDay) maxDay = day;
      const cb = cheat.brandList[String(vals[col.grp] ?? '').trim()]; if (!cb) return;
      const acc = String(vals[col.acc] ?? '').trim(); if (!acc) return;
      let bi = bIdx.get(cb); if (bi === undefined) { bi = brands.length; brands.push(cb); bIdx.set(cb, bi); }
      let ai = aIdx.get(acc); if (ai === undefined) { ai = accs.length; accs.push(acc); aIdx.set(acc, ai); accName.push(String(vals[col.name] ?? '').trim()); } else if (!accName[ai]) accName[ai] = String(vals[col.name] ?? '').trim();
      let si = -1; const sc = String(vals[col.cc] ?? '').trim();
      if (sc) { si = sIdx.get(sc); if (si === undefined) { si = subs.length; subs.push(sc); sIdx.set(sc, si); subName.push(col.cn != null ? String(vals[col.cn] ?? '').trim() : ''); } }
      if (n >= cap) grow();
      aB[n] = bi; aA[n] = ai; aS[n] = si; aD[n] = day; aV[n] = Number(vals[col.val]) || 0; n++;
    };
    let buf = '';
    try {
      await zipStream(source, sheetPath, fflate, (text, final) => {
        buf += text; const end = buf.lastIndexOf('</row>'); if (end < 0 && !final) return;
        const upto = end < 0 ? buf.length : end + 6, chunk = buf.slice(0, upto); buf = buf.slice(upto);
        let s = 0;
        while (true) {
          const a = chunk.indexOf('<row', s); if (a < 0) break;
          const gt = chunk.indexOf('>', a); if (chunk[gt - 1] === '/') { s = gt + 1; continue; }
          const b = chunk.indexOf('</row>', gt); if (b < 0) break;
          handleRow(chunk.slice(gt + 1, b)); s = b + 6;
        }
      });
    } catch (e) { if (e !== STOP) throw e; }
    if (noCode || maxDay < 0) { res.accountSplit = null; res.colourAccounts = null; return; }
    // periods, exactly as the processor sets them
    const last = toYMD(maxDay), fyY = last.m >= 3 ? last.y : last.y - 1;
    const cyStart = toSerial(fyY, 3, 1), cyEnd = maxDay;
    const pyStart = toSerial(fyY - 1, 3, 1), pyEnd = toSerial(last.y - 1, last.m, Math.min(last.d, daysIn(last.y - 1, last.m)));
    const pfStart = pyStart, pfEnd = cyStart - 1;
    const shown = new Set((res.clients || []).map((c) => c.brand + '|' + c.account));
    const disp = (bi) => DISPLAY[brands[bi]] || brands[bi];
    const isC = (si, ai) => si >= 0 && /C$/i.test(subs[si]) && subs[si].toUpperCase() !== accs[ai].toUpperCase();
    const withC = new Set();
    for (let i = 0; i < n; i++) { const d = aD[i]; if (d < pyStart || d > cyEnd) continue; if (isC(aS[i], aA[i])) withC.add(aB[i] * 4194304 + aA[i]); }
    const sp = new Map(), cseen = new Map();
    for (let i = 0; i < n; i++) {
      const key = aB[i] * 4194304 + aA[i]; if (!withC.has(key)) continue;
      const brand = disp(aB[i]), account = accs[aA[i]]; if (!shown.has(brand + '|' + account)) continue;
      const d = aD[i], inPy = d >= pyStart && d <= pyEnd, inCy = d >= cyStart && d <= cyEnd, inPf = d >= pfStart && d <= pfEnd;
      if (!inPy && !inCy && !inPf) continue;
      const si = aS[i], mo = toYMD(d).m, code = si >= 0 ? subs[si] : '';
      const kind = si < 0 ? 'unalloc' : (isC(si, aA[i]) ? 'colour' : 'main');
      const k = key + '|' + code + '|' + mo;
      let r = sp.get(k);
      if (!r) { r = {brand, account, sub_code: code, sub_name: si >= 0 ? subName[si] : '', kind, month_no: mo, py: 0, cy: 0, pfy: 0}; sp.set(k, r); }
      if (inPy) r.py += aV[i]; if (inCy) r.cy += aV[i]; if (inPf) r.pfy += aV[i];
      if (kind === 'colour') { const ck = brand + '|' + code; if (!cseen.has(ck)) cseen.set(ck, {brand, account, client: accName[aA[i]], code, name: r.sub_name}); }
    }
    res.accountSplit = [...sp.values()].map((r) => ({...r, py: r2(r.py), cy: r2(r.cy), pfy: r2(r.pfy)})).filter((r) => r.py !== 0 || r.cy !== 0 || r.pfy !== 0);
    res.colourAccounts = [...cseen.values()];
    if (res.stats) { res.stats.accountSplitLines = res.accountSplit.length; res.stats.colourAccounts = res.colourAccounts.length; }
  }
  (function hookProcess() {
    const P = window.TCProcess; if (!P || !P.processExtract) return setTimeout(hookProcess, 200);
    if (P.processExtract.csHooked) return;
    const orig = P.processExtract;
    P.processExtract = async function (opts) {
      const res = await orig.apply(this, arguments);
      try { await readSplit(opts, res); } catch (e) { console.warn('Main & colour accounts:', e); res.accountSplit = null; res.colourAccounts = null; res.accountSplitError = e.message || String(e); }
      return res;
    };
    P.processExtract.csHooked = true;
  })();

  // ---------- publishing the split (admin, after Publish) ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#fpub'); if (!b || b.disabled) return;
    const {S} = A(); if (S.proc && S.proc.res && S.proc.res.accountSplit) { CS.pending = S.proc.res; waitForPublish(Date.now()); }
  }, true);
  function waitForPublish(t0) {
    const pm = document.getElementById('pm'), txt = pm ? pm.textContent : '';
    if (/^Published/.test(txt)) return publishSplit(CS.pending);
    if (/^Publish failed/.test(txt) || Date.now() - t0 > 15 * 60e3) { CS.pending = null; return; }
    setTimeout(() => waitForPublish(t0), 700);
  }
  async function publishSplit(res) {
    CS.pending = null;
    const say = (t, err) => { let el = document.getElementById('csmsg'); if (!el) { const pm = document.getElementById('pm'); if (!pm) return; el = document.createElement('div'); el.id = 'csmsg'; pm.after(el); } el.className = 'msg' + (err ? ' err' : ''); el.textContent = t; };
    const rows = res.accountSplit || [], size = 4000; let count = 0;
    for (let i = 0; i === 0 || i < rows.length; i += size) {
      say(`Publishing main & colour account figures (${Math.min(i + size, rows.length)} of ${rows.length})\u2026`);
      const r = await A().sb.rpc('replace_account_split', {p_rows: rows.slice(i, i + size), p_reset: i === 0});
      if (r.error) return say('Main & colour account figures not published: ' + r.error.message + '. Publish again to complete it.', true);
      count = r.data;
    }
    say(`Published ${count} main & colour account lines (${(res.colourAccounts || []).length} colour account lines).`);
    CS.data = null; CS.loading = null; load(true);
  }
  window.TCSplit = {CS, load, goalsFor, splitHtml, scan, readSplit};
})();
