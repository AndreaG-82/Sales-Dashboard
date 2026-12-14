/* Twincare Sales Dashboard: Top 15 products and the client email, both on the client dashboard (no new page).
   1. "Top 15 products · last 90 days" card: for each brand of the client that has a Top 15 list, the brand's Top 15
      products (in rank order; Paul Mitchell's AWG and Tea Tree lists shown separately) against the client's purchases in
      the last 90 days of product data, in three 30-day periods ending on the latest product-data date (rolling).
      ✓ + quantity = bought in that period; ✗ = not bought; grey = the product code does not appear anywhere in the brand's
      sales data (check the code), so it is not counted as an opportunity. Brands without product detail in the extract
      say so instead of showing a grid of crosses. Data: client_top15 (same access rule as the client dashboard).
   2. "Email client" button: a formal Twincare email to the client, choosing any of: annual target vs achievement,
      this year vs last year by month, Top 15 purchased vs opportunities; one brand per email; optional contact name and
      personal note. Preview first, then send. The client's address is typed each time. Sent by the edge function
      client-email from the dashboard mailbox with the user on CC and as reply-to; every send is logged (client_email_log)
      and the last sends show in the dialog. The same button is in the call report (opened by clicking a visit on the
      Call cycle, Planning, My month or a client page), so the email can be sent during the meeting, before the report is
      saved and closed; it opens on top of the report with the visit's client and brand chosen. Not shown for prospects.
   3. Admin, Data & extract tab: upload a new Top 15 list (columns Brand, Sub Brand, Item Code, Description, Rank).
      Every product is kept (some brands have more than 15) and shown in rank order (numbered ranks, then labels like SP).
      Brand names are matched to the dashboard's brands ignoring case and spaces; the upload replaces the whole list.
   Uses window.TCApp and window.XLSX. parseTop15() is pure and runs in Node for testing. */
