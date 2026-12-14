/* Twincare Sales Dashboard: manual client annual targets.
   Managers and admins of a brand can type a client's annual target for that brand (per client per brand, per financial
   year) on the client dashboard, in the "Brands for this client" table. Saved through the database function
   set_client_annual_target (table client_annual_targets, history in client_annual_target_log), which checks access again.
   With no manual target, the calculated target stays: previous FY purchases x (1 + brand growth %).
   A manual target replaces the line's target everywhere the dashboard uses it (dashboard, clients, client dashboard,
   rep scorecard, Excel export), and is spread over the months by last year's monthly pattern: the line's growth_req
   becomes the client's implied growth (target / previous FY - 1), so monthly suggestions = last year's same month x
   (target / previous FY). The brand's own growth % is kept in growth_base (targets.js uses it for brand and rep targets).
   A client with no previous FY purchases has no monthly pattern: its manual target is spread evenly, 1/12 a month (monthSug).
   Kept when new extracts are published. Uses window.TCApp and window.TCTargets. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  let map = new Map(), loadedFy = '', lastRows = null, flash = null; // flash: message to show once the page is redrawn
  const fyKey = () => A().fyMonths()[0].key; // first month of the financial year, e.g. 2026-03
  // the full client lines (splittype.js may hand out split copies through S.rows on some views; those are made from these)
  const baseRows = () => (window.TCSplit && window.TCSplit.baseRows ? window.TCSplit.baseRows() : A().S.rows);
  const canSet = () => { const r = A().S.me && A().S.me.role; return r === 'admin' || r === 'manager'; };

  async function fetchTargets() {
    const {sb} = A(), fy = fyKey(), out = [], size = 1000;
    for (let from = 0; ; from += size) {
      const {data, error} = await sb.from('client_annual_targets').select('*').eq('fy', fy).order('brand').order('account').range(from, from + size - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    map = new Map(out.map((x) => [x.brand + '|' + x.account, {...x, target: Number(x.target)}]));
    loadedFy = fy;
  }

  // puts manual targets on the client lines (safe to run again: each line is first restored to its calculated values)
  function apply() {
    const {r2} = A(), rows0 = baseRows();
    lastRows = rows0;
    const groups = new Map();
    for (const r of rows0) {
      if (r._ct0) { Object.assign(r, r._ct0); delete r._ct0; delete r.growth_base; delete r.manual_target; delete r.calc_target; }
      const k = r.brand + '|' + r.account;
      if (map.has(k)) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    }
    for (const [k, rows] of groups) {
      const m = map.get(k).target, tot = rows.reduce((s, r) => s + Math.max(0, r.prev_fy), 0);
      for (const r of rows) {
        r._ct0 = {growth_req: r.growth_req, target: r.target, fc_vs_target: r.fc_vs_target};
        r.growth_base = r.growth_req; r.calc_target = r.target; r.manual_target = m;
        r.target = r2(m * (tot > 0 ? Math.max(0, r.prev_fy) / tot : 1 / rows.length));
        r.growth_req = r.prev_fy > 0 ? r.target / r.prev_fy - 1 : r.growth_base;
        r.fc_vs_target = r.target > 0 ? r.forecast / r.target : null;
      }
    }
    return groups.size;
  }

  // monthly suggestion for one client line given last year's same month (used by month.js Planning, Follow-up, My month)
  function monthSug(r, ly) {
    if (r.manual_target != null && !(r.prev_fy > 0)) return r.target / 12;
    return ly * (1 + (r.growth_req || 0));
  }

  async function refresh(force) {
    if (!A() || !A().S.me) return;
    if (force || loadedFy !== fyKey()) await fetchTargets();
    apply();
  }

  // hook into the data load: app.js calls TCTargets.load(true) right after the client lines are (re)loaded
  function hook() {
    const T = window.TCTargets;
    if (!T || T._ctHooked) return !!T;
    const orig = T.load;
    T.load = async function (force) {
      const res = await orig.apply(this, arguments);
      try { await refresh(!!force); } catch (e) { console.warn('Client annual targets not loaded:', e.message || e); }
      return res;
    };
    T._ctHooked = true;
    return true;
  }
  if (!hook()) document.addEventListener('DOMContentLoaded', hook);

  async function save(brand, account, value) {
    const {sb} = A();
    const {data, error} = await sb.rpc('set_client_annual_target', {p_brand: brand, p_account: account, p_fy: fyKey(), p_target: value});
    if (error) throw error;
    return data;
  }

  const num = (v) => { const raw = String(v ?? '').replace(/[\sR,]/gi, ''); if (!raw) return null; const n = Number(raw); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN; };
  const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}); };

  // ---------- client dashboard: "Brands for this client" table ----------
  function enhanceClient() {
    const app = A(); if (!app || !app.S.me) return;
    const {S, esc, rand, ymLabel, L, r2} = app;
    if (S.tab !== 'clients' || !S.client) return;
    const card = [...document.querySelectorAll('#main section.card')].find((c) => { const h = c.querySelector('h2'); return h && h.textContent.trim() === 'Brands for this client'; });
    if (!card || (card.dataset.ct === S.client + '|' + loadedFy + '|' + map.size && card.querySelector('.cat-td'))) return;
    const table = card.querySelector('table'); if (!table) return;
    const ths = [...table.querySelectorAll('thead th')], ti = ths.findIndex((t) => t.dataset.cat === '1' || t.textContent.trim() === 'Target');
    if (ti < 0) return;
    card.dataset.ct = S.client + '|' + loadedFy + '|' + map.size;
    const lines = new Map(S.rows.filter((r) => r.account === S.client).map((r) => [r.brand, r]));
    const edit = canSet(), fy = L().fy;
    if (ths[ti].dataset.cat !== '1') { ths[ti].dataset.cat = '1'; ths[ti].textContent = `Target ${fy}`; }
    let nMan = 0;
    for (const tr of table.querySelectorAll('tbody tr')) {
      const brand = tr.children[0] ? tr.children[0].textContent.trim() : '', r = lines.get(brand), td = tr.children[ti];
      if (!r || !td) continue;
      const m = map.get(r.brand + '|' + r.account), calc = r.calc_target != null ? r.calc_target : r.target;
      if (m) nMan++;
      const src = m ? `<div class="mini"><b>Manual</b> · ${esc(m.updated_by || '')}${m.updated_at ? ' · ' + esc(stamp(m.updated_at)) : ''}<br>Calculated ${rand(calc)}</div>` : '<div class="mini">Calculated</div>';
      td.classList.add('cat-td');
      td.innerHTML = edit
        ? `<input type="text" inputmode="decimal" class="tin cat" data-b="${esc(r.brand)}" data-old="${m ? m.target : ''}" value="${m ? m.target : ''}" placeholder="${Math.round(calc)}" aria-label="${esc(r.brand)} annual target" title="Empty = calculated target">${src}`
        : `${rand(r.target)}${src}`;
    }
    const note = card.querySelector('p.note');
    if (note && !card.querySelector('.cat-note')) {
      const p = document.createElement('p'); p.className = 'note cat-note';
      p.innerHTML = `<b>Annual target:</b> ${edit ? `type a manual ${esc(fy)} target for any brand and click <b>Save annual targets</b>; clear a box to go back to the calculated target (shown greyed).` : 'managers and admins can set a manual target per brand.'} A manual target is the true target for this client and brand: it is used on every page and in exports, and spread over the months by last year’s monthly pattern (planning suggestions = last year’s same month × manual target ÷ ${esc(L().pfy)} purchases; evenly, 1/12 a month, if the client bought nothing in ${esc(L().pfy)}). It is kept when new extracts are published.${nMan ? ` ${nMan} brand${nMan === 1 ? ' has' : 's have'} a manual target.` : ''}`;
      note.after(p);
      if (edit) {
        const bar = document.createElement('div'); bar.className = 'tools cat-bar';
        bar.innerHTML = '<button class="btn red" id="cat-save">Save annual targets</button><span class="msg" id="cat-msg" aria-live="polite"></span>';
        p.after(bar);
        document.getElementById('cat-save').onclick = (e) => saveAll(card, e.target);
        if (flash) { const m = document.getElementById('cat-msg'); m.className = 'msg' + (flash.err ? ' err' : ''); m.textContent = flash.t; flash = null; }
      }
    }
    monthShare(app);
  }

  async function saveAll(card, btn) {
    const app = A(), {S} = app, msg = document.getElementById('cat-msg');
    const jobs = []; let bad = false;
    card.querySelectorAll('input.cat').forEach((i) => {
      const v = num(i.value), old = i.dataset.old === '' ? null : Number(i.dataset.old);
      if (Number.isNaN(v)) { bad = true; i.classList.add('bad'); return; }
      i.classList.remove('bad');
      if (v === old || (v != null && old != null && Math.abs(v - old) < 0.005)) return;
      jobs.push({brand: i.dataset.b, v});
    });
    msg.className = 'msg';
    if (bad) { msg.className = 'msg err'; msg.textContent = 'Enter targets as rand amounts, e.g. 250000.'; return; }
    if (!jobs.length) { msg.textContent = 'No changes to save.'; return; }
    btn.disabled = true; msg.textContent = 'Saving…';
    const account = S.client, fails = [];
    for (const j of jobs) { try { await save(j.brand, account, j.v); } catch (e) { fails.push(`${j.brand} (${e.message})`); } }
    try { await refresh(true); } catch (e) { fails.push('reload (' + e.message + ')'); }
    const ok = jobs.length - fails.filter((f) => !f.startsWith('reload')).length;
    flash = {err: fails.length > 0, t: fails.length ? `Saved ${ok}; not saved: ${fails.join('; ')}` : `Saved ${ok} annual target${ok === 1 ? '' : 's'}. Every page now uses ${ok === 1 ? 'it' : 'them'}.`};
    app.render();
  }

  // monthly plan box: this month's share of the manual annual target(s), by last year's pattern
  function monthShare(app) {
    const {S, esc, rand, ymLabel, r2} = app;
    const plan = document.querySelector('#main section.plan'); if (!plan || plan.querySelector('.cat-month') || !S.cdata || !S.cmonth) return;
    const lines = S.rows.filter((r) => r.account === S.client && r.manual_target != null && (!S.f.brand || r.brand === S.f.brand));
    if (!lines.length) return;
    const mo = Number(S.cmonth.slice(5));
    let share = 0; const even = [];
    for (const r of lines) {
      const ly = S.cdata.monthly.filter((x) => x.brand === r.brand && x.month_no === mo).reduce((s, x) => s + (x.pfy || 0), 0);
      if (!(r.prev_fy > 0)) even.push(r.brand);
      share += monthSug(r, ly);
    }
    const p = document.createElement('p'); p.className = 'note cat-month';
    p.innerHTML = `Manual annual target${lines.length === 1 ? '' : 's'} (${esc(lines.map((r) => r.brand).join(', '))}): ${esc(ymLabel(S.cmonth))} share = <b>${rand(r2(share))}</b>, spread by last year’s monthly pattern.${even.length ? ` ${esc(even.join(', '))} had no purchases last financial year, so ${even.length === 1 ? 'its' : 'their'} target is spread evenly (1/12 a month).` : ''}`;
    const ref = [...plan.querySelectorAll('p.note')].find((n) => n.textContent.startsWith('For reference'));
    if (ref) ref.after(p); else plan.querySelector('h2').after(p);
  }

  const css = document.createElement('style');
  css.textContent = '.cat-td .tin{width:8.5rem;text-align:right}.cat-td .mini{white-space:normal;min-width:8rem}.cat-note{border-left:3px solid var(--red,#F9423A);padding:.35rem .6rem;background:#fafafa}.cat-bar{align-items:center;gap:.6rem}' +
    '.cat-bar .btn:active{transform:scale(.97);transition:transform 100ms ease-out}@media (prefers-reduced-motion:reduce){.cat-bar .btn:active{transform:none}}@media (max-width:700px){.cat-td .tin{width:7rem}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (tick || !window.TCApp || !A().S || !A().S.me) return;
    tick = setTimeout(() => {
      tick = null; hook();
      const S = A().S;
      // client lines replaced without going through TCTargets.load: put the manual targets back and redraw once
      if (S.loaded && baseRows() !== lastRows && loadedFy) { if (apply()) { A().render(); return; } }
      enhanceClient();
    }, 40);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCClientTargets = {refresh, apply, monthSug, get: (brand, account) => map.get(brand + '|' + account) || null, fyKey};
})();
