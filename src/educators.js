/* Twincare Sales Dashboard: educators (education managers who educate on several brands).
   - Admins set up educators (name, email, mobile, start address, linked brands) on the Education › Educators page; they sign
     in like everyone else. A manager can also educate (head of education): they keep the manager role and get both sets of pages. An educator only sees Education pages: their calendar (call cycle), requests, education types and
     scorecard.
   - Reps, managers, executives and admins book an educator for the brands they share: pick the educator, see their calendar,
     pick a day, fill in the booking (brand, salon, education type and its duration, contact person, address, number, email,
     focus), choose one of the free start times (driving time to and from the educator's other bookings allowed for, by Google
     Maps; a 45-minute buffer without it) and send a tentative booking. The educator is emailed (the booker can also send a
     WhatsApp from the confirmation), then confirms, requests a new date or declines. Once confirmed the booking is on the
     educator's calendar and the salon gets a confirmation email.
   - Educator KPIs (per week, Monday to Friday): strike rate = confirmed education hours / 28 (Mon-Thu 6 h, Fri 4 h; a public
     holiday takes its hours off), target 90%; classes/seminars = tickets sold / ticket target, target 90%; new account demos
     = demos booked / (2 x the educator's brands), target 100%; orders = completed bookings ticked "Placed order", 2 a week.
   - Seminars: the educator adds them to their own calendar (description, length, ticket target; once set only an admin can
     change the target) and updates tickets sold until the 5th working day after the class; after that only an admin can.
   - Google address search (attachPlaces, also window.TCPlaces): salon address in the booking pop-up, the educator's start
     address and the prospect address suggest Google addresses as you type; picking one fills the exact address and pin.
   - Leave (leave.js): an educator's leave days (pending or approved) show as "On leave" on their calendar, can't be booked,
     and take their hours off the 28 (as public holidays do). While travelling, an away address (Leave tab › Travel) is where
     the day starts for drive times (worked out in the edge function).
   - Tickets (tickets.js, window.TCTickets): each sale is recorded with the buyer (salon, full name, number, email); tickets
     sold = the sum of the sales. Anyone can sell from the class here or from a call, until 5 working days after the class.
   Booking changes go through the "edu-booking" edge function; the rules are enforced in the database.
   kpis() and the week helpers are pure and run in Node for testing. */
