/* Twincare Sales Dashboard: Top 20 doors and the door filters on Planning.
   Dashboard › Doors to watch gets a "Top 20 doors" choice: the 20 biggest client lines in view (Brand, Rep and Client type
   filters, all client types) on last full financial year purchases (Mar–Feb), listed best to worst with their rank.
   Planning gets the same filters as Doors to watch (Top 20 doors, Declining – core focus, Declining – watch, Zero purchased),
   worked out on the clients in the Planning list (brand chip and rep in view):
   - Top 20 doors = the 20 clients with the biggest last-FY purchases, best to worst;
   - core focus / watch / zero = the client has a brand line flagged that way on the Dashboard (app.js: r.watch, r.zero).
   month.js asks for planFlags() and planSelect(); the Dashboard part redraws the Doors to watch table itself.
   Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const VAL = 'Top 20';
  const byClient = (x, y) => String(x.client).localeCompare(String(y.client));
  const inScope = (S, r) => (!S.f.brand || r.brand === S.f.brand) && (!S.f.rep || r.rep === S.f.rep) && (!S.f.ctype || r.ctype === S.f.ctype);

  // ---------- Dashboard: Doors to watch › Top 20 doors ----------
  function top20(S) {
    return S.rows.filter((r) => inScope(S, r) && Number(r.prev_fy) > 0).sort((a, b) => b.prev_fy - a.prev_fy || byClient(a, b)).slice(0, 20);
  }
  function drawDash() {
    const app = A(); if (!app || !app.S || !Array.isArray(app.S.rows)) return;
    const {S, esc, rand, short, neg, L} = app;
    const sel = document.getElementById('ww'), el = document.getElementById('watch'); if (!sel || !el) return;
    const l = L();
    if (!sel.querySelector(`option[value="${VAL}"]`)) {
      const o = document.createElement('option'); o.value = VAL; o.textContent = `Top 20 doors (best to worst, ${l.pfy})`;
      sel.insertBefore(o, sel.firstChild);
      const note = sel.closest('section') && sel.closest('section').querySelector('p.note');
      if (note && !note.dataset.t20) { note.dataset.t20 = '1'; note.append(` Top 20 doors = the 20 biggest client lines in view on ${l.pfy} purchases (all client types), best to worst.`); }
    }
    if (S.watch !== VAL) return;
    if (sel.value !== VAL) sel.value = VAL;
    const sig = [S.f.brand, S.f.rep, S.f.ctype, S.rows.length].join('|');
    const cur = el.querySelector('table.t20');
    if (cur && cur.dataset.sig === sig) return;
    const rows = top20(S);
    el.innerHTML = `<p class="note">Listing the top ${rows.length} doors on ${esc(l.pfy)} purchases, best to worst.</p><div class="scroll" style="max-height:22rem"><table class="t t20" data-sig="${esc(sig)}"><thead><tr><th>#</th><th class="l">Client</th><th class="l">Brand</th><th class="l sec">Rep</th><th>${esc(l.pfy)}</th><th>${esc(l.cy)}</th><th>Change</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="click" data-acc="${esc(r.account)}" title="Open client dashboard"><td>${i + 1}</td><td class="l">${esc(r.client)}</td><td class="l">${esc(r.brand)}</td><td class="l sec">${esc(r.rep)}</td><td>${rand(r.prev_fy)}</td><td>${rand(r.cy)}</td><td class="${neg(r.variance)}">${short(r.variance, true)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // the Dashboard draws Doors to watch itself (app.js drawWatch); redraw ours after it, once per frame at most
  let queued = false;
  const queue = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; try { drawDash(); } catch (e) { console.warn('doors.js', e); } }); };
  const start = () => { new MutationObserver(queue).observe(document.body, {childList: true, subtree: true}); queue(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  // ---------- Planning: door filters ----------
  const PF = [['', 'All clients'], ['top', 'Top 20 doors (best to worst)'], ['core', 'Declining – core focus (top 20)'], ['watch', 'Declining – watch (21–40)'], ['zero', 'Zero purchased this year']];
  // prow = the brand lines in the Planning list (brand chip and rep applied)
  function planFlags(prow) {
    const fy = new Map(), names = new Map(), core = new Set(), watch = new Set(), zero = new Set();
    for (const r of prow) {
      fy.set(r.account, (fy.get(r.account) || 0) + (Number(r.prev_fy) || 0)); names.set(r.account, r.client);
      if (r.watch === 'Core focus') core.add(r.account);
      if (r.watch === 'Watch') watch.add(r.account);
      if (r.zero) zero.add(r.account);
    }
    const top = new Map([...fy].filter(([, v]) => v > 0)
      .sort((x, y) => y[1] - x[1] || String(names.get(x[0])).localeCompare(String(names.get(y[0]))))
      .slice(0, 20).map(([acc], i) => [acc, i + 1]));
    return {
      fy: (acc) => fy.get(acc) || 0,
      rank: (acc) => top.get(acc) || 0,
      has: (kind, acc) => kind === 'top' ? top.has(acc) : kind === 'core' ? core.has(acc) : kind === 'watch' ? watch.has(acc) : kind === 'zero' ? zero.has(acc) : true
    };
  }
  const planLabel = (v) => (PF.find((p) => p[0] === v) || PF[0])[1];
  const planSelect = (v) => `<label>Doors <select id="pdoor">${PF.map(([k, t]) => `<option value="${k}" ${k === (v || '') ? 'selected' : ''}>${A().esc(t)}</option>`).join('')}</select></label>`;

  window.TCDoors = {top20, planFlags, planSelect, planLabel};
})();
