/* Twincare Sales Dashboard: 📍 Check in at the salon (Dec 2026).
   - Opening a visit (call report) or an educator's booking shows "📍 Check in" first. Tapping it asks the phone for its
     location once (not tracked all day) and saves it with the time and the GPS accuracy (database function check_in).
   - Until the user has checked in, the call report (tasks, notes, Save, Quick tick) and the educator's call report are locked.
     Required for reps, managers (Focus doors), prospect visits and educator bookings. In the database the rule starts on the
     date in settings.checkin_from (trigger visit_checkin_required); on screen it applies to visits from that date (or from
     today while that setting is empty).
   - Result: ✅ at the salon = within 100 m of the salon's location once the phone's own accuracy is allowed for (accuracy
     credit capped at 100 m; settings checkin_radius_m / checkin_acc_cap_m); ⚠ too far; ❔ no location (the phone couldn't
     get one: a typed reason is required); 🆕 the first check-in at a salon with no location can save it as the salon's
     location; 🏬 multi-store accounts (store_groups: Dis-Chem, Sorbet corporate, Hair Clinic, Maison Serenite, Bodysense,
     Edge for Men, Style Bar, Partners Hair Design, Arc Store) are one account with many stores: a check-in is at the salon when it is
     within 100 m of ANY saved store, and the nearest store is recorded; a rep at a store that isn't saved yet can add it
     (🆕 new store, shown to managers for review), and anyone can add stores from Google (🏬 button / Manage stores).
     One check-in covers the same salon on the same day for every brand the user booked there.
   - Prospects (PRSP-…): the Google address picked on the prospect is its salon location (database trigger prospect_pin);
     when a prospect is won, its check-ins and location move to the new account.
   - Salon address: set once from Google (📍 button next to "📅 Dates" on Planning, My month, the client dashboard and the
     managers' Focus doors, or in
     the check-in panel) and only changed when someone picks a new address (set_salon_address; every change is logged).
   - Managers see the result as an icon on visit chips and in a "Check-ins" card on Visit exceptions (flagged check-ins,
     completed visits without one, map links, Excel).
   Plugs in without changing other files: it watches for the call report (.cr-ov from callreport.js) and the educator
   booking pop-up (.edu-dlg from educators.js). Uses window.TCApp and TCPlaces (Google address search, educators.js). */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}); };
  const time = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString('en-ZA', {hour: '2-digit', minute: '2-digit'}); };
  const esc = (s) => (A() && A().esc ? A().esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])));
  const me = () => (A() && A().S ? A().S.me : null);
  const mapUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const m = (n) => (n == null ? '' : `${Math.round(Number(n)).toLocaleString('en-ZA')} m`);

  const ST = {
    at_salon: ['✅', 'At the salon', 'ok'], new_pin: ['🆕', 'Salon location saved from this check-in', 'ok'],
    too_far: ['⚠️', 'Too far from the salon', 'bad'], no_location: ['❔', 'No location', 'bad'],
    no_pin: ['❔', 'Salon has no location yet', 'warn'], multi_store: ['🏬', 'Multi-store account: location logged', 'warn'],
    new_store: ['🆕', 'New store added at check-in', 'warn'],
    none: ['⛔', 'Completed without a check-in', 'bad']};
  const FLAGGED = new Set(['too_far', 'no_location', 'no_pin', 'none', 'new_store']);
  const storeOf = (c) => (c ? c.store_name || (c.store_locations && c.store_locations.name) || '' : '');
  const isMgr = () => !!me() && ['admin', 'manager'].includes(me().role);

  // ---------- settings ----------
  let cfgP = null;
  const cfg = () => (cfgP = cfgP || A().sb.rpc('checkin_cfg').then(({data}) => data || {radius: 100, acc_cap: 100}).catch(() => ({radius: 100, acc_cap: 100})));
  const gateFrom = (c) => (c && c.from) || today();

  // ---------- salon pins (address + whether there is a map pin), cached ----------
  const pins = new Map(); // account -> row
  async function loadPins(accs) {
    const need = [...new Set(accs.filter((a) => a && !pins.has(a)))];
    for (let i = 0; i < need.length; i += 300) {
      const {data, error} = await A().sb.rpc('salon_pins', {p_accounts: need.slice(i, i + 300)});
      if (error) throw error;
      for (const r of data || []) pins.set(r.account, r);
    }
    return accs.map((a) => pins.get(a));
  }
  const clientName = (acc) => { const r = ((A().S || {}).rows || []).find((x) => x.account === acc); return r ? r.client : (pins.get(acc) || {}).name || acc; };

  // ---------- the phone's location ----------
  function locate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej({code: 0, message: 'This browser can’t share its location.'});
      navigator.geolocation.getCurrentPosition((p) => res(p.coords), (e) => rej(e), {enableHighAccuracy: true, timeout: 20000, maximumAge: 0});
    });
  }
  function geoHelp(e) {
    if (e && e.code === 1) {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      return 'Location is switched off for the dashboard. ' + (ios
        ? 'On iPhone/iPad: Settings › Privacy & Security › Location Services › Safari Websites › While Using the App, then tap Try again.'
        : 'Tap the lock icon next to the web address › Permissions › Location › Allow, then tap Try again.');
    }
    if (e && e.code === 3) return 'The phone took too long to find its location (weak GPS signal). Step outside or near a window and tap Try again.';
    return 'The phone couldn’t get its location' + (e && e.message ? ` (${e.message})` : '') + '.';
  }

  // ---------- the check-in panel ----------
  // ctx: {kind:'visit'|'edu', id, account, brand, day, done, lockEls: () => [elements], box (container)}
  function lock(ctx, on) {
    for (const el of ctx.lockEls()) { if (!el) continue; if (on) { el.disabled = true; el.dataset.ciLock = '1'; } else if (el.dataset.ciLock) { el.disabled = false; delete el.dataset.ciLock; } }
    ctx.box.classList.toggle('ci-locked', !!on);
  }
  function statusHtml(c, radius) {
    const [ic, lab, cls] = ST[c.status] || ['', c.status, ''];
    const acc = c.accuracy_m != null ? ` (GPS ±${m(c.accuracy_m)})` : '';
    let detail = '';
    const sn = storeOf(c);
    if (c.status === 'at_salon') detail = `${m(c.distance_m)} from ${sn ? esc(sn) : 'the salon'}${acc}.`;
    else if (c.status === 'too_far' && sn) detail = `${m(c.distance_m)} from the nearest saved store (${esc(sn)})${acc}: more than ${m(radius || 100)}. Saved and flagged for your manager. If you are at a store that isn’t saved yet, add it below.`;
    else if (c.status === 'too_far') detail = `${m(c.distance_m)} from the salon’s location${acc}: more than ${m(radius || 100)}. Saved and flagged for your manager. If you are at the salon, move outside or near the entrance and try again, or fix the salon’s address below if it is wrong.`;
    else if (c.status === 'new_store') detail = `${sn ? esc(sn) + ' was' : 'This store was'} added to the account’s stores at this check-in. Your manager sees new stores for review.`;
    else if (c.status === 'no_location') detail = `Reason: ${esc(c.reason || '')}. Flagged for your manager.`;
    else if (c.status === 'multi_store') detail = `This account covers several stores, so there is no single address to compare with. Your location${acc} is saved for your manager.`;
    else if (c.status === 'new_pin') detail = 'This salon had no location, so this check-in became its location.';
    return `<p class="ci-st ci-${cls}"><b>${ic} ${esc(lab)}</b> · checked in ${esc(stamp(c.checked_at))}${c.attempts > 1 ? ` · ${c.attempts} tries` : ''}<br><span>${detail}</span>${c.lat != null ? ` <a href="${mapUrl(c.lat, c.lng)}" target="_blank" rel="noopener noreferrer">Map</a>` : ''}</p>`;
  }
  function addrHtml(ctx, pin) {
    if (ctx.kind === 'edu' && ctx.eduAddr) return `<p class="ci-addr">Salon address: <b>${esc(ctx.eduAddr)}</b>${ctx.eduPin ? '' : ' <span class="mini">(no map pin)</span>'}</p>`;
    if (!ctx.account) return '';
    if (pin && pin.multi) return `<p class="ci-addr">🏬 Multi-store account (${esc(pin.group_name || '')}): <b>${pin.stores} saved store${pin.stores === 1 ? '' : 's'}</b> <button type="button" class="lnk" data-ci="stores">Manage stores</button></p>`;
    const where = pin && pin.has_pin ? (pin.address ? esc(pin.address) : `Map pin from a check-in${pin.pin_set_at ? ', ' + esc(short(pin.pin_set_at)) : ''}`) : '<i>No address yet</i>';
    return `<p class="ci-addr">Salon address: <b>${where}</b> <button type="button" class="lnk" data-ci="addr">${pin && pin.has_pin ? 'Change address' : 'Add address'}</button></p>`;
  }
  async function mount(ctx) {
    const c0 = await cfg();
    const sb = A().sb;
    const q = ctx.kind === 'visit' ? sb.from('visit_checkins').select('*,store_locations(name)').eq('visit_id', ctx.id) : sb.from('visit_checkins').select('*,store_locations(name)').eq('edu_booking_id', ctx.id);
    const [{data: rows}, pinRows] = await Promise.all([q, ctx.account ? loadPins([ctx.account]).catch(() => []) : Promise.resolve([])]);
    let ci = (rows || [])[0] || null;
    const required = !ctx.done && ctx.day >= gateFrom(c0) && ctx.day <= today();
    const draw = (extra = '') => {
      const pin = ctx.account ? pins.get(ctx.account) : null;
      const good = ci && ['at_salon', 'new_pin', 'new_store', 'too_far', 'no_location', 'multi_store', 'no_pin'].includes(ci.status);
      const head = ci ? statusHtml(ci, c0.radius) : ctx.done ? `<p class="ci-st ci-warn"><b>No check-in on this visit</b>${ctx.day < gateFrom(c0) ? ' (completed before check-ins started)' : ''}.</p>` : '';
      const retry = ci && ['too_far', 'no_location', 'no_pin'].includes(ci.status) && !ctx.done;
      const storeOffer = ci && pin && pin.multi && ['no_pin', 'too_far'].includes(ci.status) && ci.lat != null && !ctx.done
        ? `<div class="ci-pin"><p>${ci.status === 'no_pin' ? 'No stores are saved for this account yet.' : 'You are not at a saved store.'} If you are at one of its stores now, add it:</p>
           <label class="ci-f">Store name <input id="ci-sname" maxlength="120" placeholder="e.g. ${esc(String(pin.group_name || '').split(/[(–]/)[0].trim())} Mall of Africa"></label>
           <button type="button" class="btn" data-ci="store">✓ Add this store at my location</button>
           <span class="mini">Saved once for the whole account, for every rep. Managers see stores added at a check-in for review.</span></div>` : '';
      const pinOffer = storeOffer || (ci && ci.status === 'no_pin' && ci.lat != null && ctx.account && !(pin && pin.multi) && !(pin && pin.has_pin)
        ? `<div class="ci-pin"><p>This salon has no saved location. Are you at <b>${esc(ctx.name || clientName(ctx.account))}</b> right now?</p>
           <button type="button" class="btn" data-ci="pin">✓ Yes, save my location as the salon’s location</button>
           <span class="mini">Or use Add address to pick it from Google. It is saved once and only changes when someone picks a new address.</span></div>` : '');
      ctx.box.innerHTML = `<div class="ci-h">📍 Check in${required && !ci ? ' <span class="ci-req">required before the call report</span>' : ''}</div>
        ${head}
        ${!ci && !ctx.done ? `<button type="button" class="btn red ci-go" data-ci="go">📍 Check in</button><span class="mini ci-why">Your phone shares its location once, now. It is not tracked during the day.</span>` : ''}
        ${retry ? '<button type="button" class="btn ghost" data-ci="go">↻ Try again</button>' : ''}
        ${pinOffer}
        <div class="ci-fail" hidden><p class="ci-err"></p><div class="ci-failrow"><button type="button" class="btn ghost" data-ci="go">↻ Try again</button></div>
          <label class="ci-f">Can’t get a location? Say why <textarea rows="2" maxlength="500" id="ci-reason" placeholder="e.g. no signal inside the centre, phone location broken"></textarea></label>
          <button type="button" class="btn" data-ci="nogps">Check in without location</button><span class="mini">Saved and flagged for your manager.</span></div>
        ${addrHtml(ctx, pin)}<p class="ci-msg" aria-live="polite">${extra}</p>`;
      lock(ctx, required && !good);
      bind();
    };
    const msg = (t, err) => { const el = ctx.box.querySelector('.ci-msg'); if (el) { el.textContent = t; el.classList.toggle('bad', !!err); } };
    const send = async (coords, reason) => {
      const {data, error} = await sb.rpc('check_in', {p_visit: ctx.kind === 'visit' ? ctx.id : null, p_edu: ctx.kind === 'edu' ? ctx.id : null,
        p_lat: coords ? coords.latitude : null, p_lng: coords ? coords.longitude : null, p_acc: coords ? coords.accuracy : null, p_reason: reason || null});
      if (error) throw error;
      ci = data; chipCache.clear();
      draw(data.also ? `Also checked in to ${data.also} other visit${data.also === 1 ? '' : 's'} at this salon today.` : '');
    };
    function bind() {
      ctx.box.querySelectorAll('[data-ci]').forEach((b) => b.onclick = async () => {
        const k = b.dataset.ci;
        if (k === 'addr') return addressDialog(ctx.account, ctx.name || clientName(ctx.account), () => draw('Salon address saved.'));
        if (k === 'stores') return storesDialog(ctx.account, () => { pins.delete(ctx.account); loadPins([ctx.account]).then(() => draw('Stores updated. Tap Try again to check in against them.')).catch(() => {}); });
        b.disabled = true;
        try {
          if (k === 'go') {
            b.textContent = 'Finding your location…'; msg('');
            let coords;
            try { coords = await locate(); } catch (e) {
              const f = ctx.box.querySelector('.ci-fail'); f.hidden = false; f.querySelector('.ci-err').textContent = geoHelp(e);
              ctx.box.querySelectorAll('[data-ci="go"]').forEach((x) => { if (x.closest('.ci-fail')) { x.disabled = false; x.textContent = '↻ Try again'; } else x.hidden = true; });
              ctx.box.querySelectorAll('.ci-why').forEach((x) => { x.hidden = true; });
              return;
            }
            await send(coords, null);
          } else if (k === 'nogps') {
            const r = (ctx.box.querySelector('#ci-reason') || {}).value || '';
            if (r.trim().length < 3) { b.disabled = false; return msg('Type why the phone couldn’t get a location.', true); }
            await send(null, r.trim());
          } else if (k === 'store') {
            const nm = ((ctx.box.querySelector('#ci-sname') || {}).value || '').trim();
            if (nm.length < 3) { b.disabled = false; return msg('Type the store’s name.', true); }
            const {error} = await sb.rpc('add_store_from_checkin', {p_checkin: ci.id, p_name: nm}); if (error) throw error;
            pins.delete(ctx.account); await loadPins([ctx.account]);
            const {data} = await sb.from('visit_checkins').select('*,store_locations(name)').eq(ctx.kind === 'visit' ? 'visit_id' : 'edu_booking_id', ctx.id).maybeSingle();
            ci = data || ci; chipCache.clear(); draw(`Saved: ${nm} is now one of the account’s stores.`);
          } else if (k === 'pin') {
            const {error} = await sb.rpc('pin_from_checkin', {p_checkin: ci.id}); if (error) throw error;
            pins.delete(ctx.account); await loadPins([ctx.account]);
            const {data} = await sb.from('visit_checkins').select('*').eq(ctx.kind === 'visit' ? 'visit_id' : 'edu_booking_id', ctx.id).maybeSingle();
            ci = data || ci; chipCache.clear(); draw('Saved: this is now the salon’s location.');
          }
        } catch (e) { b.disabled = false; if (k === 'go') b.textContent = '📍 Check in'; msg('Not saved: ' + (e.message || e), true); }
      });
    }
    draw();
  }

  // ---------- 1. the call report (callreport.js) ----------
  let lastVid = null, lastEdu = null;
  window.addEventListener('click', (e) => {
    const v = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (v) lastVid = Number(v.dataset.vid);
    const b = e.target.closest && e.target.closest('[data-eb], [data-eopen]'); if (b) lastEdu = Number(b.dataset.eb || b.dataset.eopen);
  }, true);
  async function onReport(box) {
    box.dataset.ci = '1';
    const id = lastVid; if (!id) return;
    const {data: v} = await A().sb.from('client_visits').select('id,account,brand,visit_date,visited').eq('id', id).maybeSingle();
    if (!v) return;
    const editable = !!box.querySelector('.cr-tasks');
    if (!editable && !v.visited) return; // future visit, or someone else's: nothing to check in
    const host = document.createElement('section'); host.className = 'ci-box';
    const anchor = box.querySelector('.cr-h'); if (anchor) anchor.after(host); else box.prepend(host);
    await mount({kind: 'visit', id: v.id, account: v.account, brand: v.brand, day: v.visit_date, done: !!v.visited || !editable, box: host,
      lockEls: () => [...box.querySelectorAll('.cr-tasks input, #cr-note, #cr-plan, [data-cr="save"], [data-cr="quick"]')]});
  }

  // ---------- 2. the educator's booking pop-up (educators.js) ----------
  async function onEdu(dlg) {
    dlg.dataset.ci = '1';
    let id = lastEdu;
    if (!id) { const p = new URLSearchParams(location.search).get('edu'); if (p) id = Number(p); }
    if (!id || !dlg.querySelector('[data-ddone]')) return;
    const {data: b} = await A().sb.from('edu_bookings').select('id,account,brand,day,done,kind,address,lat,salon_name,educator_email').eq('id', id).maybeSingle();
    if (!b || b.kind === 'seminar' || b.educator_email !== me().email) return;
    const host = document.createElement('section'); host.className = 'ci-box';
    const h3 = [...dlg.querySelectorAll('h3')].find((h) => /Complete this booking|Call report/.test(h.textContent));
    if (h3) h3.before(host); else dlg.querySelector('.edu-tasks').before(host);
    await mount({kind: 'edu', id: b.id, account: b.account, brand: b.brand, day: b.day, done: !!b.done, box: host, name: b.salon_name,
      eduAddr: b.address, eduPin: b.lat != null, lockEls: () => [...dlg.querySelectorAll('.edu-tasks input, #d-note, [data-ddone]')]});
  }

  // ---------- 3. salon address (Google), set once ----------
  function addressDialog(acc, name, onSaved) {
    const pin = pins.get(acc);
    const ov = document.createElement('div'); ov.className = 'cr-ov ci-ov'; ov.dataset.ciOwn = '1'; ov.style.zIndex = '10000';
    ov.innerHTML = `<div class="cr-box" role="dialog" aria-modal="true" aria-labelledby="ci-at"><div class="cr-h"><h3 id="ci-at">📍 Salon address</h3><p class="cr-sub"><b>${esc(name || acc)}</b> · ${esc(acc)}</p></div>
      ${pin && pin.has_pin ? `<p class="cr-info">Saved now: <b>${pin.address ? esc(pin.address) : 'a map pin from a check-in'}</b>${pin.pin_set_by ? ` · by ${esc(pin.pin_set_by)}` : ''}${pin.pin_set_at ? ', ' + esc(short(pin.pin_set_at)) : ''}. Only change it if it is wrong or the salon has moved.</p>` : '<p class="cr-info">Check-ins are compared with this address (within 100 m). It is saved once and only changes when someone picks a new one.</p>'}
      <label class="cr-f">Salon name or address <span>start typing, then pick the salon from Google’s list</span><input id="ci-ad" maxlength="300" autocomplete="off" placeholder="e.g. ${esc((name || '').split(/[–(]/)[0].trim().slice(0, 40) || 'Salon name, street, town')}"></label>
      <p class="cr-err" id="ci-am" aria-live="polite"></p>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-x>Cancel</button><button type="button" class="btn red" id="ci-as">Save address</button></div></div>`;
    document.body.appendChild(ov);
    const inp = ov.querySelector('#ci-ad'), err = (t) => { ov.querySelector('#ci-am').textContent = t; };
    if (window.TCPlaces) window.TCPlaces.attach(inp);
    const close = () => ov.remove();
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); });
    ov.querySelector('#ci-as').onclick = async (e) => {
      if (!inp.dataset.lat) return err('Pick the salon from Google’s list (start typing and tap a suggestion), so its map pin is saved.');
      e.currentTarget.disabled = true;
      const {error} = await A().sb.rpc('set_salon_address', {p_account: acc, p_address: inp.value, p_lat: Number(inp.dataset.lat), p_lng: Number(inp.dataset.lng)});
      if (error) { e.currentTarget.disabled = false; return err('Not saved: ' + error.message); }
      pins.delete(acc); await loadPins([acc]).catch(() => {});
      close(); markAddr(true); if (onSaved) onSaved();
    };
    setTimeout(() => inp.focus(), 30);
  }
  // multi-store accounts: the account's saved stores; anyone can add one from Google, managers and admins can remove one
  async function storesDialog(acc, onChange) {
    await loadPins([acc]).catch(() => {});
    const p = pins.get(acc); if (!p || !p.multi) return addressDialog(acc, clientName(acc), onChange);
    const ov = document.createElement('div'); ov.className = 'cr-ov ci-ov'; ov.dataset.ciOwn = '1'; ov.style.zIndex = '10000';
    document.body.appendChild(ov);
    let changed = false;
    const close = () => { ov.remove(); if (changed) { pins.delete(acc); markAddr(true); if (onChange) onChange(); } };
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); });
    const draw = async (note = '') => {
      const {data} = await A().sb.from('store_locations').select('id,name,address,lat,lng,source,added_by,added_at').eq('group_code', p.group_code).eq('active', true).order('name');
      const list = data || [];
      ov.innerHTML = `<div class="cr-box" role="dialog" aria-modal="true" aria-labelledby="ci-st"><div class="cr-h"><h3 id="ci-st">🏬 Stores</h3><p class="cr-sub"><b>${esc(p.group_name || acc)}</b> · one account, ${list.length} saved store${list.length === 1 ? '' : 's'}</p></div>
        <p class="cr-info">A check-in counts as at the salon when it is within 100 m of any of these stores. The list is shared by every rep on this account.</p>
        <div class="ci-stores">${list.map((s) => `<div class="ci-srow"><div><b>${esc(s.name)}</b><div class="mini">${esc(s.address || 'Map pin from a check-in')}${s.source === 'checkin' ? ' · 🆕 added at a check-in' : ''}${s.added_by ? ` · ${esc(s.added_by)}` : ''}</div></div>
          <a href="${mapUrl(s.lat, s.lng)}" target="_blank" rel="noopener noreferrer">Map</a>${isMgr() ? `<button type="button" class="lnk" data-sdel="${s.id}">Remove</button>` : ''}</div>`).join('') || '<p class="cr-info"><i>No stores saved yet.</i></p>'}</div>
        <h4 class="ci-h4">Add a store</h4>
        <label class="cr-f">Store name <input id="ci-snm" maxlength="120" placeholder="e.g. ${esc(String(p.group_name || '').split(/[(–]/)[0].trim())} Menlyn"></label>
        <label class="cr-f">Address <span>start typing, then pick the store from Google’s list</span><input id="ci-sad" maxlength="300" autocomplete="off" placeholder="Mall, street or town"></label>
        <p class="cr-err ci-ok-msg" id="ci-sm" aria-live="polite">${esc(note)}</p>
        <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-x>Close</button><button type="button" class="btn red" id="ci-sadd">Add store</button></div></div>`;
      const nm = ov.querySelector('#ci-snm'), ad = ov.querySelector('#ci-sad'), err = (t) => { const e = ov.querySelector('#ci-sm'); e.classList.remove('ci-ok-msg'); e.textContent = t; };
      if (window.TCPlaces) window.TCPlaces.attach(ad, () => { if (!nm.value.trim()) nm.value = ad.value.split(',')[0]; });
      ov.querySelector('#ci-sadd').onclick = async (e) => {
        const btn = e.currentTarget;
        if (nm.value.trim().length < 3) return err('Type the store’s name.');
        if (!ad.dataset.lat) return err('Pick the store from Google’s list (start typing and tap a suggestion), so its map pin is saved.');
        btn.disabled = true;
        const {error} = await A().sb.rpc('add_store', {p_account: acc, p_name: nm.value.trim(), p_address: ad.value, p_lat: Number(ad.dataset.lat), p_lng: Number(ad.dataset.lng)});
        if (error) { btn.disabled = false; return err('Not added: ' + error.message); }
        changed = true; draw(`Added ${nm.value.trim()}.`);
      };
      ov.querySelectorAll('[data-sdel]').forEach((b) => b.onclick = async () => {
        if (!confirm('Remove this store? Check-ins already made stay as they are.')) return;
        const {error} = await A().sb.rpc('remove_store', {p_id: Number(b.dataset.sdel)});
        if (error) return err('Not removed: ' + error.message);
        changed = true; draw('Store removed.');
      });
    };
    await draw();
  }
  // a 📍 button next to every "📅 Dates" button (Planning, My month, client dashboard, Focus doors)
  let addrBusy = false;
  async function markAddr(force) {
    if (addrBusy) return;
    // Planning, My month and client dashboard (data-vacc) and the managers' Focus doors (data-fbook)
    const sel = force ? '.vadd[data-vacc], .vadd[data-fbook]' : '.vadd[data-vacc]:not([data-ci]), .vadd[data-fbook]:not([data-ci])';
    const btns = [...document.querySelectorAll(sel)];
    if (!btns.length) return;
    addrBusy = true;
    try {
      btns.forEach((b) => { b.dataset.ci = '1'; });
      const accOf = (b) => b.dataset.vacc || b.dataset.fbook;
      await loadPins(btns.map(accOf));
      for (const b of btns) {
        const acc = accOf(b), p = pins.get(acc); let x = b.parentNode.querySelector(`.ci-ab[data-ciacc="${CSS.escape(acc)}"]`);
        if (!p) { if (x) x.remove(); continue; }
        if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'ci-ab'; x.dataset.ciacc = acc; if (b.dataset.fname) x.dataset.ciname = b.dataset.fname; b.after(x); }
        if (p.multi) {
          x.classList.toggle('set', p.stores > 0); x.textContent = `🏬 ${p.stores}`;
          x.title = `Multi-store account: ${p.stores} saved store${p.stores === 1 ? '' : 's'} (tap to see or add stores)`;
        } else {
          x.classList.toggle('set', !!p.has_pin);
          x.textContent = p.has_pin ? '📍' : '📍+';
          x.title = p.has_pin ? `Salon address: ${p.address || 'map pin from a check-in'} (tap to change)` : 'Add the salon’s address (Google) for check-ins';
        }
        x.setAttribute('aria-label', x.title);
      }
    } catch (e) { /* the page still works without the address buttons */ }
    addrBusy = false;
  }
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('.ci-ab[data-ciacc]'); if (!x) return;
    e.preventDefault(); e.stopPropagation();
    const p = pins.get(x.dataset.ciacc);
    const nm = clientName(x.dataset.ciacc);
    if (p && p.multi) storesDialog(x.dataset.ciacc); else addressDialog(x.dataset.ciacc, nm !== x.dataset.ciacc ? nm : x.dataset.ciname || nm);
  }, true);

  // ---------- 4. check-in icons on visit chips ----------
  const chipCache = new Map(); let pend = new Set(), chipT;
  function markChips() {
    const btns = document.querySelectorAll('.vchip .vtick[data-vid]:not([data-cii])');
    for (const b of btns) { b.dataset.cii = '1'; const id = Number(b.dataset.vid); if (chipCache.has(id)) paint(b, chipCache.get(id)); else pend.add(id); }
    if (!pend.size) return;
    clearTimeout(chipT);
    chipT = setTimeout(async () => {
      const ids = [...pend]; pend = new Set();
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        const {data} = await A().sb.from('visit_checkins').select('visit_id,status,distance_m,checked_at').in('visit_id', part);
        part.forEach((id) => chipCache.set(id, null));
        for (const r of data || []) chipCache.set(r.visit_id, r);
      }
      document.querySelectorAll('.vchip .vtick[data-vid]').forEach((b) => { const id = Number(b.dataset.vid); if (chipCache.has(id)) paint(b, chipCache.get(id)); });
    }, 150);
  }
  function paint(b, r) {
    const old = b.parentNode.querySelector('.ci-ic'); if (old) old.remove();
    if (!r) return;
    const [ic, lab, cls] = ST[r.status] || ['', '', ''];
    const s = document.createElement('span'); s.className = 'ci-ic ci-' + cls;
    s.textContent = ic; s.title = `Check-in ${time(r.checked_at)}: ${lab}${r.distance_m != null ? ` (${m(r.distance_m)})` : ''}`;
    b.after(s);
  }

  // ---------- 5. Visit exceptions: Check-ins card (managers, executives, admins) ----------
  const X = {p: 'mtd', show: 'flag'};
  async function exceptionsCard() {
    const {S} = A();
    if (!S || !S.me || S.me.role === 'rep' || S.tab !== 'vexc') return;
    const main = document.getElementById('main'); if (!main || !main.querySelector('[data-xp]')) return;
    if (document.getElementById('ci-card')) return;
    const card = document.createElement('section'); card.className = 'card'; card.id = 'ci-card';
    card.innerHTML = '<h2>📍 Check-ins</h2><div class="tc-loading">Loading check-ins…</div>';
    main.appendChild(card);
    await drawCard(card);
  }
  async function drawCard(card) {
    const t = today(), d = dOf(t), mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const from = X.p === 'wtd' ? iso(mon) : t.slice(0, 8) + '01';
    const [{data, error}, c0] = await Promise.all([A().sb.rpc('checkin_report', {p_from: from, p_to: t}), cfg()]);
    if (!document.body.contains(card)) return;
    if (error) { card.innerHTML = `<h2>📍 Check-ins</h2><p class="msg err">${esc(error.message)}</p>`; return; }
    const {S} = A(), brand = S.f && S.f.brand;
    let rows = (data || []).filter((r) => !brand || r.brand === brand);
    // names: clients from the sales data, prospects and educator bookings looked up
    const prs = [...new Set(rows.map((r) => r.account).filter((a) => a && a.startsWith('PRSP-')))];
    const edus = rows.filter((r) => r.kind === 'edu').map((r) => r.ref_id);
    const [pq, eq] = await Promise.all([prs.length ? A().sb.from('prospects').select('code,name').in('code', prs) : {data: []}, edus.length ? A().sb.from('edu_bookings').select('id,salon_name').in('id', edus) : {data: []}]);
    const pn = new Map((pq.data || []).map((x) => [x.code, x.name])), en = new Map((eq.data || []).map((x) => [x.id, x.salon_name]));
    const nameOf = (r) => (r.kind === 'edu' ? en.get(r.ref_id) || r.account || 'Education booking' : r.account && r.account.startsWith('PRSP-') ? (pn.get(r.account) || r.account) + ' (prospect)' : clientName(r.account));
    // one row per person, salon and day (a multi-brand visit is one check-in)
    const seen = new Set(); rows = rows.filter((r) => { const k = [r.kind, r.person, r.account || r.ref_id, r.day, r.status].join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
    const by = new Map();
    for (const r of rows) {
      const k = r.person_name || r.person, x = by.get(k) || {who: k, n: 0, ok: 0, far: 0, nol: 0, nopin: 0, none: 0, multi: 0, newst: 0}; by.set(k, x);
      x.n++; if (r.status === 'at_salon' || r.status === 'new_pin') x.ok++; else if (r.status === 'too_far') x.far++; else if (r.status === 'no_location') x.nol++; else if (r.status === 'no_pin') x.nopin++; else if (r.status === 'none') x.none++; else if (r.status === 'multi_store') x.multi++; else if (r.status === 'new_store') { x.ok++; x.newst++; }
    }
    const sum = [...by.values()].sort((a, b) => (b.far + b.nol + b.none) - (a.far + a.nol + a.none) || a.who.localeCompare(b.who));
    const shown = rows.filter((r) => X.show === 'all' || FLAGGED.has(r.status)).sort((a, b) => (b.day > a.day ? 1 : b.day < a.day ? -1 : 0) || String(a.person_name).localeCompare(String(b.person_name)));
    const pc = (a, b) => (b ? Math.round(a / b * 100) + '%' : '–');
    card.innerHTML = `<h2>📍 Check-ins</h2>
      <p class="note">Each visit is checked in from the phone at the salon. <b>At the salon</b> = within ${m(c0.radius)} of the salon’s saved location once the phone’s GPS accuracy is allowed for. <b>Too far</b>, <b>No location</b> (typed reason) and <b>Completed without a check-in</b> are flagged. <b>No salon location</b> = the salon had no address yet, so the distance couldn’t be checked: add one with 📍 on Planning or the client. <b>🆕 New store</b> = a rep added a store of a multi-store account at their check-in (counted as at the salon; check it looks right). ${c0.from ? `Required from ${esc(short(c0.from))}.` : '<b>Preview:</b> check-ins are not yet required in the live system.'}</p>
      <div class="filters"><div class="chips" role="group" aria-label="Period">${[['wtd', 'Week to date'], ['mtd', 'Month to date']].map(([k, l]) => `<button type="button" data-cip="${k}" class="${X.p === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="chips" role="group" aria-label="Show">${[['flag', 'Flagged only'], ['all', 'All check-ins']].map(([k, l]) => `<button type="button" data-cis="${k}" class="${X.show === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <span class="sp"></span><button type="button" class="btn ghost" data-cix="1">⬇ Excel</button></div>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Person</th><th>Check-ins</th><th>✅ At salon</th><th>⚠️ Too far</th><th>❔ No location</th><th>❔ No salon location</th><th>🆕 New stores</th><th>⛔ Without check-in</th><th>At salon %</th></tr></thead><tbody>
        ${sum.map((x) => `<tr><td class="l">${esc(x.who)}</td><td>${x.n}</td><td>${x.ok}</td><td class="${x.far ? 'ci-bad' : ''}">${x.far}</td><td class="${x.nol ? 'ci-bad' : ''}">${x.nol}</td><td>${x.nopin}</td><td>${x.newst}</td><td class="${x.none ? 'ci-bad' : ''}">${x.none}</td><td>${pc(x.ok, x.n - x.nopin)}</td></tr>`).join('') || '<tr><td class="l" colspan="9">No check-ins in this period yet.</td></tr>'}
      </tbody></table></div>
      <h3 class="h3">${X.show === 'all' ? 'All check-ins' : 'Flagged'} (${shown.length})</h3>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Person</th><th class="l">Salon</th><th class="l">Brand</th><th class="l">Result</th><th>Distance</th><th class="l">Time · reason</th><th class="l">Map</th></tr></thead><tbody>
        ${shown.slice(0, 500).map((r) => { const [ic, lab] = ST[r.status] || ['', r.status]; return `<tr><td class="l">${esc(short(r.day))}</td><td class="l">${esc(r.person_name || r.person)}</td><td class="l">${esc(nameOf(r))}<div class="mini">${esc(r.account || '')}${r.store_name ? ` · 🏬 ${esc(r.store_name)}` : ''}</div></td><td class="l">${esc(r.brand || '')}</td><td class="l">${ic} ${esc(lab)}${r.attempts > 1 ? `<div class="mini">${r.attempts} tries (first: ${esc((ST[r.first_status] || [])[1] || r.first_status)})</div>` : ''}</td><td>${r.distance_m != null ? m(r.distance_m) : '–'}${r.accuracy_m != null ? `<div class="mini">±${m(r.accuracy_m)}</div>` : ''}</td><td class="l">${r.checked_at ? esc(stamp(r.checked_at)) : ''}${r.reason ? `<div class="mini">${esc(r.reason)}</div>` : ''}</td><td class="l">${r.lat != null ? `<a href="${mapUrl(r.lat, r.lng)}" target="_blank" rel="noopener noreferrer">Map</a>` : '–'}</td></tr>`; }).join('') || `<tr><td class="l" colspan="8">${X.show === 'all' ? 'No check-ins in this period.' : 'Nothing flagged in this period. 👍'}</td></tr>`}
      </tbody></table></div>`;
    card.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.cip) { X.p = b.dataset.cip; await drawCard(card); }
      else if (b.dataset.cis) { X.show = b.dataset.cis; await drawCard(card); }
      else if (b.dataset.cix) xlsx(rows, sum, nameOf, from, t);
    };
  }
  function xlsx(rows, sum, nameOf, from, to) {
    const XL = window.XLSX; if (!XL) return;
    const wb = XL.utils.book_new();
    const head = ['Date', 'Person', 'Salon', 'Account', 'Store', 'Brand', 'Result', 'Distance (m)', 'GPS accuracy (m)', 'Checked in', 'Reason', 'Tries', 'Map'];
    const data = rows.map((r) => [r.day, r.person_name || r.person, nameOf(r), r.account || '', r.store_name || '', r.brand || '', (ST[r.status] || [])[1] || r.status,
      r.distance_m == null ? '' : Number(r.distance_m), r.accuracy_m == null ? '' : Number(r.accuracy_m), r.checked_at ? new Date(r.checked_at).toLocaleString('en-ZA') : '', r.reason || '', r.attempts || '', r.lat != null ? mapUrl(r.lat, r.lng) : '']);
    const ws = XL.utils.aoa_to_sheet([[`Twincare check-ins ${from} to ${to}`], [], head, ...data]);
    ws['!cols'] = [12, 22, 34, 12, 24, 16, 30, 12, 14, 18, 40, 6, 50].map((w) => ({wch: w}));
    XL.utils.book_append_sheet(wb, ws, 'Check-ins');
    const ws2 = XL.utils.aoa_to_sheet([['Person', 'Check-ins', 'At salon', 'Too far', 'No location', 'No salon location', 'New stores', 'Without check-in'], ...sum.map((x) => [x.who, x.n, x.ok, x.far, x.nol, x.nopin, x.newst, x.none])]);
    ws2['!cols'] = [{wch: 26}, ...Array(7).fill({wch: 14})];
    XL.utils.book_append_sheet(wb, ws2, 'By person');
    XL.writeFile(wb, `Twincare check-ins ${from} to ${to}.xlsx`);
  }

  // ---------- watching the page ----------
  let tick = null;
  new MutationObserver(() => {
    if (tick || !window.TCApp || !A().S || !A().S.me) return;
    tick = setTimeout(() => {
      tick = null;
      document.querySelectorAll('.cr-ov:not([data-ci-own]) .cr-box:not([data-ci])').forEach((b) => onReport(b).catch((e) => console.warn('Check-in:', e)));
      document.querySelectorAll('.edu-dlg:not([data-ci])').forEach((d) => { if (d.querySelector('[data-ddone]')) onEdu(d).catch((e) => console.warn('Check-in:', e)); });
      markChips(); markAddr(); exceptionsCard().catch((e) => console.warn('Check-ins card:', e));
    }, 40);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCCheckin = {addressDialog, loadPins};

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '.ci-box [hidden]{display:none!important}',
    '.ci-box{border:1px solid #E5E5E5;border-left:5px solid #000;border-radius:4px;padding:.55rem .75rem .6rem;margin:0 0 .75rem;background:#fff}',
    '.ci-h{font-weight:700;font-size:.85rem;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.4rem;display:flex;flex-wrap:wrap;gap:.2rem .6rem;align-items:baseline}',
    '.ci-req{font-weight:400;text-transform:none;letter-spacing:0;font-size:.75rem;color:#DA291C}',
    '.ci-go{width:100%;min-height:48px;font-size:1rem}.ci-why{display:block;margin-top:.3rem}',
    '.ci-st{margin:.1rem 0 .45rem;padding:.4rem .6rem;border-radius:3px;font-size:.85rem;background:#f4f4f4}.ci-st span{font-size:.8rem}',
    '.ci-st.ci-ok{background:#e7f4ea;color:#1f5c2e}.ci-st.ci-bad{background:#fde3e1;color:#a1150e}.ci-st.ci-warn{background:#fff6dd;color:#6b5000}.ci-st a{color:inherit;font-weight:700}',
    '.ci-pin{margin:.3rem 0 .5rem;padding:.45rem .6rem;background:#F0EEE9;border-radius:3px;font-size:.85rem}.ci-pin p{margin:0 0 .4rem}.ci-pin .btn{min-height:42px;margin-bottom:.3rem}',
    '.ci-fail{margin:.3rem 0}.ci-err{color:#a1150e;font-size:.85rem;margin:.2rem 0 .4rem}.ci-failrow{margin-bottom:.5rem}',
    '.ci-f{display:flex;flex-direction:column;gap:.25rem;font-size:.8rem;font-weight:700;margin:.2rem 0 .4rem}.ci-f textarea{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem;border:1px solid #999;border-radius:3px}',
    '.ci-addr{font-size:.8rem;margin:.45rem 0 0;color:#4A4A4A}.ci-addr .lnk{background:none;border:0;padding:0;color:#F9423A;font:inherit;font-weight:700;cursor:pointer;text-decoration:underline}',
    '.ci-msg{font-size:.8rem;margin:.3rem 0 0;color:#1f5c2e;min-height:0}.ci-msg.bad{color:#a1150e}.ci-box .mini{font-size:.72rem;color:#6B6B6B}',
    '.cr-box:has(.ci-locked) .cr-tasks,.cr-box:has(.ci-locked) .cr-f:not(.ci-f),.edu-dlg:has(.ci-locked) .edu-tasks,.edu-dlg:has(.ci-locked) #d-note{opacity:.45}',
    '.ci-ab{font:inherit;font-size:.75rem;border:1px dashed #999;background:#fff;border-radius:3px;padding:.2rem .35rem;cursor:pointer;white-space:nowrap;color:#4A4A4A}',
    '.ci-ab.set{border-style:solid;border-color:#000;color:#000}.ci-ab:hover{border-color:var(--red,#F9423A);color:var(--red,#F9423A)}',
    '.ci-ic{display:inline-flex;align-items:center;padding:0 .3rem;font-size:.72rem;border-left:1px solid rgba(255,255,255,.35);white-space:nowrap;cursor:default}',
    '#ci-card .filters{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.4rem 0 .6rem}#ci-card .filters .sp{flex:1}#ci-card td.ci-bad{color:#a1150e;font-weight:700}',
    '#ci-card .chips button{font:inherit;font-size:.8rem;border:1px solid #000;background:#fff;padding:.3rem .6rem;cursor:pointer}#ci-card .chips button.on{background:#000;color:#fff}',
    '.ci-stores{margin:.2rem 0 .6rem;border-top:1px solid #E5E5E5}.ci-srow{display:flex;gap:.6rem;align-items:center;padding:.45rem 0;border-bottom:1px solid #E5E5E5;font-size:.85rem}.ci-srow>div{flex:1;min-width:0}.ci-srow .mini{font-size:.72rem;color:#6B6B6B}.ci-srow a{color:#000;font-weight:700;font-size:.8rem}',
    '.ci-h4{margin:.6rem 0 .3rem;font-size:.8rem;text-transform:uppercase;letter-spacing:.04em}.ci-ov .lnk,.ci-box .lnk{background:none;border:0;padding:0;color:#F9423A;font:inherit;font-weight:700;cursor:pointer;text-decoration:underline}',
    '.ci-ok-msg{color:#1f5c2e!important}',
    '.ci-pin .ci-f input{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem;border:1px solid #999;border-radius:3px}',
    '@media (max-width:600px){.ci-box{padding:.5rem .6rem}.ci-pin .btn,.ci-fail .btn{width:100%}#ci-card .filters .btn{width:100%}}',
  ].join('\n');
  document.head.appendChild(css);
})();
