/* Twincare Sales Dashboard: Focus doors, a planner for managers.
   A manager is a selectable planner (managers see themselves; admins can pick any manager). For each of the planner's
   brands it lists the focus doors, ranked on the last full financial year's purchases (previous FY, March to February):
   - Top 20: the 20 biggest doors on previous FY purchases;
   - In decline: doors in the top 40 still buying this FY but below the same period last year (FY to date vs last year);
   - Zero purchases: the 20 doors with the biggest deficit, i.e. the highest previous FY purchases among all of the brand's
     doors with nothing (net) bought this FY; closed accounts ("CLOSED" in the client name) are left out.
   A door can be on more than one list. The manager books their own visits on these doors (working days only; weekends,
   SA public holidays and declared holidays blocked; Monday and Friday allowed but shaded as admin days), and the same
   call report (callreport.js) opens from a visit. The rep keeps the account, but the manager's visits stay on the manager's
   own call cycle (below): reps don't see them and they never count in rep figures (database rule + visits.js); managers
   see the rep's visits here.
   Manager scorecard: brand month target vs achievement and brand annual target vs achievement for the planner's brands
   (TCTargets: manual brand target or last year's same month x (1 + growth)); strike rate = the manager's customer visits
   ticked "Placed order" / customer visits completed; calls = the manager's completed visits to yesterday vs needed:
   8 a day Tuesday to Thursday (Monday and Friday are admin days), SA public holidays excluded, each brand counted once.
   Planning on each door, next to its name, like the rep Planning page: the month's turnover goal for the brand (shared with
   the rep: one goal per client, brand and month in client_brand_goals; doors with a colour (C) account get Main and Colour
   boxes in client_account_goals and the brand goal is their sum), plan notes (client_notes, kind Plan, for the brand and
   month, each tagged with its author) and visit dates. Goals and notes save straight away.
   Admins can plan on any manager's Focus doors: goals and notes (as themselves) and visits booked for that manager
   (planned_by = the manager, booked_by = the admin; database rule "add visits"). A visit not yet visited can be moved
   with ↻ Change date: a typed reason is required and logged (visit_reschedules, shown in the 6pm email), the first date
   is kept as the original so the visit shows as Rescheduled.
   (labelCycle below labelled manager visits on the Call cycle; those visits no longer show there, so it now has nothing to label.)
   Uses window.TCApp, TCTargets, TCPlan, TCPlan2, TCVisits. focusDoors() and required() are pure and run in Node for testing. */
