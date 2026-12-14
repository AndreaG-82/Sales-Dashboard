/* Twincare Sales Dashboard: search totals.
   With a search typed in the Dashboard's Client detail table or the Clients page's Find a client list, a Total row under the
   table adds up every matching line, not only the rows listed (the tables show the first 500 / 300). Lines are picked with the
   same filters as the tables: brand, rep and client type, plus status and class on the Dashboard and the quick filter (Top 20,
   Clients to watch, Zero purchases) on Clients. Cells line up with the header by the columns' data-s keys, so a column another
   module adds (such as Client type) stays blank. The Clients goal total adds up the goals listed, when every match is listed.
   Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  if (!document.getElementById('st-css')) {
    const css = document.createElement('style'); css.id = 'st-css';
    css.textContent = 'table.t tfoot tr.st-tot td{position:sticky;bottom:0;z-index:1;background:#ededed;font-weight:700;border-top:2px solid #000;animation:none}table.t tfoot tr.st-tot td .mini{font-weight:400}';
    document.head.appendChild(css);
  }
  const lc = (v) => String(v ?? '').toLowerCase();
  const inScope = (S, r) => (!S.f.brand || r.brand === S.f.brand) && (!S.f.rep || r.rep === S.f.rep) && (!S.f.ctype || r.ctype === S.f.ctype);
  const sumOf = (rows, keys) => { const {r2} = A(), t = {}; for (const k of keys) t[k] = r2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)); return t; };
  const KEYS = ['prev_fy', 'py', 'cy', 'target', 'forecast'];

  // Dashboard: the same lines as the Client detail table
  const dashRows = (S, q) => S.rows.filter((r) => inScope(S, r) && (!S.status || r.status === S.status) && (!S.cls || r.class === S.cls) && (lc(r.client).includes(q) || lc(r.account).includes(q)));
  // Clients: one row per head account (brands combined), with the page's quick filter
  function clientRows(S, q) {
    const {r2} = A(), acc = new Map();
    for (const r of S.rows) {
      if (!inScope(S, r)) continue;
      let a = acc.get(r.account);
      if (!a) { a = {account: r.account, client: r.client, py: 0, cy: 0, prev_fy: 0, target: 0, forecast: 0}; acc.set(r.account, a); }
      for (const k of KEYS) a[k] += Number(r[k]) || 0;
    }
    let list = [...acc.values()].map((a) => { for (const k of KEYS) a[k] = r2(a[k]); return a; });
    if (S.lfil) {
      const byFy = (x, y) => y.prev_fy - x.prev_fy || String(x.client).localeCompare(String(y.client));
      const pick = S.lfil === 'top' ? list.filter((a) => a.prev_fy > 0).sort(byFy).slice(0, 20)
        : S.lfil === 'watch' ? list.filter((a) => a.py > 0 && a.cy < a.py).sort(byFy).slice(0, 40)
        : S.lfil === 'zero' ? list.filter((a) => !(a.cy > 0)) : list;
      const keep = new Set(pick.map((a) => a.account)); list = list.filter((a) => keep.has(a.account));
    }
    return list.filter((a) => lc(a.client).includes(q) || lc(a.account).includes(q));
  }
  // the month's goals as listed in the table (only when every match is on the page)
  function goalTotal(t, n) {
    const {rand} = A(), hs = [...t.tHead.rows[0].cells], gi = hs.findIndex((h) => h.dataset.s === 'goal');
    if (gi < 0) return '';
    const trs = [...t.tBodies[0].querySelectorAll('tr[data-acc]')]; if (trs.length !== n) return '\u2013';
    let s = 0, any = false;
    for (const tr of trs) {
      const c = tr.cells[gi], raw = c ? c.textContent.replace(/[^\d.-]/g, '') : '';
      if (raw && raw !== '-' && isFinite(Number(raw))) { s += Number(raw); any = true; }
    }
    return any ? rand(s) : '\u2013';
  }
  function foot(t, d) {
    if (!d) { if (t.tFoot) t.tFoot.remove(); t._stk = ''; return; }
    const {esc} = A(), hs = [...t.tHead.rows[0].cells], cls = (h) => h.className.split(/\s+/).filter((c) => c === 'l' || c === 'sec').join(' ');
    const html = `<tr class="st-tot">${hs.map((h, i) => `<td class="${cls(h)}">${i === 0 ? `Total<div class="mini">${esc(d.label)}</div>` : d.vals[h.dataset.s] ?? ''}</td>`).join('')}</tr>`;
    if (t.tFoot && t._stk === html) return;
    t._stk = html;
    (t.tFoot || t.createTFoot()).innerHTML = html;
  }
  function update() {
    const app = A(); if (!app || !app.S || !app.S.me || !app.S.rows) return;
    const {S, rand, short, share, pct, neg, cnt, r2} = app;
    const signed = (v) => `<span class="${neg(v)}">${short(v, true)}</span>`;
    const fcCell = (f) => `<span class="${f != null && f < 1 ? 'neg' : ''}">${share(f)}</span>`;
    const tc = document.getElementById('tb-client');
    if (tc && tc.tHead && tc.tHead.rows[0]) {
      const raw = String(S.q || '').trim(), q = raw.toLowerCase();
      if (!q) foot(tc, null);
      else {
        const rows = dashRows(S, q), t = sumOf(rows, KEYS), g = t.py > 0 ? t.cy / t.py - 1 : null;
        foot(tc, {label: `${cnt(rows.length)} client line${rows.length === 1 ? '' : 's'} matching \u201c${raw}\u201d`, vals: {prev_fy: rand(t.prev_fy), py: rand(t.py), cy: rand(t.cy),
          variance: signed(r2(t.cy - t.py)), growth: g == null ? '\u2013' : `<span class="${neg(g)}">${pct(g)}</span>`, target: rand(t.target), forecast: rand(t.forecast),
          fc_vs_target: fcCell(t.target > 0 ? t.forecast / t.target : null)}});
      }
    }
    const tl = document.getElementById('tb-list');
    if (tl && tl.tHead && tl.tHead.rows[0] && tl.tBodies[0]) {
      const raw = String(S.lq || '').trim(), q = raw.toLowerCase();
      if (!q) foot(tl, null);
      else {
        const rows = clientRows(S, q), t = sumOf(rows, KEYS);
        foot(tl, {label: `${cnt(rows.length)} client${rows.length === 1 ? '' : 's'} matching \u201c${raw}\u201d`, vals: {prev_fy: rand(t.prev_fy), py: rand(t.py), cy: rand(t.cy),
          variance: signed(r2(t.cy - t.py)), fc_vs_target: fcCell(t.target > 0 ? t.forecast / t.target : null), goal: goalTotal(tl, rows.length)}});
      }
    }
  }
  // redraw the totals whenever either table's rows or header change, or the page is drawn again (never on our own footer)
  let pend = 0;
  const schedule = () => { if (pend) return; pend = setTimeout(() => { pend = 0; try { update(); } catch (e) { console.warn('Search totals:', e); } }, 30); };
  new MutationObserver((ms) => {
    for (const m of ms) {
      const t = m.target; if (!t || !t.closest || t.closest('tfoot')) continue;
      if (t.id === 'main' || t.id === 'app' || t.closest('#cb, #lbody, #tb-client > thead, #tb-list > thead')) { schedule(); return; }
    }
  }).observe(document.body, {childList: true, subtree: true});
})();