(function (root) {
  'use strict';
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

  // rows: first sheet as arrays; brands: dashboard brand names. Returns {rows, perBrand, unknownBrands, dupes, bad}
  function parseTop15(rows, brands) {
    let hi = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const h = (rows[i] || []).map(norm);
      if (h.includes('brand') && h.includes('itemcode')) { hi = i; break; }
    }
    if (hi < 0) throw new Error('No heading row with "Brand" and "Item Code" found.');
    const h = rows[hi].map(norm), col = (n) => h.indexOf(n);
    const cB = col('brand'), cS = col('subbrand'), cC = col('itemcode'), cD = col('description'), cR = col('rank');
    if (cD < 0 || cR < 0) throw new Error('The file needs Description and Rank columns.');
    const byNorm = new Map(brands.map((b) => [norm(b), b]));
    const out = [], seen = new Set(), dupes = [], unknown = new Set(), bad = [], count = new Map();
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const rb = String(r[cB] ?? '').trim(), code = String(r[cC] ?? '').trim(), desc = String(r[cD] ?? '').trim();
      if (!rb && !code && !desc) continue;
      if (!rb || !code || !desc) { bad.push(i + 1); continue; }
      const brand = byNorm.get(norm(rb));
      if (!brand) { unknown.add(rb); continue; }
      const sub = cS >= 0 && String(r[cS] ?? '').trim() ? String(r[cS]).trim() : null;
      const k = brand + '|' + code;
      if (seen.has(k)) { dupes.push(`${brand} ${code}`); continue; }
      seen.add(k);
      out.push({brand, sub_brand: sub, item_code: code, description: desc, rank_label: String(r[cR] ?? '').trim(), row: i});
    }
    // every product is kept (a brand can have more than 15), ordered by rank within brand and sub-brand:
    // numbered ranks first (1, 2, 3 …), then labels such as SP, each keeping the file's order on a tie
    const num = (x) => (/^\d+(\.\d+)?$/.test(x.rank_label) ? Number(x.rank_label) : Infinity);
    out.sort((a, b) => a.brand.localeCompare(b.brand) || String(a.sub_brand || '').localeCompare(String(b.sub_brand || '')) || num(a) - num(b) || a.row - b.row);
    for (const x of out) {
      const ck = x.brand + '|' + (x.sub_brand || ''); count.set(ck, (count.get(ck) || 0) + 1);
      x.sort = count.get(ck); if (!x.rank_label) x.rank_label = String(x.sort); delete x.row;
    }
    const perBrand = new Map(); for (const x of out) perBrand.set(x.brand, (perBrand.get(x.brand) || 0) + 1);
    return {rows: out, perBrand: [...perBrand].sort((a, b) => a[0].localeCompare(b[0])), unknownBrands: [...unknown], dupes, bad};
  }
  const api = {parseTop15};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCTop15 = api;

  // ---------------------------------------------------------------- browser only ----------------------------------------
  const A = () => window.TCApp;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dm = (s) => { const [, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
  const dmy = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
  const T = {brands: null, cache: new Map(), pick: new Map()};

  async function listBrands() {
    if (T.brands) return T.brands;
    const {data, error} = await A().sb.from('top15_products').select('brand').order('brand').limit(5000);
    if (error) throw error;
    T.brands = new Set((data || []).map((x) => x.brand));
    return T.brands;
  }
  async function load(account, brand) {
    const k = account + '|' + brand;
    if (T.cache.has(k)) return T.cache.get(k);
    const {data, error} = await A().sb.rpc('client_top15', {p_account: account, p_brand: brand});
    if (error) throw error;
    T.cache.set(k, data);
    return data;
  }

  // ---------- 1. Top 15 card ----------
  function gridHtml(d, brand) {
    const {esc, cnt} = A();
    if (!d.has_data) return `<p class="note t15-wait"><b>No product detail for ${esc(brand)} yet.</b> The sales extract does not include ${esc(brand)} products, so purchases can’t be checked against the Top 15 list.</p>`;
    const b = d.blocks, known = d.items.filter((i) => i.known), bought = known.filter((i) => i.q1 + i.q2 + i.q3 > 0), unknown = d.items.length - known.length;
    const cell = (q, k) => (!k ? '<td class="t15-na" title="Code not in the sales data">·</td>' : Number(q) > 0 ? `<td class="t15-y" title="Bought ${cnt(q)}">✓ ${cnt(q)}</td>` : '<td class="t15-n" title="Not bought">✗</td>');
    let sub, rows = '';
    const hasSub = d.items.some((i) => i.sub);
    for (const i of d.items) {
      if (hasSub && i.sub !== sub) { sub = i.sub; rows += `<tr class="t15-sub"><td class="l" colspan="6">${esc(sub || brand)}</td></tr>`; }
      const any = i.q1 + i.q2 + i.q3 > 0;
      rows += `<tr class="${!i.known ? 't15-unk' : any ? '' : 't15-opp'}"><td>${esc(i.rank)}</td><td class="l">${esc(i.desc)}<div class="mini">${esc(i.code)}${!i.known ? ' · <b>code not found in the sales data</b>' : ''}</div></td>${cell(i.q1, i.known)}${cell(i.q2, i.known)}${cell(i.q3, i.known)}<td class="l">${!i.known ? '<span class="sub">Check code</span>' : any ? '<b class="t15-ok">Bought</b>' : '<b class="neg">Opportunity</b>'}</td></tr>`;
    }
    return `<p class="t15-sum"><b>${bought.length} of ${known.length}</b> bought in the last 90 days · <b class="${known.length - bought.length ? 'neg' : ''}">${known.length - bought.length} opportunit${known.length - bought.length === 1 ? 'y' : 'ies'}</b>${unknown ? ` · <span class="sub">${unknown} code${unknown === 1 ? '' : 's'} not found in the sales data (not counted)</span>` : ''}</p>
      <div class="scroll"><table class="t t15-t"><thead><tr><th>#</th><th class="l">Product</th><th>${esc(dm(b[0].from))}–${esc(dm(b[0].to))}</th><th>${esc(dm(b[1].from))}–${esc(dm(b[1].to))}</th><th>${esc(dm(b[2].from))}–${esc(dm(b[2].to))}</th><th class="l">Last 90 days</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">Rolling 90 days: ${esc(dmy(b[0].from))} to ${esc(dmy(b[2].to))}, the latest product data, in three 30-day periods. ✓ = bought, with the quantity (net of returns); ✗ = not bought.</p>`;
  }
  async function card() {
    const {S, esc} = A();
    if (S.tab !== 'clients' || !S.client) return;
    const head = document.querySelector('#main .cl-head'); if (!head) return;
    addEmailButton(head);
    if (document.getElementById('t15-card')) return;
    const anchor = document.getElementById('cl-ly') || head;
    const box = document.createElement('section'); box.className = 'card'; box.id = 't15-card';
    box.innerHTML = '<h2>Top 15 products · last 90 days</h2><div class="tc-loading">Checking the Top 15 list…</div>';
    anchor.after(box);
    const account = S.client;
    let list;
    try { list = await listBrands(); } catch (e) { box.innerHTML = `<h2>Top 15 products · last 90 days</h2><p class="msg err">Top 15 list unavailable: ${esc(e.message)}</p>`; return; }
    const mine = [...new Set(S.rows.filter((r) => r.account === account).map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const have = mine.filter((b) => list.has(b)), none = mine.filter((b) => !list.has(b));
    if (!have.length) { box.innerHTML = `<h2>Top 15 products · last 90 days</h2><p class="note">There is no Top 15 list for ${esc(none.join(', ') || 'this client’s brands')} yet.</p>`; return; }
    let brand = T.pick.get(account);
    if (S.f.brand && have.includes(S.f.brand)) brand = S.f.brand;
    if (!brand || !have.includes(brand)) { // default: the client's biggest brand this year
      const cy = (x) => S.rows.filter((r) => r.account === account && r.brand === x).reduce((t, r) => t + (Number(r.cy) || 0), 0);
      brand = have.slice().sort((x, y) => cy(y) - cy(x) || x.localeCompare(y))[0];
    }
    T.pick.set(account, brand);
    const draw = async () => {
      if (!document.body.contains(box)) return;
      box.innerHTML = `<h2>Top 15 products · last 90 days</h2>
        ${have.length > 1 ? `<div class="chips" role="group" aria-label="Top 15 brand">${have.map((b) => `<button type="button" data-t15="${esc(b)}" class="${b === brand ? 'on' : ''}">${esc(b)}</button>`).join('')}</div>` : ''}
        <div id="t15-body"><div class="tc-loading">Loading ${esc(brand)}…</div></div>
        ${none.length ? `<p class="note">No Top 15 list yet for: ${esc(none.join(', '))}.</p>` : ''}`;
      box.querySelectorAll('[data-t15]').forEach((b) => b.onclick = () => { brand = b.dataset.t15; T.pick.set(account, brand); draw(); });
      try {
        const d = await load(account, brand);
        const el = document.getElementById('t15-body'); if (el && S.client === account) el.innerHTML = gridHtml(d, brand);
      } catch (e) { const el = document.getElementById('t15-body'); if (el) el.innerHTML = `<p class="msg err">Could not load: ${esc(e.message)}</p>`; }
    };
    draw();
  }

  // ---------- 2. client email ----------
  function addEmailButton(head) {
    if (head.querySelector('#ce-open')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn red'; b.id = 'ce-open'; b.textContent = '✉ Email client';
    b.title = 'Send this client a formal Twincare email with their figures';
    b.onclick = () => openDialog();
    const wrap = document.createElement('div'); wrap.className = 'ce-wrap'; wrap.append(b);
    head.append(wrap);
  }
  async function call(body) {
    const {data, error} = await A().sb.functions.invoke('client-email', {body});
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the generic message */ }
      throw new Error(msg);
    }
    return data;
  }
  const REPORTS = [['annual', 'Annual target vs achievement'], ['monthly', 'This year vs last year by month'], ['top15', 'Top 15 products: purchased vs opportunities']];
  let dlg = null, lastFocus = null;
  function closeDialog() { if (dlg) { dlg.remove(); dlg = null; document.body.classList.remove('ce-lock'); if (lastFocus) lastFocus.focus(); } }
  async function openDialog(opt) {
    const {S, esc} = A(), account = (opt && opt.account) || S.client; if (!account) return;
    const lines = S.rows.filter((r) => r.account === account);
    if (!lines.length) { alert('This client’s figures aren’t on your dashboard, so an email can’t be sent from here.'); return; }
    const client = lines[0] ? lines[0].client : account;
    const brands = [...new Set(lines.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const brand0 = opt && opt.brand && brands.includes(opt.brand) ? opt.brand : S.f.brand && brands.includes(S.f.brand) ? S.f.brand : (T.pick.get(account) && brands.includes(T.pick.get(account)) ? T.pick.get(account) : brands[0]);
    lastFocus = document.activeElement;
    dlg = document.createElement('div'); dlg.className = 'ce-back';
    dlg.innerHTML = `<div class="ce-dlg" role="dialog" aria-modal="true" aria-labelledby="ce-h">
      <div class="ce-top"><h2 id="ce-h">Email ${esc(client)}</h2><button type="button" class="ce-x" aria-label="Close">×</button></div>
      <p class="note">A formal Twincare email with this client’s figures. It comes from the dashboard mailbox; you are copied and replies come to you.</p>
      <div class="ce-form">
        <label>Client email address<input type="email" id="ce-to" autocomplete="off" placeholder="name@salon.co.za" required><span class="mini">Several? Separate with a comma (up to 5).</span></label>
        <label>Contact name (optional)<input type="text" id="ce-name" maxlength="80" placeholder="e.g. Ms Botha"><span class="mini">Used in “Dear …”. Left empty, the client’s name is used.</span></label>
        <label>Brand<select id="ce-b">${brands.map((b) => `<option ${b === brand0 ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <fieldset class="ce-reps"><legend>Include</legend>${REPORTS.map(([k, l]) => `<label><input type="checkbox" value="${k}" checked> ${esc(l)}</label>`).join('')}</fieldset>
        <label class="ce-wide">Personal note (optional)<textarea id="ce-note" rows="3" maxlength="1500" placeholder="A short message at the top of the email"></textarea></label>
      </div>
      <div class="ce-act"><button type="button" class="btn" id="ce-prev">Preview</button><button type="button" class="btn red" id="ce-send" disabled>Send email</button><span class="msg" id="ce-msg" aria-live="polite"></span></div>
      <div id="ce-out"></div>
      <div id="ce-log"></div></div>`;
    document.body.append(dlg); document.body.classList.add('ce-lock');
    const $ = (id) => dlg.querySelector('#' + id);
    const say = (t, err) => { const m = $('ce-msg'); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };
    const req = () => ({account, brand: $('ce-b').value, reports: [...dlg.querySelectorAll('.ce-reps input:checked')].map((x) => x.value), contact: $('ce-name').value.trim(), note: $('ce-note').value});
    let ready = false;
    const dirty = () => { ready = false; $('ce-send').disabled = true; };
    dlg.querySelectorAll('input,select,textarea').forEach((el) => el.addEventListener('input', () => { if (el.id !== 'ce-to') dirty(); }));
    dlg.querySelectorAll('select,.ce-reps input').forEach((el) => el.addEventListener('change', dirty));
    $('ce-to').addEventListener('input', () => { $('ce-send').disabled = !ready; });
    dlg.querySelector('.ce-x').onclick = closeDialog;
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(); });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDialog(); } }); // keeps an open call report open
    $('ce-prev').onclick = async (e) => {
      const r = req(); if (!r.reports.length) return say('Tick at least one report to include.', true);
      e.target.disabled = true; say('Building the preview…'); $('ce-out').innerHTML = '';
      try {
        const d = await call({action: 'preview', ...r});
        const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(d.html);
        $('ce-out').innerHTML = `${d.problems && d.problems.length ? `<ul class="ce-prob">${d.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
          ${d.left && d.left.length ? `<p class="note">Left out of the Top 15 table because their codes are not in the sales data: ${esc(d.left.join('; '))}.</p>` : ''}
          <p class="note"><b>Subject:</b> ${esc(d.subject)}</p><div class="ce-frame">${body ? body[1] : ''}</div>`;
        ready = !(d.problems && d.problems.length);
        $('ce-send').disabled = !ready;
        say(ready ? 'Check the preview, then send.' : 'Untick the report(s) above that can’t be sent, then preview again.', !ready);
      } catch (err) { say('Preview failed: ' + err.message, true); }
      finally { e.target.disabled = false; }
    };
    $('ce-send').onclick = async (e) => {
      const to = $('ce-to').value.trim();
      if (!to) { $('ce-to').focus(); return say('Type the client’s email address.', true); }
      const r = req();
      if (!confirm(`Send the ${r.brand} email to ${to}?\n\nYou (${S.me.email}) will be copied and replies come to you.`)) return;
      e.target.disabled = true; say('Sending…');
      try {
        const d = await call({action: 'send', ...r, to});
        say(`Sent to ${d.sentTo.join(', ')}; a copy went to ${d.cc}.`);
        ready = false; showLog();
      } catch (err) { e.target.disabled = false; say('Not sent: ' + err.message, true); }
    };
    const showLog = async () => {
      const {data} = await A().sb.from('client_email_log').select('brand,reports,to_email,sent_by_name,sent_by,sent_at,status').eq('account', account).order('sent_at', {ascending: false}).limit(5);
      if (!dlg || !data || !data.length) return;
      const nm = {annual: 'Annual target', monthly: 'By month', top15: 'Top 15'};
      $('ce-log').innerHTML = `<h3 class="h3">Last emails to this client</h3><ul class="ce-hist">${data.map((x) => `<li><b>${esc(new Date(x.sent_at).toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</b> · ${esc(x.brand)} · ${esc((x.reports || []).map((k) => nm[k] || k).join(', '))} · to ${esc(x.to_email)} · by ${esc(x.sent_by_name || x.sent_by)}${x.status !== 'sent' ? ' · <span class="neg">not sent</span>' : ''}</li>`).join('')}</ul>`;
    };
    showLog();
    $('ce-to').focus();
  }

  // ---------- 2b. the same email from a call report (during the meeting) ----------
  let lastVid = null;
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (b) lastVid = Number(b.dataset.vid); }, true);
  async function reportButton() {
    const box = document.querySelector('.cr-ov .cr-box');
    if (!box || box.dataset.ce || !lastVid) return;
    box.dataset.ce = '1';
    const id = lastVid, {S, sb} = A();
    const {data: v} = await sb.from('client_visits').select('id,account,brand').eq('id', id).maybeSingle();
    if (!v || /^PRSP-/.test(v.account) || !S.rows.some((r) => r.account === v.account) || !document.body.contains(box)) return;
    const act = box.querySelector('.cr-act'); if (!act) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost ce-cr'; b.textContent = '✉ Email client';
    b.title = 'Send this client a formal Twincare email now; the call report stays open';
    b.onclick = () => openDialog({account: v.account, brand: v.brand});
    act.prepend(b);
  }

  // ---------- 3. admin upload (Data & extract tab) ----------
  async function adminCard() {
    const {S, esc, cnt, sb} = A();
    if (S.tab !== 'data' || S.me.role !== 'admin' || document.getElementById('t15-admin')) return;
    const first = document.querySelector('#main section.card'); if (!first) return;
    const box = document.createElement('section'); box.className = 'card'; box.id = 't15-admin';
    box.innerHTML = '<h2>Top 15 products</h2><div class="tc-loading">Checking the list…</div>';
    (document.getElementById('dm-card') || first).after(box);
    const {data} = await sb.from('top15_products').select('brand,loaded_by,loaded_at').limit(5000);
    const per = new Map(); for (const x of data || []) per.set(x.brand, (per.get(x.brand) || 0) + 1);
    const latest = (data || []).reduce((a, x) => (!a || x.loaded_at > a.loaded_at ? x : a), null);
    box.innerHTML = `<h2>Top 15 products</h2>
      <p class="note">The Top 15 list used on every client dashboard and in client emails. Upload a new Excel file to replace the whole list (columns <b>Brand</b>, <b>Sub Brand</b>, <b>Item Code</b>, <b>Description</b>, <b>Rank</b>). Every product is kept, even past 15, and shown in rank order (numbered ranks first, then labels such as SP).</p>
      <p class="note">${per.size ? `${cnt((data || []).length)} products for ${per.size} brands: ${esc([...per].sort((a, b) => a[0].localeCompare(b[0])).map(([b, n]) => `${b} ${n}`).join(', '))}.${latest ? ` Loaded by ${esc(latest.loaded_by || '')} on ${esc(String(latest.loaded_at).slice(0, 10))}.` : ''}` : 'No list loaded yet.'}</p>
      <div class="form"><label>Top 15 file (.xlsx)<input type="file" id="t15f" accept=".xlsx"></label><button class="btn" id="t15go">Check file</button></div>
      <div class="msg" id="t15m"></div><div id="t15pv"></div>`;
    const say = (t, err) => { const m = document.getElementById('t15m'); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };
    document.getElementById('t15go').onclick = async () => {
      const f = document.getElementById('t15f').files[0], pv = document.getElementById('t15pv'); pv.innerHTML = '';
      if (!f) return say('Choose the file first.', true);
      try {
        let brands = [...new Set(S.rows.map((r) => r.brand))];
        try { const c = await sb.rpc('admin_catalog'); if (c.data && c.data.brands) brands = [...new Set([...brands, ...c.data.brands])]; } catch (e) { /* optional */ }
        const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), {type: 'array'});
        const p = parseTop15(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header: 1, defval: '', raw: false}), brands);
        if (!p.rows.length) return say('No products found in the file.', true);
        const issues = [];
        if (p.unknownBrands.length) issues.push(`<li class="warn"><b>Brands not on the dashboard (left out):</b> ${esc(p.unknownBrands.join(', '))}</li>`);
        if (p.dupes.length) issues.push(`<li class="warn"><b>Listed twice (kept once):</b> ${esc(p.dupes.join(', '))}</li>`);
        if (p.bad.length) issues.push(`<li class="warn"><b>Rows missing a brand, code or description (left out):</b> row ${p.bad.join(', ')}</li>`);
        pv.innerHTML = `<p class="note">${cnt(p.rows.length)} products: ${esc(p.perBrand.map(([b, n]) => `${b} ${n}`).join(', '))}.</p>${issues.length ? `<ul class="agent-list">${issues.join('')}</ul>` : ''}
          <div class="tools"><button class="btn red" id="t15save">Replace the Top 15 list</button></div>`;
        say('Checked. Saving replaces the whole list.');
        document.getElementById('t15save').onclick = async (ev) => {
          if (!confirm(`Replace the Top 15 list with these ${p.rows.length} products?`)) return;
          ev.target.disabled = true; say('Saving…');
          const r = await sb.rpc('replace_top15', {p_rows: p.rows});
          if (r.error) { ev.target.disabled = false; return say('Not saved: ' + r.error.message, true); }
          T.brands = null; T.cache.clear();
          say(`Saved ${cnt(r.data.rows)} products for ${r.data.brands} brands.`); pv.innerHTML = '';
        };
      } catch (e) { say('Could not read the file: ' + (e.message || e), true); }
    };
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.t15-sum{margin:.4rem 0 .6rem;font-size:.9rem}.t15-t td,.t15-t th{text-align:center}.t15-t td.l,.t15-t th.l{text-align:left}' +
    '.t15-y{background:#eaf6ec;color:#1f5c2e;font-weight:700;white-space:nowrap}.t15-n{background:#fdecea;color:#a1150e;font-weight:700}.t15-na{color:#999}' +
    '.t15-unk td{color:#888}.t15-ok{color:#1f5c2e}.t15-sub td{background:#f4f4f4;font-size:.75rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase}' +
    '.t15-wait{border-left:3px solid var(--red,#F9423A);padding:.5rem .8rem;background:#fafafa}' +
    '.ce-wrap{display:flex;justify-content:flex-end;margin-top:.4rem}.ce-lock{overflow:hidden}' +
    '.ce-back{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:10000;display:flex;align-items:flex-start;justify-content:center;padding:4vh 12px;overflow:auto}' +
    '.ce-dlg{background:#fff;max-width:760px;width:100%;border-top:4px solid var(--red,#F9423A);padding:1rem 1.2rem 1.2rem;box-shadow:0 10px 40px rgba(0,0,0,.3)}' +
    '.ce-top{display:flex;align-items:center;justify-content:space-between;gap:1rem}.ce-top h2{margin:0}.ce-x{border:0;background:none;font-size:1.8rem;line-height:1;cursor:pointer;min-width:44px;min-height:44px}' +
    '.ce-form{display:grid;grid-template-columns:1fr 1fr;gap:.7rem 1rem;margin:.6rem 0}.ce-form label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem;font-weight:700}' +
    '.ce-form input[type=email],.ce-form input[type=text],.ce-form select,.ce-form textarea{font:inherit;font-weight:400;padding:.5rem;border:2px solid #000;border-radius:3px;min-height:40px}' +
    '.ce-form .mini{font-weight:400}.ce-wide{grid-column:1/-1}.ce-reps{grid-column:1/-1;border:1px solid #d6d6d6;border-radius:3px;margin:0;padding:.5rem .8rem;display:flex;flex-wrap:wrap;gap:.4rem 1.2rem}' +
    '.ce-reps legend{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.ce-reps label{flex-direction:row;align-items:center;font-weight:400;min-height:32px}' +
    '.ce-act{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.ce-frame{border:1px solid #e3e3e3;max-height:60vh;overflow:auto;background:#f6f6f6;margin-top:.4rem}' +
    '.ce-cr{min-height:40px}.ce-prob{color:#a1150e;margin:.5rem 0;padding-left:1.2rem}.ce-hist{font-size:.8rem;padding-left:1.1rem}' +
    '@media (max-width:640px){.ce-form{grid-template-columns:1fr}.ce-act .btn{flex:1}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; card().catch(() => {}); adminCard().catch(() => {}); }, 80);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
  // call reports open on <body>, outside #app
  let crTick;
  new MutationObserver(() => {
    if (crTick || !document.querySelector('.cr-ov .cr-box:not([data-ce])')) return;
    crTick = setTimeout(() => { crTick = null; if (window.TCApp && A().S && A().S.me) reportButton().catch(() => {}); }, 40);
  }).observe(document.body, {childList: true});
  // a new extract: product figures change, so forget cached grids
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#fpub, #ppub')) T.cache.clear(); }, true);
})(typeof globalThis !== 'undefined' ? globalThis : this);