(function (root) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const MGR_PER_DAY = {2: 8, 3: 8, 4: 8}; // Tuesday..Thursday; Monday and Friday are admin days
  const CLS = ['A', 'B', 'C', 'NA'];

  // focus doors for one brand from the client lines: one entry per account, ranked on previous FY purchases
  function focusDoors(rows, brand) {
    const m = new Map();
    for (const r of rows) {
      if (r.brand !== brand) continue;
      let d = m.get(r.account);
      if (!d) { d = {account: r.account, client: r.client, brand, reps: new Set(), cls: 'NA', pfy: 0, cy: 0, py: 0}; m.set(r.account, d); }
      if (r.rep) d.reps.add(r.rep);
      d.pfy += Number(r.prev_fy) || 0; d.cy += Number(r.cy) || 0; d.py += Number(r.py) || 0;
      const c = CLS.includes(r.class) ? r.class : 'NA';
      if (CLS.indexOf(c) < CLS.indexOf(d.cls)) d.cls = c;
    }
    const ranked = [...m.values()].filter((d) => d.pfy > 0)
      .sort((a, b) => b.pfy - a.pfy || String(a.client).localeCompare(String(b.client)));
    // zero purchases: the 20 biggest previous-FY doors of the whole brand with nothing bought this FY (closed accounts left out)
    const zeroSet = new Set(ranked.filter((d) => d.cy <= 0 && !/\bCLOSED\b/i.test(String(d.client))).slice(0, 20).map((d) => d.account));
    const out = [];
    ranked.forEach((d, i) => {
      const rank = i + 1, in40 = rank <= 40;
      const top = rank <= 20, zero = zeroSet.has(d.account), decl = in40 && d.cy > 0 && d.cy < d.py;
      if (!top && !zero && !decl) return;
      const named = [...d.reps].filter((x) => x !== 'No rep').sort();
      out.push({...d, rank, top, decl, zero, repList: named.join(', ') || 'No rep', growth: d.py > 0 ? (d.cy - d.py) / d.py : null});
    });
    return out;
  }
  // calls a manager needs in a month from day 1 to upTo (inclusive); isHoliday(s) -> true for public holidays
  function required(month, upTo, isHoliday) {
    const [y, m] = month.split('-').map(Number), last = new Date(y, m, 0).getDate();
    let n = 0;
    for (let d = 1; d <= last; d++) {
      const s = `${month}-${pad(d)}`; if (s > upTo) break;
      const dw = new Date(y, m - 1, d).getDay();
      if (MGR_PER_DAY[dw] && !(isHoliday && isHoliday(s))) n += MGR_PER_DAY[dw];
    }
    return n;
  }
  // rep filter for call-cycle planning: a door belongs to every named rep on its lines (multi-rep accounts show under
  // each rep); doors with no named rep go under NO_REP. Ranks stay brand-wide, the filter only narrows what is shown.
  const NO_REP = '__norep';
  const namedReps = (d) => [...d.reps].filter((x) => x && x !== 'No rep');
  function matchRep(d, rep) {
    if (!rep) return true;
    const named = namedReps(d);
    return rep === NO_REP ? !named.length : named.includes(rep);
  }
  // [{rep, n}] for the given doors, sorted by name; NO_REP last when any door has no named rep
  function repOptions(doors) {
    const m = new Map(); let none = 0;
    for (const d of doors) { const named = namedReps(d); if (!named.length) none++; for (const r of named) m.set(r, (m.get(r) || 0) + 1); }
    const out = [...m.entries()].map(([rep, n]) => ({rep, n})).sort((a, b) => String(a.rep).localeCompare(String(b.rep)));
    if (none) out.push({rep: NO_REP, n: none});
    return out;
  }
  const api = {focusDoors, required, MGR_PER_DAY, matchRep, repOptions, NO_REP};
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TCFocus = api;

  // ---------------------------------------------------------------- browser only ----------------------------------------
  const A = () => window.TCApp;
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return iso(d); };
  const dOf = (s) => new Date(s + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const longD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const isP = (acc) => /^PRSP-\d+$/.test(String(acc || ''));
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  const blocked = (s) => (window.TCVisits ? window.TCVisits.blocked(s) : ([0, 6].includes(dOf(s).getDay()) ? 'Weekend' : holiday(s) ? 'Public holiday' : null));
  const adminDay = (s) => [1, 5].includes(dOf(s).getDay());
  const status = (v) => (window.TCVisits ? window.TCVisits.status(v) : v.visited ? 'done' : v.visit_date < today() ? 'missed' : v.original_date ? 'resched' : 'plan');
  const LABEL = {done: 'Visited', missed: 'Missed', resched: 'Rescheduled', plan: 'Planned'};
  const ICON = {done: '✓', missed: '!', resched: '↻', plan: '○'};
  const pctTxt = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  const canUse = () => { const S = A().S; return !!(S && S.me && ['admin', 'executive', 'manager'].includes(S.me.role)); };

  // brand colours: the same fixed colour per brand as the Call cycle (settings.brand_colours, else a stable fallback)
  const FALLBACK = ['#1D4E89', '#2E7D32', '#6A1B9A', '#00695C', '#AD1457', '#8A6100', '#283593', '#A84300', '#37474F', '#880E4F'];
  function brandColour(b) {
    if (!b) return '#6B6B6B';
    let map = {}; try { map = JSON.parse((A().S.settings && A().S.settings.brand_colours) || '{}') || {}; } catch (e) { map = {}; }
    if (map[b]) return map[b];
    let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return FALLBACK[h % FALLBACK.length];
  }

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

  // ---------- state and data ----------
  const F = {mgr: null, mgrName: '', brand: '', list: 'all', rep: '', month: null, q: '', open: false, anchor: null, flash: null};
  let planners = null; const brandCache = new Map(); let vc = {key: '', list: []};
  const me = () => A().S.me;
  const isSelf = () => F.mgr === me().email;
  const canPlan = () => isSelf() || me().role === 'admin'; // admins plan on any manager's doors
  async function loadPlanners() {
    if (planners) return planners;
    const self = {email: me().email, name: me().full_name || me().email};
    if (me().role !== 'admin') return (planners = [self]);
    const {data, error} = await A().sb.from('app_users').select('email,full_name,role,active').eq('role', 'manager').order('full_name');
    if (error) throw error;
    planners = [self, ...(data || []).filter((u) => u.active !== false && u.email !== self.email).map((u) => ({email: u.email, name: u.full_name || u.email}))];
    return planners;
  }
  const visibleBrands = () => [...new Set(A().S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
  async function brandsOf(email) {
    if (email === me().email) return visibleBrands();
    if (brandCache.has(email)) return brandCache.get(email);
    const {data, error} = await A().sb.from('user_brands').select('brand').eq('email', email);
    if (error) throw error;
    const vis = new Set(visibleBrands()), list = [...new Set((data || []).map((x) => x.brand))].filter((b) => vis.has(b)).sort((a, b) => a.localeCompare(b));
    brandCache.set(email, list);
    return list;
  }
  async function loadVisits(month) {
    if (vc.key === month) return vc.list;
    const list = await pageAll(() => A().sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id'));
    vc = {key: month, list};
    return list;
  }
  // goals, account (main/colour) goals, plan notes and colour accounts for one brand and month
  let pc = {key: '', goals: new Map(), parts: new Map(), notes: [], colour: new Set()};
  async function loadPlan(month, brand) {
    const key = month + '|' + brand;
    if (pc.key === key) return pc;
    const sb = A().sb;
    const [g, p, n, c] = await Promise.all([
      pageAll(() => sb.from('client_brand_goals').select('account,goal,updated_by,updated_at').eq('month', month).eq('brand', brand).order('account')),
      pageAll(() => sb.from('client_account_goals').select('account,part,goal').eq('month', month).eq('brand', brand).order('account').order('part')),
      pageAll(() => sb.from('client_notes').select('id,account,body,author_email,author_name,created_at').eq('month', month).eq('brand', brand).eq('kind', 'Plan').order('created_at').order('id')),
      pageAll(() => sb.from('account_split').select('account').eq('brand', brand).eq('kind', 'colour').order('account'))]);
    pc = {key, goals: new Map(g.map((x) => [x.account, x])), parts: new Map(p.map((x) => [x.account + '|' + x.part, Number(x.goal)])), notes: n, colour: new Set(c.map((x) => x.account))};
    return pc;
  }
  const num = (v) => { const raw = String(v == null ? '' : v).replace(/[\sR,]/gi, ''); if (raw === '') return null; const x = Number(raw); return isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : NaN; };
  async function saveGoal(acc, brand, month, val) {
    const {sb} = A();
    if (val == null) { const {error} = await sb.from('client_brand_goals').delete().match({account: acc, month, brand}); if (error) throw error; pc.goals.delete(acc); return; }
    const row = {account: acc, month, brand, goal: val, updated_by: me().email, updated_at: new Date().toISOString()};
    const {error} = await sb.from('client_brand_goals').upsert(row); if (error) throw error;
    pc.goals.set(acc, row);
  }
  async function savePart(acc, brand, month, part, val) {
    const {sb} = A(), k = {account: acc, month, brand, part};
    if (val == null) { const {error} = await sb.from('client_account_goals').delete().match(k); if (error) throw error; pc.parts.delete(acc + '|' + part); return; }
    const {error} = await sb.from('client_account_goals').upsert({...k, goal: val, updated_by: me().email, updated_at: new Date().toISOString()}); if (error) throw error;
    pc.parts.set(acc + '|' + part, val);
  }
  async function addNote(acc, brand, month, body) {
    const {data, error} = await A().sb.from('client_notes').insert({account: acc, month, brand, kind: 'Plan', body, author_email: me().email, author_name: me().full_name || null}).select('id,account,body,author_email,author_name,created_at').single();
    if (error) throw error;
    pc.notes.push(data);
  }
  async function delNote(id) {
    const {error} = await A().sb.from('client_notes').delete().eq('id', id); if (error) throw error;
    pc.notes = pc.notes.filter((x) => x.id !== id);
  }
  const friendly = (err) => (/client_visits_unique|duplicate key/i.test(err.message) ? 'That door already has a visit for that brand on that date.' : /weekday/i.test(err.message) ? 'Visits can only be on working days.' : err.message);
  async function addVisit(acc, brand, day) {
    const {S, sb} = A();
    const row = isSelf() ? {account: acc, brand, visit_date: day, planned_by: S.me.email, planned_name: S.me.full_name || null}
      : {account: acc, brand, visit_date: day, planned_by: F.mgr, planned_name: F.mgrName || null, booked_by: S.me.email};
    const {data, error} = await sb.from('client_visits').insert(row).select().single();
    if (error) throw new Error(friendly(error));
    if (vc.key === data.month) vc.list.push(data);
  }
  // change a visit's date: the first planned date stays as the original (moving back to it clears the reschedule)
  async function moveVisit(v, day, reason) {
    const orig = v.original_date || v.visit_date, back = day === orig;
    const patch = {visit_date: day, original_date: back ? null : orig, rescheduled_at: back ? null : new Date().toISOString(), rescheduled_by: back ? null : me().email,
      reschedule_count: back ? 0 : (v.reschedule_count || 0) + 1, reschedule_reason: reason};
    const {data, error} = await A().sb.from('client_visits').update(patch).eq('id', v.id).select().single();
    if (error) throw new Error(/reason_required/.test(error.message) ? 'Please give a reason for moving this visit.' : friendly(error));
    Object.assign(v, data);
    if (data.month !== vc.key) vc.list = vc.list.filter((x) => x.id !== v.id);
  }
  async function removeVisit(id) {
    const {error} = await A().sb.from('client_visits').delete().eq('id', id);
    if (error) throw new Error(friendly(error));
    vc.list = vc.list.filter((v) => v.id !== id);
  }

  // ---------- pieces ----------
  function planCell(d, own, plan, self) {
    const {esc, rand} = A(), acc = d.account, g = plan.goals.get(acc), col = plan.colour.has(acc);
    const pm = plan.parts.get(acc + '|main'), pcl = plan.parts.get(acc + '|colour'), split = pm != null || pcl != null;
    const val = (v) => (v == null ? '' : String(v));
    const by = g && g.updated_by ? `<small class="fd-gs">set by ${esc(g.updated_by === me().email ? 'you' : g.updated_by)}</small>` : '';
    let goal;
    if (!self) goal = `<div class="fd-goal"><span class="fd-gl">Goal</span><b>${g ? rand(g.goal) : '–'}</b>${by}</div>`;
    else if (col) goal = `<div class="fd-goal fd-cs"><span class="fd-gl">Goal</span><label>Main <input type="text" inputmode="decimal" class="fd-g" data-part="main" value="${esc(val(pm))}" placeholder="–" aria-label="Main account goal"></label><label>Colour <input type="text" inputmode="decimal" class="fd-g" data-part="colour" value="${esc(val(pcl))}" placeholder="–" aria-label="Colour account goal"></label><span class="fd-gt">= ${g ? rand(g.goal) : '–'}</span>${!split && g ? '<small class="cs-ns">Not split: enter Main and Colour</small>' : ''}${by}<small class="fd-ok" aria-live="polite"></small></div>`;
    else goal = `<div class="fd-goal"><label><span class="fd-gl">Goal</span><input type="text" inputmode="decimal" class="fd-g" value="${esc(val(g && g.goal))}" placeholder="R –" aria-label="Turnover goal for ${esc(d.client)}"></label>${by}<small class="fd-ok" aria-live="polite"></small></div>`;
    const notes = plan.notes.filter((x) => x.account === acc);
    const nl = notes.map((x) => `<li><b>${esc(x.author_email === me().email ? 'You' : x.author_name || x.author_email)}:</b> ${esc(x.body)}${self && x.author_email === me().email ? ` <button type="button" class="fd-nx" data-fnx="${x.id}" title="Delete this note" aria-label="Delete note">×</button>` : ''}</li>`).join('');
    const add = self ? `<div class="fd-nadd"><textarea class="fd-nt" rows="1" maxlength="4000" placeholder="Add a plan note" aria-label="Plan note for ${esc(d.client)}"></textarea><button type="button" class="btn" data-fnote="1">Add</button></div>` : '';
    const dates = `<div class="vchips">${own.map((v) => chip(v)).join('')}${self ? `<button type="button" class="vadd" data-fbook="${esc(acc)}" data-fname="${esc(d.client)}">📅 ${own.length ? 'Dates' : 'Book'} ▾</button>` : own.length ? '' : '<span class="sub">No visits</span>'}</div>`;
    return `<div class="fd-plan" data-facc="${esc(acc)}">${goal}${dates}${nl ? `<ul class="fd-nl">${nl}</ul>` : ''}${add}</div>`;
  }
  function chip(v, label) {
    const {esc} = A(), st = status(v), mineV = canPlan() && v.planned_by === F.mgr && !v.visited, del = mineV && v.visit_date >= today();
    const tip = `${v.brand ? v.brand + ' · ' : ''}${longD(v.visit_date)}: ${LABEL[st]}${v.original_date ? ` (moved from ${short(v.original_date)})` : ''} · click for the call report`;
    return `<span class="vchip vb v-${st}" style="--bc:${brandColour(v.brand)}"><button type="button" class="vtick" data-vid="${v.id}" title="${esc(tip)}"><i class="vst vst-${st}" aria-hidden="true">${ICON[st]}</i>${esc(label || short(v.visit_date))}</button>${mineV ? `<button type="button" class="fd-cbtn" data-fmv="${v.id}" title="Change date" aria-label="Change date of ${esc(short(v.visit_date))}">↻</button>` : ''}${del ? `<button type="button" class="fd-cbtn" data-fdel="${v.id}" title="Remove this visit" aria-label="Remove ${esc(short(v.visit_date))}">×</button>` : ''}</span>`;
  }
  function pie(achieved, target, label) {
    const {esc} = A(), f = target > 0 ? Math.max(0, achieved) / target : null, R = 52, C = 60;
    let svg = `<svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="${esc(label)}: ${f == null ? 'no target' : Math.round(f * 100) + '% achieved'}">`;
    if (f == null) svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#EFEFEF" stroke="#bbb"/>`;
    else if (f >= 0.9999) svg += `<circle class="sc-sl" cx="${C}" cy="${C}" r="${R}" fill="#000"/>`;
    else if (f <= 0) svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#E5E5E5"/>`;
    else {
      const a0 = -Math.PI / 2, a1 = a0 + f * 2 * Math.PI, pt = (a) => `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`;
      svg += `<circle cx="${C}" cy="${C}" r="${R}" fill="#E5E5E5"/><path class="sc-sl" d="M ${C} ${C} L ${pt(a0)} A ${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${pt(a1)} Z" fill="#000" stroke="#fff" stroke-width="1.5"/>`;
    }
    return svg + '</svg>';
  }
  const meter = (v) => `<div class="sc-meter"><i style="width:${(v == null ? 0 : Math.min(100, v * 100)).toFixed(1)}%"></i></div>`;

  // ---------- manager scorecard ----------
  function scoreFigures(brands, month, mine) {
    const {S, fyMonths, months, r2, TG} = A(), T = window.TCTargets;
    const bset = new Set(brands), mo = Number(month.slice(5));
    const idx = fyMonths().findIndex((x) => x.key === month), inData = idx >= 0 && idx < months();
    let mTarget = 0, manual = 0;
    for (const b of brands) { const t = T.brandTarget(b, month); mTarget += t.value || 0; if (t.manual) manual++; }
    let mActual = 0;
    if (inData) for (const x of S.monthly) if (x.month_no === mo && bset.has(x.brand)) mActual += Number(x.cy) || 0;
    const lines = S.rows.filter((r) => bset.has(r.brand));
    const yTarget = r2(lines.reduce((s, r) => s + (Number(r.target) || 0), 0) + T.fyAdjust(lines)), yActual = r2(lines.reduce((s, r) => s + (Number(r.cy) || 0), 0));
    const done = mine.filter((v) => v.visited), cust = done.filter((v) => !isP(v.account)), orders = cust.filter((v) => (v.tasks || []).includes('Placed order'));
    const y = yesterday(), t = today();
    const days = window.TCPlan2 ? window.TCPlan2.monthDays(month) : {tot: 0, done: 0, left: 0};
    const remain = Math.max(0, mTarget - (inData ? mActual : 0));
    return {mTarget: r2(mTarget), manual, n: brands.length, mActual: inData ? r2(mActual) : null, yTarget, yActual, tg: TG(), days,
      daily: days.left ? r2(remain / days.left) : null, done: cust.length, orders: orders.length, strike: cust.length ? orders.length / cust.length : null,
      callsMtd: done.filter((v) => v.visit_date <= y).length, callsToday: done.filter((v) => v.visit_date === t).length,
      req: required(month, y, holiday), reqMonth: required(month, '9999-12-31', holiday), planned: mine.length};
  }
  function scoreHtml(x, month, who, brandTxt) {
    const {esc, rand, ymLabel, L} = A();
    const mPct = x.mTarget > 0 && x.mActual != null ? x.mActual / x.mTarget : null, yPct = x.yTarget > 0 ? x.yActual / x.yTarget : null;
    const mPace = x.days.tot ? x.days.done / x.days.tot : null, callPct = x.req ? x.callsMtd / x.req : null;
    const behind = (v, p) => v != null && p != null && v < p;
    return `<section class="card sc-card" id="fd-score"><h2>Manager scorecard · ${esc(who)}</h2><p class="note">Targets are the brand targets for ${esc(brandTxt)}. Calls and strike rate are ${esc(who)}’s own visits.</p><div class="sc-grid">
      <div class="sc-tile"><h3>Brand month target · ${esc(ymLabel(month))}</h3><div class="sc-pie">${pie(x.mActual || 0, x.mTarget, 'Brand month target')}
        <div><div class="sc-big ${behind(mPct, mPace) ? 'neg' : ''}">${x.mTarget > 0 ? (x.mActual == null ? '–' : pctTxt(mPct)) : 'No target'}</div>
        <div class="sc-l">${x.mActual == null ? 'Not in the latest extract yet' : `${rand(x.mActual)} of ${rand(x.mTarget)}`}</div>
        <div class="sc-s">${x.mTarget > 0 ? (x.manual && x.manual < x.n ? 'Part manual, part calculated' : x.manual ? 'Manual brand target' : 'Calculated brand target') : ''}${mPace != null && x.mActual != null ? ` · ${pctTxt(mPace)} of working days gone` : ''}${x.daily != null && x.mActual != null && x.mActual < x.mTarget ? `<br>Needs ${rand(x.daily)} a working day` : x.mActual != null && x.mTarget > 0 && x.mActual >= x.mTarget ? '<br><b>Target reached</b>' : ''}</div></div></div></div>
      <div class="sc-tile"><h3>Brand annual target · ${esc(L().fy)}</h3><div class="sc-pie">${pie(x.yActual, x.yTarget, 'Brand annual target')}
        <div><div class="sc-big ${behind(yPct, x.tg) ? 'neg' : ''}">${x.yTarget > 0 ? pctTxt(yPct) : 'No target'}</div>
        <div class="sc-l">${rand(x.yActual)} of ${rand(x.yTarget)}</div><div class="sc-s">${pctTxt(x.tg)} of the year gone</div></div></div></div>
      <div class="sc-tile"><h3>Strike rate · month</h3><div class="sc-big">${pctTxt(x.strike)}</div>${meter(x.strike)}
        <div class="sc-l">${x.orders} order${x.orders === 1 ? '' : 's'} from ${x.done} completed visit${x.done === 1 ? '' : 's'}</div><div class="sc-s">Orders = visits ticked “Placed order” in the call report; prospect visits count as calls, not here</div></div>
      <div class="sc-tile"><h3>Calls · seen vs needed · MTD</h3><div class="sc-two"><div><span class="sc-k">Seen</span><span class="sc-big ${x.req && x.callsMtd < x.req ? 'neg' : ''}">${x.callsMtd}</span></div><div><span class="sc-k">Needed</span><span class="sc-big">${x.req}</span></div></div>${meter(callPct)}
        <div class="sc-l">${x.req ? (x.callsMtd >= x.req ? `<b>${x.callsMtd - x.req} ahead</b>` : `<b class="neg">${x.req - x.callsMtd} short</b>`) + ' to yesterday' : 'Nothing needed yet this month'}${x.callsToday ? ` · +${x.callsToday} seen today` : ''}</div>
        <div class="sc-s">Managers: 8 calls a day Tuesday to Thursday; Monday and Friday are admin days; public holidays excluded. Full month: ${x.reqMonth} calls (${x.planned} visits planned).</div></div>
    </div></section>`;
  }

  // ---------- booking calendar (one door, one brand) ----------
  let pop = null;
  const closeCal = () => { if (pop) { pop.remove(); pop = null; } };
  function openCal(btn, acc, brand, client, onChange) {
    if (pop && pop.dataset.key === acc + '|' + brand) { closeCal(); return; }
    closeCal();
    const {esc} = A();
    let view = F.month;
    pop = document.createElement('div'); pop.className = 'cal vcal fd-cal'; pop.dataset.key = acc + '|' + brand;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', `Visit dates for ${client}, ${brand}`);
    document.body.appendChild(pop);
    const paint = (note) => {
      const [y, m] = view.split('-').map(Number), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
      const mine = new Map(vc.list.filter((v) => v.account === acc && v.brand === brand && v.planned_by === F.mgr).map((v) => [v.visit_date, v]));
      const others = new Map(vc.list.filter((v) => v.account === acc && v.brand === brand && v.planned_by !== F.mgr).map((v) => [v.visit_date, v.planned_name || v.planned_by]));
      let cells = ''; for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
      for (let d = 1; d <= days; d++) {
        const s = `${view}-${pad(d)}`, why = blocked(s), v = mine.get(s), past = s < today();
        const tip = why ? `${why}: no visits` : v ? (v.visited ? 'Visited' : past ? 'Planned (past): open it on the Call cycle' : 'Planned: click to remove') : past ? 'Past date' : (others.has(s) ? `Also booked by ${others.get(s)}. ` : '') + (adminDay(s) ? 'Admin day, still bookable. ' : '') + 'Click to book';
        const cls = ['cal-day', v ? 'sel' : '', v && v.visited ? 'vdone' : '', others.has(s) ? 'voth' : '', adminDay(s) && !why ? 'fd-adm' : '', s === today() ? 'vtoday' : ''].filter(Boolean).join(' ');
        cells += `<button type="button" class="${cls}" data-fday="${s}" ${why || (past && !v) || (v && (v.visited || past)) ? 'disabled' : ''} title="${esc(tip)}" aria-label="${d} ${MON[m - 1]}${why ? ', ' + why : v ? ', booked' : ''}"${v ? ' aria-pressed="true"' : ''}>${d}</button>`;
      }
      pop.innerHTML = `<div class="vcal-head"><b>${esc(MON[m - 1])} ${y}</b><span class="vcal-cl">${esc(client)} · ${esc(brand)}</span></div>
        <div class="cal-grid">${DOW.map((x) => `<span class="cal-dow">${x}</span>`).join('')}${cells}</div>
        <p class="cal-foot">${note ? `<b>${esc(note)}</b><br>` : ''}${isSelf() ? '' : `Booking for ${esc(F.mgrName || F.mgr)} (recorded as booked by you). `}Tap a working day to book the visit; tap it again to remove it. Monday and Friday are shaded as admin days but can be booked. Weekends and SA public holidays are blocked. Saves straight away.</p>
        <div class="vcal-foot"><span>${mine.size} date${mine.size === 1 ? '' : 's'} booked</span><button type="button" class="btn" data-fclose>Done</button></div>`;
      pop.querySelectorAll('[data-fday]').forEach((b) => b.onclick = async (e) => {
        e.stopPropagation(); b.disabled = true;
        const s = b.dataset.fday, v = mine.get(s);
        try { if (v) await removeVisit(v.id); else await addVisit(acc, brand, s); paint(); onChange(); }
        catch (err) { paint('Not saved: ' + err.message); }
      });
      // the list refreshes after a booking, which replaces the 📅 button: find the new one so the calendar stays beside its door
      if (!btn.isConnected) { const nb = document.querySelector(`#fd-root [data-fbook="${CSS.escape(acc)}"]`); if (nb) btn = nb; }
      pop.querySelector('[data-fclose]').onclick = (e) => { e.stopPropagation(); closeCal(); if (btn.isConnected) btn.focus(); };
      const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      pop.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px'; pop.style.top = top + 'px';
    };
    pop.addEventListener('click', (e) => e.stopPropagation());
    paint();
  }
  // ↻ Change date: pick a new working day (any month), then type the reason
  function openMove(btn, v, onDone) {
    if (pop && pop.dataset.key === 'mv' + v.id) { closeCal(); return; }
    closeCal();
    const {esc} = A(), client = (A().S.rows.find((r) => r.account === v.account) || {}).client || v.account;
    let view = v.visit_date.slice(0, 7), pick = null, draft = '';
    pop = document.createElement('div'); pop.className = 'cal vcal fd-cal'; pop.dataset.key = 'mv' + v.id;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', `Change the date of the visit to ${client}`);
    document.body.appendChild(pop);
    const shift = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
    const place = () => {
      const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      pop.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px'; pop.style.top = top + 'px';
    };
    const head = `<div class="vcal-head"><b>Change ${esc(short(v.visit_date))}${v.original_date ? ` (originally ${esc(short(v.original_date))})` : ''} to…</b><span class="vcal-cl">${esc(client)} · ${esc(v.brand || '')}</span></div>`;
    const paint = (note) => {
      if (pick) {
        pop.innerHTML = `${head}<p class="cal-foot">New date: <b>${esc(longD(pick))}</b>${pick === v.original_date ? ' (back to the original date)' : ''}</p>
          <label class="fd-rs">Reason for the change <span>required; shown in the 6pm email</span><textarea id="fd-rsn" rows="2" maxlength="500" placeholder="e.g. Salon owner asked to move to Thursday">${esc(draft)}</textarea></label>
          <p class="cal-foot fd-err" aria-live="polite">${note ? esc(note) : ''}</p>
          <div class="vcal-foot"><button type="button" class="btn ghost" data-fmback>Back</button><button type="button" class="btn red" data-fmsave>Save new date</button></div>`;
        pop.querySelector('[data-fmback]').onclick = (e) => { e.stopPropagation(); pick = null; paint(); };
        pop.querySelector('[data-fmsave]').onclick = async (e) => {
          e.stopPropagation();
          draft = pop.querySelector('#fd-rsn').value; const reason = draft.trim();
          if (reason.length < 3) { paint('Type a reason (at least 3 characters).'); return; }
          e.target.disabled = true;
          const from = v.visit_date;
          try { await moveVisit(v, pick, reason); closeCal(); onDone(`Moved ${short(from)} to ${short(v.visit_date)}.`); }
          catch (err) { paint('Not saved: ' + err.message); }
        };
        const ta = pop.querySelector('#fd-rsn'); if (ta) ta.focus();
        return place();
      }
      const [y, m] = view.split('-').map(Number), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
      let cells = ''; for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
      for (let d = 1; d <= days; d++) {
        const s = `${view}-${pad(d)}`, why = blocked(s), cur = s === v.visit_date, org = s === v.original_date, past = s < today();
        const off = why || cur || past;
        const tip = why ? `${why}: no visits` : cur ? 'Current date' : past ? 'Past date' : org ? 'Original date: picking it undoes the reschedule' : (adminDay(s) ? 'Admin day, still bookable. ' : '') + 'Move the visit here';
        cells += `<button type="button" class="cal-day${cur ? ' sel' : ''}${org ? ' vorig' : ''}${adminDay(s) && !why ? ' fd-adm' : ''}${s === today() ? ' vtoday' : ''}" data-fmday="${s}" ${off ? 'disabled' : ''} title="${esc(tip)}" aria-label="${d} ${MON[m - 1]}${why ? ', ' + why : cur ? ', current date' : ''}">${d}</button>`;
      }
      pop.innerHTML = `${head}<div class="cal-head"><button type="button" class="cal-nav" data-fmnav="-1" aria-label="Previous month">‹</button><b class="vcal-m">${esc(MON[m - 1])} ${y}</b><button type="button" class="cal-nav" data-fmnav="1" aria-label="Next month">›</button></div>
        <div class="cal-grid">${DOW.map((x) => `<span class="cal-dow">${x}</span>`).join('')}${cells}</div>
        <p class="cal-foot">${note ? `<b>${esc(note)}</b><br>` : ''}Pick the new working day, then type the reason. The original date is kept, so the visit shows as Rescheduled (not missed).</p>
        <div class="vcal-foot"><span></span><button type="button" class="btn" data-fmclose>Cancel</button></div>`;
      pop.querySelectorAll('[data-fmnav]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); view = shift(view, Number(b.dataset.fmnav)); paint(); });
      pop.querySelectorAll('[data-fmday]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); pick = b.dataset.fmday; paint(); });
      pop.querySelector('[data-fmclose]').onclick = (e) => { e.stopPropagation(); closeCal(); btn.focus(); };
      place();
    };
    pop.addEventListener('click', (e) => e.stopPropagation());
    paint();
  }
  document.addEventListener('click', (e) => { if (pop && !e.target.closest('.fd-cal') && !e.target.closest('[data-fbook]') && !e.target.closest('[data-fmv]')) closeCal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCal(); });
  window.addEventListener('resize', closeCal);

  // ---------- the Focus doors tab ----------
  function injectTab() {
    if (!canUse()) return;
    const nav = document.querySelector('nav.tabs');
    if (!nav || nav.querySelector('[data-ftab]')) return;
    const b = document.createElement('button'); b.dataset.ftab = 'focus'; b.textContent = 'Focus doors';
    b.onclick = () => openTab();
    const after = nav.querySelector('[data-vtab="vexc"]') || nav.querySelector('[data-vtab="cycle"]') || nav.lastElementChild;
    after.after(b);
    nav.addEventListener('click', (e) => { const x = e.target.closest('button'); if (x && !x.dataset.ftab) F.open = false; }, true);
    if (F.open && A().S.tab === 'focus') mark();
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.ftab === 'focus'));
  function openTab() {
    const {S} = A(); closeCal();
    F.open = true; S.tab = 'focus'; S.client = null; mark(); pc.key = ''; vc.key = '';
    const main = document.getElementById('main'); main.onclick = null;
    render(main);
  }

  // ---------- keep the user's place when the page refreshes ----------
  // Before: every refresh (after booking a date, adding a note, moving a visit, searching) first swapped the page for
  // "Loading focus doors…", which collapsed it and sent the browser back to the top. Now a refresh redraws in place and
  // the door being worked on is put back at the same height on screen (horizontal table scroll kept too).
  function scroller(el) {
    for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return document.scrollingElement || document.documentElement;
  }
  const anchorEl = (acc) => (acc ? document.querySelector(`#fd-root [data-facc="${CSS.escape(acc)}"]`) : null);
  function snapPlace(main) {
    const el = anchorEl(F.anchor), sc = scroller(el || main), tbl = document.querySelector('#fd-root .fd-card .scroll');
    return {acc: el ? F.anchor : null, top: el ? el.getBoundingClientRect().top : null, sc, y: sc.scrollTop, x: tbl ? tbl.scrollLeft : 0};
  }
  function restorePlace(k) {
    if (!k) return;
    const tbl = document.querySelector('#fd-root .fd-card .scroll'); if (tbl && k.x) tbl.scrollLeft = k.x;
    k.sc.scrollTop = k.y;
    const el = anchorEl(k.acc);
    if (el && k.top != null) k.sc.scrollTop += el.getBoundingClientRect().top - k.top;
    if (F.flash) {
      const fe = anchorEl(F.flash), row = fe ? fe.closest('tr') : null; F.flash = null;
      if (row) { row.classList.remove('fd-flash'); void row.offsetWidth; row.classList.add('fd-flash'); setTimeout(() => row.classList.remove('fd-flash'), 1600); }
    }
  }

  let busy = false, again = false;
  async function render(main) {
    const {S, esc, rand, cnt, ymLabel, nowKey} = A();
    if (busy) { again = true; return; } busy = true;
    // first open shows the loading message; a refresh keeps the current page on screen until the new one is ready
    const place = document.getElementById('fd-root') && !document.querySelector('#fd-root.tc-loading') ? snapPlace(main) : null;
    if (!place) main.innerHTML = '<div class="tc-loading" id="fd-root">Loading focus doors…</div>';
    else { const m = document.getElementById('fdmsg'); if (m && !m.textContent) { m.className = 'msg'; m.textContent = 'Updating…'; } }
    try {
      if (!F.mgr) F.mgr = me().email;
      const opts = window.TCPlan.monthOptions(), nk = nowKey();
      if (!F.month || !opts.includes(F.month)) F.month = opts.includes(nk) ? nk : opts[opts.length - 1];
      const [pl, brands, visits] = await Promise.all([loadPlanners(), brandsOf(F.mgr), loadVisits(F.month), window.TCTargets.load()]);
      if (!F.open || S.tab !== 'focus') return;
      const who = (pl.find((p) => p.email === F.mgr) || {}).name || F.mgr; F.mgrName = who;
      if (F.brand && !brands.includes(F.brand)) F.brand = '';
      const plan = F.brand ? await loadPlan(F.month, F.brand) : null;
      if (!F.open || S.tab !== 'focus') return;
      const scoreBrands = F.brand ? [F.brand] : brands;
      const mine = visits.filter((v) => v.planned_by === F.mgr && (!F.brand || v.brand === F.brand));
      const self = isSelf(), edit = canPlan();
      // summary per brand
      const per = brands.map((b) => {
        const ds = focusDoors(S.rows, b), booked = (d) => visits.some((v) => v.account === d.account && v.brand === b && v.planned_by === F.mgr);
        return {b, n: ds.length, top: ds.filter((d) => d.top).length, decl: ds.filter((d) => d.decl).length, zero: ds.filter((d) => d.zero).length, booked: ds.filter(booked).length};
      });
      let body = '';
      if (!brands.length) body = `<section class="card"><p class="note">${esc(who)} has no brands linked that you can see. Brands are linked to users on the Users page.</p></section>`;
      else if (!F.brand) {
        body = `<section class="card"><h2>Focus doors by brand · ${esc(ymLabel(F.month))}</h2><p class="note">Pick a brand to see its doors and book visits. <b>Booked</b> = doors with at least one visit by ${esc(who)} this month.</p>
          <div class="scroll"><table class="t"><thead><tr><th class="l">Brand</th><th>Top 20</th><th>In decline</th><th>Zero purchases</th><th>Focus doors</th><th>Booked</th><th>Coverage</th></tr></thead><tbody>
          ${per.map((x) => `<tr class="click" data-fbr="${esc(x.b)}"><td class="l"><span class="vp-br" style="--bc:${brandColour(x.b)}">${esc(x.b)}</span></td><td>${x.top}</td><td>${x.decl}</td><td class="${x.zero ? 'neg' : ''}">${x.zero}</td><td>${x.n}</td><td>${x.booked}</td><td class="${x.n && x.booked < x.n ? 'neg' : ''}">${x.n ? Math.round(x.booked / x.n * 100) + '%' : '–'}</td></tr>`).join('')}
          </tbody></table></div></section>`;
      } else {
        const doors = focusDoors(S.rows, F.brand), q = F.q.trim().toLowerCase();
        // rep filter: the list buttons count the chosen rep's doors; the rep drop-down counts doors in the chosen list
        const reps = repOptions(doors.filter((d) => F.list === 'all' || d[F.list]));
        if (F.rep && !reps.some((o) => o.rep === F.rep) && !repOptions(doors).some((o) => o.rep === F.rep)) F.rep = '';
        if (F.rep && !reps.some((o) => o.rep === F.rep)) reps.push({rep: F.rep, n: 0});
        const repDoors = doors.filter((d) => matchRep(d, F.rep));
        const cntL = {all: repDoors.length, top: repDoors.filter((d) => d.top).length, decl: repDoors.filter((d) => d.decl).length, zero: repDoors.filter((d) => d.zero).length};
        const shown = repDoors.filter((d) => (F.list === 'all' || d[F.list]) && (!q || String(d.client).toLowerCase().includes(q) || String(d.account).toLowerCase().includes(q)));
        const repName = (r) => (r === NO_REP ? 'No rep' : r);
        const repSel = `<label class="fd-rep">Rep <select id="fdr" aria-label="Filter focus doors by rep"><option value="">All reps</option>${reps.map((o) => `<option value="${esc(o.rep)}" ${o.rep === F.rep ? 'selected' : ''}>${esc(repName(o.rep))} (${o.n})</option>`).join('')}</select></label>`;
        const tag = (d) => [d.top ? '<span class="fd-tag fd-top">Top 20</span>' : '', d.decl ? '<span class="fd-tag fd-decl">In decline</span>' : '', d.zero ? '<span class="fd-tag fd-zero">Zero</span>' : ''].join('');
        const vs = (d) => visits.filter((v) => v.account === d.account && v.brand === F.brand);
        const LBL = {all: 'All focus doors', top: 'Top 20', decl: 'In decline', zero: 'Zero purchases'};
        body = `<section class="card fd-card"><h2>${esc(F.brand)} focus doors</h2>
          <p class="note">Ranked on <b>${esc(A().L().pfy)}</b> purchases. <b>Top 20</b> = the 20 biggest doors. <b>In decline</b> = doors in the top 40 still buying but below the same period last year. <b>Zero</b> = the 20 doors with the biggest deficit: highest ${esc(A().L().pfy)} purchases, nothing bought this FY (closed accounts left out). ${edit ? `${self ? '' : `<b>You are planning for ${esc(who)}:</b> visits you book are ${esc(who)}’s (recorded as booked by you); goals and notes are saved as yours. `}Plan each door next to its name: the goal saves when you leave the box (it is the same goal the rep sees and can change), add plan notes, and book visits with 📅. ↻ changes a date (a reason is needed). Click a visit to open its call report.` : `You are viewing ${esc(who)}’s plan (read only).`} The rep’s own visits show in the last column.</p>
          <div class="fd-bar"><div class="chips" role="group" aria-label="List">${Object.entries(LBL).map(([k, l]) => `<button type="button" data-flist="${k}" class="${F.list === k ? 'on' : ''}">${l} <span>${cntL[k]}</span></button>`).join('')}</div>${repSel}</div>
          ${F.rep ? `<p class="fd-repnote">Showing ${esc(repName(F.rep))}’s doors only. Ranks (#) stay brand-wide. <a href="#" data-frepclr>Show all reps</a></p>` : ''}
          <div class="tools"><input type="search" id="fdq" placeholder="Search door or account" value="${esc(F.q)}"></div>
          <div class="scroll"><table class="t fd-t"><thead><tr><th>#</th><th class="l">Door</th><th class="l">Plan · ${esc(ymLabel(F.month))}</th><th>${esc(A().L().pfy)}</th><th>${esc(A().L().cy)}</th><th class="sec">Same period LY</th><th>Growth</th><th class="l sec">Rep visits</th></tr></thead><tbody>
          ${shown.map((d) => { const all = vs(d), own = all.filter((v) => v.planned_by === F.mgr), oth = all.filter((v) => v.planned_by !== F.mgr);
            return `<tr><td>${d.rank}</td><td class="l fd-door"><a href="#" data-fopen="${esc(d.account)}">${esc(d.client)}</a><div class="mini">${esc(d.account)} · Class ${esc(d.cls)} · ${esc(d.repList)}</div><div>${tag(d)}</div></td><td class="l fd-pc">${planCell(d, own, plan, edit)}</td>
              <td>${rand(d.pfy)}</td><td class="${d.cy <= 0 ? 'neg' : ''}">${rand(d.cy)}</td><td class="sec">${rand(d.py)}</td><td class="${d.growth != null && d.growth < 0 ? 'neg' : ''}">${d.growth == null ? '–' : (d.growth > 0 ? '+' : '') + (d.growth * 100).toFixed(1) + '%'}</td>
              <td class="l sec mini">${oth.map((v) => `${esc(short(v.visit_date))} · ${esc(v.planned_name || v.planned_by)} · ${LABEL[status(v)]}`).join('<br>') || '<span class="sub">–</span>'}</td></tr>`; }).join('') || `<tr><td class="l" colspan="8">No ${esc(LBL[F.list].toLowerCase())} for ${esc(F.brand)}${F.rep ? ` on ${esc(repName(F.rep))}` : ''}${q ? ' matching the search' : ''}.</td></tr>`}
          </tbody></table></div></section>`;
      }
      // the manager's own call cycle for the month
      const [yy, mm] = F.month.split('-').map(Number), days = new Date(yy, mm, 0).getDate(), t = today();
      const weeks = []; let wk = null;
      for (let d = 1; d <= days; d++) { const s = `${F.month}-${pad(d)}`, dw = dOf(s).getDay(); if (!wk || dw === 1) { wk = Array(5).fill(null); weeks.push(wk); } if (dw >= 1 && dw <= 5) wk[dw - 1] = s; }
      for (let i = weeks.length - 1; i >= 0; i--) if (!weeks[i].some(Boolean)) weeks.splice(i, 1);
      const nameOf = (acc) => (S.rows.find((r) => r.account === acc) || {}).client || (isP(acc) && window.TCProspects ? window.TCProspects.name(acc) : null) || acc;
      const byDay = new Map(); for (const v of mine) { if (!byDay.has(v.visit_date)) byDay.set(v.visit_date, []); byDay.get(v.visit_date).push(v); }
      const cell = (s) => {
        if (!s) return '<div class="cc-day cc-out"></div>';
        const why = blocked(s), list = (byDay.get(s) || []).slice().sort((a, b) => nameOf(a.account).localeCompare(nameOf(b.account)));
        return `<div class="cc-day${why ? ' cc-off' : adminDay(s) ? ' fd-admd' : ''}${s === t ? ' cc-today' : ''}"><div class="cc-dh"><b>${Number(s.slice(8))}</b><span>${esc(dOf(s).toLocaleDateString('en-ZA', {weekday: 'short'}))}</span>${list.length ? `<i>${list.length}</i>` : ''}</div>
          ${why ? `<div class="cc-why">${esc(why)}</div>` : adminDay(s) ? '<div class="cc-why">Admin day</div>' : ''}${list.map((v) => `<div class="cc-v">${chip(v, nameOf(v.account))}</div>`).join('')}</div>`;
      };
      const cycle = `<section class="card"><h2>${esc(who)}’s call cycle · ${esc(ymLabel(F.month))}</h2><p class="note">Every visit ${esc(who)} booked this month${F.brand ? ' for ' + esc(F.brand) : ''}, including doors outside the focus lists. Click a visit for its call report; ↻ changes a date (a reason is needed).</p>
        <div class="cc-grid"><div class="cc-hd">Monday</div><div class="cc-hd">Tuesday</div><div class="cc-hd">Wednesday</div><div class="cc-hd">Thursday</div><div class="cc-hd">Friday</div>${weeks.map((w) => w.map(cell).join('')).join('')}</div></section>`;
      const x = scoreFigures(scoreBrands, F.month, mine);
      main.innerHTML = `<div id="fd-root">
        <section><p class="sub">Plan the doors that matter most for each brand: the top 20, the big doors in decline and the big doors with no purchases this year. Visits you book here are yours: they show only on your call cycle below and count only in your scorecard, not on the rep’s Call cycle or in the rep’s figures. The rep keeps the account.</p></section>
        <div class="filters">${pl.length > 1 ? `<label>Planner <select id="fdm">${pl.map((p) => `<option value="${esc(p.email)}" ${p.email === F.mgr ? 'selected' : ''}>${esc(p.name)}${p.email === me().email ? ' (me)' : ''}</option>`).join('')}</select></label>` : `<span class="fd-who">Planner: <b>${esc(who)}</b></span>`}
          <label>Month <select id="fdmo">${opts.map((o) => `<option value="${o}" ${o === F.month ? 'selected' : ''}>${ymLabel(o)}${o === nk ? ' (this month)' : ''}</option>`).join('')}</select></label>
          <label>Brand <select id="fdb"><option value="">All ${self ? 'my' : 'their'} brands</option>${brands.map((b) => `<option ${b === F.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label><span class="msg" id="fdmsg"></span></div>
        ${scoreHtml(x, F.month, who, F.brand || (brands.length === 1 ? brands[0] : `${cnt(brands.length)} brands`))}${body}${cycle}</div>`;
      bind(main);
      restorePlace(place);
    } catch (e) { main.innerHTML = `<div id="fd-root"><p class="msg err">Focus doors could not load: ${esc(e.message)}</p></div>`; }
    finally {
      busy = false;
      // a refresh asked for while drawing (e.g. two quick bookings) used to be dropped; run it now
      if (again) { again = false; if (F.open && A().S.tab === 'focus') render(main); }
    }
  }
  function bind(main) {
    const redraw = () => render(main);
    // goals: save when a box is left (change); colour accounts save the part and the brand goal = Main + Colour
    main.onchange = async (e) => {
      const inp = e.target.closest('input.fd-g'); if (!inp) return;
      const cell = inp.closest('[data-facc]'), acc = cell.dataset.facc, brand = F.brand, month = F.month, ok = cell.querySelector('.fd-ok');
      const show = (t, err) => { if (ok) { ok.textContent = t; ok.className = 'fd-ok' + (err ? ' bad' : ''); } };
      const v = num(inp.value);
      if (Number.isNaN(v)) { inp.classList.add('bad'); show('Enter a rand amount, e.g. 25000', true); return; }
      inp.classList.remove('bad'); inp.disabled = true; show('Saving…');
      try {
        if (inp.dataset.part) {
          await savePart(acc, brand, month, inp.dataset.part, v);
          const m = pc.parts.get(acc + '|main'), c = pc.parts.get(acc + '|colour');
          await saveGoal(acc, brand, month, m != null || c != null ? Math.round(((m || 0) + (c || 0)) * 100) / 100 : null);
          const tot = cell.querySelector('.fd-gt'), g = pc.goals.get(acc); if (tot) tot.textContent = '= ' + (g ? A().rand(g.goal) : '–');
          const ns = cell.querySelector('.cs-ns'); if (ns) ns.remove();
        } else await saveGoal(acc, brand, month, v);
        show(v == null ? 'Goal cleared ✓' : 'Saved ✓');
        const gs = cell.querySelector('.fd-gs'); if (gs) gs.textContent = 'set by you';
      } catch (err) { show('Not saved: ' + err.message, true); }
      finally { inp.disabled = false; }
    };
    main.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('input.fd-g')) { e.preventDefault(); e.target.blur(); } };
    const say = (t, err) => { const m = document.getElementById('fdmsg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    const sel = (id, fn) => { const el = document.getElementById(id); if (el) el.onchange = (e) => { fn(e.target.value); redraw(); }; };
    sel('fdm', (v) => { F.mgr = v; F.brand = ''; F.rep = ''; F.anchor = null; });
    sel('fdmo', (v) => { F.month = v; F.anchor = null; });
    sel('fdb', (v) => { F.brand = v; F.list = 'all'; F.rep = ''; F.q = ''; F.anchor = null; });
    sel('fdr', (v) => { F.rep = v; F.anchor = null; });
    const q = document.getElementById('fdq');
    if (q) { let qt; q.oninput = (e) => { F.q = e.target.value; clearTimeout(qt); qt = setTimeout(() => redraw().then(() => { const el = document.getElementById('fdq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }), 250); }; }
    main.onclick = async (e) => {
      // the door the user is working on: a refresh keeps it at the same place on screen (cleared for clicks elsewhere)
      const fc = e.target.closest('[data-facc]'); F.anchor = fc ? fc.dataset.facc : null;
      const rc = e.target.closest('[data-frepclr]'); if (rc) { e.preventDefault(); F.rep = ''; redraw(); return; }
      const lb = e.target.closest('[data-flist]'); if (lb) { F.list = lb.dataset.flist; redraw(); return; }
      const br = e.target.closest('tr[data-fbr]'); if (br) { F.brand = br.dataset.fbr; F.list = 'all'; F.rep = ''; redraw(); return; }
      const op = e.target.closest('[data-fopen]'); if (op) { e.preventDefault(); A().openClient(op.dataset.fopen); return; }
      const bk = e.target.closest('[data-fbook]');
      if (bk) {
        e.preventDefault(); e.stopPropagation();
        const acc = bk.dataset.fbook;
        openCal(bk, acc, F.brand, bk.dataset.fname, () => { F.anchor = acc; F.flash = acc; clearTimeout(main._fr); main._fr = setTimeout(redraw, 700); });
        return;
      }
      const na = e.target.closest('[data-fnote]');
      if (na) {
        const cell = na.closest('[data-facc]'), ta = cell.querySelector('.fd-nt'), body = ta.value.trim();
        if (!body) { ta.focus(); return; }
        na.disabled = true;
        try { await addNote(cell.dataset.facc, F.brand, F.month, body); say('Plan note added.'); redraw(); } catch (err) { na.disabled = false; say('Note not saved: ' + err.message, true); }
        return;
      }
      const nx = e.target.closest('[data-fnx]');
      if (nx) {
        if (!confirm('Delete this plan note?')) return;
        try { await delNote(Number(nx.dataset.fnx)); say('Plan note deleted.'); redraw(); } catch (err) { say('Not deleted: ' + err.message, true); }
        return;
      }
      const mv = e.target.closest('[data-fmv]');
      if (mv) {
        e.preventDefault(); e.stopPropagation();
        const v = vc.list.find((x) => x.id === Number(mv.dataset.fmv)); if (!v) return;
        openMove(mv, v, (t) => { say(t); vc.key = ''; redraw(); });
        return;
      }
      const dl = e.target.closest('[data-fdel]');
      if (dl) {
        e.preventDefault(); e.stopPropagation();
        const v = vc.list.find((x) => x.id === Number(dl.dataset.fdel)); if (!v) return;
        if (!confirm(`Remove your visit on ${short(v.visit_date)}?`)) return;
        try { await removeVisit(v.id); say(`Removed ${short(v.visit_date)}.`); redraw(); } catch (err) { say('Not removed: ' + err.message, true); }
      }
    };
  }

  // ---------- Call cycle: label visits booked by someone other than the client's rep ----------
  let dir = null; const who = new Map(); let pend = new Set(), wt = null;
  async function labelCycle() {
    const {S} = A();
    if (S.tab !== 'cycle') return;
    const btns = [...document.querySelectorAll('#main .cc-v .vchip .vtick[data-vid]:not([data-fdw])')];
    if (!btns.length) return;
    for (const b of btns) { b.dataset.fdw = '1'; const id = Number(b.dataset.vid); if (who.has(id)) paintWho(b, who.get(id)); else pend.add(id); }
    if (!pend.size) return;
    clearTimeout(wt);
    wt = setTimeout(async () => {
      try {
        if (!dir) { const {data} = await A().sb.rpc('rep_directory'); dir = new Set((data || []).map((d) => String(d.email || '').toLowerCase())); }
        const ids = [...pend]; pend = new Set();
        for (let i = 0; i < ids.length; i += 200) {
          const {data} = await A().sb.from('client_visits').select('id,planned_by,planned_name').in('id', ids.slice(i, i + 200));
          for (const r of data || []) who.set(r.id, r);
        }
        document.querySelectorAll('#main .cc-v .vchip .vtick[data-vid]').forEach((b) => { const r = who.get(Number(b.dataset.vid)); if (r) paintWho(b, r); });
      } catch (e) { /* labels are optional */ }
    }, 150);
  }
  function paintWho(b, r) {
    if (!r || b.querySelector('.fd-by') || !dir) return;
    const em = String(r.planned_by || '').toLowerCase();
    if (!em || em === String(me().email).toLowerCase() || dir.has(em)) return;
    const s = document.createElement('small'); s.className = 'fd-by'; s.textContent = '· ' + (r.planned_name || r.planned_by);
    b.appendChild(s);
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.fd-card{border-top:4px solid var(--red,#F9423A)}.fd-card .tools{margin:.4rem 0 .6rem}.fd-who{font-size:.9rem}' +
    '.fd-tag{display:inline-block;font-size:.66rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:.08rem .35rem;border-radius:3px;margin:0 .2rem .2rem 0;white-space:nowrap}' +
    '.fd-top{background:#000;color:#fff}.fd-decl{background:#fff6dd;color:#6b5000;border:1px solid #d9a400}.fd-zero{background:#F9423A;color:#fff}' +
    '.fd-t td{vertical-align:top}.cal-day.fd-adm:not(.sel):not([disabled]){background:#f3f3f3}.cc-day.fd-admd{background:#fafafa}' +
    '.vchip .fd-by{color:rgba(255,255,255,.9);margin-left:.25rem;font-style:italic}' +
    '.vchip .fd-cbtn{font:inherit;border:0;border-left:1px solid rgba(255,255,255,.35);background:transparent;color:rgba(255,255,255,.9);padding:.2rem .35rem;cursor:pointer;flex:none}.vchip .fd-cbtn:hover{color:#fff;background:rgba(0,0,0,.25)}' +
    '.fd-rs{display:flex;flex-direction:column;gap:.25rem;font-size:.8rem;font-weight:700;margin:.3rem 0}.fd-rs span{font-weight:400;color:#666}.fd-rs textarea{font:inherit;font-size:.85rem;font-weight:400;padding:.4rem;border:1px solid #999;border-radius:4px}.fd-err{color:#a1150e;min-height:1em}' +
    '.fd-door{min-width:11rem}.fd-pc{min-width:17rem}.fd-plan{display:flex;flex-direction:column;gap:.35rem}' +
    '.fd-goal{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem}.fd-goal label{display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem}' +
    '.fd-gl{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em}.fd-g{width:7rem;font:inherit;font-size:.85rem;padding:.3rem .4rem;min-height:32px;border:1px solid #999;border-radius:4px;text-align:right}' +
    '.fd-cs .fd-g{width:6rem}.fd-g.bad{border-color:var(--red,#F9423A);outline:1px solid var(--red,#F9423A)}.fd-gt{font-size:.8rem;font-weight:700}.fd-gs{font-size:.7rem;color:#666}' +
    '.fd-ok{font-size:.72rem;color:#1f5c2e}.fd-ok.bad{color:#a1150e}.fd-nl{list-style:none;margin:0;padding:0;font-size:.78rem}.fd-nl li{padding:.15rem 0;border-top:1px dotted #ddd}' +
    '.fd-nx{border:0;background:none;color:#888;cursor:pointer;font-size:.9rem;padding:0 .2rem}.fd-nx:hover{color:var(--red,#F9423A)}' +
    '.fd-nadd{display:flex;gap:.35rem;align-items:flex-start}.fd-nt{flex:1;min-width:0;font:inherit;font-size:.8rem;padding:.3rem .4rem;border:1px solid #999;border-radius:4px;resize:vertical;min-height:32px}.fd-nadd .btn{min-height:32px;padding:.2rem .6rem}' +
    '.fd-t td.fd-pc,.fd-t td.fd-door{white-space:normal}.fd-plan{max-width:24rem}.fd-nl li{white-space:normal;overflow-wrap:anywhere}.fd-door{max-width:16rem}' +
    '.fd-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .9rem}.fd-bar .chips{margin:0}' +
    '.fd-rep{display:inline-flex;align-items:center;gap:.4rem;font-size:.85rem;font-weight:700}.fd-rep select{font:inherit;font-weight:400;min-height:36px;padding:.25rem .5rem;border:1px solid #999;border-radius:4px;max-width:16rem}' +
    '.fd-repnote{margin:.45rem 0 0;font-size:.8rem;color:#444}.fd-repnote a{color:var(--red,#F9423A);font-weight:700;margin-left:.3rem}' +
    '@keyframes fdflash{0%{background:rgba(249,66,58,.16)}100%{background:transparent}}.fd-t tr.fd-flash>td{animation:fdflash 1.6s ease-out}' +
    '@media (prefers-reduced-motion:reduce){.fd-t tr.fd-flash>td{animation:none}}' +
    '@media (max-width:700px){.fd-t .sec{display:none}.fd-pc{min-width:14rem}.fd-plan{max-width:16rem}.fd-rep{width:100%}.fd-rep select{flex:1;max-width:none}}';
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => {
      tick = null; const {S} = A();
      injectTab();
      if (F.open && S.tab === 'focus' && !S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('fd-root')) { mark(); render(main); } }
      labelCycle();
    }, 60);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
  // a saved call report or a booking elsewhere: reload visits next time
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.cr-act [data-cr], .vcal [data-vday], .vcal [data-vsave]')) vc = {key: '', list: []}; }, true);
})(typeof globalThis !== 'undefined' ? globalThis : this);
