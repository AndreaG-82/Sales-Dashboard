/* Twincare Sales Dashboard: Prospecting tab (after Follow-up, in the main tab bar for everyone but educators).
   Dec 2026: the Prospects list and the salon map (mapnav.js / map.html) are one tab, with a Prospects | Map switch at
   the top; the last view chosen is remembered on that device. The map no longer has its own tab or More item.
   Everyone sees all the prospect accounts they can access (database rule, as on the Call cycle: reps see the prospects
   they added or that are on their rep codes; managers, executives and admins see the prospects on their brands), with
   status, brands, rep, who added it, visits made, last visit and next booked visit. Search, status and brand filters
   (plus a rep filter for managers). Click a prospect to open its page (prospects.js): details, visits, notes, close as
   Won or Lost. "＋ Add prospect" works for everyone.
   Managers, executives and admins tick prospects to:
   - Reassign: to a rep working on the prospect's brands, or "No rep" (database: reassign_prospects, same rep rule as
     the prospect form). Bookings already made stay where they are.
   - Delete: the prospect leaves every list (this page, Call cycle, Focus doors, the ＋ booking list); its future bookings
     that aren't visited yet are cancelled; visits already made, call reports and notes stay, so calls made keep counting
     (database: delete_prospects, status 'deleted'; a deleted prospect can't be booked, edited or reopened).
   Prospects already linked to a customer can't be reassigned or deleted. Only prospects whose brands are all the
   user's own can be changed.
   Uses window.TCApp, TCProspects. */
