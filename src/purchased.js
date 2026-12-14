/* Twincare Sales Dashboard: My month tab, "Purchased / Not purchased yet" section.
   For the month shown on My month (and the same Brand filter and person as the page), lists the client lines that have
   bought in that month and those that have not, with a toggle between the two lists, and each line's goal vs actual for
   the month (goal = the client turnover goal set for that brand on the Planning page). A line counts as purchased when its
   net purchases in the month are above zero (credit notes netted off). Reps see only their own clients (database rules).
   Figures: client_monthly for the month (current financial year), the same source as the rest of My month.
   Clicking a row opens the client, as elsewhere on the page. Added after My month finishes drawing (any redraw).
   v4: cleaner layout: summary tiles, row lines with light alternate shading, header that stays put while scrolling,
   client name with account and rep beneath it, and a goal-achieved bar per client. Figures and rules unchanged.
   v5: search (client name or account), Class and Brand filters (both lists, the counts and the summary follow them), and
   last year's same month: a summary box (with growth of this month's actual against it) and a column per client line
   (client_monthly.pfy, the same "same month last year" figure as the rest of My month).
   v6: last year comes before Goal (summary box and column), and the client table ends with a Total row.
   v7: an "All" button before Purchased / Not purchased yet: both lists together (purchased first), with lines that have not
   bought yet marked "Not purchased yet". */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const P = {view: 'yes', q: '', cls: '', brand: ''};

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
  const inData = (key) => { const {fyMonths, months} = A(); const i = fyMonths().findIndex((x) => x.key === key); return i >= 0 && i < months(); };

  async function addSection(main, key) {
    const {S, sb, esc, cnt, ymLabel, fmtDate, rand, neg} = A();
    if (!main || document.getElementById('pb-card')) return;
    const person = S.me.role === 'rep' ? '' : S.mperson || '';
    const rows = S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!person || r.rep === person));
    const card = document.createElement('section');
    card.className = 'card'; card.id = 'pb-card';
    card.innerHTML = '<h2>Purchased this month</h2><div class="tc-loading">Checking who has bought…</div>';
    main.append(card);
    if (!rows.length) { card.innerHTML = '<h2>Purchased this month</h2><p class="note">No clients in this view.</p>'; return; }
    const has = inData(key);
    let bought = new Map(), goals = new Map(), lastYear = new Map();
    try {
      const [cm, bg] = await Promise.all([
        pageAll(() => sb.from('client_monthly').select('brand,account,cy,pfy').eq('month_no', Number(key.slice(5))).order('account').order('brand')),
        pageAll(() => sb.from('client_brand_goals').select('account,brand,goal').eq('month', key).order('account').order('brand'))
      ]);
      for (const c of cm) {
        const k = c.account + '|' + c.brand;
        if (has) bought.set(k, (bought.get(k) || 0) + Number(c.cy || 0));
        lastYear.set(k, (lastYear.get(k) || 0) + Number(c.pfy || 0));
      }
      for (const g of bg) goals.set(g.account + '|' + g.brand, Number(g.goal));
    } catch (e) { card.innerHTML = `<h2>Purchased this month</h2><p class="msg err">${esc(e.message)}</p>`; return; }
    if (!document.body.contains(card) || S.tab !== 'mymonth' || S.mmonth !== key) return;
    // one entry per client line (client + brand); several rep codes on one line are combined
    const lines = new Map();
    for (const r of rows) { const k = r.account + '|' + r.brand; if (!lines.has(k)) lines.set(k, r); }
    const all = [...lines.entries()].map(([k, r]) => ({k, account: r.account, client: r.client, rep: r.rep, brand: r.brand, segment: r.segment, cls: r.class, v: Math.round((bought.get(k) || 0) * 100) / 100, ly: Math.round((lastYear.get(k) || 0) * 100) / 100, g: goals.has(k) ? goals.get(k) : null}));
    // purchased: biggest buyers first; not purchased: biggest goals first, then biggest last year, so the clients that matter most are on top
    const byName = (a, b) => a.client.localeCompare(b.client) || a.brand.localeCompare(b.brand);
    const CLS = ['A', 'B', 'C', 'NA'], clsList = [...new Set(all.map((a) => a.cls || 'NA'))].sort((x, y) => (CLS.indexOf(x) + 1 || 9) - (CLS.indexOf(y) + 1 || 9) || x.localeCompare(y));
    const brandList = [...new Set(all.map((a) => a.brand))].sort((x, y) => x.localeCompare(y));
    if (P.cls && !clsList.includes(P.cls)) P.cls = '';
    if (P.brand && !brandList.includes(P.brand)) P.brand = '';
    const norm = (t) => String(t || '').toLowerCase();
    const pass = (a) => (!P.cls || (a.cls || 'NA') === P.cls) && (!P.brand || a.brand === P.brand)
      && (!P.q.trim() || norm(a.client).includes(norm(P.q.trim())) || norm(a.account).includes(norm(P.q.trim())));
    const [ky, km] = key.split('-').map(Number), lyKey = `${ky - 1}-${String(km).padStart(2, '0')}`, lyName = ymLabel(lyKey);
    const lastDay = new Date(ky, km, 0).getDate(), partial = has && (S.settings.as_at || '').slice(0, 7) === key && Number((S.settings.as_at || '').slice(8, 10)) < lastDay;
    // achieved compares like with like: purchases of the clients that have a goal against those goals
    const sumOf = (l) => { const gl = l.filter((a) => a.g != null), g = gl.reduce((s, a) => s + a.g, 0), vg = gl.reduce((s, a) => s + a.v, 0), v = l.reduce((s, a) => s + a.v, 0), ly = l.reduce((s, a) => s + a.ly, 0); return {g, v, vg, ly, withG: gl.length, ach: g > 0 ? vg / g : null}; };
    const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
    const multi = new Set(all.map((a) => a.brand)).size > 1;
    const asAt = S.settings.as_at ? fmtDate(S.settings.as_at) : '';
    const bar = (x) => (x == null ? '<span class="pb-dash">–</span>' : `<span class="pb-ach-cell"><span class="pb-bar${x >= 1 ? ' ok' : ''}" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, x * 100)).toFixed(1)}%"></i></span><span class="pb-pct${x < 1 ? ' neg' : ''}">${pct(x)}</span></span>`);
    const draw = () => {
      const fl = all.filter(pass), filtered = fl.length !== all.length;
      const yes = fl.filter((a) => a.v > 0).sort((a, b) => b.v - a.v || byName(a, b));
      const no = fl.filter((a) => !(a.v > 0)).sort((a, b) => (b.g || 0) - (a.g || 0) || b.ly - a.ly || byName(a, b));
      const list = P.view === 'all' ? [...yes, ...no] : P.view === 'yes' ? yes : no;
      const t = sumOf(list), lyGrowth = t.ly > 0 ? t.v / t.ly - 1 : null;
      const focusQ = document.activeElement && document.activeElement.id === 'pb-q', caret = focusQ ? document.activeElement.selectionStart : null;
      const ctx = [esc(ymLabel(key)) + (has && asAt ? `, data to ${esc(asAt)}` : ''), S.f.brand ? esc(S.f.brand) : 'All my brands', person ? esc(person) : ''].filter(Boolean).join(' · ');
      card.innerHTML = `<h2>Purchased this month</h2>
        <p class="pb-ctx">${ctx}</p>
        <div class="pb-filt" role="search">
          <label class="pb-fq"><span>Search client</span><input type="search" id="pb-q" value="${esc(P.q)}" placeholder="Client name or account" autocomplete="off"></label>
          <label><span>Class</span><select id="pb-c"><option value="">All classes</option>${clsList.map((c) => `<option value="${esc(c)}" ${P.cls === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          ${brandList.length > 1 ? `<label><span>Brand</span><select id="pb-b"><option value="">All brands</option>${brandList.map((b) => `<option value="${esc(b)}" ${P.brand === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>` : ''}
          ${filtered ? `<button type="button" class="pb-clear" id="pb-x">Clear filters</button>` : ''}
        </div>
        <div class="pb-head">
          <div class="pb-tog" role="tablist" aria-label="All, purchased or not purchased">
            <button type="button" role="tab" class="pb-t ${P.view === 'all' ? 'on' : ''}" data-v="all" aria-selected="${P.view === 'all'}">All <b>${cnt(fl.length)}</b></button>
            <button type="button" role="tab" class="pb-t ${P.view === 'yes' ? 'on' : ''}" data-v="yes" aria-selected="${P.view === 'yes'}">Purchased <b>${cnt(yes.length)}</b></button>
            <button type="button" role="tab" class="pb-t ${P.view === 'no' ? 'on' : ''}" data-v="no" aria-selected="${P.view === 'no'}">Not purchased yet <b>${cnt(no.length)}</b></button>
          </div>
          <span class="pb-share"><b>${fl.length ? Math.round((yes.length / fl.length) * 100) : 0}%</b> of ${cnt(fl.length)} client line${fl.length === 1 ? '' : 's'} have bought${filtered ? ` <em>(filtered from ${cnt(all.length)})</em>` : ''}</span>
        </div>
        <div class="pb-sum">
          <div class="pb-ly"><span>Last year · ${esc(lyName)}</span><b>${rand(t.ly)}</b><small>${lyGrowth == null ? 'no purchases last year' : `actual ${lyGrowth >= 0 ? '+' : ''}${Math.round(lyGrowth * 100)}% vs last year`}${partial ? ' (month to date vs full month)' : ''}</small></div>
          <div><span>Goal</span><b>${t.withG ? rand(t.g) : '–'}</b></div>
          <div><span>Actual</span><b>${rand(t.v)}</b></div>
          <div class="pb-hi"><span>Goal achieved</span><b>${pct(t.ach)}</b><small>clients with a goal</small></div>
          <div><span>Clients with a goal</span><b>${cnt(t.withG)} <small>of ${cnt(list.length)}</small></b></div>
        </div>
        ${list.length ? `<div class="scroll pb-scroll"><table class="t pb-table"><thead><tr><th class="l">Client</th>${multi ? '<th class="l">Brand</th>' : ''}<th class="l">Class</th><th class="pb-lyh">${esc(lyName)}</th><th class="pb-sep">Goal</th><th>Actual</th><th class="l">Achieved</th><th>Actual less goal</th></tr></thead>
          <tbody>${list.map((a) => { const gap = a.g == null ? null : Math.round((a.v - a.g) * 100) / 100; return `<tr class="click" data-acc="${esc(a.account)}" title="Open client dashboard"><td class="l"><b>${esc(a.client)}</b><span class="pb-subl">${esc(a.account)} · ${esc(a.rep)}${P.view === 'all' && !(a.v > 0) ? ' · <span class="pb-np">Not purchased yet</span>' : ''}</span></td>${multi ? `<td class="l">${esc(a.brand)}</td>` : ''}<td class="l"><span class="pb-cls">${esc(a.cls || '–')}</span></td><td class="pb-lyc">${a.ly ? rand(a.ly) : '<span class="pb-dash">–</span>'}</td><td class="pb-sep">${a.g == null ? '<span class="pb-dash">–</span>' : rand(a.g)}</td><td class="${neg(a.v).trim()}">${rand(a.v)}</td><td class="l">${a.g > 0 ? bar(a.v / a.g) : '<span class="pb-dash">–</span>'}</td><td class="${gap == null ? '' : neg(gap).trim()}">${gap == null ? '<span class="pb-dash">–</span>' : rand(gap)}</td></tr>`; }).join('')}</tbody>
          <tfoot><tr class="pb-tot"><td class="l"><b>Total</b><span class="pb-subl">${cnt(list.length)} client line${list.length === 1 ? '' : 's'}</span></td>${multi ? '<td></td>' : ''}<td></td><td class="pb-lyc">${rand(t.ly)}</td><td class="pb-sep">${t.withG ? rand(t.g) : '<span class="pb-dash">–</span>'}</td><td class="${neg(t.v).trim()}">${rand(t.v)}</td><td class="l">${t.ach == null ? '<span class="pb-dash">–</span>' : bar(t.ach)}</td><td class="${t.withG ? neg(t.vg - t.g).trim() : ''}">${t.withG ? rand(Math.round((t.vg - t.g) * 100) / 100) : '<span class="pb-dash">–</span>'}</td></tr></tfoot></table></div>`
          : `<p class="pb-empty">${filtered ? 'No clients match these filters.' : P.view === 'all' ? 'No clients in this view.' : P.view === 'yes' ? 'No client has bought yet this month.' : 'Every client in this view has bought this month.'}</p>`}
        <p class="note pb-def">Purchased = net purchases above zero in the month (credit notes netted off). Goal = the client’s turnover goal for the brand this month (Planning page); clients without one show –. Goal achieved and the Total row’s “actual less goal” compare only clients that have a goal. Last year = net purchases in ${esc(lyName)}, the full month.${has ? '' : ' There are no figures for this month yet, so every client shows as not purchased.'} Click a client to open their dashboard.</p>`;
      card.querySelectorAll('.pb-t').forEach((b) => b.onclick = (e) => { e.stopPropagation(); P.view = b.dataset.v; draw(); });
      const q = card.querySelector('#pb-q'), c = card.querySelector('#pb-c'), b = card.querySelector('#pb-b'), x = card.querySelector('#pb-x');
      let qt; q.oninput = () => { clearTimeout(qt); qt = setTimeout(() => { P.q = q.value; draw(); }, 200); };
      c.onchange = () => { P.cls = c.value; draw(); };
      if (b) b.onchange = () => { P.brand = b.value; draw(); };
      if (x) x.onclick = (e) => { e.stopPropagation(); P.q = ''; P.cls = ''; P.brand = ''; draw(); };
      card.querySelector('.pb-filt').addEventListener('click', (e) => e.stopPropagation()); // filters never open a client
      if (focusQ) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) { /* not all inputs support it */ } }
    };
    draw();
  }

  // My month redraws itself when the brand, person or month changes (without going through window.TCPlan2), so the
  // section is added whenever the page has finished drawing and the section is missing
  let tick;
  const check = () => {
    tick = null;
    try {
      const {S} = A(), main = document.getElementById('main');
      if (!S || !S.me || S.tab !== 'mymonth' || !S.mmonth || !main || document.getElementById('pb-card')) return;
      if (!main.querySelector('.card') || main.querySelector(':scope > .tc-loading')) return;
      addSection(main, S.mmonth).catch(() => {});
    } catch (e) { /* the section is an extra; never break the page */ }
  };
  const start = () => {
    const app = document.getElementById('app');
    if (!app) return setTimeout(start, 200);
    new MutationObserver(() => { if (!tick) tick = setTimeout(check, 150); }).observe(app, {childList: true, subtree: true});
  };
  start();

  const css = document.createElement('style');
  css.textContent = [
    '#pb-card .pb-ctx{font-size:.8rem;color:var(--muted);margin:.1rem 0 .6rem}',
    '.pb-head{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1.25rem;margin:0 0 .75rem}',
    '.pb-tog{display:inline-flex;border:2px solid #000;border-radius:4px;overflow:hidden}',
    '.pb-t{font:inherit;font-size:.82rem;padding:.5rem .9rem;border:0;background:#fff;color:#000;cursor:pointer;min-height:40px}',
    '.pb-t+.pb-t{border-left:2px solid #000}',
    '.pb-t b{display:inline-block;margin-left:.4rem;padding:0 .45rem;border-radius:9px;background:#eee;font-size:.75rem}',
    '.pb-t.on{background:var(--red,#F9423A);color:#fff}.pb-t.on b{background:#fff;color:#000}',
    '.pb-t:focus-visible{outline:3px solid #000;outline-offset:-3px}',
    '.pb-share{font-size:.8rem;color:var(--muted)}.pb-share b{color:var(--ink,#111);font-size:.95rem}',
    '.pb-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.6rem;margin:0 0 .9rem}',
    '.pb-sum>div{display:flex;flex-direction:column;gap:.15rem;border:1px solid var(--line,#e3e3e3);border-radius:4px;padding:.55rem .75rem;background:#fff}',
    '.pb-sum span{font-size:.68rem;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}',
    '.pb-sum b{font-size:1.1rem;font-variant-numeric:tabular-nums}',
    '.pb-sum small{font-size:.7rem;color:var(--muted);font-weight:400}',
    '.pb-sum .pb-hi{border-top:3px solid var(--red,#F9423A)}.pb-sum .pb-hi b{color:var(--red,#F9423A)}',
    '.pb-scroll{border:1px solid var(--line,#e3e3e3);border-radius:4px;max-height:30rem}',
    'table.pb-table th{cursor:default;background:#000;color:#fff;border-bottom:0;padding:.5rem .6rem;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;z-index:2}',
    'table.pb-table td{padding:.45rem .6rem;border-bottom:1px solid #d9d9d9;vertical-align:middle}',
    'table.pb-table tbody tr:nth-child(even) td{background:#f7f7f7}',
    'table.pb-table tbody tr.click:hover td{background:#fdecea}',
    'table.pb-table tbody tr:last-child td{border-bottom:0}',
    'table.pb-table .pb-sep{border-left:1px solid #d9d9d9}',
    'table.pb-table th.pb-sep{border-left-color:#444}',
    'table.pb-table td.l:first-child b{display:block;font-weight:700}',
    '.pb-subl{display:block;font-size:.7rem;color:var(--muted);margin-top:.1rem}',
    '.pb-cls{display:inline-block;min-width:1.8rem;text-align:center;border:1px solid #bbb;border-radius:3px;font-size:.7rem;padding:0 .3rem}',
    '.pb-dash{color:#aaa}',
    '.pb-ach-cell{display:inline-flex;align-items:center;gap:.45rem}',
    '.pb-bar{display:inline-block;width:4.5rem;height:.45rem;background:#e6e6e6;border-radius:3px;overflow:hidden}',
    '.pb-bar i{display:block;height:100%;background:var(--red,#F9423A)}.pb-bar.ok i{background:#111}',
    '.pb-pct{min-width:2.6rem;text-align:right;font-variant-numeric:tabular-nums}',
    '.pb-empty{padding:1rem;text-align:center;color:var(--muted);border:1px dashed #ccc;border-radius:4px;font-size:.85rem}',
    '#pb-card .pb-def{margin:.7rem 0 0}',
    '.pb-filt{display:flex;flex-wrap:wrap;align-items:flex-end;gap:.5rem .8rem;margin:0 0 .8rem}',
    '.pb-filt label{display:flex;flex-direction:column;gap:.2rem;font-size:.68rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}',
    '.pb-filt input,.pb-filt select{font:inherit;font-size:16px;text-transform:none;letter-spacing:0;color:#111;min-height:40px;padding:.3rem .5rem;border:1px solid #999;border-radius:3px;background:#fff}',
    '.pb-fq{flex:1 1 14rem}.pb-fq input{width:100%;box-sizing:border-box}',
    '.pb-clear{font:inherit;font-size:.8rem;min-height:40px;padding:.3rem .7rem;border:1px solid #000;border-radius:3px;background:#fff;cursor:pointer}.pb-clear:hover{border-color:var(--red,#F9423A);color:var(--red,#F9423A)}',
    '.pb-share em{font-style:normal}.pb-sum .pb-ly{border-top:3px dashed #000}',
    'table.pb-table th.pb-lyh,table.pb-table td.pb-lyc{color:#4A4A4A}',
    'table.pb-table tfoot td{position:sticky;bottom:0;z-index:1;background:#ededed;border-top:2px solid #000;border-bottom:0;font-weight:700;padding:.5rem .6rem}',
    'table.pb-table tfoot td.pb-lyc{color:#111}',
    '.pb-np{color:var(--red,#F9423A);font-weight:700}',
    '@media (max-width:700px){.pb-filt label{flex:1 1 9rem}.pb-filt select{width:100%}.pb-tog{width:100%}.pb-t{flex:1}.pb-scroll{max-height:70vh}table.pb-table th:first-child{background:#000}table.pb-table tbody tr:nth-child(even) td.l:first-child{background:#f7f7f7}table.pb-table tbody tr.click:hover td.l:first-child{background:#fdecea}.pb-bar{width:3rem}}'
  ].join('');
  document.head.appendChild(css);
})();
