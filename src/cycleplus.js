/* Twincare Sales Dashboard: book and plan a client from the calendar (＋ on a day).
   - Call cycle tab (reps): every working day of the month shows a ＋ (past days included; weekends, SA public holidays and
     declared holidays have none). Tap it, pick one of your clients or open prospect accounts from the list (search
     starts at 3 letters), and plan that client for the month in the same pop-up, as on the Planning page:
     per brand, tick the brands the visit is for (each ticked brand becomes its own visit on that day, in the brand's colour),
     the month's turnover goal (with last year's same month, this month so far and the Planning-page suggestion; colour
     accounts get Main and Colour boxes), and a plan note (saved for the ticked brands). One Save for everything.
   - Focus doors (managers, executives, admins): the same ＋ on the manager's own call cycle. The visits are the manager's
     own (shown only on that call cycle, never in rep figures); an admin planning for another manager books for that
     manager (recorded as booked by the admin). Monday and Friday admin days can be booked. The list covers the planner's
     brands, or the brand chosen at the top.
   - Call cycle tab (managers and admins): the same ＋, booking on behalf of the client's rep: the visit goes on that rep's call
     cycle and counts in the rep's figures, recorded as booked by the manager (booked_by). The rep for each brand is the rep
     login on the client line's rep code (or a rep picked for a multi-rep account, or the prospect's rep); with several, a
     drop-down. The Rep filter narrows the client list. Database: rep_takers(account) and the "add visits" rule.
   - Every client on the planner's brands (or the brand chosen) is listed, not only the focus doors, plus every open prospect
     on those brands. "＋ New prospect" in the list opens the Add prospect form; once saved, the new prospect is booked and
     planned on the tapped day straight away.
   - Focus doors also gets a "Prospect accounts" card above the planner's call cycle: every prospect on the planner's brands
     (or the brand chosen), added by the manager or by reps (filter All / Added by me / Added by reps; closed ones on request),
     with who added it, the rep, contact, this month's visits, "＋ Add prospect", and "📅 Book" (pick a day, then the same
     booking and planning screen). The name opens the prospect's page.
   Suggestions follow the Planning page: the month's target (rep targets for reps, brand targets for managers) spread over
   the clients by last year's same month x (1 + growth %), in R 100s; a client with a manager-set annual target keeps its share.
   Uses window.TCApp, TCPlan, TCVisits, TCProspects, TCTargets, TCClientTargets. Saves to client_visits, client_brand_goals,
   client_account_goals and client_notes under the existing database rules. */
