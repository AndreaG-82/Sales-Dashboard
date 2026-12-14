/* Twincare Sales Dashboard: rep Challenge (first tab).
   Weekly challenge, Friday to Thursday, shown as four rings inside each other (outer to inner):
     1. Weekly target  - sales in the week vs the week's share of the monthly target (manual rep target, else last year x growth),
                         split by working days (SA public holidays and leave left out).
     2. Strike rate    - completed calls to existing clients ticked "Placed order" / completed client calls (prospects left out);
                         company minimum 30%.
     3. Calls          - completed visits vs required (Mon-Thu 8 a day, Fri 2; holidays and leave need none).
     4. New prospects  - prospects added in the week AND booked on the call cycle (minimum set by admins, default 2).
   Points, weighted by brand tier (Major 10 / Middle 8 / Small 7):
     - Weekly target ring: up to the rep's brand-mix value (each brand weighted by its share of the target), pro rata.
     - Strike rate ring: up to 10, pro rata to 30%.
     - Calls ring: up to 10, pro rata.
     - Prospects ring: each prospect = tier value / minimum, up to the minimum (2 Major prospects = 10).
     - Deleted leads: a prospect deleted by a manager in the same month it was added scores nothing and costs its
       value again (Major -5 / Middle -4 / Small -3.5), taken off the week it was added (deleted in a later month = no change).
   Calls and strike rate count one call per salon per day, however many brands were ticked.
   Monthly Rep of the month = weekly points for weeks whose Thursday falls in the month + monthly target bonus
   (rep's total monthly target hit = brand-mix value) + strike rate bonus (month's strike rate 30%+ = 10) + new accounts bonus (each prospect closed as Won in the month
   = half its tier value, so 2 Major accounts = 10; no cap). Rules and figures come from the database
   (challenge_board, challenge_month, challenge_save_settings); reps see every rep's points and ring %,
   but Rands and client/prospect names only for themselves (managers for reps on their brands; executives/admins all).
   Rep of the year (managers, executives and admins only; challenge_year): each month's Rep of the month total added up
   over the financial year, March to end February, with a crown for every month won.
   Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const C = {open: false, view: 'week', fri: null, month: null, pick: null, board: null, mon: null, busy: false, err: '', tiers: null, rules: false, msg: '', fy: null, yr: null};
  const RINGS = [
    {k: 'sales', label: 'Weekly target', col: '#F9423A'},
    {k: 'strike', label: 'Strike rate', col: '#DA291C'},
    {k: 'calls', label: 'Calls', col: '#AB2328'},
    {k: 'pros', label: 'New prospects', col: '#101820'}];
  const sTgt = (cfg) => Math.max(0.01, num(cfg.strike_target) || 0.3);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const addDays = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return iso(d); };
  const friOf = (s) => { const d = dOf(s); const back = (d.getDay() + 2) % 7; d.setDate(d.getDate() - back); return iso(d); }; // Friday on/before
  const today = () => iso(new Date());
  const esc = (s) => A().esc(s);
  const num = (x) => Number(x || 0);
  const pts = (x) => { const v = Math.round(num(x) * 10) / 10; return v.toLocaleString('en-ZA', {minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 1}); };
  const R = (x) => (typeof A().rand === 'function' ? A().rand(Math.round(num(x))) : 'R ' + Math.round(num(x)).toLocaleString('en-ZA'));
  const dShort = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const dDay = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'});
  const monLabel = (k) => new Date(k + '-01T00:00:00').toLocaleDateString('en-ZA', {month: 'long', year: 'numeric'});
  const monAdd = (k, n) => { const d = new Date(k + '-01T00:00:00'); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const role = () => (A().S.me || {}).role;
  const isMgr = () => ['manager', 'executive', 'admin'].includes(role());
  const fyOf = (s) => { const d = dOf(s); return d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1; }; // March starts the financial year
  const monShort = (k) => new Date(k + '-01T00:00:00').toLocaleDateString('en-ZA', {month: 'short'});
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- ring maths ----------
  function ringPct(r, cfg) {
    const pmin = Math.max(1, num(cfg.prospects_min) || 2);
    return {
      sales: num(r.sales_pct) / 100,
      strike: num(r.strike_visits) > 0 ? num(r.strike_pct) / 100 / sTgt(cfg) : 0,
      calls: r.calls_req > 0 ? num(r.calls_done) / num(r.calls_req) : 0,
      pros: num(r.pros_n) / pmin};
  }
  const closed = (p) => p >= 0.9999;

  // ---------- the tab ----------
  function injectTab() {
    const nav = document.querySelector('#app nav.tabs');
    if (!nav || nav.dataset.edu === '1') return;
    const first = nav.querySelector('[data-tab="dash"]') || nav.querySelector('button'); if (!first) return;
    let b = nav.querySelector('[data-ctab]');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.dataset.ctab = 'challenge'; b.innerHTML = '<span aria-hidden="true">🏆</span> Challenge';
      b.onclick = () => openTab();
    }
    if (nav.firstElementChild !== b) nav.prepend(b); // always the first tab
    if (C.open && A().S.tab === 'challenge') mark();
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((x) => { const on = x.dataset.ctab === 'challenge'; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
  document.addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('nav.tabs button');
    if (x && !x.dataset.ctab && !x.classList.contains('tc-more-btn')) C.open = false;
  }, true);
  function openTab() {
    const {S} = A();
    C.open = true; S.tab = 'challenge'; S.client = null; C.msg = ''; mark();
    const main = document.getElementById('main'); main.onclick = null;
    if (!C.fri) C.fri = friOf(today());
    if (!C.month) C.month = today().slice(0, 7);
    if (!C.fy) C.fy = fyOf(today());
    if (C.view === 'year' && !isMgr()) C.view = 'week';
    load(main);
  }

  // ---------- data ----------
  async function load(main) {
    if (C.busy) return; C.busy = true; C.err = '';
    if (!document.getElementById('ch-root')) main.innerHTML = '<div id="ch-root"><p class="ch-load">Loading the challenge…</p></div>';
    try {
      const sb = A().sb;
      if (C.view === 'week') {
        const {data, error} = await sb.rpc('challenge_board', {p_fri: C.fri}); if (error) throw error;
        C.board = data;
        if (!C.pick || !data.rows.some((r) => r.name === C.pick)) { const me = data.rows.find((r) => r.me); C.pick = me ? me.name : (data.rows[0] || {}).name || null; }
      } else if (C.view === 'year') {
        const {data, error} = await sb.rpc('challenge_year', {p_fy: C.fy}); if (error) throw error;
        C.yr = data;
      } else {
        const {data, error} = await sb.rpc('challenge_month', {p_month: C.month}); if (error) throw error;
        C.mon = data;
      }
      if (role() === 'admin' && !C.tiers) {
        const {data} = await sb.from('challenge_tiers').select('brand,tier').order('brand'); C.tiers = data || [];
      }
    } catch (e) { C.err = e.message || String(e); }
    C.busy = false;
    if (!C.open || A().S.tab !== 'challenge') return;
    draw();
  }

  // ---------- drawing ----------
  function ringsSvg(p, perfect) {
    const size = 220, cx = 110, sw = 18, gap = 4, radii = [100, 100 - (sw + gap), 100 - 2 * (sw + gap), 100 - 3 * (sw + gap)];
    let s = `<svg class="ch-rings${perfect ? ' perfect' : ''}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Weekly rings">`;
    RINGS.forEach((g, i) => {
      const r = radii[i], c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p[g.k] || 0));
      s += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${g.col}" stroke-opacity=".12" stroke-width="${sw}"/>` +
        `<circle class="ch-arc${closed(p[g.k]) ? ' done' : ''}" cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${g.col}" stroke-width="${sw}" stroke-linecap="round"` +
        ` stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${c.toFixed(2)}" data-to="${(c * (1 - v)).toFixed(2)}" transform="rotate(-90 ${cx} ${cx})"/>`;
    });
    return s + '</svg>';
  }
  function legend(r, cfg, weekDone) {
    const p = ringPct(r, cfg), pmin = num(cfg.prospects_min) || 2;
    const line = (g, main, sub, got, max, pend) => `<div class="ch-leg${closed(p[g.k]) ? ' done' : ''}"><i style="background:${g.col}"></i>` +
      `<div class="t"><b>${g.label}</b><span>${main}</span>${sub ? `<small>${sub}</small>` : ''}</div>` +
      (pend != null ? `<div class="p"><b class="pend">Pending</b><small>${pts(pend)} so far</small></div></div>`
        : `<div class="p"><b>${pts(got)}</b><small>${max == null ? 'pts' : 'of ' + pts(max)}</small></div></div>`);
    const salesMain = r.sales_actual != null ? `${R(r.sales_actual)} of ${R(r.sales_target)} · ${Math.round(num(r.sales_pct))}%` : `${Math.round(num(r.sales_pct))}% of weekly target`;
    const prosSub = Array.isArray(r.pros) && r.pros.length ? r.pros.map((x) => (x.deleted ? `${esc(x.name)} (deleted)` : esc(x.name))).join(', ') : '';
    const penLine = num(r.pen_n) > 0 ? `<div class="ch-leg ch-pen"><i></i><div class="t"><b>Deleted leads</b><span>${r.pen_n} prospect${num(r.pen_n) === 1 ? '' : 's'} deleted by a manager in the month added</span></div>` +
      `<div class="p"><b>−${pts(r.pen_pts)}</b><small>pts</small></div></div>` : '';
    const strikeMain = num(r.strike_visits) > 0 ? `${Math.round(num(r.strike_pct))}% · ${r.strike_orders} orders from ${r.strike_visits} client calls` : 'No client calls completed yet';
    return line(RINGS[0], salesMain, '', r.sales_pts, r.sales_max) +
      line(RINGS[1], strikeMain, weekDone ? `Target ${Math.round(sTgt(cfg) * 100)}% · existing clients only` : `Target ${Math.round(sTgt(cfg) * 100)}% · points confirmed after Thursday`, r.strike_pts, num(cfg.strike_points) || 10, weekDone ? null : num(r.strike_pending)) +
      line(RINGS[2], r.calls_req > 0 ? `${r.calls_done} of ${r.calls_req} calls` : `${r.calls_done} calls · no calls required (leave/holiday)`, '', r.calls_pts, num(cfg.calls_points) || 10) +
      line(RINGS[3], `${r.pros_n} of ${pmin} added & booked`, prosSub, r.pros_pts, null) + penLine;
  }
  const tierOf = (b) => { const t = (C.tiers || []).find((x) => x.brand === String(b).toUpperCase()); return t ? t.tier : null; };
  const brandChips = (br) => (br || []).map((b) => `<span class="ch-chip">${esc(b)}</span>`).join('');
  const minis = (r, cfg) => { const p = ringPct(r, cfg); return `<span class="ch-minis">${RINGS.map((g) => `<i title="${g.label}: ${Math.round(Math.min(p[g.k], 9.99) * 100)}%" style="--c:${g.col};--v:${Math.min(1, p[g.k]) * 100}%" class="${closed(p[g.k]) ? 'done' : ''}"></i>`).join('')}</span>`; };
  const medal = (i) => (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : String(i + 1));

  function header() {
    const isWeek = C.view === 'week', isYear = C.view === 'year';
    const cur = friOf(today()), canNext = isWeek ? C.fri < cur : isYear ? C.fy < fyOf(today()) : C.month < today().slice(0, 7);
    const title = isWeek ? `${dShort(C.fri)} – ${dShort(addDays(C.fri, 6))}` : isYear ? `Mar ${C.fy} – Feb ${C.fy + 1}` : monLabel(C.month);
    const intro = isWeek ? 'Close your four rings every week (Friday to Thursday). Points add up to Rep of the month.'
      : isYear ? 'Rep of the year: every month\'s Rep of the month points added up, March to end February.'
      : 'Rep of the month: weekly points plus the monthly target, strike rate and new accounts bonuses.';
    return `<div class="ch-head card"><div class="ch-title"><h2>🏆 Rep Challenge</h2><p>${intro}</p></div>` +
      `<div class="ch-ctl"><div class="ch-seg" role="tablist"><button type="button" data-v="week" class="${isWeek ? 'on' : ''}">This week</button><button type="button" data-v="month" class="${C.view === 'month' ? 'on' : ''}">Rep of the month</button>` +
      `${isMgr() ? `<button type="button" data-v="year" class="${isYear ? 'on' : ''}">Rep of the year</button>` : ''}</div>` +
      `<div class="ch-nav"><button type="button" class="btn ghost" data-nav="-1" aria-label="Previous">‹</button><b>${title}</b><button type="button" class="btn ghost" data-nav="1" aria-label="Next" ${canNext ? '' : 'disabled'}>›</button></div></div></div>`;
  }

  function weekView() {
    const B = C.board; if (!B) return '';
    const cfg = B.cfg || {}, rows = B.rows || [];
    const r = rows.find((x) => x.name === C.pick) || rows.find((x) => x.me);
    const started = !cfg.start_week || C.fri >= cfg.start_week;
    let h = '';
    if (!started) h += `<p class="ch-note">The challenge starts with the week of ${dShort(cfg.start_week)}. Weeks before that are shown for practice and don't count to Rep of the month.</p>`;
    if (r) {
      const p = ringPct(r, cfg), perfect = RINGS.every((g) => closed(p[g.k]));
      const rank = rows.indexOf(r) + 1;
      const opts = rows.map((x) => `<option value="${esc(x.name)}"${x.name === r.name ? ' selected' : ''}>${esc(x.name)}${x.me ? ' (you)' : ''}</option>`).join('');
      h += `<div class="ch-me card"><div class="ch-me-top"><div><h3>${esc(r.name)}${r.me ? ' <span class="ch-you">you</span>' : ''}</h3><div class="ch-chips">${brandChips(r.brands)}</div></div>` +
        `<div class="ch-rank"><b>${pts(r.total)}<span>pts</span></b><small>#${rank} of ${rows.length}</small></div></div>` +
        (rows.length > 1 ? `<label class="ch-pick">View rep <select id="ch-pick">${opts}</select></label>` : '') +
        `<div class="ch-body"><div class="ch-ringwrap">${ringsSvg(p, perfect)}${perfect ? '<div class="ch-perfect">Perfect week 🎉</div>' : ''}</div><div class="ch-legs">${legend(r, cfg, B.week_done !== false)}</div></div>` +
        `<p class="ch-foot">Sales up to ${B.data_to ? dDay(B.data_to) : '—'} (latest extract). Rings update after each 6pm import, calls and prospects as soon as they're saved.</p></div>`;
    } else if (!rows.length) h += '<p class="ch-note">No reps to show.</p>';
    h += `<div class="ch-board card"><h3>Leaderboard · this week</h3><table class="ch-t"><thead><tr><th>#</th><th>Rep</th><th class="sec">Rings</th><th class="num">Points</th></tr></thead><tbody>` +
      rows.map((x, i) => `<tr class="${x.me ? 'me' : ''}${x.name === (r || {}).name ? ' sel' : ''}" data-rep="${esc(x.name)}"><td class="rk">${medal(i)}</td>` +
        `<td><b>${esc(x.name)}</b><div class="ch-chips sm">${brandChips(x.brands)}</div></td><td class="sec">${minis(x, cfg)}</td><td class="num"><b>${pts(x.total)}</b>${num(x.pen_pts) > 0 ? `<small class="bad">−${pts(x.pen_pts)} deleted leads</small>` : ''}</td></tr>`).join('') +
      '</tbody></table></div>';
    return h;
  }

  function monthView() {
    const M = C.mon; if (!M) return '';
    const rows = M.rows || [], weeks = M.weeks || [], lead = rows[0];
    let h = '';
    if (lead && num(lead.total) > 0) {
      h += `<div class="ch-crown card"><div class="ic" aria-hidden="true">👑</div><div><small>${M.complete ? 'Rep of the month' : 'Leading the month'}</small><h3>${esc(lead.name)}</h3>` +
        `<p>${pts(lead.total)} points${rows[1] ? ` · ${pts(num(lead.total) - num(rows[1].total))} ahead of ${esc(rows[1].name)}` : ''}</p></div></div>`;
    } else h += `<p class="ch-note">${weeks.length ? 'No points yet this month.' : 'No challenge weeks have finished in this month yet.'}</p>`;
    h += `<div class="ch-board card"><h3>Leaderboard · ${monLabel(M.month)}</h3><div class="ch-scroll"><table class="ch-t ch-mo"><thead><tr><th>#</th><th>Rep</th>` +
      weeks.map((w) => `<th class="num sec">Wk to ${dDay(addDays(w, 6))}</th>`).join('') + '<th class="num">Target bonus</th><th class="num">Strike rate</th><th class="num">New accounts</th><th class="num">Deleted leads</th><th class="num">Total</th></tr></thead><tbody>' +
      rows.map((x, i) => `<tr class="${x.me ? 'me' : ''}"><td class="rk">${medal(i)}</td><td><b>${esc(x.name)}</b><div class="ch-chips sm">${brandChips(x.brands)}</div></td>` +
        weeks.map((w) => `<td class="num sec">${x.weeks && x.weeks[w] != null ? pts(x.weeks[w]) : '–'}</td>`).join('') +
        `<td class="num">${num(x.bonus) > 0 ? `<b class="ok">+${pts(x.bonus)}</b>` : `<span class="mut" title="Bonus worth ${pts(x.bonus_max)} when the month's target is hit">${Math.round(num(x.month_pct))}%</span><small class="mut">of target</small>`}` +
        `${x.month_actual != null ? `<small class="mut">${R(x.month_actual)} / ${R(x.month_target)}</small>` : ''}</td>` +
        `<td class="num">${num(x.strike_bonus) > 0 ? `<b class="ok">+${pts(x.strike_bonus)}</b>` : ''}<small class="mut">${num(x.strike_visits) > 0 ? `${Math.round(num(x.strike_pct))}% (${x.strike_orders}/${x.strike_visits})` : 'No client calls'}</small></td>` +
        `<td class="num">${num(x.acc_n) > 0 ? `<b class="ok">+${pts(x.acc_pts)}</b><small class="mut">${x.acc_n} won</small>` : '<span class="mut">–</span>'}` +
        `${Array.isArray(x.accs) && x.accs.length ? `<small class="mut">${x.accs.map((a) => esc(a.name)).join(', ')}</small>` : ''}</td>` +
        `<td class="num">${num(x.pen_pts) > 0 ? `<b class="bad">−${pts(x.pen_pts)}</b><small class="mut">${x.pen_n} deleted</small>` : '<span class="mut">–</span>'}</td><td class="num"><b>${pts(x.total)}</b></td></tr>`).join('') +
      '</tbody></table></div>' + (rows.some((x) => num(x.pen_pts) > 0) ? '<p class="ch-foot">Deleted leads are already taken off the week the lead was added, so they are counted once in the total.</p>' : '') + '</div>';
    return h;
  }

  function yearView() {
    const Y = C.yr; if (!Y) return '';
    const rows = Y.rows || [], months = Y.months || [], lead = rows[0];
    let h = '';
    if (lead && num(lead.total) > 0) {
      h += `<div class="ch-crown card"><div class="ic" aria-hidden="true">🏆</div><div><small>${Y.complete ? 'Rep of the year' : 'Leading the year'}</small><h3>${esc(lead.name)}</h3>` +
        `<p>${pts(lead.total)} points${num(lead.wins) ? ` · ${lead.wins} × Rep of the month` : ''}${rows[1] ? ` · ${pts(num(lead.total) - num(rows[1].total))} ahead of ${esc(rows[1].name)}` : ''}</p></div></div>`;
    } else h += `<p class="ch-note">${months.length ? 'No points yet this year.' : 'The challenge had not started in this financial year.'}</p>`;
    if (months.length) {
      h += `<div class="ch-board card"><h3>Leaderboard · Mar ${Y.fy} – Feb ${num(Y.fy) + 1}</h3><div class="ch-scroll"><table class="ch-t ch-yr"><thead><tr><th>#</th><th>Rep</th>` +
        months.map((m) => `<th class="num sec">${monShort(m.k)}${m.complete ? '' : ' <span class="mut">(so far)</span>'}</th>`).join('') +
        '<th class="num">Months won</th><th class="num">Total</th></tr></thead><tbody>' +
        rows.map((x, i) => `<tr><td class="rk">${medal(i)}</td><td><b>${esc(x.name)}</b><div class="ch-chips sm">${brandChips(x.brands)}</div></td>` +
          months.map((m) => { const v = x.months && x.months[m.k]; const won = (x.won || []).includes(m.k); return `<td class="num sec">${v != null ? (won ? '<span title="Rep of the month">👑</span> ' : '') + pts(v) : '–'}</td>`; }).join('') +
          `<td class="num">${num(x.wins) > 0 ? `<b class="ok">👑 ${x.wins}</b>` : '<span class="mut">–</span>'}</td><td class="num"><b>${pts(x.total)}</b>` +
          `${num(x.pen_pts) > 0 ? `<small class="bad">incl. −${pts(x.pen_pts)} deleted leads</small>` : ''}</td></tr>`).join('') +
        '</tbody></table></div><p class="ch-foot">Each month counts its full Rep of the month total (weekly points plus bonuses, less deleted leads). A crown marks the winner of each finished month. Only managers, executives and admins see this view.</p></div>';
    }
    return h;
  }

  function howItWorks(cfg) {
    const P = cfg.points || {Major: 10, Middle: 8, Small: 7}, pmin = cfg.prospects_min || 2;
    return `<details class="ch-how card"><summary>How points work</summary><div class="ch-how-b">` +
      `<p>The week runs <b>Friday to Thursday</b>. Brand tiers weight the brand-linked rings: <b>Major ${P.Major}</b>, <b>Middle ${P.Middle}</b>, <b>Small ${P.Small}</b>.</p><ol>` +
      `<li><b>Weekly target</b>: sales vs the week's share of your monthly target (by working days; public holidays and leave left out). Worth up to your brand-mix value (${P.Small}–${P.Major}), pro rata.</li>` +
      `<li><b>Strike rate</b>: orders placed ÷ completed calls to existing clients (prospect calls not counted). Each salon visit counts once a day; it is an order if any brand was ordered. Company minimum ${Math.round(sTgt(cfg) * 100)}%. Worth up to ${cfg.strike_points || 10}, pro rata (${Math.round(sTgt(cfg) * 50)}% = ${(cfg.strike_points || 10) / 2}). The ring fills during the week, but its points are only confirmed and added once Thursday is over.</li>` +
      `<li><b>Calls</b>: completed visits vs required (8 a day Monday to Thursday, 2 on Friday). One call per salon per day, however many brands you see them for. Worth up to ${cfg.calls_points || 10}, pro rata.</li>` +
      `<li><b>New prospects</b>: prospects added this week and booked on your call cycle. Closes at ${pmin}; each is worth its brand tier ÷ ${pmin} (${pmin} Major prospects = ${P.Major}).</li>` +
      `<li><b>Deleted leads</b>: if a manager deletes a prospect in the same month it was added, it scores nothing and you lose its value again (Major −${P.Major / pmin}, Middle −${P.Middle / pmin}, Small −${P.Small / pmin}), taken off the week it was added. Prospects deleted in a later month keep their points.</li></ol>` +
      `<p><b>Rep of the month</b> adds up the weeks that end (Thursday) in the month, plus three bonuses:</p><ul>` +
      `<li><b>Monthly target bonus</b>: worth your brand-mix value (${P.Small}–${P.Major}) when your total monthly target is hit.</li>` +
      `<li><b>Strike rate bonus</b>: +${cfg.strike_bonus || 10} when your strike rate for the month (all orders ÷ all completed client calls) is ${Math.round(sTgt(cfg) * 100)}% or more.</li>` +
      `<li><b>New accounts bonus</b>: every prospect closed as Won in the month, worth half its brand tier (Major ${P.Major / 2}, Middle ${P.Middle / 2}, Small ${P.Small / 2}; 2 Major accounts = ${P.Major}). No limit.</li></ul>` +
      `${isMgr() ? '<p><b>Rep of the year</b> (managers, executives and admins): every month\'s Rep of the month total added up over the financial year, March to end February.</p>' : ''}` +
      `<p>Ties go to the higher % of monthly target.</p></div></details>`;
  }

  function rulesPanel(cfg) {
    if (role() !== 'admin') return '';
    const brands = new Set((C.tiers || []).map((t) => t.brand));
    ((C.board && C.board.rows) || []).forEach((r) => (r.brands || []).forEach((b) => brands.add(String(b).toUpperCase())));
    const sel = (b) => { const t = tierOf(b) || 'Small'; return `<select data-tier="${esc(b)}">${['Major', 'Middle', 'Small'].map((x) => `<option${x === t ? ' selected' : ''}>${x}</option>`).join('')}</select>`; };
    return `<details class="ch-rules card"${C.rules ? ' open' : ''}><summary>Challenge rules (admins)</summary><div class="ch-rules-b">` +
      `<div class="ch-rules-row"><label>Prospects to close ring <input type="number" min="1" max="20" id="ch-pmin" value="${cfg.prospects_min || 2}"></label>` +
      `<label>Challenge starts (week of) <input type="date" id="ch-start" value="${esc(cfg.start_week || '')}"></label></div>` +
      `<h4>Brand tiers</h4><div class="ch-tiers">${[...brands].sort().map((b) => `<label><span>${esc(b)}</span>${sel(b)}</label>`).join('')}</div>` +
      `<div class="ch-rules-act"><button type="button" class="btn red" id="ch-save">Save rules</button><span class="ch-msg">${esc(C.msg)}</span></div></div></details>`;
  }

  function draw() {
    const main = document.getElementById('main'); if (!main) return;
    const cfg = (C.view === 'week' ? C.board && C.board.cfg : C.view === 'month' ? C.mon && C.mon.cfg : (C.board || C.mon || {}).cfg) || {};
    let h = header();
    if (C.err) h += `<p class="msg err">Could not load the challenge: ${esc(C.err)}</p>`;
    else h += C.view === 'week' ? weekView() : C.view === 'year' ? yearView() : monthView();
    h += howItWorks(cfg) + rulesPanel(cfg);
    main.innerHTML = `<div id="ch-root" class="ch-in">${h}</div>`;
    wire(main);
    animate();
  }

  function animate() {
    const arcs = document.querySelectorAll('#ch-root .ch-arc');
    const go = () => arcs.forEach((a, i) => { a.style.transitionDelay = reduce() ? '0s' : (i * 0.12) + 's'; a.setAttribute('stroke-dashoffset', a.dataset.to); });
    if (reduce()) go(); else requestAnimationFrame(() => requestAnimationFrame(go));
  }

  function wire(main) {
    main.querySelectorAll('.ch-seg button').forEach((b) => (b.onclick = () => { if (C.view === b.dataset.v) return; C.view = b.dataset.v; load(main); }));
    main.querySelectorAll('[data-nav]').forEach((b) => (b.onclick = () => {
      const n = Number(b.dataset.nav);
      if (C.view === 'week') { const nx = addDays(C.fri, 7 * n); if (nx > friOf(today())) return; C.fri = nx; }
      else if (C.view === 'year') { const nx = C.fy + n; if (nx > fyOf(today())) return; C.fy = nx; }
      else { const nx = monAdd(C.month, n); if (nx > today().slice(0, 7)) return; C.month = nx; }
      load(main);
    }));
    const pk = main.querySelector('#ch-pick'); if (pk) pk.onchange = () => { C.pick = pk.value; draw(); };
    main.querySelectorAll('.ch-board tr[data-rep]').forEach((tr) => (tr.onclick = () => { C.pick = tr.dataset.rep; draw(); const t = document.querySelector('#ch-root .ch-me'); if (t && t.scrollIntoView) t.scrollIntoView({behavior: reduce() ? 'auto' : 'smooth', block: 'start'}); }));
    const rl = main.querySelector('.ch-rules'); if (rl) rl.ontoggle = () => { C.rules = rl.open; };
    const sv = main.querySelector('#ch-save');
    if (sv) sv.onclick = async () => {
      sv.disabled = true; C.msg = 'Saving…'; main.querySelector('.ch-msg').textContent = C.msg;
      const tiers = {}; main.querySelectorAll('[data-tier]').forEach((s) => { if (s.value !== (tierOf(s.dataset.tier) || 'Small')) tiers[s.dataset.tier] = s.value; });
      const cfg = {prospects_min: Number(main.querySelector('#ch-pmin').value) || 2};
      const st = main.querySelector('#ch-start').value; if (st) cfg.start_week = st;
      const {error} = await A().sb.rpc('challenge_save_settings', {p_cfg: cfg, p_tiers: tiers});
      if (error) { C.msg = 'Not saved: ' + error.message; sv.disabled = false; main.querySelector('.ch-msg').textContent = C.msg; return; }
      C.msg = 'Saved. Points recalculated.'; C.tiers = null; C.rules = true; load(main);
    };
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent =
    '#ch-root{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}.ch-body>*{min-width:0}#ch-root .card{margin:0}.ch-load,.ch-note{color:#4A4A4A;margin:4px 2px}' +
    '.ch-head{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;justify-content:space-between;background:linear-gradient(135deg,#F9423A 0%,#DA291C 55%,#AB2328 100%);color:#fff;border:0}' +
    '.ch-head h2{margin:0;font-size:1.35rem;color:#fff}.ch-head p{margin:4px 0 0;opacity:.92;font-size:.9rem;max-width:46ch}' +
    '.ch-ctl{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.ch-seg{display:inline-flex;background:rgba(255,255,255,.16);border-radius:999px;padding:3px}' +
    '.ch-seg button{border:0;background:none;color:#fff;font:inherit;font-weight:700;padding:7px 14px;border-radius:999px;cursor:pointer}.ch-seg button.on{background:#fff;color:#AB2328}' +
    '.ch-nav{display:flex;align-items:center;gap:8px}.ch-nav b{min-width:12ch;text-align:center;white-space:nowrap}.ch-nav .btn{background:rgba(255,255,255,.16);color:#fff;border-color:transparent;padding:4px 12px;font-size:1.1rem}.ch-nav .btn[disabled]{opacity:.35}' +
    '.ch-me-top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.ch-me h3{margin:0}.ch-you{font-size:.7rem;background:#101820;color:#fff;border-radius:999px;padding:2px 8px;vertical-align:middle}' +
    '.ch-rank{text-align:right}.ch-rank b{font-size:1.9rem;color:#101820;display:block;line-height:1;letter-spacing:-.02em}.ch-rank b span{font-size:.8rem;font-weight:600;color:#4A4A4A;margin-left:3px;letter-spacing:0}.ch-rank small{color:#DA291C;font-weight:700;font-size:.8rem}' +
    '.ch-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.ch-chips.sm{margin-top:3px}.ch-chip{font-size:.68rem;background:#F0EEE9;border-radius:999px;padding:2px 8px;color:#4A4A4A}' +
    '.ch-pick{display:flex;gap:8px;align-items:center;margin:10px 0 0;font-size:.85rem;color:#4A4A4A}.ch-pick select{max-width:260px}' +
    '.ch-body{display:grid;grid-template-columns:minmax(200px,240px) 1fr;gap:28px;align-items:center;margin-top:14px}' +
    '.ch-ringwrap{position:relative;text-align:center}.ch-rings{width:100%;max-width:240px;height:auto;display:block;margin:0 auto}' +
    '.ch-arc{transition:stroke-dashoffset 1.1s cubic-bezier(.2,.8,.2,1)}.ch-rings.perfect{filter:drop-shadow(0 0 10px rgba(249,66,58,.45))}' +
        '.ch-perfect{display:inline-block;margin-top:6px;background:#101820;color:#fff;border-radius:999px;padding:4px 12px;font-weight:700;font-size:.8rem;animation:chPop .5s ease}' +
    '.ch-legs{display:grid;grid-template-columns:minmax(0,1fr);gap:0}.ch-leg{display:flex;gap:12px;align-items:center;padding:11px 2px;border-bottom:1px solid #EFEFEF}.ch-leg:last-child{border-bottom:0}' +
    '.ch-leg>i{width:10px;height:10px;border-radius:50%;flex:none}.ch-leg .t{flex:1;min-width:0;display:flex;flex-direction:column}.ch-leg .t span{font-size:.85rem;color:#4A4A4A}' +
    '.ch-leg .t small{font-size:.75rem;color:#4A4A4A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-leg .p{text-align:right}.ch-leg .p b{display:block;font-size:1.15rem}.ch-leg .p small{color:#4A4A4A;font-size:.72rem}.ch-leg .p b.pend{font-size:.78rem;color:#DA291C;text-transform:uppercase;letter-spacing:.05em}' +
    '.ch-leg.done .t b::after{content:"✓";display:inline-grid;place-items:center;width:16px;height:16px;margin-left:6px;border-radius:50%;background:#DA291C;color:#fff;font-size:.62rem;vertical-align:1px}' +
    '.ch-foot{font-size:.75rem;color:#4A4A4A;margin:12px 0 0}' +
    '.ch-yr td .ok{white-space:nowrap}' +
    '.ch-pen>i{background:transparent;border:2px solid #DA291C}.ch-pen .t b,.ch-pen .p b{color:#DA291C}.ch-t .bad{color:#DA291C}.ch-t small.bad{font-weight:700}' +
    '.ch-board h3{margin:0 0 8px}.ch-scroll{overflow-x:auto}.ch-t{width:100%;border-collapse:collapse}.ch-t th{font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;color:#4A4A4A;text-align:left;padding:6px 8px;border-bottom:1px solid #E5E5E5}' +
    '.ch-t td{padding:8px;border-bottom:1px solid #E5E5E5;vertical-align:middle}.ch-t .num{text-align:right;white-space:nowrap}.ch-t .rk{width:2.5em;text-align:center;font-weight:700}' +
    '.ch-t tr[data-rep]{cursor:pointer}.ch-t tr.me td{background:rgba(249,66,58,.08)}.ch-t tr.sel td{box-shadow:inset 0 -2px 0 #F9423A}.ch-t small{display:block;white-space:normal}.ch-t .mut{color:#4A4A4A}.ch-t .ok{color:#DA291C}' +
    '.ch-minis{display:inline-flex;gap:4px}.ch-minis i{width:30px;height:8px;border-radius:4px;background:linear-gradient(90deg,var(--c) var(--v),rgba(16,24,32,.1) var(--v))}.ch-minis i.done{box-shadow:0 0 0 1.5px var(--c)}' +
    '.ch-crown{display:flex;gap:16px;align-items:center;background:#101820;color:#fff;border:0}.ch-crown .ic{font-size:2.4rem;animation:chPop .6s ease}.ch-crown small{text-transform:uppercase;letter-spacing:.08em;opacity:.8;font-size:.72rem}' +
    '.ch-crown h3{margin:2px 0;color:#fff;font-size:1.4rem}.ch-crown p{margin:0;opacity:.85}' +
    '.ch-how summary,.ch-rules summary{cursor:pointer;font-weight:700}.ch-how-b,.ch-rules-b{font-size:.88rem;color:#101820}.ch-how-b li{margin:4px 0}.ch-t td small{margin-top:2px}' +
    '.ch-rules-row{display:flex;flex-wrap:wrap;gap:12px;margin:10px 0}.ch-rules-row label{display:flex;flex-direction:column;gap:4px;font-size:.8rem;color:#4A4A4A}.ch-rules-row input{width:12em}' +
    '.ch-tiers{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px 14px}.ch-tiers label{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:.82rem;border-bottom:1px solid #E5E5E5;padding:4px 0}' +
    '.ch-rules-act{display:flex;gap:12px;align-items:center;margin-top:12px}.ch-msg{font-size:.85rem;color:#4A4A4A}' +
    '.ch-in>*{animation:chIn .45s cubic-bezier(.2,.8,.2,1) both}.ch-in>*:nth-child(2){animation-delay:.06s}.ch-in>*:nth-child(3){animation-delay:.12s}.ch-in>*:nth-child(4){animation-delay:.18s}' +
    '@keyframes chIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@keyframes chPop{0%{transform:scale(.6);opacity:0}70%{transform:scale(1.08)}100%{transform:scale(1);opacity:1}}' +
    '@media (prefers-reduced-motion:reduce){.ch-arc{transition:none}.ch-in>*,.ch-crown .ic,.ch-perfect{animation:none}}' +
    '@media (max-width:760px){.ch-body{grid-template-columns:1fr}.ch-rings{max-width:210px}.ch-body{gap:16px}.ch-head{padding:14px}.ch-ctl{width:100%;justify-content:space-between}.ch-t .sec{display:none}.ch-pick select{flex:1;max-width:none}.ch-t td,.ch-t th{padding:6px 4px}.ch-t .num{white-space:normal}.ch-t th{font-size:.62rem;letter-spacing:.02em}.ch-t td small{font-size:.7rem}.ch-mo .ch-chips{display:none}.ch-mo td{font-size:.85rem}.ch-seg{display:flex;width:100%}.ch-seg button{flex:1;padding:7px 4px;font-size:.78rem;white-space:nowrap}.ch-nav{width:100%;justify-content:space-between}}';
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      injectTab();
      const {S} = A();
      if (C.open && S.tab === 'challenge' && !S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('ch-root')) { mark(); if (C.board || C.mon || C.yr) draw(); else load(main); } }
    }, 50);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCChallenge = {open: openTab};
})();
