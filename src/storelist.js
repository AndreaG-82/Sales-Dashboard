/* Twincare Sales Dashboard: 🏬 Store lists — upload many stores onto a multi-store main account (Dec 2026).
   Admins (Data & extract tab) and managers (Data & extract, or the Reps page when they don't have Data & extract) upload
   an Excel list: Main account | Store name | Address | Rep codes.
   1. "Download list" gives the template filled with the stores already saved (the ones you may change), so the usual way of
      working is: download, add or fix rows, upload.
   2. "Check file": every row is found on Google (edge function store-geocode: the shop itself via Places Text Search,
      else the address), then the database checks it without saving (store_upload, p_commit false). The preview shows
      New / Updated / No change / Error per row, with the address Google found, so wrong pins can be fixed before saving.
      Rows already saved with the same name and address are not looked up again.
   3. "Save": store_upload(p_commit true). Nothing is ever removed: stores not in the file stay. Rep codes given for a store
      replace that store's reps (managers: only their own brands' reps); empty = unchanged. An account that is not yet
      multi-store becomes one. Managers only for accounts that buy their brands.
   The booking "Which store?" box (stores.js) then lists each rep's own stores first. Uses window.TCApp, XLSX, TCStores.
   parseStoreList() is pure and runs in Node for testing. */
