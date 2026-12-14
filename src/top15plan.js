/* Twincare Sales Dashboard: Top 15 opportunities in the monthly plan.
   1. Planning page (every role) and Focus doors (managers / admins planning for a manager): a "★ Top 15" button on each
      client opens the client's OPEN Top 15 opportunities for the brand: products on the brand's Top 15 list that the client
      has not bought in the last 90 days of product data (same rule as the Top 15 card on the client dashboard; codes not
      found in the sales data are not counted). The user ticks the ones they will work on and saves: they are added to the
      plan for the month being planned (table client_top15_focus, one list per client, brand and month, shared by the rep and
      the manager like the turnover goal). A badge on the button shows how many are in the plan.
   2. Call report (opened from a visit on the Call cycle, Planning, My month, Focus doors or a client page): the visit's
      client, brand and month list shows as "Top 15 focus" with a Presented and an Ordered tick per product, saved straight
      away (Ordered also ticks Presented). Future visits and visits the user can't complete show the list as a reminder only.
   3. Visit chips get a ★ count when the visit's client and brand have Top 15 focus products for that month.
   4. Export to Excel gets a "Top 15 focus" sheet for the planning month.
   Starts fresh each month: nothing carries over; products still not bought show again as open opportunities next month.
   Uses window.TCApp and the database function client_top15 (top15.js). */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const Z = {brands: null, month: null, rows: [], loading: null, opp: new Map(), visits: new Map()};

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
  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 4500);
  }
  async function top15Brands() {
    if (Z.brands) return Z.brands;
    const {data, error} = await A().sb.from('top15_products').select('brand').limit(5000);
    if (error) throw error;
    Z.brands = new Set((data || []).map((x) => x.brand));
    return Z.brands;
  }
  // the month's saved focus products (all the user can see), kept until the month changes or a save
  function loadMonth(month, force) {
    if (!force && Z.month === month && Z.loading) return Z.loading;
    Z.month = month;
    Z.loading = pageAll(() => A().sb.from('client_top15_focus').select('*').eq('month', month).order('account').order('brand').order('sort'))
      .then((rows) => { if (Z.month === month) Z.rows = rows; return rows; })
      .catch(() => { Z.rows = []; return []; });
    return Z.loading;
  }
  const focusOf = (acc, brand, month) => Z.rows.filter((r) => r.month === month && r.account === acc && (!brand || r.brand === brand));
  // open opportunities: on the Top 15 list, code known in the sales data, nothing bought in the last 90 days
  async function opportunities(acc, brand) {
    const k = acc + '|' + brand;
    if (Z.opp.has(k)) return Z.opp.get(k);
    const {data, error} = await A().sb.rpc('client_top15', {p_account: acc, p_brand: brand});
    if (error) throw error;
    Z.opp.set(k, data);
    return data;
  }

  // ---------- 1. the picker ----------
  let dlg = null, lastFocus = null;
  function closeDlg() { if (dlg) { dlg.remove(); dlg = null; document.body.classList.remove('ce-lock'); if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus(); } }
  async function openPicker({account, brands, brand, month, edit, after}) {
    const {S, esc, ymLabel} = A();
    const client = (S.rows.find((r) => r.account === account) || {}).client || account;
    let list;
    try { list = await top15Brands(); } catch (e) { toast('Top 15 list unavailable: ' + e.message, true); return; }
    const have = brands.filter((b) => list.has(b));
    if (!have.length) { toast(`There is no Top 15 list for ${brands.join(', ') || 'this client’s brands'} yet.`, true); return; }
    let cur = brand && have.includes(brand) ? brand : have[0];
    await loadMonth(month);
    lastFocus = document.activeElement;
    dlg = document.createElement('div'); dlg.className = 'ce-back t15p-back';
    dlg.innerHTML = `<div class="ce-dlg t15p-dlg" role="dialog" aria-modal="true" aria-labelledby="t15p-h">
      <div class="ce-top"><h2 id="t15p-h">Top 15 opportunities</h2><button type="button" class="ce-x" aria-label="Close">×</button></div>
      <p class="t15p-sub"><b>${esc(client)}</b> · plan for ${esc(ymLabel(month))}</p>
      ${have.length > 1 ? `<div class="chips" role="group" aria-label="Brand">${have.map((b) => `<button type="button" data-t15pb="${esc(b)}">${esc(b)}</button>`).join('')}</div>` : ''}
      <div id="t15p-body"></div></div>`;
    document.body.append(dlg); document.body.classList.add('ce-lock');
    dlg.querySelector('.ce-x').onclick = closeDlg;
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDlg(); });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDlg(); } });
    const draw = async () => {
      if (!dlg) return;
      dlg.querySelectorAll('[data-t15pb]').forEach((b) => b.classList.toggle('on', b.dataset.t15pb === cur));
      const body = dlg.querySelector('#t15p-body'), brandNow = cur;
      body.innerHTML = `<div class="tc-loading">Checking ${esc(brandNow)} purchases…</div>`;
      let d;
      try { d = await opportunities(account, brandNow); } catch (e) { body.innerHTML = `<p class="msg err">Could not load: ${esc(e.message)}</p>`; return; }
      if (!dlg || cur !== brandNow) return;
      if (!d.has_data) { body.innerHTML = `<p class="note t15-wait"><b>No product detail for ${esc(brandNow)} yet.</b> The sales extract does not include ${esc(brandNow)} products, so open opportunities can’t be worked out.</p>`; return; }
      const saved = new Map(focusOf(account, brandNow, month).map((r) => [r.item_code, r]));
      const known = d.items.filter((i) => i.known);
      const open = known.filter((i) => i.q1 + i.q2 + i.q3 <= 0);
      const openSet = new Set(open.map((i) => i.code));
      // products already in the plan but bought since: kept on the list so they can be removed or left in
      const extra = [...saved.values()].filter((r) => !openSet.has(r.item_code));
      const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], dmy = (x) => { const [y, m, dd] = String(x).split('-').map(Number); return `${dd} ${MON[m - 1]} ${y}`; };
      const b0 = dmy(d.blocks[0].from), b2 = dmy(d.blocks[2].to);
      const line = (code, desc, rank, sub, chk, note) => `<label class="t15p-it${chk ? ' on' : ''}"><input type="checkbox" value="${esc(code)}" ${chk ? 'checked' : ''} ${edit ? '' : 'disabled'} data-desc="${esc(desc)}" data-rank="${esc(rank || '')}" data-sub="${esc(sub || '')}"><span class="t15p-rk">${esc(rank || '')}</span><span class="t15p-d">${esc(desc)}<small>${esc(code)}${note ? ' · ' + note : ''}</small></span></label>`;
      let sub, rows = '';
      const hasSub = open.some((i) => i.sub);
      for (const i of open) {
        if (hasSub && i.sub !== sub) { sub = i.sub; rows += `<div class="t15p-grp">${esc(sub || brandNow)}</div>`; }
        const s = saved.get(i.code);
        rows += line(i.code, i.desc, i.rank, i.sub, !!s, s && (s.ordered ? '<b class="t15-ok">ordered</b>' : s.presented ? 'presented' : ''));
      }
      if (extra.length) {
        rows += '<div class="t15p-grp">In the plan, bought since it was added</div>';
        for (const r of extra) rows += line(r.item_code, r.description, r.rank_label, r.sub_brand, true, r.ordered ? '<b class="t15-ok">ordered</b>' : 'now bought');
      }
      body.innerHTML = `<p class="t15p-sum"><b class="${open.length ? 'neg' : ''}">${open.length} open opportunit${open.length === 1 ? 'y' : 'ies'}</b> of ${known.length} Top 15 products · not bought ${esc(b0)} to ${esc(b2)} (last 90 days)${saved.size ? ` · <b>${saved.size} in the ${esc(ymLabel(month))} plan</b>` : ''}</p>
        ${open.length || extra.length ? `${edit ? `<div class="t15p-tools"><button type="button" class="lnk" data-t15pall="1">Select all open</button><button type="button" class="lnk" data-t15pnone="1">Clear</button><span class="mini" id="t15p-n"></span></div>` : ''}
        <div class="t15p-list">${rows}</div>` : `<p class="note">${esc(client)} has bought every ${esc(brandNow)} Top 15 product in the last 90 days: no open opportunities.</p>`}
        <p class="note">${edit ? `Tick the products you will work on with this client in ${esc(ymLabel(month))}, then save. They are added to the month’s plan and show in the call report on this client’s ${esc(brandNow)} visits, with a Presented and an Ordered tick. The list is shared with the rep / manager planning this client.` : 'View only: you can’t plan this client.'}</p>
        ${edit && (open.length || extra.length) ? `<div class="ce-act"><button type="button" class="btn red" id="t15p-save">Save to ${esc(ymLabel(month))} plan</button><button type="button" class="btn ghost" id="t15p-cancel">Cancel</button><span class="msg" id="t15p-msg" aria-live="polite"></span></div>` : ''}`;
      const boxes = () => [...body.querySelectorAll('.t15p-it input')];
      const count = () => { const n = boxes().filter((x) => x.checked).length, el = body.querySelector('#t15p-n'); if (el) el.textContent = `${n} selected`; boxes().forEach((x) => x.closest('label').classList.toggle('on', x.checked)); };
      body.addEventListener('change', count); count();
      const all = body.querySelector('[data-t15pall]'); if (all) all.onclick = () => { boxes().forEach((x) => { if (openSet.has(x.value)) x.checked = true; }); count(); };
      const none = body.querySelector('[data-t15pnone]'); if (none) none.onclick = () => { boxes().forEach((x) => { x.checked = false; }); count(); };
      const cancel = body.querySelector('#t15p-cancel'); if (cancel) cancel.onclick = closeDlg;
      const save = body.querySelector('#t15p-save');
      if (save) save.onclick = async () => {
        const msg = body.querySelector('#t15p-msg'), say = (t, err) => { msg.className = 'msg' + (err ? ' err' : ''); msg.textContent = t; };
        const on = boxes().filter((x) => x.checked), onSet = new Set(on.map((x) => x.value));
        const add = on.filter((x) => !saved.has(x.value));
        const drop = [...saved.values()].filter((r) => !onSet.has(r.item_code));
        if (!add.length && !drop.length) return say('No changes to save.');
        const worked = drop.filter((r) => r.presented || r.ordered);
        if (worked.length && !confirm(`${worked.length} of the products you are removing already have a Presented or Ordered tick from a visit. Remove them anyway?`)) return;
        save.disabled = true; say('Saving…');
        const {S: S2, sb} = A();
        const sortOf = new Map(d.items.map((i) => [i.code, i.sort]));
        const jobs = [];
        if (add.length) jobs.push(sb.from('client_top15_focus').insert(add.map((x) => ({account, brand: brandNow, month, item_code: x.value, description: x.dataset.desc,
          sub_brand: x.dataset.sub || null, rank_label: x.dataset.rank || null, sort: sortOf.get(x.value) ?? null, added_by: S2.me.email, added_name: S2.me.full_name || null}))));
        if (drop.length) jobs.push(sb.from('client_top15_focus').delete().in('id', drop.map((r) => r.id)));
        const res = await Promise.all(jobs), err = res.find((x) => x.error);
        if (err) { save.disabled = false; return say('Not saved: ' + (/row-level security/i.test(err.error.message) ? 'you can only plan clients and brands you are linked to.' : err.error.message), true); }
        await loadMonth(month, true);
        const n = onSet.size;
        closeDlg();
        toast(n ? `${n} Top 15 product${n === 1 ? '' : 's'} in the ${ymLabel(month)} plan for ${client} (${brandNow}).` : `Top 15 focus cleared for ${client} (${brandNow}).`);
        paintButtons(true); resetChips();
        if (after) after();
      };
    };
    dlg.querySelectorAll('[data-t15pb]').forEach((b) => b.onclick = () => { cur = b.dataset.t15pb; draw(); });
    draw();
    const x = dlg.querySelector('.ce-x'); if (x) x.focus();
  }

  // ---------- buttons on Planning rows and Focus doors ----------
  // Focus doors (focus.js) keeps its month and brand to itself: the month is its Month box (#fdmo) and the brand is in the
  // doors card heading ("<brand> focus doors"), matched against the user's brands
  function focusState() {
    const {S} = A(), mo = document.getElementById('fdmo'), h = document.querySelector('#fd-root .fd-card h2');
    const txt = h ? h.textContent.trim() : '', brand = [...new Set(S.rows.map((r) => r.brand))].find((b) => txt === b + ' focus doors') || '';
    return {month: mo ? mo.value : null, brand};
  }
  function badge(n) { return n ? ` <span class="t15p-n">${n}</span>` : ''; }
  async function paintButtons(force) {
    const {S} = A();
    let month = null, where = null;
    if (S.tab === 'planning' && document.getElementById('tb-plan')) { month = S.pmonth; where = 'plan'; }
    else if (document.querySelector('#fd-root .fd-plan[data-facc]')) { const st = focusState(); month = st.month; where = st.brand ? 'focus' : null; }
    if (!month || !where) return;
    let list;
    try { list = await top15Brands(); } catch (e) { return; }
    await loadMonth(month);
    if (where === 'plan') {
      document.querySelectorAll('#tb-plan tr[data-pacc]').forEach((tr) => {
        const acc = tr.dataset.pacc, cell = tr.cells[0];
        let brands = [...new Set([...tr.querySelectorAll('input.pg[data-brand]')].map((i) => i.dataset.brand))];
        if (!brands.length) brands = [...new Set(S.rows.filter((r) => r.account === acc).map((r) => r.brand))];
        brands = brands.filter((b) => list.has(b));
        const old = cell.querySelector('.t15p-btn');
        if (!brands.length) { if (old) old.remove(); return; }
        const n = focusOf(acc, null, month).filter((r) => brands.includes(r.brand)).length, sig = month + '|' + n + '|' + brands.join(',');
        if (old && old.dataset.sig === sig && !force) return;
        const b = old || document.createElement('button');
        b.type = 'button'; b.className = 't15p-btn' + (n ? ' has' : ''); b.dataset.sig = sig;
        b.title = n ? `${n} Top 15 product${n === 1 ? '' : 's'} in the plan: click to change` : 'Show this client’s open Top 15 opportunities and add them to the plan';
        b.innerHTML = `★ Top 15${badge(n)}`;
        b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openPicker({account: acc, brands, brand: S.f.brand && brands.includes(S.f.brand) ? S.f.brand : brands[0], month, edit: true}); };
        if (!old) cell.append(b);
      });
    } else {
      const st = focusState();
      if (!list.has(st.brand)) return;
      document.querySelectorAll('#fd-root .fd-plan[data-facc]').forEach((cell) => {
        const acc = cell.dataset.facc, edit = !!cell.querySelector('.vadd'), n = focusOf(acc, st.brand, month).length, sig = month + '|' + st.brand + '|' + n + '|' + edit;
        const old = cell.querySelector('.t15p-btn');
        if (old && old.dataset.sig === sig && !force) return;
        if (!edit && !n) { if (old) old.remove(); return; }
        const b = old || document.createElement('button');
        b.type = 'button'; b.className = 't15p-btn' + (n ? ' has' : ''); b.dataset.sig = sig;
        b.title = n ? `${n} Top 15 product${n === 1 ? '' : 's'} in the plan` : 'Show this door’s open Top 15 opportunities and add them to the plan';
        b.innerHTML = `★ Top 15${badge(n)}`;
        b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openPicker({account: acc, brands: [st.brand], brand: st.brand, month, edit}); };
        if (!old) { const dates = cell.querySelector('.vchips'); if (dates) dates.after(b); else cell.append(b); }
      });
    }
  }

  // ---------- 2. call report ----------
  let lastVid = null;
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (b) lastVid = Number(b.dataset.vid); }, true);
  async function reportBox() {
    const box = document.querySelector('.cr-ov .cr-box');
    if (!box || box.dataset.t15p || !lastVid) return;
    box.dataset.t15p = '1';
    const id = lastVid, {S, sb, esc, ymLabel} = A();
    const {data: v} = await sb.from('client_visits').select('id,account,brand,month,visit_date,planned_by,visited').eq('id', id).maybeSingle();
    if (!v || !v.brand || /^PRSP-/.test(v.account) || !document.body.contains(box)) return;
    // only add the list when the open report is for this visit's client (the report names the client in bold)
    const shown = box.querySelector('.cr-sub b'), cname = (S.rows.find((r) => r.account === v.account) || {}).client || v.account;
    if (shown && shown.textContent.trim() !== String(cname).trim()) return;
    const {data: items, error} = await sb.from('client_top15_focus').select('*').eq('account', v.account).eq('brand', v.brand).eq('month', v.month).order('sub_brand', {nullsFirst: true}).order('sort');
    if (error || !items || !items.length || !document.body.contains(box)) return;
    const canTick = (v.planned_by === S.me.email || S.me.role !== 'rep') && v.visit_date <= today();
    const done = () => items.filter((i) => i.ordered).length;
    const fs = document.createElement('fieldset'); fs.className = 'cr-tasks t15p-cr';
    const draw = () => {
      fs.innerHTML = `<legend>★ Top 15 focus · ${esc(ymLabel(v.month))}</legend>
        <p class="t15p-crh">${canTick ? `Present these ${esc(v.brand)} opportunities in this call. Ticks save straight away.` : v.visit_date > today() ? 'Reminder: products to present on this visit (ticks open on the day of the visit).' : 'Products planned for this client this month.'} <b>${done()} of ${items.length} ordered</b></p>
        <div class="t15p-crl">${items.map((i) => `<div class="t15p-cri${i.ordered ? ' ok' : ''}" data-fid="${i.id}"><span class="t15p-d"><span>${i.rank_label ? `<b class="t15p-rk">${esc(i.rank_label)}</b>` : ''}${esc(i.description)}</span><small>${esc(i.item_code)}${i.outcome_by && (i.presented || i.ordered) ? ` · ticked by ${esc(i.outcome_by === S.me.email ? 'you' : i.outcome_by)}` : ''}</small></span>
          <span class="t15p-tk"><label><input type="checkbox" data-k="presented" ${i.presented ? 'checked' : ''} ${canTick ? '' : 'disabled'}> Presented</label><label><input type="checkbox" data-k="ordered" ${i.ordered ? 'checked' : ''} ${canTick ? '' : 'disabled'}> Ordered</label></span></div>`).join('')}</div>
        <small class="t15p-crm" aria-live="polite"></small>`;
    };
    draw();
    const anchor = box.querySelector('.cr-tasks') || box.querySelector('.cr-order') || box.querySelector('.cr-h');
    anchor.after(fs);
    if (!canTick) return;
    fs.addEventListener('change', async (e) => {
      const inp = e.target.closest('input[data-k]'); if (!inp) return;
      const row = inp.closest('[data-fid]'), it = items.find((x) => x.id === Number(row.dataset.fid)); if (!it) return;
      const patch = {presented: it.presented, ordered: it.ordered};
      patch[inp.dataset.k] = inp.checked;
      if (inp.dataset.k === 'ordered' && inp.checked) patch.presented = true;
      if (inp.dataset.k === 'presented' && !inp.checked) patch.ordered = false;
      const full = {...patch, outcome_by: S.me.email, outcome_at: new Date().toISOString(), visit_id: id};
      fs.querySelectorAll('input').forEach((x) => { x.disabled = true; });
      const {error: e2} = await A().sb.from('client_top15_focus').update(full).eq('id', it.id);
      const m = () => fs.querySelector('.t15p-crm');
      if (e2) { draw(); const el = m(); if (el) { el.className = 't15p-crm bad'; el.textContent = 'Not saved: ' + e2.message; } return; }
      Object.assign(it, full);
      const z = Z.rows.find((r) => r.id === it.id); if (z) Object.assign(z, full);
      draw(); const el = m(); if (el) el.textContent = `Saved: ${it.description}${it.ordered ? ' ordered' : it.presented ? ' presented' : ' unticked'}.`;
      // ordering a focus product usually means an order was placed: tick the call report's "Placed order" too
      if (it.ordered) { const po = box.querySelector('.cr-tasks:not(.t15p-cr) input[value="Placed order"]'); if (po && !po.checked) po.checked = true; }
      resetChips();
    });
  }

  // ---------- 3. ★ count on visit chips ----------
  const chipCache = new Map(); // account|brand|month -> {n, ord}
  let pend = new Set(), chipTick;
  function markChips() {
    const btns = document.querySelectorAll('.vchip .vtick[data-vid]:not([data-t15c])');
    if (!btns.length) return;
    for (const b of btns) { b.dataset.t15c = '1'; pend.add(Number(b.dataset.vid)); }
    clearTimeout(chipTick);
    chipTick = setTimeout(async () => {
      const ids = [...pend].filter((i) => !Z.visits.has(i)); pend = new Set();
      const {sb} = A();
      for (let i = 0; i < ids.length; i += 200) {
        const {data} = await sb.from('client_visits').select('id,account,brand,month').in('id', ids.slice(i, i + 200));
        for (const r of data || []) Z.visits.set(r.id, r);
      }
      const need = new Map(); // month -> accounts not yet cached
      document.querySelectorAll('.vchip .vtick[data-vid]').forEach((b) => {
        const v = Z.visits.get(Number(b.dataset.vid)); if (!v || !v.brand) return;
        if (!chipCache.has(v.account + '|' + v.brand + '|' + v.month)) { if (!need.has(v.month)) need.set(v.month, new Set()); need.get(v.month).add(v.account); }
      });
      for (const [month, accs] of need) {
        const list = [...accs];
        for (let i = 0; i < list.length; i += 150) {
          const {data} = await sb.from('client_top15_focus').select('account,brand,ordered').eq('month', month).in('account', list.slice(i, i + 150));
          for (const a of list.slice(i, i + 150)) for (const v of Z.visits.values()) if (v.account === a && v.month === month && v.brand) chipCache.set(a + '|' + v.brand + '|' + month, chipCache.get(a + '|' + v.brand + '|' + month) || {n: 0, ord: 0});
          for (const r of data || []) { const k = r.account + '|' + r.brand + '|' + month, x = chipCache.get(k) || {n: 0, ord: 0}; x.n++; if (r.ordered) x.ord++; chipCache.set(k, x); }
        }
      }
      // counts are rebuilt from scratch, so a second pass for the same key doesn't double up
      document.querySelectorAll('.vchip .vtick[data-vid]').forEach((b) => {
        const v = Z.visits.get(Number(b.dataset.vid)); if (!v || !v.brand || b.parentNode.querySelector('.t15p-ic')) return;
        const x = chipCache.get(v.account + '|' + v.brand + '|' + v.month); if (!x || !x.n) return;
        const s = document.createElement('span'); s.className = 't15p-ic' + (x.ord ? ' ok' : '');
        s.title = `Top 15 focus: ${x.n} product${x.n === 1 ? '' : 's'} to present${x.ord ? ` · ${x.ord} ordered` : ''}`;
        s.textContent = `★${x.n}`; b.after(s);
      });
    }, 150);
  }
  // after a save, chip counts are worked out again
  function resetChips() {
    chipCache.clear();
    document.querySelectorAll('.vchip .t15p-ic').forEach((x) => x.remove());
    document.querySelectorAll('.vchip .vtick[data-t15c]').forEach((b) => { delete b.dataset.t15c; });
    markChips();
  }

  // ---------- 4. Export to Excel ----------
  const P = window.TCPlan;
  if (P && P.exportSheets) {
    const orig = P.exportSheets;
    P.exportSheets = async function (X, wb, rows, f, h) {
      const res = await orig.call(this, X, wb, rows, f, h);
      try {
        const {ymLabel} = A();
        const accs = new Set(rows.map((r) => r.account)), name = new Map(rows.map((r) => [r.account, r.client]));
        const all = await pageAll(() => A().sb.from('client_top15_focus').select('*').eq('month', f.month).order('account').order('brand').order('sort'));
        const list = all.filter((r) => accs.has(r.account) && (!f.brand || r.brand === f.brand));
        const cols = [['Client', 'text', (r) => name.get(r.account) || '', null, 34], ['Account', 'text', (r) => r.account, null, 11], ['Brand', 'text', (r) => r.brand, null, 14],
          ['Rank', 'text', (r) => r.rank_label || '', null, 6], ['Product', 'text', (r) => r.description, null, 40], ['Item code', 'text', (r) => r.item_code, null, 13],
          ['Added by', 'text', (r) => r.added_name || r.added_by, null, 22], ['Presented', 'text', (r) => (r.presented ? 'Yes' : ''), null, 10], ['Ordered', 'text', (r) => (r.ordered ? 'Yes' : ''), null, 10],
          ['Ticked by', 'text', (r) => r.outcome_by || '', null, 24], ['Ticked on', 'text', (r) => (r.outcome_at ? new Date(r.outcome_at).toLocaleString('en-ZA') : ''), null, 18]];
        const sub = `${ymLabel(f.month)} · ${f.brand || 'all my brands'} · Top 15 opportunities planned per client, with Presented / Ordered from the call reports`;
        X.utils.book_append_sheet(wb, h.sheetOf(`Top 15 focus – ${ymLabel(f.month)}`, sub, cols, list, null), 'Top 15 focus');
      } catch (e) { /* the rest of the workbook still downloads */ }
      return res;
    };
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.t15p-btn{display:inline-flex;align-items:center;gap:.3rem;margin-top:.3rem;min-height:32px;padding:.2rem .6rem;border:1.5px solid #000;border-radius:999px;background:#fff;color:#000;font:inherit;font-size:.75rem;font-weight:700;cursor:pointer;white-space:nowrap}' +
    '.t15p-btn:hover,.t15p-btn:focus-visible{border-color:var(--red,#F9423A);color:var(--red,#F9423A)}.t15p-btn.has{background:#000;color:#fff}.t15p-btn.has:hover{background:var(--red,#F9423A);border-color:var(--red,#F9423A);color:#fff}' +
    '.t15p-n{display:inline-flex;align-items:center;justify-content:center;min-width:1.25rem;height:1.25rem;padding:0 .3rem;border-radius:999px;background:var(--red,#F9423A);color:#fff;font-size:.7rem}' +
    '.fd-plan .t15p-btn{align-self:flex-start;margin-top:0}' +
    '.t15p-sub{margin:.1rem 0 .6rem;font-size:.9rem}.t15p-sum{margin:.6rem 0 .4rem;font-size:.88rem}.t15p-tools{display:flex;gap:1rem;align-items:center;margin:.2rem 0 .4rem}' +
    '.t15p-dlg .lnk{background:none;border:0;padding:0;color:var(--red,#F9423A);font:inherit;font-weight:700;cursor:pointer;text-decoration:underline;min-height:32px}' +
    '.t15p-list{border:1px solid #e3e3e3;border-radius:4px;max-height:52vh;overflow:auto}.t15p-grp{background:#f4f4f4;font-size:.72rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:.35rem .7rem;position:sticky;top:0}' +
    '.t15p-it{display:flex;align-items:center;gap:.6rem;padding:.45rem .7rem;border-top:1px solid #eee;cursor:pointer;min-height:44px}.t15p-it:first-child{border-top:0}.t15p-it.on{background:#fff4f3}' +
    '.t15p-it input{width:20px;height:20px;flex:none;accent-color:#F9423A}.t15p-rk{flex:none;min-width:1.6rem;font-weight:700;font-size:.8rem;color:#4A4A4A}.t15p-d{display:flex;flex-direction:column;font-size:.88rem;min-width:0}.t15p-d small{font-size:.72rem;color:#666}' +
    '.t15p-cr .t15p-crh{font-size:.8rem;margin:.1rem 0 .4rem;color:#333}.t15p-cri{display:flex;align-items:center;gap:.5rem;padding:.35rem 0;border-top:1px solid #eee;flex-wrap:wrap}.t15p-cri:first-child{border-top:0}' +
    '.t15p-cri .t15p-d{flex:1 1 12rem}.t15p-cri .t15p-rk{display:inline-block;min-width:0;margin-right:.35rem;color:#4A4A4A}.t15p-cri.ok .t15p-d>span{color:#1f5c2e}' +
    '.t15p-tk{display:flex;gap:1rem;flex:none}.t15p-cri label{display:flex;align-items:center;gap:.35rem;font-size:.82rem;min-height:40px;padding:0;cursor:pointer;white-space:nowrap}.t15p-cri label input{width:20px;height:20px;accent-color:#F9423A}' +
    '.t15p-crm{display:block;font-size:.75rem;color:#1f5c2e;min-height:1em}.t15p-crm.bad{color:#a1150e}' +
    '.t15p-ic{display:inline-flex;align-items:center;padding:0 .3rem;font-size:.72rem;font-weight:700;border-left:1px solid #ddd;white-space:nowrap;color:#a1150e;cursor:default}.t15p-ic.ok{color:#1f5c2e}' +
    '@media (max-width:640px){.t15p-list{max-height:46vh}.t15p-tk{width:100%}}';
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; paintButtons(false).catch(() => {}); markChips(); }, 90);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
  let crTick;
  new MutationObserver(() => {
    if (crTick || !document.querySelector('.cr-ov .cr-box:not([data-t15p])')) return;
    crTick = setTimeout(() => { crTick = null; if (window.TCApp && A().S && A().S.me) reportBox().catch(() => {}); }, 60);
  }).observe(document.body, {childList: true});
  // a new extract or Top 15 upload changes the opportunities
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#fpub, #ppub, #t15save')) { Z.opp.clear(); Z.brands = null; } }, true);
  window.TCTop15Plan = {openPicker, reload: (m) => loadMonth(m, true)};
})();
