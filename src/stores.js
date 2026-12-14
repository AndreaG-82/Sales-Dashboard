/* Twincare Sales Dashboard: 🏬 booking a store of a multi-store account (Dec 2026).
   Multi-store accounts (store_groups: Dis-Chem, Sorbet corporate stores, Hair Clinic, Maison Serenite, Bodysense, Edge for Men,
   Style Bar, Partners Hair Design, Arc Store) are one account with many stores. Every visit booked for one of them is for a
   specific store (client_visits.store_id):
   1. Any new booking (Planning / My month / client dashboard 📅 Dates, Call cycle ＋, Focus doors) asks "Which store?" before it
      is saved: this file wraps the Supabase client so a client_visits insert for a multi-store account without a store waits
      for the choice (Cancel = nothing booked). A store that isn't saved yet can be added from Google (database add_store).
   2. The same account can be booked several times on one day, once per store. On the booking calendars a day that is already
      booked opens a "which store?" box for multi-store accounts: book another store (with its brands) or remove a booking.
      On the Call cycle ＋ pop-up a banner offers "Book another store" when the day is already booked.
   3. Book next appointment / call-report follow-up date keep the store of the visit they came from (database trigger).
   The database rule is one visit per account, day, person, brand AND store; each store visit is its own call (Challenge calls
   and strike rate, scorecard), and the check-in compares the phone with the booked store.
   Also: the store name on visit chips (🏬) and at the top of the call report.
   4. (Dec 2026, store lists) Stores can be linked to the reps who service them (table store_location_reps, set by the
      Store lists upload). "Which store?" then lists only the stores linked to the visit's rep (the rep code on the client
      row, e.g. DISC01-MO30 -> MO30) plus stores with no rep linked, with "Show all … stores" to see the rest.
      Visit accounts are per rep ("SORB04-757"); they belong to the main account's store group ("SORB04").
   Plugs in without changing other files. window.TCStores = {ready, isMulti, stores, storeName, short, selectHtml, addDialog,
   storeDialog}. Uses window.TCApp, TCVisits, TCPlaces. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const esc = (s) => (A() && A().esc ? A().esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])));
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const shortD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});

  // ---------- data: which accounts are multi-store, and their saved stores ----------
  const G = {acc: new Map(), groups: new Map(), byId: new Map(), reps: new Map(), all: new Set(), p: null};
  function ready(force) {
    if (G.p && !force) return G.p;
    G.p = (async () => {
      const sb = A().sb;
      const [a, s, g, l] = await Promise.all([sb.from('store_group_accounts').select('account,group_code'),
        sb.from('store_locations').select('id,group_code,name,address,lat,lng,active').order('name'),
        sb.from('store_groups').select('code,name'),
        sb.from('store_location_reps').select('store_id,rep_code').limit(20000)]);
      if (a.error) throw a.error; if (s.error) throw s.error;
      G.acc = new Map((a.data || []).map((r) => [r.account, r.group_code]));
      G.groups = new Map((g.data || []).map((r) => [r.code, {name: r.name, stores: []}]));
      G.reps = new Map();
      for (const r of (l && !l.error && l.data) || []) { if (!G.reps.has(r.store_id)) G.reps.set(r.store_id, new Set()); G.reps.get(r.store_id).add(String(r.rep_code).toUpperCase()); }
      G.byId = new Map();
      for (const r of s.data || []) { G.byId.set(r.id, r); if (r.active && G.groups.has(r.group_code)) G.groups.get(r.group_code).stores.push(r); }
    })().catch((e) => { G.p = null; throw e; });
    return G.p;
  }
  // visit/client accounts are per rep ("DISC01-MO30"), colour accounts end in C: all belong to the main account's group
  const mainOf = (acc) => String(acc || '').toUpperCase().split('-')[0].replace(/C$/, '');
  const groupOf = (acc) => (acc ? G.acc.get(acc) || G.acc.get(String(acc).toUpperCase().split('-')[0]) || G.acc.get(mainOf(acc)) || null : null);
  const isMulti = (acc) => !/^PRSP-/.test(String(acc || '')) && !!groupOf(acc);
  const allStores = (acc) => { const g = G.groups.get(groupOf(acc)); return g ? g.stores : []; };
  // the rep code(s) of a client row: the part after the dash, plus the rep codes on the dashboard rows of that account
  function repsOf(acc) {
    const out = new Set(), sfx = String(acc || '').split('-').slice(1).join('-').toUpperCase();
    if (sfx) out.add(sfx);
    for (const r of ((A() && A().S) || {}).rows || []) if (r.account === acc && r.rep_code) out.add(String(r.rep_code).toUpperCase());
    return out;
  }
  // the stores for this client row's rep: linked to that rep, or linked to nobody (all stores when the rep has none)
  function stores(acc) {
    const list = allStores(acc);
    if (G.all.has(acc) || !G.reps.size) return list;
    const mine = repsOf(acc); if (!mine.size) return list;
    const f = list.filter((s) => { const l = G.reps.get(s.id); return !l || !l.size || [...l].some((x) => mine.has(x)); });
    return f.length ? f : list;
  }
  const groupName = (acc) => { const g = G.groups.get(groupOf(acc)); return g ? g.name : ''; };
  const storeName = (id) => { const s = G.byId.get(Number(id)); return s ? s.name : ''; };
  // the store's own part of the name ("Sorbet Menlyn" -> "Menlyn" when the group is THE SORBET EXPERIENCE ...)
  function short(id) {
    const s = G.byId.get(Number(id)); if (!s) return '';
    const g = G.groups.get(s.group_code), first = g ? String(g.name).replace(/^THE\s+/i, '').split(/[\s(–-]+/)[0] : '';
    const n = first ? s.name.replace(new RegExp('^\\s*(the\\s+)?' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\S*\\s*', 'i'), '') : s.name;
    return (n.trim() || s.name).slice(0, 26);
  }

  // ---------- a Store drop-down for the booking pop-ups ----------
  // booked: Map store_id -> label of what is already booked there that day (shown in the option)
  function selectHtml(acc, sel, booked, id = 'st-sel') {
    const list = stores(acc), all = allStores(acc), more = all.length - list.length;
    const opts = list.map((s) => `<option value="${s.id}"${Number(sel) === s.id ? ' selected' : ''}>${esc(s.name)}${booked && booked.has(s.id) ? ` · booked (${esc(booked.get(s.id))})` : ''}</option>`).join('');
    const sub = more > 0 ? `${list.length} store${list.length === 1 ? '' : 's'} for this rep (of ${all.length} saved for ${esc(groupName(acc))}). Pick the store this visit is for.`
      : `${esc(groupName(acc))} has ${list.length} saved store${list.length === 1 ? '' : 's'}. Pick the store this visit is for.`;
    return `<div class="st-pick"><label for="${id}">🏬 Store <span>${sub}</span></label>
      <div class="st-row">${list.length ? `<select id="${id}" class="st-sel">${sel == null ? '<option value="" selected disabled>Choose the store…</option>' : ''}${opts}${more > 0 ? `<option value="__all">Show all ${all.length} stores…</option>` : ''}</select>` : '<p class="st-none">No stores saved yet: add the store first.</p>'}
      <button type="button" class="btn ghost st-addb" data-stadd="${esc(acc)}">＋ Add a store</button></div></div>`;
  }

  // ---------- add a store from Google (any user; saved once for the whole account) ----------
  function addDialog(acc) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'st-ov vcal'; // "vcal" keeps an open booking calendar from closing
      const g = groupName(acc), first = String(g).replace(/^THE\s+/i, '').split(/[\s(–]+/)[0];
      ov.innerHTML = `<div class="st-box" role="dialog" aria-modal="true" aria-labelledby="st-at"><h3 id="st-at">＋ Add a store</h3>
        <p class="st-sub"><b>${esc(g || acc)}</b> · saved once for the account, for everyone who visits it</p>
        <label class="st-f">Store name <input id="st-nm" maxlength="120" placeholder="e.g. ${esc(first)} Menlyn"></label>
        <label class="st-f">Address <span>start typing, then pick the store from Google’s list</span><input id="st-ad" maxlength="300" autocomplete="off" placeholder="Mall, street or town"></label>
        <p class="st-err" aria-live="polite"></p>
        <div class="st-act"><button type="button" class="btn ghost" data-sx>Cancel</button><button type="button" class="btn red" data-sok>Add store</button></div></div>`;
      document.body.appendChild(ov);
      const nm = ov.querySelector('#st-nm'), ad = ov.querySelector('#st-ad'), err = (t) => { ov.querySelector('.st-err').textContent = t; };
      if (window.TCPlaces) window.TCPlaces.attach(ad, () => { if (!nm.value.trim()) nm.value = ad.value.split(',')[0]; });
      const done = (v) => { ov.remove(); resolve(v); };
      ov.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === ov || e.target.closest('[data-sx]')) done(null); });
      ov.querySelector('[data-sok]').onclick = async (e) => {
        const b = e.currentTarget;
        if (nm.value.trim().length < 3) return err('Type the store’s name.');
        if (!ad.dataset.lat) return err('Pick the store from Google’s list (start typing and tap a suggestion), so its map pin is saved.');
        b.disabled = true; err('');
        const {error} = await A().sb.rpc('add_store', {p_account: acc, p_name: nm.value.trim(), p_address: ad.value, p_lat: Number(ad.dataset.lat), p_lng: Number(ad.dataset.lng)});
        if (error) { b.disabled = false; return err('Not added: ' + error.message); }
        await ready(true).catch(() => {});
        const s = stores(acc).find((x) => x.name === nm.value.trim()) || stores(acc).slice().sort((p, q) => q.id - p.id)[0];
        done(s ? s.id : null);
      };
      setTimeout(() => nm.focus(), 30);
    });
  }

  const clientName = (acc) => { const r = ((A().S || {}).rows || []).find((x) => x.account === acc); return r ? r.client : groupName(acc) || acc; };
  const sOrig = {from: null}; // the Supabase "from" before wrapping, for our own inserts and deletes
  const vFrom = (t) => (sOrig.from || A().sb.from.bind(A().sb))(t);
  async function dayVisits(acc, day, planner, brand) {
    let q = vFrom('client_visits').select('id,account,brand,visit_date,visited,planned_by,planned_name,store_id').eq('account', acc).eq('visit_date', day);
    if (planner) q = q.eq('planned_by', planner);
    if (brand) q = q.eq('brand', brand);
    const {data} = await q.order('id');
    return data || [];
  }
  const bookedList = (vs, canRemove) => {
    if (!vs.length) return '';
    const by = new Map(); for (const v of vs) { const k = v.store_id || 0; if (!by.has(k)) by.set(k, []); by.get(k).push(v); }
    return `<div class="st-bk"><b>Already booked on this day</b>${[...by].map(([k, l]) => `<div class="st-bkr"><span>${k ? esc(storeName(k)) : '<i>Store not chosen</i>'}<small>${l.map((v) => esc(v.brand || '') + (v.visited ? ' ✓' : '')).join(', ')}</small></span>` +
      `${canRemove ? l.filter((v) => !v.visited).map((v) => `<button type="button" class="lnk" data-vsave data-srm="${v.id}">Remove${l.length > 1 ? ' ' + esc(v.brand || '') : ''}</button>`).join(' ') : ''}</div>`).join('')}</div>`;
  };

  // ---------- one dialog: choose the store (and brands) for a visit ----------
  // opts: {acc, day, booked: visits that day, brands: brands to tick (none = no ticks), fixed: brand already chosen,
  //        canRemove, title, okLabel}. Resolves {store, brands} | {remove: visitId} | null.
  function storeDialog(o) {
    return new Promise((resolve) => {
      const ov = document.createElement('div'); ov.className = 'st-ov vcal'; // "vcal" keeps an open booking calendar from closing
      document.body.appendChild(ov);
      const done = (v) => { ov.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
      document.addEventListener('keydown', key, true);
      ov.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === ov) done(null); });
      let ticks = new Set();
      const draw = (sel, note = '') => {
        const list = stores(o.acc);
        if (sel == null && list.length === 1) sel = list[0].id;
        const bk = new Map(); for (const v of o.booked) if (v.store_id) bk.set(v.store_id, (bk.has(v.store_id) ? bk.get(v.store_id) + ', ' : '') + (v.brand || ''));
        const taken = new Set(o.booked.filter((v) => v.store_id && Number(v.store_id) === Number(sel)).map((v) => v.brand));
        ov.innerHTML = `<div class="st-box" role="dialog" aria-modal="true" aria-labelledby="st-dt"><h3 id="st-dt">🏬 ${esc(shortD(o.day))}: which store?</h3>
          <p class="st-sub">${esc(o.title || clientName(o.acc))}${o.fixed ? ' · ' + esc(o.fixed) : ''}</p>
          ${bookedList(o.booked, o.canRemove)}
          ${selectHtml(o.acc, sel, bk, 'st-dsel')}
          ${o.brands && o.brands.length ? `<div class="st-brs"><b>Brands for this store visit</b>${o.brands.map((b) => `<label><input type="checkbox" value="${esc(b)}" ${taken.has(b) ? 'disabled' : ticks.has(b) || (o.brands.length === 1) ? 'checked' : ''}> ${esc(b)}${taken.has(b) ? ' <small>booked at this store</small>' : ''}</label>`).join('')}</div>` : ''}
          <p class="st-err" aria-live="polite">${esc(note)}</p>
          <div class="st-act"><button type="button" class="btn ghost" data-sx>Cancel</button><button type="button" class="btn red" data-vsave data-sok>${esc(o.okLabel || 'Book this store')}</button></div></div>`;
        const s = ov.querySelector('#st-dsel');
        if (s) s.onchange = () => { keep(); if (s.value === '__all') { G.all.add(o.acc); draw(null); return; } draw(Number(s.value) || null); };
        const keep = () => { ticks = new Set([...ov.querySelectorAll('.st-brs input:checked:not([disabled])')].map((i) => i.value)); };
        ov.querySelector('[data-sx]').onclick = () => done(null);
        ov.querySelector('[data-stadd]').onclick = async () => { keep(); const id = await addDialog(o.acc); draw(id != null ? id : sel, id != null ? 'Store added.' : ''); };
        ov.querySelectorAll('[data-srm]').forEach((b) => b.onclick = () => done({remove: Number(b.dataset.srm)}));
        ov.querySelector('[data-sok]').onclick = () => {
          const v = s ? Number(s.value) : 0;
          keep();
          if (!v) return draw(sel, 'Choose the store, or add it first.');
          if (o.brands && o.brands.length) {
            if (!ticks.size) return draw(v, 'Tick the brand(s) for this store visit.');
            return done({store: v, brands: [...ticks]});
          }
          if (o.fixed && taken.has(o.fixed)) return draw(v, `${o.fixed} is already booked at this store on this day.`);
          done({store: v, brands: o.fixed ? [o.fixed] : []});
        };
      };
      draw(null);
    });
  }

  // ---------- 1. every new visit for a multi-store account asks which store (all booking screens) ----------
  // Wraps the Supabase client so client_visits inserts without a store wait for the choice; cancelling books nothing.
  function wrapClient() {
    const sb = A() && A().sb;
    if (!sb || sb.__st) return;
    const from = sb.from.bind(sb); sOrig.from = from;
    sb.from = (t, ...rest) => {
      const q = from(t, ...rest);
      if (t !== 'client_visits' || !q || typeof q.insert !== 'function') return q;
      const ins = q.insert.bind(q);
      q.insert = (rows, ...more) => {
        const arr = Array.isArray(rows) ? rows : [rows], r0 = arr[0] || {};
        const chain = [];
        const run = async () => {
          await ready().catch(() => {});
          let body = rows;
          if (r0.account && isMulti(r0.account) && !arr.every((r) => r.store_id)) {
            const booked = await dayVisits(r0.account, r0.visit_date, r0.planned_by);
            const r = await storeDialog({acc: r0.account, day: r0.visit_date, booked, fixed: [...new Set(arr.map((x) => x.brand).filter(Boolean))].join(', '), okLabel: 'Book'});
            if (!r || !r.store) return {data: null, error: {message: 'No store chosen, so the visit was not booked.'}};
            body = Array.isArray(rows) ? arr.map((x) => ({...x, store_id: r.store})) : {...rows, store_id: r.store};
            forget();
          }
          let b = ins(body, ...more);
          for (const [k, a] of chain) b = b[k](...a);
          return b;
        };
        const px = new Proxy({}, {get: (_, k) => (k === 'then' ? (ok, bad) => run().then(ok, bad) : (...a) => { chain.push([k, a]); return px; })});
        return px;
      };
      return q;
    };
    sb.__st = true;
  }

  // ---------- 2. a second store on a day that is already booked ----------
  // The booking calendars treat a booked day as "change or remove"; for multi-store accounts a booked day opens this
  // dialog instead: book another store, or remove one of the bookings.
  async function refreshAfter(day) {
    const main = document.getElementById('main');
    if (document.getElementById('fd-root')) { const tab = document.querySelector('nav.tabs [data-ftab]'); if (tab) { tab.click(); return; } }
    if (window.TCVisits) { try { await window.TCVisits.load(day.slice(0, 7)); } catch (e) { /* the page reloads its own visits */ } }
    if (document.querySelector('.cc-dh') && window.TCVisits && main) window.TCVisits.renderCycle(main); else A().render();
  }
  async function another({acc, day, planner, plannerName, brands, fixed, booked, title}) {
    const r = await storeDialog({acc, day, booked, brands: fixed ? null : brands, fixed, canRemove: true, title});
    if (!r) return false;
    const {S} = A();
    if (r.remove) {
      const {error} = await vFrom('client_visits').delete().eq('id', r.remove);
      if (error) { alert('Not removed: ' + error.message); return false; }
    } else {
      const base = {account: acc, visit_date: day, planned_by: planner || S.me.email, planned_name: plannerName || (planner && planner !== S.me.email ? null : S.me.full_name || null), store_id: r.store};
      if (planner && planner !== S.me.email) base.booked_by = S.me.email;
      const {error} = await vFrom('client_visits').insert(r.brands.map((brand) => ({...base, brand})));
      if (error) { alert('Not booked: ' + (/client_visits_unique|duplicate key/i.test(error.message) ? 'that brand is already booked at that store on that day.' : error.message)); return false; }
    }
    forget();
    await refreshAfter(day);
    return true;
  }
  const myBrands = (acc) => [...new Set(((A().S || {}).rows || []).filter((r) => r.account === acc && r.brand).map((r) => r.brand))].sort();
  let lastAcc = null, lastCpDay = null;
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target; if (!t) return;
    const v = t.closest('.vadd[data-vacc]'); if (v) lastAcc = v.dataset.vacc;
    const cp = t.closest('.cp-add[data-cpday], [data-cpd]'); if (cp) lastCpDay = cp.dataset.cpday || cp.dataset.cpd;
    // a) Planning / My month / client dashboard calendar (visits.js), adding dates
    const d = t.closest('.cal.vcal [data-vday]');
    if (d && !d.disabled && d.classList.contains('sel') && window.TCApp) {
      const cal = d.closest('.cal.vcal');
      if (/^Visit dates for /.test(cal.getAttribute('aria-label') || '')) {
        const open = document.querySelector('.vadd[data-vacc][aria-expanded="true"]'), acc = open ? open.dataset.vacc : lastAcc;
        if (acc && isMulti(acc)) {
          e.preventDefault(); e.stopPropagation();
          const day = d.dataset.vday, me = A().S.me.email;
          dayVisits(acc, day, me).then((booked) => another({acc, day, planner: me, brands: myBrands(acc).length ? myBrands(acc) : [...new Set(booked.map((x) => x.brand))], booked}))
            .then((ok) => { if (ok) { const c = document.querySelector('.cal.vcal [data-vclose]'); if (c) c.click(); } });
          return;
        }
      }
    }
    // b) Focus doors calendar (focus.js): one door and brand
    const f = t.closest('.fd-cal [data-fday]');
    if (f && !f.disabled && f.classList.contains('sel') && window.TCApp) {
      const [acc, brand] = String(f.closest('.fd-cal').dataset.key || '').split('|');
      if (acc && isMulti(acc)) {
        e.preventDefault(); e.stopPropagation();
        const day = f.dataset.fday;
        dayVisits(acc, day, null, brand).then((all) => {
          const me = A().S.me.email, mine = all.filter((x) => x.planned_by === me), booked = mine.length ? mine : all.slice(0, 1).length ? all.filter((x) => x.planned_by === all[0].planned_by) : [];
          const p = booked[0] || {};
          return another({acc, day, planner: p.planned_by || me, plannerName: p.planned_name, fixed: brand, booked});
        }).then((ok) => { if (ok) { const c = document.querySelector('.fd-cal [data-fclose]'); if (c) c.click(); } });
      }
    }
  }, true);

  // c) Call cycle ＋ (cycleplus.js): the plan pop-up ticks show the day's bookings; for a multi-store account with
  //    bookings that day, a banner offers "Book another store"
  function cpBanner() {
    document.querySelectorAll('.cp-brs:not([data-stb])').forEach((brs) => {
      brs.dataset.stb = '1';
      const box = brs.closest('.cr-box, .cp-box') || brs.parentNode, meta = box.querySelector('.cp-meta');
      const acc = meta ? meta.textContent.split(' · ')[0].trim() : '';
      if (!acc || !isMulti(acc) || !lastCpDay) return;
      const day = lastCpDay;
      const brands = [...brs.querySelectorAll('input.cp-v')].map((i) => i.value);
      const bookedBr = [...brs.querySelectorAll('input.cp-v:checked')].filter((i) => /Booked on this day|Visited on this day/.test((i.closest('.cp-tk') || {}).textContent || '')).map((i) => i.value);
      const div = document.createElement('div'); div.className = 'st-pick st-cp';
      brs.before(div);
      dayVisits(acc, day).then((all) => {
        const booked = all.filter((v) => bookedBr.includes(v.brand));
        const planner = (booked[0] || {}).planned_by, plannerName = (booked[0] || {}).planned_name;
        const mineDay = planner ? all.filter((v) => v.planned_by === planner) : [];
        div.innerHTML = mineDay.length
          ? `<b>🏬 Multi-store account</b><span>Booked on this day: ${[...new Set(mineDay.map((v) => v.store_id ? storeName(v.store_id) : 'store not chosen'))].map(esc).join(', ')}. The ticks below are those bookings. To book another store on the same day:</span><button type="button" class="btn st-addb" data-stany>🏬 Book another store</button>`
          : '<b>🏬 Multi-store account</b><span>You’ll choose the store when you save.</span>';
        const b = div.querySelector('[data-stany]');
        if (b) b.onclick = async () => {
          const ok = await another({acc, day, planner, plannerName, brands, booked: mineDay});
          if (ok) { const x = document.querySelector('[data-cpx]'); if (x) x.click(); }
        };
      }).catch(() => { div.remove(); });
    });
  }

  // ---------- store names on visit chips (call cycle, Focus doors, My month) ----------
  const vStore = new Map(); let pend = new Set(), chipT;
  function markChips() {
    const btns = document.querySelectorAll('.vchip .vtick[data-vid]:not([data-sti])');
    for (const b of btns) { b.dataset.sti = '1'; const id = Number(b.dataset.vid); if (vStore.has(id)) paint(b, vStore.get(id)); else pend.add(id); }
    if (!pend.size) return;
    clearTimeout(chipT);
    chipT = setTimeout(async () => {
      const ids = [...pend]; pend = new Set();
      try {
        await ready();
        for (let i = 0; i < ids.length; i += 200) {
          const part = ids.slice(i, i + 200);
          const {data} = await A().sb.from('client_visits').select('id,store_id').in('id', part).not('store_id', 'is', null);
          part.forEach((id) => vStore.set(id, null));
          for (const r of data || []) vStore.set(r.id, r.store_id);
        }
      } catch (e) { return; }
      document.querySelectorAll('.vchip .vtick[data-vid]').forEach((b) => { const id = Number(b.dataset.vid); if (vStore.has(id)) paint(b, vStore.get(id)); });
    }, 120);
  }
  function paint(b, sid) {
    const chip = b.closest('.vchip'); if (!chip) return;
    const old = chip.querySelector('.st-ic'); if (old) old.remove();
    if (!sid) return;
    const s = document.createElement('span'); s.className = 'st-ic'; s.textContent = '🏬 ' + short(sid); s.title = 'Store: ' + storeName(sid);
    chip.appendChild(s);
  }

  // ---------- the call report: which store this visit is for ----------
  let lastVid = null;
  window.addEventListener('click', (e) => { const v = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (v) lastVid = Number(v.dataset.vid); }, true);
  async function onReport(box) {
    box.dataset.sti = '1';
    const id = lastVid; if (!id) return;
    await ready().catch(() => {});
    const {data: v} = await A().sb.from('client_visits').select('id,account,store_id').eq('id', id).maybeSingle();
    if (!v || !v.store_id) return;
    const s = G.byId.get(v.store_id); if (!s) return;
    const p = document.createElement('p'); p.className = 'st-cr';
    p.innerHTML = `🏬 Store: <b>${esc(s.name)}</b>${s.address ? `<span>${esc(s.address)}</span>` : ''}`;
    const h = box.querySelector('.cr-h'); if (h) h.after(p); else box.prepend(p);
    box.dataset.stBooked = s.name;
  }
  // check-in wording on a store-booked visit: it is compared with the booked store, not the nearest one
  function fixWording() {
    document.querySelectorAll('.cr-box[data-st-booked] .ci-st span:not([data-stw])').forEach((sp) => {
      sp.dataset.stw = '1';
      if (/nearest saved store/.test(sp.textContent)) sp.textContent = sp.textContent.replace('the nearest saved store', 'the booked store').replace(/ If you are at a store that isn’t saved yet, add it below\./, ' Check you are at the store this visit was booked for.');
    });
  }

  // ---------- watching the page ----------
  let tick = null;
  new MutationObserver(() => {
    if (tick || !window.TCApp || !A().S || !A().S.me) return;
    tick = setTimeout(() => {
      tick = null;
      wrapClient();
      ready().catch(() => {});
      markChips(); cpBanner();
      document.querySelectorAll('.cr-ov:not([data-ci-own]):not(.pr-ov) .cr-box:not([data-sti])').forEach((b) => onReport(b).catch(() => {}));
      fixWording();
    }, 60);
  }).observe(document.body, {childList: true, subtree: true});

  // a booking changed: chips repaint from the database
  const forget = () => { vStore.clear(); document.querySelectorAll('.vchip .vtick[data-sti]').forEach((b) => { delete b.dataset.sti; }); };
  window.TCStores = {ready, isMulti, stores, allStores, repsOf, groupOf, storeName, short, groupName, selectHtml, addDialog, storeDialog, forget};

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '.st-pick{margin:.2rem 0 .7rem;padding:.5rem .6rem;background:#F0EEE9;border-radius:4px;border-left:4px solid #000}',
    '.st-pick label{display:flex;flex-direction:column;gap:.15rem;font-weight:700;font-size:.85rem;margin-bottom:.35rem}.st-pick label span{font-weight:400;font-size:.75rem;color:#4A4A4A}',
    '.st-row{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}.st-sel{flex:1;min-width:12rem;font:inherit;font-size:16px;padding:.4rem;border:1px solid #999;border-radius:3px;background:#fff}',
    '.st-none{margin:0;flex:1;font-size:.85rem;color:#a1150e}.st-addb{min-height:38px;white-space:nowrap}',
    '.st-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:10001;padding:12px}',
    '.st-box{background:#fff;color:#111;border-radius:6px;border-top:4px solid var(--red,#F9423A);width:100%;max-width:460px;max-height:92vh;overflow:auto;padding:16px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.3);text-align:left}',
    '.st-box h3{margin:0;font-size:1.05rem;text-transform:uppercase;letter-spacing:.04em}.st-sub{margin:.3rem 0 .7rem;font-size:.85rem;color:#4A4A4A}',
    '.st-f{display:flex;flex-direction:column;gap:.2rem;font-size:.8rem;font-weight:700;margin:0 0 .5rem}.st-f span{font-weight:400;color:#666}.st-f input{font:inherit;font-size:16px;font-weight:400;padding:.45rem;border:1px solid #999;border-radius:3px}',
    '.st-err{color:#a1150e;font-size:.85rem;min-height:1em;margin:.3rem 0}.st-act{display:flex;justify-content:flex-end;gap:.5rem;flex-wrap:wrap}.st-act .btn{min-height:40px}',
    '.st-bk{margin:0 0 .6rem;font-size:.85rem}.st-bk>b{display:block;font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.2rem}',
    '.st-bkr{display:flex;justify-content:space-between;gap:.5rem;padding:.3rem 0;border-bottom:1px solid #E5E5E5}.st-box .lnk{background:none;border:0;padding:0;color:#F9423A;font:inherit;font-weight:700;cursor:pointer;text-decoration:underline}',
    '.st-ic{display:inline-flex;align-items:center;padding:0 .35rem;font-size:.7rem;border-left:1px solid rgba(255,255,255,.35);white-space:nowrap;max-width:11rem;overflow:hidden;text-overflow:ellipsis}',
    '.st-cr{margin:0 0 .6rem;padding:.4rem .6rem;background:#F0EEE9;border-left:4px solid #000;border-radius:3px;font-size:.9rem}.st-cr span{display:block;font-size:.75rem;color:#4A4A4A}',
    '.st-brs{margin:.2rem 0 .4rem;font-size:.9rem}.st-brs>b{display:block;font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.25rem}.st-brs label{display:flex;gap:.45rem;align-items:center;padding:.3rem 0;border-bottom:1px solid #E5E5E5}.st-brs input{width:20px;height:20px}.st-brs small{color:#6B6B6B}',
    '.st-bkr small{display:block;font-size:.75rem;color:#6B6B6B}.st-cp{display:flex;flex-direction:column;gap:.3rem;font-size:.85rem}.st-cp span{color:#4A4A4A}.st-cp .btn{align-self:flex-start}',
    '@media (max-width:600px){.st-box{padding:14px}.st-act .btn{flex:1}.st-row .btn{width:100%}}',
  ].join('\n');
  document.head.appendChild(css);
})();
