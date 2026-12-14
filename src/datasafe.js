/* Twincare Sales Dashboard: safe publishing and date-figure checks.
   1. Publishing (admin, Data & extract): after "Publish to dashboard", the dashboard figures, then the daily figures (Export to
      Excel dates) and the product figures (Product report) are uploaded. Until all of them are in, the browser warns before the
      page is closed or reloaded, and one progress panel shows each step. The panel only says "Finished" once everything is in
      and the accuracy agent has checked it; the intermediate "Published" message is hidden meanwhile. If the check finds the
      daily or product figures short, "Finish publishing" uploads them again from the extract still held in this browser.
   2. Accuracy agent: its check is held until the uploads finish, so it checks the complete data.
   3. Export to Excel: a warning when the daily or product figures do not match the dashboard's monthly figures for the user's
      brands (daily_coverage); downloads still work. Month vs month uses the monthly figures for whole months, so it is unaffected.
   4. Data & extract: the same check as a status line.
   Uses window.TCApp, TCProducts, TCAgents. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const SIZE = 5000; // batch size used by the daily and product uploads (range.js, products.js)
  const UP = new Set(['replace_daily_lines', 'replace_archive_lines', 'replace_product_daily', 'replace_product_names']);
  const G = {active: false, res: null, exp: null, published: false, pubAt: 0, failedMain: false, mainMsg: '', inflight: 0, last: 0,
    done: {}, errors: [], heldCheck: false, uploaded: false, waiters: [], check: null, stage: '', outcome: null, repair: false, t0: 0};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => (A() ? A().esc(s) : String(s));

  // ---------- watching the uploads: every Supabase rpc goes through here ----------
  let wrapped = null;
  function wrapRpc() {
    const sb = A() && A().sb;
    if (!sb || wrapped === sb) return;
    wrapped = sb;
    const orig = sb.rpc.bind(sb);
    const runCheck = async (args, opts) => {
      const r = await orig('run_data_checks', args, opts);
      if (!r.error) G.check = r.data;
      return r;
    };
    sb.rpc = function (fn, args, opts) {
      if (fn === 'run_data_checks') {
        // held while uploads are running, so the accuracy agent checks the complete data
        const p = G.active && !G.uploaded ? (G.heldCheck = true, untilUploaded().then(() => runCheck(args, opts))) : runCheck(args, opts);
        return {then: (ok, bad) => p.then(ok, bad)};
      }
      const q = orig(fn, args, opts);
      if (!G.active || !UP.has(fn)) return q;
      G.inflight++; G.last = Date.now();
      const then = q.then.bind(q);
      let ended = false;
      const end = (r, err) => {
        if (ended) return; ended = true;
        G.inflight--; G.last = Date.now();
        if (err || (r && r.error)) G.errors.push(`${label(fn)}: ${(err && err.message) || r.error.message}`);
        else G.done[fn] = (G.done[fn] || 0) + 1;
        paint();
      };
      q.then = (ok, bad) => then((r) => { end(r); return ok ? ok(r) : r; }, (e) => { end(null, e); if (bad) return bad(e); throw e; });
      return q;
    };
  }
  const label = (fn) => ({replace_daily_lines: 'Daily figures', replace_archive_lines: 'Older clients', replace_product_daily: 'Product figures', replace_product_names: 'Product names'}[fn] || fn);
  function untilUploaded() { return G.uploaded ? Promise.resolve() : new Promise((r) => G.waiters.push(r)); }
  function hold(e) { if (!G.active) return; e.preventDefault(); e.returnValue = ''; return ''; }

  // ---------- a publish starts ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#fpub');
    if (!b || b.disabled || !window.TCApp) return;
    const {S} = A();
    if (S.proc && S.proc.res) begin(S.proc.res, false);
  }, true);

  function begin(res, repair) {
    wrapRpc();
    const n = (a) => (Array.isArray(a) ? a.length : 0);
    Object.assign(G, {active: true, res, repair, published: repair, pubAt: Date.now(), failedMain: false, mainMsg: repair ? '' : 'Publishing…',
      inflight: 0, last: Date.now(), done: {}, errors: [], heldCheck: false, uploaded: false, waiters: [], check: null, stage: 'upload', outcome: null, t0: Date.now(),
      exp: {daily: Math.max(1, Math.ceil(n(res.dailyLines) / SIZE)), archive: Array.isArray(res.archiveLines) ? Math.max(1, Math.ceil(n(res.archiveLines) / SIZE)) : 0,
        product: Math.ceil(n(res.productDaily) / SIZE)}});
    window.addEventListener('beforeunload', hold);
    document.body.classList.add('ds-busy');
    paint(); watch();
  }

  function watch() {
    if (!G.active || G.stage !== 'upload') return;
    if (!G.published) {
      const pm = document.getElementById('pm'), t = pm ? pm.textContent : '';
      if (/^Published/.test(t)) { G.published = true; G.pubAt = Date.now(); G.last = Date.now(); }
      else if (/^Publish failed/.test(t)) { G.failedMain = true; G.mainMsg = t; return finish(); }
      else if (t) G.mainMsg = t;
    }
    if (G.published) {
      const d = (k) => G.done[k] || 0;
      const counted = d('replace_daily_lines') >= G.exp.daily && d('replace_archive_lines') >= G.exp.archive && d('replace_product_daily') >= G.exp.product;
      const quiet = Date.now() - Math.max(G.last, G.pubAt) > 6000;
      if (G.inflight === 0 && (counted || quiet)) return finish();
    }
    if (Date.now() - G.t0 > 45 * 60e3) { G.errors.push('Stopped waiting after 45 minutes'); return finish(); }
    paint(); setTimeout(watch, 500);
  }

  async function finish() {
    G.stage = 'check'; G.uploaded = true;
    G.waiters.splice(0).forEach((r) => r());
    paint();
    // the accuracy agent's own run was held until now; otherwise run it here (also refreshes the badge and the Data tab report)
    if (!G.failedMain) {
      await sleep(400);
      if (!G.heldCheck && window.TCAgents) { try { await window.TCAgents.runServer(document.getElementById('agent-report')); } catch (e) { /* shown below */ } }
      for (let i = 0; i < 60 && !G.check; i++) await sleep(250);
    }
    let cov = null;
    try { const r = await A().sb.rpc('daily_coverage'); if (!r.error) cov = r.data || []; } catch (e) { /* shown below */ }
    COV.data = cov; COV.at = Date.now();
    const short = (cov || []).filter((x) => x.daily_short > 0 || x.product_short > 0);
    const checks = (G.check && G.check.checks) || [];
    const failed = checks.filter((c) => c.level === 'fail');
    G.outcome = {cov, short, failed, ok: !G.failedMain && !G.errors.length && cov !== null && !short.length && !failed.length};
    G.stage = 'done'; G.active = false;
    window.removeEventListener('beforeunload', hold);
    document.body.classList.remove('ds-busy');
    paint(); dataStatus(true);
  }

  // re-upload the daily and product figures from the extract still held in this browser (same steps as range.js and products.js)
  async function repair() {
    const res = G.res; if (!res || G.active) return;
    begin(res, true);
    const sb = A().sb, s = res.stats || {};
    try {
      const expect = Math.round(((s.prevFy || 0) + (s.cy || 0)) * 100) / 100;
      if (Math.abs(expect - (s.dailyTotal || 0)) > 1) throw new Error('the daily figures in this extract do not add up to its client totals; process the files again');
      const rows = res.dailyLines || [];
      for (let i = 0; i === 0 || i < rows.length; i += SIZE) {
        const r = await sb.rpc('replace_daily_lines', {p_rows: rows.slice(i, i + SIZE), p_reset: i === 0});
        if (r.error) throw r.error;
      }
      if (Array.isArray(res.archiveLines)) {
        for (let i = 0; i === 0 || i < res.archiveLines.length; i += SIZE) {
          const r = await sb.rpc('replace_archive_lines', {p_rows: res.archiveLines.slice(i, i + SIZE), p_reset: i === 0});
          if (r.error) throw r.error;
        }
      }
      if (window.TCProducts && (res.productDaily || []).length) await window.TCProducts.publishProducts(res);
    } catch (e) { if (!G.errors.some((x) => x.includes(e.message))) G.errors.push('Not finished: ' + (e.message || e)); }
  }

  // ---------- the progress panel ----------
  function step(state, title, detail) {
    const icon = {wait: '', run: '<i class="ds-spin" aria-hidden="true"></i>', ok: '✓', bad: '✕'}[state];
    return `<li class="ds-${state}"><span class="ds-ic">${icon}</span><div><b>${title}</b>${detail ? `<span>${detail}</span>` : ''}</div></li>`;
  }
  function paint() {
    let el = document.getElementById('ds-panel');
    if (!G.stage) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('aside'); el.id = 'ds-panel'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.append(el); }
    const {cnt} = A(), d = (k) => G.done[k] || 0, o = G.outcome;
    const up = G.stage === 'upload', errUp = (k) => G.errors.some((x) => x.startsWith(k));
    const mainState = G.failedMain ? 'bad' : G.published ? 'ok' : 'run';
    const dDone = d('replace_daily_lines'), aDone = d('replace_archive_lines'), pDone = d('replace_product_daily');
    const dailyState = errUp('Daily') || errUp('Older') ? 'bad' : dDone >= G.exp.daily && aDone >= G.exp.archive ? 'ok' : G.published && up ? 'run' : up ? 'wait' : o && !o.ok ? 'bad' : 'ok';
    const prodState = !G.exp.product ? 'bad' : errUp('Product') ? 'bad' : pDone >= G.exp.product ? 'ok' : G.published && up ? 'run' : up ? 'wait' : o && !o.ok ? 'bad' : 'ok';
    const chkState = G.stage === 'check' ? 'run' : G.stage === 'done' ? (o && o.ok ? 'ok' : 'bad') : 'wait';
    const later = (st) => (G.failedMain ? 'wait' : st); // after a failed main publish nothing else started
    const batches = (a, b) => `${cnt(Math.min(a, b))} of ${cnt(b)} batch${b === 1 ? '' : 'es'}`;
    let head, sub, foot = '';
    if (G.stage !== 'done') {
      head = G.repair ? 'Finishing the publish' : 'Publishing the sales extract';
      sub = '<b>Keep this page open</b> until this panel says Finished. Closing or reloading it now leaves the Excel reports short.';
    } else if (o.ok) {
      head = 'Finished';
      sub = 'Everything is published and checked: the daily and product figures match the dashboard to the rand for every brand. You can close this page.';
      foot = '<button type="button" class="btn ghost" id="ds-close">Close</button>';
    } else {
      head = G.failedMain ? 'Publish failed' : 'Not finished';
      const brands = o.short.map((x) => x.brand);
      sub = G.failedMain ? esc(G.mainMsg) + ' Nothing else was changed.'
        : `${G.errors.length ? esc(G.errors.join('; ')) + '. ' : ''}${brands.length ? `The date figures still differ from the dashboard for ${esc(brands.length > 4 ? brands.slice(0, 4).join(', ') + ' and ' + (brands.length - 4) + ' more' : brands.join(', '))}. ` : ''}${o.cov === null ? 'The check could not run. ' : ''}${G.res ? 'Use Finish publishing to upload the daily and product figures again from this extract.' : 'Process the files and publish again, keeping this page open.'}`;
      foot = `${G.res && !G.failedMain ? '<button type="button" class="btn red" id="ds-fix">Finish publishing</button>' : ''}<button type="button" class="btn ghost" id="ds-close">Close</button>`;
    }
    el.className = G.stage === 'done' ? (o.ok ? 'ok' : 'bad') : '';
    el.innerHTML = `<div class="ds-h">${esc(head)}</div><p class="ds-sub">${sub}</p><ol class="ds-steps">
      ${G.repair ? '' : step(mainState, 'Dashboard figures', mainState === 'run' ? esc(G.mainMsg) : '')}
      ${step(later(dailyState), 'Daily figures', `For the Excel workbook by dates · ${batches(dDone, G.exp.daily)}`)}
      ${step(later(prodState), 'Product figures', G.exp.product ? `For the Product report · ${batches(pDone, G.exp.product)}` : 'Not in this extract (ProductCode, ProductName or ActualQuantity missing)')}
      ${step(later(chkState), 'Accuracy check', chkState === 'run' ? 'Comparing every brand and month with the dashboard' : chkState === 'wait' ? 'Runs once the uploads finish' : '')}
    </ol>${foot ? `<div class="ds-foot">${foot}</div>` : ''}`;
    const c = document.getElementById('ds-close'); if (c) c.onclick = () => { G.stage = ''; paint(); };
    const f = document.getElementById('ds-fix'); if (f) f.onclick = () => repair();
  }

  // ---------- date-figure check for the user's brands ----------
  const COV = {data: null, at: 0, busy: null};
  async function coverage(force) {
    if (!force && COV.data && Date.now() - COV.at < 120e3) return COV.data;
    if (COV.busy) return COV.busy;
    COV.busy = (async () => {
      const r = await A().sb.rpc('daily_coverage');
      COV.busy = null;
      if (r.error) throw r.error;
      COV.data = r.data || []; COV.at = Date.now();
      return COV.data;
    })().catch((e) => { COV.busy = null; throw e; });
    return COV.busy;
  }
  // "Mar 2026, Apr 2026, May 2026" -> "Mar–May 2026"
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function spans(list) {
    const ms = String(list || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [m, y] = x.split(' '); return Number(y) * 12 + MON.indexOf(m); }).sort((a, b) => a - b);
    const out = []; let s = null, p = null;
    const nm = (v) => `${MON[v % 12]} ${Math.floor(v / 12)}`;
    const push = () => { if (s === null) return; out.push(s === p ? nm(s) : Math.floor(s / 12) === Math.floor(p / 12) ? `${MON[s % 12]}–${nm(p)}` : `${nm(s)}–${nm(p)}`); };
    for (const v of ms) { if (p !== null && v === p + 1) { p = v; continue; } push(); s = p = v; }
    push();
    return out.join(', ');
  }

  async function exportWarning() {
    const {S, cnt} = A();
    if (S.tab !== 'export' || S.me.role === 'rep') return;
    const host = document.querySelector('#main .xr-card');
    if (!host || document.getElementById('ds-warn')) return;
    const box = document.createElement('section'); box.id = 'ds-warn'; box.hidden = true;
    host.before(box);
    let cov;
    try { cov = await coverage(false); } catch (e) { box.remove(); return; }
    if (!document.body.contains(box)) return;
    const daily = cov.filter((x) => x.daily_short > 0), prod = cov.filter((x) => x.product_short > 0);
    if (!daily.length && !prod.length) { box.remove(); return; }
    const gap = (rows, k) => rows.reduce((s, x) => s + Math.abs(Number(x.expected) - Number(x[k])), 0);
    const R = (v) => 'R ' + Math.round(v).toLocaleString('en-ZA');
    const line = (x, which) => `<li><b>${esc(x.brand)}</b>: ${esc(spans(which === 'd' ? x.daily_months : x.product_months))}</li>`;
    box.className = 'card ds-warn'; box.hidden = false;
    box.innerHTML = `<h2>Some date figures are incomplete</h2>
      <p>${daily.length ? `The daily figures behind the <b>Excel workbook by dates</b> differ from the dashboard for ${cnt(daily.length)} of your ${cnt(cov.length)} brands (${R(gap(daily, 'daily'))} in total), so those figures may be understated.` : 'The Excel workbook by dates matches the dashboard.'}
        ${prod.length ? ` The <b>Product report</b> differs for ${cnt(prod.length)} brand${prod.length === 1 ? '' : 's'}.` : ''}
        The <b>Month vs month</b> report uses the dashboard’s monthly figures, so it is not affected. Downloads still work.</p>
      <p class="ds-act">${S.me.role === 'admin' ? 'To fix it: Data &amp; extract → process the latest extract and cheat sheet → Publish, and keep the page open until the panel says Finished.' : 'To fix it, ask an admin to publish the latest extract again.'}</p>
      <details><summary>Which brands and months</summary>
        ${daily.length ? `<p class="mini">Excel workbook by dates</p><ul>${daily.map((x) => line(x, 'd')).join('')}</ul>` : ''}
        ${prod.length ? `<p class="mini">Product report</p><ul>${prod.map((x) => line(x, 'p')).join('')}</ul>` : ''}
      </details>`;
  }

  async function dataStatus(force) {
    const {S, cnt} = A() || {};
    if (!S || S.tab !== 'data') return;
    const dl = document.querySelector('#main dl.info'); if (!dl) return;
    let dd = document.getElementById('ds-stat');
    if (dd && !force) return;
    if (!dd) {
      const dt = document.createElement('dt'); dd = document.createElement('dd'); dd.id = 'ds-stat';
      dt.textContent = 'Date figures check'; dd.textContent = 'Checking…'; dl.append(dt, dd);
    }
    try {
      const cov = await coverage(!!force);
      const d = cov.filter((x) => x.daily_short > 0).length, p = cov.filter((x) => x.product_short > 0).length;
      dd.innerHTML = !d && !p ? `<span class="ds-okt">✓</span> Daily and product figures match the dashboard for all ${cnt(cov.length)} brands`
        : `<span class="neg">Daily figures differ for ${cnt(d)} and product figures for ${cnt(p)} of ${cnt(cov.length)} brands.</span> Process the latest extract and publish again, keeping this page open until it says Finished.`;
    } catch (e) { dd.textContent = 'Could not check: ' + e.message; }
  }

  const css = document.createElement('style');
  css.textContent = [
    '#ds-panel{position:fixed;z-index:60;right:1rem;bottom:calc(1rem + env(safe-area-inset-bottom,0px));width:24rem;max-width:calc(100vw - 2rem);background:#101820;color:#fff;border-radius:6px;box-shadow:0 18px 40px rgba(16,24,32,.35);padding:1rem 1.1rem;font-family:"Century Gothic",CenturyGothic,AppleGothic,sans-serif;border-top:4px solid #F9423A;animation:dsIn .22s ease-out}',
    '#ds-panel.ok{border-top-color:#fff}#ds-panel.bad{border-top-color:#DA291C}',
    '@keyframes dsIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
    '.ds-h{font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:.95rem}.ds-sub{font-size:.8rem;line-height:1.45;margin:.35rem 0 .7rem;color:#e7e7e7}.ds-sub b{color:#fff}',
    '.ds-steps{list-style:none;margin:0;padding:0;display:grid;gap:.5rem}.ds-steps li{display:flex;gap:.6rem;align-items:flex-start;font-size:.8rem}.ds-steps li div{display:flex;flex-direction:column;gap:.1rem}.ds-steps li span:not(.ds-ic){color:#c9c9c9}',
    '.ds-ic{flex:0 0 1.3rem;height:1.3rem;border-radius:50%;border:2px solid #4A4A4A;display:grid;place-items:center;font-size:.72rem;font-weight:700}',
    '.ds-ok .ds-ic{background:#fff;border-color:#fff;color:#101820}.ds-bad .ds-ic{background:#DA291C;border-color:#DA291C;color:#fff}.ds-run .ds-ic{border-color:#F9423A}.ds-wait{opacity:.6}',
    '.ds-spin{width:.55rem;height:.55rem;border-radius:50%;background:#F9423A;animation:dsPulse 1s ease-in-out infinite}@keyframes dsPulse{50%{transform:scale(.5);opacity:.5}}',
    '.ds-foot{display:flex;gap:.5rem;justify-content:flex-end;margin-top:.9rem}.ds-foot .btn.ghost{background:transparent;color:#fff;border-color:#fff}',
    'body.ds-busy #pm,body.ds-busy #dmsg{display:none}',
    '.ds-warn{border-left:4px solid #DA291C}.ds-warn h2{margin-top:0}.ds-warn p{font-size:.88rem;line-height:1.5}.ds-act{font-weight:700}.ds-warn details{margin-top:.4rem}.ds-warn summary{cursor:pointer;font-weight:700;font-size:.85rem}.ds-warn ul{margin:.3rem 0 .6rem;padding-left:1.1rem;font-size:.82rem;columns:2 16rem}.ds-warn .mini{margin:.5rem 0 0;font-weight:700}',
    '.ds-okt{font-weight:700}',
    '@media (max-width:600px){#ds-panel{left:.75rem;right:.75rem;width:auto;max-width:none}}',
    '@media (prefers-reduced-motion:reduce){#ds-panel{animation:none}.ds-spin{animation:none}}'
  ].join('');
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; wrapRpc(); const {S} = A(); if (S.tab === 'export') exportWarning(); if (S.tab === 'data') dataStatus(false); }, 150);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});

  window.TCDataSafe = {state: G, spans, repair, coverage};
})();
