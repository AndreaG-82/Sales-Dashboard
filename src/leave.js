/* Twincare Sales Dashboard: Leave tab (annual, sick and unpaid leave) and educators' travel (away addresses).
   - Everyone (reps, managers, executives, admins, educators) books their own leave: type, first and last day, a note.
     Only working days count (weekends and SA public holidays are skipped). Every visit not yet done on those days must be
     given a new date first (it is moved and logged with the reason "<type> booked for <date>"); an educator's bookings on
     those days must first be moved or cancelled on the Education calendar. The days are then blocked straight away
     (nothing can be booked on them: database rule) and wait for approval.
   - Approval: reps and educators by a manager of their brands (educators also by the head of education); managers,
     executives and admins by an admin. Someone who approves a person's leave can also book it for them (approved at once).
     Declining needs a reason and frees the days again. Leave can be cancelled (past approved days only by an approver).
   - Leave days take their calls off the calls needed (scorecard, weekly report, 6pm email) and their hours off an
     educator's 28 education hours a week.
   - Educators (and the head of education or an admin for them) add away addresses: from/to dates and the address where the
     day starts while travelling; drive times on those days start there instead of Home.
   - Leave days are marked on the Call cycle and Focus doors (and the visit date picker for reps); the educator calendar
     marks them itself.
   - The ＋ on a Call cycle / Focus doors day (cycleplus.js) also offers "Book leave": a pop-up for that day (last day can be
     changed) that lists the visits to move and books the leave in one go. For: the user, or on a manager's Call cycle the rep
     chosen in the Rep filter (any person they approve can be picked).
   - Where the tab sits: reps and educators get a Leave tab; managers, executives and admins find Leave in the More menu,
     with the count of leave waiting for them on the More button.
   window.TCLeave: ready(), reload(), offDays(emails) -> Set of 'YYYY-MM-DD', isOff(email, day).
   Database: user_leave, edu_away; leave_list, leave_pending_for_me, leave_people, leave_conflicts, book_leave,
   decide_leave, cancel_leave, edu_away_save, edu_away_delete. Uses window.TCApp, TCPlan2, TCPlaces, TCScore. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const KIND = {annual: 'Annual leave', sick: 'Sick leave', unpaid: 'Unpaid leave'};
  const STAT = {pending: 'Waiting for approval', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled'};
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const addDays = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return iso(d); };
  const today = () => iso(new Date());
  const dShort = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const dLong = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'});
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  const isWork = (s) => ![0, 6].includes(dOf(s).getDay()) && !holiday(s);
  const span = (days) => { const d = days.slice().sort(); return d.length === 1 ? dShort(d[0]) : `${dShort(d[0])} – ${dShort(d[d.length - 1])}`; };
  const clean = (m) => String(m || '').replace(/^(leave_calls|leave_edu|on_leave|edu_clash):\s*/, '');
  const me = () => (A() && A().S ? A().S.me : null);
  const role = () => (me() ? me().role : '');
  const MGR = ['manager', 'executive', 'admin'];

  // ---------- shared leave cache (for the scorecard, weekly report and calendars) ----------
  let cache = {rows: [], by: new Map()}, readyP = null;
  function range() {
    const st = (A().S.settings || {}).cy_start || addDays(today(), -365);
    return [addDays(st, -31), addDays(today(), 400)];
  }
  async function load() {
    const [from, to] = range();
    const {data, error} = await A().sb.rpc('leave_list', {p_from: from, p_to: to});
    if (error) throw error;
    const by = new Map();
    for (const r of data || []) {
      if (r.status !== 'pending' && r.status !== 'approved') continue;
      if (!by.has(r.email)) by.set(r.email, new Map());
      by.get(r.email).set(String(r.day).slice(0, 10), r);
    }
    cache = {rows: data || [], by};
    return cache;
  }
  const api = {
    ready() { if (!readyP) readyP = load().catch((e) => { readyP = null; console.warn('Leave:', e); return cache; }); return readyP; },
    reload() { readyP = load().catch((e) => { readyP = null; console.warn('Leave:', e); return cache; }); return readyP; },
    offDays(emails) { const out = new Set(); for (const e of emails || []) { const m = cache.by.get(String(e || '').toLowerCase()); if (m) for (const d of m.keys()) out.add(d); } return out; },
    isOff(email, day) { const m = cache.by.get(String(email || '').toLowerCase()); return !!(m && m.has(day)); },
    entry(email, day) { const m = cache.by.get(String(email || '').toLowerCase()); return m ? m.get(day) || null : null; },
    rows: () => cache.rows,
  };
  window.TCLeave = api;

  // ---------- page state ----------
  const L = {open: false, people: null, pending: [], edus: null, away: [], awayFor: '', check: null, moves: {}, f: {who: '', kind: 'annual', from: '', to: '', note: ''}, decline: null, editAway: null};
  const say = (id, t, err) => { const m = document.getElementById(id); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };

  // ---------- the tab ----------
  function injectTab() {
    const nav = document.querySelector('#app nav.tabs'); if (!nav || !me()) return;
    // look in the More menu too: managers' Leave button lives there, and re-creating it on every redraw made taps miss it
    let b = nav.querySelector('[data-ltab]') || document.querySelector('#tc-more-panel [data-ltab]');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.dataset.ltab = 'leave';
      b.innerHTML = 'Leave<span class="lv-badge" hidden></span>';
      b.onclick = () => openTab();
    }
    const panel = document.getElementById('tc-more-panel');
    if (nav.dataset.edu !== '1' && MGR.includes(role()) && panel) {
      // managers, executives and admins: in the More menu (navmore.js keeps its own order; Leave stays where it lands)
      const dup = [...document.querySelectorAll('nav.tabs [data-ltab]')].filter((x) => x !== b); dup.forEach((x) => x.remove());
      if (b.parentElement !== panel) panel.appendChild(b);
      if (window.TCMore && !nav.querySelector(':scope > .tc-more-btn')) window.TCMore.sync();
    } else {
      const anchor = nav.dataset.edu === '1' ? null : nav.querySelector('[data-ptab]') || nav.querySelector('[data-tab="followup"]');
      if (anchor) { if (anchor.nextElementSibling !== b) anchor.after(b); }
      else if (b.parentElement !== nav) { const more = nav.querySelector(':scope > .tc-more-btn'); if (more) more.before(b); else nav.appendChild(b); }
    }
    badge();
    if (L.open && A().S.tab === 'leave') mark();
  }
  function badge() {
    const el = document.querySelector('nav.tabs [data-ltab] .lv-badge'); if (!el) return;
    const n = new Set(L.pending.map((x) => x.batch)).size;
    if (el.hidden !== !n) el.hidden = !n;
    if (el.textContent !== (n ? String(n) : '')) el.textContent = n ? String(n) : '';
    // in the More menu: show the count on the More button too
    const more = document.querySelector('#app nav.tabs > .tc-more-btn');
    if (more) {
      const inMenu = !!el.closest('#tc-more-panel');
      let mb = more.querySelector('.lv-badge');
      if (inMenu && n) { if (!mb) { mb = document.createElement('span'); mb.className = 'lv-badge'; more.querySelector('.tc-caret') ? more.querySelector('.tc-caret').before(mb) : more.appendChild(mb); } if (mb.textContent !== String(n)) mb.textContent = String(n); mb.title = 'Leave waiting for your approval'; }
      else if (mb) mb.remove();
    }
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((x) => { const on = x.dataset.ltab === 'leave'; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('nav.tabs button');
    if (x && !x.dataset.ltab && !x.classList.contains('tc-more-btn')) L.open = false;
  }, true);
  function openTab() {
    const {S} = A();
    L.open = true; S.tab = 'leave'; S.client = null; mark();
    const main = document.getElementById('main'); if (!main) return;
    main.onclick = null; main.onchange = null;
    render(main, true);
  }

  // ---------- data ----------
  async function loadPage() {
    const sb = A().sb;
    const [p, pend, edus] = await Promise.all([
      L.people ? null : sb.rpc('leave_people'),
      sb.rpc('leave_pending_for_me'),
      L.edus ? null : sb.rpc('edu_directory'),
      api.reload()]);
    if (p) { if (p.error) throw p.error; L.people = p.data || []; }
    if (pend.error) throw pend.error; L.pending = pend.data || [];
    if (edus) L.edus = edus.error ? [] : edus.data || [];
    const can = awayPeople();
    if (can.length) {
      if (!L.awayFor || !can.some((d) => d.email === L.awayFor)) L.awayFor = can[0].email;
      const {data} = await sb.from('edu_away').select('*').eq('email', L.awayFor).gte('to_day', addDays(today(), -60)).order('from_day');
      L.away = data || [];
    } else L.away = [];
    badge();
  }
  const isHead = () => !!me() && String(((A().S && A().S.settings) || {}).edu_head || '').toLowerCase() === me().email;
  // educators whose away addresses this person can change: themselves; the head of education or an admin: every educator
  function awayPeople() {
    const list = L.edus || [];
    if (role() === 'admin' || isHead()) return list;
    return list.filter((d) => d.email === me().email);
  }

  // ---------- page ----------
  let busy = false;
  async function render(main, fresh) {
    const {esc} = A();
    if (busy) return; busy = true;
    if (fresh || !document.getElementById('lv-root')) main.innerHTML = '<div class="tc-loading" id="lv-root">Loading leave…</div>';
    try { await loadPage(); }
    catch (e) { busy = false; if (L.open) main.innerHTML = `<div id="lv-root"><p class="msg err">Could not load leave: ${esc(e.message || e)}</p></div>`; return; }
    busy = false;
    if (!L.open || A().S.tab !== 'leave') return;
    paint(main);
  }

  function groups(rows) {
    const g = new Map();
    for (const r of rows) { const k = r.batch + '|' + r.status; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    return [...g.values()].sort((a, b) => String(a[0].day).localeCompare(String(b[0].day)));
  }

  function paint(main) {
    const {esc} = A(), mine = me().email, t = today();
    const people = L.people || [], f = L.f;
    if (!f.who) f.who = mine;
    const name = (e) => { const p = people.find((x) => x.email === e); return p ? p.full_name || p.email : e; };
    const myRows = api.rows().filter((r) => r.email === mine && (r.day >= addDays(t, -60) || r.status === 'pending'));
    const team = MGR.includes(role()) ? api.rows().filter((r) => r.email !== mine && r.day >= addDays(t, -7) && r.day <= addDays(t, 120) && (r.status === 'pending' || r.status === 'approved')) : [];
    const pendG = (() => { const g = new Map(); for (const r of L.pending) { if (!g.has(r.batch)) g.set(r.batch, []); g.get(r.batch).push(r); } return [...g.values()]; })();
    const ap = awayPeople();

    const chip = (s) => `<span class="lv-st lv-${s}">${esc(STAT[s] || s)}</span>`;
    const groupRow = (g, opts) => {
      const r = g[0], days = g.map((x) => String(x.day).slice(0, 10));
      const canCancel = (r.status === 'pending' || r.status === 'approved') && (r.can_approve || (r.email === mine && (r.status === 'pending' || days.some((d) => d >= t))));
      const ids = g.filter((x) => r.can_approve || r.email !== mine || x.status === 'pending' || String(x.day) >= t).map((x) => x.id).join(',');
      return `<tr>${opts.person ? `<td class="l"><b>${esc(r.full_name || r.email)}</b></td>` : ''}<td class="l">${esc(KIND[r.kind] || r.kind)}</td><td class="l">${esc(span(days))}<div class="mini">${days.length} working day${days.length === 1 ? '' : 's'}</div></td>
        <td class="l">${chip(r.status)}${r.decided_name && r.status !== 'pending' ? `<div class="mini">by ${esc(r.decided_name)}${r.decision_note ? ` · “${esc(r.decision_note)}”` : ''}</div>` : ''}</td>
        <td class="l">${esc(r.note || '')}${g.reduce((a, x) => a + (x.moved_calls || 0), 0) ? `<div class="mini">${g.reduce((a, x) => a + (x.moved_calls || 0), 0)} visit(s) moved</div>` : ''}</td>
        <td class="l lv-acts">${canCancel && ids ? `<button type="button" class="btn ghost" data-lvcan="${ids}">Cancel</button>` : ''}</td></tr>`;
    };

    const check = L.check;
    let checkHtml = '';
    if (check) {
      const moves = L.moves, need = check.visits.filter((v) => !moves[v.id]);
      checkHtml = `<div class="lv-check">
        <p class="note"><b>${check.days.length} working day${check.days.length === 1 ? '' : 's'}</b>${check.days.length ? `: ${check.days.map((d) => `<span class="pill">${esc(dShort(d))}</span>`).join(' ')}` : ''}${check.taken.length ? `<br>Already booked as leave (left out): ${check.taken.map((d) => esc(dShort(d))).join(', ')}` : ''}</p>
        ${check.visits.length ? `<h3 class="h3">Visits on those days need a new date (${check.visits.length})</h3>
          <p class="note">Leave can only be booked once every visit not yet done is moved. Each move is logged with the reason “${esc(KIND[f.kind])} booked”.</p>
          <div class="tools"><button type="button" class="btn ghost" data-lvall="1">Move all to ${esc(dShort(nextFree(check)))}</button></div>
          <div class="scroll"><table class="t lv-t"><thead><tr><th class="l">Client</th><th class="l">Brand</th><th class="l">Booked for</th><th class="l">New date</th></tr></thead><tbody>
          ${check.visits.map((v) => `<tr><td class="l">${esc(v.client || v.account)}</td><td class="l">${esc(v.brand || '')}</td><td class="l">${esc(dShort(v.visit_date))}</td>
            <td class="l"><input type="date" data-lvmv="${v.id}" value="${esc(moves[v.id] || '')}" aria-label="New date for ${esc(v.client || v.account)}"></td></tr>`).join('')}
          </tbody></table></div>` : '<p class="note">No visits are booked on those days.</p>'}
        ${check.edu.length ? `<h3 class="h3">Education bookings on those days (${check.edu.length})</h3><p class="msg err">Move these (Request new date) or cancel them on your Education calendar first, then check the days again.</p>
          <ul class="lv-edu">${check.edu.map((b) => `<li>${esc(dShort(b.day))} · ${esc(b.title || '')}${b.salon ? ' · ' + esc(b.salon) : ''} <span class="mini">(${esc(b.status)})</span></li>`).join('')}</ul>` : ''}
        <div class="tools"><button type="button" class="btn red" data-lvbook="1" ${!check.days.length || need.length || check.edu.length ? 'disabled' : ''}>Book ${check.days.length} day${check.days.length === 1 ? '' : 's'} of ${esc(KIND[f.kind].toLowerCase())}</button>
          ${need.length ? `<span class="mini neg">${need.length} visit${need.length === 1 ? '' : 's'} still need a new date</span>` : ''}</div></div>`;
    }

    main.innerHTML = `<div id="lv-root" class="lv">
      <section class="card lv-card"><h2>Book leave</h2>
        <p class="note">Annual, sick or unpaid leave. Only working days count. Visits on those days must be moved first; the days are then blocked on your calendar straight away and your manager approves the leave. Leave days need no calls${role() === 'rep' ? '' : ' (and no education hours for educators)'}.</p>
        <div class="lv-form">
          ${people.length > 1 ? `<label>For <select id="lv-who">${people.map((p) => `<option value="${esc(p.email)}" ${p.email === f.who ? 'selected' : ''}>${esc(p.full_name || p.email)}${p.email === mine ? ' (me)' : ''}</option>`).join('')}</select></label>` : ''}
          <label>Type <select id="lv-kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === f.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>First day <input type="date" id="lv-from" value="${esc(f.from)}"></label>
          <label>Last day <input type="date" id="lv-to" value="${esc(f.to)}"></label>
          <label class="wide">Note <input id="lv-note" maxlength="500" value="${esc(f.note)}" placeholder="Optional, e.g. family holiday, doctor’s note to follow"></label>
        </div>
        ${f.who !== mine ? `<p class="note">You approve ${esc(name(f.who))}’s leave, so leave you book for them is approved straight away.</p>` : ''}
        <div class="tools"><button type="button" class="btn" data-lvcheck="1">Check days</button></div>
        ${checkHtml}
        <div class="msg" id="lv-msg"></div>
      </section>

      ${pendG.length ? `<section class="card lv-card"><h2>Waiting for your approval</h2>
        <p class="note">The days are already blocked on their calendar. Approve, or decline with a reason (the days are freed again).</p>
        ${pendG.map((g) => { const r = g[0], days = g.map((x) => String(x.day).slice(0, 10)); const open = L.decline === r.batch;
          return `<article class="lv-req"><div class="lv-req-h"><b>${esc(r.full_name || r.email)}</b><span>${esc(KIND[r.kind] || r.kind)}</span></div>
            <div>${esc(span(days))} · ${days.length} working day${days.length === 1 ? '' : 's'}${g.reduce((a, x) => a + (x.moved_calls || 0), 0) ? ` · ${g.reduce((a, x) => a + (x.moved_calls || 0), 0)} visit(s) moved` : ''}</div>
            ${r.note ? `<div class="mini">“${esc(r.note)}”</div>` : ''}<div class="mini">Booked ${esc(new Date(r.booked_at).toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}))}</div>
            <div class="tools"><button type="button" class="btn red" data-lvok="${g.map((x) => x.id).join(',')}">Approve</button>
              ${open ? `<input id="lv-dn" maxlength="500" placeholder="Reason for declining (required)" style="flex:1;min-width:12rem"><button type="button" class="btn" data-lvno="${g.map((x) => x.id).join(',')}">Decline</button>` : `<button type="button" class="btn ghost" data-lvdecl="${esc(r.batch)}">Decline…</button>`}</div></article>`; }).join('')}
        <div class="msg" id="lv-amsg"></div></section>` : ''}

      <section class="card lv-card"><h2>My leave</h2>
        <div class="scroll"><table class="t lv-t"><thead><tr><th class="l">Type</th><th class="l">Dates</th><th class="l">Status</th><th class="l">Note</th><th class="l"></th></tr></thead><tbody>
        ${groups(myRows).map((g) => groupRow(g, {})).join('') || '<tr><td class="l" colspan="5">No leave booked.</td></tr>'}
        </tbody></table></div><div class="msg" id="lv-mmsg"></div></section>

      ${MGR.includes(role()) ? `<section class="card lv-card"><h2>Team leave · next 4 months</h2>
        <div class="scroll"><table class="t lv-t"><thead><tr><th class="l">Person</th><th class="l">Type</th><th class="l">Dates</th><th class="l">Status</th><th class="l">Note</th><th class="l"></th></tr></thead><tbody>
        ${groups(team).map((g) => groupRow(g, {person: true})).join('') || '<tr><td class="l" colspan="6">No leave booked in your team.</td></tr>'}
        </tbody></table></div></section>` : ''}

      ${ap.length ? awayCard(ap) : ''}
    </div>`;
    const ainp = document.getElementById('lv-aaddr'); if (ainp && window.TCPlaces) window.TCPlaces.attach(ainp);
    bind(main);
  }

  function awayCard(ap) {
    const {esc} = A(), x = L.editAway ? L.away.find((a) => a.id === L.editAway) || null : null;
    const who = ap.find((d) => d.email === L.awayFor) || ap[0];
    return `<section class="card lv-card" id="lv-away"><h2>Travel · away addresses</h2>
      <p class="note">Travelling for work? Add where the day starts while away (hotel, guesthouse, branch). On those dates the driving time to the first booking is worked out from this address instead of Home (${esc(who.has_start ? 'Home address is set' : 'no Home address set yet')}).</p>
      ${ap.length > 1 ? `<div class="lv-form"><label>Educator <select id="lv-afor">${ap.map((d) => `<option value="${esc(d.email)}" ${d.email === L.awayFor ? 'selected' : ''}>${esc(d.full_name || d.email)}</option>`).join('')}</select></label></div>` : ''}
      <div class="scroll"><table class="t lv-t"><thead><tr><th class="l">From</th><th class="l">To</th><th class="l">Day starts at</th><th class="l">Note</th><th class="l"></th></tr></thead><tbody>
      ${L.away.map((a) => `<tr${a.to_day < today() ? ' class="lv-past"' : ''}><td class="l">${esc(dLong(a.from_day))}</td><td class="l">${esc(dLong(a.to_day))}</td><td class="l">${esc(a.address)}${a.lat == null ? '<div class="mini">no map pin: looked up when used</div>' : ''}</td><td class="l">${esc(a.note || '')}</td>
        <td class="l lv-acts"><button type="button" class="btn ghost" data-laedit="${a.id}">Edit</button><button type="button" class="btn ghost" data-ladel="${a.id}">Remove</button></td></tr>`).join('') || '<tr><td class="l" colspan="5">No away addresses.</td></tr>'}
      </tbody></table></div>
      <h3 class="h3">${x ? 'Edit away address' : 'Add an away address'}</h3>
      <div class="lv-form"><label>First day <input type="date" id="lv-afrom" value="${esc(x ? x.from_day : '')}"></label><label>Last day <input type="date" id="lv-ato" value="${esc(x ? x.to_day : '')}"></label>
        <label class="wide">Address where the day starts <input id="lv-aaddr" maxlength="300" value="${esc(x ? x.address : '')}" placeholder="Start typing the hotel, guesthouse or address"></label>
        <label class="wide">Note <input id="lv-anote" maxlength="300" value="${esc(x ? x.note || '' : '')}" placeholder="Optional, e.g. Cape Town roadshow"></label></div>
      <div class="tools"><button type="button" class="btn red" data-lasave="1">${x ? 'Save changes' : 'Add away address'}</button>${x ? '<button type="button" class="btn ghost" data-lacancel="1">Cancel</button>' : ''}</div>
      <div class="msg" id="lv-awmsg"></div></section>`;
  }

  // first working day after the leave that isn't itself leave
  function nextFree(check) {
    const last = check.days.length ? check.days[check.days.length - 1] : L.f.to;
    let d = addDays(last, 1), n = 0;
    while ((!isWork(d) || api.isOff(L.f.who, d)) && n++ < 60) d = addDays(d, 1);
    return d;
  }

  function readForm() {
    const v = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
    const f = L.f; const who = v('lv-who') || f.who || me().email;
    const changed = who !== f.who || v('lv-from') !== f.from || v('lv-to') !== f.to;
    Object.assign(f, {who, kind: v('lv-kind') || f.kind, from: v('lv-from'), to: v('lv-to'), note: v('lv-note')});
    return changed;
  }

  // ---------- events ----------
  function bind(main) {
    const redraw = () => paint(main);
    main.onchange = async (e) => {
      const t = e.target;
      if (t.dataset.lvmv) { if (t.value && (!isWork(t.value) || (L.check && L.check.days.includes(t.value)))) { say('lv-msg', `${dShort(t.value)} is ${isWork(t.value) ? 'one of the leave days' : 'not a working day'}: pick another date.`, true); t.value = ''; delete L.moves[t.dataset.lvmv]; } else if (t.value) { L.moves[t.dataset.lvmv] = t.value; say('lv-msg', ''); } else delete L.moves[t.dataset.lvmv]; readForm(); redraw(); return; }
      if (['lv-who', 'lv-from', 'lv-to'].includes(t.id)) { if (readForm()) { L.check = null; L.moves = {}; } redraw(); return; }
      if (t.id === 'lv-kind') { readForm(); redraw(); return; }
      if (t.id === 'lv-afor') { L.awayFor = t.value; L.editAway = null; render(main); }
    };
    main.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const ds = b.dataset, {sb} = A();
      if (ds.lvcheck) {
        readForm(); const f = L.f;
        if (!f.from) return say('lv-msg', 'Choose the first day.', true);
        if (!f.to) f.to = f.from;
        if (f.to < f.from) return say('lv-msg', 'The last day is before the first day.', true);
        b.disabled = true; say('lv-msg', 'Checking your calendar…');
        const {data, error} = await sb.rpc('leave_conflicts', {p_email: f.who, p_from: f.from, p_to: f.to});
        b.disabled = false;
        if (error) return say('lv-msg', clean(error.message), true);
        L.check = {days: (data.days || []).map((d) => String(d).slice(0, 10)), taken: (data.taken || []).map((d) => String(d).slice(0, 10)), visits: data.visits || [], edu: data.edu || []};
        L.moves = {}; redraw();
        if (!L.check.days.length) say('lv-msg', 'There are no working days in that range that aren’t already leave.', true);
        return;
      }
      if (ds.lvall) { const d = nextFree(L.check); for (const v of L.check.visits) L.moves[v.id] = d; readForm(); redraw(); return; }
      if (ds.lvbook) {
        readForm(); const f = L.f;
        b.disabled = true; say('lv-msg', 'Moving visits and booking the leave…');
        const moves = Object.entries(L.moves).map(([id, to]) => ({id: Number(id), to}));
        const {data, error} = await sb.rpc('book_leave', {p_email: f.who, p_from: f.from, p_to: f.to, p_kind: f.kind, p_note: f.note, p_moves: moves});
        if (error) { b.disabled = false; return say('lv-msg', clean(error.message), true); }
        const n = (data.days || []).length;
        L.check = null; L.moves = {}; Object.assign(L.f, {from: '', to: '', note: ''});
        await render(main);
        say('lv-msg', `${n} day${n === 1 ? '' : 's'} of ${KIND[f.kind].toLowerCase()} booked${data.status === 'approved' ? ' and approved' : ' and waiting for approval'}.${data.moved ? ` ${data.moved} visit${data.moved === 1 ? '' : 's'} moved.` : ''}`);
        return;
      }
      if (ds.lvdecl) { L.decline = ds.lvdecl; redraw(); const i = document.getElementById('lv-dn'); if (i) i.focus(); return; }
      if (ds.lvok || ds.lvno) {
        const ids = (ds.lvok || ds.lvno).split(',').map(Number), ok = !!ds.lvok, note = ok ? null : (document.getElementById('lv-dn') || {}).value || '';
        if (!ok && note.trim().length < 3) return say('lv-amsg', 'Give a reason for declining.', true);
        b.disabled = true;
        const {error} = await sb.rpc('decide_leave', {p_ids: ids, p_approve: ok, p_note: note});
        if (error) { b.disabled = false; return say('lv-amsg', clean(error.message), true); }
        L.decline = null; await render(main); say('lv-mmsg', ok ? 'Leave approved.' : 'Leave declined: the days are free again.');
        return;
      }
      if (ds.lvcan) {
        if (!confirm('Cancel this leave? The days become working days again (visits that were moved stay on their new dates).')) return;
        b.disabled = true;
        const {error} = await sb.rpc('cancel_leave', {p_ids: ds.lvcan.split(',').map(Number)});
        if (error) { b.disabled = false; return say('lv-mmsg', clean(error.message), true); }
        await render(main); say('lv-mmsg', 'Leave cancelled.');
        return;
      }
      if (ds.laedit) { L.editAway = Number(ds.laedit); redraw(); document.getElementById('lv-away').scrollIntoView({block: 'start', behavior: 'smooth'}); return; }
      if (ds.lacancel) { L.editAway = null; redraw(); return; }
      if (ds.ladel) {
        if (!confirm('Remove this away address?')) return;
        const {error} = await sb.rpc('edu_away_delete', {p_id: Number(ds.ladel)});
        if (error) return say('lv-awmsg', error.message, true);
        L.editAway = null; await render(main); say('lv-awmsg', 'Removed.');
        return;
      }
      if (ds.lasave) {
        const g = (id) => document.getElementById(id), inp = g('lv-aaddr');
        const from = g('lv-afrom').value, to = g('lv-ato').value || from, addr = inp.value.trim();
        if (!from) return say('lv-awmsg', 'Choose the first day away.', true);
        if (!addr) return say('lv-awmsg', 'Type the address where the day starts.', true);
        b.disabled = true;
        const {error} = await sb.rpc('edu_away_save', {p_id: L.editAway, p_email: L.awayFor, p_from: from, p_to: to, p_address: addr,
          p_lat: inp.dataset.lat ? Number(inp.dataset.lat) : null, p_lng: inp.dataset.lng ? Number(inp.dataset.lng) : null, p_note: g('lv-anote').value});
        if (error) { b.disabled = false; return say('lv-awmsg', error.message, true); }
        L.editAway = null; await render(main); say('lv-awmsg', 'Saved. Drive times on those days now start from that address.');
      }
    };
  }

  // ---------- marking leave on the Call cycle ----------
  let dirEmails = null, cycleKey = '', cycleVal = '';
  async function cycleEmail() {
    const {S} = A();
    if (S.me.role === 'rep') return S.me.email;
    const person = S.mperson || ''; if (!person) return '';
    if (!dirEmails && window.TCScore && window.TCScore.loadDir) { try { dirEmails = await window.TCScore.loadDir(); } catch (e) { dirEmails = []; } }
    const key = person + '|' + S.rows.length + '|' + (dirEmails || []).length;
    if (cycleKey === key) return cycleVal;
    const codes = new Set(S.rows.filter((r) => r.rep === person).map((r) => r.rep_code));
    const emails = [...new Set((dirEmails || []).filter((d) => codes.has(d.rep_code)).map((d) => d.email))];
    cycleKey = key; cycleVal = emails.length === 1 ? emails[0] : '';
    return cycleVal;
  }
  async function decorate() {
    const {S} = A(); if (!S || !S.me) return;
    // date picker on a visit (reps: their own leave)
    if (S.me.role === 'rep') document.querySelectorAll('.cal-day[data-vday]:not([data-lv])').forEach((b) => {
      b.dataset.lv = '1'; const e = api.entry(S.me.email, b.dataset.vday);
      if (e) { b.classList.add('lv-off'); b.disabled = true; b.title = `${KIND[e.kind]} (${STAT[e.status].toLowerCase()})`; }
    });
    patchPlus();
    let sel, grid, email;
    const fd = document.getElementById('fd-root');
    if (fd) { // Focus doors: the planner's own call cycle
      sel = document.getElementById('fdmo'); const gs = fd.querySelectorAll('.cc-grid'); grid = gs[gs.length - 1];
      const p = document.getElementById('fdm'); email = p && p.value ? p.value.toLowerCase() : S.me.email;
    } else if (S.tab === 'cycle') {
      sel = document.getElementById('ccm'); grid = document.querySelector('#main .cc-grid');
      email = await cycleEmail();
    } else return;
    if (!sel || !grid || !/^\d{4}-\d{2}$/.test(sel.value)) return;
    const sig = sel.value + '|' + email + '|' + cache.rows.length;
    if (grid.dataset.lv === sig) return;
    grid.dataset.lv = sig;
    grid.querySelectorAll('.cc-day:not(.cc-out)').forEach((c) => {
      const n = Number((c.querySelector('.cc-dh b') || {}).textContent); if (!n) return;
      const e = email ? api.entry(email, `${sel.value}-${pad(n)}`) : null;
      const old = c.querySelector('.lv-why'); if (old) old.remove();
      c.classList.toggle('lv-day', !!e);
      if (e) { const w = document.createElement('div'); w.className = 'cc-why lv-why'; w.textContent = `${KIND[e.kind]}${e.status === 'pending' ? ' · waiting for approval' : ''}`; c.querySelector('.cc-dh').after(w); }
    });
  }

  // ---------- "Book leave" from the ＋ on a calendar day ----------
  let plus = null; // the day whose ＋ was tapped last, and where
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.cp-add[data-cpday]');
    if (b) plus = {day: b.dataset.cpday, focus: !!b.closest('#fd-root')};
  }, true);
  async function plusWho() {
    const {S} = A();
    if (plus && plus.focus) { const p = document.getElementById('fdm'); return p && p.value ? p.value.toLowerCase() : S.me.email; }
    return (await cycleEmail()) || S.me.email;
  }
  // adds the button to the ＋ pop-up's first step (the client list)
  function patchPlus() {
    if (!plus) return;
    document.querySelectorAll('.cp-ov').forEach((ov) => {
      const act = ov.querySelector('#cp-list') && ov.querySelector('.cr-act');
      if (!act || act.querySelector('[data-lvplus]')) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost lv-plusb'; b.dataset.lvplus = '1';
      b.textContent = '🌴 Book leave'; b.title = 'Book annual, sick or unpaid leave from this day';
      b.onclick = async () => {
        const day = plus.day, who = await plusWho();
        const x = ov.querySelector('[data-cpx]'); if (x) x.click(); else ov.remove();
        openQuick(day, who);
      };
      const sp = act.querySelector('.sp'); if (sp) sp.before(b); else act.prepend(b);
    });
  }

  let qov = null;
  const qclose = () => { if (qov) { qov.remove(); qov = null; document.removeEventListener('keydown', qkey); } };
  const qkey = (e) => { if (e.key === 'Escape') qclose(); };
  async function openQuick(day, who) {
    const {esc, sb} = A(), mine = me().email;
    qclose();
    qov = document.createElement('div'); qov.className = 'lv-ov';
    qov.innerHTML = '<div class="lv-dlg" role="dialog" aria-modal="true" aria-labelledby="lvq-h"><h2 id="lvq-h">Book leave</h2><p class="note">Loading…</p></div>';
    document.body.appendChild(qov); document.addEventListener('keydown', qkey);
    qov.addEventListener('click', (e) => { if (e.target === qov || e.target.closest('[data-lvqx]')) qclose(); });
    const dlg = qov.querySelector('.lv-dlg');
    if (!L.people) { const {data} = await sb.rpc('leave_people'); L.people = data || []; }
    const people = L.people.length ? L.people : [{email: mine, full_name: me().full_name}];
    if (!people.some((p) => p.email === who)) who = mine;
    const Q = {who, kind: 'annual', from: day, to: day, note: '', check: null, moves: {}, busy: false};
    const nm = (e) => { const p = people.find((x) => x.email === e); return p ? p.full_name || p.email : e; };
    const nextQ = () => { let d = addDays(Q.check.days.length ? Q.check.days[Q.check.days.length - 1] : Q.to, 1), n = 0; while ((!isWork(d) || api.isOff(Q.who, d)) && n++ < 60) d = addDays(d, 1); return d; };
    const msg = (t, err) => { const m = dlg.querySelector('#lvq-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    function draw() {
      const c = Q.check, need = c ? c.visits.filter((v) => !Q.moves[v.id]) : [];
      dlg.innerHTML = `<h2 id="lvq-h">Book leave${Q.who !== mine ? ' for ' + esc(nm(Q.who)) : ''}</h2>
        <div class="lv-form lv-qf">
          ${people.length > 1 ? `<label class="wide">For <select id="lvq-who">${people.map((p) => `<option value="${esc(p.email)}" ${p.email === Q.who ? 'selected' : ''}>${esc(p.full_name || p.email)}${p.email === mine ? ' (me)' : ''}</option>`).join('')}</select></label>` : ''}
          <label>Type <select id="lvq-kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === Q.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label>Note <input id="lvq-note" maxlength="500" value="${esc(Q.note)}" placeholder="Optional"></label>
          <label>First day <input type="date" id="lvq-from" value="${esc(Q.from)}"></label>
          <label>Last day <input type="date" id="lvq-to" value="${esc(Q.to)}"></label>
        </div>
        <p class="note">${Q.who !== mine ? `You approve ${esc(nm(Q.who))}’s leave, so it is approved straight away.` : 'Your manager approves it; the days are blocked on your calendar straight away.'} Only working days count.</p>
        <div class="lv-check">${!c ? '<p class="note">Checking the calendar…</p>' : `
          <p class="note"><b>${c.days.length} working day${c.days.length === 1 ? '' : 's'}</b>${c.days.length ? ': ' + c.days.map((d) => `<span class="pill">${esc(dShort(d))}</span>`).join(' ') : ''}${c.taken.length ? `<br>Already leave (left out): ${c.taken.map((d) => esc(dShort(d))).join(', ')}` : ''}</p>
          ${c.visits.length ? `<h3 class="h3">Visits to move first (${c.visits.length})</h3>
            <div class="tools"><button type="button" class="btn ghost" data-lvqall="1">Move all to ${esc(dShort(nextQ()))}</button></div>
            <div class="scroll"><table class="t lv-t"><thead><tr><th class="l">Client</th><th class="l">Brand</th><th class="l">Booked for</th><th class="l">New date</th></tr></thead><tbody>
            ${c.visits.map((v) => `<tr><td class="l">${esc(v.client || v.account)}</td><td class="l">${esc(v.brand || '')}</td><td class="l">${esc(dShort(v.visit_date))}</td><td class="l"><input type="date" data-lvqmv="${v.id}" value="${esc(Q.moves[v.id] || '')}" aria-label="New date for ${esc(v.client || v.account)}"></td></tr>`).join('')}
            </tbody></table></div>` : '<p class="note">No visits booked on those days.</p>'}
          ${c.edu.length ? `<p class="msg err">${c.edu.length} education booking${c.edu.length === 1 ? '' : 's'} on those days must first be moved or cancelled on the Education calendar: ${c.edu.map((b) => `${esc(dShort(b.day))} ${esc(b.title || '')}`).join('; ')}.</p>` : ''}`}</div>
        <div class="msg" id="lvq-msg"></div>
        <div class="tools lv-qact"><button type="button" class="btn ghost" data-lvqx>Cancel</button><span class="sp"></span>${need.length ? `<span class="mini neg">${need.length} visit${need.length === 1 ? '' : 's'} still need a new date</span>` : ''}
          <button type="button" class="btn red" id="lvq-book" ${!c || !c.days.length || need.length || c.edu.length ? 'disabled' : ''}>Book ${c ? c.days.length : ''} day${c && c.days.length === 1 ? '' : 's'}</button></div>`;
    }
    async function check() {
      Q.check = null; Q.moves = {}; draw();
      if (!Q.from) return msg('Choose the first day.', true);
      if (!Q.to || Q.to < Q.from) Q.to = Q.from;
      const {data, error} = await sb.rpc('leave_conflicts', {p_email: Q.who, p_from: Q.from, p_to: Q.to});
      if (!qov) return;
      if (error) { Q.check = {days: [], taken: [], visits: [], edu: []}; draw(); return msg(clean(error.message), true); }
      Q.check = {days: (data.days || []).map((d) => String(d).slice(0, 10)), taken: (data.taken || []).map((d) => String(d).slice(0, 10)), visits: data.visits || [], edu: data.edu || []};
      draw();
      if (!Q.check.days.length) msg('No working days in that range that aren’t already leave.', true);
    }
    dlg.addEventListener('input', (e) => { if (e.target.id === 'lvq-note') Q.note = e.target.value; });
    dlg.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'lvq-kind') { Q.kind = t.value; return; }
      if (t.id === 'lvq-who') { Q.who = t.value; check(); return; }
      if (t.id === 'lvq-from') { Q.from = t.value; if (!Q.to || Q.to < Q.from) Q.to = Q.from; check(); return; }
      if (t.id === 'lvq-to') { Q.to = t.value; check(); return; }
      if (t.dataset.lvqmv) {
        if (t.value && (!isWork(t.value) || Q.check.days.includes(t.value))) { delete Q.moves[t.dataset.lvqmv]; draw(); return msg(`${dShort(t.value)} is ${isWork(t.value) ? 'one of the leave days' : 'not a working day'}: pick another date.`, true); }
        if (t.value) Q.moves[t.dataset.lvqmv] = t.value; else delete Q.moves[t.dataset.lvqmv];
        draw();
      }
    });
    dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.lvqall) { const d = nextQ(); for (const v of Q.check.visits) Q.moves[v.id] = d; draw(); return; }
      if (b.id === 'lvq-book') {
        b.disabled = true; msg('Moving visits and booking the leave…');
        const {data, error} = await sb.rpc('book_leave', {p_email: Q.who, p_from: Q.from, p_to: Q.to, p_kind: Q.kind, p_note: Q.note,
          p_moves: Object.entries(Q.moves).map(([id, to]) => ({id: Number(id), to}))});
        if (error) { b.disabled = false; return msg(clean(error.message), true); }
        const n = (data.days || []).length;
        dlg.innerHTML = `<h2>Leave booked</h2><p class="take">${n} day${n === 1 ? '' : 's'} of ${esc(KIND[Q.kind].toLowerCase())}${Q.who !== mine ? ' for ' + esc(nm(Q.who)) : ''}: <b>${data.status === 'approved' ? 'approved' : 'waiting for approval'}</b>.${data.moved ? ` ${data.moved} visit${data.moved === 1 ? '' : 's'} moved.` : ''}</p>
          <p class="note">The day${n === 1 ? ' is' : 's are'} now blocked on the calendar. See or cancel it on the Leave page.</p><div class="tools"><span class="sp"></span><button type="button" class="btn red" data-lvqx>Done</button></div>`;
        await api.reload();
        const main = document.getElementById('main');
        if (document.getElementById('fd-root')) { const tab = document.querySelector('nav.tabs [data-ftab]'); if (tab) tab.click(); }
        else if (A().S.tab === 'cycle' && window.TCVisits && main) window.TCVisits.renderCycle(main);
      }
    });
    draw(); check();
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '.lv-card{border-top:4px solid var(--red,#F9423A)}',
    '.lv-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.6rem .8rem;margin:.6rem 0}',
    '.lv-form label{display:flex;flex-direction:column;gap:.2rem;font-size:.78rem;font-weight:700}.lv-form label.wide{grid-column:1/-1}',
    '.lv-form input,.lv-form select{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem .5rem;border:1px solid #999;border-radius:3px;min-height:42px;width:100%;box-sizing:border-box;background:#fff}',
    '.lv-check{border-left:4px solid #000;padding:.4rem .8rem;margin:.6rem 0;background:#fff}.lv-check .pill{margin:.1rem 0}',
    '.lv-t input[type=date]{font:inherit;padding:.35rem .4rem;border:1px solid #999;border-radius:3px;min-height:38px}',
    '.lv-st{display:inline-block;font-size:.68rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;padding:.1rem .4rem;border-radius:3px;background:#E5E5E5;color:#000}',
    '.lv-st.lv-approved{background:#000;color:#fff}.lv-st.lv-pending{background:#DA291C;color:#fff}.lv-st.lv-declined,.lv-st.lv-cancelled{background:#fff;border:1px solid #999;color:#4A4A4A}',
    '.lv-req{border:1px solid #E5E5E5;border-left:5px solid #DA291C;padding:.6rem .8rem;margin:.5rem 0;background:#fff}.lv-req-h{display:flex;gap:.6rem;align-items:baseline;justify-content:space-between;flex-wrap:wrap}',
    '.lv-acts{white-space:nowrap}.lv-acts .btn{margin:.1rem .1rem}.lv-past td{color:#6B6B6B}.lv-edu{margin:.3rem 0 .6rem;padding-left:1.1rem;font-size:.88rem}',
    'nav.tabs [data-ltab]{position:relative}.lv-badge{display:inline-block;min-width:1.1rem;margin-left:.35rem;padding:0 .3rem;border-radius:9px;background:#DA291C;color:#fff;font-size:.66rem;line-height:1.1rem;text-align:center;letter-spacing:0}.lv-badge[hidden]{display:none}',
    '.cc-day.lv-day{background:repeating-linear-gradient(45deg,#fdecea,#fdecea 6px,#fff 6px,#fff 12px)}.cc-why.lv-why{color:#AB2328;font-weight:700}',
    '.cal-day.lv-off{background:repeating-linear-gradient(45deg,#fdecea,#fdecea 4px,#fff 4px,#fff 8px)!important;color:#AB2328!important;text-decoration:line-through}',
    '.lv-ov{position:fixed;inset:0;background:rgba(16,24,32,.55);display:flex;align-items:flex-start;justify-content:center;z-index:10000;overflow:auto;padding:4vh 10px}',
    '.lv-dlg{background:#fff;max-width:40rem;width:100%;padding:1.1rem 1.2rem 1rem;border-top:5px solid var(--red,#F9423A);box-shadow:0 18px 50px rgba(0,0,0,.3)}.lv-dlg h2{margin-top:0}',
    '.lv-form.lv-qf{grid-template-columns:repeat(2,minmax(0,1fr))}.lv-qact{display:flex;align-items:center;gap:.5rem;border-top:1px solid #E5E5E5;padding-top:.7rem;margin-top:.7rem}.lv-qact .sp,.lv-plusb+.sp{flex:1}',
    '.tc-more-btn .lv-badge{margin:0 .1rem 0 .3rem}',
    '@media (max-width:900px){.lv-form{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media (max-width:600px){.lv-form,.lv-form.lv-qf{grid-template-columns:1fr}.lv-acts{white-space:normal}.lv .tools .btn{width:100%}.lv-qact{flex-wrap:wrap}.lv-qact .btn{flex:1}}',
  ].join('\n');
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick, started = false;
  const _el = (recs) => recs.some((r) => { for (const n of r.addedNodes) if (n.nodeType === 1) return true; for (const n of r.removedNodes) if (n.nodeType === 1) return true; return false; });
  new MutationObserver((recs) => {
    if (tick || (started && !_el(recs))) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      if (!started) { started = true; api.ready().then(() => decorate()); A().sb.rpc('leave_pending_for_me').then(({data}) => { if (data) { L.pending = data; badge(); } }); }
      injectTab();
      const {S} = A();
      if (L.open && S.tab === 'leave' && !S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('lv-root')) { mark(); render(main, true); } }
      decorate().catch(() => {});
    }, 150);
  }).observe(document.body, {childList: true, subtree: true});
})();