(() => {
  'use strict';
  const A = () => window.TCApp, PX = () => window.TCProspects;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(s + 'T00:00:00');
  const longD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  const shortD = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const isP = (a) => /^PRSP-\d+$/.test(String(a || ''));
  const low = (s) => String(s || '').toLowerCase();
  const QMIN = 3, LIST_MAX = 150;
  const MGR_ROLES = ['admin', 'executive', 'manager'];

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
  const num = (v) => { const raw = String(v == null ? '' : v).replace(/[\sR,]/gi, ''); if (raw === '') return null; const x = Number(raw); return isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : NaN; };
  const blocked = (s) => (window.TCVisits ? window.TCVisits.blocked(s) : [0, 6].includes(dOf(s).getDay()) ? 'Weekend' : null);
  const FALLBACK = ['#1D4E89', '#2E7D32', '#6A1B9A', '#00695C', '#AD1457', '#8A6100', '#283593', '#A84300', '#37474F', '#880E4F'];
  function brandColour(b) {
    if (!b) return '#6B6B6B';
    let map = {}; try { map = JSON.parse((A().S.settings && A().S.settings.brand_colours) || '{}') || {}; } catch (e) { map = {}; }
    if (map[b]) return map[b];
    let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return FALLBACK[h % FALLBACK.length];
  }

  // ---------- where the ＋ goes: the rep's Call cycle, or the planner's call cycle on Focus doors ----------
  function context() {
    const app = A(); if (!app || !app.S || !app.S.me) return null;
    const {S} = app, main = document.getElementById('main'); if (!main) return null;
    const fd = document.getElementById('fd-root');
    if (fd) {
      if (!MGR_ROLES.includes(S.me.role)) return null;
      const mo = document.getElementById('fdmo'), grids = fd.querySelectorAll('.cc-grid');
      if (!mo || !grids.length) return null;
      const sel = document.getElementById('fdm'), planner = sel ? sel.value : S.me.email, self = low(planner) === low(S.me.email);
      if (!self && S.me.role !== 'admin') return null; // only admins plan for another manager
      let name = S.me.full_name || S.me.email;
      if (sel && sel.selectedOptions[0]) name = sel.selectedOptions[0].textContent.replace(/ \(me\)$/, '');
      const fb = document.getElementById('fdb');
      return {kind: 'focus', month: mo.value, planner, plannerName: name, self, brand: fb ? fb.value : '', grid: grids[grids.length - 1]};
    }
    if (S.tab === 'cycle' && ['rep', 'manager', 'admin'].includes(S.me.role)) {
      const m = document.getElementById('ccm'), grid = main.querySelector('.cc-grid');
      if (!m || !grid) return null;
      const brand = (S.f && S.f.brand) || '';
      if (S.me.role === 'rep') return {kind: 'cycle', month: m.value, planner: S.me.email, plannerName: S.me.full_name || S.me.email, self: true, brand, person: '', grid};
      // managers and admins book on behalf of the client's rep (Rep filter narrows the list)
      return {kind: 'cycle', onBehalf: true, month: m.value, planner: '', plannerName: '', self: false, brand, person: S.mperson || '', grid};
    }
    return null;
  }
  function decorate() {
    const c = context(); if (!c) return;
    if (c.kind === 'focus') prospectCard(c);
    c.grid.querySelectorAll('.cc-day:not(.cc-out)').forEach((day) => {
      const dh = day.querySelector('.cc-dh'), b = dh && dh.querySelector('b');
      if (!dh || !b || dh.querySelector('.cp-add')) return;
      const s = `${c.month}-${pad(Number(b.textContent))}`;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || blocked(s)) return;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'cp-add'; btn.dataset.cpday = s; btn.textContent = '+';
      btn.title = `Book and plan a client on ${longD(s)}`; btn.setAttribute('aria-label', `Book and plan a client on ${longD(s)}`);
      dh.appendChild(btn);
    });
  }

  // ---------- data ----------
  async function plannerBrands(c) {
    const {S, sb} = A(), vis = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    if (c.brand) return vis.includes(c.brand) ? [c.brand] : [];
    if (c.self || c.onBehalf) return vis;
    const {data, error} = await sb.from('user_brands').select('brand').eq('email', c.planner);
    if (error) throw error;
    const mine = new Set((data || []).map((x) => x.brand));
    return vis.filter((b) => mine.has(b));
  }
  // the month's figures per client and brand, with the Planning page suggestion (see month.js: perAccount, monthTargets, scaleToTarget)
  let sugCache = {key: '', map: null};
  async function suggestions(c) {
    const {S, sb, r2, fyMonths, months} = A(), key = `${c.month}|${c.kind}|${c.onBehalf ? 'b' : ''}|${c.person || ''}|${S.me.email}|${S.rows.length}`;
    if (sugCache.key === key) return sugCache.map;
    const mo = Number(c.month.slice(5));
    const [cm, rt, bt] = await Promise.all([
      pageAll(() => sb.from('client_monthly').select('brand,account,rep_code,cy,pfy').eq('month_no', mo).order('account').order('brand')),
      pageAll(() => sb.from('rep_targets').select('brand,rep_code,target').eq('month', c.month).order('brand').order('rep_code')),
      pageAll(() => sb.from('brand_targets').select('brand,target').eq('month', c.month).order('brand'))]);
    if (window.TCTargets && window.TCTargets.load) await window.TCTargets.load();
    const idx = fyMonths().findIndex((x) => x.key === c.month), has = idx >= 0 && idx < months();
    const acc = new Map(); for (const x of cm) acc.set(x.account + '|' + x.brand, {cy: Number(x.cy || 0), ly: Number(x.pfy || 0)});
    const CT = window.TCClientTargets, TT = window.TCTargets, rows = c.person ? S.rows.filter((r) => r.rep === c.person) : S.rows;
    const lines = new Map(), out = new Map();
    for (const r of rows) {
      const v = acc.get(r.account + '|' + r.brand) || {cy: 0, ly: 0};
      const sg = CT ? CT.monthSug(r, v.ly) : v.ly * (1 + (r.growth_req || 0));
      const x = {account: r.account, brand: r.brand, ly: v.ly, cy: v.cy, raw: Math.max(0, sg), fixed: !!(CT && CT.get(r.brand, r.account)), sug: Math.max(0, Math.round(sg / 100) * 100)};
      if (!lines.has(r.brand)) lines.set(r.brand, []);
      lines.get(r.brand).push(x);
    }
    // the month's target per brand: brand targets for managers (all reps), the rep's own targets for a rep
    const useBrand = c.kind === 'focus' || (c.onBehalf && !c.person);
    const bMan = new Map(bt.map((x) => [x.brand, Number(x.target)])), rMan = new Map(rt.map((x) => [x.brand + '|' + x.rep_code, Number(x.target)]));
    const tOf = (b) => {
      if (!TT) return null;
      if (useBrand) return TT.brandTarget(b, c.month, bMan);
      const parts = [...new Set(rows.filter((r) => r.brand === b && r.rep_code !== 'NOREP').map((r) => r.rep_code))].map((code) => TT.repTarget(b, code, c.month, rMan));
      return {value: r2(parts.reduce((s, x) => s + x.value, 0))};
    };
    for (const [b, ls] of lines) {
      const t = tOf(b);
      if (t) {
        const fixedSum = ls.filter((x) => x.fixed).reduce((s, x) => s + x.sug, 0);
        const flex = ls.filter((x) => !x.fixed), base = flex.filter((x) => x.raw > 0), baseSum = base.reduce((s, x) => s + x.raw, 0);
        const units = Math.max(0, Math.round((t.value - fixedSum) / 100));
        for (const x of flex) x.sug = 0;
        if (baseSum > 0 && units > 0) {
          const sh = base.map((x) => { const q = units * x.raw / baseSum; return {x, f: Math.floor(q), r: q - Math.floor(q)}; });
          let left = units - sh.reduce((s, y) => s + y.f, 0);
          for (const y of sh.slice().sort((p, q) => q.r - p.r || q.x.raw - p.x.raw)) { if (left <= 0) break; y.f++; left--; }
          for (const y of sh) y.x.sug = y.f * 100;
        }
      }
      for (const x of ls) {
        const k = x.account + '|' + b, o = out.get(k);
        if (o) o.sug += x.sug; else out.set(k, {ly: r2(x.ly), cy: has ? r2(x.cy) : null, sug: x.sug});
      }
    }
    sugCache = {key, map: out};
    return out;
  }
  function clientsFor(c, brands) {
    const {S} = A(), bset = new Set(brands), m = new Map();
    for (const r of S.rows) {
      if (!bset.has(r.brand) || (c.person && r.rep !== c.person)) continue;
      let x = m.get(r.account);
      if (!x) { x = {acc: r.account, name: r.client, reps: new Set(), brands: new Set(), pfy: 0, prospect: false}; m.set(r.account, x); }
      x.brands.add(r.brand); x.pfy += Number(r.prev_fy) || 0; if (r.rep && r.rep !== 'No rep') x.reps.add(r.rep);
    }
    const custs = [...m.values()].map((x) => ({...x, brands: [...x.brands].sort((a, b) => a.localeCompare(b)), rep: [...x.reps].sort().join(', ') || 'No rep'}))
      .sort((a, b) => b.pfy - a.pfy || String(a.name).localeCompare(String(b.name)));
    const pros = prospList(c.person).filter((p) => p.status === 'open').map((p) => prospItem(p, bset))
      .filter((p) => p.brands.length).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return {custs, pros};
  }
  // open prospects the user can see, matched on the planner's brands (the brand chip from another page is set aside here)
  function prospList(person) {
    const {S} = A(); if (!PX()) return [];
    const fb = S.f ? S.f.brand : ''; if (S.f) S.f.brand = '';
    try { return PX().listFor(person || ''); } finally { if (S.f) S.f.brand = fb; }
  }
  const prospItem = (p, bset) => ({acc: p.code, name: p.name, rep: PX().repLabel(p) || '', brands: p.brands.filter((b) => bset.has(b)).sort((a, b) => a.localeCompare(b)), pfy: 0, prospect: true, area: p.area || ''});

  // ---------- pop-up ----------
  let cur = null;
  function closeModal() { if (cur) { cur.ov.remove(); document.removeEventListener('keydown', cur.key); cur = null; } }
  function modal() {
    closeModal();
    const ov = document.createElement('div');
    ov.className = 'cr-ov pr-ov cp-ov';
    ov.innerHTML = '<div class="cr-box pr-box cp-box" role="dialog" aria-modal="true" aria-labelledby="cp-t"><div class="tc-loading">Loading…</div></div>';
    document.body.appendChild(ov);
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.bs-ov') && !document.querySelector('.pr-ov:not(.cp-ov)')) closeModal(); };
    document.addEventListener('keydown', key);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) closeModal(); });
    cur = {ov, box: ov.querySelector('.cp-box'), key};
    return cur;
  }
  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 5000);
  }
  function refresh(c) {
    const main = document.getElementById('main');
    if (c.kind === 'cycle') { if (window.TCVisits && main) window.TCVisits.renderCycle(main); return; }
    const tab = document.querySelector('nav.tabs [data-ftab]'); if (tab) tab.click(); // reopens Focus doors with fresh visits, goals and notes
  }

  async function open(c, day) {
    const {S, sb, esc} = A();
    const m = modal(), box = m.box;
    let brands, visits, list;
    try {
      [brands, visits] = await Promise.all([plannerBrands(c), pageAll(() => sb.from('client_visits').select('id,account,brand,visit_date,visited,original_date,planned_by').eq('month', c.month).order('visit_date').order('id')),
        PX() ? PX().load() : null]);
      list = clientsFor(c, brands);
    } catch (e) { box.innerHTML = `<p class="cr-err">Could not load your clients: ${esc(e.message)}</p><div class="cr-act"><span class="sp"></span><button type="button" class="btn red" data-cpx>Close</button></div>`; box.querySelector('[data-cpx]').onclick = closeModal; return; }
    if (cur !== m) return;
    let mine;
    if (c.onBehalf) {
      const {data, error} = await sb.rpc('rep_login_emails');
      if (error) { box.innerHTML = `<p class="cr-err">Could not load the rep logins: ${esc(error.message)}</p>`; return; }
      const reps = new Set((data || []).map((r) => low((r && r.email) || r)));
      mine = visits.filter((v) => reps.has(low(v.planned_by)));
    } else mine = visits.filter((v) => low(v.planned_by) === low(c.planner));
    if (cur !== m) return;
    const st = {c, day, brands, mine, list};
    pickStep(st, m);
  }

  // Focus doors: book a prospect from its card row (choose the day, then plan as usual)
  async function openFor(c, code) {
    const {sb, esc} = A();
    const m = modal(), box = m.box;
    let brands, visits;
    try {
      [brands, visits] = await Promise.all([plannerBrands(c), pageAll(() => sb.from('client_visits').select('id,account,brand,visit_date,visited,original_date,planned_by').eq('month', c.month).order('visit_date').order('id')), PX().load()]);
    } catch (e) { box.innerHTML = `<p class="cr-err">Could not load: ${esc(e.message)}</p><div class="cr-act"><span class="sp"></span><button type="button" class="btn red" data-cpx>Close</button></div>`; box.querySelector('[data-cpx]').onclick = closeModal; return; }
    if (cur !== m) return;
    const p = PX().get(code), x = p ? prospItem(p, new Set(brands)) : null;
    if (!x || !x.brands.length) { box.innerHTML = '<p class="cr-err">This prospect isn’t on the brands of this call cycle.</p><div class="cr-act"><span class="sp"></span><button type="button" class="btn red" data-cpx>Close</button></div>'; box.querySelector('[data-cpx]').onclick = closeModal; return; }
    const st = {c, day: null, brands, mine: visits.filter((v) => low(v.planned_by) === low(c.planner)), list: clientsFor(c, brands)};
    dayStep(st, m, x);
  }
  function dayStep(st, m, x) {
    const {esc, ymLabel} = A(), box = m.box, c = st.c;
    const [y, mo] = c.month.split('-').map(Number), days = new Date(y, mo, 0).getDate(), t = iso(new Date());
    const booked = new Map(); for (const v of st.mine) if (v.account === x.acc) booked.set(v.visit_date, (booked.get(v.visit_date) || []).concat(v.brand || ''));
    const weeks = []; let wk = null;
    for (let d = 1; d <= days; d++) { const s = `${c.month}-${pad(d)}`, dw = dOf(s).getDay(); if (!wk || dw === 1) { wk = Array(5).fill(null); weeks.push(wk); } if (dw >= 1 && dw <= 5) wk[dw - 1] = s; }
    const cell = (s) => {
      if (!s) return '<span class="cp-dpad"></span>';
      const why = blocked(s), b = booked.get(s), adm = [1, 5].includes(dOf(s).getDay());
      return `<button type="button" class="cp-dd${b ? ' cp-dd-on' : ''}${adm && !why ? ' cp-dd-adm' : ''}${s === t ? ' cp-dd-t' : ''}" data-cpd="${s}" ${why ? 'disabled' : ''} title="${esc(why ? why + ': no visits' : b ? 'Booked: ' + b.join(', ') : adm ? 'Admin day, still bookable' : 'Book on this day')}">${Number(s.slice(8))}${b ? '<i></i>' : ''}</button>`;
    };
    box.innerHTML = `<div class="cr-h"><span class="cp-day">${esc(ymLabel(c.month))}</span><h3 id="cp-t"><em class="vp-tag">PROSPECT</em>${esc(x.name)}</h3><p class="cr-sub">Pick the day for the visit. Change the month at the top of Focus doors to book another month.</p></div>
      <div class="cp-dgrid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => `<span class="cp-dh">${d}</span>`).join('')}${weeks.map((w) => w.map(cell).join('')).join('')}</div>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-cpx>Cancel</button></div>`;
    box.querySelector('[data-cpx]').onclick = closeModal;
    box.querySelectorAll('[data-cpd]').forEach((b) => b.onclick = () => { st.day = b.dataset.cpd; planStep(st, m, x); });
  }

  // ---------- Focus doors: Prospect accounts card (the planner's brands; added by the manager or by reps) ----------
  const PC = {who: 'all', closed: false, busy: false};
  async function prospectCard(c) {
    if (!PX() || PC.busy || document.getElementById('cp-pcard')) return;
    const cyc = c.grid.closest('section'); if (!cyc) return;
    PC.busy = true;
    const card = document.createElement('section'); card.className = 'card vp-card'; card.id = 'cp-pcard';
    card.innerHTML = '<h2>Prospect accounts</h2><div class="tc-loading">Loading prospects…</div>';
    cyc.before(card);
    try { await paintProspects(c, card); } catch (e) { card.innerHTML = `<h2>Prospect accounts</h2><p class="msg err">${A().esc(e.message)}</p>`; } finally { PC.busy = false; }
  }
  async function paintProspects(c, card) {
    const {sb, esc, ymLabel} = A();
    const [brands, , vis] = await Promise.all([plannerBrands(c), PX().load(),
      pageAll(() => sb.from('client_visits').select('id,account,brand,visit_date,visited,planned_by,planned_name').eq('month', c.month).like('account', 'PRSP-%').order('visit_date').order('id'))]);
    if (!document.body.contains(card)) return;
    const bset = new Set(brands), me = low(c.planner);
    const all = prospList('').filter((p) => p.brands.some((b) => bset.has(b)));
    const mineP = (p) => low(p.owner_email) === me;
    const cnt = {all: 0, me: 0, reps: 0};
    const shown = all.filter((p) => PC.closed || p.status === 'open').filter((p) => { cnt.all++; cnt[mineP(p) ? 'me' : 'reps']++; return PC.who === 'all' || (PC.who === 'me') === mineP(p); })
      .sort((a, b) => (a.status !== 'open') - (b.status !== 'open') || String(a.name).localeCompare(String(b.name)));
    const vBy = new Map(); for (const v of vis) { if (!vBy.has(v.account)) vBy.set(v.account, []); vBy.get(v.account).push(v); }
    const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}); };
    const stTxt = (p) => (p.status === 'open' ? '' : p.status === 'closed' ? ' · <b>Lost</b>' : p.status === 'won' ? ' · <b>Won, waiting</b>' : ' · <b>Won · customer</b>');
    const row = (p) => {
      const vs = vBy.get(p.code) || [], own = vs.filter((v) => low(v.planned_by) === me), oth = vs.length - own.length;
      return `<tr class="vp-row"><td class="l"><a href="#" data-cppr="${esc(p.code)}">${esc(p.name)}</a> <em class="vp-tag">PROSPECT</em><div class="mini">${esc(p.code)}${p.area ? ' · ' + esc(p.area) : ''}${stTxt(p)}</div></td>
        <td class="l">${p.brands.filter((b) => bset.has(b)).map((b) => `<span class="vp-br" style="--bc:${brandColour(b)}">${esc(b)}</span>`).join(' ')}</td>
        <td class="l sec">${esc(mineP(p) ? (c.self ? 'You' : c.plannerName) : p.owner_name || p.owner_email || '')}<div class="mini">${esc(stamp(p.created_at))}</div></td>
        <td class="l sec">${esc(PX().repLabel(p)) || '<span class="sub">–</span>'}</td>
        <td class="l sec">${esc([p.contact, p.phone].filter(Boolean).join(' · ')) || '<span class="sub">–</span>'}</td>
        <td class="l">${own.map((v) => `<span class="cp-ob" style="--bc:${brandColour(v.brand)}">${esc(shortD(v.visit_date))}${v.visited ? ' ✓' : ''}</span>`).join(' ') || '<span class="sub">–</span>'}${oth ? `<div class="mini">${oth} rep visit${oth === 1 ? '' : 's'}</div>` : ''}</td>
        <td class="l">${p.status === 'open' ? `<button type="button" class="btn" data-cpbook="${esc(p.code)}">📅 Book</button>` : ''}</td></tr>`;
    };
    const who = c.self ? 'me' : esc(c.plannerName);
    card.innerHTML = `<h2>Prospect accounts${c.brand ? ' · ' + esc(c.brand) : ''}</h2>
      <p class="note">Salons that aren’t customers yet on ${c.brand ? esc(c.brand) : 'your brands'}, added by ${c.self ? 'you' : esc(c.plannerName)} or by the reps. <b>📅 Book</b> picks a day and opens the same booking and planning screen as ＋ on the calendar; those visits are ${c.self ? 'yours' : esc(c.plannerName) + '’s'} and show on the call cycle below. Tap a name to open the prospect (edit, notes, close as Won or Lost).</p>
      <div class="tools"><button type="button" class="btn red" data-cpadd>＋ Add prospect</button>
        <div class="chips" role="group" aria-label="Added by">${[['all', 'All'], ['me', `Added by ${who}`], ['reps', 'Added by reps']].map(([k, l]) => `<button type="button" data-cpwho="${k}" class="${PC.who === k ? 'on' : ''}">${l} <span>${cnt[k]}</span></button>`).join('')}</div>
        <label class="vp-all"><input type="checkbox" id="cp-pclosed" ${PC.closed ? 'checked' : ''}> Show closed and won</label></div>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Prospect</th><th class="l">Brands</th><th class="l sec">Added by</th><th class="l sec">Rep</th><th class="l sec">Contact</th><th class="l">${esc(ymLabel(c.month))}</th><th class="l"></th></tr></thead><tbody>
      ${shown.map(row).join('') || `<tr><td class="l" colspan="7">No ${PC.closed ? '' : 'open '}prospects ${PC.who === 'me' ? 'added by ' + who : PC.who === 'reps' ? 'added by reps' : ''} on ${c.brand ? esc(c.brand) : 'these brands'} yet. Use <b>＋ Add prospect</b>.</td></tr>`}
      </tbody></table></div>`;
    const redraw = () => paintProspects(c, card).catch(() => {});
    card.querySelectorAll('[data-cpwho]').forEach((b) => b.onclick = () => { PC.who = b.dataset.cpwho; redraw(); });
    const cl = card.querySelector('#cp-pclosed'); if (cl) cl.onchange = (e) => { PC.closed = e.target.checked; redraw(); };
    card.querySelector('[data-cpadd]').onclick = () => PX().openAdd({onSaved: () => redraw()});
    card.querySelectorAll('[data-cppr]').forEach((a) => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); PX().openPanel(a.dataset.cppr, {onChange: () => redraw()}); });
    card.querySelectorAll('[data-cpbook]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); const cc = context(); if (cc && cc.kind === 'focus') openFor(cc, b.dataset.cpbook); });
  }

  function head(st, extra) {
    const {esc} = A(), c = st.c;
    return `<div class="cr-h"><span class="cp-day">${esc(longD(st.day))}</span><h3 id="cp-t">${extra || 'Book and plan a client'}</h3>
      <p class="cr-sub">${c.onBehalf ? 'Booking for the client’s rep: the visit goes on the rep’s call cycle and counts in the rep’s figures (recorded as booked by you).' : c.kind === 'focus' ? (c.self ? 'Your own visit: it shows only on your call cycle here, not on the rep’s.' : `Booking for ${esc(c.plannerName)} (recorded as booked by you).`) : 'Your call cycle.'}${blocked(st.day) ? '' : st.day < iso(new Date()) ? ' This day has passed: the visit can be ticked as visited straight away.' : ''}</p></div>`;
  }

  // step 1: choose the client (all of them listed, biggest first; search from 3 letters)
  function pickStep(st, m) {
    const {esc, cnt} = A(), box = m.box, {custs, pros} = st.list;
    const vBy = new Map(); for (const v of st.mine) { if (!vBy.has(v.account)) vBy.set(v.account, []); vBy.get(v.account).push(v); }
    const badge = (acc) => {
      const vs = vBy.get(acc) || [], today = vs.some((v) => v.visit_date === st.day);
      return today ? '<span class="cp-bd cp-bd-on">Booked this day</span>' : vs.length ? `<span class="cp-bd">📅 ${vs.length} this month</span>` : '<span class="cp-bd cp-bd-no">Not booked this month</span>';
    };
    const item = (x) => `<button type="button" class="cp-it${x.prospect ? ' cp-pr' : ''}" data-cpacc="${esc(x.acc)}"><span class="cp-in">${x.prospect ? '<em class="vp-tag">PROSPECT</em>' : ''}<b>${esc(x.name)}</b>
      <small>${esc(x.acc)}${x.rep ? ' · ' + esc(x.rep) : ''}${x.area ? ' · ' + esc(x.area) : ''} · ${x.brands.map((b) => `<i class="cp-dot" style="background:${brandColour(b)}"></i>${esc(b)}`).join(' ')}</small></span>${badge(x.acc)}</button>`;
    box.innerHTML = `${head(st)}
      <label class="cr-f cp-q">Client <span>pick from the list, or type ${QMIN}+ letters of the name or account to search</span>
        <input type="search" id="cp-q" autocomplete="off" placeholder="Search client or account (${QMIN}+ letters)"></label>
      <p class="cp-hint" id="cp-hint" aria-live="polite"></p>
      <div class="cp-list" id="cp-list" role="list"></div>
      <div class="cr-act">${PX() ? '<button type="button" class="btn ghost" data-cpnew title="Add a salon that isn’t a customer yet, then book it on this day">＋ New prospect</button>' : ''}<span class="sp"></span><button type="button" class="btn ghost" data-cpx>Cancel</button></div>`;
    const out = box.querySelector('#cp-list'), hint = box.querySelector('#cp-hint'), q = box.querySelector('#cp-q');
    const paint = (qq) => {
      const hit = (x) => !qq || low(x.name).includes(qq) || low(x.acc).includes(qq);
      const cs = custs.filter(hit), ps = pros.filter(hit), cShow = cs.slice(0, qq ? 400 : LIST_MAX);
      out.innerHTML = (cShow.length ? `<div class="cp-gh">Clients${qq ? '' : ', biggest buyers first'} <span>${cnt(cs.length)}</span></div>${cShow.map(item).join('')}` : '')
        + (cs.length > cShow.length ? `<p class="cp-more">Showing ${cnt(cShow.length)} of ${cnt(cs.length)}: type ${QMIN}+ letters to find the rest.</p>` : '')
        + (ps.length ? `<div class="cp-gh">Prospect accounts <span>${cnt(ps.length)}</span></div>${ps.map(item).join('')}` : '')
        + (!cs.length && !ps.length ? `<p class="cp-more">${qq ? `No clients or prospects match “${esc(qq)}”.` : 'No clients on your brands yet.'}</p>` : '');
    };
    let t;
    q.oninput = () => {
      const raw = q.value.trim();
      hint.textContent = raw && raw.length < QMIN ? `Keep typing: search starts at ${QMIN} letters.` : '';
      clearTimeout(t); t = setTimeout(() => paint(raw.length >= QMIN ? low(raw) : ''), 250);
    };
    out.onclick = (e) => {
      const b = e.target.closest('[data-cpacc]'); if (!b) return;
      const x = custs.find((y) => y.acc === b.dataset.cpacc) || pros.find((y) => y.acc === b.dataset.cpacc);
      if (x) planStep(st, m, x);
    };
    box.querySelector('[data-cpx]').onclick = closeModal;
    const nb = box.querySelector('[data-cpnew]');
    if (nb) nb.onclick = () => PX().openAdd({onSaved: async (code) => {
      if (cur !== m) return;
      try { await PX().load(true); } catch (e) { /* the form already reloaded the list */ }
      st.list = clientsFor(st.c, st.brands);
      const p = PX().get(code), x = p ? prospItem(p, new Set(st.brands)) : null;
      if (x && x.brands.length) return planStep(st, m, x);
      pickStep(st, m);
      const h = box.querySelector('#cp-hint'); if (h) h.textContent = 'Prospect added, but not on the brands of this call cycle: tick one of them on the prospect to book it here.';
    }});
    paint('');
    setTimeout(() => { if (document.body.contains(q) && window.matchMedia && !window.matchMedia('(pointer:coarse)').matches) q.focus(); }, 30);
  }

  // step 2: plan the client for the month, as on the Planning page, and book the visit on the day
  async function planStep(st, m, x) {
    const {S, sb, esc, rand, ymLabel} = A(), box = m.box, c = st.c, acc = x.acc, P = x.prospect;
    box.innerHTML = `${head(st, esc(x.name))}<div class="tc-loading">Loading ${esc(x.name)}…</div>`;
    let goals = [], parts = [], colour = [], notes = [], sug = new Map(), takers = [];
    try {
      if (!P) {
        [goals, parts, colour, notes, sug] = await Promise.all([
          pageAll(() => sb.from('client_brand_goals').select('brand,goal,updated_by').eq('account', acc).eq('month', c.month).order('brand')),
          pageAll(() => sb.from('client_account_goals').select('brand,part,goal').eq('account', acc).eq('month', c.month).order('brand').order('part')),
          pageAll(() => sb.from('account_split').select('brand').eq('account', acc).eq('kind', 'colour').order('brand')),
          pageAll(() => sb.from('client_notes').select('id,brand,body,author_email,author_name,created_at').eq('account', acc).eq('month', c.month).eq('kind', 'Plan').order('created_at').order('id')),
          suggestions(c)]);
        if (c.onBehalf) { const r = await sb.rpc('rep_takers', {p_account: acc}); if (r.error) throw r.error; takers = r.data || []; }
      } else {
        if (c.onBehalf) { const r = await sb.rpc('rep_takers', {p_account: acc}); if (r.error) throw r.error; takers = r.data || []; }
        notes = await pageAll(() => sb.from('client_notes').select('id,brand,body,author_email,author_name,created_at').eq('account', acc).eq('month', c.month).order('created_at').order('id'));
      }
    } catch (e) { if (cur === m) box.innerHTML = `${head(st, esc(x.name))}<p class="cr-err">Could not load the client’s plan: ${esc(e.message)}</p><div class="cr-act"><button type="button" class="btn ghost" data-cpback>Back</button><span class="sp"></span></div>`; const bb = box.querySelector('[data-cpback]'); if (bb) bb.onclick = () => pickStep(st, m); return; }
    if (cur !== m) return;
    const gBy = new Map(goals.map((g) => [g.brand, Number(g.goal)])), pBy = new Map(parts.map((p) => [p.brand + '|' + p.part, Number(p.goal)])), col = new Set(colour.map((r) => r.brand));
    const onDay = new Map(st.mine.filter((v) => v.account === acc && v.visit_date === st.day).map((v) => [v.brand, v]));
    const other = st.mine.filter((v) => v.account === acc && v.visit_date !== st.day);
    const one = x.brands.length === 1;
    const val = (v) => (v == null ? '' : String(v));
    // booking for the rep: the rep login(s) for each brand; the one on the Rep filter's rep code comes first
    const tBy = new Map();
    for (const t of takers) { if (!tBy.has(t.brand)) tBy.set(t.brand, []); tBy.get(t.brand).push(t); }
    if (c.person) for (const [b, ts] of tBy) {
      const codes = new Set(S.rows.filter((r) => r.account === acc && r.brand === b && r.rep === c.person).map((r) => r.rep_code));
      ts.sort((p, q) => codes.has(q.rep_code) - codes.has(p.rep_code));
    }
    const forRep = (b, v) => {
      if (!c.onBehalf || v) return '';
      const ts = tBy.get(b) || [];
      if (!ts.length) return '<small class="cp-norep">No rep login for this client and brand: assign a rep on the Reps page (More ▾).</small>';
      if (ts.length === 1) return `<small class="cp-for">For <b>${esc(ts[0].full_name || ts[0].email)}</b></small>`;
      return `<label class="cp-for">For <select class="cp-rep" data-brand="${esc(b)}" aria-label="Rep for ${esc(b)}">${ts.map((t) => `<option value="${esc(t.email)}">${esc(t.full_name || t.email)}</option>`).join('')}</select></label>`;
    };
    const brandRow = (b) => {
      const v = onDay.get(b), lock = v && v.visited, f = sug.get(acc + '|' + b) || {ly: 0, cy: null, sug: 0}, g = gBy.get(b);
      const noRep = c.onBehalf && !v && !(tBy.get(b) || []).length;
      const checked = !noRep && (v || (one && !onDay.size)) ? 'checked' : '';
      let goal = '';
      if (!P) {
        goal = col.has(b)
          ? `<div class="cp-g cp-cs"><span class="cp-gl">Goal ${esc(ymLabel(c.month))}</span><label>Main <input type="text" inputmode="decimal" class="tin cp-gi" data-brand="${esc(b)}" data-part="main" data-old="${val(pBy.get(b + '|main'))}" value="${val(pBy.get(b + '|main'))}" placeholder="–" aria-label="${esc(b)} main account goal"></label><label>Colour <input type="text" inputmode="decimal" class="tin cp-gi" data-brand="${esc(b)}" data-part="colour" data-old="${val(pBy.get(b + '|colour'))}" value="${val(pBy.get(b + '|colour'))}" placeholder="–" aria-label="${esc(b)} colour account goal"></label><small>${g != null && pBy.get(b + '|main') == null && pBy.get(b + '|colour') == null ? `Now ${rand(g)} (not split)` : ''}</small></div>`
          : `<div class="cp-g"><label><span class="cp-gl">Goal ${esc(ymLabel(c.month))}</span><input type="text" inputmode="decimal" class="tin cp-gi" data-brand="${esc(b)}" data-old="${val(g)}" value="${val(g)}" placeholder="R –" aria-label="${esc(b)} turnover goal"></label>${f.sug > 0 ? `<button type="button" class="lnk cp-use" data-cpuse="${esc(b)}" data-sug="${f.sug}">Use suggested ${rand(f.sug)}</button>` : ''}</div>`;
      }
      return `<div class="cp-br" style="--bc:${brandColour(b)}"><label class="cp-tk"><input type="checkbox" class="cp-v" value="${esc(b)}" ${checked} ${lock || noRep ? 'disabled' : ''}><span><b>${esc(b)}</b><small>${lock ? 'Visited on this day' : v ? `Booked on this day${c.onBehalf ? ' for ' + esc(v.planned_name || v.planned_by) : ''}: untick to remove` : `Book a visit on ${esc(shortD(st.day))}`}</small></span></label>${forRep(b, v)}
        ${P ? '' : `<div class="cp-fig"><span>${esc(lyLabel(c.month))} <b>${rand(f.ly)}</b></span><span>${esc(ymLabel(c.month))} so far <b>${f.cy == null ? '–' : rand(f.cy)}</b></span><span>Suggested <b>${rand(f.sug)}</b></span></div>${goal}`}</div>`;
    };
    const noteList = notes.map((n) => `<li><span class="mini">${esc(n.author_email === S.me.email ? 'You' : n.author_name || n.author_email)} · ${esc(new Date(n.created_at).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'}))}</span> ${esc(n.body)}</li>`).join('');
    box.innerHTML = `${head(st, `${P ? '<em class="vp-tag">PROSPECT</em>' : ''}${esc(x.name)}`)}
      <p class="cp-meta">${esc(acc)}${x.rep ? ' · ' + esc(x.rep) : ''}${other.length ? ` · Also booked this month: ${other.map((v) => `<span class="cp-ob" style="--bc:${brandColour(v.brand)}">${esc(shortD(v.visit_date))} ${esc(v.brand || '')}${v.visited ? ' ✓' : ''}</span>`).join(' ')}` : ''}</p>
      <p class="cr-info">${one ? '' : 'Tick the brands this visit is for: each ticked brand becomes its own visit on the call cycle. '}${P ? 'Prospects have no turnover goal until they open an account.' : `Goals are per brand for ${esc(ymLabel(c.month))}, the same goal the Planning page shows (shared with ${c.kind === 'focus' || c.onBehalf ? 'the rep' : 'your manager'}). Suggested spreads the month’s target over the clients, as on the Planning page.`}</p>
      <div class="cp-brs">${x.brands.map(brandRow).join('')}</div>
      <label class="cr-f">Plan or note for ${esc(ymLabel(c.month))} <span>saved for the brands ticked above${P ? '' : ' (or the brands you set a goal for)'}</span><textarea id="cp-note" rows="2" maxlength="4000" placeholder="e.g. present Xmas sets, check stock of colour"></textarea></label>
      ${noteList ? `<details class="cp-nl"><summary>${notes.length} note${notes.length === 1 ? '' : 's'} already saved this month</summary><ul>${noteList}</ul></details>` : ''}
      <p class="cr-err" id="cp-err" aria-live="polite"></p>
      <div class="cr-act"><button type="button" class="btn ghost" data-cpback>‹ Other client</button><span class="sp"></span><button type="button" class="btn ghost" data-cpx>Cancel</button><button type="button" class="btn red" data-cpsave>Save</button></div>`;
    const err = (t) => { const el = box.querySelector('#cp-err'); if (el) el.textContent = t; };
    box.querySelector('[data-cpback]').onclick = () => pickStep(st, m);
    box.querySelector('[data-cpx]').onclick = closeModal;
    box.querySelectorAll('[data-cpuse]').forEach((b) => b.onclick = () => { const i = box.querySelector(`input.cp-gi[data-brand="${CSS.escape(b.dataset.cpuse)}"]:not([data-part])`); if (i) { i.value = b.dataset.sug; i.classList.add('filled'); i.focus(); } });
    box.querySelector('[data-cpsave]').onclick = async (e) => {
      err('');
      const want = new Set([...box.querySelectorAll('input.cp-v:checked')].map((i) => i.value)); // a brand with no rep login is never ticked
      const toAdd = x.brands.filter((b) => want.has(b) && !onDay.has(b));
      const toDel = [...onDay.values()].filter((v) => !want.has(v.brand) && !v.visited);
      // goals: plain brand goals, and Main/Colour parts for colour accounts (the brand goal is then Main + Colour)
      const gUps = [], gDels = [], pUps = [], pDels = [], touched = new Set(); let bad = false;
      const stamp = {updated_by: S.me.email, updated_at: new Date().toISOString()};
      box.querySelectorAll('input.cp-gi').forEach((i) => {
        const v = num(i.value), old = i.dataset.old === '' ? null : Number(i.dataset.old), b = i.dataset.brand;
        if (Number.isNaN(v)) { bad = true; i.classList.add('bad'); return; }
        i.classList.remove('bad');
        if (v === old || (v != null && old != null && Math.abs(v - old) < 0.005)) return;
        touched.add(b);
        if (i.dataset.part) { if (v == null) pDels.push({brand: b, part: i.dataset.part}); else pUps.push({account: acc, month: c.month, brand: b, part: i.dataset.part, goal: v, ...stamp}); }
        else if (v == null) gDels.push(b); else gUps.push({account: acc, month: c.month, brand: b, goal: v, ...stamp});
      });
      if (bad) return err('Enter goals as rand amounts, e.g. 25000.');
      for (const b of new Set([...pUps, ...pDels].map((p) => p.brand))) {
        const part = (k) => { const i = box.querySelector(`input.cp-gi[data-brand="${CSS.escape(b)}"][data-part="${k}"]`); const v = i ? num(i.value) : null; return Number.isNaN(v) ? null : v; };
        const mv = part('main'), cv = part('colour');
        if (mv == null && cv == null) gDels.push(b); else gUps.push({account: acc, month: c.month, brand: b, goal: Math.round(((mv || 0) + (cv || 0)) * 100) / 100, ...stamp});
      }
      const body = box.querySelector('#cp-note').value.trim();
      let nBrands = [];
      if (body) {
        nBrands = want.size ? [...want] : touched.size ? [...touched] : one ? x.brands.slice() : [];
        if (!nBrands.length) return err('Tick the brand(s) this note is for.');
      }
      if (!toAdd.length && !toDel.length && !gUps.length && !gDels.length && !pUps.length && !pDels.length && !body) {
        return err(onDay.size ? 'No changes to save.' : 'Tick a brand to book the visit, or set a goal or note.');
      }
      if (toDel.length && !confirm(`Remove the ${toDel.map((v) => v.brand).join(', ')} visit on ${shortD(st.day)}? To keep a record of a change, use ↻ Change date on the call cycle instead.`)) return;
      e.target.disabled = true; err(''); e.target.textContent = 'Saving…';
      const done = [];
      try {
        const chk = (r) => { if (r && r.error) throw r.error; return r; };
        if (pUps.length) chk(await sb.from('client_account_goals').upsert(pUps));
        for (const p of pDels) chk(await sb.from('client_account_goals').delete().match({account: acc, month: c.month, brand: p.brand, part: p.part}));
        if (gUps.length) chk(await sb.from('client_brand_goals').upsert(gUps));
        if (gDels.length) chk(await sb.from('client_brand_goals').delete().eq('account', acc).eq('month', c.month).in('brand', gDels));
        if (gUps.length || gDels.length) done.push(`${gUps.length + gDels.length} goal${gUps.length + gDels.length === 1 ? '' : 's'}`);
        for (const v of toDel) chk(await sb.from('client_visits').delete().eq('id', v.id));
        if (toDel.length) done.push(`removed ${toDel.map((v) => v.brand).join(', ')}`);
        if (toAdd.length) {
          const base = {account: acc, visit_date: st.day, planned_by: c.planner, planned_name: c.plannerName || null};
          if (!c.self) base.booked_by = S.me.email;
          const repOf = (b) => { const sel = box.querySelector(`select.cp-rep[data-brand="${CSS.escape(b)}"]`), ts = tBy.get(b) || []; const t = (sel && ts.find((y) => y.email === sel.value)) || ts[0]; return t; };
          const rows = toAdd.map((brand) => { if (!c.onBehalf) return {...base, brand}; const t = repOf(brand); return {...base, brand, planned_by: t.email, planned_name: t.full_name || null}; });
          const r = await sb.from('client_visits').insert(rows).select();
          if (r.error) throw new Error(/client_visits_unique|duplicate key/i.test(r.error.message) ? 'That client already has a visit for that brand on that day.' : /weekday/i.test(r.error.message) ? 'Visits can only be on working days.' : r.error.message);
          done.push(c.onBehalf ? `booked ${rows.map((y) => `${y.brand} for ${y.planned_name || y.planned_by}`).join(', ')}` : `booked ${toAdd.join(', ')}`);
        }
        if (body) {
          chk(await sb.from('client_notes').insert(nBrands.map((brand) => ({account: acc, month: c.month, brand, kind: 'Plan', body, author_email: S.me.email, author_name: S.me.full_name || null}))));
          done.push('plan note');
        }
      } catch (ex) {
        e.target.disabled = false; e.target.textContent = 'Save';
        const msg = window.TCPlan && window.TCPlan.goalError ? window.TCPlan.goalError(ex) : ex.message;
        err(`Not saved${done.length ? ' (already saved: ' + done.join(', ') + ')' : ''}: ${msg}`);
        if (done.length) sugCache.key = '';
        return;
      }
      closeModal();
      toast(`${x.name}, ${shortD(st.day)}: saved ${done.join(', ')}.`);
      refresh(c);
    };
  }
  const lyLabel = (k) => { const [y, mo] = k.split('-').map(Number); return A().ymLabel(`${y - 1}-${pad(mo)}`); };

  // ---------- wiring ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.cp-add'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const c = context(); if (!c) return;
    open(c, b.dataset.cpday);
  }, true);
  const css = document.createElement('style');
  css.textContent = '.cc-dh .cp-add{margin-left:auto;flex:none;width:26px;height:26px;border-radius:50%;border:1.5px solid #000;background:#fff;color:#000;font:inherit;font-size:1.05rem;font-weight:700;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;transition:background .15s,color .15s,border-color .15s,transform .15s}' +
    '.cc-dh i+.cp-add{margin-left:.35rem}.cc-dh .cp-add:hover,.cc-dh .cp-add:focus-visible{background:var(--red,#F9423A);border-color:var(--red,#F9423A);color:#fff;transform:scale(1.08)}' +
    '@media (pointer:coarse){.cc-dh .cp-add{width:32px;height:32px}}' +
    '.cp-box{max-width:640px}.cp-day{display:inline-block;background:#000;color:#fff;font-size:.7rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:.15rem .5rem;border-radius:2px;margin-bottom:.35rem}' +
    '.cp-q input{font-size:16px}.cp-hint{font-size:.78rem;color:#6b5000;min-height:1em;margin:.1rem 0}.cp-list{max-height:min(55vh,28rem);overflow:auto;border:1px solid #E5E5E5;border-radius:6px;-webkit-overflow-scrolling:touch}' +
    '.cp-gh{position:sticky;top:0;z-index:1;background:#f6f6f6;font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:.35rem .6rem;border-bottom:1px solid #E5E5E5}.cp-gh span{font-weight:400;color:#4A4A4A;margin-left:.3rem}' +
    '.cp-it{display:flex;width:100%;align-items:center;gap:.6rem;text-align:left;font:inherit;background:#fff;border:0;border-bottom:1px solid #EFEFEF;padding:.55rem .6rem;min-height:48px;cursor:pointer}.cp-it:hover,.cp-it:focus-visible{background:#fff4f3}' +
    '.cp-it.cp-pr{box-shadow:inset 4px 0 0 #F9423A}.cp-in{flex:1;min-width:0;display:flex;flex-direction:column}.cp-in b{font-size:.92rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cp-in small{font-size:.72rem;color:#4A4A4A;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.cp-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin:0 .2rem 0 .1rem;vertical-align:0}.cp-bd{flex:none;font-size:.68rem;font-weight:700;padding:.12rem .4rem;border-radius:3px;background:#eee;color:#333;white-space:nowrap}.cp-bd-on{background:#000;color:#fff}.cp-bd-no{background:#fff;border:1px dashed #999;color:#4A4A4A;font-weight:400}' +
    '.cp-more{font-size:.8rem;color:#4A4A4A;padding:.5rem .6rem;margin:0}.cp-meta{font-size:.8rem;color:#4A4A4A;margin:-.3rem 0 .5rem}.cp-ob{display:inline-block;background:var(--bc);color:#fff;border-radius:3px;padding:0 .35rem;margin:.1rem .1rem 0 0;font-size:.72rem;white-space:nowrap}' +
    '.cp-brs{display:flex;flex-direction:column;gap:.5rem;margin:.4rem 0 .7rem}.cp-br{border:1px solid #ddd;border-left:6px solid var(--bc);border-radius:6px;padding:.5rem .6rem;display:flex;flex-direction:column;gap:.4rem}' +
    '.cp-tk{display:flex;align-items:center;gap:.6rem;cursor:pointer;min-height:36px}.cp-tk input{width:22px;height:22px;margin:0;accent-color:var(--bc);flex:none}.cp-tk span{display:flex;flex-direction:column}.cp-tk small{font-size:.72rem;color:#4A4A4A}.cp-br:has(.cp-v:checked){background:color-mix(in srgb,var(--bc) 8%,#fff)}' +
    '.cp-fig{display:flex;flex-wrap:wrap;gap:.2rem .9rem;font-size:.76rem;color:#4A4A4A}.cp-fig b{color:#000}' +
    '.cp-g{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .7rem}.cp-g label{display:inline-flex;align-items:center;gap:.35rem;font-size:.78rem}.cp-gl{font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em}' +
    '.cp-gi{width:8rem;font:inherit;font-size:16px;padding:.35rem .45rem;min-height:36px;border:1px solid #999;border-radius:4px;text-align:right}.cp-cs .cp-gi{width:6.5rem}.cp-gi.bad{border-color:var(--red,#F9423A);outline:1px solid var(--red,#F9423A)}.cp-gi.filled{background:#fff8e1}.cp-g small{font-size:.72rem;color:#6b5000}' +
    '.cp-for{font-size:.76rem;color:#4A4A4A;display:inline-flex;align-items:center;gap:.35rem;margin-left:2rem}.cp-for select{font:inherit;font-size:16px;padding:.2rem}.cp-norep{font-size:.74rem;color:#a1150e;margin-left:2rem}' +
    '.cp-dgrid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin:.3rem 0 .6rem}.cp-dh{font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;text-align:center}' +
    '.cp-dd{position:relative;font:inherit;font-size:.95rem;min-height:44px;border:1px solid #ccc;border-radius:6px;background:#fff;cursor:pointer}.cp-dd:hover:not([disabled]){border-color:var(--red,#F9423A);color:var(--red,#F9423A)}.cp-dd[disabled]{background:repeating-linear-gradient(45deg,#f6f6f6,#f6f6f6 6px,#fff 6px,#fff 12px);color:#aaa;cursor:default}' +
    '.cp-dd-adm{background:#f3f3f3}.cp-dd-t{outline:2px solid #000;outline-offset:-2px}.cp-dd-on{border-color:#000;font-weight:700}.cp-dd i{position:absolute;left:50%;bottom:4px;width:6px;height:6px;margin-left:-3px;border-radius:50%;background:var(--red,#F9423A)}' +
    '#cp-pcard .tools{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:.3rem 0 .6rem}#cp-pcard .chips{margin:0}#cp-pcard td{vertical-align:top}' +
    '.cp-use{font-size:.78rem}.cp-box textarea#cp-note{font:inherit;font-size:16px;padding:.45rem;border:1px solid #999;border-radius:4px}' +
    '.cp-nl{font-size:.82rem;margin:.2rem 0 .4rem}.cp-nl summary{cursor:pointer;font-weight:700}.cp-nl ul{list-style:none;margin:.3rem 0 0;padding:0;max-height:10rem;overflow:auto}.cp-nl li{border-top:1px dotted #ddd;padding:.25rem 0;white-space:pre-wrap}.cp-nl .mini{display:block}' +
    '@media (max-width:600px){.cp-box{padding:12px}.cp-it{padding:.6rem .5rem}.cp-bd{display:none}.cp-it .cp-bd-on{display:inline-block}.cp-gi{width:7rem}}';
  document.head.appendChild(css);
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => { tick = null; try { decorate(); } catch (e) { /* the ＋ is optional */ } }, 60);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCCyclePlus = {context, open, suggestions};
})();