(() => {
  'use strict';
  const A = () => window.TCApp, PX = () => window.TCProspects;
  const VKEY = 'tc-prospecting-view';
  const savedView = () => { try { return localStorage.getItem(VKEY) === 'map' ? 'map' : 'list'; } catch (e) { return 'list'; } };
  const P = {open: false, view: savedView(), st: 'open', q: '', rep: '', sel: new Set(), vis: new Map(), sort: {k: 'name', d: 1}, msg: '', bad: false};
  const MGR = ['manager', 'executive', 'admin'];
  const isMgr = () => MGR.includes(A().S.me.role);
  const pad = (n) => String(n).padStart(2, '0');
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dShort = (s) => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}) : '');
  // table dates: "3 Dec" this year, "3 Dec 2025" otherwise (keeps the columns narrow)
  const dTab = (s) => { if (!s) return ''; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return d.toLocaleDateString('en-ZA', d.getFullYear() === new Date().getFullYear() ? {day: 'numeric', month: 'short'} : {day: 'numeric', month: 'short', year: 'numeric'}); };
  const low = (t) => String(t || '').toLowerCase();
  const ST = {open: 'Open', won: 'Won · waiting', converted: 'Won · customer', closed: 'Lost'};
  const stGroup = (s) => (s === 'won' || s === 'converted' ? 'won' : s === 'closed' ? 'lost' : 'open');

  // ---------- deleted prospects leave every list (Call cycle card, Focus doors, ＋ booking list, this page) ----------
  // scope() keeps them so past visits on the call cycle still show the salon's name.
  function wrapPX() {
    const px = PX(); if (!px || px.__del) return;
    const lf = px.listFor; px.listFor = function (...a) { return lf.apply(this, a).filter((p) => p.status !== 'deleted'); };
    px.__del = true;
  }
  wrapPX();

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
  async function loadVisits() {
    const vs = await pageAll(() => A().sb.from('client_visits').select('id,account,visit_date,visited').like('account', 'PRSP-%').order('id'));
    const t = todayIso(), m = new Map();
    for (const v of vs) {
      const x = m.get(v.account) || {n: 0, done: 0, last: '', next: '', ahead: 0};
      x.n++;
      if (v.visited) { x.done++; if (v.visit_date > x.last) x.last = v.visit_date; }
      else if (v.visit_date >= t) { x.ahead++; if (!x.next || v.visit_date < x.next) x.next = v.visit_date; }
      m.set(v.account, x);
    }
    P.vis = m;
  }
  const visOf = (code) => P.vis.get(code) || {n: 0, done: 0, last: '', next: '', ahead: 0};
  const myBrandSet = () => new Set(A().S.rows.map((r) => r.brand));
  // a manager can change a prospect when all its brands are theirs and it isn't a customer yet
  const canManage = (p) => { if (!isMgr() || p.status === 'converted') return false; const mine = myBrandSet(); return p.brands.length > 0 && p.brands.every((b) => mine.has(b)); };
  function repsFor(brands) {
    const set = new Set(brands), m = new Map();
    for (const r of A().S.rows) if (r.rep_code && r.rep_code !== 'NOREP' && set.has(r.brand) && !m.has(r.rep_code)) m.set(r.rep_code, r.rep);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
  }
  const all = () => (PX() ? PX().listFor('') : []);

  function filtered(list) {
    const q = low(P.q).trim();
    return list.filter((p) => {
      if (P.rep) { const r = p.rep_code ? PX().repLabel(p) : ''; if (P.rep === '__none' ? !!r : r !== P.rep) return false; }
      if (q.length >= 2 && ![p.name, p.code, p.area, p.contact, p.phone, p.email, PX().repLabel(p), p.owner_name, p.brands.join(' ')].some((x) => low(x).includes(q))) return false;
      return true;
    });
  }
  const SORTS = {
    name: (a, b) => a.name.localeCompare(b.name),
    status: (a, b) => (ST[a.status] || '').localeCompare(ST[b.status] || '') || a.name.localeCompare(b.name),
    rep: (a, b) => String(PX().repLabel(a) || '~').localeCompare(String(PX().repLabel(b) || '~')) || a.name.localeCompare(b.name),
    added: (a, b) => String(a.created_at).localeCompare(String(b.created_at)),
    visits: (a, b) => visOf(a.code).done - visOf(b.code).done,
    last: (a, b) => (visOf(a.code).last || '0').localeCompare(visOf(b.code).last || '0'),
    next: (a, b) => (visOf(a.code).next || '9').localeCompare(visOf(b.code).next || '9')
  };

  // ---------- toast (shares the call report's toast) ----------
  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 6000);
  }

  // ---------- the tab ----------
  function injectTab() {
    const nav = document.querySelector('#app nav.tabs');
    if (!nav || nav.dataset.edu === '1') return;
    const fu = nav.querySelector('[data-tab="followup"]'); if (!fu) return;
    let b = nav.querySelector('[data-ptab]');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.dataset.ptab = 'prospects'; b.textContent = 'Prospecting';
      b.onclick = () => openTab();
    }
    if (fu.nextElementSibling !== b) fu.after(b); // always straight after Follow-up
    if (P.open && A().S.tab === 'prospects') mark();
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((x) => { const on = x.dataset.ptab === 'prospects'; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
  // any other tab or More item leaves this page
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('nav.tabs button');
    if (x && !x.dataset.ptab && !x.classList.contains('tc-more-btn')) P.open = false;
  }, true);
  function openTab() {
    const {S} = A();
    P.open = true; S.tab = 'prospects'; S.client = null; P.sel.clear(); P.msg = ''; mark();
    const main = document.getElementById('main'); main.onclick = null;
    render(main, true);
  }

  // ---------- page ----------
  let busy = false;
  async function render(main, fresh) {
    const {S, esc} = A();
    if (P.view === 'map') { paintMap(main); return; }
    if (busy) return; busy = true;
    if (fresh || !document.getElementById('pm-root')) main.innerHTML = '<div class="tc-loading" id="pm-root">Loading prospects…</div>';
    try {
      wrapPX();
      if (!PX()) throw new Error('Prospects are not available.');
      await Promise.all([PX().load(true), loadVisits()]);
    } catch (e) { busy = false; if (P.open && S.tab === 'prospects') main.innerHTML = `<p class="msg err">Could not load prospects: ${esc(e.message || String(e))}</p>`; return; }
    busy = false;
    if (!P.open || S.tab !== 'prospects' || P.view !== 'list') return;
    paint(main);
  }

  // ---------- Prospects | Map switch ----------
  const switchHtml = () => `<div class="pm-switch" role="tablist" aria-label="Prospecting view">
      <button type="button" role="tab" data-pview="list" aria-selected="${P.view === 'list'}" class="${P.view === 'list' ? 'on' : ''}">📋 Prospects</button>
      <button type="button" role="tab" data-pview="map" aria-selected="${P.view === 'map'}" class="${P.view === 'map' ? 'on' : ''}">🗺 Map</button></div>`;
  function bindSwitch(main) {
    main.querySelectorAll('[data-pview]').forEach((b) => b.onclick = () => {
      const v = b.dataset.pview; if (v === P.view) return;
      P.view = v; try { localStorage.setItem(VKEY, v); } catch (e) { /* private browsing: just not remembered */ }
      P.sel.clear(); render(main, true);
    });
  }
  function paintMap(main) {
    main.innerHTML = `<div id="pm-root" class="pm-maproot">${switchHtml()}<div id="pm-map"></div></div>`;
    bindSwitch(main);
    if (window.TCMapTab && window.TCMapTab.paint) window.TCMapTab.paint(main.querySelector('#pm-map'));
    else main.querySelector('#pm-map').innerHTML = '<p class="msg err">The map isn’t available right now. Refresh the page and try again.</p>';
  }

  function paint(main) {
    const {S, esc, cnt, brandChips, bindChips, countUp} = A();
    const mgr = isMgr(), brands = [...myBrandSet()].sort((a, b) => a.localeCompare(b));
    const base = filtered(all());
    const n = {open: 0, won: 0, lost: 0, nobook: 0};
    for (const p of base) { const g = stGroup(p.status); n[g]++; if (g === 'open' && !visOf(p.code).ahead) n.nobook++; }
    const reps = [...new Set(all().map((p) => (p.rep_code ? PX().repLabel(p) : '')).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const chip = (k, t, c) => `<button type="button" data-pst="${k}" class="${P.st === k ? 'on' : ''}" aria-pressed="${P.st === k}">${t} <span>${cnt(c)}</span></button>`;
    main.innerHTML = `<div id="pm-root">${switchHtml()}
      <section><p class="sub">${mgr ? 'All prospect accounts on your brands' : 'All your prospect accounts'}: salons that aren’t customers yet. Click a prospect to open its page (details, visits, notes, close as Won or Lost). Book visits on the <b>Call cycle</b>.${mgr ? ' Tick prospects to <b>reassign</b> them to a rep or <b>delete</b> them.' : ''}</p></section>
      <div class="filters">
        <label>Search <input type="search" id="pm-q" value="${esc(P.q)}" placeholder="Salon, area, contact, code…" autocomplete="off"></label>
        ${mgr ? `<label>Rep <select id="pm-rep"><option value="">All reps</option><option value="__none" ${P.rep === '__none' ? 'selected' : ''}>No rep</option>${reps.map((r) => `<option ${r === P.rep ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></label>` : ''}
        ${P.q || P.rep ? '<button type="button" class="btn red" id="pm-clear">Clear filters</button>' : ''}
      </div>
      ${brandChips(brands)}
      <section class="kpis">
        <div class="kpi"><div class="kl">Open prospects</div><div class="kv">${cnt(n.open)}</div><div class="ks">${cnt(n.nobook)} with no visit booked ahead</div></div>
        <div class="kpi"><div class="kl">Won</div><div class="kv">${cnt(n.won)}</div><div class="ks">opened an account</div></div>
        <div class="kpi"><div class="kl">Lost</div><div class="kv">${cnt(n.lost)}</div><div class="ks">not interested for now</div></div>
        <div class="kpi"><div class="kl">All prospects</div><div class="kv">${cnt(base.length)}</div><div class="ks">in this view</div></div>
      </section>
      <section class="card"><h2>Prospects</h2>
        <div class="tools pm-tools"><div class="chips" role="group" aria-label="Status">${chip('open', 'Open', n.open)}${chip('won', 'Won', n.won)}${chip('lost', 'Lost', n.lost)}${chip('all', 'All', base.length)}</div>
          <span class="sp"></span><button type="button" class="btn red" id="pm-add">＋ Add prospect</button></div>
        <p class="msg${P.bad ? ' err' : ''}" id="pm-msg" aria-live="polite">${esc(P.msg)}</p>
        ${mgr ? '<div class="pm-bulk" id="pm-bulk" hidden></div>' : ''}
        <div id="pm-table"></div>
      </section></div>`;
    bindSwitch(main);
    bindChips(main, () => { P.sel.clear(); paint(main); });
    main.querySelectorAll('[data-pst]').forEach((b) => b.onclick = () => { P.st = b.dataset.pst; P.sel.clear(); paint(main); });
    const q = main.querySelector('#pm-q'); let t;
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => { P.q = q.value; drawTable(main); }, 200); };
    const rs = main.querySelector('#pm-rep'); if (rs) rs.onchange = () => { P.rep = rs.value; P.sel.clear(); paint(main); };
    const cl = main.querySelector('#pm-clear'); if (cl) cl.onclick = () => { P.q = ''; P.rep = ''; P.sel.clear(); paint(main); };
    main.querySelector('#pm-add').onclick = () => PX().openAdd({onSaved: () => { P.msg = ''; render(main); }});
    drawTable(main);
    countUp(main);
  }

  function shownList() {
    const list = filtered(all()).filter((p) => P.st === 'all' || stGroup(p.status) === P.st);
    const f = SORTS[P.sort.k] || SORTS.name;
    return list.sort((a, b) => P.sort.d * f(a, b) || a.name.localeCompare(b.name));
  }

  function drawTable(main) {
    const {esc, cnt} = A(), mgr = isMgr(), box = main.querySelector('#pm-table'); if (!box) return;
    const list = shownList();
    for (const c of [...P.sel]) if (!list.some((p) => p.code === c)) P.sel.delete(c); // keep only ticked rows still shown
    const ableAll = list.filter(canManage);
    const th = (k, label, cls = '') => `<th class="${cls}${P.sort.k === k ? ' sorted' : ''}" data-psort="${k}" aria-sort="${P.sort.k === k ? (P.sort.d > 0 ? 'ascending' : 'descending') : 'none'}">${label}${P.sort.k === k ? (P.sort.d > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const row = (p) => {
      const v = visOf(p.code), ok = canManage(p), rep = p.rep_code ? PX().repLabel(p) : '';
      return `<tr class="vp-row${P.sel.has(p.code) ? ' pm-on' : ''}" data-pcode="${esc(p.code)}">
        ${mgr ? `<td class="pm-ck">${ok ? `<input type="checkbox" data-psel="${esc(p.code)}" ${P.sel.has(p.code) ? 'checked' : ''} aria-label="Select ${esc(p.name)}">` : `<span class="sub" title="${p.status === 'converted' ? 'Already a customer' : 'Has a brand that isn’t yours'}">–</span>`}</td>` : ''}
        <td class="l pm-name"><a href="#" data-popen="${esc(p.code)}">${esc(p.name)}</a>${(() => { const d = [p.code, p.contact, p.area].filter(Boolean).join(' · '); return `<div class="mini pm-det" title="${esc(d)}">${esc(d)}</div>`; })()}</td>
        <td class="l pm-stc"><span class="pm-st pm-${stGroup(p.status)}">${esc(ST[p.status] || p.status)}</span>${p.status === 'won' && p.evolution_account ? `<div class="mini">${esc(p.evolution_account)}</div>` : p.status === 'converted' && p.converted_to ? `<div class="mini">${esc(p.converted_to)}</div>` : ''}</td>
        <td class="l pm-br" data-k="Brands">${esc(p.brands.join(', '))}</td>
        <td class="l pm-rep" data-k="Rep">${rep ? esc(rep) : '<span class="sub">No rep</span>'}</td>
        <td class="l sec pm-md pm-add">${esc(dTab(p.created_at))}<div class="mini">${esc(p.owner_name || p.owner_email || '')}</div></td>
        <td class="pm-vn" data-k="Visits">${cnt(v.done)}</td>
        <td class="l pm-dt" data-k="Last visit">${v.last ? esc(dTab(v.last)) : '<span class="sub">–</span>'}</td>
        <td class="l pm-dt" data-k="Next visit">${v.next ? `${esc(dTab(v.next))}${v.ahead > 1 ? `<div class="mini">+${v.ahead - 1} more</div>` : ''}` : stGroup(p.status) === 'open' ? '<span class="pm-none">None</span>' : '<span class="sub">–</span>'}</td></tr>`;
    };
    box.innerHTML = `<p class="note">${cnt(list.length)} prospect${list.length === 1 ? '' : 's'}${P.q.trim().length >= 2 ? ` matching “${esc(P.q.trim())}”` : ''}. Visits = visits made; Next visit = the next booked date (None = nothing booked yet). Click a column heading to sort.</p>
      <div class="scroll"><table class="t pm-t${mgr ? ' pm-m' : ''}"><thead><tr>
        ${mgr ? `<th class="pm-ck">${ableAll.length ? `<input type="checkbox" id="pm-all" aria-label="Select all shown" ${ableAll.length && ableAll.every((p) => P.sel.has(p.code)) ? 'checked' : ''}>` : ''}</th>` : ''}
        ${th('name', 'Prospect', 'l')}${th('status', 'Status', 'l')}<th class="l">Brands</th>${th('rep', 'Rep', 'l')}${th('added', 'Added', 'l sec pm-md')}${th('visits', 'Visits')}${th('last', 'Last visit', 'l')}${th('next', 'Next visit', 'l')}
      </tr></thead><tbody>${list.map(row).join('') || `<tr><td class="l" colspan="${mgr ? 9 : 8}">No ${P.st === 'all' ? '' : P.st === 'open' ? 'open ' : P.st === 'won' ? 'won ' : 'lost '}prospects in this view${P.q || P.rep ? ' with these filters' : ''}. Use <b>＋ Add prospect</b> to add one.</td></tr>`}</tbody></table></div>`;
    box.querySelectorAll('[data-popen]').forEach((a) => a.onclick = (e) => { e.preventDefault(); PX().openPanel(a.dataset.popen, {onChange: () => render(main)}); });
    box.querySelectorAll('[data-psort]').forEach((h) => h.onclick = () => { const k = h.dataset.psort; P.sort = {k, d: P.sort.k === k ? -P.sort.d : k === 'visits' || k === 'last' || k === 'added' ? -1 : 1}; drawTable(main); });
    box.querySelectorAll('[data-psel]').forEach((c) => c.onchange = () => { if (c.checked) P.sel.add(c.dataset.psel); else P.sel.delete(c.dataset.psel); c.closest('tr').classList.toggle('pm-on', c.checked); syncAll(box, ableAll); drawBulk(main); });
    const allc = box.querySelector('#pm-all');
    if (allc) allc.onchange = () => { for (const p of ableAll) { if (allc.checked) P.sel.add(p.code); else P.sel.delete(p.code); } drawTable(main); };
    drawBulk(main);
  }
  function syncAll(box, able) { const a = box.querySelector('#pm-all'); if (a) a.checked = able.length > 0 && able.every((p) => P.sel.has(p.code)); }

  // ---------- reassign / delete (managers, executives, admins) ----------
  function drawBulk(main) {
    const {esc, cnt} = A(), bar = main.querySelector('#pm-bulk'); if (!bar) return;
    const picked = all().filter((p) => P.sel.has(p.code));
    if (!picked.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    const reps = repsFor([...new Set(picked.flatMap((p) => p.brands))]);
    const ahead = picked.reduce((s, p) => s + visOf(p.code).ahead, 0);
    bar.hidden = false;
    bar.innerHTML = `<b>${cnt(picked.length)} selected</b>
      <label class="pm-to">Reassign to <select id="pm-to"><option value="">Choose a rep…</option><option value="__none">No rep (stays with whoever added it)</option>${reps.map(([c, nm]) => `<option value="${esc(c)}">${esc(nm)} (${esc(c)})</option>`).join('')}</select></label>
      <button type="button" class="btn" id="pm-reassign" disabled>Reassign</button>
      <span class="sp"></span>
      <button type="button" class="btn ghost pm-del" id="pm-delete">Delete${picked.length > 1 ? ` ${cnt(picked.length)}` : ''}</button>
      <button type="button" class="lnk" id="pm-none">Clear selection</button>`;
    const to = bar.querySelector('#pm-to'), rb = bar.querySelector('#pm-reassign');
    to.onchange = () => { rb.disabled = !to.value; };
    bar.querySelector('#pm-none').onclick = () => { P.sel.clear(); drawTable(main); };
    rb.onclick = async () => {
      const code = to.value === '__none' ? null : to.value, who = code ? to.options[to.selectedIndex].text : 'No rep';
      if (!confirm(`Reassign ${picked.length === 1 ? picked[0].name : picked.length + ' prospects'} to ${who}?\n\nThat rep sees ${picked.length === 1 ? 'it' : 'them'} and can book ${picked.length === 1 ? 'it' : 'them'}. Visits already booked stay where they are.`)) return;
      rb.disabled = true;
      const {data, error} = await A().sb.rpc('reassign_prospects', {p_codes: picked.map((p) => p.code), p_rep_code: code});
      if (error) { rb.disabled = false; return setMsg(main, 'Not reassigned: ' + error.message, true); }
      done(main, data, `Reassigned ${cnt(data.done)} prospect${data.done === 1 ? '' : 's'} to ${who}.`);
    };
    bar.querySelector('#pm-delete').onclick = async (e) => {
      const names = picked.slice(0, 8).map((p) => '• ' + p.name).join('\n') + (picked.length > 8 ? `\n…and ${picked.length - 8} more` : '');
      if (!confirm(`Delete ${picked.length === 1 ? 'this prospect' : picked.length + ' prospects'}?\n\n${names}\n\n${picked.length === 1 ? 'It' : 'They'} leave every list and can’t be booked again.${ahead ? ` ${ahead} future booking${ahead === 1 ? ' is' : 's are'} cancelled.` : ''} Visits already made, call reports and notes stay, so calls made keep counting.\n\nThis can’t be undone from the dashboard.`)) return;
      e.target.disabled = true;
      const {data, error} = await A().sb.rpc('delete_prospects', {p_codes: picked.map((p) => p.code)});
      if (error) { e.target.disabled = false; return setMsg(main, 'Not deleted: ' + error.message, true); }
      done(main, data, `Deleted ${cnt(data.done)} prospect${data.done === 1 ? '' : 's'}${data.cancelled ? `; ${cnt(data.cancelled)} future booking${data.cancelled === 1 ? '' : 's'} cancelled` : ''}.`);
    };
  }
  function setMsg(main, t, bad) { P.msg = t; P.bad = !!bad; const m = main.querySelector('#pm-msg'); if (m) { m.textContent = t; m.className = 'msg' + (bad ? ' err' : ''); } }
  function done(main, data, text) {
    const sk = (data && data.skipped) || [];
    const nm = (c) => (PX().get(c) || {}).name || c;
    const extra = sk.length ? ` Not changed: ${sk.map((s) => `${nm(s.code)} (${s.reason})`).join('; ')}.` : '';
    P.sel.clear(); P.msg = text + extra; P.bad = !!sk.length && !(data && data.done);
    toast(text);
    render(main);
  }

  // ---------- a deleted prospect opened from an old visit: read-only, marked deleted ----------
  function patchPanel(ov) {
    if (ov.querySelector('.pm-delnote')) return;
    const sub = ov.querySelector('.cr-h .cr-sub'); if (!sub) return;
    const code = (sub.textContent.match(/PRSP-\d+/) || [])[0]; if (!code) return;
    const p = PX() && PX().get(code); if (!p || p.status !== 'deleted') return;
    const {esc} = A();
    sub.insertAdjacentHTML('afterend', `<p class="cr-err pm-delnote">Deleted on ${esc(dShort(p.deleted_at))}${p.deleted_by ? ' by ' + esc(p.deleted_by) : ''}. Its past visits stay on the call cycle; it can’t be booked or changed.</p>`);
    ov.querySelectorAll('[data-pp="edit"],[data-pp="conv-open"],[data-pp="reopen"],.pr-addnote,.pr-conv').forEach((x) => x.remove());
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.id = 'pm-css';
  css.textContent = '.pm-switch{display:inline-flex;margin:0 0 .9rem;border:1px solid #000;border-radius:999px;padding:3px;background:#fff;gap:2px}' +
    '.pm-switch button{font:inherit;font-size:.82rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;min-height:40px;padding:.4rem 1.15rem;border:0;border-radius:999px;background:transparent;color:#000;cursor:pointer;transition:background .18s ease,color .18s ease}' +
    '.pm-switch button.on{background:#F9423A;color:#fff}@media (hover:hover){.pm-switch button:not(.on):hover{background:#F0EEE9}}' +
    '.pm-switch button:focus-visible{outline:2px solid #F9423A;outline-offset:2px}.pm-maproot .pm-switch{margin-bottom:.6rem}' +
    '@media (max-width:700px){.pm-switch{display:flex;width:100%}.pm-switch button{flex:1}}@media (prefers-reduced-motion:reduce){.pm-switch button{transition:none}}' +
    '.pm-tools{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .8rem}.pm-tools .chips{margin:0}.pm-tools .sp{flex:1}' +
    '.pm-st{display:inline-block;font-size:.68rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:.15rem .5rem;border-radius:2px;white-space:nowrap}' +
    '.pm-st.pm-open{background:#fff;color:#000;border:1px solid #000}.pm-st.pm-won{background:#1f5c2e;color:#fff}.pm-st.pm-lost{background:#000;color:#fff}' +
    '.pm-none{font-size:.78rem;color:#a1150e;font-weight:700}' +
    '.pm-t th[data-psort]{cursor:pointer;user-select:none}.pm-t th.sorted{color:#000}.pm-t td.pm-ck,.pm-t th.pm-ck{width:2.4rem;text-align:center}.pm-t input[type=checkbox]{width:20px;height:20px;accent-color:#F9423A;margin:0;cursor:pointer}' +
    '.pm-t tr.pm-on>td{background:rgba(249,66,58,.1)}.pm-t a[data-popen]{color:#000;font-weight:700}' +
    '.pm-bulk{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .8rem;margin:.3rem 0 .6rem;padding:.55rem .75rem;background:#fff;border:1px solid #000;border-left:4px solid #F9423A;box-shadow:0 10px 24px -16px rgba(0,0,0,.5);animation:pmIn .18s ease-out}' +
    '.pm-bulk[hidden]{display:none}.pm-bulk .sp{flex:1}.pm-to{display:inline-flex;align-items:center;gap:.4rem;font-size:.85rem;font-weight:700}' +
    '.pm-to select{font:inherit;font-weight:400;font-size:16px;min-height:38px;padding:.25rem .5rem;border:1px solid #999;border-radius:4px;max-width:18rem}' +
    '.pm-bulk .btn{min-height:38px}.pm-bulk .pm-del{color:#a1150e;border-color:#a1150e}.pm-bulk .lnk{background:none;border:0;color:#000;text-decoration:underline;cursor:pointer;font:inherit;font-size:.85rem}' +
    '#pm-q{font-size:16px;min-width:14rem}' +
    'table.t.pm-t{table-layout:auto;width:100%}table.t.pm-t td{white-space:normal;vertical-align:top}table.t.pm-t th{white-space:nowrap}' +
    'table.t.pm-t td.pm-name{min-width:11rem;max-width:22rem}.pm-t .pm-det{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:22rem}' +
    'table.t.pm-t td.pm-br,table.t.pm-t td.pm-rep{min-width:6rem;max-width:12rem;overflow-wrap:anywhere}table.t.pm-t td.pm-add{min-width:6.5rem}' +
    'table.t.pm-t td.pm-dt{white-space:nowrap}table.t.pm-t td.pm-ck{white-space:nowrap}' +
    '@media (max-width:1100px){.pm-t .pm-md{display:none}table.t.pm-t td.pm-name{max-width:15rem}.pm-t .pm-det{max-width:15rem}table.t.pm-t td.pm-br,table.t.pm-t td.pm-rep{max-width:9rem}table.t.pm-t td,table.t.pm-t th{padding-left:.35rem;padding-right:.35rem}}' +
    // phones: each prospect becomes a stacked card (no sideways scrolling)
    '@media (max-width:700px){.pm-t thead{display:none}table.t.pm-t,.pm-t tbody{display:block;width:100%}' +
    '  .pm-t tr{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .9rem;position:relative;padding:.65rem .4rem;border-bottom:1px solid var(--line,#E5E5E5)}.pm-t.pm-m tr{padding-left:2.4rem}' +
    '  table.t.pm-t td{display:block;border:0;padding:0;text-align:left;position:static;box-shadow:none;background:none;min-width:0;max-width:none}' +
    '  table.t.pm-t td.sec{display:none}table.t.pm-t td.pm-ck{position:absolute;left:.45rem;top:.7rem;width:auto}' +
    '  table.t.pm-t td.pm-name{flex:1 1 55%;max-width:none}.pm-t .pm-det{max-width:100%}table.t.pm-t td.pm-stc{flex:0 0 auto;margin-left:auto}' +
    '  table.t.pm-t td[data-k]{flex:0 1 auto;font-size:.78rem}table.t.pm-t td.pm-br{flex-basis:100%}' +
    '  table.t.pm-t td[data-k]::before{content:attr(data-k) \" \";font-size:.62rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#4A4A4A}' +
    '  .pm-t tr.pm-on{background:rgba(249,66,58,.1)}.pm-t tr.pm-on>td{background:none}}' +
    '@keyframes pmIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){.pm-bulk{animation:none}}' +
    '@media (max-width:700px){.pm-t .sec{display:none}.pm-to{width:100%}.pm-to select{flex:1;max-width:none}.pm-bulk .sp{display:none}#pm-q{min-width:0;width:100%}.pm-tools .btn{width:100%}}';
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      wrapPX();
      injectTab();
      const {S} = A();
      if (P.open && S.tab === 'prospects' && !S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('pm-root')) { mark(); render(main, true); } }
      document.querySelectorAll('.pr-ov').forEach(patchPanel);
    }, 50);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCProspectsPage = {open: openTab};
})();