(function (root) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(s + 'T00:00:00');
  const addDays = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return iso(d); };
  const HOURS = {1: 6, 2: 6, 3: 6, 4: 6, 5: 4}; // education hours expected per weekday (28 a week)
  const ACTIVE = ['tentative', 'confirmed', 'move_requested'];
  const mondayOf = (s) => { const d = dOf(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return iso(d); };
  const weekDays = (mon) => [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
  function benchmark(mon, isHoliday) { let h = 0; for (const s of weekDays(mon)) if (!(isHoliday && isHoliday(s))) h += HOURS[dOf(s).getDay()]; return h; }
  // KPIs for one educator and one week. b = the educator's bookings; brands = the educator's brands.
  function kpis(b, mon, brands, isHoliday) {
    const days = new Set(weekDays(mon)), wk = b.filter((x) => days.has(x.day));
    const conf = wk.filter((x) => x.status === 'confirmed');
    const hours = conf.reduce((s, x) => s + x.duration_min, 0) / 60, bench = benchmark(mon, isHoliday);
    const demoList = wk.filter((x) => x.kind === 'demo' && ACTIVE.includes(x.status));
    const byBrand = new Map((brands || []).map((x) => [x, 0])); for (const x of demoList) byBrand.set(x.brand, (byBrand.get(x.brand) || 0) + 1);
    const need = 2 * (brands || []).length;
    const orders = wk.filter((x) => x.done && (x.tasks || []).includes('Placed order')).length;
    const sem = wk.filter((x) => x.kind === 'seminar' && x.status !== 'cancelled');
    const target = sem.reduce((s, x) => s + (Number(x.ticket_target) || 0), 0), sold = sem.reduce((s, x) => s + (Number(x.tickets_sold) || 0), 0);
    return {hours: Math.round(hours * 100) / 100, bench, strike: bench ? hours / bench : null,
      demos: demoList.length, demoNeed: need, demoPct: need ? demoList.length / need : null, byBrand: [...byBrand].map(([brand, n]) => ({brand, n})),
      orders, orderNeed: 2, orderPct: orders / 2, seminars: sem.length, target, sold, ticketPct: target ? sold / target : null};
  }
  const api = {kpis, benchmark, mondayOf, weekDays, HOURS};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCEdu = api;

  // ------------------------------------------------------------ browser only -------------------------------------------
  const A = () => window.TCApp;
  const today = () => iso(new Date());
  const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const durTxt = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`);
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const longD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const KIND = {education: 'Education', demo: 'New account demo', seminar: 'Class / seminar'};
  const STATUS = {tentative: 'Waiting for educator', move_requested: 'New date proposed', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled', proposed: 'Proposed new time'};
  const TASKS = ['Placed order', 'Sold promotion', 'Sold line extensions', 'Booked new account demo', 'Booked follow-up education'];
  const pctTxt = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  // leave days (pending or approved) of the educator on screen, per educator: leave_days_for gives dates only, to anyone
  const offDays = new Map();
  let offFor = '';
  async function loadOff(email, from, to) {
    offFor = email;
    try { const {data, error} = await A().sb.rpc('leave_days_for', {p_email: email, p_from: from, p_to: to}); if (error) throw error;
      const set = offDays.get(email) || new Set(); for (const d of data || []) set.add(String(d).slice(0, 10)); offDays.set(email, set); }
    catch (e) { /* the calendar still works without leave days */ }
  }
  const offHol = (email) => (s) => holiday(s) || !!(offDays.get(email) && offDays.get(email).has(s));
  const blocked = (s) => ([0, 6].includes(dOf(s).getDay()) ? 'Weekend' : holiday(s) ? 'Public holiday' : offDays.get(offFor) && offDays.get(offFor).has(s) ? 'On leave' : null);
  const waNum = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '27' + d.slice(1); return d.length >= 11 ? d : ''; };
  const shiftM = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
  const me = () => A().S.me;
  const role = () => (me() ? me().role : null);
  const isEdu = () => role() === 'educator';
  // head of education (settings edu_head): every educator reports to them; they see all educators across all brands
  const isHead = () => !!me() && String(((A().S && A().S.settings) || {}).edu_head || '').toLowerCase() === me().email;
  const FALLBACK = ['#1D4E89', '#2E7D32', '#6A1B9A', '#00695C', '#AD1457', '#8A6100', '#283593', '#A84300', '#37474F', '#880E4F'];
  function brandColour(b) {
    if (!b) return '#6B6B6B';
    let map = {}; try { map = JSON.parse((A().S.settings && A().S.settings.brand_colours) || '{}') || {}; } catch (e) { map = {}; }
    if (map[b]) return map[b];
    let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return FALLBACK[h % FALLBACK.length];
  }
  async function fn(body) {
    const {data, error} = await A().sb.functions.invoke('edu-booking', {body});
    if (error) { let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep */ } throw new Error(msg); }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  async function pageAll(build) {
    const out = [];
    for (let from = 0; ; from += 1000) { const {data, error} = await build().range(from, from + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; }
    return out;
  }

  // ---------- state ----------
  const E = {open: false, view: null, dir: null, courses: null, edu: '', month: null, day: null, week: null, mineFil: 'up', teamEdu: '', link: null, editEdu: null};
  let cache = {key: '', rows: []};
  // a manager can also educate (head of education): they keep the manager pages and get the educator pages too
  const teaches = () => isEdu() || (E.dir || []).some((d) => d.email === (me() || {}).email);
  const views = () => isEdu() ? [['cal', 'My calendar'], ['req', 'Requests'], ['courses', 'Education types'], ['score', 'Scorecard']]
    : [['book', 'Book an educator'], ['mine', 'My bookings']].concat(['admin', 'executive', 'manager'].includes(role()) ? [['team', 'Educators']] : [])
      .concat(teaches() ? [['cal', 'My education calendar'], ['req', 'My requests'], ['courses', 'My education types'], ['score', 'My educator scorecard']] : []);
  const myBrands = () => [...new Set(A().S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
  async function loadDir(force) {
    if (E.dir && !force) return E.dir;
    const [d, c] = await Promise.all([A().sb.rpc('edu_directory'), A().sb.from('edu_courses').select('*').order('brand').order('name')]);
    if (d.error) throw d.error; if (c.error) throw c.error;
    E.dir = d.data || []; E.courses = c.data || [];
    return E.dir;
  }
  const eduName = (e) => { const x = (E.dir || []).find((d) => d.email === e); return x ? x.full_name || x.email : e; };
  const bookable = () => { const mine = new Set(myBrands()); return (E.dir || []).filter((d) => role() === 'admin' || isHead() || d.brands.some((b) => mine.has(b))); };
  async function loadBookings(filter, key) {
    if (key && cache.key === key) return cache.rows;
    const rows = await pageAll(() => filter(A().sb.from('edu_bookings').select('*')).order('day').order('start_min'));
    if (key) cache = {key, rows};
    return rows;
  }
  const bust = () => { cache = {key: '', rows: []}; };

  // ---------- tab wiring ----------
  function injectTab() {
    const S = A().S; if (!S || !S.me) return;
    const nav = document.querySelector('nav.tabs'); if (!nav) return;
    if (isEdu()) {
      if (nav.dataset.edu === '1') return;
      nav.dataset.edu = '1';
      nav.innerHTML = views().map(([k, t]) => `<button type="button" data-etab="${k}">${t}</button>`).join('');
      nav.querySelectorAll('[data-etab]').forEach((b) => b.onclick = () => openTab(b.dataset.etab));
      const w = document.querySelector('header .who'); if (w) w.innerHTML = w.innerHTML.replace('· undefined', '· Educator');
      openTab(E.view || 'cal'); // a fresh nav means the app redrew the page: always come back to the educator's pages
      return;
    }
    if (nav.querySelector('[data-etab]')) return;
    const b = document.createElement('button'); b.type = 'button'; b.dataset.etab = 'edu'; b.textContent = 'Education';
    b.onclick = () => openTab(E.view && views().some((v) => v[0] === E.view) ? E.view : 'book');
    const after = nav.querySelector('[data-tab="followup"]') || nav.lastElementChild; after.after(b);
    nav.addEventListener('click', (e) => { const x = e.target.closest('button'); if (x && !x.dataset.etab) E.open = false; }, true);
    if (E.open && S.tab === 'edu') mark();
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('on', isEdu() ? b.dataset.etab === E.view : b.dataset.etab === 'edu'));
  function openTab(v) {
    const S = A().S; closeModal();
    E.open = true; E.view = v; S.tab = 'edu'; S.client = null; mark();
    const main = document.getElementById('main'); if (!main) return;
    main.onclick = null; main.onchange = null; main.onkeydown = null;
    render(main);
  }

  let busy = false, again = false;
  async function render(main) {
    if (busy) { again = true; return; } busy = true;
    const {esc} = A();
    try {
      if (!main.querySelector('#edu-root')) main.innerHTML = '<div class="tc-loading" id="edu-root">Loading education…</div>';
      await loadDir();
      const subnav = isEdu() ? '' : `<div class="chips edu-sub" role="tablist">${views().map(([k, t]) => `<button type="button" data-ev="${k}" class="${E.view === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
      let html = '';
      if (E.view === 'book') html = await viewBook();
      else if (E.view === 'mine') html = await viewMine();
      else if (E.view === 'team') html = await viewTeam();
      else if (E.view === 'cal') html = await viewCal(me().email, true);
      else if (E.view === 'req') html = await viewReq();
      else if (E.view === 'courses') html = viewCourses();
      else if (E.view === 'score') html = await viewScore(me().email);
      if (!E.open) return;
      main.innerHTML = `<div id="edu-root" class="edu">${subnav}${html}</div>`;
      bind(main);
      const ua = document.getElementById('u-addr'); if (ua) attachPlaces(ua);
      if (E.link) focusLink(main);
    } catch (e) { main.innerHTML = `<div id="edu-root"><p class="msg err">Education could not load: ${esc(e.message || e)}</p></div>`; }
    finally { busy = false; if (again) { again = false; render(main); } }
  }
  const redraw = () => { const m = document.getElementById('main'); if (m && E.open) render(m); };
  const say = (t, err) => { const m = document.getElementById('edu-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };

  // ---------- Book an educator ----------
  async function viewBook() {
    const {esc} = A(), list = bookable();
    if (!list.length) return `<section class="card"><h2>Book an educator</h2><p class="note">No educators are set up yet for the brands you work on. An admin adds them on Education › Educators.</p></section>`;
    if (!E.edu || !list.some((d) => d.email === E.edu)) E.edu = list[0].email;
    if (!E.month) E.month = today().slice(0, 7);
    const d = list.find((x) => x.email === E.edu), from = `${E.month}-01`, to = `${E.month}-${pad(new Date(+E.month.slice(0, 4), +E.month.slice(5), 0).getDate())}`;
    const [{data, error}] = await Promise.all([A().sb.rpc('edu_busy', {p_educator: E.edu, p_from: from, p_to: to}), loadOff(E.edu, from, to)]); if (error) throw error;
    const busyRows = data || [], wa = waNum(d.phone);
    const shared = d.brands.filter((b) => role() === 'admin' || myBrands().includes(b));
    return `<section class="card edu-card"><h2>Book an educator</h2>
      <p class="note">Pick the educator and a day, then fill in the booking. Only start times that leave room for the drive to and from the educator’s other bookings are offered. The educator gets the request by email to confirm or move; the salon is emailed once it is confirmed.</p>
      <div class="filters"><label>Educator <select id="e-edu">${list.map((x) => `<option value="${esc(x.email)}" ${x.email === E.edu ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></label>
        <span class="edu-brands">${shared.map((b) => `<span class="pill" style="--bc:${brandColour(b)}">${esc(b)}</span>`).join('')}</span>
        ${wa ? `<a class="btn ghost" href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">WhatsApp ${esc((d.full_name || '').split(' ')[0] || 'educator')}</a>` : ''}</div>
      ${monthGrid(busyRows, 'book')}
      ${E.day ? dayPanel(busyRows, E.day) : '<p class="note">Tap a day to see the educator’s bookings and request a time.</p>'}
      <div class="msg" id="edu-msg"></div></section>`;
  }
  function monthGrid(rows, mode) {
    const {esc} = A(), [y, m] = E.month.split('-').map(Number), last = new Date(y, m, 0).getDate(), t = today();
    const byDay = new Map(); for (const r of rows) { if (!byDay.has(r.day)) byDay.set(r.day, []); byDay.get(r.day).push(r); }
    let cells = '', lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; if (lead > 4) lead = 0;
    for (let i = 0; i < lead; i++) cells += '<span class="edu-pad"></span>';
    for (let d = 1; d <= last; d++) {
      const s = `${E.month}-${pad(d)}`, dw = dOf(s).getDay(); if (dw === 0 || dw === 6) continue;
      const why = blocked(s), past = s < t, list = (byDay.get(s) || []).filter((r) => r.status !== 'proposed' || true);
      const mins = list.reduce((a, r) => a + r.duration_min, 0), cap = HOURS[dw] * 60;
      const fill = Math.min(100, Math.round(mins / cap * 100));
      const lab = why ? why : mins ? `${durTxt(mins)} booked` : 'Free';
      cells += `<button type="button" class="edu-day${E.day === s ? ' on' : ''}${s === t ? ' today' : ''}${why ? ' off' : ''}${past ? ' past' : ''}" data-eday="${s}" ${why ? 'disabled' : ''} aria-label="${esc(longD(s))}: ${esc(lab)}">
        <b>${d}</b><small>${esc(lab)}</small>${!why ? `<i class="edu-load"><i style="width:${fill}%"></i></i>` : ''}</button>`;
    }
    return `<div class="edu-cal"><div class="edu-cal-h"><button type="button" class="btn ghost edu-nav" data-emon="-1" aria-label="Previous month">‹</button><b>${MON[m - 1]} ${y}</b><button type="button" class="btn ghost edu-nav" data-emon="1" aria-label="Next month">›</button></div>
      <div class="edu-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((x) => `<span class="edu-dow">${x}</span>`).join('')}${cells}</div>
      <p class="mini">Bar = share of the day’s education hours already booked (6 h Monday–Thursday, 4 h Friday).${mode === 'book' ? '' : ''}</p></div>`;
  }
  function dayPanel(rows, s) {
    const {esc} = A(), list = rows.filter((r) => r.day === s).sort((a, b) => a.start_min - b.start_min), past = s < today(), why = blocked(s);
    return `<div class="edu-dp"><h3 class="h3">${esc(longD(s))}</h3>
      ${list.length ? `<ul class="edu-blocks">${list.map((r) => `<li class="st-${r.status}"><b>${hm(r.start_min)}–${hm(r.start_min + r.duration_min)}</b> ${r.visible ? `${esc(r.title || '')} · ${esc(r.salon_name || '')} <span class="pill" style="--bc:${brandColour(r.brand)}">${esc(r.brand || '')}</span>` : '<span class="sub">Booked</span>'} <span class="edu-st">${esc(STATUS[r.status] || r.status)}</span></li>`).join('')}</ul>` : '<p class="note">Nothing booked yet on this day.</p>'}
      ${past || why ? '<p class="note">This day can’t be booked.</p>' : '<button type="button" class="btn red" data-enew="1">Request a booking on this day</button>'}</div>`;
  }

  // the booking pop-up
  let pros = null;
  async function loadProspects() {
    if (pros) return pros;
    const [p, pb] = await Promise.all([A().sb.from('prospects').select('code,name,contact,phone,email,area,status').eq('status', 'open'), A().sb.from('prospect_brands').select('code,brand')]);
    pros = {list: p.data || [], brands: pb.data || []};
    return pros;
  }
  async function openBooking() {
    const {esc, S} = A(), d = (E.dir || []).find((x) => x.email === E.edu); if (!d) return;
    const brands = d.brands.filter((b) => role() === 'admin' || myBrands().includes(b));
    const F = {brand: brands.length === 1 ? brands[0] : '', account: null, course: null, start: null, slots: null};
    await loadProspects().catch(() => null);
    const dlg = modal(`<h2>Request ${esc(d.full_name || d.email)}</h2><p class="note">${esc(longD(E.day))} · a tentative booking until the educator confirms.</p>
      <div class="edu-form">
        <label>Brand <select id="b-brand"><option value="">Choose…</option>${brands.map((b) => `<option ${b === F.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <label>Salon name <input id="b-salon" list="b-salons" autocomplete="off" placeholder="Start typing a client or prospect"><datalist id="b-salons"></datalist><small id="b-acc" class="mini"></small></label>
        <label>Education type <select id="b-course" disabled><option value="">Choose the brand first</option></select></label>
        <label>Duration <input id="b-dur" readonly placeholder="Set by the education type"></label>
        <label>Contact person <input id="b-cp" maxlength="120"></label>
        <label>Salon contact number <input id="b-ph" type="tel" maxlength="40"></label>
        <label class="wide">Salon address <input id="b-addr" maxlength="300" placeholder="Start typing the salon name or address"></label>
        <label class="wide">Salon email <input id="b-em" type="email" maxlength="160" placeholder="The confirmation goes here"></label>
        <label class="wide">Additional information and focus <textarea id="b-focus" rows="3" maxlength="2000" placeholder="What should the education focus on?"></textarea></label>
      </div>
      <div class="tools"><button type="button" class="btn" id="b-find">Find available times</button></div>
      <div id="b-slots"></div><div class="msg" id="b-msg"></div>
      <div class="tools edu-foot"><button type="button" class="btn red" id="b-send" disabled>Send tentative booking</button><button type="button" class="btn ghost" data-eclose>Cancel</button></div>`);
    const $ = (id) => dlg.querySelector('#' + id), msg = (t, err) => { $('b-msg').className = 'msg' + (err ? ' err' : ''); $('b-msg').textContent = t; };
    const clients = () => {
      if (!F.brand) return [];
      const m = new Map(); for (const r of S.rows) if (r.brand === F.brand && !m.has(r.account)) m.set(r.account, {account: r.account, name: r.client});
      const pb = new Set(((pros && pros.brands) || []).filter((x) => x.brand === F.brand).map((x) => x.code));
      for (const p of (pros && pros.list) || []) if (pb.has(p.code)) m.set(p.code, {account: p.code, name: p.name, prospect: p});
      return [...m.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    };
    const label = (c) => `${c.name} · ${c.account}${c.prospect ? ' (prospect)' : ''}`;
    const resetSlots = () => { F.start = null; F.slots = null; $('b-slots').innerHTML = ''; $('b-send').disabled = true; };
    const fillBrand = () => {
      $('b-salons').innerHTML = clients().map((c) => `<option value="${esc(label(c))}"></option>`).join('');
      const cs = (E.courses || []).filter((c) => c.educator_email === E.edu && c.brand === F.brand && c.active);
      $('b-course').disabled = !F.brand || !cs.length;
      $('b-course').innerHTML = !F.brand ? '<option value="">Choose the brand first</option>' : cs.length ? `<option value="">Choose…</option>${cs.map((c) => `<option value="${c.id}">${esc(c.name)} · ${esc(KIND[c.kind])} · ${durTxt(c.duration_min)}</option>`).join('')}` : '<option value="">The educator has no education types for this brand yet</option>';
      F.course = null; $('b-dur').value = ''; resetSlots();
    };
    $('b-brand').onchange = (e) => { F.brand = e.target.value; F.account = null; $('b-acc').textContent = ''; fillBrand(); };
    $('b-course').onchange = (e) => { F.course = (E.courses || []).find((c) => String(c.id) === e.target.value) || null; $('b-dur').value = F.course ? durTxt(F.course.duration_min) : ''; resetSlots(); };
    $('b-salon').onchange = async (e) => {
      const c = clients().find((x) => label(x) === e.target.value);
      F.account = c ? c.account : null;
      $('b-acc').textContent = c ? `Account ${c.account}${c.prospect ? ' · prospect' : ''}` : e.target.value.trim() ? 'Not on your client list: booked as a new salon' : '';
      if (c) {
        e.target.value = c.name;
        let x = null;
        const r = await A().sb.from('salon_contacts').select('*').eq('account', c.account).maybeSingle(); if (r.data) x = r.data;
        const p = c.prospect || {};
        const put = (id, v) => { if (v && !$(id).value) $(id).value = v; };
        put('b-cp', x ? x.contact_person : p.contact); put('b-ph', x ? x.phone : p.phone); put('b-addr', x ? x.address : p.area); put('b-em', x ? x.email : p.email);
      }
      resetSlots();
    };
    $('b-addr').oninput = resetSlots;
    attachPlaces($('b-addr'), resetSlots);
    if (F.brand) fillBrand();
    $('b-find').onclick = async () => {
      if (!F.brand) return msg('Choose the brand.', true);
      if (!F.course) return msg('Choose the education type.', true);
      if (!$('b-addr').value.trim()) return msg('Enter the salon address so driving time can be worked out.', true);
      $('b-find').disabled = true; msg('Checking the educator’s day and driving times…');
      try {
        const r = await fn({action: 'slots', educator: E.edu, day: E.day, duration: F.course.duration_min, address: $('b-addr').value.trim(), account: F.account});
        F.slots = r; msg((r.notes || []).join(' '));
        $('b-slots').innerHTML = slotHtml(r, 'b');
        $('b-slots').querySelectorAll('[data-slot]').forEach((b) => b.onclick = () => { F.start = Number(b.dataset.slot); $('b-slots').querySelectorAll('[data-slot]').forEach((x) => x.classList.toggle('on', x === b)); $('b-send').disabled = false; });
      } catch (err) { msg(err.message, true); } finally { $('b-find').disabled = false; }
    };
    $('b-send').onclick = async () => {
      if (F.start == null) return msg('Pick a start time.', true);
      $('b-send').disabled = true; msg('Sending the booking…');
      try {
        const r = await fn({action: 'book', educator: E.edu, brand: F.brand, course_id: F.course.id, day: E.day, start_min: F.start, account: F.account,
          salon_name: $('b-salon').value.trim(), contact_person: $('b-cp').value.trim(), address: $('b-addr').value.trim(), phone: $('b-ph').value.trim(), email: $('b-em').value.trim(), focus: $('b-focus').value.trim()});
        bust(); const b = r.booking;
        dlg.innerHTML = `<h2>Booking sent</h2><p class="take">${esc(b.title)} at <b>${esc(b.salon_name)}</b>, ${esc(longD(b.day))} ${hm(b.start_min)}–${hm(b.start_min + b.duration_min)}, is <b>waiting for ${esc(eduName(b.educator_email))}</b> to confirm.</p>
          <p class="note">${esc(eduName(b.educator_email))} has been emailed (you’re on copy). The time is held on their calendar. You’ll get an email when they respond.${r.warn ? ' <b class="neg">' + esc(r.warn) + '</b>' : ''}</p>
          <div class="tools">${r.whatsapp ? `<a class="btn red" target="_blank" rel="noopener noreferrer" href="https://wa.me/${r.whatsapp}?text=${encodeURIComponent(waText(b))}">Send a WhatsApp too</a>` : ''}<button type="button" class="btn ghost" data-eclose>Done</button></div>`;
        redraw();
      } catch (err) { msg(err.message, true); $('b-send').disabled = false; }
    };
  }
  // WhatsApp from the booker's own phone to the educator: the details plus a link that opens the booking on the dashboard,
  // where the educator (signed in) confirms it or requests a new date
  const first = (n) => String(n || '').trim().split(/\s+/)[0];
  const bookLink = (b) => `${location.origin}/?edu=${b.id}`;
  const waText = (b) => [`Hi ${first(eduName(b.educator_email))}, I've requested you for an education booking on the Twincare dashboard:`,
    `${b.brand} · ${b.title} (${durTxt(b.duration_min)})`, `${b.salon_name}${b.address ? ', ' + b.address : ''}`, `${longD(b.day)} at ${hm(b.start_min)}`,
    '', `Please confirm it or request a new date here: ${bookLink(b)}`, '', `Thanks, ${first(me().full_name || me().email)}`].join('\n');
  function slotHtml(r, pre) {
    const {esc} = A();
    if (!r.slots || !r.slots.length) return `<p class="msg err">No start time fits on this day${r.reason ? ' (' + esc(r.reason) + ')' : ''} once driving time is allowed for. Try another day.</p>`;
    const src = r.source === 'google' ? 'Driving times from Google Maps.' : r.source === 'mixed' ? 'Driving times from Google Maps where the addresses were found; 45 minutes elsewhere.' : '45 minutes allowed between bookings.';
    return `<p class="note"><b>${r.slots.length} start time${r.slots.length === 1 ? '' : 's'} free.</b> ${src}</p><div class="edu-slots">${r.slots.map((x) => `<button type="button" class="edu-slot" data-slot="${x.start}" title="${x.from != null ? `Drive in: ${x.from} min` : 'First booking of the day'}${x.to != null ? ` · drive to the next booking: ${x.to} min` : ''}">${hm(x.start)}${x.from != null ? `<small>${x.from} min drive</small>` : ''}</button>`).join('')}</div>`;
  }

  // ---------- My bookings (as booker) ----------
  async function viewMine() {
    const {esc} = A(), rows = await loadBookings((q) => q.eq('booked_by', me().email), 'mine');
    const t = today(), list = rows.filter((b) => b.kind !== 'seminar' && (E.mineFil === 'all' || (E.mineFil === 'up' ? b.day >= t && ACTIVE.includes(b.status) : b.day < t || !ACTIVE.includes(b.status))));
    const act = (b) => {
      const out = [], wa = waNum(((E.dir || []).find((d) => d.email === b.educator_email) || {}).phone);
      if (b.status === 'move_requested') out.push(`<button type="button" class="btn red" data-eacc="${b.id}">Accept ${esc(short(b.proposed_day))} ${hm(b.proposed_start_min)}</button>`);
      if (ACTIVE.includes(b.status) && !b.done) out.push(`<button type="button" class="btn ghost" data-ecan="${b.id}">Cancel</button>`);
      if (wa && ACTIVE.includes(b.status)) out.push(`<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="https://wa.me/${wa}?text=${encodeURIComponent(waText(b))}">WhatsApp</a>`);
      return out.join(' ');
    };
    return `<section class="card edu-card"><h2>My bookings</h2><p class="note">Education you have booked. When an educator asks for a new date, check it with the salon, then accept it (the salon is emailed) or cancel.</p>
      <div class="chips">${[['up', 'Upcoming'], ['past', 'Past and closed'], ['all', 'All']].map(([k, l]) => `<button type="button" data-emf="${k}" class="${E.mineFil === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Educator</th><th class="l">Salon</th><th class="l">Brand · type</th><th class="l">Status</th><th class="l"></th></tr></thead><tbody>
      ${list.map((b) => `<tr id="eb-${b.id}"><td class="l">${esc(short(b.day))}<div class="mini">${hm(b.start_min)}–${hm(b.start_min + b.duration_min)}</div></td><td class="l">${esc(eduName(b.educator_email))}</td>
        <td class="l">${esc(b.salon_name || '')}<div class="mini">${esc(b.contact_person || '')}</div></td><td class="l">${esc(b.brand)}<div class="mini">${esc(b.title)}</div></td>
        <td class="l"><span class="edu-badge st-${b.status}${b.done ? ' st-done' : ''}">${b.done ? 'Completed' : esc(STATUS[b.status])}</span>${b.status === 'move_requested' ? `<div class="mini">Proposed: ${esc(longD(b.proposed_day))} ${hm(b.proposed_start_min)}<br>“${esc(b.educator_note || '')}”</div>` : b.educator_note && b.status === 'declined' ? `<div class="mini">“${esc(b.educator_note)}”</div>` : b.cancel_reason ? `<div class="mini">“${esc(b.cancel_reason)}”</div>` : ''}</td>
        <td class="l edu-acts">${act(b)}</td></tr>`).join('') || '<tr><td class="l" colspan="6">No bookings here yet.</td></tr>'}
      </tbody></table></div><div class="msg" id="edu-msg"></div></section>`;
  }

  // ---------- Educator: calendar (call cycle) ----------
  async function viewCal(email, own) {
    const {esc} = A();
    if (!E.month) E.month = today().slice(0, 7);
    const [y, m] = E.month.split('-').map(Number), from = `${E.month}-01`, to = `${E.month}-${pad(new Date(y, m, 0).getDate())}`;
    const [rows] = await Promise.all([loadBookings((q) => q.eq('educator_email', email).gte('day', addDays(from, -7)).lte('day', addDays(to, 7)), 'cal|' + email + '|' + E.month), loadOff(email, from, to)]);
    const t = today(), live = rows.filter((b) => ACTIVE.includes(b.status));
    const weeks = []; let wk = null;
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) { const s = `${E.month}-${pad(d)}`, dw = dOf(s).getDay(); if (!wk || dw === 1) { wk = Array(5).fill(null); weeks.push(wk); } if (dw >= 1 && dw <= 5) wk[dw - 1] = s; }
    for (let i = weeks.length - 1; i >= 0; i--) if (!weeks[i].some(Boolean)) weeks.splice(i, 1);
    const chip = (b, prop) => `<button type="button" class="edu-chip st-${prop ? 'proposed' : b.status}${b.done ? ' st-done' : ''}" style="--bc:${brandColour(b.brand)}" data-eb="${b.id}" title="${esc(`${b.title} · ${b.salon_name || b.address || ''} · ${STATUS[prop ? 'proposed' : b.status]}`)}">
      <i>${b.done ? '✓' : b.kind === 'seminar' ? '★' : prop ? '↻' : b.status === 'confirmed' ? '●' : '○'}</i>${hm(prop ? b.proposed_start_min : b.start_min)} ${esc(b.kind === 'seminar' ? b.title : b.salon_name || '')}</button>`;
    const cell = (s) => {
      if (!s) return '<div class="cc-day cc-out"></div>';
      const why = blocked(s), list = live.filter((b) => b.day === s).map((b) => [b, false]).concat(live.filter((b) => b.status === 'move_requested' && b.proposed_day === s).map((b) => [b, true])).sort((a, b) => (a[1] ? a[0].proposed_start_min : a[0].start_min) - (b[1] ? b[0].proposed_start_min : b[0].start_min));
      const hrs = live.filter((b) => b.day === s && b.status === 'confirmed').reduce((a, b) => a + b.duration_min, 0);
      return `<div class="cc-day${why ? ' cc-off' : ''}${s === t ? ' cc-today' : ''}"><div class="cc-dh"><b>${Number(s.slice(8))}</b><span>${esc(dOf(s).toLocaleDateString('en-ZA', {weekday: 'short'}))}</span>${hrs ? `<i title="Confirmed education hours">${durTxt(hrs)}</i>` : ''}</div>
        ${why ? `<div class="cc-why">${esc(why)}</div>` : ''}${list.map(([b, p]) => chip(b, p)).join('')}</div>`;
    };
    const waiting = live.filter((b) => b.status === 'tentative').length;
    return `<section class="card edu-card"><h2>${own ? 'My calendar' : esc(eduName(email)) + '’s calendar'} · ${MON[m - 1]} ${y}</h2>
      <p class="note">${own ? 'Your call cycle: every booking and class. ○ waiting for you · ● confirmed · ↻ new date proposed · ★ class/seminar · ✓ completed. Tap a booking to confirm, move, complete (call report) or sell tickets. Travelling? Add an away address on the Leave tab so drive times start from there.' : 'Read only. ○ waiting · ● confirmed · ↻ new date proposed · ★ class/seminar · ✓ completed.'}${own && waiting ? ` <b>${waiting} booking${waiting === 1 ? ' is' : 's are'} waiting for you</b> on Requests.` : ''}</p>
      <div class="tools"><button type="button" class="btn ghost edu-nav" data-emon="-1" aria-label="Previous month">‹</button><b class="edu-mlab">${MON[m - 1]} ${y}</b><button type="button" class="btn ghost edu-nav" data-emon="1" aria-label="Next month">›</button>
        ${own ? '<button type="button" class="btn red" data-esem="1">+ Add a class / seminar</button>' : ''}</div>
      <div class="cc-grid"><div class="cc-hd">Monday</div><div class="cc-hd">Tuesday</div><div class="cc-hd">Wednesday</div><div class="cc-hd">Thursday</div><div class="cc-hd">Friday</div>${weeks.map((w) => w.map(cell).join('')).join('')}</div>
      <div class="msg" id="edu-msg"></div></section>`;
  }

  // booking detail and educator actions
  function openDetail(b, own) {
    const {esc} = A(), t = today(), lockAfter = b.kind === 'seminar' ? addWorking(b.day, 5) : null, isAdmin = role() === 'admin';
    const rows = [['Date', `${longD(b.day)}, ${hm(b.start_min)}–${hm(b.start_min + b.duration_min)} (${durTxt(b.duration_min)})`], ['Brand', b.brand], [KIND[b.kind], b.title],
      ['Salon', b.salon_name], ['Address', b.address], ['Contact', [b.contact_person, b.phone, b.email].filter(Boolean).join(' · ')], ['Focus', b.focus],
      ['Booked by', b.kind === 'seminar' ? '' : b.booked_by_name || b.booked_by], ['Status', b.done ? 'Completed' : STATUS[b.status]],
      ['Proposed', b.status === 'move_requested' ? `${longD(b.proposed_day)} ${hm(b.proposed_start_min)}: “${b.educator_note || ''}”` : ''],
      ['Driving', b.travel_before_min != null ? `${b.travel_before_min} min before${b.travel_after_min != null ? ` · ${b.travel_after_min} min to the next booking` : ''} (when booked)` : '']];
    let actions = '';
    if (own && b.kind !== 'seminar') {
      if (['tentative', 'move_requested'].includes(b.status) && b.day >= t) actions += `<button type="button" class="btn red" data-dconf="1">Confirm</button>`;
      if (ACTIVE.includes(b.status) && !b.done) actions += `<button type="button" class="btn" data-dmove="1">Request new date</button>`;
      if (['tentative', 'move_requested'].includes(b.status)) actions += `<button type="button" class="btn ghost" data-ddecl="1">Decline</button>`;
    }
    if (own && ACTIVE.includes(b.status) && !b.done) actions += `<button type="button" class="btn ghost" data-dcan="1">Cancel</button>`;
    const report = own && b.status === 'confirmed' && b.kind !== 'seminar' && b.day <= t ? `<h3 class="h3">${b.done ? 'Call report' : 'Complete this booking'}</h3>
      <div class="edu-tasks">${TASKS.map((k) => `<label><input type="checkbox" value="${esc(k)}" ${(b.tasks || []).includes(k) ? 'checked' : ''}>${esc(k)}</label>`).join('')}</div>
      <textarea id="d-note" rows="3" maxlength="4000" placeholder="What was covered, who attended, follow-ups">${esc(b.report_note || '')}</textarea>
      <div class="tools"><button type="button" class="btn red" data-ddone="1">${b.done ? 'Update call report' : 'Save call report'}</button></div>` : b.done ? `<p class="note"><b>Completed.</b> ${esc((b.tasks || []).join(', ') || 'No tasks ticked')}${b.report_note ? ' · ' + esc(b.report_note) : ''}</p>` : '';
    const tix = b.kind === 'seminar' ? `<h3 class="h3">Tickets</h3><p class="note">Target <b>${b.ticket_target}</b> (${isAdmin ? 'only admins can change it' : 'fixed'}) · sold <b>${b.tickets_sold || 0}</b> · ${pctTxt(b.ticket_target ? (b.tickets_sold || 0) / b.ticket_target : null)}. ${t <= lockAfter ? `Tickets can be sold (by anyone, with the buyer’s details) until ${esc(longD(lockAfter))}.` : `Ticket sales closed on ${esc(longD(lockAfter))}${isAdmin ? '; as an admin you can still add or remove sales' : '; ask an admin to change them'}.`}</p>
      <div id="d-tixp"></div>
      ${isAdmin && b.status !== 'cancelled' ? `<div class="tools"><label>Ticket target <input type="number" id="d-tgt" min="1" step="1" value="${b.ticket_target}" style="width:7rem"></label><input id="d-tgr" maxlength="500" placeholder="Reason for the change (required)" style="flex:1;min-width:12rem"><button type="button" class="btn" data-dtgt="1">Change target</button></div>` : ''}` : '';
    const dlg = modal(`<h2>${esc(b.kind === 'seminar' ? b.title : b.salon_name || b.title)}</h2>
      <dl class="info edu-dl">${rows.filter((r) => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${actions ? `<div class="tools">${actions}</div>` : ''}<div id="d-extra"></div>${tix}${report}<div class="msg" id="d-msg"></div>
      <div class="tools edu-foot"><button type="button" class="btn ghost" data-eclose>Close</button></div>`);
    const $ = (s) => dlg.querySelector(s), msg = (t2, err) => { $('#d-msg').className = 'msg' + (err ? ' err' : ''); $('#d-msg').textContent = t2; };
    const done = (t2) => { bust(); closeModal(); redraw(); setTimeout(() => say(t2), 400); };
    const run = async (btn, f) => { btn.disabled = true; try { await f(); } catch (e) { msg(e.message, true); btn.disabled = false; } };
    const q = (s, f) => { const el = $(s); if (el) el.onclick = () => run(el, f); };
    q('[data-dconf]', async () => { const r = await fn({action: 'respond', id: b.id, what: 'confirm'}); done('Confirmed. The booker and the salon have been emailed.' + (r.warn ? ' ' + r.warn : '')); });
    q('[data-ddecl]', async () => { const note = prompt('Reason for declining (sent to the person who booked):'); if (!note) throw new Error('A reason is needed to decline.'); const r = await fn({action: 'respond', id: b.id, what: 'decline', note}); done('Declined. The booker has been emailed.' + (r.warn ? ' ' + r.warn : '')); });
    q('[data-dcan]', async () => { const reason = prompt('Reason for cancelling:'); if (!reason) throw new Error('A reason is needed to cancel.'); const r = await fn({action: 'cancel', id: b.id, reason}); done('Cancelled.' + (r.warn ? ' ' + r.warn : '')); });
    q('[data-dmove]', async () => { $('[data-dmove]').disabled = false; moveForm($('#d-extra'), b, msg, done); });
    if (b.kind === 'seminar' && window.TCTickets && $('#d-tixp')) window.TCTickets.panel($('#d-tixp'), b, {onChange: bust});
    q('[data-dtgt]', async () => { const v = Number($('#d-tgt').value); const {error} = await A().sb.rpc('edu_seminar_target', {p_id: b.id, p_target: v, p_reason: $('#d-tgr').value}); if (error) throw error; done(`Ticket target changed to ${v}.`); });
    q('[data-ddone]', async () => {
      const tasks = [...dlg.querySelectorAll('.edu-tasks input:checked')].map((x) => x.value);
      const {error} = await A().sb.rpc('edu_complete', {p_id: b.id, p_tasks: tasks, p_note: $('#d-note').value}); if (error) throw error; done('Call report saved.');
    });
  }
  // the educator picks a new date and time (driving time allowed for), with a note to the booker
  function moveForm(box, b, msg, done) {
    const {esc} = A(); let pick = null;
    box.innerHTML = `<h3 class="h3">Request a new date</h3><div class="edu-form"><label>New date <input type="date" id="m-day" min="${today()}"></label><label class="wide">Note to ${esc(b.booked_by_name || b.booked_by)} <input id="m-note" maxlength="1000" placeholder="e.g. I’m in Pretoria that day; can we do Thursday?"></label></div><div id="m-slots"></div>
      <div class="tools"><button type="button" class="btn red" id="m-send" disabled>Send new date</button></div>`;
    box.querySelector('#m-day').onchange = async (e) => {
      const day = e.target.value; pick = null; box.querySelector('#m-send').disabled = true;
      if (!day) return;
      if (blocked(day)) { box.querySelector('#m-slots').innerHTML = `<p class="msg err">${esc(blocked(day))}: pick a working day.</p>`; return; }
      box.querySelector('#m-slots').innerHTML = '<p class="note">Checking your day…</p>';
      try {
        const r = await fn({action: 'slots', booking_id: b.id, day});
        box.querySelector('#m-slots').innerHTML = slotHtml(r, 'm');
        box.querySelectorAll('[data-slot]').forEach((x) => x.onclick = () => { pick = {day, start: Number(x.dataset.slot)}; box.querySelectorAll('[data-slot]').forEach((y) => y.classList.toggle('on', y === x)); box.querySelector('#m-send').disabled = false; });
      } catch (err) { box.querySelector('#m-slots').innerHTML = `<p class="msg err">${esc(err.message)}</p>`; }
    };
    box.querySelector('#m-send').onclick = async (e) => {
      const note = box.querySelector('#m-note').value.trim();
      if (!pick) return msg('Pick the new date and time.', true);
      if (note.length < 3) return msg('Add a short note for the new date.', true);
      e.target.disabled = true;
      try { const r = await fn({action: 'respond', id: b.id, what: 'move', day: pick.day, start_min: pick.start, note}); done('New date sent. The booker has been emailed to accept it.' + (r.warn ? ' ' + r.warn : '')); }
      catch (err) { msg(err.message, true); e.target.disabled = false; }
    };
  }
  // working days for the ticket lock (weekends and public holidays only; leave doesn't move it), as in the database
  const addWorking = (s, n) => { let d = s, k = 0; while (k < n) { d = addDays(d, 1); if (![0, 6].includes(dOf(d).getDay()) && !holiday(d)) k++; } return d; };

  function openSeminar() {
    const {esc} = A(), brands = ((E.dir || []).find((d) => d.email === me().email) || {brands: []}).brands;
    const durs = [60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
    const starts = []; for (let s = 480; s <= 1020 - 30; s += 15) starts.push(s);
    const dlg = modal(`<h2>Add a class / seminar</h2><p class="note">It goes straight onto your calendar. The ticket target can’t be changed once saved (only an admin can). Tickets are then sold one sale at a time with the buyer’s details (here, or by anyone from a call), up to 5 working days after the class.</p>
      <div class="edu-form"><label>Brand <select id="s-brand">${brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>
        <label class="wide">Class description <input id="s-title" maxlength="160" placeholder="e.g. Colour masterclass: balayage"></label>
        <label>Date <input type="date" id="s-day" min="${today()}"></label>
        <label>Start time <select id="s-start">${starts.map((s) => `<option value="${s}" ${s === 540 ? 'selected' : ''}>${hm(s)}</option>`).join('')}</select></label>
        <label>How long <select id="s-dur">${durs.map((d) => `<option value="${d}" ${d === 180 ? 'selected' : ''}>${durTxt(d)}</option>`).join('')}</select></label>
        <label>Ticket target <input type="number" id="s-target" min="1" step="1" placeholder="e.g. 20"></label>
        <label class="wide">Venue <input id="s-venue" maxlength="300" placeholder="Optional"></label></div>
      <div class="msg" id="s-msg"></div><div class="tools edu-foot"><button type="button" class="btn red" id="s-save">Add to my calendar</button><button type="button" class="btn ghost" data-eclose>Cancel</button></div>`);
    const $ = (id) => dlg.querySelector('#' + id);
    $('s-save').onclick = async (e) => {
      const m = $('s-msg'); m.className = 'msg';
      const target = Number($('s-target').value), day = $('s-day').value;
      if (!day) { m.className = 'msg err'; m.textContent = 'Choose the date.'; return; }
      if (!(target >= 1)) { m.className = 'msg err'; m.textContent = 'Set the ticket target.'; return; }
      if (!confirm(`Save with a ticket target of ${target}? Only an admin can change it later.`)) return;
      e.target.disabled = true;
      const {error} = await A().sb.rpc('edu_seminar_create', {p_brand: $('s-brand').value, p_title: $('s-title').value, p_day: day, p_start: Number($('s-start').value), p_duration: Number($('s-dur').value), p_target: target, p_venue: $('s-venue').value});
      if (error) { m.className = 'msg err'; m.textContent = error.message.replace(/^edu_clash:\s*/, ''); e.target.disabled = false; return; }
      bust(); closeModal(); E.month = day.slice(0, 7); redraw(); setTimeout(() => say('Class added to your calendar.'), 400);
    };
  }

  // ---------- Educator: requests ----------
  async function viewReq() {
    const {esc} = A(), rows = await loadBookings((q) => q.eq('educator_email', me().email).in('status', ['tentative', 'move_requested']).gte('day', addDays(today(), -30)), 'req');
    const wait = rows.filter((b) => b.status === 'tentative'), moved = rows.filter((b) => b.status === 'move_requested');
    const card = (b) => `<article class="edu-req" id="eb-${b.id}" style="--bc:${brandColour(b.brand)}"><div class="edu-req-h"><b>${esc(longD(b.day))} · ${hm(b.start_min)}–${hm(b.start_min + b.duration_min)}</b><span class="pill" style="--bc:${brandColour(b.brand)}">${esc(b.brand)}</span></div>
      <div>${esc(b.title)} at <b>${esc(b.salon_name)}</b> · ${esc(b.address || '')}</div><div class="mini">Booked by ${esc(b.booked_by_name || b.booked_by)} · contact ${esc([b.contact_person, b.phone].filter(Boolean).join(', '))}</div>
      ${b.focus ? `<div class="mini">Focus: ${esc(b.focus)}</div>` : ''}${b.status === 'move_requested' ? `<div class="mini"><b>You proposed ${esc(longD(b.proposed_day))} ${hm(b.proposed_start_min)}</b>; waiting for the booker to accept.</div>` : ''}
      <div class="tools"><button type="button" class="btn red" data-eopen="${b.id}">${b.status === 'tentative' ? 'Confirm, move or decline' : 'Open'}</button></div></article>`;
    return `<section class="card edu-card"><h2>Requests</h2><p class="note">Bookings waiting for you. Confirm to put them on your calendar (the salon is emailed), request a new date (the booker accepts it) or decline with a reason.</p>
      ${wait.map(card).join('') || '<p class="note">Nothing waiting for you. 👍</p>'}
      ${moved.length ? `<h3 class="h3">Waiting for the booker to accept your new date</h3>${moved.map(card).join('')}` : ''}<div class="msg" id="edu-msg"></div></section>`;
  }

  // ---------- Educator: education types ----------
  function viewCourses() {
    const {esc} = A(), mine = (E.courses || []).filter((c) => c.educator_email === me().email);
    const brands = ((E.dir || []).find((d) => d.email === me().email) || {brands: []}).brands;
    const durs = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
    return `<section class="card edu-card"><h2>Education types</h2><p class="note">What can be booked with you, per brand, and how long each takes. Reps and managers choose from this list; the duration blocks your calendar. Mark a type as <b>New account demo</b> so it counts towards your demo KPI.</p>
      <div class="edu-form"><label>Brand <select id="c-brand">${brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>
        <label class="wide">Name <input id="c-name" maxlength="120" placeholder="e.g. Toning and gloss in-salon"></label>
        <label>Type <select id="c-kind"><option value="education">Education</option><option value="demo">New account demo</option></select></label>
        <label>Duration <select id="c-dur">${durs.map((d) => `<option value="${d}" ${d === 120 ? 'selected' : ''}>${durTxt(d)}</option>`).join('')}</select></label>
        <div><button type="button" class="btn red" id="c-add">Add</button></div></div>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Brand</th><th class="l">Name</th><th class="l">Type</th><th class="l">Duration</th><th class="l">Bookable</th></tr></thead><tbody>
      ${mine.map((c) => `<tr><td class="l">${esc(c.brand)}</td><td class="l">${esc(c.name)}</td><td class="l">${esc(KIND[c.kind])}</td>
        <td class="l"><select data-cdur="${c.id}">${[...new Set(durs.concat(c.duration_min))].sort((a, b) => a - b).map((d) => `<option value="${d}" ${d === c.duration_min ? 'selected' : ''}>${durTxt(d)}</option>`).join('')}</select></td>
        <td class="l"><label><input type="checkbox" data-cact="${c.id}" ${c.active ? 'checked' : ''}> ${c.active ? 'Yes' : 'No'}</label></td></tr>`).join('') || '<tr><td class="l" colspan="5">No education types yet. Add your first one above.</td></tr>'}
      </tbody></table></div><div class="msg" id="edu-msg"></div></section>`;
  }

  // ---------- scorecard ----------
  async function viewScore(email, readOnlyName) {
    const {esc} = A();
    if (!E.week) E.week = mondayOf(today());
    const from = addDays(E.week, -35), to = addDays(E.week, 4);
    const [rows] = await Promise.all([loadBookings((q) => q.eq('educator_email', email).gte('day', from).lte('day', to), 'score|' + email + '|' + E.week), loadOff(email, from, to)]);
    const d = (E.dir || []).find((x) => x.email === email) || {brands: []};
    const k = kpis(rows, E.week, d.brands, offHol(email));
    const tile = (h, big, bad, l, s, meterV) => `<div class="sc-tile"><h3>${h}</h3><div class="sc-big ${bad ? 'neg' : ''}">${big}</div>${meterV !== undefined ? `<div class="sc-meter"><i style="width:${Math.min(100, (meterV || 0) * 100).toFixed(1)}%"></i></div>` : ''}<div class="sc-l">${l}</div><div class="sc-s">${s}</div></div>`;
    const hist = [5, 4, 3, 2, 1, 0].map((i) => { const mon = addDays(E.week, -7 * i); return {mon, k: kpis(rows, mon, d.brands, offHol(email))}; });
    const sem = rows.filter((x) => x.kind === 'seminar' && x.status !== 'cancelled' && weekDays(E.week).includes(x.day));
    return `<section class="card sc-card edu-card"><h2>${readOnlyName ? esc(readOnlyName) + '’s scorecard' : 'Educator scorecard'}</h2>
      <div class="tools"><button type="button" class="btn ghost edu-nav" data-ewk="-1" aria-label="Previous week">‹</button><b>Week of ${esc(longD(E.week))}</b><button type="button" class="btn ghost edu-nav" data-ewk="1" aria-label="Next week">›</button>${E.week !== mondayOf(today()) ? '<button type="button" class="btn ghost" data-ewk="0">This week</button>' : ''}</div>
      <div class="sc-grid">
        ${tile('Strike rate · education hours', pctTxt(k.strike), k.strike != null && k.strike < 0.9, `${k.hours} h confirmed of ${k.bench} h`, 'Target 90%. Confirmed bookings and classes, Monday–Thursday 6 h, Friday 4 h; public holidays and leave days take their hours off the 28.', k.strike)}
        ${tile('Classes / seminars · tickets', k.seminars ? pctTxt(k.ticketPct) : '–', k.ticketPct != null && k.ticketPct < 0.9, k.seminars ? `${k.sold} sold of ${k.target} (${k.seminars} class${k.seminars === 1 ? '' : 'es'})` : 'No classes this week', 'Target 90%: tickets sold vs ticket target. Only sold classes count.', k.seminars ? k.ticketPct : undefined)}
        ${tile('New account demos', pctTxt(k.demoPct), k.demoPct != null && k.demoPct < 1, `${k.demos} booked of ${k.demoNeed}`, `Target 100%: 2 a week per brand (${d.brands.length} brand${d.brands.length === 1 ? '' : 's'}).`, k.demoPct)}
        ${tile('Orders', `${k.orders}/2`, k.orders < 2, `${k.orders} order${k.orders === 1 ? '' : 's'} taken`, 'Completed bookings ticked “Placed order” in the call report. Target 2 a week.', k.orderPct)}
      </div>
      <div class="grid"><div><h3 class="h3">Demos by brand</h3><table class="t"><thead><tr><th class="l">Brand</th><th>Booked</th><th>Needed</th></tr></thead><tbody>${k.byBrand.map((x) => `<tr><td class="l">${esc(x.brand)}</td><td class="${x.n < 2 ? 'neg' : ''}">${x.n}</td><td>2</td></tr>`).join('')}</tbody></table></div>
        <div><h3 class="h3">Classes this week</h3><table class="t"><thead><tr><th class="l">Class</th><th>Target</th><th>Sold</th><th>%</th></tr></thead><tbody>${sem.map((x) => `<tr><td class="l">${esc(short(x.day))} · ${esc(x.title)}</td><td>${x.ticket_target}</td><td>${x.tickets_sold || 0}</td><td class="${(x.tickets_sold || 0) / x.ticket_target < 0.9 ? 'neg' : ''}">${pctTxt((x.tickets_sold || 0) / x.ticket_target)}</td></tr>`).join('') || '<tr><td class="l" colspan="4">None</td></tr>'}</tbody></table></div></div>
      <h3 class="h3">Last 6 weeks</h3><div class="scroll"><table class="t"><thead><tr><th class="l">Week of</th><th>Strike rate</th><th>Hours</th><th>Demos</th><th>Orders</th><th>Tickets</th></tr></thead><tbody>
        ${hist.map((h) => `<tr${h.mon === E.week ? ' class="sel"' : ''}><td class="l">${esc(short(h.mon))}</td><td class="${h.k.strike != null && h.k.strike < 0.9 ? 'neg' : ''}">${pctTxt(h.k.strike)}</td><td>${h.k.hours} / ${h.k.bench}</td><td class="${h.k.demos < h.k.demoNeed ? 'neg' : ''}">${h.k.demos} / ${h.k.demoNeed}</td><td class="${h.k.orders < 2 ? 'neg' : ''}">${h.k.orders} / 2</td><td>${h.k.seminars ? `${h.k.sold} / ${h.k.target}` : '–'}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">Weeks that haven’t ended yet only count what’s on the calendar so far.</p><div class="msg" id="edu-msg"></div></section>`;
  }

  // ---------- Educators (admins, managers, executives) ----------
  async function viewTeam() {
    const {esc} = A(), list = bookable(), isAdmin = role() === 'admin';
    let out = '';
    if (isAdmin) out += await setupCard();
    if (!list.length) return out + '<section class="card"><p class="note">No educators for your brands yet.</p></section>';
    if (!E.teamEdu || !list.some((d) => d.email === E.teamEdu)) E.teamEdu = list[0].email;
    if (!E.week) E.week = mondayOf(today());
    const rows = await loadBookings((q) => q.gte('day', addDays(E.week, -35)).lte('day', addDays(E.week, 4)).in('educator_email', list.map((d) => d.email)), 'team|' + E.week);
    for (const d of list) await loadOff(d.email, addDays(E.week, -35), addDays(E.week, 4));
    out += `<section class="card edu-card"><h2>Educators · week of ${esc(short(E.week))}</h2><p class="note">${isHead() ? 'All educators report to you as head of education: this week’s KPIs for each of them, on all brands.' : `This week’s KPIs for each educator on your brands${isAdmin ? '' : ' (bookings on brands you don’t manage are not counted)'}.`} Pick one to see their calendar and scorecard.</p>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Educator</th><th class="l">Brands</th><th>Strike rate</th><th>Demos</th><th>Orders</th><th>Tickets</th><th>Waiting</th></tr></thead><tbody>
      ${list.map((d) => { const mine = rows.filter((b) => b.educator_email === d.email), k = kpis(mine, E.week, d.brands, offHol(d.email)), wait = mine.filter((b) => b.status === 'tentative').length;
        return `<tr class="click${d.email === E.teamEdu ? ' sel' : ''}" data-eteam="${esc(d.email)}"><td class="l"><b>${esc(d.full_name || d.email)}</b><div class="mini">${esc(d.email)}${d.phone ? ' · ' + esc(d.phone) : ''}</div></td><td class="l">${d.brands.map((b) => `<span class="pill">${esc(b)}</span>`).join('')}</td>
          <td class="${k.strike != null && k.strike < 0.9 ? 'neg' : ''}">${pctTxt(k.strike)}</td><td class="${k.demos < k.demoNeed ? 'neg' : ''}">${k.demos}/${k.demoNeed}</td><td class="${k.orders < 2 ? 'neg' : ''}">${k.orders}/2</td><td>${k.seminars ? pctTxt(k.ticketPct) : '–'}</td><td>${wait || ''}</td></tr>`; }).join('')}
      </tbody></table></div></section>`;
    out += await viewScore(E.teamEdu, eduName(E.teamEdu));
    out += await viewCal(E.teamEdu, false);
    return out;
  }
  async function setupCard() {
    const {esc, sb, S} = A(), x = E.editEdu;
    if (!S.catalog) { const {data} = await sb.rpc('admin_catalog'); S.catalog = data; }
    const brands = [...new Set([...((S.catalog && S.catalog.brands) || []), ...myBrands()])].sort((a, b) => a.localeCompare(b));
    let prof = null; if (x) { const r = await sb.from('educator_profiles').select('*').eq('email', x.email).maybeSingle(); prof = r.data; }
    const {data: leads} = await sb.from('app_users').select('email,full_name,role').in('role', ['manager', 'admin', 'executive']).eq('active', true).order('full_name');
    const head = String((S.settings || {}).edu_head || '').toLowerCase();
    return `<section class="card edu-card" id="edu-setup"><h2>${x ? 'Edit educator' : 'Add an educator'}</h2>
      <p class="note">Educators sign in like everyone else and only see Education. A <b>manager</b> can also educate (e.g. the head of education): enter their email here and they keep the manager role, brands and pages, and get the educator pages too; Disabled then only stops them educating. Link the brands they educate on; reps and managers on those brands can then book them. The start address is where their day begins (driving time to the first booking).</p>
      <div class="edu-form"><label>Email <input type="email" id="u-em" value="${esc(x ? x.email : '')}" ${x ? 'disabled' : ''} placeholder="name@twincare.co.za"></label>
        <label>Full name <input id="u-nm" value="${esc(x ? x.full_name || '' : '')}"></label>
        <label>Mobile (WhatsApp) <input id="u-ph" type="tel" value="${esc(prof ? prof.phone || '' : x ? x.phone || '' : '')}" placeholder="082 123 4567"></label>
        <label>Educating <select id="u-act"><option value="1">Active</option><option value="0" ${x && x.active === false ? 'selected' : ''}>Disabled</option></select></label>
        <label class="wide">Start address <input id="u-addr" value="${esc(prof ? prof.start_address || '' : '')}" placeholder="Start typing: where the educator’s day starts"></label></div>
      <p class="note"><b>Brands they educate on</b></p><div class="checks">${brands.map((b) => `<label><input type="checkbox" class="u-b" value="${esc(b)}" ${x && x.brands.includes(b) ? 'checked' : ''}>${esc(b)}</label>`).join('')}</div>
      <label style="display:flex;gap:.4rem;align-items:center;font-size:.8rem;margin-top:.6rem"><input type="checkbox" id="u-inv" ${x ? '' : 'checked'}>Email them an invitation after saving</label>
      <div class="tools"><button type="button" class="btn red" id="u-save">Save educator</button>${x ? '<button type="button" class="btn ghost" id="u-cancel">Cancel</button>' : ''}</div>
      <div class="msg" id="u-msg"></div>
      ${(E.dir || []).length ? `<p class="note" style="margin-top:.8rem">Edit: ${(E.dir || []).map((d) => `<button type="button" class="lnk" data-eedit="${esc(d.email)}">${esc(d.full_name || d.email)}</button>`).join(' · ')}</p>` : ''}
      <h3 class="h3">Head of education</h3><p class="note">All educators report to this person: they see every educator’s calendar, bookings and scorecard on all brands.</p>
      <div class="tools"><select id="u-head" aria-label="Head of education"><option value="">Nobody</option>${(leads || []).map((u) => `<option value="${esc(u.email)}" ${u.email === head ? 'selected' : ''}>${esc(u.full_name || u.email)} (${esc(u.role)})</option>`).join('')}</select>
        <button type="button" class="btn" id="u-headsave">Save head of education</button></div><div class="msg" id="u-hmsg"></div></section>`;
  }
  async function saveEducator() {
    const {sb} = A(), $ = (id) => document.getElementById(id), m = $('u-msg'), x = E.editEdu;
    const em = (x ? x.email : $('u-em').value).trim().toLowerCase(), brands = [...document.querySelectorAll('.u-b:checked')].map((c) => c.value);
    const err = (t) => { m.className = 'msg err'; m.textContent = t; };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return err('Enter a valid email address.');
    if (!brands.length) return err('Tick at least one brand.');
    m.className = 'msg'; m.textContent = 'Saving…'; $('u-save').disabled = true;
    try {
      const addr = $('u-addr').value.trim(); let place = null, maps = true;
      if (addr) { const g = await fn({action: 'geocode', address: addr}); place = g.place; maps = g.maps; }
      const {error} = await sb.rpc('edu_save_educator', {p_email: em, p_name: $('u-nm').value.trim(), p_phone: $('u-ph').value.trim(), p_address: addr, p_lat: place ? place.lat : null, p_lng: place ? place.lng : null, p_brands: brands, p_active: $('u-act').value === '1'});
      if (error) throw error;
      let inv = '';
      if ($('u-inv').checked && $('u-act').value === '1') {
        const r = await sb.functions.invoke('invite-user', {body: {email: em}});
        inv = r.error ? ' The invitation was not sent: ' + r.error.message : ' Invitation emailed.';
      }
      E.editEdu = null; E.dir = null; bust(); await render(document.getElementById('main'));
      const m2 = document.getElementById('u-msg'); if (m2) m2.textContent = `Saved ${em}.${inv}${addr && !place ? (maps ? ' The start address wasn’t found on Google Maps; check it.' : ' Driving times start working once the Google Maps key is added.') : ''}`;
    } catch (e2) { err(e2.message); $('u-save').disabled = false; }
  }

  // ---------- events ----------
  function bind(main) {
    main.onclick = async (e) => {
      const t = e.target.closest('button, a, tr'); if (!t) return;
      const ds = t.dataset;
      if (ds.ev) { E.view = ds.ev; E.day = null; redraw(); return; }
      if (ds.emon) { E.month = shiftM(E.month, Number(ds.emon)); E.day = null; redraw(); return; }
      if (ds.ewk) { E.week = ds.ewk === '0' ? mondayOf(today()) : addDays(E.week, 7 * Number(ds.ewk)); redraw(); return; }
      if (ds.eday) { E.day = E.day === ds.eday ? null : ds.eday; redraw(); return; }
      if (ds.enew) { openBooking().catch((err) => say(err.message, true)); return; }
      if (ds.emf) { E.mineFil = ds.emf; redraw(); return; }
      if (ds.eteam) { E.teamEdu = ds.eteam; redraw(); return; }
      if (ds.esem) { openSeminar(); return; }
      if (ds.eedit) { E.editEdu = (E.dir || []).find((d) => d.email === ds.eedit) || null; await redraw(); window.scrollTo(0, 0); return; }
      if (t.id === 'u-save') { saveEducator(); return; }
      if (t.id === 'u-cancel') { E.editEdu = null; redraw(); return; }
      if (t.id === 'u-headsave') {
        const v = document.getElementById('u-head').value, m = document.getElementById('u-hmsg'); t.disabled = true;
        const {error} = v ? await A().sb.from('settings').upsert({key: 'edu_head', value: v}) : await A().sb.from('settings').delete().eq('key', 'edu_head');
        t.disabled = false;
        if (error) { m.className = 'msg err'; m.textContent = 'Not saved: ' + error.message; return; }
        A().S.settings = {...(A().S.settings || {}), edu_head: v || undefined}; m.className = 'msg'; m.textContent = v ? 'Saved. All educators now report to them.' : 'Saved: no head of education.';
        return;
      }
      if (t.id === 'c-add') { addCourse(); return; }
      if (ds.eb || ds.eopen) {
        const id = Number(ds.eb || ds.eopen), r = (await A().sb.from('edu_bookings').select('*').eq('id', id).maybeSingle()).data;
        if (r) openDetail(r, r.educator_email === me().email);
        return;
      }
      if (ds.eacc) {
        t.disabled = true;
        try { const r = await fn({action: 'accept_move', id: Number(ds.eacc)}); bust(); await redraw(); say('New date accepted: the booking is confirmed and the salon has been emailed.' + (r.warn ? ' ' + r.warn : '')); }
        catch (err) { t.disabled = false; say(err.message, true); }
        return;
      }
      if (ds.ecan) {
        const reason = prompt('Reason for cancelling (sent to the educator):'); if (!reason) return;
        t.disabled = true;
        try { const r = await fn({action: 'cancel', id: Number(ds.ecan), reason}); bust(); await redraw(); say('Booking cancelled. The educator has been emailed.' + (r.warn ? ' ' + r.warn : '')); }
        catch (err) { t.disabled = false; say(err.message, true); }
      }
    };
    main.onchange = async (e) => {
      const t = e.target;
      if (t.id === 'e-edu') { E.edu = t.value; E.day = null; redraw(); return; }
      if (t.dataset.cdur || t.dataset.cact) {
        const id = Number(t.dataset.cdur || t.dataset.cact), patch = t.dataset.cdur ? {duration_min: Number(t.value)} : {active: t.checked};
        const {error} = await A().sb.from('edu_courses').update({...patch, updated_at: new Date().toISOString()}).eq('id', id);
        if (error) { say('Not saved: ' + error.message, true); return; }
        E.dir = null; redraw(); setTimeout(() => say('Saved.'), 300);
      }
    };
  }
  async function addCourse() {
    const $ = (id) => document.getElementById(id), name = $('c-name').value.trim();
    if (name.length < 2) { say('Give the education type a name.', true); return; }
    const {error} = await A().sb.from('edu_courses').insert({educator_email: me().email, brand: $('c-brand').value, name, kind: $('c-kind').value, duration_min: Number($('c-dur').value)});
    if (error) { say('Not added: ' + error.message, true); return; }
    E.dir = null; await redraw(); say(`Added “${name}”.`);
  }

  // a link from an email (?edu=123): open that booking once signed in
  async function focusLink(main) {
    const id = E.link; E.link = null;
    const {data} = await A().sb.from('edu_bookings').select('*').eq('id', id).maybeSingle();
    if (!data) { say('That booking is not one you can open.', true); return; }
    if (data.educator_email === me().email) openDetail(data, true);
    else { const row = main.querySelector('#eb-' + id); if (row) { row.classList.add('sel'); row.scrollIntoView({block: 'center', behavior: 'smooth'}); } }
  }

  // ---------- Google address search on an input ----------
  // Suggestions appear after 3 characters; picking one fills Google's full address (its map pin is saved on the server, so
  // driving times use it). Typing an address by hand still works. If Google's address search isn't switched on, it stays quiet.
  let gpSeq = 0, gpOff = false;
  const newToken = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2, 10));
  function attachPlaces(inp, onPick) {
    if (!inp || inp.dataset.gp) return; inp.dataset.gp = '1';
    const esc = A().esc, id = 'gp-' + (++gpSeq), box = document.createElement('div');
    box.className = 'gp-list'; box.id = id; box.setAttribute('role', 'listbox'); box.hidden = true;
    inp.setAttribute('autocomplete', 'off'); inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false'); inp.setAttribute('aria-controls', id);
    const wrap = inp.parentElement; if (wrap && getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative';
    inp.insertAdjacentElement('afterend', box);
    let token = newToken(), items = [], act = -1, timer = null, seq = 0;
    const close = () => { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); act = -1; };
    const draw = () => {
      if (!items.length) { close(); return; }
      box.innerHTML = items.map((x, i) => `<div role="option" id="${id}-${i}" class="gp-o${i === act ? ' on' : ''}" data-i="${i}" aria-selected="${i === act}"><b>${esc(x.main)}</b><span>${esc(x.sub)}</span></div>`).join('') + '<div class="gp-by" aria-hidden="true">Powered by Google</div>';
      box.hidden = false; inp.setAttribute('aria-expanded', 'true');
      if (act >= 0) inp.setAttribute('aria-activedescendant', `${id}-${act}`); else inp.removeAttribute('aria-activedescendant');
    };
    const pick = async (i) => {
      const x = items[i]; if (!x) return;
      close(); items = []; inp.value = x.text;
      try {
        const r = await fn({action: 'places_pick', place_id: x.id, session: token});
        if (r.place) { inp.value = r.place.address; inp.dataset.lat = r.place.lat; inp.dataset.lng = r.place.lng; }
      } catch (e) { /* the typed text stays; it is looked up when used */ }
      token = newToken();
      if (onPick) onPick(inp.value);
    };
    inp.addEventListener('input', () => {
      clearTimeout(timer); delete inp.dataset.lat; delete inp.dataset.lng;
      const q = inp.value.trim();
      if (gpOff || q.length < 3) { items = []; close(); return; }
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const r = await fn({action: 'places_suggest', q, session: token});
          if (my !== seq || document.activeElement !== inp) return;
          if (r.unavailable) { gpOff = true; close(); return; }
          items = r.suggestions || []; act = -1; draw();
        } catch (e) { close(); }
      }, 250);
    });
    inp.addEventListener('keydown', (e) => {
      if (box.hidden) return;
      if (e.key === 'ArrowDown') { act = Math.min(items.length - 1, act + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { act = Math.max(0, act - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter' && act >= 0) { e.preventDefault(); pick(act); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    inp.addEventListener('blur', () => setTimeout(close, 180));
    box.addEventListener('mousedown', (e) => { const o = e.target.closest('[data-i]'); if (o) { e.preventDefault(); pick(Number(o.dataset.i)); } });
  }
  window.TCPlaces = {attach: attachPlaces};
  // prospects (add and edit): the Area box becomes a Google address search
  function patchProspect() {
    const inp = document.querySelector('#pf-area:not([data-gp])'); if (!inp || !window.TCApp || !A().S || !A().S.me) return;
    inp.maxLength = 300; inp.placeholder = 'Start typing the salon name or address';
    const lab = inp.closest('label'); if (lab && lab.firstChild && lab.firstChild.nodeType === 3) lab.firstChild.textContent = 'Address ';
    attachPlaces(inp);
  }

  // ---------- modal ----------
  let ov = null;
  function modal(html) {
    closeModal();
    ov = document.createElement('div'); ov.className = 'edu-ov';
    ov.innerHTML = `<div class="edu-dlg" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-eclose]')) closeModal(); });
    const f = ov.querySelector('select, input, textarea, button'); if (f) f.focus();
    return ov.querySelector('.edu-dlg');
  }
  function closeModal() { if (ov) { ov.remove(); ov = null; } }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  // ---------- Users page: the Educator role ----------
  function patchUsers() {
    const S = A().S; if (!S || !S.me || S.me.role !== 'admin' || S.tab !== 'users') return;
    const sel = document.getElementById('ur');
    if (sel && !sel.querySelector('option[value="educator"]')) {
      const o = document.createElement('option'); o.value = 'educator'; o.textContent = 'Educator'; sel.appendChild(o);
      if (S.editUser && S.editUser.role === 'educator') { sel.value = 'educator'; sel.dispatchEvent(new Event('change')); }
    }
    document.querySelectorAll('#main table.t td.l').forEach((td) => { if (td.textContent === 'undefined') td.textContent = 'Educator'; });
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = `
.edu .edu-sub{margin:.2rem 0 .8rem}.edu-card{border-top:4px solid var(--red,#F9423A)}
.edu-brands{display:inline-flex;flex-wrap:wrap;gap:.3rem;align-items:center}.edu .pill{border-left:4px solid var(--bc,#000)}
.edu-cal{max-width:46rem;margin:.6rem 0}.edu-cal-h{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.4rem}
.edu-nav{min-width:2.75rem;min-height:2.5rem;font-size:1.2rem;padding:0}.edu-mlab{margin:0 .4rem}
.edu-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}.edu-dow{font-size:.72rem;color:#4A4A4A;text-align:center}
.edu-day{display:flex;flex-direction:column;align-items:flex-start;gap:.15rem;min-height:4.2rem;padding:.35rem .45rem;border:1px solid #E5E5E5;background:#fff;color:#000;font:inherit;text-align:left;cursor:pointer;border-radius:2px}
.edu-day b{font-size:1rem}.edu-day small{font-size:.7rem;color:#4A4A4A;line-height:1.2}.edu-day.on{outline:3px solid #000;outline-offset:-2px}
.edu-day.today{border-color:#000}.edu-day.off{background:repeating-linear-gradient(135deg,#f4f4f4 0 4px,#e9e9e9 4px 8px);color:#6b6b6b;cursor:default}.edu-day.past{opacity:.55}
@media (hover:hover){.edu-day:not([disabled]):hover{border-color:var(--red,#F9423A)}}
.edu-load{display:block;width:100%;height:4px;background:#eee;margin-top:auto}.edu-load i{display:block;height:100%;background:var(--red,#F9423A)}
.edu-dp{border-left:4px solid #000;padding:.4rem .8rem;margin:.6rem 0;background:#fff}.edu-blocks{list-style:none;margin:.3rem 0 .6rem;padding:0}.edu-blocks li{padding:.35rem 0;border-bottom:1px solid #E5E5E5;font-size:.88rem}
.edu-st,.edu-badge{display:inline-block;font-size:.68rem;font-weight:700;letter-spacing:.03em;text-transform:uppercase;padding:.1rem .4rem;border-radius:3px;background:#E5E5E5;color:#000}
.st-confirmed .edu-st,.edu-badge.st-confirmed{background:#000;color:#fff}.edu-badge.st-move_requested,.st-move_requested .edu-st,.st-proposed .edu-st{background:#DA291C;color:#fff}
.edu-badge.st-declined,.edu-badge.st-cancelled{background:#fff;border:1px solid #999;color:#4A4A4A}.edu-badge.st-done{background:#101820;color:#fff}
.edu-ov{position:fixed;inset:0;background:rgba(16,24,32,.55);display:flex;align-items:flex-start;justify-content:center;z-index:1000;overflow:auto;padding:4vh 10px}
.edu-dlg{background:#fff;max-width:44rem;width:100%;padding:1.1rem 1.2rem 1rem;border-top:5px solid var(--red,#F9423A);box-shadow:0 18px 50px rgba(0,0,0,.3)}
.edu-dlg h2{margin-top:0}.edu-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem .8rem;margin:.6rem 0}
.edu-form label{display:flex;flex-direction:column;gap:.2rem;font-size:.78rem;font-weight:700}.edu-form label.wide{grid-column:1/-1}
.edu-form input,.edu-form select,.edu-form textarea{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem .5rem;border:1px solid #999;border-radius:3px;min-height:40px;width:100%;box-sizing:border-box}
.edu-form input[readonly]{background:#f6f6f6}.edu-foot{border-top:1px solid #E5E5E5;padding-top:.7rem;margin-top:.7rem}
.edu-slots{display:flex;flex-wrap:wrap;gap:.35rem;margin:.4rem 0}.edu-slot{display:flex;flex-direction:column;align-items:center;min-width:4.4rem;min-height:44px;padding:.3rem .5rem;border:1px solid #000;background:#fff;font:inherit;cursor:pointer;border-radius:3px}
.edu-slot small{font-size:.65rem;color:#4A4A4A}.edu-slot.on{background:#DA291C;border-color:#DA291C;color:#fff}.edu-slot.on small{color:#fff}
.edu-chip{display:flex;gap:.3rem;align-items:center;width:100%;margin:.15rem 0;padding:.25rem .35rem;border:0;border-left:4px solid var(--bc,#000);background:#f7f7f7;font:inherit;font-size:.74rem;text-align:left;cursor:pointer;border-radius:2px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.edu-chip.st-confirmed{background:var(--bc,#000);color:#fff}.edu-chip.st-done{opacity:.75}.edu-chip.st-proposed{background:#fff;outline:1px dashed #DA291C}.edu-chip i{font-style:normal}
.edu-req{border:1px solid #E5E5E5;border-left:5px solid var(--bc,#000);padding:.6rem .8rem;margin:.5rem 0;background:#fff}.edu-req-h{display:flex;gap:.5rem;align-items:center;justify-content:space-between;flex-wrap:wrap}
.edu-tasks{display:flex;flex-wrap:wrap;gap:.3rem .9rem;margin:.3rem 0 .5rem;font-size:.85rem}.edu-tasks label{display:flex;gap:.35rem;align-items:center;min-height:36px}
.edu-dlg textarea#d-note{width:100%;box-sizing:border-box;font:inherit;padding:.45rem;border:1px solid #999;border-radius:3px}
.edu-dl dt{font-weight:700}.edu-acts{white-space:nowrap}.edu-acts .btn{margin:.1rem 0}
@media (max-width:700px){.edu-form{grid-template-columns:1fr}.edu-day{min-height:3.6rem;padding:.3rem}.edu-day small{font-size:.62rem}.edu-acts{white-space:normal}.edu-dlg{padding:.9rem}}
.gp-list{position:absolute;left:0;right:0;top:100%;z-index:1100;background:#fff;border:1px solid #000;border-top:0;box-shadow:0 10px 24px rgba(0,0,0,.18);max-height:18rem;overflow:auto;font-weight:400}
.gp-list[hidden]{display:none}.gp-o{display:flex;flex-direction:column;gap:.05rem;padding:.5rem .6rem;min-height:44px;justify-content:center;cursor:pointer;border-bottom:1px solid #EFEFEF;font-size:.86rem;color:#000;text-align:left}
.gp-o b{font-weight:700}.gp-o span{font-size:.76rem;color:#4A4A4A}.gp-o.on{background:#FDECEA;outline:2px solid #DA291C;outline-offset:-2px}
@media (hover:hover){.gp-o:hover{background:#F6F6F6}}.gp-by{font-size:.66rem;color:#6B6B6B;text-align:right;padding:.25rem .6rem}
@media (min-width:701px){
#app nav.tabs{display:flex;flex-wrap:wrap;justify-content:center;overflow:visible;height:auto;row-gap:0}
#app nav.tabs button{flex:0 0 auto;white-space:nowrap;padding-left:clamp(.5rem,.85vw,1.1rem);padding-right:clamp(.5rem,.85vw,1.1rem);letter-spacing:.07em}
#app nav.tabs .fx-ind{display:none}
#app nav.tabs button.on{box-shadow:inset 0 -3px 0 var(--red,#F9423A)}}
@media (prefers-reduced-motion:reduce){.edu-day{transition:none}}`;
  document.head.appendChild(css);

  // ---------- wiring ----------
  try { const q = new URLSearchParams(location.search).get('edu'); if (/^\d+$/.test(q || '')) { E.link = Number(q); history.replaceState(null, '', location.pathname + location.hash); } } catch (e) { /* ignore */ }
  let ptick;
  new MutationObserver(() => { if (ptick) return; ptick = setTimeout(() => { ptick = null; patchProspect(); }, 40); }).observe(document.body, {childList: true, subtree: true});
  let tick;
  new MutationObserver(() => {
    patchUsers(); // straight away, before the admin can touch the role list
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => {
      tick = null; const S = A().S;
      injectTab();
      if (E.link && !E.open) openTab(isEdu() ? 'cal' : 'mine');
      if (E.open && S.tab === 'edu' && !S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('edu-root')) { mark(); render(main); } }
    }, 60);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
})(typeof globalThis !== 'undefined' ? globalThis : this);
