(() => {
  'use strict';
  const SB_URL = 'https://sezuukxcyvzuczdyebnf.supabase.co';
  const SB_KEY = 'sb_publishable_ZQikvXYJDAKdlz9yapKd7A_4gjqeYdq';
  const sb = window.supabase.createClient(SB_URL, SB_KEY, {auth: {flowType: 'implicit', persistSession: true, detectSessionInUrl: true, autoRefreshToken: true}});

  // ---------- helpers ----------
  const app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const nf = new Intl.NumberFormat('en-ZA', {maximumFractionDigits: 0});
  const rand = (v) => (v < 0 ? '-' : '') + 'R ' + nf.format(Math.abs(v || 0));
  const short = (v, signed) => {
    const a = Math.abs(v || 0);
    const s = a >= 1e6 ? (a / 1e6).toFixed(2) + 'm' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'k' : a.toFixed(0);
    return (v < 0 ? '-' : signed && v > 0 ? '+' : '') + 'R ' + s;
  };
  const pct = (g) => (g == null ? 'New' : (g > 0 ? '+' : '') + (g * 100).toFixed(1) + '%');
  const share = (g) => (g == null ? '–' : (g * 100).toFixed(1) + '%');
  const cnt = (v) => nf.format(v || 0);
  const neg = (v) => (v < 0 ? ' neg' : '');
  const r2 = (x) => Math.round(x * 100) / 100;
  const ROLE_LABEL = {admin: 'Admin', executive: 'Executive', manager: 'Manager', rep: 'Rep'};
  // client types, set per client per brand by managers and admins (table client_types); lines not yet typed are "Not set"
  const CTYPES = ['Salon', 'Distribution', 'Online', 'Pure Player', 'Specialist Retail'], NOT_SET = 'Not set';
  const CYCLE = {A: 'Visit 2× a month', B: 'Visit 1× a month', C: '1× a month by potential; low potential 6-weekly + telesales/WhatsApp', NA: 'Hot lead: 2× or 1× a month by potential'};

  const S = {
    session: null, me: null, settings: {}, rows: [], monthly: [], loaded: false,
    f: {brand: '', rep: '', seg: '', ctype: ''}, tab: 'dash', ctypes: new Map(), ctMonthly: null,
    bsort: {key: 'cy', dir: -1}, csort: {key: 'cy', dir: -1}, q: '', status: '', cls: '', watch: 'Core focus',
    users: [], editUser: null, proc: null,
    client: null, lq: '', lfil: '', lsort: {key: 'cy', dir: -1}, cmonth: null, cdata: null, catalog: null, bmonth: null
  };
  const months = () => Number(S.settings.months) || 0;
  // months elapsed in the FY, counting the latest month by SA working days (e.g. 8.5); falls back to whole months
  const elapsed = () => (window.TCPlan2 ? window.TCPlan2.elapsed(S.settings) : 0) || months();
  const em = () => +elapsed().toFixed(2);
  const TG = () => elapsed() / 12;
  const L = () => ({py: S.settings.py_year || 'PY', cy: S.settings.cy_year || 'CY', pfy: S.settings.prev_fy_label || 'Prev FY', fy: S.settings.fy_label || 'FY'});

  // ---------- auth ----------
  let booting = false, setting = false;
  async function boot() {
    const {data} = await sb.auth.getSession();
    if (!data.session) {
      const h = new URLSearchParams(location.hash.slice(1));
      if (h.get('error')) { history.replaceState(null, '', location.pathname); return renderLogin('That link has expired. Sign in with your password, or use "Forgot your password?".', true); }
      return renderLogin();
    }
    await start(data.session);
  }
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'SIGNED_IN' && session && !S.me && !setting) start(session);
    if (ev === 'SIGNED_OUT') { Object.assign(S, {session: null, me: null, rows: [], monthly: [], loaded: false, client: null, cdata: null, catalog: null, ctypes: new Map(), ctMonthly: null}); renderLogin(); }
  });

  const pwProblem = (pw, pw2) => pw.length < 10 ? 'Use at least 10 characters.' : !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw) ? 'Use letters and at least one number.' : pw !== pw2 ? 'The two passwords do not match.' : '';
  const shell = (title, sub, body, msg, isErr) => `<div class="login"><img src="logo.png" alt="Twincare International"><h1>${title}</h1>
      <p class="sub">${sub}</p>${body}<div class="msg ${isErr ? 'err' : ''}">${esc(msg || '')}</div></div>`;

  function renderLogin(msg, isErr, email = '') {
    app.innerHTML = shell('Sales Dashboard', 'Sign in with your Twincare work email and password.',
      `<form id="lf"><input id="em" type="email" required autocomplete="username" placeholder="name@twincare.co.za" value="${esc(email)}">
       <input id="pw" type="password" required autocomplete="current-password" placeholder="Password">
       <button class="btn red" type="submit">Sign in</button></form>
       <p class="sub" style="margin-top:.9rem"><a href="#" id="first">First time here? Create your password</a><br><a href="#" id="forgot">Forgot your password?</a></p>`, msg, isErr);
    const em = () => document.getElementById('em').value.trim().toLowerCase();
    document.getElementById('first').onclick = (e) => { e.preventDefault(); renderSetup(em(), 'create'); };
    document.getElementById('forgot').onclick = (e) => { e.preventDefault(); renderSetup(em(), 'reset'); };
    document.getElementById('lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button'); btn.disabled = true;
      const {data, error} = await sb.auth.signInWithPassword({email: em(), password: document.getElementById('pw').value});
      btn.disabled = false;
      if (error) return renderLogin(/invalid/i.test(error.message) ? 'Email or password is incorrect. First time here? Create your password below.' : error.message, true, em());
      if (data.session) start(data.session);
    });
  }

  function renderSetup(email, mode, msg, isErr) {
    const title = mode === 'reset' ? 'Reset your password' : 'Create your password';
    app.innerHTML = shell(title, 'Enter your work email and we\'ll email you a 6-digit code to confirm it\'s you.',
      `<form id="sf"><input id="em" type="email" required autocomplete="username" placeholder="name@twincare.co.za" value="${esc(email)}">
       <button class="btn red" type="submit">Email me a code</button></form>
       <p class="sub" style="margin-top:.9rem"><a href="#" id="back">Back to sign in</a></p>`, msg, isErr);
    document.getElementById('back').onclick = (e) => { e.preventDefault(); renderLogin('', false, document.getElementById('em').value.trim().toLowerCase()); };
    document.getElementById('sf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const em = document.getElementById('em').value.trim().toLowerCase();
      const btn = e.target.querySelector('button'); btn.disabled = true;
      const {error} = await sb.auth.signInWithOtp({email: em, options: {shouldCreateUser: true}});
      btn.disabled = false;
      if (error) {
        if (/not registered|403|signups|not allowed/i.test(error.message)) return renderSetup(em, mode, 'This email is not registered for the dashboard. Ask your admin to add you.', true);
        if (/email rate limit/i.test(error.message)) return renderSetup(em, mode, 'Too many emails have been sent in the last hour. Please wait a while and try again.', true);
        if (/seconds/i.test(error.message)) return renderVerify(em, mode, 'A code was sent less than a minute ago. Use that code, or wait a minute and request another.', true);
        return renderSetup(em, mode, error.message, true);
      }
      renderVerify(em, mode);
    });
  }

  function renderVerify(email, mode, msg, isErr) {
    app.innerHTML = shell(mode === 'reset' ? 'Reset your password' : 'Create your password',
      `If ${esc(email)} is registered, we've emailed a 6-digit code. It can take a minute to arrive; check junk or quarantine if you don't see it.`,
      `<form id="vf"><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required placeholder="6-digit code">
       <input id="p1" type="password" required autocomplete="new-password" placeholder="New password (at least 10 characters, with a number)">
       <input id="p2" type="password" required autocomplete="new-password" placeholder="Repeat new password">
       <button class="btn red" type="submit">Save password and sign in</button></form>
       <p class="sub" style="margin-top:.9rem"><a href="#" id="again">Send a new code</a> · <a href="#" id="back">Back to sign in</a></p>`, msg, isErr);
    document.getElementById('again').onclick = (e) => { e.preventDefault(); renderSetup(email, mode); };
    document.getElementById('back').onclick = (e) => { e.preventDefault(); renderLogin('', false, email); };
    document.getElementById('vf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = document.getElementById('code').value.replace(/\D/g, '');
      const p1 = document.getElementById('p1').value, p2 = document.getElementById('p2').value;
      const prob = pwProblem(p1, p2);
      if (prob) return renderVerify(email, mode, prob, true);
      const btn = e.target.querySelector('button'); btn.disabled = true;
      setting = true;
      let res = await sb.auth.verifyOtp({email, token, type: 'email'});
      if (res.error) res = await sb.auth.verifyOtp({email, token, type: 'signup'});
      if (res.error || !res.data.session) { setting = false; return renderVerify(email, mode, 'That code is not valid or has expired. Check the latest email, or send a new code.', true); }
      const up = await sb.auth.updateUser({password: p1});
      setting = false;
      if (up.error) return renderVerify(email, mode, 'Your code worked, but the password was not accepted: ' + up.error.message, true);
      await sb.rpc('mark_password_set');
      start(res.data.session);
    });
  }

  function renderNewPassword(forced, msg, isErr) {
    app.innerHTML = shell(forced ? 'Create your password' : 'Change your password',
      forced ? 'Before you continue, please set a password. From now on you\'ll sign in with your email and this password.' : 'Choose a new password for ' + esc(S.me ? S.me.email : '') + '.',
      `<form id="nf"><input id="p1" type="password" required autocomplete="new-password" placeholder="New password (at least 10 characters, with a number)">
       <input id="p2" type="password" required autocomplete="new-password" placeholder="Repeat new password">
       <button class="btn red" type="submit">Save password</button></form>
       ${forced ? '' : '<p class="sub" style="margin-top:.9rem"><a href="#" id="cancel">Cancel</a></p>'}`, msg, isErr);
    if (!forced) document.getElementById('cancel').onclick = (e) => { e.preventDefault(); render(); };
    document.getElementById('nf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = document.getElementById('p1').value, p2 = document.getElementById('p2').value;
      const prob = pwProblem(p1, p2);
      if (prob) return renderNewPassword(forced, prob, true);
      const btn = e.target.querySelector('button'); btn.disabled = true;
      const up = await sb.auth.updateUser({password: p1});
      if (up.error) return renderNewPassword(forced, /reauthenticat|recent/i.test(up.error.message) ? 'For security, sign out and use "Forgot your password?" to set a new one.' : up.error.message, true);
      await sb.rpc('mark_password_set');
      S.me.password_set_at = new Date().toISOString();
      if (forced) { app.innerHTML = '<div class="tc-loading">Loading your dashboard…</div>'; await loadData(); }
      render();
    });
  }

  async function start(session) {
    if (booting || S.me) return; booting = true;
    try {
      S.session = session;
      const email = (session.user.email || '').toLowerCase();
      app.innerHTML = '<div class="tc-loading">Loading your dashboard…</div>';
      const {data: me, error} = await sb.from('app_users').select('*').eq('email', email).maybeSingle();
      if (error) throw error;
      if (!me || !me.active) {
        app.innerHTML = `<div class="login"><img src="logo.png" alt="Twincare International"><h1>No access yet</h1>
          <p class="sub">${esc(email)} is signed in but has not been given access to the sales dashboard. Ask your admin to add you.</p>
          <button class="btn ghost" id="so">Sign out</button></div>`;
        document.getElementById('so').onclick = () => sb.auth.signOut();
        return;
      }
      S.me = me;
      if (!me.password_set_at) return renderNewPassword(true);
      await loadData();
      render();
    } catch (e) {
      app.innerHTML = `<div class="login"><h1>Something went wrong</h1><p class="msg err">${esc(e.message || e)}</p><button class="btn ghost" id="so">Sign out</button></div>`;
      document.getElementById('so').onclick = () => sb.auth.signOut();
    } finally { booting = false; }
  }

  async function fetchAll(table, order) {
    const out = []; const size = 1000;
    for (let from = 0; ; from += size) {
      let q = sb.from(table).select('*').range(from, from + size - 1);
      for (const o of order) q = q.order(o);
      const {data, error} = await q;
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    return out;
  }

  async function loadData() {
    const [{data: st, error: e1}, rows, monthly, types] = await Promise.all([
      sb.from('settings').select('*'),
      fetchAll('client_lines', ['brand', 'account']),
      fetchAll('monthly_lines', ['brand', 'rep_code', 'segment', 'month_no']),
      fetchAll('client_types', ['brand', 'account'])
    ]);
    if (e1) throw e1;
    S.settings = Object.fromEntries((st || []).map((r) => [r.key, r.value]));
    S.ctypes = new Map(types.map((t) => [t.brand + '|' + t.account, t]));
    S.ctMonthly = null;
    S.rows = enrich(rows);
    S.monthly = monthly.map((m) => ({...m, py: Number(m.py), cy: Number(m.cy), pfy: Number(m.pfy || 0), month_no: Number(m.month_no)}));
    S.loaded = true;
    if (S.f.brand && !S.rows.some((r) => r.brand === S.f.brand)) S.f.brand = '';
    if (window.TCTargets) await window.TCTargets.load(true).catch(() => {});
  }
  // full-year target adjusted for manual monthly targets (manual - calculated, per month with a manual target)
  function adjusted(k, rows, opt) {
    const a = window.TCTargets ? window.TCTargets.fyAdjust(rows, opt) : 0;
    if (!a) return k;
    const tg = r2(k.target + a);
    return {...k, target: tg, achieved: tg > 0 ? k.cy / tg : null, fc_vs_target: tg > 0 ? k.forecast / tg : null, gap: r2(k.forecast - tg),
      growth_req: k.prev_fy > 0 ? tg / k.prev_fy - 1 : null, adj: a};
  }
  const dashOpt = () => ({rep: S.f.rep, seg: S.f.ctype}); // manual-target adjustments are not applied with a client type filter
  const brandRowsAdj = () => { const base = S.rows.filter((r) => inScope(r, false)); return byBrand(base).map((b) => adjusted(b, base.filter((r) => r.brand === b.brand), dashOpt())); };

  function enrich(rows) {
    const M = elapsed();
    const out = rows.map((r) => {
      const py = Number(r.py), cy = Number(r.cy), fy = Number(r.prev_fy);
      const a = r.class_a == null ? null : Number(r.class_a), b = r.class_b == null ? null : Number(r.class_b);
      const req = r.growth_req == null ? 0 : Number(r.growth_req);
      const status = py <= 0 && cy > 0 ? 'New' : py > 0 && cy <= 0 ? 'Lost' : py <= 0 ? 'No net purchases' : cy >= py ? 'Growth' : 'Decline';
      const cls = fy <= 0 ? 'NA' : a != null && fy >= a ? 'A' : b != null && fy >= b ? 'B' : 'C';
      const target = r2(fy * (1 + req)), forecast = M ? r2((cy / M) * 12) : 0;
      return {...r, py, cy, prev_fy: fy, class_a: a, class_b: b, growth_req: r.growth_req == null ? null : req,
        variance: r2(cy - py), growth: py > 0 ? cy / py - 1 : null, status, class: cls, target, forecast,
        fc_vs_target: target > 0 ? forecast / target : null, watch: '', zero: fy > 36000 && cy <= 0, ctype: typeOf(r.brand, r.account)};
    });
    const byBrand = new Map();
    for (const r of out) if (r.py > 0 && r.cy < r.py) { if (!byBrand.has(r.brand)) byBrand.set(r.brand, []); byBrand.get(r.brand).push(r); }
    for (const list of byBrand.values()) { list.sort((x, y) => y.prev_fy - x.prev_fy); list.forEach((r, i) => { r.watch = i < 20 ? 'Core focus' : i < 40 ? 'Watch' : ''; }); }
    return out;
  }

  const typeOf = (brand, account) => { const t = S.ctypes.get(brand + '|' + account); return t ? t.client_type : NOT_SET; };
  const typeSelect = (id, label) => `<label>${label} <select id="${id}"><option value="">All client types</option>${CTYPES.concat(NOT_SET).map((t) => `<option ${t === S.f.ctype ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  // month-by-month figures grouped by client type, loaded when a client type filter is first used
  async function loadTypeMonthly() {
    const out = [], size = 1000;
    for (let from = 0; ; from += size) {
      const {data, error} = await sb.rpc('monthly_by_type').range(from, from + size - 1);
      if (error) throw error;
      out.push(...data);
      if (data.length < size) break;
    }
    return out.map((m) => ({...m, py: Number(m.py), cy: Number(m.cy), pfy: Number(m.pfy || 0), month_no: Number(m.month_no)}));
  }
  // Managers and admins of a brand set its client types (the database checks this too).
  async function saveClientType(brand, account, type) {
    const {data, error} = await sb.rpc('set_client_type', {p_brand: brand, p_account: account, p_type: type || null});
    if (error) throw error;
    const k = brand + '|' + account;
    if (type) S.ctypes.set(k, {brand, account, client_type: type, updated_by: S.me.email, updated_at: new Date().toISOString()}); else S.ctypes.delete(k);
    for (const r of S.rows) if (r.brand === brand && r.account === account) r.ctype = type || NOT_SET;
    S.ctMonthly = null;
    return data;
  }

  // ---------- aggregation ----------
  const inScope = (r, withBrand = true) => (!withBrand || !S.f.brand || r.brand === S.f.brand) && (!S.f.rep || r.rep === S.f.rep) && (!S.f.ctype || r.ctype === S.f.ctype);
  function summarize(rows, allBrands) {
    let py = 0, cy = 0, fy = 0, tg = 0, fc = 0;
    for (const r of rows) { py += r.py; cy += r.cy; fy += r.prev_fy; tg += r.target; fc += r.forecast; }
    let units = rows;
    if (allBrands) {
      const acc = new Map();
      for (const r of rows) { const a = acc.get(r.account) || {py: 0, cy: 0}; a.py += r.py; a.cy += r.cy; acc.set(r.account, a); }
      units = [...acc.values()].map((a) => ({py: r2(a.py), cy: r2(a.cy)}));
    }
    return {py: r2(py), cy: r2(cy), variance: r2(cy - py), growth: py > 0 ? cy / py - 1 : null, prev_fy: r2(fy), target: r2(tg), forecast: r2(fc),
      growth_req: fy > 0 ? tg / fy - 1 : null, achieved: tg > 0 ? cy / tg : null, fc_vs_target: tg > 0 ? fc / tg : null, gap: r2(fc - tg),
      clients_py: units.filter((u) => u.py > 0).length, clients_cy: units.filter((u) => u.cy > 0).length,
      new_clients: units.filter((u) => u.py <= 0 && u.cy > 0).length, lost_clients: units.filter((u) => u.py > 0 && u.cy <= 0).length};
  }
  function byBrand(rows) {
    const g = new Map();
    for (const r of rows) { if (!g.has(r.brand)) g.set(r.brand, []); g.get(r.brand).push(r); }
    return [...g].map(([brand, rs]) => ({brand, ...summarize(rs, false)}));
  }
  const sortRows = (rows, s) => rows.slice().sort((a, b) => {
    const va = a[s.key], vb = b[s.key];
    if (typeof va === 'string' || typeof vb === 'string') return s.dir * String(va ?? '').localeCompare(String(vb ?? ''));
    return s.dir * ((va ?? -Infinity) - (vb ?? -Infinity));
  });

  // ---------- shell ----------
  function render() {
    const me = S.me, st = S.settings;
    const tabs = [['dash', 'Dashboard'], ['mymonth', 'My month'], ['clients', 'Clients'], ['planning', 'Planning'], ['followup', 'Follow-up']];
    if (me.role !== 'rep') tabs.push(['brands', 'Brands']); // reps only ever see their own figures
    if (me.role === 'admin' || me.role === 'manager') tabs.push(['norep', 'No rep']);
    tabs.push(['export', 'Export to Excel']);
    if (me.role === 'admin') tabs.push(['users', 'Users'], ['data', 'Data & extract']);
    if (!tabs.some(([k]) => k === S.tab)) S.tab = 'dash';
    app.innerHTML = `<header class="hd"><img src="logo.png" alt="Twincare International"><span class="ttl">Sales Dashboard</span><span class="sp"></span>
      <span class="who">${esc(me.full_name || me.email)} · ${ROLE_LABEL[me.role]}<br>${st.as_at ? 'Data to ' + esc(fmtDate(st.as_at)) : 'No data loaded yet'}</span>
      <button id="cp">Change password</button><button id="so">Sign out</button></header><div class="bar"></div>
      <nav class="tabs">${tabs.map(([k, t]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${t}</button>`).join('')}</nav>
      <main id="main"></main>`;
    document.getElementById('so').onclick = () => sb.auth.signOut();
    document.getElementById('cp').onclick = () => renderNewPassword(false);
    app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { if (b.dataset.tab === 'clients' && S.tab === 'clients') S.client = null; S.tab = b.dataset.tab; render(); });
    const main = document.getElementById('main');
    if (S.tab === 'dash') renderDash(main);
    else if (S.tab === 'clients') { if (S.client) renderClientDash(main); else renderClients(main); }
    else if (S.tab === 'brands') window.TCPlan.renderBrands(main);
    else if (S.tab === 'mymonth') window.TCPlan2.renderMyMonth(main);
    else if (S.tab === 'planning') window.TCPlan2.renderPlanning(main);
    else if (S.tab === 'followup') window.TCPlan2.renderFollowUp(main);
    else if (S.tab === 'norep') window.TCPlan2.renderNoRep(main);
    else if (S.tab === 'export') renderExport(main);
    else if (S.tab === 'users') renderUsers(main);
    else if (S.tab === 'data') renderData(main);
  }
  const fmtDate = (isoStr) => { const [y, m, d] = isoStr.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };

  // ---------- dashboard ----------
  function renderDash(main) {
    if (!S.rows.length) {
      main.innerHTML = `<div class="card"><h2>No data yet</h2><p class="note">${S.me.role === 'admin' ? 'Load the latest sales extract on the Data & extract tab.' : 'No sales lines are linked to your access yet. Ask your admin to check your brands or rep codes.'}</p></div>`;
      return;
    }
    const l = L(), st = S.settings;
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const reps = [...new Set(S.rows.filter((r) => !S.f.brand || r.brand === S.f.brand).map((r) => r.rep))].sort((a, b) => a.localeCompare(b));
    const scoped = S.rows.filter((r) => inScope(r));
    const k = adjusted(summarize(scoped, !S.f.brand), scoped, dashOpt());
    const brandRows = brandRowsAdj();
    let gain = null, drop = null;
    const movers = S.f.brand ? scoped.map((r) => ({name: r.client, variance: r.variance})) : brandRows.map((b) => ({name: b.brand, variance: b.variance}));
    for (const m of movers) { if (!gain || m.variance > gain.variance) gain = m; if (!drop || m.variance < drop.variance) drop = m; }
    const scopeWords = [S.f.brand, S.f.rep && S.f.rep + '’s', S.f.ctype && S.f.ctype + ' client'].filter(Boolean).join(' · ') || 'All-brand';
    const dir = k.py <= 0 ? 'new this year,' : k.variance >= 0 ? 'up' : 'down';
    main.innerHTML = `
      <section><p class="sub">Like-for-like ${esc(st.period_label || '')} ${esc(l.py)} vs ${esc(l.cy)} · net of credits, excl. VAT · clients are head accounts</p>
      <p class="take"><b>${esc(scopeWords)}</b> purchases are <b>${dir}</b> <b class="${neg(k.growth)}">${k.growth == null ? '' : pct(k.growth)}</b> (<b class="${neg(k.variance)}">${short(k.variance, true)}</b>) on the same period last year.
      ${gain ? `Biggest gain: <b>${esc(gain.name)}</b> (${short(gain.variance, true)}). Biggest drop: <b>${esc(drop.name)}</b> (<span class="${neg(drop.variance)}">${short(drop.variance, true)}</span>).` : ''}</p></section>
      <div class="filters">
        <label>Brand <select id="fb"><option value="">All my brands</option>${brands.map((b) => `<option ${b === S.f.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <label>Rep <select id="fr"><option value="">All reps</option>${reps.map((p) => `<option ${p === S.f.rep ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        ${typeSelect('fs', 'Client type')}
        ${S.f.brand || S.f.rep || S.f.ctype ? '<button class="btn red" id="fc">Clear filters</button>' : ''}
      </div>
      ${brandChips(brands)}
      <section class="kpis">
        ${kpi(`Purchases ${l.cy}`, short(k.cy), `${l.py}: ${rand(k.py)}`)}
        ${kpi(`Change on ${l.py}`, `<span class="${neg(k.variance)}">${short(k.variance, true)}</span>`, `Growth: <span class="${neg(k.growth)}">${pct(k.growth)}</span>`)}
        ${kpi(`Target ${l.fy}`, short(k.target), `<span class="${k.achieved != null && k.achieved < TG() ? 'neg' : ''}">${share(k.achieved)}</span> achieved · ${share(TG())} time gone`)}
        ${kpi(`Forecast ${l.fy}`, short(k.forecast), `<span class="${k.fc_vs_target != null && k.fc_vs_target < 1 ? 'neg' : ''}">${share(k.fc_vs_target)}</span> of target · gap <span class="${neg(k.gap)}">${short(k.gap, true)}</span>`)}
        ${kpi(`Clients buying ${l.cy}`, cnt(k.clients_cy), `${l.py}: ${cnt(k.clients_py)}`)}
        ${kpi('New clients', cnt(k.new_clients), `Bought in ${l.cy}, not in ${l.py}`)}
        ${kpi('Lost clients', cnt(k.lost_clients), `Bought in ${l.py}, nothing net in ${l.cy}`)}
      </section>
      <div class="grid">
        <section class="card"><h2>Change by brand</h2><p class="note">Rand change, ${esc(l.cy)} vs ${esc(l.py)}. Click a bar to focus on that brand.</p><div class="chart" id="c-var"></div></section>
        <section class="card"><h2>Forecast vs target</h2><p class="note">Full-year forecast as a share of each brand’s ${esc(l.fy)} target. The dashed line marks 100%. Brands with no ${esc(l.pfy)} purchases have no target.</p><div class="chart" id="c-fc"></div></section>
        <section class="card"><h2>Month by month</h2><p class="note">Net purchases per month for the current filters. The last month runs to the ${esc(st.as_at ? Number(st.as_at.slice(8)) + 'th' : '')} in both years.</p><div class="chart" id="c-mon"></div></section>
      </div>
      <section class="card"><h2>Brand scorecard</h2><p class="note">Target = ${esc(l.pfy)} purchases × (1 + brand growth requirement), adjusted wherever a manager has set a manual monthly target (manual less calculated for that month)${S.f.ctype ? '; manual adjustments are not applied while a client type filter is on' : ''}. Achieved = ${esc(l.cy)} so far ÷ target; compare with time gone (${share(TG())}). Forecast = ${esc(l.cy)} so far ÷ ${em()} months elapsed (by working days) × 12. Click a column to sort or a row to focus.</p>
        <div class="scroll"><table class="t" id="tb-brand"><thead><tr>${th('brand', 'Brand', 'l', 'b')}${th('py', l.py, '', 'b')}${th('cy', l.cy, '', 'b')}${th('variance', 'Change', '', 'b')}${th('growth', 'Growth', '', 'b')}${th('prev_fy', l.pfy, 'sec', 'b')}${th('growth_req', 'Growth req', 'sec', 'b')}${th('target', 'Target', '', 'b')}${th('achieved', 'Achieved', '', 'b')}${th('forecast', 'Forecast', 'sec', 'b')}${th('fc_vs_target', 'Fcst vs target', '', 'b')}${th('clients_cy', 'Clients', 'sec', 'b')}${th('new_clients', 'New', 'sec', 'b')}${th('lost_clients', 'Lost', 'sec', 'b')}</tr></thead>
        <tbody>${sortRows(brandRows, S.bsort).map((r) => `<tr class="click ${r.brand === S.f.brand ? 'sel' : ''}" data-brand="${esc(r.brand)}"><td class="l">${esc(r.brand)}</td><td>${rand(r.py)}</td><td>${rand(r.cy)}</td><td class="${neg(r.variance)}">${short(r.variance, true)}</td><td class="${neg(r.growth)}">${pct(r.growth)}</td><td class="sec">${rand(r.prev_fy)}</td><td class="sec">${r.growth_req == null ? '–' : pct(r.growth_req)}</td><td>${rand(r.target)}</td><td class="${r.achieved != null && r.achieved < TG() ? 'neg' : ''}">${share(r.achieved)}</td><td class="sec">${rand(r.forecast)}</td><td class="${r.fc_vs_target != null && r.fc_vs_target < 1 ? 'neg' : ''}">${share(r.fc_vs_target)}</td><td class="sec">${cnt(r.clients_cy)}</td><td class="sec">${cnt(r.new_clients)}</td><td class="sec">${cnt(r.lost_clients)}</td></tr>`).join('')}</tbody></table></div></section>
      <div class="grid">
        <section class="card"><h2>Client classification</h2><p class="note">Graded per brand on ${esc(l.pfy)} purchases using the CFM cheat sheet thresholds. NA = no ${esc(l.pfy)} purchases. ${S.f.brand ? '' : 'With all brands selected, a client counts once per brand.'}</p>
          ${classTable(scoped)}</section>
        <section class="card"><h2>Doors to watch</h2><p class="note">Core focus = 20 biggest declining clients per brand (ranked on ${esc(l.pfy)}), all client types; Watch = the next 20. Zero purchased = over R 36 000 in ${esc(l.pfy)} and nothing net this year.</p>
          <div class="tools"><select id="ww"><option value="Core focus" ${S.watch === 'Core focus' ? 'selected' : ''}>Declining – core focus (top 20)</option><option value="Watch" ${S.watch === 'Watch' ? 'selected' : ''}>Declining – watch (21–40)</option><option value="Zero" ${S.watch === 'Zero' ? 'selected' : ''}>Zero purchased this year</option></select></div>
          <div id="watch"></div></section>
      </div>
      <section class="card"><h2>Client detail</h2><p class="note" id="cn"></p>
        <div class="tools"><input type="search" id="cq" placeholder="Search client or account" value="${esc(S.q)}">
          <select id="cs"><option value="">All statuses</option>${['Growth', 'Decline', 'New', 'Lost', 'No net purchases'].map((s) => `<option ${s === S.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <select id="cc"><option value="">All classes</option>${['A', 'B', 'C', 'NA'].map((s) => `<option value="${s}" ${s === S.cls ? 'selected' : ''}>Class ${s}</option>`).join('')}</select></div>
        <div class="scroll"><table class="t" id="tb-client"><thead><tr>${th('client', 'Client', 'l', 'c')}${th('account', 'Account', 'l sec', 'c')}${th('brand', 'Brand', 'l', 'c')}${th('rep', 'Rep', 'l sec', 'c')}${th('class', 'Class', 'l', 'c')}${th('prev_fy', l.pfy, '', 'c')}${th('py', l.py, '', 'c')}${th('cy', l.cy, '', 'c')}${th('variance', 'Change', '', 'c')}${th('growth', 'Growth', 'sec', 'c')}${th('target', 'Target', '', 'c')}${th('forecast', 'Forecast', 'sec', 'c')}${th('fc_vs_target', 'Fcst vs target', '', 'c')}${th('status', 'Status', 'l', 'c')}</tr></thead><tbody id="cb"></tbody></table></div></section>
      <footer class="foot">
        <p>Source: Evolution BIC Twincare Sales Extract${st.extract_file ? ' (' + esc(st.extract_file) + ')' : ''}, data to ${st.as_at ? esc(fmtDate(st.as_at)) : '–'}; refreshed ${esc(st.refreshed_at || '–')}. Values are ActualValue: excl. VAT, net of credit notes. Brands, class thresholds, rep names and growth % come from the CFM cheat sheet; non-brand lines are left out.</p>
        <p>Clients are head accounts. A client line has a rep only when one rep code served it for that brand; otherwise “No rep”. Client type is set per brand by managers and admins on each client’s dashboard; lines not typed yet show as “Not set”. Time gone = ${em()} of 12 months, counting the latest month by working days (SA public holidays excluded).</p>
      </footer>`;
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('fb', 'change', (e) => { S.f.brand = e.target.value; S.f.rep = ''; render(); });
    on('fr', 'change', (e) => { S.f.rep = e.target.value; render(); });
    on('fs', 'change', (e) => { S.f.ctype = e.target.value; render(); });
    on('fc', 'click', () => { S.f = {brand: '', rep: '', seg: '', ctype: ''}; render(); });
    on('ww', 'change', (e) => { S.watch = e.target.value; drawWatch(); });
    on('cq', 'input', (e) => { S.q = e.target.value; drawClients(); });
    on('cs', 'change', (e) => { S.status = e.target.value; drawClients(); });
    on('cc', 'change', (e) => { S.cls = e.target.value; drawClients(); });
    document.querySelectorAll('#tb-brand th[data-s]').forEach((h) => h.onclick = () => { const kk = h.dataset.s; S.bsort = {key: kk, dir: S.bsort.key === kk ? -S.bsort.dir : kk === 'brand' ? 1 : -1}; render(); });
    document.querySelectorAll('#tb-client th[data-s]').forEach((h) => h.onclick = () => { const kk = h.dataset.s; S.csort = {key: kk, dir: S.csort.key === kk ? -S.csort.dir : ['client', 'account', 'brand', 'rep', 'class', 'status'].includes(kk) ? 1 : -1}; drawClients(); });
    document.querySelectorAll('#tb-brand tr[data-brand]').forEach((tr) => tr.onclick = () => { S.f.brand = S.f.brand === tr.dataset.brand ? '' : tr.dataset.brand; S.f.rep = ''; render(); });
    bindChips(main, render);
    main.onclick = (e) => { const tr = e.target.closest('tr[data-acc]'); if (tr) openClient(tr.dataset.acc); };
    drawWatch(); drawClients(); drawCharts(brandRows); countUp(main);
  }
  // brand quick-filter chips: one tap to switch between the user's brands
  function brandChips(brands) {
    if (brands.length < 2) return '';
    return `<div class="chips" role="group" aria-label="Filter by brand"><button type="button" data-chip="" class="${S.f.brand ? '' : 'on'}">All my brands <span>${brands.length}</span></button>${brands.map((b) => `<button type="button" data-chip="${esc(b)}" class="${b === S.f.brand ? 'on' : ''}">${esc(b)}</button>`).join('')}</div>`;
  }
  function bindChips(root, redraw) {
    root.querySelectorAll('[data-chip]').forEach((c) => c.onclick = () => { S.f.brand = c.dataset.chip; S.f.rep = ''; redraw(); });
  }
  const kpi = (label, value, sub) => `<div class="kpi"><div class="kl">${esc(label)}</div><div class="kv">${value}</div><div class="ks">${sub}</div></div>`;
  const th = (key, label, cls, grp) => `<th class="${cls}" data-s="${key}">${esc(label)}</th>`;

  function classTable(rows) {
    const g = {};
    for (const r of rows) { const a = g[r.class] || (g[r.class] = {n: 0, py: 0, cy: 0}); a.n++; a.py += r.py; a.cy += r.cy; }
    const th0 = S.f.brand ? rows.find((r) => r.class_a != null) : null;
    const l = L();
    return `${th0 ? `<p class="note">${esc(S.f.brand)}: A from ${rand(th0.class_a)}, B from ${rand(th0.class_b)}, C below ${rand(th0.class_b)}.</p>` : ''}
      <table class="t"><thead><tr><th class="l">Class</th><th>Clients</th><th class="sec">${esc(l.py)}</th><th>${esc(l.cy)}</th><th>Growth</th><th class="l">Call cycle</th></tr></thead><tbody>
      ${['A', 'B', 'C', 'NA'].filter((c) => g[c]).map((c) => { const a = g[c], gr = a.py > 0 ? a.cy / a.py - 1 : null; return `<tr><td class="l"><b>${c}</b></td><td>${cnt(a.n)}</td><td class="sec">${rand(a.py)}</td><td>${rand(a.cy)}</td><td class="${neg(gr)}">${pct(gr)}</td><td class="l">${CYCLE[c]}</td></tr>`; }).join('')}
      </tbody></table>`;
  }
  function drawWatch() {
    const el = document.getElementById('watch'); if (!el) return;
    const rows = S.rows.filter((r) => inScope(r) && (S.watch === 'Zero' ? r.zero : r.watch === S.watch)).sort((a, b) => b.prev_fy - a.prev_fy);
    const l = L();
    el.innerHTML = `<p class="note">Listing ${cnt(rows.length)} doors.</p><div class="scroll" style="max-height:22rem"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Brand</th><th class="l sec">Rep</th><th>${esc(l.pfy)}</th><th>${esc(l.cy)}</th><th>Change</th></tr></thead><tbody>
      ${rows.slice(0, 500).map((r) => `<tr class="click" data-acc="${esc(r.account)}" title="Open client dashboard"><td class="l">${esc(r.client)}</td><td class="l">${esc(r.brand)}</td><td class="l sec">${esc(r.rep)}</td><td>${rand(r.prev_fy)}</td><td>${rand(r.cy)}</td><td class="${neg(r.variance)}">${short(r.variance, true)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function clientRows() {
    const q = S.q.trim().toLowerCase();
    return S.rows.filter((r) => inScope(r) && (!S.status || r.status === S.status) && (!S.cls || r.class === S.cls) &&
      (!q || String(r.client).toLowerCase().includes(q) || String(r.account).toLowerCase().includes(q)));
  }
  function drawClients() {
    const tb = document.getElementById('cb'); if (!tb) return;
    const rows = sortRows(clientRows(), S.csort);
    document.getElementById('cn').textContent = `Showing ${cnt(Math.min(500, rows.length))} of ${cnt(rows.length)} client lines for the current filters. Search to find any line not listed. Click a client to open their dashboard.`;
    tb.innerHTML = rows.slice(0, 500).map((r) => `<tr class="click" data-acc="${esc(r.account)}"><td class="l">${esc(r.client)}</td><td class="l sec">${esc(r.account)}</td><td class="l">${esc(r.brand)}</td><td class="l sec">${esc(r.rep)}</td><td class="l">${r.class}</td><td>${rand(r.prev_fy)}</td><td>${rand(r.py)}</td><td>${rand(r.cy)}</td><td class="${neg(r.variance)}">${short(r.variance, true)}</td><td class="sec${neg(r.growth)}">${pct(r.growth)}</td><td>${rand(r.target)}</td><td class="sec">${rand(r.forecast)}</td><td class="${r.fc_vs_target != null && r.fc_vs_target < 1 ? 'neg' : ''}">${share(r.fc_vs_target)}</td><td class="l${r.status === 'Lost' || r.status === 'Decline' ? ' neg' : ''}">${r.status}</td></tr>`).join('');
  }

  // ---------- charts (plain SVG) ----------
  const tw = (s, px = 12) => String(s).length * px * 0.58;
  function barChart(el, rows, valueOf, labelOf, opts) {
    const W = Math.max(300, el.clientWidth || 600), rowH = 22, top = 6, H = top * 2 + rows.length * rowH;
    const nameW = Math.min(Math.max(...rows.map((r) => tw(r.brand))) + 12, W * 0.4);
    const valW = Math.max(...rows.map((r) => tw(labelOf(r)))) + 10;
    const vals = rows.map(valueOf);
    const lo = opts.zeroBased ? 0 : Math.min(0, ...vals), hi = Math.max(opts.minMax || 0, ...vals);
    const x0 = nameW + (opts.zeroBased ? 0 : valW), x1 = W - valW;
    const X = (v) => x0 + (hi === lo ? 0 : (v - lo) / (hi - lo)) * (x1 - x0);
    const sel = S.f.brand;
    let s = `<svg viewBox="0 0 ${W} ${H}" font-size="12" role="img" aria-label="${esc(opts.label)}">`;
    rows.forEach((r, i) => {
      const v = valueOf(r), y = top + i * rowH, bx = Math.min(X(0), X(v)), bw = Math.max(1, Math.abs(X(v) - X(0)));
      const fill = opts.isBad(v) ? 'var(--red)' : '#111';
      s += `<g data-brand="${esc(r.brand)}" style="cursor:pointer" opacity="${sel && sel !== r.brand ? 0.35 : 1}"><title>${esc(opts.tip(r))}</title>
        <rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
        <text x="0" y="${y + rowH / 2 + 4}" fill="#111">${esc(r.brand)}</text>
        <rect class="gbar${v < 0 ? ' bneg' : ''}" style="animation-delay:${Math.min(i, 25) * 28}ms" x="${bx}" y="${y + 4}" width="${bw}" height="${rowH - 8}" rx="2" fill="${fill}"/>
        <text x="${v < 0 ? X(v) - 4 : X(v) + 4}" y="${y + rowH / 2 + 4}" text-anchor="${v < 0 ? 'end' : 'start'}" fill="#666">${esc(labelOf(r))}</text></g>`;
    });
    if (opts.refAt != null) s += `<line x1="${X(opts.refAt)}" x2="${X(opts.refAt)}" y1="${top}" y2="${H - top}" stroke="#999" stroke-dasharray="4 3"/>`;
    else s += `<line x1="${X(0)}" x2="${X(0)}" y1="${top}" y2="${H - top}" stroke="#bbb"/>`;
    el.innerHTML = s + '</svg>';
    el.querySelectorAll('g[data-brand]').forEach((g) => g.onclick = () => { S.f.brand = S.f.brand === g.dataset.brand ? '' : g.dataset.brand; S.f.rep = ''; render(); });
  }
  function monthChart(el) {
    const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2].slice(0, Math.max(1, months()));
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const acc = new Map(order.map((m) => [m, {m, py: 0, cy: 0}]));
    if (S.f.ctype && !S.ctMonthly) {
      el.innerHTML = '<div class="tc-loading">Loading months for this client type…</div>';
      const want = S.f.ctype;
      loadTypeMonthly().then((d) => { S.ctMonthly = d; if (S.f.ctype === want && document.getElementById('c-mon') === el) monthChart(el); })
        .catch((e) => { el.innerHTML = `<p class="msg err">Months not loaded: ${esc(e.message)}</p>`; });
      return;
    }
    for (const r of S.f.ctype ? S.ctMonthly : S.monthly) {
      if ((S.f.brand && r.brand !== S.f.brand) || (S.f.rep && r.rep !== S.f.rep) || (S.f.ctype && r.client_type !== S.f.ctype)) continue;
      const a = acc.get(r.month_no); if (a) { a.py += r.py; a.cy += r.cy; }
    }
    const rows = [...acc.values()];
    const W = Math.max(300, el.clientWidth || 600), H = 260, m = {l: 64, r: 6, t: 8, b: 24};
    const hi = Math.max(1, ...rows.map((r) => Math.max(r.py, r.cy))), lo = Math.min(0, ...rows.map((r) => Math.min(r.py, r.cy)));
    const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
    const step = (W - m.l - m.r) / rows.length, bw = step * 0.34;
    let s = `<div class="legend"><span><i style="background:#c8c8c8"></i>${esc(L().py)}</span><span><i style="background:#111"></i>${esc(L().cy)}</span></div><svg viewBox="0 0 ${W} ${H}" font-size="11" role="img" aria-label="Monthly purchases">`;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${m.l - 6}" y="${y + 4}" text-anchor="end" fill="#666">${short(v)}</text>`; }
    rows.forEach((r, i) => {
      const cx = m.l + step * i + step / 2;
      const ch = r.py ? ` (${pct(r.cy / r.py - 1)})` : '';
      s += `<g><title>${names[r.m - 1]}: ${L().py} ${rand(r.py)} · ${L().cy} ${rand(r.cy)} · change ${short(r.cy - r.py, true)}${ch}</title>
        <rect class="gcol${r.py < 0 ? ' cneg' : ''}" style="animation-delay:${i * 45}ms" x="${cx - bw - 1}" y="${Y(Math.max(0, r.py))}" width="${bw}" height="${Math.max(0, Math.abs(Y(r.py) - Y(0)))}" fill="#c8c8c8" rx="2"/>
        <rect class="gcol${r.cy < 0 ? ' cneg' : ''}" style="animation-delay:${i * 45 + 90}ms" x="${cx + 1}" y="${Y(Math.max(0, r.cy))}" width="${bw}" height="${Math.max(0, Math.abs(Y(r.cy) - Y(0)))}" fill="#111" rx="2"/>
        <text x="${cx}" y="${H - 6}" text-anchor="middle" fill="#666">${names[r.m - 1]}</text></g>`;
    });
    el.innerHTML = s + '</svg>';
  }
  function drawCharts(brandRows) {
    const v = document.getElementById('c-var'), f = document.getElementById('c-fc'), m = document.getElementById('c-mon');
    if (v) barChart(v, brandRows.slice().sort((a, b) => b.variance - a.variance), (r) => r.variance, (r) => short(r.variance, true),
      {label: 'Change by brand', isBad: (x) => x < 0, tip: (r) => `${r.brand}: ${L().py} ${rand(r.py)}, ${L().cy} ${rand(r.cy)}, change ${short(r.variance, true)} (${pct(r.growth)})`});
    const fr = brandRows.filter((r) => r.fc_vs_target != null).sort((a, b) => b.fc_vs_target - a.fc_vs_target);
    if (f) { if (fr.length) barChart(f, fr, (r) => r.fc_vs_target, (r) => share(r.fc_vs_target), {label: 'Forecast vs target', zeroBased: true, minMax: 1.05, refAt: 1, isBad: (x) => x < 1, tip: (r) => `${r.brand}: target ${rand(r.target)}, forecast ${rand(r.forecast)}, gap ${short(r.gap, true)}`}); else f.innerHTML = '<p class="note">No targets for this selection.</p>'; }
    if (m) monthChart(m);
  }
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.tab === 'dash' && S.rows.length) drawCharts(brandRowsAdj()); if (S.tab === 'clients' && S.client && S.cdata) drawClientChart(); }, 200); });

  // ---------- motion helpers ----------
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Counts KPI numbers up from zero, then restores the exact original text.
  function countUp(root) {
    if (calm() || !window.requestAnimationFrame) return;
    root.querySelectorAll('.kv, .count').forEach((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) { if (/\d/.test(node.nodeValue)) break; }
      if (!node) return;
      const orig = node.nodeValue;
      const m = /^([^0-9]*?)(\d[\d\s\u00a0,]*(?:\.\d+)?)(.*)$/s.exec(orig);
      if (!m) return;
      const numTxt = m[2].replace(/[\s\u00a0]+$/, ''), tail = m[2].slice(numTxt.length) + m[3];
      const target = Number(numTxt.replace(/[\s\u00a0,]/g, ''));
      if (!isFinite(target) || target === 0) return;
      const dec = (numTxt.split('.')[1] || '').length, grouped = /[\s\u00a0,]/.test(numTxt);
      const fmt = (v) => dec ? v.toFixed(dec) : grouped ? nf.format(Math.round(v)) : String(Math.round(v));
      const t0 = performance.now(), dur = 750;
      const step = (t) => {
        if (!node.isConnected) return;
        const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        node.nodeValue = k < 1 ? m[1] + fmt(target * e) + tail : orig;
        if (k < 1) requestAnimationFrame(step);
      };
      node.nodeValue = m[1] + fmt(0) + tail;
      requestAnimationFrame(step);
    });
  }
  // Fills progress meters from zero to their value.
  function fillMeters(root) {
    root.querySelectorAll('.meter i[data-w]').forEach((i) => {
      if (calm()) { i.style.width = i.dataset.w; return; }
      i.style.width = '0';
      requestAnimationFrame(() => requestAnimationFrame(() => { i.style.width = i.dataset.w; }));
    });
  }

  // ---------- clients ----------
  const MNAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ymKey = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
  const ymLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${MNAMES[m - 1]} ${y}`; };
  const nowKey = () => { const d = new Date(); return ymKey(d.getFullYear(), d.getMonth() + 1); };
  const canEditClients = () => !!S.me; // every role can add client goals and notes
  // Financial-year months (March to February) for the current data, as {key, m, y}.
  function fyMonths() {
    const st = S.settings;
    const y0 = Number((st.cy_start || '').slice(0, 4)) || (st.as_at ? (Number(st.as_at.slice(5, 7)) >= 3 ? Number(st.as_at.slice(0, 4)) : Number(st.as_at.slice(0, 4)) - 1) : new Date().getFullYear());
    return [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2].map((m) => { const y = m >= 3 ? y0 : y0 + 1; return {key: ymKey(y, m), m, y}; });
  }
  // Index of a FY month (0 = March); months before this index are in the latest extract.
  const dataMonthCount = () => months();

  function accountsFrom(rows) {
    const acc = new Map();
    for (const r of rows) {
      let a = acc.get(r.account);
      if (!a) { a = {account: r.account, client: r.client, segment: r.segment, brands: new Set(), reps: new Set(), py: 0, cy: 0, prev_fy: 0, target: 0, forecast: 0, best: 'NA'}; acc.set(r.account, a); }
      a.brands.add(r.brand); if (r.rep !== 'No rep') a.reps.add(r.rep);
      a.py += r.py; a.cy += r.cy; a.prev_fy += r.prev_fy; a.target += r.target; a.forecast += r.forecast;
      if ('A B C NA'.indexOf(r.class) < 'A B C NA'.indexOf(a.best)) a.best = r.class;
    }
    return [...acc.values()].map((a) => ({...a, py: r2(a.py), cy: r2(a.cy), prev_fy: r2(a.prev_fy), target: r2(a.target), forecast: r2(a.forecast),
      variance: r2(a.cy - a.py), growth: a.py > 0 ? a.cy / a.py - 1 : null, fc_vs_target: a.target > 0 ? a.forecast / a.target : null,
      nbrands: a.brands.size, repList: [...a.reps].sort().join(', ') || 'No rep'}));
  }

  // Clients page quick filters, worked out on the accounts in view (so they follow the Brand, Rep and Client type filters).
  // Top 20 = biggest 20 on previous FY purchases; to watch = declining clients of every client type (this year below the same
  // period last year), top 40 ranked on previous FY; zero = nothing net so far this FY (credit notes netted off).
  const LFIL = [['', 'All clients'], ['top', 'Top 20 accounts'], ['watch', 'Clients to watch'], ['zero', 'Zero purchases']];
  function listFlags(list) {
    const byFy = (x, y) => y.prev_fy - x.prev_fy || String(x.client).localeCompare(String(y.client));
    const rank = (arr, n) => new Map(arr.sort(byFy).slice(0, n).map((a, i) => [a.account, i + 1]));
    return {
      top: rank(list.filter((a) => a.prev_fy > 0), 20),
      watch: rank(list.filter((a) => a.py > 0 && a.cy < a.py), 40),
      zero: new Map(list.filter((a) => !(a.cy > 0)).map((a) => [a.account, 0]))
    };
  }
  if (!document.getElementById('lf-css')) {
    const css = document.createElement('style'); css.id = 'lf-css';
    css.textContent = '.lf-tog{display:flex;flex-wrap:wrap;gap:.4rem;margin:.1rem 0 .5rem}.lf-t{font:inherit;font-size:.8rem;padding:.45rem .8rem;border:1px solid #000;border-radius:3px;background:#fff;color:#000;cursor:pointer;min-height:36px}.lf-t b{display:inline-block;margin-left:.4rem;padding:0 .4rem;border-radius:9px;background:#eee;font-size:.72rem}.lf-t.on{background:#000;color:#fff}.lf-t.on b{background:var(--red);color:#fff}.lf-t:focus-visible{outline:3px solid var(--red);outline-offset:1px}.lf-def{border-left:3px solid var(--red);padding:.35rem .6rem;background:#fafafa}.lf-rank{display:inline-block;min-width:1.6rem;margin-right:.35rem;padding:0 .3rem;border-radius:3px;background:#000;color:#fff;font-size:.7rem;text-align:center}@media (max-width:700px){.lf-t{flex:1 1 45%}}';
    document.head.appendChild(css);
  }

  function openClient(account) {
    S.client = account; S.cdata = null; S.cmonth = null; S.tab = 'clients';
    render(); window.scrollTo(0, 0);
  }

  async function renderClients(main) {
    if (!S.rows.length) { main.innerHTML = '<div class="card"><h2>No clients yet</h2><p class="note">No sales lines are linked to your access yet.</p></div>'; return; }
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    const reps = [...new Set(S.rows.filter((r) => !S.f.brand || r.brand === S.f.brand).map((r) => r.rep))].sort((a, b) => a.localeCompare(b));
    const key = nowKey(), l = L();
    main.innerHTML = `
      <section><p class="sub">Pick a client to open their dashboard: purchases by brand, month by month, and this month’s plan, goal and notes.</p></section>
      <div class="filters">
        <label>Brand <select id="lb"><option value="">All my brands</option>${brands.map((b) => `<option ${b === S.f.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <label>Rep <select id="lr"><option value="">All reps</option>${reps.map((p) => `<option ${p === S.f.rep ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        ${typeSelect('ls', 'Client type')}
      </div>
      ${brandChips(brands)}
      <section class="card"><h2>Find a client</h2>
        <div class="lf-tog" role="tablist" aria-label="Show clients" id="lfil"></div>
        <p class="note lf-def" id="lfd" hidden></p>
        <div class="tools"><input type="search" id="lq" placeholder="Search client name or account number" value="${esc(S.lq)}" autocomplete="off"></div>
        <p class="note" id="ln"></p>
        <div class="scroll"><table class="t" id="tb-list"><thead><tr>${th('client', 'Client', 'l')}${th('account', 'Account', 'l sec')}${th('nbrands', 'Brands', 'sec')}${th('best', 'Best class', 'l sec')}${th('prev_fy', l.pfy, 'sec')}${th('py', l.py, '')}${th('cy', l.cy, '')}${th('variance', 'Change', '')}${th('fc_vs_target', 'Fcst vs target', 'sec')}${th('goal', 'Goal ' + MNAMES[Number(key.slice(5)) - 1].slice(0, 3), '')}${th('note', 'Latest note', 'l')}</tr></thead><tbody id="lbody"></tbody></table></div></section>`;
    const redraw = () => renderClients(main);
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('lb', 'change', (e) => { S.f.brand = e.target.value; S.f.rep = ''; redraw(); });
    on('lr', 'change', (e) => { S.f.rep = e.target.value; redraw(); });
    on('ls', 'change', (e) => { S.f.ctype = e.target.value; redraw(); });
    bindChips(main, redraw);
    const list = accountsFrom(S.rows.filter((r) => inScope(r)));
    const flags = listFlags(list.slice());
    if (S.lfil && !flags[S.lfil]) S.lfil = '';
    const goals = new Map(), lastNote = new Map();
    const scopeTxt = `${S.f.brand ? 'for ' + esc(S.f.brand) : 'across the brands you can see (combined)'}${S.f.rep ? ', ' + esc(S.f.rep) : ''}${S.f.ctype ? ', client type ' + esc(S.f.ctype) : ''}`;
    const DEF = {
      top: `<b>Top 20 accounts:</b> the 20 biggest clients on ${esc(l.pfy)} purchases (March–February), ${scopeTxt}. The number shows their rank.`,
      watch: `<b>Clients to watch:</b> declining clients of every client type (${esc(l.cy)} below the same period in ${esc(l.py)}), the top 40 ranked on ${esc(l.pfy)} purchases, ${scopeTxt}. The number shows their rank.`,
      zero: `<b>Zero purchases:</b> clients with no net purchases so far this financial year (${esc(S.settings.period_label || '')} ${esc(l.cy)}), ${scopeTxt}. Credit notes are netted off.`
    };
    const drawFil = () => {
      const t = document.getElementById('lfil'); if (!t) return;
      t.innerHTML = LFIL.map(([k, lab]) => `<button type="button" role="tab" class="lf-t ${S.lfil === k ? 'on' : ''}" data-lf="${k}" aria-selected="${S.lfil === k}">${lab} <b>${cnt(k ? flags[k].size : list.length)}</b></button>`).join('');
      const d = document.getElementById('lfd'); d.hidden = !S.lfil; d.innerHTML = S.lfil ? DEF[S.lfil] : '';
      t.querySelectorAll('[data-lf]').forEach((b) => b.onclick = (e) => {
        e.stopPropagation(); S.lfil = b.dataset.lf;
        if (S.lfil) S.lsort = {key: 'prev_fy', dir: -1}; // biggest first, as ranked
        drawFil(); draw();
      });
    };
    const draw = () => {
      const q = S.lq.trim().toLowerCase(), fl = S.lfil ? flags[S.lfil] : null;
      const rows = sortRows(list.filter((a) => (!fl || fl.has(a.account)) && (!q || String(a.client).toLowerCase().includes(q) || String(a.account).toLowerCase().includes(q))).map((a) => ({...a, goal: goals.has(a.account) ? goals.get(a.account) : null, note: lastNote.has(a.account) ? lastNote.get(a.account).body : ''})), S.lsort);
      document.getElementById('ln').textContent = `Showing ${cnt(Math.min(300, rows.length))} of ${cnt(rows.length)} clients${fl ? ' (' + LFIL.find((x) => x[0] === S.lfil)[1] + ')' : ''} for the current filters. Totals cover the brands you can see.`;
      document.getElementById('lbody').innerHTML = rows.slice(0, 300).map((a) => `<tr class="click" data-acc="${esc(a.account)}"><td class="l">${fl && fl.get(a.account) ? `<span class="lf-rank" title="Rank">${fl.get(a.account)}</span>` : ''}<b>${esc(a.client)}</b><div class="mini">${esc(a.repList)}</div></td><td class="l sec">${esc(a.account)}</td><td class="sec">${a.nbrands}</td><td class="l sec">${a.best}</td><td class="sec">${rand(a.prev_fy)}</td><td>${rand(a.py)}</td><td>${rand(a.cy)}</td><td class="${neg(a.variance)}">${short(a.variance, true)}</td><td class="sec${a.fc_vs_target != null && a.fc_vs_target < 1 ? ' neg' : ''}">${share(a.fc_vs_target)}</td><td>${a.goal == null ? '<span class="sub">–</span>' : rand(a.goal)}</td><td class="l notecell">${a.note ? `<span class="mini" title="${esc(a.note)}">${esc(a.note.length > 70 ? a.note.slice(0, 70) + '…' : a.note)}</span>` : '<span class="sub">–</span>'}</td></tr>`).join('');
    };
    on('lq', 'input', (e) => { S.lq = e.target.value; draw(); });
    document.querySelectorAll('#tb-list th[data-s]').forEach((h) => h.onclick = () => { const kk = h.dataset.s; S.lsort = {key: kk, dir: S.lsort.key === kk ? -S.lsort.dir : ['client', 'account', 'best'].includes(kk) ? 1 : -1}; draw(); });
    main.onclick = (e) => { const tr = e.target.closest('tr[data-acc]'); if (tr) openClient(tr.dataset.acc); };
    drawFil(); draw();
    const [{data}, nres] = await Promise.all([sb.from('client_goals').select('account,goal').eq('month', key),
      sb.from('client_notes').select('account,body,created_at').order('created_at', {ascending: false}).limit(3000)]);
    if (!document.getElementById('lbody')) return;
    if (data) for (const g of data) goals.set(g.account, Number(g.goal));
    if (nres.data) for (const n of nres.data) if (!lastNote.has(n.account)) lastNote.set(n.account, n);
    draw();
  }

  async function loadClientData(account) {
    const [m, g, n] = await Promise.all([
      sb.from('client_monthly').select('brand,month_no,py,cy,pfy').eq('account', account),
      sb.from('client_goals').select('*').eq('account', account),
      sb.from('client_notes').select('*').eq('account', account).order('created_at', {ascending: false})
    ]);
    for (const x of [m, g, n]) if (x.error) throw x.error;
    return {account, monthly: m.data.map((r) => ({...r, month_no: Number(r.month_no), py: Number(r.py), cy: Number(r.cy), pfy: Number(r.pfy || 0)})),
      goals: new Map(g.data.map((r) => [r.month, r])), notes: n.data};
  }

  // Actual purchases for a month key (all brands the user can see unless byBrand): null when the month is not in the latest extract.
  function monthActual(key, field = 'cy', byBrand = false) {
    const fm = fyMonths(), idx = fm.findIndex((x) => x.key === key);
    if (idx < 0 || (field !== 'pfy' && idx >= dataMonthCount())) return null;
    const mo = fm[idx].m;
    return r2(S.cdata.monthly.filter((r) => r.month_no === mo && (!byBrand || !S.f.brand || r.brand === S.f.brand)).reduce((s, r) => s + r[field], 0));
  }

  async function renderClientDash(main) {
    const account = S.client;
    const all = S.rows.filter((r) => r.account === account);
    if (!all.length) { S.client = null; return renderClients(main); }
    if (!S.cdata || S.cdata.account !== account) {
      main.innerHTML = '<div class="tc-loading">Loading client…</div>';
      try { S.cdata = await loadClientData(account); } catch (e) { main.innerHTML = `<p class="msg err">Could not load this client: ${esc(e.message)}</p>`; return; }
      if (S.client !== account || S.tab !== 'clients') return;
    }
    const l = L(), st = S.settings;
    const brands = [...new Set(all.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    if (S.f.brand && !brands.includes(S.f.brand)) S.f.brand = '';
    const lines = all.filter((r) => !S.f.brand || r.brand === S.f.brand);
    const k = summarize(lines, false);
    const head = all[0], reps = [...new Set(all.map((r) => r.rep))].filter((r) => r !== 'No rep');
    const fm = fyMonths(), cur = nowKey();
    const opts = fm.map((x) => x.key); if (!opts.includes(cur)) opts.push(cur);
    if (!S.cmonth) S.cmonth = opts.includes(cur) ? cur : opts[Math.max(0, dataMonthCount() - 1)];
    const mk = S.cmonth, goalRow = S.cdata.goals.get(mk), goal = goalRow ? Number(goalRow.goal) : null;
    const actual = monthActual(mk), lastYear = monthActual(mk, 'pfy');
    const asAtKey = st.as_at ? st.as_at.slice(0, 7) : '';
    const partial = actual != null && mk === asAtKey;
    const pctGoal = goal && actual != null ? actual / goal : null;
    const edit = canEditClients();
    const monthNotes = S.cdata.notes.filter((n) => n.month === mk);
    const otherNotes = S.cdata.notes.length - monthNotes.length;
    const canDel = (n) => edit && (n.author_email === S.me.email || S.me.role === 'manager');
    const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}); };
    const canType = S.me.role === 'admin' || S.me.role === 'manager';
    const typeCell = (r) => {
      const t = S.ctypes.get(r.brand + '|' + r.account), by = t ? `<div class="mini">${esc(t.updated_by)} · ${esc(stamp(t.updated_at))}</div>` : '';
      if (!canType) return `${t ? esc(t.client_type) : '<span class="sub">' + NOT_SET + '</span>'}${by}`;
      return `<select class="ctsel" data-b="${esc(r.brand)}" data-a="${esc(r.account)}" aria-label="Client type for ${esc(r.brand)}"><option value="">${NOT_SET}</option>${CTYPES.map((x) => `<option ${t && t.client_type === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>${by}`;
    };
    main.innerHTML = `
      <div class="crumbs"><button class="btn ghost" id="cback">← All clients</button></div>
      <section class="card cl-head">
        <div><h2 class="cl-name">${esc(head.client)}</h2>
          <p class="sub">Account ${esc(account)} · ${esc([...new Set(all.map((r) => r.ctype))].sort().join(' / '))} · ${brands.length} brand${brands.length === 1 ? '' : 's'} you can see · ${reps.length ? 'Rep: ' + esc(reps.join(', ')) : 'No single rep'}</p></div>
        <div id="cl-latest"></div>
        ${brands.length > 1 ? `<div class="chips" role="group" aria-label="Filter by brand"><button type="button" data-cchip="" class="${S.f.brand ? '' : 'on'}">All brands</button>${brands.map((b) => `<button type="button" data-cchip="${esc(b)}" class="${b === S.f.brand ? 'on' : ''}">${esc(b)}</button>`).join('')}</div>` : ''}
      </section>
      <section class="kpis">
        ${kpi(`Purchases ${l.cy}`, short(k.cy), `${esc(st.period_label || '')} · ${l.py}: ${rand(k.py)}`)}
        ${kpi(`Change on ${l.py}`, `<span class="${neg(k.variance)}">${short(k.variance, true)}</span>`, `Growth: <span class="${neg(k.growth)}">${pct(k.growth)}</span>`)}
        ${kpi(`${l.pfy} purchases`, short(k.prev_fy), 'Previous full year, March–February')}
        ${kpi(`Target ${l.fy}`, short(k.target), `<span class="${k.achieved != null && k.achieved < TG() ? 'neg' : ''}">${share(k.achieved)}</span> achieved · ${share(TG())} time gone`)}
        ${kpi(`Forecast ${l.fy}`, short(k.forecast), `<span class="${k.fc_vs_target != null && k.fc_vs_target < 1 ? 'neg' : ''}">${share(k.fc_vs_target)}</span> of target`)}
        ${kpi(`Goal ${MNAMES[Number(mk.slice(5)) - 1]}`, goal == null ? '–' : short(goal), goal == null ? (edit ? 'Not set yet' : 'Not set') : actual == null ? 'Actual not in the latest extract yet' : `<span class="${pctGoal < 1 ? 'neg' : ''}">${share(pctGoal)}</span> achieved${partial ? ' so far' : ''}`)}
      </section>
      <div class="grid">
        <section class="card"><h2>Month by month</h2><p class="note">Net purchases per month, ${esc(l.py)} vs ${esc(l.cy)}${S.f.brand ? ' for ' + esc(S.f.brand) : ''}. ${S.f.brand ? 'Goal marks show with all brands selected, because the goal is one total per client.' : 'Red marks show the monthly goals set for this client.'}</p><div class="chart" id="c-cl"></div></section>
        <section class="card plan"><h2>Monthly plan</h2>
          <div class="tools"><select id="cm">${opts.map((o) => `<option value="${o}" ${o === mk ? 'selected' : ''}>${ymLabel(o)}${o === cur ? ' (this month)' : ''}</option>`).join('')}</select></div>
          <div class="goalbox">
            <div class="gl"><span class="kl">Turnover goal</span><span class="kv count">${goal == null ? '–' : rand(goal)}</span>
              ${goalRow ? `<span class="mini">Set by ${esc(goalRow.updated_by)} · ${esc(stamp(goalRow.updated_at))}</span>` : ''}</div>
            <div class="gl"><span class="kl">Actual${partial ? ' so far' : ''}</span><span class="kv count">${actual == null ? '–' : rand(actual)}</span>
              <span class="mini">${actual == null ? `Appears once an extract covering ${ymLabel(mk)} is published${st.as_at ? ' (data runs to ' + esc(fmtDate(st.as_at)) + ')' : ''}.` : partial ? 'Data runs to ' + esc(fmtDate(st.as_at)) : 'Full month'}</span></div>
          </div>
          ${pctGoal != null ? `<div class="meter${pctGoal < 1 ? '' : ' ok'}" title="${share(pctGoal)} of goal"><i data-w="${Math.min(100, pctGoal * 100).toFixed(1)}%"></i></div>` : ''}
          <p class="note">For reference: ${l.fy} target ÷ 12 = ${rand(k.target / 12)}${lastYear != null ? ` · same month last year = ${rand(lastYear)}` : ''}.${brands.length > 1 ? ' The goal is one total for the client; goal, actual and same-month figures cover all the brands you can see.' : ''}</p>
          ${edit ? `<div class="form goalform"><label>Goal for ${esc(ymLabel(mk))} (R, excl. VAT)<input type="text" inputmode="decimal" id="cg" value="${goal == null ? '' : goal}" placeholder="e.g. 25000"></label>
            <button class="btn red" id="cgs">${goal == null ? 'Set goal' : 'Update goal'}</button>${goal != null ? '<button class="btn ghost" id="cgx">Remove</button>' : ''}</div>` : '<p class="note">Reps and managers set goals and add notes; you can read them here.</p>'}
          <div class="msg" id="cgm"></div>
          <h3 class="h3">Plans and notes for ${esc(ymLabel(mk))}</h3>
          ${edit ? `<div class="noteform"><select id="nk"><option>Plan</option><option>Note</option></select><textarea id="nb" rows="3" maxlength="4000" placeholder="E.g. visit plan, promotions to present, education booked, follow-ups"></textarea><button class="btn" id="ns">Add</button></div>` : ''}
          <ul class="notes">${monthNotes.map((n) => `<li class="${n.kind === 'Plan' ? 'isplan' : ''}"><div class="nh"><span class="tag">${esc(n.kind)}</span><span class="mini">${esc(n.author_name || n.author_email)} · ${esc(stamp(n.created_at))}</span>${canDel(n) ? `<button class="lnk" data-ndel="${n.id}">Delete</button>` : ''}</div><div class="nbody">${esc(n.body)}</div></li>`).join('') || '<li class="empty">Nothing added for this month yet.</li>'}</ul>
          ${otherNotes ? `<p class="note">${cnt(otherNotes)} more note${otherNotes === 1 ? '' : 's'} in other months; pick a month above to see them.</p>` : ''}
        </section>
      </div>
      <section class="card" id="cl-ly"></section>
      <section class="card"><h2>Brands for this client</h2><p class="note">Target = ${esc(l.pfy)} × (1 + brand growth requirement). Forecast = ${esc(l.cy)} so far ÷ ${em()} × 12. Client type is set per brand${canType ? '; choose it from the list and it saves straight away. It is kept when new extracts are published' : ' by managers and admins'}.</p>
        <div class="msg" id="ctm"></div>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Brand</th><th class="l">Client type</th><th class="l sec">Rep</th><th class="l">Class</th><th class="sec">${esc(l.pfy)}</th><th>${esc(l.py)}</th><th>${esc(l.cy)}</th><th>Change</th><th>Target</th><th class="sec">Forecast</th><th>Fcst vs target</th><th class="l">Status</th></tr></thead><tbody>
        ${all.slice().sort((a, b) => b.cy - a.cy).map((r) => `<tr class="${r.brand === S.f.brand ? 'sel' : ''}"><td class="l">${esc(r.brand)}</td><td class="l">${typeCell(r)}</td><td class="l sec">${esc(r.rep)}</td><td class="l">${r.class}</td><td class="sec">${rand(r.prev_fy)}</td><td>${rand(r.py)}</td><td>${rand(r.cy)}</td><td class="${neg(r.variance)}">${short(r.variance, true)}</td><td>${rand(r.target)}</td><td class="sec">${rand(r.forecast)}</td><td class="${r.fc_vs_target != null && r.fc_vs_target < 1 ? 'neg' : ''}">${share(r.fc_vs_target)}</td><td class="l${r.status === 'Lost' || r.status === 'Decline' ? ' neg' : ''}">${r.status}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="note">Call cycle for class ${esc(lines.reduce((b, r) => ('A B C NA'.indexOf(r.class) < 'A B C NA'.indexOf(b) ? r.class : b), 'NA'))}: ${esc(CYCLE[lines.reduce((b, r) => ('A B C NA'.indexOf(r.class) < 'A B C NA'.indexOf(b) ? r.class : b), 'NA')])}.</p></section>`;
    const redraw = () => renderClientDash(main);
    document.getElementById('cback').onclick = () => { S.client = null; S.cdata = null; render(); };
    main.querySelectorAll('[data-cchip]').forEach((c) => c.onclick = () => { S.f.brand = c.dataset.cchip; S.f.rep = ''; redraw(); });
    document.getElementById('cm').onchange = (e) => { S.cmonth = e.target.value; redraw(); };
    const say = (t, err) => { const m = document.getElementById('cgm'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
    main.querySelectorAll('select.ctsel').forEach((sel) => sel.onchange = async () => {
      const m = document.getElementById('ctm'); m.className = 'msg'; m.textContent = 'Saving…'; sel.disabled = true;
      try { const v = await saveClientType(sel.dataset.b, sel.dataset.a, sel.value); await redraw(); const m2 = document.getElementById('ctm'); if (m2) m2.textContent = `Saved: ${sel.dataset.b} client type is now ${v}.`; }
      catch (e) { sel.disabled = false; m.className = 'msg err'; m.textContent = 'Client type not saved: ' + e.message; }
    });
    if (edit) {
      document.getElementById('cgs').onclick = async (e) => {
        const raw = document.getElementById('cg').value.replace(/[\sR,]/gi, '');
        const v = Number(raw);
        if (!raw || !isFinite(v) || v < 0) return say('Enter the goal as a rand amount, e.g. 25000.', true);
        e.target.disabled = true;
        const row = {account, month: mk, goal: r2(v), updated_by: S.me.email, updated_at: new Date().toISOString()};
        const {error} = await sb.from('client_goals').upsert(row);
        if (error) { e.target.disabled = false; return say('Goal not saved: ' + error.message, true); }
        S.cdata.goals.set(mk, row); redraw();
      };
      const gx = document.getElementById('cgx');
      if (gx) gx.onclick = async () => {
        if (!confirm(`Remove the ${ymLabel(mk)} goal?`)) return;
        const {error} = await sb.from('client_goals').delete().eq('account', account).eq('month', mk);
        if (error) return say('Goal not removed: ' + error.message, true);
        S.cdata.goals.delete(mk); redraw();
      };
      document.getElementById('ns').onclick = async (e) => {
        const body = document.getElementById('nb').value.trim();
        if (!body) return say('Type a plan or note first.', true);
        e.target.disabled = true;
        const {data, error} = await sb.from('client_notes').insert({account, month: mk, kind: document.getElementById('nk').value, body, author_email: S.me.email, author_name: S.me.full_name || null}).select().single();
        if (error) { e.target.disabled = false; return say('Not saved: ' + error.message, true); }
        S.cdata.notes.unshift(data); redraw();
      };
      main.querySelectorAll('[data-ndel]').forEach((b) => b.onclick = async () => {
        if (!confirm('Delete this note?')) return;
        const id = Number(b.dataset.ndel);
        const {error} = await sb.from('client_notes').delete().eq('id', id);
        if (error) return say('Not deleted: ' + error.message, true);
        S.cdata.notes = S.cdata.notes.filter((n) => n.id !== id); redraw();
      });
    }
    drawClientChart(); countUp(main); fillMeters(main);
    window.TCPlan.clientExtras(main, account, mk);
  }

  function drawClientChart() {
    const el = document.getElementById('c-cl'); if (!el || !S.cdata) return;
    const fm = fyMonths(), n = Math.max(1, dataMonthCount());
    const goalIdx = S.f.brand ? [] : fm.map((x, i) => (S.cdata.goals.has(x.key) ? i : -1)).filter((i) => i >= 0);
    const upto = Math.max(n, goalIdx.length ? Math.max(...goalIdx) + 1 : 0);
    const rows = fm.slice(0, upto).map((x, i) => {
      const inData = i < n;
      const pick = (f) => (inData ? S.cdata.monthly.filter((r) => r.month_no === x.m && (!S.f.brand || r.brand === S.f.brand)).reduce((s, r) => s + r[f], 0) : 0);
      const g = S.f.brand ? null : S.cdata.goals.get(x.key);
      return {x, py: pick('py'), cy: pick('cy'), goal: g ? Number(g.goal) : null, inData};
    });
    const W = Math.max(300, el.clientWidth || 600), H = 240, m = {l: 64, r: 6, t: 8, b: 24};
    const hi = Math.max(1, ...rows.map((r) => Math.max(r.py, r.cy, r.goal || 0))), lo = Math.min(0, ...rows.map((r) => Math.min(r.py, r.cy)));
    const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
    const step = (W - m.l - m.r) / rows.length, bw = step * 0.32;
    let s = `<div class="legend"><span><i style="background:#c8c8c8"></i>${esc(L().py)}</span><span><i style="background:#111"></i>${esc(L().cy)}</span><span><i style="background:var(--red);height:3px;vertical-align:3px"></i>Goal</span></div><svg viewBox="0 0 ${W} ${H}" font-size="11" role="img" aria-label="Client purchases by month">`;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${m.l - 6}" y="${y + 4}" text-anchor="end" fill="#666">${short(v)}</text>`; }
    rows.forEach((r, i) => {
      const cx = m.l + step * i + step / 2, nm = MNAMES[r.x.m - 1].slice(0, 3);
      s += `<g><title>${ymLabel(r.x.key)}: ${r.inData ? `${L().py} ${rand(r.py)} · ${L().cy} ${rand(r.cy)}` : 'not in the latest extract yet'}${r.goal != null ? ` · goal ${rand(r.goal)}` : ''}</title>
        <rect class="gcol${r.py < 0 ? ' cneg' : ''}" style="animation-delay:${i * 45}ms" x="${cx - bw - 1}" y="${Y(Math.max(0, r.py))}" width="${bw}" height="${Math.max(0, Math.abs(Y(r.py) - Y(0)))}" fill="#c8c8c8" rx="2"/>
        <rect class="gcol${r.cy < 0 ? ' cneg' : ''}" style="animation-delay:${i * 45 + 90}ms" x="${cx + 1}" y="${Y(Math.max(0, r.cy))}" width="${bw}" height="${Math.max(0, Math.abs(Y(r.cy) - Y(0)))}" fill="#111" rx="2"/>
        ${r.goal != null ? `<line class="gmark" style="animation-delay:${400 + i * 45}ms" x1="${cx - bw - 4}" x2="${cx + bw + 4}" y1="${Y(r.goal)}" y2="${Y(r.goal)}" stroke="var(--red)" stroke-width="3" stroke-linecap="round"/>` : ''}
        <text x="${cx}" y="${H - 6}" text-anchor="middle" fill="${r.x.key === S.cmonth ? 'var(--red)' : '#666'}" font-weight="${r.x.key === S.cmonth ? 700 : 400}">${nm}</text></g>`;
    });
    el.innerHTML = s + '</svg>';
  }

  // ---------- export ----------
  function renderExport(main) {
    const brands = [...new Set(S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
    main.innerHTML = `<section class="card"><h2>Export to Excel</h2>
      <p class="note">Download a formatted Excel workbook of your data: a brand summary plus one sheet per brand with every client line (${esc(L().pfy)}, ${esc(L().py)}, ${esc(L().cy)}, change, target, forecast, class, rep and status). With planning sheets ticked, it also adds, for the chosen month: client planning (last year’s same month vs this year vs the rep’s goal, with notes), all notes and plans, products bought (last year and this year) and rep targets vs planned vs actual. Only data you have access to is included.</p>
      <div class="form">
        <label>Brand<select id="xb"><option value="">All my brands (one sheet each)</option>${brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>
        <label>Rep<select id="xr"><option value="">All reps</option>${[...new Set(S.rows.map((r) => r.rep))].sort().map((p) => `<option>${esc(p)}</option>`).join('')}</select></label>
        <label>Accounts<select id="xs"><option value="">All accounts</option><option value="Salon">Salons only</option><option value="TPO">TPOs only</option></select></label>
        <label>Planning month<select id="xmo">${window.TCPlan.monthOptions().map((o) => `<option value="${o}" ${o === nowKey() ? 'selected' : ''}>${ymLabel(o)}</option>`).join('')}</select></label>
        <label style="flex-direction:row;align-items:center;gap:.4rem"><input type="checkbox" id="xpl" checked>Include monthly planning sheets</label>
        <button class="btn red" id="xgo" ${S.rows.length ? '' : 'disabled'}>Download Excel</button>
      </div><div class="msg" id="xm"></div></section>`;
    document.getElementById('xgo').onclick = async (ev) => {
      const xm = document.getElementById('xm'); xm.className = 'msg';
      try {
        ev.target.disabled = true; xm.textContent = 'Preparing your workbook…';
        const f = {brand: document.getElementById('xb').value, rep: document.getElementById('xr').value, seg: document.getElementById('xs').value,
          month: document.getElementById('xmo').value, plan: document.getElementById('xpl').checked};
        const n = await exportXlsx(f);
        xm.textContent = n ? `Downloaded ${cnt(n)} client lines${f.plan ? ` plus planning sheets for ${ymLabel(f.month)}` : ''}.` : 'No client lines match that selection.';
      } catch (e) { xm.className = 'msg err'; xm.textContent = 'Export failed: ' + e.message; }
      finally { ev.target.disabled = false; }
    };
  }

  async function exportXlsx(f) {
    const X = window.XLSX, l = L(), st = S.settings;
    const rows = S.rows.filter((r) => (!f.brand || r.brand === f.brand) && (!f.rep || r.rep === f.rep) && (!f.seg || r.segment === f.seg));
    if (!rows.length) return 0;
    const font = {name: 'Century Gothic', sz: 10};
    const styles = {
      title: {font: {...font, sz: 14, bold: true}},
      subtitle: {font: {...font, sz: 9, color: {rgb: '666666'}}},
      head: {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '000000'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}},
      total: {font: {...font, bold: true}, fill: {fgColor: {rgb: 'EDEDED'}}}
    };
    const fmt = {rand: '"R "#,##0;[Red]-"R "#,##0;"-"', pct: '0.0%;[Red]-0.0%;"-"', int: '#,##0', text: '@'};
    const sheetOf = (title, subtitle, cols, data, totals) => {
      const aoa = [[title], [subtitle], [], cols.map((c) => c[0]), ...data.map((r) => cols.map((c) => c[2](r)))];
      if (totals) aoa.push(cols.map((c, i) => (i === 0 ? 'Total' : c[3] ? c[3](totals) : '')));
      const ws = X.utils.aoa_to_sheet(aoa);
      const set = (r, c, s) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = s; };
      set(0, 0, styles.title); set(1, 0, styles.subtitle);
      cols.forEach((c, ci) => set(3, ci, styles.head));
      for (let ri = 4; ri < aoa.length; ri++) cols.forEach((c, ci) => {
        const ref = X.utils.encode_cell({r: ri, c: ci}); const cell = ws[ref]; if (!cell) return;
        const isTot = totals && ri === aoa.length - 1;
        cell.s = {...(isTot ? styles.total : {}), font: {...font, bold: !!isTot}, numFmt: fmt[c[1]] || undefined, alignment: {horizontal: c[1] === 'text' ? 'left' : 'right'}};
        if (isTot) cell.s.fill = styles.total.fill;
      });
      ws['!cols'] = cols.map((c) => ({wch: c[4] || (c[1] === 'text' ? 18 : 14)}));
      ws['!rows'] = [{hpt: 20}, {hpt: 14}, {hpt: 6}, {hpt: 30}];
      ws['!autofilter'] = {ref: X.utils.encode_range({s: {r: 3, c: 0}, e: {r: 3 + data.length, c: cols.length - 1}})};
      return ws;
    };
    const filtersTxt = [f.brand || 'All my brands', f.rep || 'All reps', f.seg === 'TPO' ? 'TPOs only' : f.seg === 'Salon' ? 'Salons only' : 'All accounts'].join(' · ');
    const subtitle = `${st.period_label || ''} ${l.py} vs ${l.cy} · data to ${st.as_at ? fmtDate(st.as_at) : '–'} · ${filtersTxt} · net, excl. VAT`;
    const wb = X.utils.book_new();
    // summary
    const xo = {rep: f.rep, seg: f.seg};
    const sum = byBrand(rows).map((b) => adjusted(b, rows.filter((r) => r.brand === b.brand), xo)).sort((a, b) => b.cy - a.cy);
    const tot = adjusted(summarize(rows, false), rows, xo);
    const sCols = [
      ['Brand', 'text', (r) => r.brand, null, 24], [l.py, 'rand', (r) => r.py, (t) => t.py], [l.cy, 'rand', (r) => r.cy, (t) => t.cy],
      ['Change', 'rand', (r) => r.variance, (t) => t.variance], ['Growth', 'pct', (r) => r.growth ?? '', (t) => t.growth ?? ''],
      [l.pfy, 'rand', (r) => r.prev_fy, (t) => t.prev_fy], ['Growth req', 'pct', (r) => r.growth_req ?? '', (t) => t.growth_req ?? ''],
      [`Target ${l.fy}`, 'rand', (r) => r.target, (t) => t.target], ['Achieved', 'pct', (r) => r.achieved ?? '', (t) => t.achieved ?? ''],
      [`Forecast ${l.fy}`, 'rand', (r) => r.forecast, (t) => t.forecast], ['Fcst vs target', 'pct', (r) => r.fc_vs_target ?? '', (t) => t.fc_vs_target ?? ''],
      ['Clients', 'int', (r) => r.clients_cy, (t) => t.clients_cy], ['New', 'int', (r) => r.new_clients, (t) => t.new_clients], ['Lost', 'int', (r) => r.lost_clients, (t) => t.lost_clients]
    ];
    X.utils.book_append_sheet(wb, sheetOf('Brand summary', subtitle, sCols, sum, tot), 'Brand summary');
    // per brand
    const cCols = [
      ['Client', 'text', (r) => r.client, null, 40], ['Account', 'text', (r) => r.account, null, 12], ['Rep', 'text', (r) => r.rep, null, 22],
      ['Accounts', 'text', (r) => r.segment, null, 9], ['Class', 'text', (r) => r.class, null, 7],
      [l.pfy, 'rand', (r) => r.prev_fy, (t) => t.prev_fy], [l.py, 'rand', (r) => r.py, (t) => t.py], [l.cy, 'rand', (r) => r.cy, (t) => t.cy],
      ['Change', 'rand', (r) => r.variance, (t) => t.variance], ['Growth', 'pct', (r) => r.growth ?? '', (t) => t.growth ?? ''],
      [`Target ${l.fy}`, 'rand', (r) => r.target, (t) => t.target], [`Forecast ${l.fy}`, 'rand', (r) => r.forecast, (t) => t.forecast],
      ['Fcst vs target', 'pct', (r) => r.fc_vs_target ?? '', (t) => t.fc_vs_target ?? ''], ['Status', 'text', (r) => r.status, null, 14]
    ];
    const used = new Set(['Brand summary', 'About', 'Client planning', 'Notes', 'Products', 'Rep targets']);
    for (const b of sum) {
      const br = rows.filter((r) => r.brand === b.brand).sort((x, y) => y.cy - x.cy);
      let name = b.brand.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim(); let i = 2;
      while (used.has(name)) name = (b.brand.slice(0, 28) + ' ' + i++).replace(/[\[\]:*?\/\\]/g, ' ');
      used.add(name);
      X.utils.book_append_sheet(wb, sheetOf(b.brand + ' – clients', subtitle, cCols, br, summarize(br, false)), name);
    }
    // about
    const about = X.utils.aoa_to_sheet([
      ['Twincare Sales Dashboard export'], [],
      ['Exported by', S.me.email], ['Exported at', new Date().toLocaleString('en-ZA')], ['Data to', st.as_at || ''], ['Extract file', st.extract_file || ''],
      ['Filters', filtersTxt], [],
      ['Definitions'],
      ['Values', 'ActualValue: excl. VAT, net of credit notes'],
      ['Comparison', `${st.period_label || ''} ${l.py} vs the same dates in ${l.cy}`],
      ['Target', `${l.pfy} purchases × (1 + brand growth requirement from the CFM cheat sheet); brand summary adjusted for manual monthly targets (manual less calculated)`],
      ['Forecast', `${l.cy} purchases so far ÷ ${em()} months elapsed (latest month by working days) × 12`],
      ['Achieved', `${l.cy} purchases so far ÷ target (time gone ${share(TG())})`],
      ['Class', `Per brand on ${l.pfy} purchases; NA = no ${l.pfy} purchases`],
      ['Rep', 'One rep code served the client for the brand; otherwise “No rep”']
    ]);
    about.A1.s = styles.title; about['!cols'] = [{wch: 16}, {wch: 80}];
    if (f.plan) await window.TCPlan.exportSheets(X, wb, rows, f, {sheetOf});
    X.utils.book_append_sheet(wb, about, 'About');
    const fname = `Twincare sales ${f.brand || 'all brands'} to ${st.as_at || ''}.xlsx`.replace(/[\\/:*?"<>|]/g, ' ');
    X.writeFile(wb, fname);
    return rows.length;
  }

  // ---------- admin: users ----------
  const fmtStamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'}); };
  async function sendInvite(email) {
    const {data, error} = await sb.functions.invoke('invite-user', {body: {email}});
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep generic message */ }
      return msg;
    }
    return data && data.ok ? null : (data && data.error) || 'Unknown error';
  }
  async function loadUsers() {
    const [u, b, r] = await Promise.all([
      sb.from('app_users').select('*').order('email'), sb.from('user_brands').select('*'), sb.from('user_rep_codes').select('*')]);
    for (const x of [u, b, r]) if (x.error) throw x.error;
    S.users = u.data.map((x) => ({...x, brands: b.data.filter((y) => y.email === x.email).map((y) => y.brand), reps: r.data.filter((y) => y.email === x.email).map((y) => y.rep_code)}));
  }
  async function renderUsers(main) {
    main.innerHTML = '<div class="tc-loading">Loading users…</div>';
    try {
      await loadUsers();
      if (!S.catalog) { const {data, error} = await sb.rpc('admin_catalog'); if (error) throw error; S.catalog = data; }
    } catch (e) { main.innerHTML = `<p class="msg err">${esc(e.message)}</p>`; return; }
    const cat = S.catalog || {brands: [], reps: []};
    const brands = [...new Set([...cat.brands, ...S.rows.map((r) => r.brand)])].sort((a, b) => a.localeCompare(b));
    const repMap = new Map(); for (const x of cat.reps) repMap.set(x.code, x.name); for (const r of S.rows) if (r.rep_code !== 'NOREP' && !repMap.has(r.rep_code)) repMap.set(r.rep_code, r.rep);
    const reps = [...repMap].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
    const u = S.editUser || {email: '', full_name: '', role: 'rep', active: true, brands: [], reps: []};
    const repNames = (codes) => codes.map((c) => `${c}${repMap.has(c) ? ' ' + repMap.get(c) : ''}`);
    main.innerHTML = `
      <section class="card"><h2>${S.editUser ? 'Edit user' : 'Add a user'}</h2>
        <p class="note">Everyone only sees the brands assigned to them. <b>Executive</b>, <b>Manager</b> and <b>Admin</b> see the brands ticked below; <b>Admin</b> also manages users and data. <b>Rep</b> sees only clients served by the rep codes ticked below. Everyone can add client goals and notes. Reps only ever see their own clients, targets and notes (plus notes from managers, executives and admins on their clients). After saving, the person signs in at this site with their email.</p>
        <div class="form">
          <label>Email<input type="email" id="ue" value="${esc(u.email)}" ${S.editUser ? 'disabled' : ''} placeholder="name@twincare.co.za"></label>
          <label>Full name<input type="text" id="un" value="${esc(u.full_name || '')}"></label>
          <label>Role<select id="ur">${Object.entries(ROLE_LABEL).map(([k, t]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label>Status<select id="ua"><option value="1" ${u.active ? 'selected' : ''}>Active</option><option value="0" ${u.active ? '' : 'selected'}>Disabled</option></select></label>
        </div>
        <div id="ub-wrap" style="margin-top:.75rem"><p class="note"><b>Brands</b> (admins, executives and managers) · <a href="#" id="uball">Tick all</a> · <a href="#" id="ubnone">Clear</a></p><div class="checks">${brands.map((b) => `<label><input type="checkbox" class="ub" value="${esc(b)}" ${u.brands.includes(b) ? 'checked' : ''}>${esc(b)}</label>`).join('')}</div></div>
        <div id="up-wrap" style="margin-top:.75rem"><p class="note"><b>Rep codes</b> (reps) — one person can hold several codes, one per brand.</p>
          <input type="search" id="upq" placeholder="Filter rep codes or names" style="margin-bottom:.4rem;width:100%">
          <div class="checks" id="upl">${reps.map(([c, n]) => `<label data-k="${esc((c + ' ' + n).toLowerCase())}"><input type="checkbox" class="up" value="${esc(c)}" ${u.reps.includes(c) ? 'checked' : ''}>${esc(c)} · ${esc(n)}</label>`).join('')}</div></div>
        <label style="display:flex;gap:.4rem;align-items:center;font-size:.8rem;margin-top:.75rem"><input type="checkbox" id="uinv" ${S.editUser ? '' : 'checked'}>Email them an invitation after saving</label>
        <div class="tools" style="margin-top:.75rem"><button class="btn red" id="usave">Save user</button>${S.editUser ? '<button class="btn ghost" id="ucancel">Cancel</button>' : ''}</div>
        <div class="msg" id="um"></div></section>
      <section class="card"><h2>Users (${S.users.length})</h2><div class="scroll"><table class="t"><thead><tr><th class="l">Email</th><th class="l">Name</th><th class="l">Role</th><th class="l">Access</th><th class="l">Status</th><th class="l">Sign-in</th><th></th></tr></thead><tbody>
        ${S.users.map((x) => `<tr><td class="l">${esc(x.email)}</td><td class="l">${esc(x.full_name || '')}</td><td class="l">${ROLE_LABEL[x.role]}</td>
          <td class="l">${x.role !== 'rep' ? x.brands.map((b) => `<span class="pill">${esc(b)}</span>`).join('') || '<span class="neg">No brands</span>' : repNames(x.reps).map((b) => `<span class="pill">${esc(b)}</span>`).join('') || '<span class="neg">No rep codes</span>'}</td>
          <td class="l">${x.active ? 'Active' : '<span class="neg">Disabled</span>'}</td>
          <td class="l">${x.password_set_at ? 'Password set' : x.invited_at ? 'Invited ' + esc(fmtStamp(x.invited_at)) : '<span class="neg">Not invited</span>'}</td>
          <td style="white-space:nowrap">${x.active && x.email !== S.me.email ? `<button class="btn ghost" data-inv="${esc(x.email)}">${x.invited_at ? 'Resend invitation' : 'Send invitation'}</button> ` : ''}<button class="btn ghost" data-edit="${esc(x.email)}">Edit</button> ${x.email !== S.me.email ? `<button class="btn ghost" data-del="${esc(x.email)}">Remove</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></section>`;
    const roleSel = document.getElementById('ur');
    const syncRole = () => { document.getElementById('ub-wrap').style.display = roleSel.value !== 'rep' ? '' : 'none'; document.getElementById('up-wrap').style.display = roleSel.value === 'rep' ? '' : 'none'; };
    roleSel.onchange = syncRole; syncRole();
    const tickAll = (on) => (e) => { e.preventDefault(); document.querySelectorAll('.ub').forEach((c) => { c.checked = on; }); };
    document.getElementById('uball').onclick = tickAll(true); document.getElementById('ubnone').onclick = tickAll(false);
    document.getElementById('upq').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#upl label').forEach((lb) => lb.style.display = lb.dataset.k.includes(q) ? '' : 'none'); };
    if (S.editUser) document.getElementById('ucancel').onclick = () => { S.editUser = null; renderUsers(main); };
    main.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => { S.editUser = S.users.find((x) => x.email === b.dataset.edit); renderUsers(main); window.scrollTo(0, 0); });
    main.querySelectorAll('[data-inv]').forEach((b) => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Sending…';
      const err = await sendInvite(b.dataset.inv);
      if (err) { b.disabled = false; b.textContent = 'Send invitation'; alert('Invitation not sent: ' + err); return; }
      await renderUsers(main);
      document.getElementById('um').textContent = `Invitation sent to ${b.dataset.inv}.`;
    });
    main.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      if (!confirm(`Remove ${b.dataset.del}? They will lose access immediately.`)) return;
      const {error} = await sb.from('app_users').delete().eq('email', b.dataset.del);
      if (error) alert(error.message); else renderUsers(main);
    });
    document.getElementById('usave').onclick = async () => {
      const msg = document.getElementById('um'); msg.className = 'msg';
      const email = (S.editUser ? S.editUser.email : document.getElementById('ue').value).trim().toLowerCase();
      const role = roleSel.value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.className = 'msg err'; msg.textContent = 'Enter a valid email address.'; return; }
      if (S.editUser && email === S.me.email && role !== 'admin') { msg.className = 'msg err'; msg.textContent = 'You cannot remove your own admin role.'; return; }
      const brandsSel = role !== 'rep' ? [...document.querySelectorAll('.ub:checked')].map((c) => c.value) : [];
      const repsSel = role === 'rep' ? [...document.querySelectorAll('.up:checked')].map((c) => c.value) : [];
      if (role !== 'rep' && !brandsSel.length) { msg.className = 'msg err'; msg.textContent = `Tick at least one brand for ${role === 'admin' ? 'an admin' : 'a ' + ROLE_LABEL[role].toLowerCase()}. They only see the brands ticked.`; return; }
      if (role === 'rep' && !repsSel.length) { msg.className = 'msg err'; msg.textContent = 'Tick at least one rep code for a rep.'; return; }
      const row = {email, full_name: document.getElementById('un').value.trim() || null, role, active: document.getElementById('ua').value === '1'};
      let r = await sb.from('app_users').upsert(row);
      if (!r.error) r = await sb.from('user_brands').delete().eq('email', email);
      if (!r.error && brandsSel.length) r = await sb.from('user_brands').insert(brandsSel.map((b) => ({email, brand: b})));
      if (!r.error) r = await sb.from('user_rep_codes').delete().eq('email', email);
      if (!r.error && repsSel.length) r = await sb.from('user_rep_codes').insert(repsSel.map((c) => ({email, rep_code: c})));
      if (r.error) { msg.className = 'msg err'; msg.textContent = r.error.message; return; }
      const invite = document.getElementById('uinv').checked && row.active && email !== S.me.email;
      const invErr = invite ? await sendInvite(email) : null;
      S.editUser = null;
      if (email === S.me.email) await loadData();
      await renderUsers(main);
      const m2 = document.getElementById('um');
      if (invErr) { m2.className = 'msg err'; m2.textContent = `Saved ${email}, but the invitation was not sent: ${invErr}`; }
      else m2.textContent = invite ? `Saved ${email} and emailed their invitation.` : `Saved ${email}. Use "Send invitation" when you're ready to let them know.`;
    };
  }

  // ---------- admin: data & extract ----------
  function renderData(main) {
    const st = S.settings;
    main.innerHTML = `
      <section class="card"><h2>Extract folder</h2>
        <p class="note">Save each new Evolution BIC sales extract and the latest CFM cheat sheet in this OneDrive folder.</p>
        <p><a class="btn" href="${esc(st.extract_folder_url || '#')}" target="_blank" rel="noopener noreferrer">Open extract folder</a> <span class="sub">${esc(st.extract_folder_name || '')}</span></p></section>
      <section class="card"><h2>Current data</h2>
        <dl class="info"><dt>Data to</dt><dd>${st.as_at ? esc(fmtDate(st.as_at)) : 'No data loaded yet'}</dd>
          <dt>Extract file</dt><dd>${esc(st.extract_file || '–')}</dd><dt>Cheat sheet</dt><dd>${esc(st.cheat_file || '–')}</dd>
          <dt>Months in period</dt><dd>${esc(st.months || '–')} (${em()} by working days; time gone ${share(TG())})</dd>
          <dt>Refreshed</dt><dd>${esc(st.refreshed_at || '–')} by ${esc(st.refreshed_by || '–')}</dd>
          <dt>Client lines</dt><dd>${cnt(S.rows.length)}</dd></dl></section>
      <section class="card"><h2>Refresh data</h2>
        <p class="note">1. Open the extract folder and download the newest sales extract and the CFM cheat sheet (or pick them from your synced OneDrive folder). 2. Choose both files below. 3. Check the preview, then publish. Processing happens in your browser; only the summarised client lines are saved. A 75 MB extract takes about 10–30 seconds.</p>
        <div class="form">
          <label>Sales extract (.xlsx)<input type="file" id="fx" accept=".xlsx"></label>
          <label>CFM cheat sheet (.xlsx)<input type="file" id="fcs" accept=".xlsx"></label>
          <button class="btn" id="fgo">Process files</button>
        </div>
        <div class="progress"><i id="pb"></i></div><div class="msg" id="pm"></div><div id="pv"></div></section>`;
    document.getElementById('fgo').onclick = processFiles;
  }

  async function processFiles() {
    const fx = document.getElementById('fx').files[0], fc = document.getElementById('fcs').files[0];
    const pm = document.getElementById('pm'), pb = document.getElementById('pb'), pv = document.getElementById('pv');
    pm.className = 'msg'; pv.innerHTML = '';
    if (!fx || !fc) { pm.className = 'msg err'; pm.textContent = 'Choose both the sales extract and the cheat sheet.'; return; }
    const btn = document.getElementById('fgo'); btn.disabled = true;
    try {
      const cheat = window.TCProcess.readCheatSheet(new Uint8Array(await fc.arrayBuffer()), window.XLSX);
      const source = () => (async function* () { const r = fx.stream().getReader(); while (true) { const {done, value} = await r.read(); if (done) break; yield value; } })();
      const t0 = performance.now();
      const res = await window.TCProcess.processExtract({source, cheat, fflate: window.fflate, progress: (m, p) => { pm.textContent = m; pb.style.width = Math.round(p * 100) + '%'; }});
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      S.proc = {res, extract: fx.name, cheatName: fc.name};
      const s = res.stats, m = res.meta;
      pm.textContent = `Processed ${cnt(s.rowsRead)} lines in ${secs} seconds.`;
      pv.innerHTML = `<dl class="info" style="margin-top:.75rem">
        <dt>Data to</dt><dd><b>${esc(fmtDate(m.as_at))}</b> (extract starts ${esc(fmtDate(m.first_date))}; ${esc(m.months)} months in ${esc(m.fy_label)})</dd>
        <dt>Comparison</dt><dd>${esc(m.period_label)} ${esc(m.py_year)} vs ${esc(m.cy_year)}</dd>
        <dt>${esc(m.py_year)} purchases</dt><dd>${rand(s.py)}</dd><dt>${esc(m.cy_year)} purchases</dt><dd>${rand(s.cy)}</dd>
        <dt>${esc(m.prev_fy_label)} purchases</dt><dd>${rand(s.prevFy)}</dd>
        <dt>Client lines</dt><dd>${cnt(s.clientLines)} (${cnt(s.noRep)} with “No rep”)</dd>
        <dt>Client monthly lines</dt><dd>${cnt(s.clientMonthlyLines || 0)} (for the client dashboards)</dd>
        <dt>Product lines</dt><dd>${s.hasProducts ? `${cnt(s.productLines)} for ${esc((s.planMonths || []).map((k) => fmtDate(k + '-01').slice(2)).join(', '))} and the same months last year` : '<span class="neg">ProductCode, ProductName or ActualQuantity column not found; product detail will be empty</span>'}</dd>
        <dt>Non-brand groups left out</dt><dd>${s.unmapped.map((u) => `${esc(u.group)} ${rand(u.value)}`).join(', ') || 'none'}</dd>
        <dt>Brands with no growth %</dt><dd>${esc(s.brandsWithoutGrowth.join(', ') || 'none')}${m.growth_loaded === 'no' ? ' <span class="neg">(cheat sheet has no GROWTH tab)</span>' : ''}</dd>
        <dt>Brands with no class thresholds</dt><dd>${esc(s.brandsWithoutClass.join(', ') || 'none')}</dd></dl>
        <div class="tools" style="margin-top:.75rem"><button class="btn red" id="fpub">Publish to dashboard</button></div>`;
      document.getElementById('fpub').onclick = publish;
    } catch (e) {
      pm.className = 'msg err'; pm.textContent = 'Could not process the files: ' + (e.message || e);
    } finally { btn.disabled = false; }
  }

  async function publish() {
    const pm = document.getElementById('pm'), b = document.getElementById('fpub');
    if (!S.proc) return;
    b.disabled = true; pm.className = 'msg'; pm.textContent = 'Publishing…';
    const {res, extract, cheatName} = S.proc;
    const {data, error} = await sb.rpc('replace_sales_data', {p_clients: res.clients, p_monthly: res.monthly, p_meta: {...res.meta, extract_file: extract, cheat_file: cheatName}});
    if (error) { pm.className = 'msg err'; pm.textContent = 'Publish failed: ' + error.message; b.disabled = false; return; }
    const cm = res.clientMonthly || [], size = 4000;
    let cmErr = null, cmCount = 0;
    for (let i = 0; i === 0 || i < cm.length; i += size) {
      pm.textContent = `Publishing client monthly figures (${cnt(Math.min(i + size, cm.length))} of ${cnt(cm.length)})…`;
      const r = await sb.rpc('replace_client_monthly', {p_rows: cm.slice(i, i + size), p_reset: i === 0});
      if (r.error) { cmErr = r.error.message; break; }
      cmCount = r.data;
    }
    const pr = await window.TCPlan.publishProducts(res.productLines || [], (t) => { pm.textContent = t; });
    if (pr.error) cmErr = (cmErr ? cmErr + '; ' : '') + 'product detail: ' + pr.error;
    pm.textContent = 'Re-applying rep assignments…';
    const ra = await sb.rpc('apply_rep_assignments');
    if (ra.error) cmErr = (cmErr ? cmErr + '; ' : '') + 'rep assignments: ' + ra.error.message;
    S.proc = null; S.cdata = null;
    await loadData();
    S.tab = 'data'; render();
    const m = document.getElementById('pm');
    if (m) {
      m.textContent = `Published ${cnt(data.clients)} client lines, ${cnt(data.monthly)} monthly lines, ${cnt(cmCount)} client monthly lines and ${cnt(pr.count)} product lines. Everyone now sees data to ${fmtDate(S.settings.as_at)}.`;
      if (cmErr) { m.className = 'msg err'; m.textContent += ` Not everything finished (${cmErr}); publish again to complete it.`; }
    }
  }

  window.TCApp = {S, sb, esc, rand, short, pct, share, cnt, neg, r2, L, months, TG, kpi, th, sortRows, render, openClient, countUp, fillMeters,
    fyMonths, ymKey, ymLabel, nowKey, MNAMES, fmtDate, brandChips, bindChips, reload: loadData, CTYPES, NOT_SET, typeOf, saveClientType};
  boot();
})();
