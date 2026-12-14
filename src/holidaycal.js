/* Twincare Sales Dashboard: extra public holidays as a tap-to-select calendar (Data & extract tab, admins only).
   Replaces the typed YYYY-MM-DD box inside the "Extra public holidays" card that month.js builds (card id "xhol").
   - one month at a time, Monday first; tap a day to add or remove it, arrows move between months;
   - weekends and the built-in SA public holidays (window.TCPlan2.holidays) are shown and cannot be picked;
   - picked days are listed under the calendar with a remove button each; one Save button;
   - before saving, any visits already booked on a newly added day are listed (rpc visits_on_dates, admin only,
     all brands and reps) with "Save anyway" or "Cancel"; saving never moves or deletes a visit;
   - saves to the same setting as before (settings.extra_holidays, dates joined by commas), so every working-day
     figure, the call cycle and the daily email pick it up exactly as they did. */
(function () {
  'use strict';
  const A = () => window.TCApp, P = () => window.TCPlan2;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const fmt = (k) => new Date(k + 'T00:00:00').toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});
  const C = {saved: null, picked: new Set(), y: null, m: null, warn: null, busy: false};

  const css = `
#xhol .xc{max-width:26rem;margin:.75rem 0 .5rem}
#xhol .xc-head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.5rem}
#xhol .xc-head b{font-size:1rem;letter-spacing:.02em}
#xhol .xc-nav{min-width:2.75rem;min-height:2.5rem;font-size:1.25rem;line-height:1;padding:0}
#xhol .xc-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}
#xhol .xc-dow{font-size:.72rem;color:var(--muted,#4A4A4A);text-align:center;padding:.2rem 0}
#xhol .xc-d{min-height:2.6rem;border:1px solid var(--line,#E5E5E5);background:#fff;color:#000;border-radius:2px;
  font:inherit;font-size:.95rem;cursor:pointer;padding:0;transition:background-color .12s ease,color .12s ease}
@media (hover:hover){#xhol .xc-d:not([disabled]):not(.on):hover{background:var(--tint,rgba(249,66,58,.08));border-color:var(--red,#F9423A)}}
#xhol .xc-d:focus-visible{outline:2px solid #000;outline-offset:1px}
#xhol .xc-d.on{background:var(--red-485,#DA291C);border-color:var(--red-485,#DA291C);color:#fff;font-weight:700}
#xhol .xc-d.new{box-shadow:inset 0 0 0 2px #fff}
#xhol .xc-d.we{background:transparent;color:#9a9a9a;border-color:transparent;cursor:default}
#xhol .xc-d.ph{background:repeating-linear-gradient(135deg,#f4f4f4 0 4px,#e9e9e9 4px 8px);color:#6b6b6b;cursor:default}
#xhol .xc-d.today:not(.on){border-color:#000}
#xhol .xc-key{display:flex;flex-wrap:wrap;gap:.35rem 1rem;margin-top:.5rem;font-size:.78rem;color:var(--muted,#4A4A4A)}
#xhol .xc-key i{display:inline-block;width:.85rem;height:.85rem;vertical-align:-2px;margin-right:.35rem;border:1px solid var(--line,#E5E5E5)}
#xhol .xc-key .k-x{background:var(--red-485,#DA291C);border-color:var(--red-485,#DA291C)}
#xhol .xc-key .k-ph{background:repeating-linear-gradient(135deg,#f4f4f4 0 3px,#e2e2e2 3px 6px)}
#xhol .xc-list{display:flex;flex-wrap:wrap;gap:.4rem;margin:.6rem 0}
#xhol .xc-chip{display:inline-flex;align-items:center;border:1px solid var(--line,#E5E5E5);background:#fff;border-radius:2px}
#xhol .xc-chip .go{border:0;background:none;font:inherit;font-size:.85rem;padding:.35rem .2rem .35rem .55rem;cursor:pointer;color:#000}
#xhol .xc-chip .rm{border:0;background:none;font:inherit;font-size:1.05rem;line-height:1;padding:.3rem .55rem;cursor:pointer;color:var(--red-7621,#AB2328)}
#xhol .xc-chip.new{border-color:var(--red,#F9423A)}
#xhol .xc-chip .go:focus-visible,#xhol .xc-chip .rm:focus-visible{outline:2px solid #000;outline-offset:-2px}
#xhol .xc-tools{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
#xhol .xc-warn{margin-top:.75rem;border-left:4px solid var(--red,#F9423A);background:#fff;padding:.75rem .9rem}
#xhol .xc-warn .scroll{max-height:18rem;overflow:auto;margin:.5rem 0}
#xhol .xc-warn td.l,#xhol .xc-warn th.l{text-align:left}
@media (max-width:420px){#xhol .xc-d{min-height:2.75rem;font-size:.9rem}#xhol .xc-dow{font-size:.66rem}}
@media (prefers-reduced-motion:reduce){#xhol .xc-d{transition:none}}`;
  function addStyle() {
    if (document.getElementById('xc-style')) return;
    const s = document.createElement('style'); s.id = 'xc-style'; s.textContent = css; document.head.appendChild(s);
  }

  const savedList = () => [...P().extraHolidays()].sort();
  const dirty = () => [...C.picked].sort().join(',') !== C.saved;

  function cells() {
    const {y, m} = C, p = P(), hol = p.holidays(y), last = new Date(y, m, 0).getDate();
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, now = new Date(), today = iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
    const saved = new Set((C.saved || '').split(',').filter(Boolean));
    let h = DOW.map((d) => `<div class="xc-dow" aria-hidden="true">${d}</div>`).join('');
    for (let i = 0; i < lead; i++) h += '<span></span>';
    for (let d = 1; d <= last; d++) {
      const k = iso(y, m, d), dw = new Date(y, m - 1, d).getDay(), on = C.picked.has(k);
      const we = dw === 0 || dw === 6, ph = hol.has(k);
      const why = we ? 'Weekend' : ph ? 'Public holiday (built in)' : on ? 'Extra holiday: tap to remove' : 'Tap to add as an extra holiday';
      const cls = ['xc-d', on ? 'on' : '', on && !saved.has(k) ? 'new' : '', !on && we ? 'we' : '', !on && ph ? 'ph' : '', k === today ? 'today' : ''].filter(Boolean).join(' ');
      h += `<button type="button" class="${cls}" data-d="${k}" ${!on && (we || ph) ? 'disabled' : ''} aria-pressed="${on}" title="${why}" aria-label="${fmt(k)}, ${why}">${d}</button>`;
    }
    return h;
  }

  function chips() {
    const {esc} = A(), saved = new Set((C.saved || '').split(',').filter(Boolean)), list = [...C.picked].sort();
    if (!list.length) return '<p class="note" style="margin:0">No extra holidays added. Tap a day on the calendar to add one.</p>';
    return list.map((k) => `<span class="xc-chip${saved.has(k) ? '' : ' new'}"><button type="button" class="go" data-go="${k}" title="Show this month">${esc(fmt(k))}${saved.has(k) ? '' : ' (new)'}</button><button type="button" class="rm" data-rm="${k}" aria-label="Remove ${esc(fmt(k))}">×</button></span>`).join('');
  }

  function warnHtml() {
    if (!C.warn) return '';
    const {esc, cnt} = A(), rows = C.warn.rows, days = C.warn.added;
    const people = new Map(); for (const r of rows) people.set(r.booked_for, (people.get(r.booked_for) || 0) + 1);
    const open = rows.filter((r) => !r.visited).length;
    return `<div class="xc-warn" role="alert"><b>${cnt(rows.length)} visit${rows.length === 1 ? ' is' : 's are'} already booked on ${days.length === 1 ? 'this new holiday' : 'these new holidays'}</b>
      <p class="note" style="margin:.35rem 0 0">${days.map((k) => esc(fmt(k))).join(', ')}: ${cnt(open)} still to happen, booked for ${cnt(people.size)} ${people.size === 1 ? 'person' : 'people'}. Saving does not move or delete them. Each one needs to be moved on the Call cycle (with a reason).</p>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Client</th><th class="l">Brand</th><th class="l">Booked for</th><th class="l">Status</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="l">${esc(fmt(r.visit_date))}</td><td class="l">${esc(r.client || r.account)} <span class="mini">${esc(r.account)}</span></td><td class="l">${esc(r.brand || '')}</td><td class="l">${esc(r.booked_for || '')}</td><td class="l">${r.visited ? 'Done' : 'Booked'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="xc-tools"><button type="button" class="btn red" id="xc-anyway">Save anyway</button><button type="button" class="btn ghost" id="xc-cancel">Cancel</button></div></div>`;
  }

  function draw(box) {
    const d = dirty();
    box.innerHTML = `<h2>Extra public holidays</h2>
      <p class="note">Regular SA public holidays are built in (Public Holidays Act; a Sunday holiday moves to Monday; Easter worked out each year). Tap a day to add a once-off holiday the government declares, such as an election day, and tap it again to remove it, then save. Time gone, forecasts, My month, the scorecard and the call cycle use them straight away.</p>
      <div class="xc">
        <div class="xc-head"><button type="button" class="btn ghost xc-nav" data-nav="-1" aria-label="Previous month">‹</button>
          <b aria-live="polite">${MONTHS[C.m - 1]} ${C.y}</b>
          <button type="button" class="btn ghost xc-nav" data-nav="1" aria-label="Next month">›</button></div>
        <div class="xc-grid">${cells()}</div>
        <div class="xc-key"><span><i class="k-x"></i>Extra holiday</span><span><i class="k-ph"></i>Public holiday (built in)</span><span><i></i>Working day</span></div>
      </div>
      <div class="xc-list">${chips()}</div>
      <div class="xc-tools"><button type="button" class="btn red" id="xc-save" ${d && !C.busy && !C.warn ? '' : 'disabled'}>Save holidays</button>
        ${d && !C.warn ? '<button type="button" class="btn ghost" id="xc-undo">Undo changes</button><span class="mini">Not saved yet</span>' : ''}</div>
      <div class="msg" id="xhol-msg"></div>${warnHtml()}`;
  }

  function say(box, t, err) { const m = box.querySelector('#xhol-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } }

  async function write(box) {
    const {sb} = A(), value = [...C.picked].sort().join(',');
    C.busy = true; C.warn = null; draw(box); say(box, 'Saving…');
    const {error} = await sb.from('settings').upsert({key: 'extra_holidays', value});
    C.busy = false;
    if (error) { draw(box); say(box, 'Not saved: ' + error.message, true); return; }
    C.saved = null; // picked up again from the reloaded settings
    await A().reload(); A().render();
  }

  async function save(box) {
    const old = new Set((C.saved || '').split(',').filter(Boolean)), added = [...C.picked].filter((k) => !old.has(k)).sort();
    if (!added.length) return write(box);
    C.busy = true; draw(box); say(box, 'Checking for visits already booked on the new days…');
    const {data, error} = await A().sb.rpc('visits_on_dates', {p_dates: added});
    C.busy = false;
    if (error) { draw(box); say(box, 'Could not check booked visits, so nothing was saved: ' + error.message, true); return; }
    if (data && data.length) { C.warn = {rows: data, added}; draw(box); const w = box.querySelector('.xc-warn'); if (w) w.scrollIntoView({block: 'nearest', behavior: 'smooth'}); return; }
    return write(box);
  }

  function bind(box) {
    box.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t || !box.contains(t) || C.busy) return;
      if (t.dataset.d) { const k = t.dataset.d; C.picked.has(k) ? C.picked.delete(k) : C.picked.add(k); C.warn = null; draw(box); const b = box.querySelector(`[data-d="${k}"]`); if (b) b.focus(); return; }
      if (t.dataset.nav) { let m = C.m + Number(t.dataset.nav), y = C.y; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } C.y = y; C.m = m; draw(box); const b = box.querySelector(`[data-nav="${t.dataset.nav}"]`); if (b) b.focus(); return; }
      if (t.dataset.go) { C.y = Number(t.dataset.go.slice(0, 4)); C.m = Number(t.dataset.go.slice(5, 7)); draw(box); return; }
      if (t.dataset.rm) { C.picked.delete(t.dataset.rm); C.warn = null; draw(box); return; }
      if (t.id === 'xc-undo') { C.picked = new Set((C.saved || '').split(',').filter(Boolean)); C.warn = null; draw(box); return; }
      if (t.id === 'xc-save') { save(box); return; }
      if (t.id === 'xc-anyway') { write(box); return; }
      if (t.id === 'xc-cancel') { C.warn = null; draw(box); }
    });
  }

  function enhance() {
    const box = document.getElementById('xhol');
    if (!box || box.dataset.cal || !window.TCApp || !P()) return;
    const {S} = A(); if (!S.me || S.me.role !== 'admin') return;
    box.dataset.cal = '1';
    addStyle();
    const saved = savedList().join(',');
    if (C.saved !== saved) { C.saved = saved; C.picked = new Set(saved.split(',').filter(Boolean)); C.warn = null; }
    if (C.y == null) { const t = new Date(); C.y = t.getFullYear(); C.m = t.getMonth() + 1; }
    draw(box); bind(box);
  }

  let tick;
  new MutationObserver(() => { if (tick) return; tick = setTimeout(() => { tick = null; enhance(); }, 60); })
    .observe(document.getElementById('app'), {childList: true, subtree: true});
  enhance();
})();
