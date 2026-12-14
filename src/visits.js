/* Twincare Sales Dashboard: client visits, call cycle and visit exceptions.
   - Planning list, My month and the client dashboard: plan one or more visit dates per client from a drop-down calendar
     (working days only: weekends, SA public holidays and admin-declared extra holidays are blocked), change a date
     (the first planned date is kept as the original, so the move shows as Rescheduled), and tick visits as done.
   - Call cycle tab: the month as a calendar of planned visits per working day, plus a by-client list.
   - Visit exceptions tab (managers, executives, admins): planned vs visited for week to date, month to date or chosen dates,
     with rep and brand filters, summary by rep, detail and Excel download.
   - Excel export: visit columns on Client planning and a Visits sheet.
   - Brands: when a client buys more than one of the user's brands, picking a date asks which brands the visit is for
     (tick boxes, none ticked to start); each ticked brand becomes its own visit. Visit chips are filled in the brand's
     colour (settings.brand_colours, fixed per brand) and show their status as an icon: ○ planned, ↻ rescheduled,
     ✓ visited, ! missed.
   - Prospect accounts (prospects.js): salons that aren't customers yet (codes PRSP-0001…) show on the Call cycle and My month,
     marked PROSPECT (dashed outline + red tag), with their own "Prospect accounts" card to add, book and open them.
   Rep call cycles hold rep bookings only: visits booked by a manager or admin (planned_by not a rep login) are left out of the
     Planning, My month and Call cycle views, the Call cycle PDF, Visit exceptions and the Excel export; they show on that
     manager's own call cycle (Focus doors) and on the client dashboard for managers and admins.
   Data: table client_visits (row-level security: reps see only their own visits). Uses window.TCApp, TCPlan, TCPlan2, TCProspects. */
