/* Twincare Sales Dashboard: Day report (first item in the "More" menu).
   Managers (their own brands), executives and admins (their assigned brands) pick a date (default today), a brand
   (brand chips, as everywhere) and a user (or all users of the brand) and see what was done that day:
   - Visits planned vs done, check-ins, calls seen vs needed (reps Mon-Thu 8 / Fri 2, managers Tue-Thu 8; none on
     SA public holidays or leave days), orders ticked ("Placed order") and strike rate, prospects seen and added,
     follow-ups and next appointments booked, and every call with its tasks, call notes and follow-up.
   - Sales on the day vs the daily target (month target / working days in the month) and month to date vs expected by
     that day, from the latest extract (day_report_sales: daily_lines with the rep code of client_lines, the same split
     as monthly_lines). Days after the latest extract show "not in the extract yet", month to date to the extract date,
     and today's order ticks as the live signal.
   - Suggestions, worked out by rule: missed / open / moved visits and check-ins; behind the daily or month target
     (with the Rand a working day needed for the rest of the month); follow-ups with no next appointment, follow-up
     visits due, visits with no call notes; calls short and strike rate under the 30% company minimum.
   - Educators (head of education and admins: all educators; executives: educators on their brands): bookings,
     confirmed hours vs the day's hours (Mon-Thu 6 h, Fri 4 h), completed, check-ins, class tickets, report notes.
   - One Excel download of the whole report.
   Targets follow TCTargets (manual where set, otherwise calculated). Uses window.TCApp, TCTargets, TCPlan2, TCScore,
   TCLeave, TCProspects, XLSX. Visits, notes and check-ins are live; press Refresh to reload. */