(function (root) {
  'use strict';
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const HEAD = {account: ['mainaccount', 'account', 'accountcode', 'mainaccountcode', 'customercode'], name: ['storename', 'store', 'branch', 'branchname'],
    address: ['address', 'storeaddress', 'location'], reps: ['repcodes', 'repcode', 'reps', 'rep']};

  // rows: first sheet as arrays. Returns {rows: [{row, account, name, address, reps: [] | null}], bad: [row numbers], tooMany}
  function parseStoreList(rows) {
    let hi = -1, col = null;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const h = (rows[i] || []).map(norm), c = {};
      for (const k of Object.keys(HEAD)) c[k] = h.findIndex((x) => HEAD[k].includes(x));
      if (c.account >= 0 && c.name >= 0) { hi = i; col = c; break; }
    }
    if (hi < 0) throw new Error('No heading row with "Main account" and "Store name" found. Use the template.');
    const out = [], bad = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [], v = (k) => (col[k] >= 0 ? String(r[col[k]] == null ? '' : r[col[k]]).trim() : '');
      const account = v('account').toUpperCase(), name = v('name').replace(/\s+/g, ' '), address = v('address').replace(/\s+/g, ' '), rp = v('reps');
      if (!account && !name && !address && !rp) continue;
      if (!account || !name) { bad.push(i + 1); continue; }
      const reps = rp ? [...new Set(rp.toUpperCase().split(/[\s,;/|]+/).filter(Boolean))] : null;
      out.push({row: i + 1, account, name: name.slice(0, 120), address: address.slice(0, 300), reps});
    }
    return {rows: out.slice(0, 2000), bad, tooMany: out.length > 2000};
  }
  const api = {parseStoreList};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCStoreList = api;

  // ---------------------------------------------------------------- browser only ----------------------------------------
  const A = () => window.TCApp;
  const K = {busy: false, plan: null};
  const mainOf = (acc) => String(acc || '').toUpperCase().split('-')[0].replace(/C$/, '');
  const canUse = () => { const r = A() && A().S && A().S.me && A().S.me.role; return r === 'admin' || r === 'manager'; };

  // the saved multi-store accounts and stores this person may work on (admins: all; managers: accounts on their dashboard)
  async function current() {
    const {S, sb} = A();
    const [g, a, s, l] = await Promise.all([sb.from('store_groups').select('code,name'), sb.from('store_group_accounts').select('account,group_code'),
      sb.from('store_locations').select('id,group_code,name,address,lat,lng').eq('active', true).order('name').limit(20000),
      sb.from('store_location_reps').select('store_id,rep_code').limit(20000)]);
    for (const x of [g, a, s]) if (x.error) throw x.error;
    const mine = new Set((S.rows || []).map((r) => mainOf(r.account)));
    const reps = new Map(); for (const r of (l.data || [])) { if (!reps.has(r.store_id)) reps.set(r.store_id, []); reps.get(r.store_id).push(r.rep_code); }
    const accOf = new Map(); for (const r of a.data || []) if (!accOf.has(r.group_code) || r.account === r.group_code) accOf.set(r.group_code, r.account);
    const groups = (g.data || []).map((x) => ({code: x.code, name: x.name, account: accOf.get(x.code) || x.code}))
      .filter((x) => S.me.role === 'admin' || mine.has(mainOf(x.account))).sort((p, q) => p.name.localeCompare(q.name));
    const gset = new Set(groups.map((x) => x.code));
    const stores = (s.data || []).filter((x) => gset.has(x.group_code)).map((x) => ({...x, reps: (reps.get(x.id) || []).sort()}));
    return {groups, stores};
  }

  // ---------- template / current list ----------
  async function download(box) {
    const {S} = A(), X = window.XLSX;
    let cur; try { cur = await current(); } catch (e) { return say(box, 'Could not load the saved stores: ' + e.message, true); }
    const acc = new Map(cur.groups.map((x) => [x.code, x.account]));
    const data = cur.stores.map((s) => [acc.get(s.group_code) || s.group_code, s.name, s.address || '', s.reps.join(', ')]);
    if (!data.length) data.push(['DISC01', 'Dis-Chem Canal Walk', 'Canal Walk Shopping Centre, Century City, Cape Town', 'MO30, JC35'], ['DISC01', 'Dis-Chem Menlyn', 'Menlyn Park Shopping Centre, Pretoria', 'MO20']);
    const ws = X.utils.aoa_to_sheet([['Main account', 'Store name', 'Address', 'Rep codes'], ...data]);
    ws['!cols'] = [{wch: 14}, {wch: 34}, {wch: 60}, {wch: 22}];
    ws['!freeze'] = {xSplit: 0, ySplit: 1};
    for (let c = 0; c < 4; c++) { const ref = X.utils.encode_cell({r: 0, c}); if (ws[ref]) ws[ref].s = {font: {bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '101820'}}}; }
    const how = X.utils.aoa_to_sheet([
      ['Store lists: how to fill this in'], [''],
      ['Main account', 'The Evolution main account code, e.g. DISC01 (Dis-Chem), SORB04 (Sorbet corporate stores). Codes with a rep (DISC01-MO30) work too.'],
      ['Store name', 'Write it the same way every time, e.g. "Dis-Chem Canal Walk". This is what reps pick when booking.'],
      ['Address', 'Mall or street and town. Google finds the store from the name and address to set its map pin for check-in.'],
      ['Rep codes', 'Optional. The rep code(s) that service this store, separated by commas (e.g. MO30, JC35). Reps then see their own stores first. Leave empty to keep the store’s current reps.'],
      [''], ['Uploading adds new stores and updates existing ones (matched by name, or by the same place). Stores not in the file are never removed.'],
      ['Managers can upload only for accounts that buy their brands, and only set their own brands’ reps.']]);
    how['!cols'] = [{wch: 16}, {wch: 120}];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Stores'); X.utils.book_append_sheet(wb, how, 'How to');
    X.writeFile(wb, `Store list ${S.me.role === 'admin' ? 'all accounts' : 'my accounts'} ${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function say(box, t, err) { const m = box.querySelector('#sl-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } }

  // ---------- check ----------
  async function check(box) {
    const {sb, esc} = A(), f = box.querySelector('#sl-file').files[0], pv = box.querySelector('#sl-pv');
    pv.innerHTML = ''; K.plan = null;
    if (!f) return say(box, 'Choose the file first.', true);
    let p;
    try {
      const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), {type: 'array'});
      const name = wb.SheetNames.find((n) => /store/i.test(n)) || wb.SheetNames[0];
      p = parseStoreList(window.XLSX.utils.sheet_to_json(wb.Sheets[name], {header: 1, defval: '', raw: false}));
    } catch (e) { return say(box, 'Could not read the file: ' + (e.message || e), true); }
    if (!p.rows.length) return say(box, 'No stores found in the file.', true);
    K.busy = true; draw(box);
    try {
      // rows already saved with the same name and address keep their pin (no Google look-up)
      const cur = await current().catch(() => ({groups: [], stores: []}));
      const accOfGroup = new Map(cur.groups.map((x) => [x.code, mainOf(x.account)]));
      const known = new Map(cur.stores.map((s) => [`${accOfGroup.get(s.group_code) || s.group_code}|${norm(s.name)}|${norm(s.address)}`, s]));
      const need = [];
      for (const r of p.rows) {
        const k = known.get(`${mainOf(r.account)}|${norm(r.name)}|${norm(r.address)}`);
        if (k) { r.lat = k.lat; r.lng = k.lng; r.found = k.address || ''; r.how = 'saved'; } else need.push(r);
      }
      for (let i = 0; i < need.length; i += 50) {
        say(box, `Finding the stores on Google… ${Math.min(i + 50, need.length)} of ${need.length}`);
        const part = need.slice(i, i + 50);
        const {data, error} = await sb.functions.invoke('store-geocode', {body: {rows: part.map((r) => ({row: r.row, name: r.name, address: r.address}))}});
        if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) { /* keep */ } throw new Error(m); }
        const by = new Map((data.results || []).map((x) => [x.row, x]));
        for (const r of part) { const x = by.get(r.row) || {}; r.lat = x.lat; r.lng = x.lng; r.found = x.formatted || ''; r.how = x.how || 'none'; }
      }
      say(box, 'Checking the list…');
      const {data, error} = await sb.rpc('store_upload', {p_rows: p.rows, p_commit: false});
      if (error) throw error;
      K.plan = {rows: p.rows, res: data, bad: p.bad, tooMany: p.tooMany, file: f.name};
      say(box, data.errors ? `Checked. ${data.errors} row${data.errors === 1 ? ' has' : 's have'} a problem and won’t be saved; fix them in the file and check again, or save the rest.` : 'Checked. Look over the list, then save.', !!data.errors);
    } catch (e) { say(box, 'Not checked: ' + (e.message || e), true); }
    K.busy = false; draw(box);
  }

  // ---------- save ----------
  async function save(box) {
    const {sb, cnt} = A(), pl = K.plan; if (!pl) return;
    const ok = pl.res.new + pl.res.updated;
    if (!ok) return say(box, 'Nothing new or changed to save.', true);
    if (!confirm(`Save ${ok} store${ok === 1 ? '' : 's'} (${pl.res.new} new, ${pl.res.updated} updated)?${pl.res.errors ? `\n\n${pl.res.errors} row(s) with a problem are left out.` : ''}\n\nNo saved store is removed.`)) return;
    K.busy = true; draw(box); say(box, 'Saving…');
    const {data, error} = await sb.rpc('store_upload', {p_rows: pl.rows, p_commit: true});
    K.busy = false;
    if (error) { draw(box); return say(box, 'Not saved: ' + error.message, true); }
    K.plan = null;
    if (window.TCStores) await window.TCStores.ready(true).catch(() => {});
    draw(box);
    box.querySelector('#sl-file').value = '';
    say(box, `Saved: ${cnt(data.new)} new store${data.new === 1 ? '' : 's'}, ${cnt(data.updated)} updated${data.errors ? `, ${cnt(data.errors)} row${data.errors === 1 ? '' : 's'} left out` : ''}. They show in “Which store?” straight away.`);
    summary(box);
  }

  // ---------- drawing ----------
  const LABEL = {new: ['New', 'sl-new'], updated: ['Updated', 'sl-upd'], unchanged: ['No change', 'sl-same'], error: ['Not saved', 'sl-err']};
  const HOW = {places: 'Google (store)', address: 'Google (address)', saved: 'Already saved', none: 'Not found'};
  function preview() {
    const {esc, cnt} = A(), pl = K.plan; if (!pl) return '';
    const byRow = new Map(pl.rows.map((r) => [String(r.row), r])), res = pl.res;
    const order = {error: 0, new: 1, updated: 2, unchanged: 3};
    const list = res.rows.slice().sort((a, b) => order[a.status] - order[b.status] || Number(a.row) - Number(b.row));
    const groupsNew = [...new Set(res.rows.filter((r) => r.new_group).map((r) => r.account))];
    return `<div class="sl-sum"><span class="sl-new">${cnt(res.new)} new</span><span class="sl-upd">${cnt(res.updated)} updated</span><span class="sl-same">${cnt(res.unchanged)} no change</span>${res.errors ? `<span class="sl-err">${cnt(res.errors)} with a problem</span>` : ''}</div>
      ${groupsNew.length ? `<p class="sl-warn">⚠ <b>${esc(groupsNew.join(', '))}</b> will become ${groupsNew.length === 1 ? 'a multi-store account' : 'multi-store accounts'}: every new visit for ${groupsNew.length === 1 ? 'it' : 'them'} will ask “Which store?”.</p>` : ''}
      ${pl.bad.length ? `<p class="sl-warn">Rows without a main account or store name were skipped: ${esc(pl.bad.join(', '))}.</p>` : ''}
      ${pl.tooMany ? '<p class="sl-warn">Only the first 2,000 stores were read. Upload the rest in a second file.</p>' : ''}
      <div class="scroll sl-scroll"><table class="t sl-t"><thead><tr><th>Row</th><th class="l">Store</th><th class="l">Google found</th><th class="l">Reps</th><th class="l">Result</th></tr></thead><tbody>
      ${list.map((x) => { const r = byRow.get(String(x.row)) || {}, [lab, cls] = LABEL[x.status] || ['', ''];
        return `<tr class="${x.status === 'error' ? 'sl-rowerr' : ''}"><td>${esc(x.row)}</td><td class="l"><b>${esc(x.name || r.name || '')}</b><div class="mini">${esc(x.account || r.account || '')}${r.address ? ' · ' + esc(r.address) : ''}</div></td>
          <td class="l">${r.lat != null ? `${esc(r.found || '')}<div class="mini">${esc(HOW[r.how] || '')}</div>` : `<span class="neg">${esc(HOW.none)}</span>`}</td>
          <td class="l">${esc((x.reps || []).join(', ')) || '<span class="mini">all reps</span>'}</td>
          <td class="l"><span class="sl-tag ${cls}">${lab}</span>${x.error ? `<div class="neg mini">${esc(x.error)}</div>` : ''}${(x.notes || []).length ? `<div class="mini">${(x.notes || []).map(esc).join('<br>')}</div>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>
      <div class="tools"><button type="button" class="btn red" id="sl-save" ${res.new + res.updated && !K.busy ? '' : 'disabled'}>Save ${cnt(res.new + res.updated)} store${res.new + res.updated === 1 ? '' : 's'}</button>
        <button type="button" class="btn ghost" id="sl-clear">Cancel</button></div>`;
  }
  function draw(box) {
    const busy = K.busy;
    box.querySelector('#sl-pv').innerHTML = preview();
    box.querySelectorAll('#sl-go,#sl-dl,#sl-file').forEach((b) => { b.disabled = busy; });
  }
  async function summary(box) {
    const {esc, cnt, sb, S} = A(), el = box.querySelector('#sl-cur'); if (!el) return;
    try {
      const cur = await current();
      const by = new Map(); for (const s of cur.stores) { if (!by.has(s.group_code)) by.set(s.group_code, {n: 0, r: 0}); const x = by.get(s.group_code); x.n++; if (s.reps.length) x.r++; }
      const {data: log} = await sb.from('store_upload_log').select('uploaded_by,uploaded_at,summary').order('uploaded_at', {ascending: false}).limit(3);
      el.innerHTML = `<div class="scroll"><table class="t sl-t"><thead><tr><th class="l">Multi-store account</th><th>Stores</th><th>Linked to reps</th></tr></thead><tbody>
        ${cur.groups.map((g) => { const x = by.get(g.code) || {n: 0, r: 0}; return `<tr><td class="l">${esc(g.name)} <span class="mini">${esc(g.account)}</span></td><td>${cnt(x.n)}</td><td>${cnt(x.r)}</td></tr>`; }).join('') || `<tr><td class="l" colspan="3">${S.me.role === 'admin' ? 'No multi-store accounts yet.' : 'None of your accounts is a multi-store account yet.'}</td></tr>`}
        </tbody></table></div>
        ${log && log.length ? `<p class="mini">Last uploads: ${log.map((l) => `${esc(new Date(l.uploaded_at).toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))} by ${esc(l.uploaded_by)} (${cnt(l.summary.new || 0)} new, ${cnt(l.summary.updated || 0)} updated)`).join(' · ')}</p>` : ''}`;
    } catch (e) { el.innerHTML = `<p class="msg err">Could not load the saved stores: ${esc(e.message)}</p>`; }
  }

  function build(anchor) {
    const box = document.createElement('section'); box.className = 'card'; box.id = 'sl-card';
    box.innerHTML = `<h2>🏬 Store lists</h2>
      <p class="note">Upload the stores of a multi-store account (Dis-Chem, Sorbet, Hair Clinic …) in one go, with the reps who service each store. Reps then pick from <b>their own stores</b> in “Which store?” when booking, and check-in uses each store’s Google map pin.</p>
      <ol class="sl-steps"><li><b>Download the list</b>: the template, filled with the stores already saved${A().S.me.role === 'admin' ? '' : ' for your accounts'}.</li>
        <li>Add or fix rows: <b>Main account</b> (e.g. DISC01), <b>Store name</b> (e.g. Dis-Chem Canal Walk), <b>Address</b>, <b>Rep codes</b> (e.g. MO30, JC35).</li>
        <li><b>Check file</b>: each store is found on Google and checked. Nothing is saved yet.</li><li><b>Save</b>. Saved stores that aren’t in the file are kept.</li></ol>
      <div class="form"><button type="button" class="btn ghost" id="sl-dl">⬇ Download list</button>
        <label>Store list (.xlsx)<input type="file" id="sl-file" accept=".xlsx,.xls,.csv"></label><button type="button" class="btn" id="sl-go">Check file</button></div>
      <div class="msg" id="sl-msg" aria-live="polite"></div><div id="sl-pv"></div>
      <h3 class="h3">Saved now</h3><div id="sl-cur"><div class="tc-loading">Loading…</div></div>`;
    anchor.after(box);
    box.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t || K.busy) return;
      if (t.id === 'sl-dl') download(box);
      else if (t.id === 'sl-go') check(box);
      else if (t.id === 'sl-save') save(box);
      else if (t.id === 'sl-clear') { K.plan = null; draw(box); say(box, ''); }
    });
    if (K.plan) draw(box);
    summary(box);
  }

  function mount() {
    if (!window.TCApp || !A().S || !A().S.me || !canUse() || document.getElementById('sl-card')) return;
    const {S} = A();
    const hasData = !!document.querySelector('[data-tab="data"]');
    const here = S.tab === 'data' || (S.tab === 'norep' && S.me.role === 'manager' && !hasData);
    if (!here) return;
    const cards = document.querySelectorAll('#main section.card'); if (!cards.length) return;
    build(S.tab === 'data' ? (document.getElementById('t15-admin') || document.getElementById('dm-card') || cards[0]) : cards[cards.length - 1]);
  }

  const css = document.createElement('style');
  css.textContent = [
    '#sl-card .sl-steps{margin:.3rem 0 .8rem;padding-left:1.2rem;font-size:.9rem;line-height:1.5}',
    '#sl-card .form{display:flex;flex-wrap:wrap;gap:.6rem;align-items:flex-end}#sl-card .form label{display:flex;flex-direction:column;gap:.2rem;font-size:.85rem;font-weight:700}',
    '#sl-card .form .btn{min-height:40px}',
    '.sl-sum{display:flex;flex-wrap:wrap;gap:.4rem;margin:.6rem 0}.sl-sum span,.sl-tag{display:inline-block;padding:.2rem .55rem;border-radius:2px;font-size:.8rem;font-weight:700}',
    '.sl-new{background:#eaf6ec;color:#1f5c2e}.sl-upd{background:#FFF4E0;color:#7a4b00}.sl-same{background:#F0EEE9;color:#4A4A4A}.sl-err{background:#fdecea;color:#a1150e}',
    '.sl-warn{border-left:4px solid var(--red,#F9423A);background:#fff;padding:.5rem .7rem;margin:.5rem 0;font-size:.88rem}',
    '.sl-scroll{max-height:60vh;overflow:auto}.sl-t td,.sl-t th{text-align:center;vertical-align:top}.sl-t td.l,.sl-t th.l{text-align:left}.sl-rowerr td{background:#fff8f7}',
    '#sl-card .tools{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem}#sl-card .tools .btn{min-height:40px}',
    '@media (max-width:600px){#sl-card .form{flex-direction:column;align-items:stretch}#sl-card .tools .btn{flex:1}}',
  ].join('\n');
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => { if (tick) return; tick = setTimeout(() => { tick = null; try { mount(); } catch (e) { console.warn('Store lists:', e); } }, 90); })
    .observe(document.getElementById('app'), {childList: true, subtree: true});
})(typeof globalThis !== 'undefined' ? globalThis : this);