(() => {
  'use strict';
  const A = () => window.TCApp, P2 = () => window.TCPlan2;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const dOf = (s) => new Date(s + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const longD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const shiftYm = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
  const monday = (s) => { const d = dOf(s), k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return iso(d); };

  // why a day can't be booked (null = working day)
  function blocked(s) {
    const d = dOf(s), dw = d.getDay();
    if (dw === 0 || dw === 6) return 'Weekend';
    const p = P2();
    if (p && p.holidays(d.getFullYear()).has(s)) return 'Public holiday';
    if (p && p.extraHolidays().has(s)) return 'Public holiday (declared)';
    return null;
  }
  // done = ticked; missed = date passed, not ticked; resched = moved, still to come; plan = still to come
  const status = (v) => (v.visited ? 'done' : v.visit_date < today() ? 'missed' : v.original_date ? 'resched' : 'plan');
  const LABEL = {done: 'Visited', missed: 'Missed', resched: 'Rescheduled', plan: 'Planned'};
  const ICON = {done: '✓', missed: '!', resched: '↻', plan: '○'};
  const canEdit = (v) => { const {S} = A(); return v.planned_by === S.me.email || S.me.role !== 'rep'; };

  // ---------- brand colours (one fixed colour per brand, readable with white text) ----------
  const FALLBACK = ['#1D4E89', '#2E7D32', '#6A1B9A', '#00695C', '#AD1457', '#8A6100', '#283593', '#A84300', '#37474F', '#880E4F'];
  let bcCache = null;
  function brandColours() {
    const {S} = A(), raw = (S && S.settings && S.settings.brand_colours) || '';
    if (bcCache && bcCache.raw === raw) return bcCache.map;
    let map = {}; try { map = JSON.parse(raw || '{}') || {}; } catch (e) { map = {}; }
    bcCache = {raw, map}; return map;
  }
  const brandColour = (b) => {
    if (!b) return '#6B6B6B';
    const m = brandColours(); if (m[b]) return m[b];
    let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return FALLBACK[h % FALLBACK.length];
  };
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // prospect accounts (prospects.js): not customers yet; booked, reported and noted like clients, marked PROSPECT
  const PX = () => window.TCProspects;
  const isP = (acc) => /^PRSP-\d+$/.test(String(acc || ''));
  const nameOf = (acc) => (isP(acc) && PX() ? PX().name(acc) : null) || (A().S.rows.find((r) => r.account === acc) || {}).client || acc;
  const pTag = '<em class="vp-tag">PROSPECT</em>';
  // brands a new visit can be for: the user's brands this client buys (only the filtered brand when one is chosen); a prospect's own brands
  const brandOptions = (acc) => {
    const {S} = A(), bs = isP(acc) ? (PX() ? PX().brandsFor(acc) : []) : window.TCBrandScope ? window.TCBrandScope.brandsFor(acc) : [], fb = S.f && S.f.brand;
    return fb ? (bs.includes(fb) ? [fb] : []) : bs;
  };
  const who = (v) => v.planned_name || v.planned_by;

  // ---------- data ----------
  const V = {month: null, list: []};
  // multi-store accounts: the store a visit was booked for (stores.js), for the call cycle PDF and Visit exceptions Excel
  const stName = (v) => (v && v.store_id && window.TCStores ? window.TCStores.storeName(v.store_id) : '');
  const stShort = (v) => (v && v.store_id && window.TCStores ? ' @ ' + window.TCStores.short(v.store_id) : '');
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
  const sortV = (l) => l.sort((a, b) => a.visit_date.localeCompare(b.visit_date) || a.id - b.id);
  async function load(month) {
    const list = await pageAll(() => A().sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id'));
    V.month = month; V.list = list;
    return list;
  }
  const forAcc = (acc) => V.list.filter((v) => v.account === acc);
  // rep logins (rpc rep_login_emails): only their bookings belong on a rep's call cycle and in rep figures
  let repSet = null;
  async function loadReps() {
    if (repSet) return repSet;
    const {data, error} = await A().sb.rpc('rep_login_emails');
    if (error) throw error;
    repSet = new Set((data || []).map((x) => String((x && x.email) || x || '').toLowerCase()));
    return repSet;
  }
  const byRep = (v) => !!repSet && repSet.has(String(v.planned_by || '').toLowerCase());
  const friendly = (err) => (/client_visits_unique|duplicate key/i.test(err.message) ? 'That client already has a visit for that brand on that date.' : /weekday/i.test(err.message) ? 'Visits can only be on working days.' : err.message);
  // one visit per brand; with no brand given, brandscope.js fills it (Brand filter, the only brand, or asks)
  async function add(acc, day, brands = []) {
    const {S, sb} = A();
    const base = {account: acc, visit_date: day, planned_by: S.me.email, planned_name: S.me.full_name || null};
    const rows = brands.length ? brands.map((brand) => ({...base, brand})) : [base];
    const {data, error} = await sb.from('client_visits').insert(rows.length === 1 ? rows[0] : rows).select();
    if (error) throw new Error(friendly(error));
    V.list.push(...(Array.isArray(data) ? data : data ? [data] : [])); sortV(V.list);
  }
  async function remove(v) {
    const {error} = await A().sb.from('client_visits').delete().eq('id', v.id);
    if (error) throw new Error(friendly(error));
    V.list = V.list.filter((x) => x.id !== v.id);
  }
  async function toggleDone(v) {
    const {S, sb} = A(), on = !v.visited;
    const patch = {visited: on, visited_at: on ? new Date().toISOString() : null, visited_by: on ? S.me.email : null};
    const {error} = await sb.from('client_visits').update(patch).eq('id', v.id);
    if (error) throw new Error(friendly(error));
    Object.assign(v, patch);
  }
  // change date: keep the first planned date as the original (moving back to it clears the reschedule)
  async function move(v, day) {
    const {S, sb} = A();
    const orig = v.original_date || v.visit_date, back = day === orig;
    const patch = {visit_date: day, original_date: back ? null : orig, rescheduled_at: back ? null : new Date().toISOString(), rescheduled_by: back ? null : S.me.email, reschedule_count: back ? 0 : (v.reschedule_count || 0) + 1};
    const {data, error} = await sb.from('client_visits').update(patch).eq('id', v.id).select().single();
    if (error) throw new Error(friendly(error));
    Object.assign(v, data);
    if (V.month && v.month !== V.month) V.list = V.list.filter((x) => x.id !== v.id); else sortV(V.list);
    return v;
  }

  // ---------- chips (one per visit date) ----------
  function chip(v, opts = {}) {
    const {esc, S} = A();
    const st = status(v), ed = canEdit(v), past = v.visit_date <= today();
    const by = opts.who && v.planned_by !== S.me.email ? ` · ${who(v)}` : '';
    const orig = v.original_date ? ` (moved from ${short(v.original_date)}${v.rescheduled_by ? ' by ' + v.rescheduled_by : ''})` : '';
    const tip = `${opts.label ? opts.label + ': ' : ''}${v.brand ? v.brand + ' · ' : ''}${longD(v.visit_date)}: ${LABEL[st]}${orig}${v.visited && v.visited_by ? ' (ticked by ' + v.visited_by + ')' : ''}${ed ? (past ? ' — click to ' + (v.visited ? 'untick' : 'tick as visited') : ' — can be ticked from the visit day') : ''}`;
    const text = opts.label ? esc(opts.label) : esc(short(v.visit_date));
    return `<span class="vchip vb v-${st}${isP(v.account) ? ' vprosp' : ''}" style="--bc:${brandColour(v.brand)}"><button type="button" class="vtick" data-vid="${v.id}" title="${esc((isP(v.account) ? 'PROSPECT · ' : '') + tip)}" ${ed && past ? '' : 'aria-disabled="true"'}><i class="vst vst-${st}" aria-hidden="true">${ICON[st]}</i>${opts.ptag && isP(v.account) ? pTag : ''}${text}${by ? `<small>${esc(by)}</small>` : ''}${v.original_date && !opts.label ? `<small>was ${esc(short(v.original_date))}</small>` : ''}</button>${ed && !v.visited ? `<button type="button" class="vmove" data-vmove="${v.id}" title="Change date" aria-label="Change date of ${esc(short(v.visit_date))}">↻</button><button type="button" class="vdel" data-vdel="${v.id}" title="Remove this visit" aria-label="Remove ${esc(short(v.visit_date))}">×</button>` : ''}</span>`;
  }
  function chipsHtml(acc, opts = {}) {
    const {esc} = A();
    const vs = forAcc(acc).filter((v) => !opts.rep || byRep(v));
    return `<div class="vchips">${vs.map((v) => chip(v, opts)).join('')}<button type="button" class="vadd" data-vacc="${esc(acc)}" aria-haspopup="dialog" title="Choose visit dates">📅 ${vs.length ? 'Dates' : 'Add dates'} ▾</button></div>`;
  }
  // one delegated handler per container; repaint(acc) redraws after a change; month() = the month the add-calendar opens on
  function bindChips(root, month, repaint, say, find = (id) => V.list.find((x) => x.id === id)) {
    if (root.dataset.vbound) return; root.dataset.vbound = '1';
    root.addEventListener('click', async (e) => {
      const add_ = e.target.closest('.vadd'), tick = e.target.closest('.vtick'), del = e.target.closest('.vdel'), mv = e.target.closest('.vmove');
      if (!add_ && !tick && !del && !mv) return;
      e.preventDefault(); e.stopPropagation();
      try {
        if (add_) return openCal(add_, {mode: 'add', acc: add_.dataset.vacc, month: typeof month === 'function' ? month() : month}, repaint, say);
        const el = tick || del || mv, id = Number(el.dataset.vid || el.dataset.vdel || el.dataset.vmove), v = find(id);
        if (!v || !canEdit(v)) return;
        if (mv) return openCal(mv, {mode: 'move', v, acc: v.account, month: v.visit_date.slice(0, 7)}, repaint, say);
        if (tick) {
          if (v.visit_date > today()) { say && say(`A visit can be ticked from ${short(v.visit_date)}. Use ↻ to change the date.`); return; }
          await toggleDone(v); say && say(v.visited ? `Ticked ${short(v.visit_date)} as visited.` : `Unticked ${short(v.visit_date)}.`);
        } else { if (!confirm(`Remove the visit on ${short(v.visit_date)}? To keep a record of the change, use ↻ Change date instead.`)) return; await remove(v); say && say(`Removed ${short(v.visit_date)}.`); }
        repaint(v.account);
      } catch (err) { say && say('Not saved: ' + err.message, true); }
    });
  }

  // ---------- drop-down calendar: add (multi-select) or change date ----------
  let pop = null, popCtx = null;
  function closeCal() { if (pop) { pop.remove(); pop = null; } if (popCtx && popCtx.btn) popCtx.btn.setAttribute('aria-expanded', 'false'); popCtx = null; }
  function openCal(btn, ctx, repaint, say) {
    const same = popCtx && popCtx.btn === btn; closeCal(); if (same) return;
    const {esc, S} = A();
    popCtx = {btn}; let view = ctx.month, pick = null; // pick = day whose brands are being chosen
    pop = document.createElement('div'); pop.className = 'cal vcal'; pop.setAttribute('role', 'dialog');
    const client = nameOf(ctx.acc) + (isP(ctx.acc) ? ' (PROSPECT)' : '');
    pop.setAttribute('aria-label', (ctx.mode === 'move' ? 'Change visit date for ' : 'Visit dates for ') + client);
    document.body.appendChild(pop); btn.setAttribute('aria-expanded', 'true');
    const paint = (note) => {
      const [y, m] = view.split('-').map(Number), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
      const mineList = (ctx.mode === 'move' ? [] : forAcc(ctx.acc)).filter((v) => v.planned_by === S.me.email);
      const mine = new Map(); for (const v of mineList) { if (!mine.has(v.visit_date)) mine.set(v.visit_date, []); mine.get(v.visit_date).push(v); }
      const cands = ctx.mode === 'add' ? brandOptions(ctx.acc) : [], multi = cands.length > 1;
      if (pick) return pickBrands(note, mine, cands);
      const others = new Map(); if (ctx.mode === 'add') for (const v of forAcc(ctx.acc)) if (v.planned_by !== S.me.email) others.set(v.visit_date, who(v));
      let cells = ''; for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
      for (let d = 1; d <= days; d++) {
        const s = `${view}-${pad(d)}`, why = blocked(s), vl = mine.get(s) || [], v = vl[0], cur = ctx.mode === 'move' && s === ctx.v.visit_date, org = ctx.mode === 'move' && s === ctx.v.original_date;
        const cls = ['cal-day', v || cur ? 'sel' : '', v && vl.every((x) => x.visited) ? 'vdone' : '', others.has(s) ? 'voth' : '', org ? 'vorig' : '', s === today() ? 'vtoday' : ''].filter(Boolean).join(' ');
        const brandsOn = vl.map((x) => x.brand || 'Brand not set').join(', ');
        const tip = why ? `${why}: no visits` : cur ? 'Current date' : org ? 'Original date: picking it undoes the reschedule' : ctx.mode === 'move' ? 'Move the visit here' : multi ? (v ? `Planned: ${brandsOn}. Click to change the brands` : (others.has(s) ? `Also planned by ${others.get(s)}. ` : '') + 'Click to choose the brands') : v ? (v.visited ? 'Visited (untick it before removing)' : 'Planned: click to remove') : others.has(s) ? `Also planned by ${others.get(s)}` : 'Click to add';
        const dots = vl.length ? `<span class="cal-dots">${vl.map((x) => `<i style="background:${brandColour(x.brand)}"></i>`).join('')}</span>` : '';
        cells += `<button type="button" class="${cls}" data-vday="${s}" ${why || cur ? 'disabled' : ''} title="${esc(tip)}" aria-label="${d} ${MON[m - 1]}${why ? ', ' + why : v ? ', planned: ' + esc(brandsOn) : cur ? ', planned' : ''}"${v || cur ? ' aria-pressed="true"' : ''}>${d}${dots}</button>`;
      }
      const head = ctx.mode === 'move' ? `Change ${esc(short(ctx.v.visit_date))}${ctx.v.original_date ? ` (originally ${esc(short(ctx.v.original_date))})` : ''} to…` : `${esc(MON[m - 1])} ${y}`;
      pop.innerHTML = `<div class="vcal-head"><b>${head}</b><span class="vcal-cl">${esc(client)}</span></div>
        ${ctx.mode === 'move' ? `<div class="cal-head"><button type="button" class="cal-nav" data-vnav="-1" aria-label="Previous month">‹</button><b class="vcal-m">${esc(MON[m - 1])} ${y}</b><button type="button" class="cal-nav" data-vnav="1" aria-label="Next month">›</button></div>` : ''}
        <div class="cal-grid">${DOW.map((x) => `<span class="cal-dow">${x}</span>`).join('')}${cells}</div>
        <p class="cal-foot">${note ? `<b>${esc(note)}</b><br>` : ''}${ctx.mode === 'move' ? 'Pick the new working day. The original date is kept, so the visit shows as Rescheduled (not missed).' : (multi ? `This client buys ${cands.length} of your brands: tap a working day, then tick the brands the visit is for (each brand becomes its own visit).` : 'Tap working days to add or remove visit dates; pick as many as you need.') + ' Use ↻ on a date to change it.'}${ctx.mode === 'add' && S.me.role !== 'rep' ? ' Visits you book are your own: they show on your call cycle on Focus doors, not on the rep’s.' : ''} Weekends and SA public holidays are blocked. Saves straight away.</p>
        <div class="vcal-foot"><span>${ctx.mode === 'move' ? '' : `${mine.size} date${mine.size === 1 ? '' : 's'} planned${mineList.length > mine.size ? ` · ${mineList.length} visits` : ''}`}</span><button type="button" class="btn" data-vclose>${ctx.mode === 'move' ? 'Cancel' : 'Done'}</button></div>`;
      pop.querySelectorAll('[data-vnav]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); view = shiftYm(view, Number(b.dataset.vnav)); paint(); });
      pop.querySelectorAll('[data-vday]').forEach((b) => b.onclick = async (e) => {
        e.stopPropagation();
        const s = b.dataset.vday;
        b.disabled = true;
        try {
          if (ctx.mode === 'move') {
            const was = ctx.v.visit_date; await move(ctx.v, s); closeCal();
            say && say(ctx.v.original_date ? `Moved ${short(was)} to ${short(s)} (shows as rescheduled from ${short(ctx.v.original_date)}).` : `Moved back to the original date, ${short(s)}.`);
            repaint(ctx.acc); return;
          }
          if (multi) { pick = s; return paint(); } // choose the brands for this day
          const v = (mine.get(s) || [])[0];
          if (v && v.visited) return paint('Untick the visit before removing it.');
          if (v) await remove(v); else await add(ctx.acc, s, cands.length === 1 ? cands : []); paint(); repaint(ctx.acc);
        } catch (err) { paint('Not saved: ' + err.message); }
      });
      pop.querySelector('[data-vclose]').onclick = (e) => { e.stopPropagation(); closeCal(); btn.focus(); };
      place();
    };
    // tick boxes for the brands of one day: ticked = a visit for that brand (visited ones can't be unticked)
    const pickBrands = (note, mine, cands) => {
      const vl = mine.get(pick) || [], have = new Map(vl.filter((x) => x.brand).map((x) => [x.brand, x]));
      const all = [...new Set([...cands, ...have.keys()])];
      pop.innerHTML = `<div class="vcal-head"><b>${esc(short(pick))}: which brands?</b><span class="vcal-cl">${esc(client)}</span></div>
        <p class="cal-foot">Tick each brand this visit is for. Each brand becomes its own visit on the call cycle, in that brand’s colour.</p>
        <div class="vbr-list" role="group" aria-label="Brands">${all.map((bn) => { const x = have.get(bn), lock = x && x.visited; return `<label class="vbr" style="--bc:${brandColour(bn)}"><input type="checkbox" value="${esc(bn)}" ${x ? 'checked' : ''} ${lock ? 'disabled' : ''}><i aria-hidden="true"></i><span>${esc(bn)}</span>${lock ? '<small>visited</small>' : x ? '<small>booked</small>' : ''}</label>`; }).join('')}</div>
        <p class="cal-foot vbr-note" aria-live="polite">${note ? `<b>${esc(note)}</b>` : ''}</p>
        <div class="vcal-foot"><button type="button" class="btn ghost" data-vback>Back</button><button type="button" class="btn red" data-vsave>Save</button></div>`;
      pop.querySelector('[data-vback]').onclick = (e) => { e.stopPropagation(); pick = null; paint(); };
      pop.querySelector('[data-vsave]').onclick = async (e) => {
        e.stopPropagation();
        const want = new Set([...pop.querySelectorAll('.vbr input:checked')].map((i) => i.value));
        const toAdd = all.filter((bn) => want.has(bn) && !have.has(bn)), toDel = vl.filter((x) => x.brand && !want.has(x.brand) && !x.visited);
        if (!toAdd.length && !toDel.length) { if (!vl.length) return pickBrands('Tick at least one brand, or go Back.', mine, cands); pick = null; return paint(); }
        e.target.disabled = true;
        const day = pick;
        try {
          for (const x of toDel) await remove(x);
          if (toAdd.length) await add(ctx.acc, day, toAdd);
          pick = null; paint(); repaint(ctx.acc);
          say && say(`${short(day)}: ${[toAdd.length ? 'added ' + toAdd.join(', ') : '', toDel.length ? 'removed ' + toDel.map((x) => x.brand).join(', ') : ''].filter(Boolean).join('; ')}.`);
        } catch (err) { paint('Not saved: ' + err.message); }
      };
      const f = pop.querySelector('.vbr input:not([disabled])'); if (f) f.focus();
      place();
    };
    const place = () => {
      if (!pop) return;
      const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
      const left = Math.min(Math.max(8, r.left), vw - w - 8); let top = r.bottom + 6;
      if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
      pop.style.left = left + 'px'; pop.style.top = top + 'px';
    };
    pop.addEventListener('click', (e) => e.stopPropagation());
    paint();
    const first = pop.querySelector('.cal-day.sel:not([disabled])') || pop.querySelector('.cal-day:not([disabled])'); if (first) first.focus();
  }
  document.addEventListener('click', (e) => { if (pop && !e.target.closest('.vcal') && !e.target.closest('.vadd') && !e.target.closest('.vmove')) closeCal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { const b = popCtx && popCtx.btn; closeCal(); if (b) b.focus(); } });
  window.addEventListener('scroll', (e) => { if (pop && !(e.target && e.target.closest && e.target.closest('.vcal'))) closeCal(); }, true);
  window.addEventListener('resize', () => { if (pop) closeCal(); });

  // ---------- Planning list: "Visit dates" column ----------
  async function enhancePlanning() {
    const {S, esc} = A();
    const tb = document.getElementById('tb-plan');
    if (!tb || tb.dataset.vis) return;
    tb.dataset.vis = '1';
    const month = S.pmonth;
    const head = tb.querySelector('thead tr'), last = head.lastElementChild;
    const th = document.createElement('th'); th.className = 'l'; th.textContent = 'Visit dates'; head.insertBefore(th, last);
    for (const tr of tb.querySelectorAll('tbody tr')) {
      const a = tr.querySelector('[data-open]'), td = document.createElement('td');
      td.className = 'l vcell';
      if (a) { td.dataset.acc = a.dataset.open; td.innerHTML = '<span class="sub">…</span>'; }
      tr.insertBefore(td, tr.lastElementChild);
    }
    const card = tb.closest('.card'), note = card && card.querySelector('.note');
    let msg = document.getElementById('vmsg');
    if (!msg && note) { msg = document.createElement('p'); msg.className = 'msg'; msg.id = 'vmsg'; note.after(msg); }
    const say = (t, err) => { if (msg) { msg.className = 'msg' + (err ? ' err' : ''); msg.textContent = t; } };
    try { await Promise.all([load(month), loadReps()]); } catch (e) { say('Visit dates unavailable: ' + e.message, true); return; }
    if (!document.body.contains(tb) || S.pmonth !== month) return;
    const repaint = (acc) => {
      tb.querySelectorAll('td.vcell').forEach((td) => { if (td.dataset.acc && (!acc || td.dataset.acc === acc)) td.innerHTML = chipsHtml(td.dataset.acc, {rep: true}); });
      const vs = V.list.filter((v) => byRep(v) && tb.querySelector(`td.vcell[data-acc="${CSS.escape(v.account)}"]`));
      const n = (st) => vs.filter((v) => status(v) === st).length;
      const sum = document.getElementById('vsum');
      if (sum) sum.innerHTML = `<b>Visits ${esc(A().ymLabel(month))}:</b> ${vs.length} planned for ${new Set(vs.map((v) => v.account)).size} clients · ${n('done')} visited · <span class="${n('missed') ? 'neg' : ''}">${n('missed')} missed</span> · ${n('resched')} rescheduled · ${n('plan')} still to come. See the whole month on the <b>Call cycle</b> tab.`;
    };
    if (note && !document.getElementById('vsum')) { const s = document.createElement('p'); s.className = 'note'; s.id = 'vsum'; note.after(s); }
    if (note) note.insertAdjacentHTML('beforeend', ' <b>Visit dates</b> save as soon as you pick them (📅); for a client on more than one of your brands, tick the brands for each date (one visit per brand, coloured by brand). ↻ changes a date; click a past or today’s date to tick it as visited.');
    bindChips(tb, month, repaint, say);
    repaint();
  }

  // ---------- My month: visits card ----------
  async function enhanceMyMonth() {
    const {S, esc} = A();
    const sel = document.getElementById('mm'), main = document.getElementById('main');
    if (!sel || !main) return;
    const month = S.mmonth, person = S.me.role === 'rep' ? '' : S.mperson || '', sig = [month, person, S.f.brand || ''].join('|');
    const old = document.getElementById('mm-vis');
    if (old && old.dataset.sig === sig) return;
    if (old) old.remove();
    const card = document.createElement('section'); card.className = 'card'; card.id = 'mm-vis'; card.dataset.sig = sig;
    card.innerHTML = '<h2>Client visits</h2><div class="tc-loading">Loading visits…</div>';
    (main.querySelector('.grid') || main.lastElementChild).after(card);
    try { await Promise.all([load(month), loadReps(), PX() ? PX().load() : null]); } catch (e) { card.innerHTML = `<h2>Client visits</h2><p class="msg err">${esc(e.message)}</p>`; return; }
    if (!document.body.contains(card)) return;
    const names = scopeNames(person, true);
    const repaint = () => {
      const vs = V.list.filter((v) => names.has(v.account) && byRep(v));
      const n = (st) => vs.filter((v) => status(v) === st).length, t = today();
      const due = n('done') + n('missed');
      const upcoming = vs.filter((v) => !v.visited && v.visit_date >= t).slice(0, 15);
      const missed = vs.filter((v) => status(v) === 'missed').reverse().slice(0, 15);
      const row = (v) => `<tr class="click" data-acc="${esc(v.account)}"><td class="l">${esc(short(v.visit_date))}${v.visit_date === t ? ' <b>(today)</b>' : ''}${v.original_date ? `<div class="mini">was ${esc(short(v.original_date))}</div>` : ''}</td><td class="l">${esc(names.get(v.account))}${isP(v.account) ? ' ' + pTag : ''}<div class="mini">${esc(who(v))}</div></td><td class="l">${chip(v, {label: LABEL[status(v)]})}</td></tr>`;
      card.innerHTML = `<h2>Client visits</h2><p class="note">Visit dates planned for ${esc(A().ymLabel(month))}. <b>Missed</b> = a past visit date not ticked as visited; <b>Rescheduled</b> = moved to a later date (↻). See the full month on the <b>Call cycle</b> tab.</p><p class="msg" id="mvmsg"></p>
        <div class="vkpis"><div><span class="kl">Planned</span><span class="kv">${vs.length}</span><span class="ks">${new Set(vs.map((v) => v.account)).size} clients</span></div>
          <div><span class="kl">Visited</span><span class="kv">${n('done')}</span><span class="ks">${due ? Math.round(n('done') / due * 100) + '% of visits due so far' : 'none due yet'}</span></div>
          <div><span class="kl">Missed</span><span class="kv ${n('missed') ? 'neg' : ''}">${n('missed')}</span><span class="ks">past dates not ticked</span></div>
          <div><span class="kl">Rescheduled</span><span class="kv">${n('resched')}</span><span class="ks">moved, still to come</span></div>
          <div><span class="kl">Still to come</span><span class="kv">${n('plan')}</span><span class="ks">from today</span></div></div>
        <div class="grid"><div><h3>Upcoming</h3><div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Client</th><th class="l">Status</th></tr></thead><tbody>${upcoming.map(row).join('') || '<tr><td class="l" colspan="3">No upcoming visits planned.</td></tr>'}</tbody></table></div></div>
          <div><h3>Missed</h3><div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Client</th><th class="l">Status</th></tr></thead><tbody>${missed.map(row).join('') || '<tr><td class="l" colspan="3">No missed visits. 👍</td></tr>'}</tbody></table></div></div></div>`;
    };
    const say = (t, err) => { const m = document.getElementById('mvmsg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    card.addEventListener('click', (e) => {
      if (e.target.closest('.vchip')) return; // handled by bindChips
      const tr = e.target.closest('tr[data-acc]'); if (tr) { e.stopPropagation(); if (isP(tr.dataset.acc)) { if (PX()) PX().openPanel(tr.dataset.acc, {onChange: () => { const o = document.getElementById('mm-vis'); if (o) o.remove(); A().render(); }}); } else A().openClient(tr.dataset.acc); }
    }, true);
    bindChips(card, month, () => { repaint(); }, say);
    repaint();
  }
  // accounts in scope (brand chip + rep) -> client name; withP adds the prospect accounts in scope
  function scopeNames(person, withP) {
    const {S} = A();
    const m = new Map(S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!person || r.rep === person)).map((r) => [r.account, r.client]));
    if (withP && PX()) for (const [code, nm] of PX().scope(person)) m.set(code, nm);
    return m;
  }
  const persons = () => { const {S} = A(); return [...new Set(S.rows.filter((r) => r.rep_code !== 'NOREP').map((r) => r.rep))].sort((a, b) => a.localeCompare(b)); };

  // ---------- client dashboard: visits for the month ----------
  const P = window.TCPlan;
  if (P && P.clientExtras) {
    const orig = P.clientExtras;
    P.clientExtras = async function (main, account, month) {
      const r = await orig.apply(this, arguments);
      try { await clientVisits(account, month); } catch (e) { /* visits are optional on this view */ }
      return r;
    };
  }
  async function clientVisits(account, month) {
    const {S, esc, ymLabel} = A();
    const ly = document.getElementById('cl-ly'); if (!ly) return;
    const prev = document.getElementById('cl-visits'); if (prev) prev.remove();
    const card = document.createElement('section'); card.className = 'card'; card.id = 'cl-visits'; ly.after(card);
    card.dataset.acc = account; card.dataset.month = month;
    card.innerHTML = `<h2>Visits – ${esc(ymLabel(month))}</h2><div class="tc-loading">Loading visits…</div>`;
    await load(month);
    if (!document.body.contains(card) || card.dataset.acc !== account || card.dataset.month !== month || S.client !== account) return;
    const say = (t, err) => { const m = card.querySelector('.msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    const repaint = () => {
      const vs = forAcc(account), n = (st) => vs.filter((v) => status(v) === st).length;
      card.innerHTML = `<h2>Visits – ${esc(ymLabel(month))}</h2><p class="note">${vs.length ? `${vs.length} visit date${vs.length === 1 ? '' : 's'} planned: ${n('done')} visited, ${n('missed')} missed, ${n('resched')} rescheduled, ${n('plan')} still to come.` : 'No visit dates planned for this month yet.'} Pick dates with 📅 (working days only); ↻ changes a date; click a past or today’s date to tick it as visited.</p>
        <div class="vcell-lg">${chipsHtml(account, {who: true})}</div><p class="msg"></p>`;
    };
    bindChips(card, month, repaint, say);
    repaint();
  }

  // ---------- extra tabs: Call cycle (everyone) and Visit exceptions (not reps) ----------
  const T = {tab: null, cmonth: null, pall: false, xp: 'mtd', xfrom: '', xto: '', xwho: '', xst: 'exc', xcl: 'all', xseg: 'Salon', xq: '', xcs: 'pfy'};
  function injectTabs() {
    const {S} = A();
    const nav = document.querySelector('nav.tabs');
    if (!nav || nav.querySelector('[data-vtab]')) return;
    const after = nav.querySelector('[data-tab="followup"]') || nav.lastElementChild;
    const mk = (k, t) => { const b = document.createElement('button'); b.dataset.vtab = k; b.textContent = t; b.onclick = () => openTab(k); return b; };
    const btns = [mk('cycle', 'Call cycle')];
    if (S.me.role !== 'rep') btns.push(mk('vexc', 'Visit exceptions'));
    after.after(...btns);
    // the dashboard re-renders its own tabs; leaving ours when one of them is clicked
    nav.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { T.tab = null; }, true));
    if (T.tab && S.tab === T.tab) markTab(); else T.tab = null;
  }
  function markTab() { document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.vtab === T.tab)); }
  function openTab(k) {
    const {S} = A(); closeCal();
    T.tab = k; S.tab = k; markTab();
    const main = document.getElementById('main'); main.onclick = null;
    (k === 'cycle' ? renderCycle : renderExceptions)(main);
  }

  // ---------- Call cycle ----------
  async function renderCycle(main) {
    const {S, esc, ymLabel, nowKey, brandChips, bindChips: bindBrand, cnt} = A();
    const opts = window.TCPlan.monthOptions(), nk = nowKey();
    if (!T.cmonth) T.cmonth = S.pmonth || (opts.includes(nk) ? nk : opts[opts.length - 1]);
    const month = T.cmonth;
    main.innerHTML = '<div class="tc-loading">Loading call cycle…</div>';
    try { await Promise.all([load(month), loadReps(), PX() ? PX().load() : null]); } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
    if (T.tab !== 'cycle' || T.cmonth !== month) return;
    const person = S.me.role === 'rep' ? '' : S.mperson || '';
    const names = scopeNames(person, true);
    const custN = [...names.keys()].filter((a) => !isP(a)).length;
    const best = new Map(); for (const r of S.rows) if (names.has(r.account)) { const b = best.get(r.account) || 'NA'; if ('A B C NA'.indexOf(r.class) < 'A B C NA'.indexOf(b)) best.set(r.account, r.class); else best.set(r.account, b); }
    const vs = V.list.filter((v) => names.has(v.account) && byRep(v));
    const byDay = new Map(); for (const v of vs) { if (!byDay.has(v.visit_date)) byDay.set(v.visit_date, []); byDay.get(v.visit_date).push(v); }
    const n = (st) => vs.filter((v) => status(v) === st).length;
    const [y, m] = month.split('-').map(Number), days = new Date(y, m, 0).getDate(), t = today();
    // weeks Monday-Friday
    const weeks = []; let wk = null;
    for (let d = 1; d <= days; d++) {
      const s = `${month}-${pad(d)}`, dw = dOf(s).getDay();
      if (!wk || dw === 1) { wk = Array(5).fill(null); weeks.push(wk); }
      if (dw >= 1 && dw <= 5) wk[dw - 1] = s;
    }
    for (let i = weeks.length - 1; i >= 0; i--) if (!weeks[i].some(Boolean)) weeks.splice(i, 1); // e.g. a month starting on a Sunday
    const workDays = weeks.flat().filter((s) => s && !blocked(s)).length;
    const cell = (s) => {
      if (!s) return '<div class="cc-day cc-out"></div>';
      const why = blocked(s), list = (byDay.get(s) || []).slice().sort((a, b) => (names.get(a.account) || '').localeCompare(names.get(b.account) || ''));
      return `<div class="cc-day${why ? ' cc-off' : ''}${s === t ? ' cc-today' : ''}"><div class="cc-dh"><b>${Number(s.slice(8))}</b><span>${esc(dOf(s).toLocaleDateString('en-ZA', {weekday: 'short'}))}</span>${list.length ? `<i>${list.length}</i>` : ''}</div>
        ${why ? `<div class="cc-why">${esc(why)}</div>` : ''}${list.map((v) => `<div class="cc-v">${chip(v, {label: names.get(v.account) || v.account, ptag: true})}</div>`).join('')}</div>`;
    };
    const clients = [...new Set(vs.map((v) => v.account))].map((a) => ({a, name: names.get(a), cls: isP(a) ? 'Prospect' : best.get(a) || 'NA', list: vs.filter((v) => v.account === a)})).sort((x, z) => x.name.localeCompare(z.name));
    const unplanned = [...names.keys()].filter((a) => !isP(a) && !vs.some((v) => v.account === a)).length;
    const pvs = vs.filter((v) => isP(v.account)), pDone = pvs.filter((v) => v.visited).length;
    // prospect accounts card: open ones (or all, with closed and linked ones) in this view
    const plist = PX() ? PX().listFor(person).filter((p) => T.pall || p.status === 'open') : [];
    const pRow = (p) => `<tr class="vp-row"><td class="l"><a href="#" data-prosp="${esc(p.code)}">${esc(p.name)}</a> ${pTag}<div class="mini">${esc(p.code)}${p.area ? ' · ' + esc(p.area) : ''}${p.status === 'closed' ? ' · <b>Closed</b>' : p.status === 'converted' ? ' · <b>Customer ' + esc(p.converted_to || '') + '</b>' : ''}</div></td>
      <td class="l">${p.brands.map((b) => `<span class="vp-br" style="--bc:${brandColour(b)}">${esc(b)}</span>`).join(' ')}</td><td class="l sec">${esc(PX().repLabel(p))}</td>
      <td class="l sec">${esc([p.contact, p.phone].filter(Boolean).join(' · ')) || '<span class="sub">–</span>'}</td>
      <td class="l">${p.status === 'open' ? chipsHtml(p.code, {rep: true}) : `<div class="vchips">${forAcc(p.code).filter(byRep).map((v) => chip(v)).join('') || '<span class="sub">–</span>'}</div>`}</td></tr>`;
    const guide = {A: '2× a month', B: '1× a month', C: '1× a month or 6-weekly', NA: '2× or 1× a month'};
    main.innerHTML = `
      <section><p class="sub">The month’s planned visits by working day. ${workDays} working days in ${esc(ymLabel(month))} (weekends and SA public holidays excluded). Dates are planned on the Planning tab (📅); here you can tick visits, change a date (↻) or remove one. Click a client name’s status chip to tick it from the visit day. Salons that aren’t customers yet are ${pTag} accounts: add them with <b>＋ Add prospect</b> and book them in <b>Prospect accounts</b> below.${S.me.role === 'rep' ? '' : ' Only visits booked by reps show here; a manager’s own visits are on their call cycle on <b>Focus doors</b>.'}</p></section>
      <div class="filters"><label>Month <select id="ccm">${opts.map((o) => `<option value="${o}" ${o === month ? 'selected' : ''}>${ymLabel(o)}${o === nk ? ' (this month)' : ''}</option>`).join('')}</select></label>
        ${S.me.role === 'rep' ? '' : `<label>Rep <select id="ccp"><option value="">All reps</option>${persons().map((p) => `<option ${p === S.mperson ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>`}
        <button class="btn red" id="ccpdf" title="Download this month’s call cycle calendar as a PDF">Download PDF</button>${PX() ? '<button class="btn" data-padd title="Add a salon that isn’t a customer yet">＋ Add prospect</button>' : ''}<span class="msg" id="ccmsg"></span></div>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis">
        <div class="kpi"><div class="kl">Visits planned</div><div class="kv">${cnt(vs.length)}</div><div class="ks">${cnt(clients.length)} clients · ${workDays ? (vs.length / workDays).toFixed(1) : '–'} a working day</div></div>
        <div class="kpi"><div class="kl">Visited</div><div class="kv">${cnt(n('done'))}</div><div class="ks">${n('done') + n('missed') ? Math.round(n('done') / (n('done') + n('missed')) * 100) + '% of visits due so far' : 'none due yet'}</div></div>
        <div class="kpi"><div class="kl">Missed</div><div class="kv ${n('missed') ? 'neg' : ''}">${cnt(n('missed'))}</div><div class="ks">past dates not ticked</div></div>
        <div class="kpi"><div class="kl">Rescheduled</div><div class="kv">${cnt(n('resched'))}</div><div class="ks">moved, still to come</div></div>
        <div class="kpi"><div class="kl">No visit planned</div><div class="kv">${cnt(unplanned)}</div><div class="ks">of ${cnt(custN)} clients in this view</div></div>
        ${PX() ? `<div class="kpi vp-kpi"><div class="kl">Prospect visits</div><div class="kv">${cnt(pvs.length)}</div><div class="ks">${cnt(new Set(pvs.map((v) => v.account)).size)} prospects · ${cnt(pDone)} visited · count as calls</div></div>` : ''}
      </section>
      <section class="card"><h2>${esc(ymLabel(month))}</h2>
        <div class="cc-legend">${[...new Set(vs.map((v) => v.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((b) => `<span class="vchip vb" style="--bc:${brandColour(b)}"><button type="button" aria-disabled="true">${esc(b)}</button></span>`).join('')}
          <span class="cc-stl">${['plan', 'resched', 'done', 'missed'].map((k) => `<span><i class="vst vst-${k}" aria-hidden="true">${ICON[k]}</i>${LABEL[k]}</span>`).join('')}</span></div>
        <div class="cc-grid"><div class="cc-hd">Monday</div><div class="cc-hd">Tuesday</div><div class="cc-hd">Wednesday</div><div class="cc-hd">Thursday</div><div class="cc-hd">Friday</div>
        ${weeks.map((w) => w.map(cell).join('')).join('')}</div></section>
      ${PX() ? `<section class="card vp-card" id="vp-card"><h2>Prospect accounts</h2><p class="note">Salons that aren’t customers yet. Book visits with 📅 just like a client: call reports, notes, follow-ups and <b>Book next appointment</b> all work the same. Prospect visits count towards calls seen, not the strike rate. Open a prospect to edit it, add notes, close it, or link it to its customer account once it has bought (its history moves across).</p>
        <div class="tools"><button type="button" class="btn red" data-padd>＋ Add prospect</button><label class="vp-all"><input type="checkbox" id="vp-all" ${T.pall ? 'checked' : ''}> Show closed and linked prospects</label></div>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Prospect</th><th class="l">Brands</th><th class="l sec">Rep</th><th class="l sec">Contact</th><th class="l">Visits – ${esc(ymLabel(month))}</th></tr></thead><tbody>
        ${plist.map(pRow).join('') || `<tr><td class="l" colspan="5">No ${T.pall ? '' : 'open '}prospect accounts in this view yet. Use <b>＋ Add prospect</b>.</td></tr>`}
        </tbody></table></div></section>` : ''}
      <section class="card"><h2>By client</h2><p class="note">Every client with a visit planned this month. Class guide = the call-cycle frequency for the client’s best class (CFM).</p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Class</th><th class="l sec">Class guide</th><th>Visits</th><th class="l">Dates</th></tr></thead><tbody>
        ${clients.map((c) => `<tr${isP(c.a) ? ' class="vp-row"' : ''}><td class="l">${isP(c.a) ? `<a href="#" data-prosp="${esc(c.a)}">${esc(c.name)}</a> ${pTag}` : `<a href="#" data-open="${esc(c.a)}">${esc(c.name)}</a>`}<div class="mini">${esc(c.a)}</div></td><td class="l">${c.cls}</td><td class="l sec">${guide[c.cls] || ''}</td><td>${c.list.length}</td><td class="l"><div class="vchips">${c.list.map((v) => chip(v)).join('')}</div></td></tr>`).join('') || '<tr><td class="l" colspan="5">No visits planned for this month yet. Add dates on the Planning tab.</td></tr>'}
        </tbody></table></div></section>`;
    const redraw = () => renderCycle(main);
    document.getElementById('ccm').onchange = (e) => { T.cmonth = e.target.value; redraw(); };
    const ccp = document.getElementById('ccp'); if (ccp) ccp.onchange = (e) => { S.mperson = e.target.value; redraw(); };
    bindBrand(main, redraw);
    main.querySelectorAll('[data-open]').forEach((x) => x.onclick = (e) => { e.preventDefault(); T.tab = null; A().openClient(x.dataset.open); });
    main.querySelectorAll('[data-prosp]').forEach((x) => x.onclick = (e) => { e.preventDefault(); PX().openPanel(x.dataset.prosp, {onChange: () => redraw()}); });
    main.querySelectorAll('[data-padd]').forEach((x) => x.onclick = (e) => { e.preventDefault(); PX().openAdd({onSaved: () => redraw()}); });
    const vpAll = document.getElementById('vp-all'); if (vpAll) vpAll.onchange = (e) => { T.pall = e.target.checked; redraw(); };
    const say = (t2, err) => { const el = document.getElementById('ccmsg'); if (el) { el.className = 'msg' + (err ? ' err' : ''); el.textContent = t2; } };
    let pend = null;
    const later = () => { clearTimeout(pend); pend = setTimeout(() => { const msg = (document.getElementById('ccmsg') || {}).textContent; redraw().then(() => { if (msg) say(msg); }); }, 50); };
    bindChips(main, () => T.cmonth, () => later(), (t2, err) => say(t2, err)); // bound once per page; month read live
    document.getElementById('ccpdf').onclick = async (e) => {
      const b = e.target; b.disabled = true; say('Preparing PDF…');
      try {
        const pdfNames = new Map([...names].map(([a, nm]) => [a, isP(a) ? 'PROSPECT: ' + nm : nm]));
        await cyclePdf({month, title: ymLabel(month), rep: person || (S.me.role === 'rep' ? (S.me.full_name || S.me.email) : 'All reps'), brand: S.f.brand || 'All my brands',
          weeks, byDay, names: pdfNames, clients: clients.map((c) => ({...c, name: pdfNames.get(c.a)})), best, guide, workDays, unplanned, scope: custN,
          n: {all: vs.length, done: n('done'), missed: n('missed'), resched: n('resched'), plan: n('plan')}, by: S.me.full_name || S.me.email});
        say('PDF downloaded.');
      } catch (err) { say('PDF not created: ' + err.message, true); }
      finally { b.disabled = false; }
    };
  }

  // ---------- Call cycle PDF (landscape A4 calendar + by-client list) ----------
  let jsp = null;
  const loadPdf = () => jsp || (jsp = new Promise((res, rej) => {
    if (window.jspdf && window.jspdf.jsPDF) return res(window.jspdf.jsPDF);
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
    sc.integrity = 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3'; sc.crossOrigin = 'anonymous';
    sc.onload = () => (window.jspdf && window.jspdf.jsPDF ? res(window.jspdf.jsPDF) : rej(new Error('the PDF library did not start')));
    sc.onerror = () => { jsp = null; rej(new Error('could not load the PDF library; check your connection and try again')); };
    document.head.appendChild(sc);
  }));
  async function logoData() {
    try {
      const blob = await (await fetch('logo.png')).blob();
      const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      const dim = await new Promise((r) => { const im = new Image(); im.onload = () => r([im.naturalWidth, im.naturalHeight]); im.onerror = () => r(null); im.src = url; });
      return dim ? {url, w: dim[0], h: dim[1]} : null;
    } catch (e) { return null; }
  }
  const PC = {plan: [110, 110, 110], resched: [217, 164, 0], done: [47, 138, 70], missed: [200, 16, 46]};
  const RED = [249, 66, 58];
  const dm = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'});
  async function cyclePdf(d) {
    const JsPDF = await loadPdf();
    const logo = await logoData();
    const doc = new JsPDF({orientation: 'landscape', unit: 'mm', format: 'a4'});
    const W = 297, H = 210, M = 10;
    const header = (sub) => {
      let x = M;
      if (logo) { const h = 10, w = Math.min(40, h * logo.w / logo.h); doc.addImage(logo.url, 'PNG', M, 7, w, h); x = M + w + 4; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(0); doc.text(`Call cycle – ${d.title}`, x, 12.5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(80);
      doc.text(sub, x, 17);
      doc.setFillColor(...RED); doc.rect(M, 20, W - 2 * M, 0.8, 'F');
    };
    const sub = `${d.rep} · ${d.brand} · ${d.workDays} working days (weekends and SA public holidays excluded) · printed ${new Date().toLocaleString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'})} by ${d.by}`;
    header(sub);
    // summary + legend
    doc.setFontSize(8.5); doc.setTextColor(0);
    const kp = `Planned ${d.n.all} visits (${d.clients.length} clients)   ·   Visited ${d.n.done}   ·   Missed ${d.n.missed}   ·   Rescheduled ${d.n.resched}   ·   Still to come ${d.n.plan}   ·   No visit planned ${d.unplanned} of ${d.scope} clients`;
    doc.text(kp, M, 26);
    // brand colour legend (right of the summary; on the bottom line when it doesn't fit)
    const pdfBrands = [...new Set([...d.byDay.values()].flat().map((v) => v.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    doc.setFontSize(7.5);
    const legW = pdfBrands.reduce((w, b) => w + doc.getTextWidth(b) + 8, 0);
    let lx = W - M - legW, ly = 26;
    doc.setFontSize(8.5);
    if (lx < M + doc.getTextWidth(kp) + 6) { lx = M; ly = H - 9.5; }
    doc.setFontSize(7.5);
    for (const b of pdfBrands) { doc.setFillColor(...hexRgb(brandColour(b))); doc.rect(lx, ly - 2.4, 2.6, 2.6, 'F'); doc.setTextColor(60); doc.text(b, lx + 3.6, ly); lx += doc.getTextWidth(b) + 8; }
    // grid
    const top = 29, colW = (W - 2 * M) / 5, hdH = 6, rows = d.weeks.length, rowH = (H - top - hdH - 12) / rows;
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    doc.setFillColor(0); doc.rect(M, top, W - 2 * M, hdH, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255);
    days.forEach((t, i) => doc.text(t.toUpperCase(), M + i * colW + 2, top + 4.1));
    // each day uses the largest font (8 pt down to 5 pt) that fits its own list
    const lines = (f) => Math.floor((rowH - 6.5) / (f * 0.42));
    const fitFs = (count) => { let f = 8; while (f > 5 && lines(f) < count) f -= 0.5; return f; };
    let overflow = 0;
    d.weeks.forEach((wk, ri) => wk.forEach((s, ci) => {
      const x = M + ci * colW, y = top + hdH + ri * rowH;
      if (!s) { return; }
      const why = blocked(s), list = (d.byDay.get(s) || []).slice().sort((a, b) => (d.names.get(a.account) || '').localeCompare(d.names.get(b.account) || ''));
      if (why) { doc.setFillColor(238, 238, 238); doc.rect(x, y, colW, rowH, 'F'); }
      doc.setDrawColor(190); doc.setLineWidth(0.2); doc.rect(x, y, colW, rowH);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(0); doc.text(String(Number(s.slice(8))), x + 1.8, y + 4.6);
      if (why) { doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(110); doc.text(why, x + 8, y + 4.4); if (!list.length) return; }
      if (list.length) {
        const badge = String(list.length); doc.setFontSize(7); const bw = doc.getTextWidth(badge) + 3;
        doc.setFillColor(0); doc.roundedRect(x + colW - bw - 1.5, y + 1.5, bw, 3.8, 1.5, 1.5, 'F'); doc.setTextColor(255); doc.text(badge, x + colW - bw / 2 - 1.5, y + 4.3, {align: 'center'});
      }
      const fs = fitFs(list.length), cap = lines(fs);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(fs);
      const lh = fs * 0.42, show = list.length > cap ? cap - 1 : list.length;
      list.slice(0, show).forEach((v, i) => {
        const st = status(v), ty = y + 7.6 + i * lh;
        doc.setFillColor(...hexRgb(brandColour(v.brand))); doc.rect(x + 1.8, ty - lh * 0.62, lh * 0.62, lh * 0.62, 'F');
        doc.setTextColor(...(st === 'missed' ? PC.missed : st === 'done' ? PC.done : [20, 20, 20]));
        let t = (st === 'missed' ? '! ' : '') + (d.names.get(v.account) || v.account) + stShort(v) + (v.original_date ? ` (was ${dm(v.original_date)})` : '');
        const maxW = colW - 3.6 - lh;
        if (doc.getTextWidth(t) > maxW) { while (t.length > 3 && doc.getTextWidth(t + '…') > maxW) t = t.slice(0, -1); t += '…'; }
        doc.text(t, x + 2.6 + lh * 0.62, ty);
      });
      if (list.length > show) { overflow++; doc.setTextColor(90); doc.setFont('helvetica', 'italic'); doc.text(`+${list.length - show} more – see list`, x + 1.8, y + 7.6 + show * lh); }
    }));
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(90);
    doc.text(`Square = brand colour · green text = visited · red ! = missed · (was …) = rescheduled${overflow ? ' · Some busy days did not fit; every visit is listed on the next page.' : ''}`, W - M, H - 7, {align: 'right'});
    // by-client list
    doc.addPage(); header(sub);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(0); doc.text('By client', M, 27);
    const cols = [['Client', 78], ['Class', 12], ['Class guide', 36], ['Visits', 13], ['Dates and status', W - 2 * M - 78 - 12 - 36 - 13]];
    let y = 31;
    const thead = () => {
      doc.setFillColor(0); doc.rect(M, y, W - 2 * M, 6, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255);
      let cx = M; for (const [t, w] of cols) { doc.text(t, cx + 1.5, y + 4.1); cx += w; } y += 6;
    };
    thead();
    doc.setFontSize(8);
    const list = d.clients.length ? d.clients : [];
    list.forEach((c, i) => {
      doc.setFont('helvetica', 'normal');
      const dates = c.list.map((v) => `${dOf(v.visit_date).toLocaleDateString('en-ZA', {weekday: 'short'})} ${dm(v.visit_date)}${v.brand ? ' ' + v.brand : ''}${stShort(v)}: ${LABEL[status(v)].toLowerCase()}${v.original_date ? ' (was ' + dm(v.original_date) + ')' : ''}`).join(';  ');
      const dl = doc.splitTextToSize(dates, cols[4][1] - 3), nl = doc.splitTextToSize(`${c.name} (${c.a})`, cols[0][1] - 3);
      const rh = Math.max(dl.length, nl.length) * 3.4 + 2.2;
      if (y + rh > H - 12) { doc.addPage(); header(sub); y = 25; thead(); doc.setFontSize(8); doc.setFont('helvetica', 'normal'); }
      if (i % 2) { doc.setFillColor(245, 245, 245); doc.rect(M, y, W - 2 * M, rh, 'F'); }
      doc.setTextColor(20);
      let cx = M;
      doc.text(nl, cx + 1.5, y + 3.6); cx += cols[0][1];
      doc.text(c.cls, cx + 1.5, y + 3.6); cx += cols[1][1];
      doc.text(d.guide[c.cls] || '', cx + 1.5, y + 3.6); cx += cols[2][1];
      doc.text(String(c.list.length), cx + 1.5, y + 3.6); cx += cols[3][1];
      const anyMissed = c.list.some((v) => status(v) === 'missed');
      if (anyMissed) doc.setTextColor(...PC.missed);
      doc.text(dl, cx + 1.5, y + 3.6);
      y += rh;
    });
    if (!list.length) { doc.setFont('helvetica', 'normal'); doc.setTextColor(90); doc.text('No visits planned for this month yet.', M, y + 5); }
    // footers
    const pages = doc.getNumberOfPages();
    for (let pg = 1; pg <= pages; pg++) {
      doc.setPage(pg); doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(120);
      doc.text('Twincare International · Sales Dashboard · Missed = past visit date not ticked as visited; Rescheduled = moved to a later date', M, H - 4);
      doc.text(`Page ${pg} of ${pages}`, W - M, H - 4, {align: 'right'});
    }
    const safe = (t) => t.replace(/[\\/:*?"<>|]/g, ' ');
    doc.save(safe(`Twincare call cycle ${d.month}${d.rep && d.rep !== 'All reps' ? ' ' + d.rep : ''}${d.brand !== 'All my brands' ? ' ' + d.brand : ''}.pdf`));
  }

  // ---------- Visit exceptions (managers, executives, admins) ----------
  function period() {
    const t = today();
    if (T.xp === 'wtd') return {from: monday(t), to: t, label: 'Week to date'};
    if (T.xp === 'mtd') return {from: t.slice(0, 8) + '01', to: t, label: 'Month to date'};
    const from = T.xfrom || t.slice(0, 8) + '01', to = T.xto || t;
    return {from: from <= to ? from : to, to: from <= to ? to : from, label: 'Chosen dates'};
  }
  // a visit counts in the period when its planned date or its original date falls in it
  async function loadRange(from, to) {
    return pageAll(() => A().sb.from('client_visits').select('*')
      .or(`and(visit_date.gte.${from},visit_date.lte.${to}),and(original_date.gte.${from},original_date.lte.${to})`).order('visit_date').order('id'));
  }
  const XLAB = {exc: 'Exceptions (missed + rescheduled)', missed: 'Missed', resched: 'Rescheduled', done: 'Visited', plan: 'Still to come', all: 'All visits'};
  const CLAB = {all: 'All clients', booked: 'Booked', none: 'Not booked', exc: 'With exceptions'};
  async function renderExceptions(main) {
    const {S, esc, cnt, rand, fmtDate, brandChips, bindChips: bindBrand} = A();
    if (S.me.role === 'rep') { main.innerHTML = ''; return; }
    const p = period();
    main.innerHTML = '<div class="tc-loading">Loading clients and visits…</div>';
    let all;
    try { [all] = await Promise.all([loadRange(p.from, p.to), loadReps()]); } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
    if (T.tab !== 'vexc') return;
    // clients in scope: brand chip + accounts (salons by default); the rep filter uses the client's rep from the sales data
    const lines = S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!T.xseg || r.segment === T.xseg));
    const reps = [...new Set(lines.map((r) => r.rep))].sort((a, b) => (a === 'No rep') - (b === 'No rep') || a.localeCompare(b));
    if (T.xwho && !reps.includes(T.xwho)) T.xwho = '';
    const cmap = new Map();
    for (const r of lines) {
      let c = cmap.get(r.account);
      if (!c) { c = {account: r.account, client: r.client, segment: r.segment, reps: new Set(), cls: 'NA', pfy: 0, cy: 0, visits: []}; cmap.set(r.account, c); }
      c.reps.add(r.rep); c.pfy += r.prev_fy; c.cy += r.cy;
      if ('A B C NA'.indexOf(r.class) < 'A B C NA'.indexOf(c.cls)) c.cls = r.class;
    }
    for (const c of cmap.values()) { const named = [...c.reps].filter((x) => x !== 'No rep').sort(); c.repList = named.join(', ') || 'No rep'; c.repSet = new Set(named.length ? named : ['No rep']); }
    const clients = [...cmap.values()].filter((c) => !T.xwho || c.repSet.has(T.xwho));
    const inScope = new Map(clients.map((c) => [c.account, c]));
    const rows = all.filter((v) => inScope.has(v.account) && byRep(v)).map((v) => { const c = inScope.get(v.account); return {...v, st: status(v), client: c.client, reps: c.repList, store: stName(v)}; });
    for (const r of rows) inScope.get(r.account).visits.push(r);
    for (const c of clients) {
      const n = (st) => c.visits.filter((v) => v.st === st).length;
      Object.assign(c, {booked: c.visits.length > 0, nDone: n('done'), nMissed: n('missed'), nRes: n('resched'), nPlan: n('plan')});
      c.exc = c.nMissed + c.nRes > 0;
      c.state = !c.booked ? 'Not booked' : c.nMissed ? 'Booked – missed' : c.nRes ? 'Booked – rescheduled' : c.nPlan && !c.nDone ? 'Booked – to come' : 'Booked – visited';
    }
    const cc = {all: clients.length, booked: clients.filter((c) => c.booked).length, none: clients.filter((c) => !c.booked).length, exc: clients.filter((c) => c.exc).length};
    const q = (T.xq || '').trim().toLowerCase();
    const cShown = clients.filter((c) => (T.xcl === 'all' || (T.xcl === 'booked' ? c.booked : T.xcl === 'none' ? !c.booked : c.exc)) && (!q || c.client.toLowerCase().includes(q) || String(c.account).toLowerCase().includes(q)))
      .sort((x, y) => (T.xcs === 'name' ? x.client.localeCompare(y.client) : y.pfy - x.pfy || x.client.localeCompare(y.client)));
    const c = (st) => rows.filter((r) => r.st === st).length;
    const due = c('done') + c('missed');
    const shown = rows.filter((r) => T.xst === 'all' || (T.xst === 'exc' ? r.st === 'missed' || r.st === 'resched' : r.st === T.xst))
      .sort((a, b) => ({missed: 0, resched: 1, plan: 2, done: 3}[a.st] - {missed: 0, resched: 1, plan: 2, done: 3}[b.st]) || a.visit_date.localeCompare(b.visit_date));
    // by client rep
    const by = new Map();
    for (const cl of clients) for (const rp of cl.repSet) {
      if (T.xwho && rp !== T.xwho) continue;
      const x = by.get(rp) || {who: rp, clients: 0, booked: 0, none: 0, planned: 0, done: 0, missed: 0, resched: 0, plan: 0}; by.set(rp, x);
      x.clients++; x[cl.booked ? 'booked' : 'none']++; x.planned += cl.visits.length; x.done += cl.nDone; x.missed += cl.nMissed; x.resched += cl.nRes; x.plan += cl.nPlan;
    }
    const sum = [...by.values()].map((x) => ({...x, cover: x.clients ? x.booked / x.clients : null, rate: x.done + x.missed ? x.done / (x.done + x.missed) : null}))
      .sort((a, b) => (a.who === 'No rep') - (b.who === 'No rep') || b.none - a.none || a.who.localeCompare(b.who));
    const rate = (r) => (r == null ? '–' : Math.round(r * 100) + '%');
    const stCls = (cl) => (!cl.booked ? 'st-none' : cl.nMissed ? 'st-missed' : cl.nRes ? 'st-resched' : cl.nDone ? 'st-done' : 'st-plan');
    const segTxt = T.xseg === 'Salon' ? 'salons' : T.xseg === 'TPO' ? 'TPOs' : 'clients';
    main.innerHTML = `
      <section><p class="sub">Every ${segTxt.replace(/s$/, '')} ${S.f.brand ? 'buying ' + esc(S.f.brand) : 'on your brands'} as the starting point, then whether a visit is booked between ${esc(fmtDate(p.from))} and ${esc(fmtDate(p.to))}. <b>Booked</b> = at least one visit planned (or originally planned) in the period. <b>Missed</b> = date passed and not ticked as visited. <b>Rescheduled</b> = moved to a later date that hasn’t come yet (not counted as missed). <b>Visit rate</b> = visited ÷ (visited + missed). Only visits booked by reps count; a manager’s own visits are on their call cycle on <b>Focus doors</b>.</p></section>
      <div class="filters">
        <div class="chips" role="group" aria-label="Period">${[['wtd', 'Week to date'], ['mtd', 'Month to date'], ['custom', 'Choose dates']].map(([k, l]) => `<button type="button" data-xp="${k}" class="${T.xp === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${T.xp === 'custom' ? `<label>From <input type="date" id="xf" value="${p.from}"></label><label>To <input type="date" id="xt" value="${p.to}"></label>` : ''}
        <label>Rep <select id="xw"><option value="">All reps</option>${reps.map((x) => `<option ${x === T.xwho ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label>Accounts <select id="xsg"><option value="Salon" ${T.xseg === 'Salon' ? 'selected' : ''}>Salons only</option><option value="TPO" ${T.xseg === 'TPO' ? 'selected' : ''}>TPOs only</option><option value="" ${!T.xseg ? 'selected' : ''}>All accounts</option></select></label>
        <button class="btn red" id="xx">Download Excel</button><span class="msg" id="xmsg"></span></div>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis">
        <div class="kpi"><div class="kl">${esc(segTxt[0].toUpperCase() + segTxt.slice(1))}${S.f.brand ? ' · ' + esc(S.f.brand) : ''}</div><div class="kv">${cnt(cc.all)}</div><div class="ks">${esc(p.label)}</div></div>
        <div class="kpi"><div class="kl">Booked</div><div class="kv">${cnt(cc.booked)}</div><div class="ks">${rate(cc.all ? cc.booked / cc.all : null)} coverage</div></div>
        <div class="kpi"><div class="kl">Not booked</div><div class="kv ${cc.none ? 'neg' : ''}">${cnt(cc.none)}</div><div class="ks">no visit planned in the period</div></div>
        <div class="kpi"><div class="kl">Visited</div><div class="kv">${cnt(c('done'))}</div><div class="ks">of ${cnt(rows.length)} visits · rate ${rate(due ? c('done') / due : null)}</div></div>
        <div class="kpi"><div class="kl">Missed</div><div class="kv ${c('missed') ? 'neg' : ''}">${cnt(c('missed'))}</div><div class="ks">planned, not visited</div></div>
        <div class="kpi"><div class="kl">Rescheduled</div><div class="kv">${cnt(c('resched'))}</div><div class="ks">moved to a later date</div></div>
      </section>
      <section class="card"><h2>Clients</h2><p class="note">Sorted by ${T.xcs === 'name' ? 'name' : 'previous full-year purchases (biggest first)'}${S.f.brand ? ' for ' + esc(S.f.brand) : ' across the brands you can see'}. Click a client to open their dashboard and plan a visit.</p>
        <div class="chips" role="group" aria-label="Booked filter">${Object.entries(CLAB).map(([k, l]) => `<button type="button" data-xcl="${k}" class="${T.xcl === k ? 'on' : ''}">${l} <span>${cc[k]}</span></button>`).join('')}</div>
        <div class="tools"><input type="search" id="xq" placeholder="Search client or account" value="${esc(T.xq || '')}"><select id="xcs"><option value="pfy" ${T.xcs !== 'name' ? 'selected' : ''}>Sort: biggest first</option><option value="name" ${T.xcs === 'name' ? 'selected' : ''}>Sort: A–Z</option></select></div>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Class</th><th class="l sec">Client rep</th><th class="sec">${esc(A().L().pfy)}</th><th>${esc(A().L().cy)}</th><th class="l">Booking</th><th class="l">Visits in period</th></tr></thead><tbody id="xcb">
        ${cShown.slice(0, 600).map((cl) => `<tr class="click" data-acc="${esc(cl.account)}"><td class="l">${esc(cl.client)}<div class="mini">${esc(cl.account)}</div></td><td class="l">${cl.cls}</td><td class="l sec">${esc(cl.repList)}</td><td class="sec">${rand(cl.pfy)}</td><td>${rand(cl.cy)}</td><td class="l"><span class="st ${stCls(cl)}">${esc(cl.state)}</span></td><td class="l mini">${cl.visits.map((v) => `${esc(short(v.visit_date))}${v.original_date ? ' (was ' + esc(short(v.original_date)) + ')' : ''}: ${LABEL[v.st]}`).join('<br>') || '<span class="sub">–</span>'}</td></tr>`).join('') || `<tr><td class="l" colspan="7">No ${esc(CLAB[T.xcl].toLowerCase())} for this selection.</td></tr>`}
        </tbody></table></div>${cShown.length > 600 ? `<p class="note">Showing 600 of ${cnt(cShown.length)}; search or use the Excel download for the rest.</p>` : ''}</section>
      <section class="card"><h2>By rep</h2><p class="note">Grouped by the client’s rep. Sorted by most clients not booked. Click a rep to filter.</p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Rep</th><th>Clients</th><th>Booked</th><th>Not booked</th><th>Coverage</th><th>Visits</th><th>Visited</th><th>Missed</th><th>Rescheduled</th><th>Visit rate</th></tr></thead><tbody>
        ${sum.map((x) => `<tr class="click" data-xwho="${esc(x.who)}"><td class="l">${esc(x.who)}</td><td>${x.clients}</td><td>${x.booked}</td><td class="${x.none ? 'neg' : ''}">${x.none}</td><td>${rate(x.cover)}</td><td>${x.planned}</td><td>${x.done}</td><td class="${x.missed ? 'neg' : ''}">${x.missed}</td><td>${x.resched}</td><td class="${x.rate != null && x.rate < 0.8 ? 'neg' : ''}">${rate(x.rate)}</td></tr>`).join('') || '<tr><td class="l" colspan="10">No clients for this selection.</td></tr>'}
        </tbody></table></div></section>
      <section class="card"><h2>Visits</h2>
        <div class="chips" role="group" aria-label="Status">${Object.entries(XLAB).map(([k, l]) => `<button type="button" data-xst="${k}" class="${T.xst === k ? 'on' : ''}">${l} <span>${k === 'all' ? rows.length : k === 'exc' ? c('missed') + c('resched') : c(k)}</span></button>`).join('')}</div>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Status</th><th class="l">Planned date</th><th class="l">Original date</th><th class="l">Client</th><th class="l sec">Client rep</th><th class="l">Planned by</th><th class="l sec">Changed / ticked</th></tr></thead><tbody>
        ${shown.slice(0, 600).map((r) => `<tr class="click" data-acc="${esc(r.account)}"><td class="l"><span class="st st-${r.st}">${LABEL[r.st]}</span></td><td class="l">${esc(short(r.visit_date))}</td><td class="l">${r.original_date ? esc(short(r.original_date)) : '<span class="sub">–</span>'}</td><td class="l">${esc(r.client)}${r.store ? `<div class="mini">🏬 ${esc(r.store)}</div>` : ''}<div class="mini">${esc(r.account)}</div></td><td class="l sec">${esc(r.reps)}</td><td class="l">${esc(who(r))}</td><td class="l sec mini">${r.rescheduled_at ? `Moved ${esc(new Date(r.rescheduled_at).toLocaleDateString('en-ZA'))} by ${esc(r.rescheduled_by || '')}` : ''}${r.visited_at ? `${r.rescheduled_at ? '<br>' : ''}Ticked ${esc(new Date(r.visited_at).toLocaleDateString('en-ZA'))}` : ''}</td></tr>`).join('') || `<tr><td class="l" colspan="7">No ${esc(XLAB[T.xst].toLowerCase())} in this period. 👍</td></tr>`}
        </tbody></table></div>${shown.length > 600 ? `<p class="note">Showing 600 of ${cnt(shown.length)}; the Excel download has them all.</p>` : ''}</section>`;
    const redraw = () => renderExceptions(main);
    main.querySelectorAll('[data-xp]').forEach((b) => b.onclick = () => { T.xp = b.dataset.xp; if (T.xp === 'custom' && !T.xfrom) { T.xfrom = p.from; T.xto = p.to; } redraw(); });
    main.querySelectorAll('[data-xst]').forEach((b) => b.onclick = () => { T.xst = b.dataset.xst; redraw(); });
    main.querySelectorAll('[data-xcl]').forEach((b) => b.onclick = () => { T.xcl = b.dataset.xcl; redraw(); });
    const xf = document.getElementById('xf'), xt = document.getElementById('xt');
    if (xf) xf.onchange = (e) => { T.xfrom = e.target.value; redraw(); };
    if (xt) xt.onchange = (e) => { T.xto = e.target.value; redraw(); };
    document.getElementById('xw').onchange = (e) => { T.xwho = e.target.value; redraw(); };
    document.getElementById('xsg').onchange = (e) => { T.xseg = e.target.value; redraw(); };
    document.getElementById('xcs').onchange = (e) => { T.xcs = e.target.value; redraw(); };
    let qt; document.getElementById('xq').oninput = (e) => { T.xq = e.target.value; clearTimeout(qt); qt = setTimeout(() => redraw().then(() => { const el = document.getElementById('xq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }), 250); };
    bindBrand(main, redraw);
    main.onclick = (e) => {
      const w = e.target.closest('tr[data-xwho]'); if (w) { T.xwho = T.xwho === w.dataset.xwho ? '' : w.dataset.xwho; redraw(); return; }
      const tr = e.target.closest('tr[data-acc]'); if (tr) { T.tab = null; A().openClient(tr.dataset.acc); }
    };
    document.getElementById('xx').onclick = () => {
      try { exceptionsXlsx(p, rows, sum, clients); document.getElementById('xmsg').textContent = 'Downloaded.'; }
      catch (e) { const m = document.getElementById('xmsg'); m.className = 'msg err'; m.textContent = 'Export failed: ' + e.message; }
    };
  }
  function exceptionsXlsx(p, rows, sum, clients) {
    const {S, fmtDate} = A(), X = window.XLSX;
    const font = {name: 'Century Gothic', sz: 10};
    const sheet = (title, sub, cols, data) => {
      const aoa = [[title], [sub], [], cols.map((c) => c[0]), ...data.map((r) => cols.map((c) => c[1](r)))];
      const ws = X.utils.aoa_to_sheet(aoa);
      const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
      set(0, 0, {font: {...font, sz: 14, bold: true}}); set(1, 0, {font: {...font, sz: 9, color: {rgb: '666666'}}});
      cols.forEach((c, ci) => set(3, ci, {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '000000'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}}));
      for (let ri = 4; ri < aoa.length; ri++) cols.forEach((c, ci) => {
        const ref = X.utils.encode_cell({r: ri, c: ci}); if (!ws[ref]) return;
        const bad = c[3] && c[3](data[ri - 4]);
        ws[ref].s = {font: {...font, bold: !!bad, color: bad ? {rgb: 'C8102E'} : undefined}, numFmt: c[2] === 'pct' ? '0%' : undefined, alignment: {horizontal: c[2] ? 'right' : 'left'}};
      });
      ws['!cols'] = cols.map((c) => ({wch: c[4] || 16}));
      ws['!rows'] = [{hpt: 20}, {hpt: 14}, {hpt: 6}, {hpt: 30}];
      ws['!autofilter'] = {ref: X.utils.encode_range({s: {r: 3, c: 0}, e: {r: 3 + data.length, c: cols.length - 1}})};
      return ws;
    };
    const sub = `${p.label}: ${fmtDate(p.from)} to ${fmtDate(p.to)} · ${S.f.brand || 'all my brands'} · ${T.xseg === 'Salon' ? 'salons' : T.xseg === 'TPO' ? 'TPOs' : 'all accounts'}${T.xwho ? ' · ' + T.xwho : ''} · exported ${new Date().toLocaleString('en-ZA')} by ${S.me.email}`;
    const dCols = [['Status', (r) => LABEL[r.st], null, (r) => r.st === 'missed', 13], ['Planned date', (r) => r.visit_date, null, null, 12], ['Day', (r) => dOf(r.visit_date).toLocaleDateString('en-ZA', {weekday: 'long'}), null, null, 11],
      ['Original date', (r) => r.original_date || '', null, null, 12], ['Client', (r) => r.client, null, null, 36], ['Account', (r) => r.account, null, null, 12], ['Brand', (r) => r.brand || '', null, null, 16], ['Store', (r) => r.store || '', null, null, 24], ['Client rep', (r) => r.reps, null, null, 22],
      ['Planned by', (r) => who(r), null, null, 24], ['Times moved', (r) => r.reschedule_count || '', 'n', null, 8], ['Moved by', (r) => r.rescheduled_by || '', null, null, 24], ['Ticked by', (r) => r.visited_by || '', null, null, 24],
      ['Ticked at', (r) => (r.visited_at ? new Date(r.visited_at).toLocaleString('en-ZA') : ''), null, null, 18]];
    const order = {missed: 0, resched: 1, plan: 2, done: 3};
    const sorted = rows.slice().sort((a, b) => order[a.st] - order[b.st] || a.visit_date.localeCompare(b.visit_date));
    const sCols = [['Rep', (x) => x.who, null, null, 26], ['Clients', (x) => x.clients, 'n', null, 9], ['Booked', (x) => x.booked, 'n', null, 9], ['Not booked', (x) => x.none, 'n', (x) => x.none > 0, 11],
      ['Coverage', (x) => (x.cover == null ? '' : x.cover), 'pct', null, 10], ['Visits', (x) => x.planned, 'n', null, 9], ['Visited', (x) => x.done, 'n', null, 9],
      ['Missed', (x) => x.missed, 'n', (x) => x.missed > 0, 9], ['Rescheduled', (x) => x.resched, 'n', null, 12], ['Visit rate', (x) => (x.rate == null ? '' : x.rate), 'pct', (x) => x.rate != null && x.rate < 0.8, 10]];
    const {L} = A();
    const kCols = [['Client', (x) => x.client, null, null, 36], ['Account', (x) => x.account, null, null, 12], ['Accounts', (x) => x.segment, null, null, 9], ['Class', (x) => x.cls, null, null, 7], ['Client rep', (x) => x.repList, null, null, 22],
      [L().pfy, (x) => Math.round(x.pfy), 'n', null, 13], [L().cy, (x) => Math.round(x.cy), 'n', null, 13], ['Booking', (x) => x.state, null, (x) => !x.booked || x.nMissed > 0, 20],
      ['Visits', (x) => x.visits.length, 'n', null, 8], ['Visited', (x) => x.nDone, 'n', null, 8], ['Missed', (x) => x.nMissed, 'n', null, 8], ['Rescheduled', (x) => x.nRes, 'n', null, 11],
      ['Visit dates', (x) => x.visits.map((v) => `${v.visit_date}${stShort(v)}${v.original_date ? ' (was ' + v.original_date + ')' : ''} ${LABEL[v.st]}`).join('; '), null, null, 50]];
    const kSorted = clients.slice().sort((a, b) => a.booked - b.booked || b.pfy - a.pfy);
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, sheet('Clients – booked and not booked', sub, kCols, kSorted), 'Clients');
    X.utils.book_append_sheet(wb, sheet('Visit exceptions – summary by rep', sub, sCols, sum), 'Summary by rep');
    X.utils.book_append_sheet(wb, sheet('Visit exceptions – missed and rescheduled', sub, dCols, sorted.filter((r) => r.st === 'missed' || r.st === 'resched')), 'Exceptions');
    X.utils.book_append_sheet(wb, sheet('All planned visits', sub, dCols, sorted), 'All visits');
    const about = X.utils.aoa_to_sheet([['Visit exceptions'], [], ['Period', `${fmtDate(p.from)} to ${fmtDate(p.to)}`], ['Counted', 'A visit counts when its planned date or its original date falls in the period'], ['Booked', 'Client has at least one visit counted in the period; Not booked = none'], ['Rep', "The client's rep from the sales data (No rep when more than one rep served the client)"],
      ['Missed', 'Planned date has passed and the visit was not ticked as visited'], ['Rescheduled', 'Moved to a later date that has not come yet; original and new date shown; not counted as missed'],
      ['Visit rate', 'Visited ÷ (visited + missed)'], ['Booked by', 'Only visits booked by reps are counted; managers’ own visits are on their call cycle (Focus doors)'], ['Working days', 'Visits can only be planned on working days (weekends and SA public holidays blocked)']]);
    about['!cols'] = [{wch: 14}, {wch: 90}];
    X.utils.book_append_sheet(wb, about, 'About');
    X.writeFile(wb, `Twincare visit exceptions ${p.from} to ${p.to}.xlsx`);
  }

  // ---------- Excel export: visit dates on Client planning + a Visits sheet ----------
  if (P && P.exportSheets) {
    const origX = P.exportSheets;
    P.exportSheets = async function (X, wb, rows, f, h) {
      const {ymLabel} = A();
      let vis = [];
      try { [vis] = await Promise.all([pageAll(() => A().sb.from('client_visits').select('*').eq('month', f.month).order('visit_date').order('account')), loadReps()]); } catch (e) { vis = []; }
      const accSet = new Set(rows.map((r) => r.account)), name = new Map(rows.map((r) => [r.account, r.client]));
      vis = vis.filter((v) => accSet.has(v.account) && byRep(v));
      const by = new Map(); for (const v of vis) { if (!by.has(v.account)) by.set(v.account, []); by.get(v.account).push(v); }
      const list = (acc) => (by.get(acc) || []).map((v) => `${short(v.visit_date)} (${LABEL[status(v)].toLowerCase()}${v.original_date ? ', was ' + short(v.original_date) : ''})`).join(', ');
      const done = (acc) => { const a = by.get(acc) || []; return a.length ? `${a.filter((v) => v.visited).length} of ${a.length}` : ''; };
      const h2 = Object.create(h);
      h2.sheetOf = function (title, sub, cols, data, tot) {
        if (/^Client planning/.test(title)) {
          cols = cols.slice(); const i = cols.findIndex((c) => c[0] === 'Notes and plans');
          cols.splice(i < 0 ? cols.length : i, 0, ['Visit dates', 'text', (r) => list(r.account), null, 40], ['Visits done', 'text', (r) => done(r.account), null, 11]);
        }
        return h.sheetOf.call(h, title, sub, cols, data, tot);
      };
      const res = await origX.call(this, X, wb, rows, f, h2);
      const sub = `${ymLabel(f.month)} · ${f.brand || 'all my brands'}${f.rep ? ' · ' + f.rep : ''} · Missed = past visit date not ticked; Rescheduled = moved to a later date`;
      const vCols = [['Date', 'text', (v) => v.visit_date, null, 12], ['Day', 'text', (v) => dOf(v.visit_date).toLocaleDateString('en-ZA', {weekday: 'long'}), null, 11],
        ['Original date', 'text', (v) => v.original_date || '', null, 12],
        ['Client', 'text', (v) => name.get(v.account) || '', null, 36], ['Account', 'text', (v) => v.account, null, 12], ['Brand', 'text', (v) => v.brand || '', null, 16], ['Planned by', 'text', (v) => who(v), null, 24],
        ['Status', 'text', (v) => LABEL[status(v)], null, 12], ['Ticked by', 'text', (v) => v.visited_by || '', null, 26], ['Ticked at', 'text', (v) => (v.visited_at ? new Date(v.visited_at).toLocaleString('en-ZA') : ''), null, 18]];
      X.utils.book_append_sheet(wb, h.sheetOf.call(h, `Client visits – ${ymLabel(f.month)}`, sub, vCols, vis, null), 'Visits');
      return {...(res || {}), visits: vis.length};
    };
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.vchips{display:flex;flex-wrap:wrap;gap:.25rem;align-items:center;min-width:9rem}.vchip{display:inline-flex;align-items:stretch;border-radius:3px;border:1px solid #bbb;background:#fff;font-size:.75rem;line-height:1.2;overflow:hidden;max-width:100%}.vchip button{font:inherit;border:0;background:transparent;padding:.2rem .4rem;cursor:pointer;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}.vchip button[aria-disabled=true]{cursor:default}.vchip small{color:#666;margin-left:.25rem}.vchip .vdel,.vchip .vmove{border-left:1px solid #ddd;color:#888;padding:.2rem .35rem;flex:none}.vchip .vdel:hover,.vchip .vmove:hover{color:var(--red,#F9423A)}.vchip.v-done{background:#e7f4ea;border-color:#5aa36b;color:#1f5c2e}.vchip.v-missed{background:#fde3e1;border-color:var(--red,#F9423A);color:#a1150e;font-weight:700}.vchip.v-resched{background:#fff6dd;border-color:#d9a400;color:#6b5000}.vadd{font:inherit;font-size:.75rem;border:1px dashed #000;background:#fff;border-radius:3px;padding:.2rem .45rem;cursor:pointer;white-space:nowrap}.vadd:hover,.vadd[aria-expanded=true]{border-color:var(--red,#F9423A);color:var(--red,#F9423A)}.cal.vcal{position:fixed;top:0;left:0;z-index:60;margin:0}.vcal-head{display:flex;flex-direction:column;margin-bottom:.45rem}.vcal-cl{font-size:.75rem;color:#4A4A4A;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vcal-m{flex:1;text-align:center}.cal-day.vdone{background:#2f8a46;color:#fff}.cal-day.voth:not(.sel){box-shadow:inset 0 -3px 0 #999}.cal-day.vorig:not(.sel){box-shadow:inset 0 0 0 2px #d9a400}.cal-day.vtoday{outline:1px solid #000;outline-offset:-1px}.vcal-foot{display:flex;justify-content:space-between;align-items:center;margin-top:.5rem;font-size:.8rem}.vkpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr));gap:.6rem;margin:.4rem 0 .8rem}.vkpis>div{border-left:3px solid var(--red,#F9423A);padding:.3rem .6rem;display:flex;flex-direction:column}.vkpis .kv{font-size:1.4rem;font-weight:700}.vkpis .ks{font-size:.72rem;color:#4A4A4A}#mm-vis h3{font-size:.9rem;margin:.2rem 0 .4rem}.vcell-lg .vchip,.vcell-lg .vadd{font-size:.85rem}.cc-legend{display:flex;flex-wrap:wrap;gap:.4rem;margin:.2rem 0 .7rem}.cc-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}.cc-hd{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding:.3rem .2rem;border-bottom:2px solid #000}.cc-day{border:1px solid #ddd;border-radius:3px;min-height:6.5rem;padding:.3rem;display:flex;flex-direction:column;gap:.2rem;background:#fff;min-width:0}.cc-day.cc-out{border:0;background:transparent}.cc-day.cc-off{background:repeating-linear-gradient(45deg,#f6f6f6,#f6f6f6 6px,#fff 6px,#fff 12px)}.cc-day.cc-today{border:2px solid var(--red,#F9423A)}.cc-dh{display:flex;align-items:baseline;gap:.35rem;font-size:.8rem}.cc-dh span{display:none;color:#666}.cc-dh i{margin-left:auto;font-style:normal;font-size:.7rem;background:#000;color:#fff;border-radius:9px;padding:0 .4rem}.cc-why{font-size:.72rem;color:#777}.cc-v .vchip{width:100%}.cc-v .vchip button.vtick{flex:1}.st{display:inline-block;font-size:.72rem;font-weight:700;padding:.1rem .4rem;border-radius:3px}.st-missed{background:#fde3e1;color:#a1150e}.st-resched{background:#fff6dd;color:#6b5000}.st-done{background:#e7f4ea;color:#1f5c2e}.st-plan{background:#eee;color:#333}.st-none{background:#000;color:#fff}@media (max-width:700px){.cc-grid{grid-template-columns:1fr}.cc-hd,.cc-day.cc-out{display:none}.cc-day{min-height:0}.cc-dh span{display:inline}}@media (max-width:600px){.cal.vcal{width:calc(100vw - 1rem);max-width:none}}' +
    '.vchip.vb{background:var(--bc);border-color:var(--bc);color:#fff;font-weight:400}.vchip.vb small{color:rgba(255,255,255,.85)}.vchip.vb .vdel,.vchip.vb .vmove,.vchip.vb .cr-ic{border-left-color:rgba(255,255,255,.35);color:rgba(255,255,255,.9)}.vchip.vb .vdel:hover,.vchip.vb .vmove:hover{color:#fff;background:rgba(0,0,0,.25)}.vchip.vb.v-missed{font-weight:700}' +
    '.vst{display:inline-flex;align-items:center;justify-content:center;width:1.15em;height:1.15em;margin-right:.3rem;border-radius:50%;background:#fff;color:#111;font-style:normal;font-size:.8em;font-weight:700;line-height:1;vertical-align:-.1em;flex:none}.vst-missed{background:#C8102E;color:#fff;box-shadow:0 0 0 1.5px #fff}.vst-done{color:#1f5c2e}' +
    '.cc-stl{display:inline-flex;flex-wrap:wrap;gap:.7rem;align-items:center;font-size:.75rem;color:#4A4A4A;margin-left:.4rem}.cc-stl .vst{box-shadow:0 0 0 1px #999}.cc-stl .vst-missed{box-shadow:none}' +
    '.cal-day{position:relative}.cal-dots{position:absolute;left:0;right:0;bottom:2px;display:flex;justify-content:center;gap:2px;pointer-events:none}.cal-dots i{width:6px;height:6px;border-radius:50%;box-shadow:0 0 0 1px #fff}' +
    '.vbr-list{display:flex;flex-direction:column;gap:.35rem;margin:.4rem 0}.vbr{display:flex;align-items:center;gap:.55rem;min-height:40px;padding:.3rem .5rem;border:1px solid #ddd;border-left:6px solid var(--bc);border-radius:4px;cursor:pointer;font-size:.9rem}.vbr input{width:20px;height:20px;accent-color:var(--bc);margin:0}.vbr i{display:none}.vbr span{flex:1}.vbr small{font-size:.72rem;color:#666}.vbr:has(input:checked){background:color-mix(in srgb,var(--bc) 10%,#fff)}.vbr-note{min-height:1em}' +
    '.vp-tag{display:inline-block;font-style:normal;font-size:.6rem;font-weight:700;letter-spacing:.08em;line-height:1.5;background:#F9423A;color:#fff;padding:0 .3rem;border-radius:2px;margin-right:.3rem;vertical-align:.1em}' +
    '.vchip.vprosp{outline:2px dashed #000;outline-offset:1px}.vchip.vprosp .vp-tag{background:#fff;color:#F9423A}.vp-row td:first-child{box-shadow:inset 4px 0 0 #F9423A}.vp-row{background:#fff7f6}' +
    '.vp-card{border-top:4px solid #F9423A}.vp-card .tools{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:.3rem 0 .6rem}.vp-all{font-size:.8rem;display:inline-flex;gap:.35rem;align-items:center}' +
    '.vp-br{display:inline-block;font-size:.7rem;color:#fff;background:var(--bc);border-radius:3px;padding:.05rem .35rem;margin:0 .15rem .15rem 0;white-space:nowrap}.vp-kpi{border-top:3px dashed #000}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => {
      tick = null; const {S} = A();
      injectTabs();
      if (S.tab === 'planning') enhancePlanning();
      if (S.tab === 'mymonth') enhanceMyMonth();
    }, 40);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCVisits = {load, blocked, status, renderCycle, renderExceptions, cyclePdf};
})();