(() => {
  'use strict';
  // multi-store accounts: the store a visit was booked for (stores.js)
  const stSuf = (v) => { const n = v && v.store_id && window.TCStores ? window.TCStores.storeName(v.store_id) : ''; return n ? ' · 🏬 ' + n : ''; };
  const A = () => window.TCApp, PX = () => window.TCProspects;
  const ROLES = ['admin', 'executive', 'manager'];
  const REP_DAY = {1: 8, 2: 8, 3: 8, 4: 8, 5: 2}, MGR_DAY = {2: 8, 3: 8, 4: 8}, EDU_H = {1: 6, 2: 6, 3: 6, 4: 6, 5: 4};
  const STRIKE_MIN = 0.3;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return iso(d); };
  const dLong = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const dShort = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'});
  const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString('en-ZA', {hour: '2-digit', minute: '2-digit', hour12: false}) : '');
  const isP = (acc) => /^PRSP-/.test(String(acc || ''));
  const div = (a, b) => (b ? a / b : null);
  const pctTxt = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  const txt = (s) => String(s == null ? '' : s).trim();
  const D = {open: false, day: today(), user: '', show: 'all', R: null, loading: false, err: '', at: null, more: {}};

  // ---------- calendar ----------
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  const workday = (s) => { const w = dOf(s).getDay(); return w >= 1 && w <= 5 && !holiday(s); };
  const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${pad(new Date(y, mo, 0).getDate())}`; };
  // working days (Mon-Fri, not public holidays) from a to b inclusive
  function wd(a, b) { let n = 0; for (let s = a; s <= b; s = addDays(s, 1)) if (workday(s)) n++; return n; }
  function need(kind, s, off) {
    if (holiday(s) || (off && off.has(s))) return 0;
    const w = dOf(s).getDay();
    return (kind === 'rep' ? REP_DAY : MGR_DAY)[w] || 0;
  }
  function needTo(kind, month, upTo, off) { let n = 0; for (let s = `${month}-01`; s <= upTo && s <= monthEnd(month); s = addDays(s, 1)) n += need(kind, s, off); return n; }

  // ---------- data ----------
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
  async function inChunks(ids, fn) { const out = []; for (let i = 0; i < ids.length; i += 200) out.push(...(await fn(ids.slice(i, i + 200)))); return out; }
  const eduHead = () => { const {S} = A(); return String((S.settings || {}).edu_head || '').toLowerCase() === String(S.me.email || '').toLowerCase(); };
  const eduVisible = () => { const {S} = A(); return S.me.role === 'admin' || S.me.role === 'executive' || eduHead(); };

  async function load(day) {
    const {S, sb} = A();
    const T = window.TCTargets, SC = window.TCScore;
    if (!T || !SC || !window.TCPlan2) throw new Error('The dashboard is still loading. Try again in a moment.');
    const month = day.slice(0, 7), asAt = String((S.settings || {}).as_at || '').slice(0, 10);
    const salesDay = asAt && asAt.slice(0, 7) === month ? (day <= asAt ? day : asAt) : asAt && day <= asAt ? day : null;
    const [visits, resched, checks, sales, rt, dir] = await Promise.all([
      pageAll(() => sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id')),
      pageAll(() => sb.from('visit_reschedules').select('*').eq('from_date', day).order('id')),
      pageAll(() => sb.from('visit_checkins').select('*').eq('visit_date', day).order('id')),
      salesDay ? sb.rpc('day_report_sales', {p_day: salesDay}).then(({data, error}) => { if (error) throw error; return data || []; }) : [],
      pageAll(() => sb.from('rep_targets').select('*').eq('month', month).order('brand')),
      SC.loadDir(), T.load(), window.TCLeave ? window.TCLeave.ready() : null, PX() ? PX().load(true).catch(() => null) : null]);
    // follow-up appointments booked from the day's call reports (they can be in later months)
    const dayIds = visits.filter((v) => v.visit_date === day).map((v) => v.id);
    const fups = dayIds.length ? await inChunks(dayIds, async (ids) => { const {data, error} = await sb.from('client_visits').select('id,followup_of,visit_date,visited,account,brand').in('followup_of', ids); if (error) throw error; return data || []; }) : [];
    const edu = eduVisible() ? await loadEdu(day) : null;
    return {day, month, asAt, salesDay, visits, resched, checks, sales, rMan: new Map(rt.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)])), dir: dir || [], fups, edu, checkinFrom: String((S.settings || {}).checkin_from || '').slice(0, 10)};
  }

  async function loadEdu(day) {
    const {S, sb} = A();
    const {data: list, error} = await sb.rpc('edu_directory'); if (error) return {list: [], rows: [], checks: []};
    const mine = new Set(S.rows.map((r) => r.brand));
    const all = S.me.role === 'admin' || eduHead();
    const eds = (list || []).filter((d) => all || d.brands.some((b) => mine.has(b)));
    if (!eds.length) return {list: [], rows: [], checks: []};
    const rows = await pageAll(() => sb.from('edu_bookings').select('*').in('educator_email', eds.map((d) => d.email)).eq('day', day).order('start_min'));
    const ids = rows.map((b) => b.id);
    const checks = ids.length ? await inChunks(ids, async (x) => { const {data} = await sb.from('visit_checkins').select('*').in('edu_booking_id', x); return data || []; }) : [];
    const off = new Map();
    for (const d of eds) { const {data} = await sb.rpc('leave_days_for', {p_email: d.email, p_from: day, p_to: day}); off.set(d.email, (data || []).some((x) => String(x).slice(0, 10) === day)); }
    return {list: eds, rows, checks, off};
  }

  // ---------- figures ----------
  function names() {
    const {S} = A(), m = new Map(), a = new Map();
    for (const r of S.rows) { m.set(r.brand + '|' + r.account, r.client); if (!a.has(r.account)) a.set(r.account, r.client); }
    return (brand, acc) => {
      if (isP(acc)) { const p = PX() && PX().get(acc); return p ? p.name : acc; }
      return m.get(brand + '|' + acc) || a.get(acc) || a.get(String(acc).replace(/C$/, '')) || acc;
    };
  }

  function compute(R) {
    const {S, r2} = A(), T = window.TCTargets;
    const brand = S.f.brand || '';
    const myBrands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const scope = brand ? [brand] : myBrands, inScope = new Set(scope);
    const day = R.day, month = R.month, t = today(), past = day < t, isToday = day === t;
    const nm = names();
    const mStart = `${month}-01`, mEnd = monthEnd(month);
    const wdTot = wd(mStart, mEnd);
    const sDay = R.salesDay && R.salesDay.slice(0, 7) === month ? R.salesDay : null;
    const wdTo = sDay ? wd(mStart, sDay) : 0, wdLeft = sDay ? wd(addDays(sDay, 1), mEnd) : wdTot;
    const dayIn = !!(sDay && sDay === day);

    // people: reps of the brands in scope (rep_directory), plus anyone with visits that day
    const codeRep = new Map(); for (const r of S.rows) if (r.rep_code && r.rep_code !== 'NOREP' && inScope.has(r.brand)) codeRep.set(r.rep_code, r.rep);
    const people = new Map();
    for (const d of R.dir) {
      if (!codeRep.has(d.rep_code)) continue;
      const p = people.get(d.email) || {email: d.email, name: d.full_name || codeRep.get(d.rep_code) || d.email, kind: 'rep', codes: new Set()};
      p.codes.add(d.rep_code); people.set(d.email, p);
    }
    const vScope = R.visits.filter((v) => !v.brand || inScope.has(v.brand));
    for (const v of vScope) if (v.visit_date === day && v.planned_by && !people.has(v.planned_by)) {
      const dirRow = R.dir.find((d) => d.email === v.planned_by);
      people.set(v.planned_by, {email: v.planned_by, name: v.planned_name || (dirRow && dirRow.full_name) || v.planned_by, kind: dirRow ? 'rep' : 'manager', codes: new Set(dirRow ? [dirRow.rep_code] : [])});
    }
    const offOf = (email) => (window.TCLeave ? window.TCLeave.offDays([email]) : new Set());

    const ck = new Map(R.checks.map((c) => [c.visit_id, c]));
    const fupOf = new Map(); for (const f of R.fups) { const l = fupOf.get(f.followup_of) || []; l.push(f); fupOf.set(f.followup_of, l); }
    const checkOn = !R.checkinFrom || day >= R.checkinFrom;
    const salesRows = R.sales.filter((x) => inScope.has(x.brand));

    // sales for a set of brand|rep_code pairs (null = whole scope)
    function salesFor(pairs) {
      let dayV = 0, mtd = 0;
      for (const x of salesRows) if (!pairs || pairs.has(x.brand + '|' + x.rep_code)) { dayV += Number(x.day_value) || 0; mtd += Number(x.mtd_value) || 0; }
      return {dayV: r2(dayV), mtd: r2(mtd)};
    }
    function salesBlock(target, s) {
      const daily = wdTot ? target / wdTot : 0, expected = wdTot ? (target * wdTo) / wdTot : 0;
      const remain = Math.max(0, target - s.mtd);
      return {target: r2(target), daily: r2(daily), dayV: dayIn ? s.dayV : null, mtd: sDay ? s.mtd : null, expected: r2(expected), perDay: wdLeft ? r2(remain / wdLeft) : null, reached: target > 0 && s.mtd >= target};
    }

    const rows = [];
    for (const p of people.values()) {
      const off = offOf(p.email), onLeave = off.has(day);
      const mine = vScope.filter((v) => v.planned_by === p.email);
      const dv = mine.filter((v) => v.visit_date === day);
      const done = dv.filter((v) => v.visited), open = dv.filter((v) => !v.visited);
      const cust = done.filter((v) => !isP(v.account)), orders = cust.filter((v) => (v.tasks || []).includes('Placed order'));
      const mtdDone = mine.filter((v) => v.visited && v.visit_date <= day), mtdCust = mtdDone.filter((v) => !isP(v.account));
      const mtdOrders = mtdCust.filter((v) => (v.tasks || []).includes('Placed order'));
      const kind = p.kind;
      const r = {email: p.email, name: p.name, kind, onLeave, planned: dv.length, done: done.length, open: open.length,
        cust: cust.length, orders: orders.length, strike: div(orders.length, cust.length), pros: done.filter((v) => isP(v.account)).length,
        notes: done.filter((v) => txt(v.call_note)).length, noNotes: done.filter((v) => !txt(v.call_note)),
        fu: done.filter((v) => txt(v.follow_up)), fuNoAppt: done.filter((v) => txt(v.follow_up) && !(fupOf.get(v.id) || []).length),
        nextAppts: done.reduce((s, v) => s + (fupOf.get(v.id) || []).length, 0),
        fuDue: dv.filter((v) => v.followup_of), checked: done.filter((v) => ck.get(v.id) && ck.get(v.id).status === 'at_salon').length,
        flagged: done.filter((v) => ck.get(v.id) && ck.get(v.id).status !== 'at_salon'), noCheck: checkOn ? done.filter((v) => !ck.get(v.id)) : [],
        needDay: need(kind, day, off), mtdCalls: mtdDone.length, needMtd: needTo(kind, month, day, off),
        mtdStrike: div(mtdOrders.length, mtdCust.length), mtdCust: mtdCust.length, mtdOrders: mtdOrders.length,
        prosAdded: [], openList: open, doneList: done, brands: [...new Set(dv.map((v) => v.brand).filter(Boolean))]};
      if (kind === 'rep' && p.codes.size) {
        const pairs = new Set(S.rows.filter((x) => p.codes.has(x.rep_code) && inScope.has(x.brand)).map((x) => x.brand + '|' + x.rep_code));
        let target = 0; for (const k of pairs) { const [b, c] = k.split('|'); target += (T.repTarget(b, c, month, R.rMan) || {}).value || 0; }
        r.sales = salesBlock(target, salesFor(pairs));
        r.brands = [...new Set([...r.brands, ...[...pairs].map((k) => k.split('|')[0])])];
      }
      rows.push(r);
    }
    // prospects added that day
    const added = PX() ? PX().listFor('').filter((p) => String(p.created_at || '').slice(0, 10) === day && (!p.brands || !p.brands.length || p.brands.some((b) => inScope.has(b)))) : [];
    for (const p of added) { const r = rows.find((x) => x.email === p.owner_email); if (r) r.prosAdded.push(p); }
    rows.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'rep' ? -1 : 1) || a.name.localeCompare(b.name));

    // brand level sales (whole scope)
    let bTarget = 0; for (const b of scope) bTarget += (T.brandTarget(b, month) || {}).value || 0;
    const brandSales = salesBlock(bTarget, salesFor(null));

    const moved = R.resched.filter((x) => !x.brand || inScope.has(x.brand));
    const edu = R.edu ? eduRows(R, inScope) : null;
    return {day, month, past, isToday, dayIn, sDay, asAt: R.asAt, wdTot, wdTo, wdLeft, scope, brand, rows, brandSales, moved, added, edu, nm, checkOn, fupOf, ck};
  }

  function eduRows(R, inScope) {
    const {S} = A(), E = R.edu, out = [];
    const day = R.day, w = dOf(day).getDay();
    const chk = new Map(E.checks.map((c) => [c.edu_booking_id, c]));
    for (const d of E.list) {
      if (S.f.brand && !d.brands.includes(S.f.brand)) continue;
      const bs = E.rows.filter((b) => b.educator_email === d.email && b.status !== 'cancelled' && (!S.f.brand || b.brand === S.f.brand));
      const conf = bs.filter((b) => b.status === 'confirmed');
      const hours = conf.reduce((s, b) => s + (b.duration_min || 0), 0) / 60;
      const leave = E.off && E.off.get(d.email);
      const needH = holiday(day) || leave ? 0 : EDU_H[w] || 0;
      const sem = bs.filter((b) => b.kind === 'seminar');
      out.push({email: d.email, name: d.full_name || d.email, brands: d.brands, leave, bookings: bs, conf: conf.length, tentative: bs.filter((b) => b.status === 'tentative').length,
        hours: Math.round(hours * 100) / 100, needH, done: bs.filter((b) => b.done).length, checked: bs.filter((b) => chk.get(b.id) && chk.get(b.id).status === 'at_salon').length,
        sold: sem.reduce((s, b) => s + (Number(b.tickets_sold) || 0), 0), tix: sem.reduce((s, b) => s + (Number(b.ticket_target) || 0), 0),
        orders: bs.filter((b) => b.done && (b.tasks || []).includes('Placed order')).length, chk});
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------- suggestions ----------
  function suggestions(C, rows) {
    const {rand} = A(), out = [], add = (type, sev, who, text) => out.push({type, sev, who, text});
    const list = (vs) => vs.slice(0, 4).map((v) => (C.nm(v.brand, v.account) + stSuf(v))).join(', ') + (vs.length > 4 ? ` +${vs.length - 4} more` : '');
    const dayTxt = C.isToday ? 'today' : `on ${dShort(C.day)}`;
    for (const r of rows) {
      const who = r.name;
      if (r.onLeave) { add('visits', 'info', who, `On leave ${dayTxt}: no calls needed.`); }
      // missed / open / check-ins
      if (r.open) {
        if (C.past) add('visits', 'bad', who, `${r.open} planned visit${r.open === 1 ? ' was' : 's were'} not done: ${list(r.openList)}. Ask for a reason and rebook.`);
        else if (C.isToday) add('visits', 'warn', who, `${r.open} visit${r.open === 1 ? '' : 's'} still open today: ${list(r.openList)}.`);
      }
      if (r.flagged.length) add('visits', 'warn', who, `${r.flagged.length} check-in${r.flagged.length === 1 ? '' : 's'} not at the salon or without location: ${list(r.flagged)}.`);
      if (r.noCheck.length) add('visits', 'warn', who, `${r.noCheck.length} visit${r.noCheck.length === 1 ? '' : 's'} completed without a check-in: ${list(r.noCheck)}.`);
      // sales
      const s = r.sales;
      if (s && s.target > 0) {
        if (s.dayV != null && s.dayV < s.daily) add('sales', 'warn', who, `Sold ${rand(s.dayV)} ${dayTxt} against a daily target of ${rand(s.daily)}.`);
        if (s.mtd != null && s.reached) add('sales', 'good', who, `Month target reached: ${rand(s.mtd)} of ${rand(s.target)}.`);
        else if (s.mtd != null && s.mtd < s.expected) add('sales', 'bad', who, `Month to date ${rand(s.mtd)} vs ${rand(s.expected)} expected by ${dShort(C.sDay)} (${pctTxt(div(s.mtd, s.target))} of ${rand(s.target)}). Needs ${rand(s.perDay)} a working day for the rest of the month.`);
      }
      // follow-ups
      if (r.noNotes.length) add('follow', 'warn', who, `${r.noNotes.length} completed visit${r.noNotes.length === 1 ? '' : 's'} with no call notes: ${list(r.noNotes)}.`);
      if (r.fuNoAppt.length) add('follow', 'warn', who, `${r.fuNoAppt.length} follow-up${r.fuNoAppt.length === 1 ? '' : 's'} noted with no next appointment booked: ${list(r.fuNoAppt)}.`);
      const fuOpen = r.fuDue.filter((v) => !v.visited);
      if (fuOpen.length && (C.past || C.isToday)) add('follow', C.past ? 'bad' : 'warn', who, `${fuOpen.length} follow-up visit${fuOpen.length === 1 ? '' : 's'} due ${dayTxt} ${C.past ? 'not done' : 'still open'}: ${list(fuOpen)}.`);
      // calls & strike rate
      if (r.needDay && (C.past || C.isToday) && r.done < r.needDay) add('calls', C.past ? 'bad' : 'warn', who, `${r.done} of ${r.needDay} calls ${C.isToday ? 'so far today' : dayTxt}.`);
      if (r.needMtd && r.mtdCalls < r.needMtd && (C.past || C.isToday)) add('calls', 'warn', who, `Month to date ${r.mtdCalls} call${r.mtdCalls === 1 ? '' : 's'} vs ${r.needMtd} needed (${r.needMtd - r.mtdCalls} short).`);
      if (r.kind === 'rep' && r.mtdCust >= 5 && r.mtdStrike != null && r.mtdStrike < STRIKE_MIN) add('calls', 'warn', who, `Strike rate this month ${pctTxt(r.mtdStrike)} (${r.mtdOrders} orders from ${r.mtdCust} visits), under the 30% minimum.`);
      if (r.cust >= 3 && !r.orders) add('calls', 'info', who, `No orders ticked from ${r.cust} customer visits ${dayTxt}.`);
      if (r.needDay && r.done >= r.needDay && r.kind === 'rep') add('calls', 'good', who, `Calls met: ${r.done} of ${r.needDay}${r.orders ? `, ${r.orders} order${r.orders === 1 ? '' : 's'}` : ''}.`);
    }
    // whole selection
    const b = C.brandSales;
    if (!D.user && b.target > 0 && b.mtd != null && !b.reached && b.mtd < b.expected) add('sales', 'bad', C.brand || 'All my brands', `Brand month to date ${rand(b.mtd)} vs ${rand(b.expected)} expected by ${dShort(C.sDay)}. Needs ${rand(b.perDay)} a working day to reach ${rand(b.target)}.`);
    if (!C.dayIn && (C.past || C.isToday)) add('sales', 'info', 'Sales', `Sales for ${dShort(C.day)} aren’t in the system yet (latest extract: ${C.asAt ? dShort(C.asAt) : 'none'}). Orders ticked in call reports are the live signal until the next extract.`);
    for (const m of C.moved) if (!D.user || m.visit_owner === D.user) add('visits', 'info', m.moved_by_name || m.moved_by || '', `Moved ${C.nm(m.brand, m.account)} to ${dShort(m.to_date)}: “${txt(m.reason) || 'no reason given'}”.`);
    // educators
    for (const e of (C.edu || []).filter((x) => !D.user || x.email === D.user)) {
      if (e.needH && e.hours < e.needH) add('calls', e.hours ? 'warn' : 'bad', e.name, `Educator: ${e.hours} of ${e.needH} education hours confirmed ${dayTxt}.`);
      if (e.tentative) add('follow', 'warn', e.name, `Educator: ${e.tentative} booking${e.tentative === 1 ? '' : 's'} waiting to be confirmed.`);
      const notDone = e.bookings.filter((x) => x.status === 'confirmed' && !x.done);
      if (notDone.length && C.past) add('visits', 'bad', e.name, `Educator: ${notDone.length} confirmed booking${notDone.length === 1 ? '' : 's'} not completed.`);
    }
    const rank = {bad: 0, warn: 1, info: 2, good: 3};
    return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
  }

  // ---------- page ----------
  function injectTab() {
    const {S} = A();
    if (!ROLES.includes(S.me.role)) return;
    const nav = document.querySelector('#app nav.tabs');
    if (!nav || nav.dataset.edu === '1') return;
    const panel = document.getElementById('tc-more-panel');
    const host = panel && nav.querySelector(':scope > .tc-more-btn') ? panel : nav;
    let b = document.querySelector('[data-drtab]');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.dataset.drtab = 'day'; b.textContent = 'Day report'; b.onclick = () => openTab(); }
    if (b.parentElement !== host) host.prepend(b);
    else if (host === panel && host.firstElementChild !== b) host.prepend(b);
    if (D.open && S.tab === 'dayreport') mark();
  }
  const mark = () => {
    document.querySelectorAll('nav.tabs button').forEach((x) => { const on = !!x.dataset.drtab; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
    const m = document.querySelector('#app nav.tabs > .tc-more-btn'); if (m && !m.classList.contains('on')) m.classList.add('on');
  };
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('nav.tabs button');
    if (x && !x.dataset.drtab && !x.classList.contains('tc-more-btn')) D.open = false;
  }, true);
  function openTab() {
    const {S} = A();
    D.open = true; S.tab = 'dayreport'; S.client = null; mark();
    const main = document.getElementById('main'); if (!main) return; main.onclick = null;
    refresh(main);
  }

  async function refresh(main) {
    if (D.loading) return;
    D.loading = true; D.err = '';
    if (!document.getElementById('dr-root')) main.innerHTML = '<div id="dr-root"><div class="tc-loading">Loading the day report…</div></div>';
    else { const s = main.querySelector('#dr-status'); if (s) s.textContent = 'Loading…'; }
    const day = D.day;
    try { const R = await load(day); if (day === D.day) { D.R = R; D.at = new Date(); } }
    catch (e) { D.err = e.message || String(e); }
    D.loading = false;
    if (!D.open || A().S.tab !== 'dayreport') return;
    if (D.R && D.R.day !== D.day) return refresh(main);
    paint(main);
  }

  function paint(main) {
    const {S, esc, rand, cnt, brandChips, bindChips} = A();
    if (D.err && !D.R) { main.innerHTML = `<div id="dr-root"><p class="msg err">The day report could not load: ${esc(D.err)}</p><button type="button" class="btn red" id="dr-retry">Try again</button></div>`; main.querySelector('#dr-retry').onclick = () => refresh(main); return; }
    const C = compute(D.R);
    const allRows = C.rows;
    if (D.user && !allRows.some((r) => r.email === D.user) && !(C.edu || []).some((e) => e.email === D.user)) D.user = '';
    const rows = D.user ? allRows.filter((r) => r.email === D.user) : allRows;
    const sug = suggestions(C, rows);
    const myBrands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const tot = (k) => rows.reduce((s, r) => s + (typeof r[k] === 'number' ? r[k] : (r[k] || []).length), 0);
    const repRows = rows.filter((r) => r.kind === 'rep');
    const needDay = tot('needDay'), doneAll = tot('done'), planned = tot('planned'), cust = tot('cust'), orders = tot('orders');
    const sel = D.user ? (allRows.find((r) => r.email === D.user) || (C.edu || []).find((e) => e.email === D.user)) : null;
    const S1 = D.user ? (sel && sel.sales) || null : C.brandSales;
    const eduSel = (C.edu || []).filter((e) => !D.user || e.email === D.user);
    const users = [...allRows.map((r) => [r.email, r.name + (r.kind === 'manager' ? ' (manager)' : '')]), ...(C.edu || []).filter((e) => !allRows.some((r) => r.email === e.email)).map((e) => [e.email, e.name + ' (educator)'])];
    const asAtTxt = C.asAt ? dShort(C.asAt) : 'no extract';
    const salesKpi = !S1 ? `<div class="kpi"><div class="kl">Sales</div><div class="kv">–</div><div class="ks">Sales are tracked by rep code (reps only)</div></div>`
      : `<div class="kpi"><div class="kl">Sales ${C.dayIn ? `on ${esc(dShort(C.day))}` : 'on the day'}</div><div class="kv ${S1.dayV != null && S1.dayV < S1.daily ? 'neg' : ''}">${S1.dayV != null ? rand(S1.dayV) : 'Not in yet'}</div><div class="ks">Daily target ${rand(S1.daily)}${C.dayIn ? '' : ` · extract to ${esc(asAtTxt)}`}</div></div>
         <div class="kpi"><div class="kl">Month to date${C.sDay && !C.dayIn ? ` (to ${esc(dShort(C.sDay))})` : ''}</div><div class="kv ${S1.mtd != null && S1.mtd < S1.expected ? 'neg' : ''}">${S1.mtd != null ? rand(S1.mtd) : '–'}</div><div class="ks">${S1.mtd != null ? `Expected ${rand(S1.expected)} · target ${rand(S1.target)}` : 'This month isn’t in the extract yet'}${S1.mtd != null && !S1.reached && S1.perDay ? `<br>Needs ${rand(S1.perDay)} a working day` : S1.reached ? '<br><b>Target reached</b>' : ''}</div></div>`;
    const groups = [['visits', 'Visits & check-ins'], ['sales', 'Sales vs target'], ['follow', 'Follow-ups & notes'], ['calls', 'Calls & strike rate']];
    const icon = {bad: '●', warn: '▲', info: 'i', good: '✓'};
    const sugHtml = groups.map(([k, label]) => {
      const xs = sug.filter((x) => x.type === k); if (!xs.length) return '';
      const lim = D.more[k] ? xs.length : 6;
      return `<div class="dr-sg"><h3>${esc(label)} <span>${cnt(xs.filter((x) => x.sev === 'bad' || x.sev === 'warn').length)} to act on</span></h3><ul>${xs.slice(0, lim).map((x) => `<li class="dr-${x.sev}"><i aria-hidden="true">${icon[x.sev]}</i><div>${D.user || !x.who ? '' : `<b>${esc(x.who)}</b> · `}${esc(x.text)}</div></li>`).join('')}</ul>${xs.length > lim ? `<button type="button" class="lnk" data-drmore="${k}">Show all ${cnt(xs.length)}</button>` : ''}</div>`;
    }).join('') || '<p class="note">Nothing to flag for this selection.</p>';

    main.innerHTML = `<div id="dr-root">
      <section><p class="sub">What was done on a day, by brand or by user: visits, check-ins, calls, orders, prospects, call notes and follow-ups, sales vs target, and what to follow up. Visits and notes are live; sales come from the latest extract (to <b>${esc(asAtTxt)}</b>).</p></section>
      <div class="filters dr-f">
        <label>Date <input type="date" id="dr-day" value="${esc(D.day)}"></label>
        <span class="dr-quick"><button type="button" class="btn ghost" data-drq="0">Today</button><button type="button" class="btn ghost" data-drq="-1">Previous working day</button></span>
        <label>User <select id="dr-user"><option value="">All users (${cnt(users.length)})</option>${users.map(([e, n]) => `<option value="${esc(e)}" ${e === D.user ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <span class="dr-sp"></span>
        <button type="button" class="btn ghost" id="dr-ref">↻ Refresh</button>
        <button type="button" class="btn red" id="dr-xl">Download Excel</button>
      </div>
      ${myBrands.length > 1 ? brandChips(myBrands) : ''}
      <p class="note dr-status" id="dr-status" aria-live="polite">${esc(dLong(C.day))}${holiday(C.day) ? ' · public holiday' : ''}${!workday(C.day) && !holiday(C.day) ? ' · weekend' : ''} · ${esc(C.brand || (myBrands.length > 1 ? `All my brands (${myBrands.length})` : myBrands[0] || ''))}${sel ? ' · ' + esc(sel.name) : ''} · updated ${esc(hhmm(D.at))}${D.err ? ` · <span class="neg">last refresh failed: ${esc(D.err)}</span>` : ''}</p>
      <section class="kpis">
        <div class="kpi"><div class="kl">Visits done</div><div class="kv">${cnt(doneAll)}<small> / ${cnt(planned)}</small></div><div class="ks">${planned - doneAll ? `${cnt(planned - doneAll)} ${C.past ? 'not done' : 'still open'}` : planned ? 'all done' : 'nothing planned'} · ${cnt(tot('checked'))} checked in</div></div>
        <div class="kpi"><div class="kl">Calls vs needed</div><div class="kv ${needDay && doneAll < needDay && !C.isToday ? 'neg' : ''}">${cnt(doneAll)}<small> / ${cnt(needDay)}</small></div><div class="ks">${C.isToday ? 'so far today · ' : ''}month to date ${cnt(tot('mtdCalls'))} / ${cnt(tot('needMtd'))}</div></div>
        <div class="kpi"><div class="kl">Orders ticked</div><div class="kv">${cnt(orders)}</div><div class="ks">strike rate ${pctTxt(div(orders, cust))} of ${cnt(cust)} customer visits${C.dayIn ? '' : ' · live signal'}</div></div>
        <div class="kpi"><div class="kl">Prospects</div><div class="kv">${cnt(tot('pros'))}<small> seen</small></div><div class="ks">${cnt(D.user ? tot('prosAdded') : C.added.length)} added on the day</div></div>
        <div class="kpi"><div class="kl">Follow-ups</div><div class="kv">${cnt(tot('fu'))}</div><div class="ks">${cnt(tot('nextAppts'))} next appointments booked · ${cnt(tot('fuNoAppt'))} without</div></div>
        ${salesKpi}
      </section>
      <section class="card dr-sug"><h2>Suggestions</h2><p class="note">Worked out from the day’s visits, check-ins, notes, calls and the latest sales. ● act now · ▲ check · i for information · ✓ going well.</p><div class="dr-sgs">${sugHtml}</div></section>
      ${D.user ? '' : `<section class="card"><h2>By user</h2><p class="note">Click a name for that person’s day. Calls needed: reps Mon–Thu 8, Fri 2; managers Tue–Thu 8; none on public holidays or leave. Sales for reps only (their rep codes); daily target = month target ÷ ${C.wdTot} working days.</p>${userTable(C, allRows)}</section>`}
      <section class="card"><h2>Calls & notes</h2>
        <div class="chips dr-show" role="group" aria-label="Show">${[['all', 'All'], ['done', 'Done'], ['open', C.past ? 'Not done' : 'Open'], ['pros', 'Prospects'], ['notes', 'With notes']].map(([k, l]) => `<button type="button" data-drshow="${k}" class="${D.show === k ? 'on' : ''}" aria-pressed="${D.show === k}">${l}</button>`).join('')}</div>
        ${callsList(C, rows)}</section>
      ${eduSel.length ? `<section class="card"><h2>Educators</h2>${eduTable(C, eduSel)}</section>` : ''}
    </div>`;

    if (myBrands.length > 1) bindChips(main, () => { D.user = ''; paint(main); });
    main.querySelector('#dr-day').onchange = (e) => { if (!e.target.value) return; D.day = e.target.value; refresh(main); };
    main.querySelectorAll('[data-drq]').forEach((b) => b.onclick = () => {
      let s = today();
      if (b.dataset.drq === '-1') { s = addDays(s, -1); while (!workday(s)) s = addDays(s, -1); }
      D.day = s; refresh(main);
    });
    main.querySelector('#dr-user').onchange = (e) => { D.user = e.target.value; paint(main); };
    main.querySelector('#dr-ref').onclick = () => refresh(main);
    main.querySelector('#dr-xl').onclick = (e) => exportXl(C, rows, sug, eduSel, e.target);
    main.querySelectorAll('[data-drmore]').forEach((b) => b.onclick = () => { D.more[b.dataset.drmore] = true; paint(main); });
    main.querySelectorAll('[data-drshow]').forEach((b) => b.onclick = () => { D.show = b.dataset.drshow; paint(main); });
    main.querySelectorAll('[data-druser]').forEach((tr) => tr.onclick = () => { D.user = tr.dataset.druser; paint(main); window.scrollTo({top: 0, behavior: 'smooth'}); });
  }

  function userTable(C, rows) {
    const {esc, rand, cnt} = A();
    const neg = (b) => (b ? 'neg' : '');
    const body = rows.map((r) => {
      const s = r.sales;
      return `<tr class="click" data-druser="${esc(r.email)}"><td class="l"><b>${esc(r.name)}</b><div class="mini">${r.kind === 'manager' ? 'Manager' : 'Rep'}${r.onLeave ? ' · on leave' : ''}${r.brands.length ? ' · ' + esc(r.brands.join(', ')) : ''}</div></td>
        <td data-k="Visits" class="${neg(C.past && r.open)}">${cnt(r.done)}/${cnt(r.planned)}</td>
        <td data-k="Calls" class="${neg(r.needDay && r.done < r.needDay && C.past)}">${cnt(r.done)}/${cnt(r.needDay)}</td>
        <td data-k="Calls MTD" class="${neg(r.needMtd && r.mtdCalls < r.needMtd)}">${cnt(r.mtdCalls)}/${cnt(r.needMtd)}</td>
        <td data-k="Check-ins" class="${neg(r.flagged.length || r.noCheck.length)}">${cnt(r.checked)}${r.flagged.length || r.noCheck.length ? `<div class="mini">${r.flagged.length ? r.flagged.length + ' flagged ' : ''}${r.noCheck.length ? r.noCheck.length + ' missing' : ''}</div>` : ''}</td>
        <td data-k="Orders">${cnt(r.orders)}<div class="mini">${pctTxt(r.strike)} · MTD ${pctTxt(r.mtdStrike)}</div></td>
        <td data-k="Prospects">${cnt(r.pros)}${r.prosAdded.length ? `<div class="mini">+${r.prosAdded.length} added</div>` : ''}</td>
        <td data-k="Notes" class="${neg(r.noNotes.length)}">${cnt(r.notes)}/${cnt(r.done)}</td>
        <td data-k="Follow-ups" class="${neg(r.fuNoAppt.length)}">${cnt(r.fu.length)}<div class="mini">${cnt(r.nextAppts)} booked</div></td>
        <td data-k="Sales day" class="${neg(s && s.dayV != null && s.dayV < s.daily)}">${s ? (s.dayV != null ? rand(s.dayV) : '–') + `<div class="mini">target ${rand(s.daily)}</div>` : '–'}</td>
        <td data-k="Sales MTD" class="${neg(s && s.mtd != null && s.mtd < s.expected)}">${s && s.mtd != null ? rand(s.mtd) + `<div class="mini">exp. ${rand(s.expected)}</div>` : '–'}</td></tr>`;
    }).join('');
    return `<div class="scroll"><table class="t dr-ut"><thead><tr><th class="l">User</th><th>Visits done</th><th>Calls / needed</th><th>Calls MTD</th><th>Checked in</th><th>Orders · strike</th><th>Prospects seen</th><th>Notes</th><th>Follow-ups</th><th>Sales on day</th><th>Sales MTD</th></tr></thead>
      <tbody>${body || '<tr><td class="l" colspan="11">No users with clients or visits in this selection.</td></tr>'}</tbody></table></div>`;
  }

  function callsList(C, rows) {
    const {esc} = A();
    const emails = new Set(rows.map((r) => r.email));
    let vs = D.R.visits.filter((v) => v.visit_date === C.day && emails.has(v.planned_by) && (!C.brand || v.brand === C.brand));
    if (D.show === 'done') vs = vs.filter((v) => v.visited);
    else if (D.show === 'open') vs = vs.filter((v) => !v.visited);
    else if (D.show === 'pros') vs = vs.filter((v) => isP(v.account));
    else if (D.show === 'notes') vs = vs.filter((v) => txt(v.call_note) || txt(v.follow_up));
    const nameOf = new Map(rows.map((r) => [r.email, r.name]));
    vs.sort((a, b) => (nameOf.get(a.planned_by) || '').localeCompare(nameOf.get(b.planned_by) || '') || String(a.visited_at || '~').localeCompare(String(b.visited_at || '~')) || a.id - b.id);
    if (!vs.length) return '<p class="note">No calls in this view.</p>';
    const ckTxt = (v) => { const c = C.ck.get(v.id); if (!c) return v.visited && C.checkOn ? '<span class="dr-tag bad">No check-in</span>' : ''; return c.status === 'at_salon' ? `<span class="dr-tag ok">📍 ${esc(hhmm(c.checked_at))}</span>` : `<span class="dr-tag bad">📍 ${esc(String(c.status).replace(/_/g, ' '))}${c.reason ? ': ' + esc(c.reason) : ''}</span>`; };
    return `<p class="note">${vs.length} call${vs.length === 1 ? '' : 's'}${D.user ? '' : ' · grouped by user'}.</p><div class="dr-calls">${vs.map((v) => {
      const fu = C.fupOf.get(v.id) || [];
      return `<article class="dr-call ${v.visited ? 'done' : 'open'}">
        <header><b>${esc((C.nm(v.brand, v.account) + stSuf(v)))}</b>${isP(v.account) ? ' <span class="dr-tag pros">PROSPECT</span>' : ''}<span class="dr-meta">${esc(v.brand || '')}${D.user ? '' : ' · ' + esc(nameOf.get(v.planned_by) || v.planned_name || '')}</span>
          <span class="dr-st">${v.visited ? `✓ Done${v.visited_at ? ' ' + esc(hhmm(v.visited_at)) : ''}` : C.past ? '✕ Not done' : 'Open'}</span></header>
        <div class="dr-tags">${ckTxt(v)}${(v.tasks || []).map((t) => `<span class="dr-tag task">${esc(t)}</span>`).join('')}${v.followup_of ? '<span class="dr-tag">Follow-up visit</span>' : ''}${v.original_date && v.original_date !== v.visit_date ? `<span class="dr-tag">Moved from ${esc(dShort(v.original_date))}</span>` : ''}</div>
        ${txt(v.call_note) ? `<p class="dr-note"><span>Call notes</span>${esc(v.call_note)}</p>` : v.visited ? '<p class="dr-note none">No call notes</p>' : ''}
        ${txt(v.follow_up) ? `<p class="dr-note"><span>Follow-up</span>${esc(v.follow_up)}${fu.length ? ` <em>· next appointment ${fu.map((f) => esc(dShort(f.visit_date))).join(', ')}</em>` : ' <em class="neg">· no appointment booked</em>'}</p>` : ''}
      </article>`;
    }).join('')}</div>`;
  }

  function eduTable(C, list) {
    const {esc, cnt} = A();
    const fmt = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    return `<p class="note">Education hours needed: Mon–Thu 6 h, Fri 4 h (none on public holidays or leave). Confirmed bookings and classes count.</p>${list.map((e) => `<div class="dr-edu">
      <h3>${esc(e.name)} <span class="mini">${esc(e.brands.join(', '))}${e.leave ? ' · on leave' : ''}</span></h3>
      <p class="dr-edk"><span class="${e.needH && e.hours < e.needH ? 'neg' : ''}"><b>${e.hours} h</b> of ${e.needH} h confirmed</span><span>${cnt(e.done)} completed</span><span>${cnt(e.checked)} checked in</span>${e.tentative ? `<span class="neg">${cnt(e.tentative)} waiting to confirm</span>` : ''}${e.tix ? `<span>${cnt(e.sold)}/${cnt(e.tix)} tickets</span>` : ''}${e.orders ? `<span>${cnt(e.orders)} orders</span>` : ''}</p>
      ${e.bookings.length ? `<ul>${e.bookings.map((b) => `<li><b>${fmt(b.start_min || 0)}</b> ${esc(b.title || b.kind || '')} · ${esc(b.salon_name || C.nm(b.brand, b.account) || '')} <span class="mini">${esc(b.brand || '')} · ${esc(b.status)}${b.done ? ' · done' : ''}</span>${txt(b.report_note) ? `<div class="dr-note"><span>Report</span>${esc(b.report_note)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="note">No bookings on this day.</p>'}</div>`).join('')}`;
  }

  // ---------- Excel ----------
  function exportXl(C, rows, sug, edu, btn) {
    const X = window.XLSX;
    if (!X) return alert('The Excel library has not loaded. Refresh the page and try again.');
    btn.disabled = true;
    try {
      const font = {name: 'Century Gothic', sz: 10};
      const head = {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '101820'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}, border: {bottom: {style: 'medium', color: {rgb: 'DA291C'}}}};
      const wb = X.utils.book_new();
      const scope = C.brand || (C.scope.length === 1 ? C.scope[0] : `All my brands (${C.scope.length})`);
      const who = D.user ? (rows[0] ? rows[0].name : (edu[0] || {}).name || '') : 'All users';
      const sub = `${scope} · ${who} · visits live at ${hhmm(D.at)} · sales to ${C.asAt || 'no extract'}`;
      const sheet = (name, title, cols, data, widths, fmts = {}) => {
        const aoa = [[title], [sub], [], cols, ...data];
        const ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = widths.map((w) => ({wch: w}));
        const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
        set(0, 0, {font: {...font, sz: 14, bold: true}}); set(1, 0, {font: {...font, sz: 9, color: {rgb: '4A4A4A'}}});
        cols.forEach((c, i) => set(3, i, head));
        data.forEach((row, k) => row.forEach((v, i) => set(4 + k, i, {font, numFmt: fmts[i], alignment: {vertical: 'top', wrapText: typeof v === 'string' && v.length > 40, horizontal: typeof v === 'number' ? 'right' : 'left'}, border: {bottom: {style: 'hair', color: {rgb: 'E5E5E5'}}}})));
        X.utils.book_append_sheet(wb, ws, name);
      };
      const R0 = '"R" #,##0;[Red]-"R" #,##0', P0 = '0%';
      const b = D.user ? (rows[0] && rows[0].sales) : C.brandSales;
      const t = (k) => rows.reduce((s, r) => s + (typeof r[k] === 'number' ? r[k] : (r[k] || []).length), 0);
      sheet('Summary', `Day report · ${dLong(C.day)}`, ['Measure', 'Value', 'Compared with'], [
        ['Visits done / planned', t('done'), t('planned')], ['Calls seen / needed (day)', t('done'), t('needDay')], ['Calls month to date / needed', t('mtdCalls'), t('needMtd')],
        ['Orders ticked / customer visits', t('orders'), t('cust')], ['Prospects seen', t('pros'), ''], ['Follow-ups noted / next appointments booked', t('fu'), t('nextAppts')],
        ...(b ? [['Sales on the day / daily target', b.dayV == null ? 'Not in the extract yet' : b.dayV, b.daily], ['Sales month to date / expected', b.mtd == null ? '–' : b.mtd, b.expected], ['Month target', b.target, ''], ['Needed a working day for the rest of the month', b.perDay == null ? '–' : b.perDay, '']] : [])
      ], [48, 18, 18]);
      sheet('By user', `By user · ${dLong(C.day)}`, ['User', 'Role', 'Brands', 'Visits planned', 'Visits done', 'Calls needed', 'Calls MTD', 'Calls needed MTD', 'Checked in', 'Check-ins flagged', 'Check-ins missing', 'Orders', 'Strike rate', 'Strike rate MTD', 'Prospects seen', 'Prospects added', 'Visits with notes', 'Follow-ups', 'Next appts booked', 'Sales on day', 'Daily target', 'Sales MTD', 'Expected MTD', 'Month target', 'Needed a day'],
        rows.map((r) => { const s = r.sales || {}; return [r.name, r.kind === 'manager' ? 'Manager' : 'Rep', r.brands.join(', '), r.planned, r.done, r.needDay, r.mtdCalls, r.needMtd, r.checked, r.flagged.length, r.noCheck.length, r.orders, r.strike == null ? '' : r.strike, r.mtdStrike == null ? '' : r.mtdStrike, r.pros, r.prosAdded.length, r.notes, r.fu.length, r.nextAppts, s.dayV == null ? '' : s.dayV, s.daily == null ? '' : s.daily, s.mtd == null ? '' : s.mtd, s.expected == null ? '' : s.expected, s.target == null ? '' : s.target, s.perDay == null ? '' : s.perDay]; }),
        [26, 9, 24, 9, 9, 9, 9, 10, 9, 9, 9, 8, 9, 9, 9, 9, 9, 9, 9, 13, 13, 13, 13, 13, 13], {12: P0, 13: P0, 19: R0, 20: R0, 21: R0, 22: R0, 23: R0, 24: R0});
      const emails = new Set(rows.map((r) => r.email)), nameOf = new Map(rows.map((r) => [r.email, r.name]));
      const vs = D.R.visits.filter((v) => v.visit_date === C.day && emails.has(v.planned_by) && (!C.brand || v.brand === C.brand))
        .sort((a, b) => (nameOf.get(a.planned_by) || '').localeCompare(nameOf.get(b.planned_by) || '') || String(a.visited_at || '~').localeCompare(String(b.visited_at || '~')));
      sheet('Calls and notes', `Calls and notes · ${dLong(C.day)}`, ['User', 'Client', 'Prospect', 'Brand', 'Status', 'Time', 'Check-in', 'Tasks', 'Call notes', 'Follow-up', 'Next appointment'],
        vs.map((v) => { const c = C.ck.get(v.id), fu = C.fupOf.get(v.id) || []; return [nameOf.get(v.planned_by) || v.planned_name || '', (C.nm(v.brand, v.account) + stSuf(v)), isP(v.account) ? 'Yes' : '', v.brand || '', v.visited ? 'Done' : C.past ? 'Not done' : 'Open', hhmm(v.visited_at), c ? String(c.status).replace(/_/g, ' ') + (c.reason ? ': ' + c.reason : '') : v.visited && C.checkOn ? 'None' : '', (v.tasks || []).join(', '), txt(v.call_note), txt(v.follow_up), fu.map((f) => f.visit_date).join(', ')]; }),
        [22, 32, 9, 14, 9, 7, 16, 30, 60, 40, 14]);
      sheet('Suggestions', `Suggestions · ${dLong(C.day)}`, ['Priority', 'Area', 'Who', 'Suggestion'],
        sug.map((x) => [{bad: 'Act now', warn: 'Check', info: 'Info', good: 'Going well'}[x.sev], {visits: 'Visits & check-ins', sales: 'Sales vs target', follow: 'Follow-ups & notes', calls: 'Calls & strike rate'}[x.type], x.who, x.text]), [11, 20, 24, 100]);
      if (edu.length) sheet('Educators', `Educators · ${dLong(C.day)}`, ['Educator', 'Brands', 'Hours confirmed', 'Hours needed', 'Bookings', 'Completed', 'Checked in', 'Waiting to confirm', 'Tickets sold', 'Ticket target', 'Orders'],
        edu.map((e) => [e.name, e.brands.join(', '), e.hours, e.needH, e.bookings.length, e.done, e.checked, e.tentative, e.sold, e.tix, e.orders]), [24, 26, 10, 10, 9, 9, 9, 10, 9, 9, 8]);
      const safe = (s) => String(s).replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim();
      const name = `Twincare day report ${C.day}${C.brand ? ' ' + safe(C.brand) : ''}${D.user ? ' ' + safe(who) : ''}.xlsx`;
      X.writeFile(wb, name);
    } catch (e) { alert('The Excel file could not be built: ' + (e.message || e)); }
    finally { btn.disabled = false; }
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.id = 'dr-css';
  css.textContent = [
    '.dr-f{display:flex;flex-wrap:wrap;align-items:flex-end;gap:.5rem .8rem}.dr-f .dr-sp{flex:1}.dr-quick{display:inline-flex;gap:.4rem;flex-wrap:wrap}',
    '#dr-day{font-size:16px;min-height:40px}#dr-user{font-size:16px;min-height:40px;max-width:20rem}.dr-f .btn{min-height:40px}',
    '.dr-status{margin:.3rem 0 .6rem}.kpis .kv small{font-size:.55em;font-weight:400;color:#4A4A4A}',
    '.dr-sug{border-top:4px solid var(--red,#F9423A)}.dr-sgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(18rem,1fr));gap:.6rem 1.2rem}',
    '.dr-sg h3{margin:.2rem 0 .35rem;font-size:.78rem;text-transform:uppercase;letter-spacing:.05em}.dr-sg h3 span{font-weight:400;text-transform:none;letter-spacing:0;color:#4A4A4A;margin-left:.3rem}',
    '.dr-sg ul{list-style:none;margin:0;padding:0}.dr-sg li{display:flex;gap:.5rem;align-items:flex-start;padding:.4rem 0;border-bottom:1px solid var(--line,#E5E5E5);font-size:.86rem;line-height:1.35}',
    '.dr-sg li i{flex:none;width:1.3rem;height:1.3rem;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-style:normal;font-size:.7rem;font-weight:700;margin-top:.05rem}',
    '.dr-bad i{background:var(--red,#F9423A);color:#fff}.dr-warn i{background:#000;color:#fff}.dr-info i{background:#E5E5E5;color:#000}.dr-good i{background:#1f5c2e;color:#fff}',
    '.dr-sg .lnk{background:none;border:0;color:#000;text-decoration:underline;cursor:pointer;font:inherit;font-size:.82rem;padding:.35rem 0;min-height:36px}',
    'table.t.dr-ut td{vertical-align:top}table.t.dr-ut tr.click{cursor:pointer}',
    '.dr-show{margin:.2rem 0 .5rem}.dr-calls{display:grid;grid-template-columns:repeat(auto-fill,minmax(20rem,1fr));gap:.6rem}',
    '.dr-call{border:1px solid var(--line,#E5E5E5);border-left:4px solid #000;border-radius:4px;padding:.55rem .7rem;background:#fff}.dr-call.open{border-left-color:var(--red,#F9423A)}',
    '.dr-call header{display:flex;flex-wrap:wrap;gap:.2rem .5rem;align-items:baseline}.dr-call header b{font-size:.92rem}.dr-meta{font-size:.75rem;color:#4A4A4A}.dr-st{margin-left:auto;font-size:.75rem;font-weight:700;white-space:nowrap}',
    '.dr-call.open .dr-st{color:#a1150e}.dr-tags{display:flex;flex-wrap:wrap;gap:.25rem;margin:.35rem 0 .1rem}',
    '.dr-tag{display:inline-block;font-size:.68rem;padding:.12rem .45rem;border-radius:2px;background:#F0EEE9;color:#000;white-space:nowrap}.dr-tag.ok{background:#e6f0e8;color:#1f5c2e}.dr-tag.bad{background:#fde3e1;color:#a1150e}',
    '.dr-tag.task{background:#000;color:#fff}.dr-tag.pros{background:var(--red,#F9423A);color:#fff;font-weight:700;letter-spacing:.04em}',
    '.dr-note{margin:.35rem 0 0;font-size:.84rem;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}.dr-note span{display:block;font-size:.62rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#4A4A4A}',
    '.dr-note.none{color:#a1150e;font-size:.78rem}.dr-note em{font-style:normal;font-size:.78rem;color:#4A4A4A}.dr-note em.neg{color:#a1150e}',
    '.dr-edu{border-top:1px solid var(--line,#E5E5E5);padding:.5rem 0}.dr-edu h3{margin:.1rem 0 .3rem;font-size:.95rem}.dr-edk{display:flex;flex-wrap:wrap;gap:.3rem 1rem;font-size:.84rem;margin:0 0 .3rem}',
    '.dr-edu ul{margin:0;padding-left:1.1rem;font-size:.84rem}.dr-edu li{margin:.25rem 0}',
    '@media (max-width:700px){.dr-f>label{flex:1 1 100%}.dr-f select,.dr-f input{width:100%;max-width:none}.dr-f .dr-sp{display:none}.dr-f .btn{flex:1 1 auto}.dr-calls{grid-template-columns:1fr}',
    '  .dr-ut thead{display:none}table.t.dr-ut,.dr-ut tbody{display:block;width:100%}.dr-ut tr{display:flex;flex-wrap:wrap;gap:.3rem .9rem;padding:.6rem .3rem;border-bottom:1px solid var(--line,#E5E5E5)}',
    '  table.t.dr-ut td{display:block;border:0;padding:0;text-align:left;min-width:0;position:static;background:none;box-shadow:none}table.t.dr-ut td.l{flex-basis:100%}',
    '  table.t.dr-ut td[data-k]{font-size:.8rem}table.t.dr-ut td[data-k]::before{content:attr(data-k);display:block;font-size:.6rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#4A4A4A}}'
  ].join('\n');
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      try {
        injectTab();
        const {S} = A();
        if (D.open && S.tab === 'dayreport' && !S.client) {
          const main = document.getElementById('main');
          if (main && !document.getElementById('dr-root')) { mark(); if (D.R && D.R.day === D.day && !D.loading) paint(main); else refresh(main); }
        }
      } catch (e) { console.warn('Day report:', e); }
    }, 60);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCDayReport = {open: openTab, load, compute, suggestions};
})();
