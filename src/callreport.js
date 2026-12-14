/* Twincare Sales Dashboard: call reports on visits.
   Clicking a visit (Call cycle, Planning, My month, client dashboard) opens a call report instead of a bare tick:
   - tasks done in the call: Placed order, Sold promotion, Sold line extensions, Booked education, Completed education
   - call notes (saved on the client as a Note) and a follow-up plan (saved as a Follow-up note), for the visit's brand
   - a "Book next appointment" button that books the next visit straight onto the Call cycle (any working day after today,
     including later months), marked as a follow-up of this call (allowed even when the month's plan is locked)
   - a "Place order" link that opens the CyberSales ordering site in a new tab
   - the follow-up plan also shows on the Follow-up page (with a link to it from the report)
   "Quick tick" still marks a visit as visited without a report. Everything saves through the database function
   save_call_report, which re-checks access. Also: task icons on visit chips, a Call outcomes card on the Call cycle tab
   and a "Call reports" sheet in Export to Excel. Uses window.TCApp, TCVisits, TCPlan. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const TASKS = [['Placed order', '🛒'], ['Sold promotion', '🏷️'], ['Sold line extensions', '➕'], ['Booked education', '📅'], ['Completed education', '🎓']];
  const ICON = Object.fromEntries(TASKS);
  const ORDER_URL = 'http://cybersales.twincare.co.za/index.aspx'; // CyberSales ordering site (opens in a new tab)
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const dOf = (s) => new Date(s + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}); };
  const repName = (v) => String(v.planned_name || v.planned_by || '').split(' · ')[0];
  const cache = new Map(); // visit id -> report fields, for chip icons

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

  // ---------- toast ----------
  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 4500);
  }

  // ---------- refresh whatever view is open ----------
  function refresh() {
    const {S} = A();
    if (S.tab === 'cycle' && window.TCVisits && document.getElementById('main')) return window.TCVisits.renderCycle(document.getElementById('main'));
    if (S.client) S.cdata = null;
    A().render();
  }

  // ---------- the call report ----------
  async function openReport(id) {
    const {S, sb, esc, ymLabel} = A();
    const {data: v, error} = await sb.from('client_visits').select('*').eq('id', id).maybeSingle();
    if (error || !v) { toast('Could not open this visit' + (error ? ': ' + error.message : '.'), true); return; }
    const {data: kids} = await sb.from('client_visits').select('id,visit_date').eq('followup_of', id);
    const follow = (kids || [])[0] || null;
    const client = (S.rows.find((r) => r.account === v.account) || {}).client || v.account;
    const canEdit = v.planned_by === S.me.email || S.me.role !== 'rep';
    const future = v.visit_date > today();
    const ov = document.createElement('div');
    ov.className = 'cr-ov';
    const head = `<div class="cr-h"><h3 id="cr-t">Call report</h3><p class="cr-sub"><b>${esc(client)}</b> · ${esc(v.brand || '')} · ${esc(short(v.visit_date))}${v.original_date ? ` (moved from ${esc(short(v.original_date))})` : ''}${v.followup_of ? ' · follow-up visit' : ''}</p></div>
      <a class="cr-order" href="${ORDER_URL}" target="_blank" rel="noopener noreferrer">🛒 Place order <span>opens CyberSales in a new tab${future || !canEdit ? '' : '; tick “Placed order” below once done'}</span></a>`;
    if (future || !canEdit) {
      ov.innerHTML = `<div class="cr-box" role="dialog" aria-modal="true" aria-labelledby="cr-t">${head}
        <p class="cr-info">${future ? `This visit is on ${esc(short(v.visit_date))}. It can be completed from that day; use ↻ on the visit to change the date.` : `Only ${esc(repName(v))} (who planned it) or a manager can complete this visit.`}</p>
        ${v.visited ? reportView(v, follow) : ''}
        <div class="cr-act"><button type="button" class="btn" data-cr="close">Close</button></div></div>`;
    } else {
      const tom = new Date(); tom.setDate(tom.getDate() + 1);
      ov.innerHTML = `<div class="cr-box" role="dialog" aria-modal="true" aria-labelledby="cr-t">${head}
        <p class="cr-state ${v.visited ? 'on' : ''}">${v.visited ? `✓ Visited${v.visited_by ? ` · ticked by ${esc(v.visited_by)}` : ''}${v.visited_at ? ' · ' + esc(stamp(v.visited_at)) : ''}` : 'Not ticked yet. Saving the report marks the visit as visited.'}</p>
        <fieldset class="cr-tasks"><legend>Done in this call</legend>
          ${TASKS.map(([t, ic]) => `<label><input type="checkbox" value="${esc(t)}" ${(v.tasks || []).includes(t) ? 'checked' : ''}><span>${ic} ${esc(t)}</span></label>`).join('')}
        </fieldset>
        <label class="cr-f">Call notes <span>saved on the client's notes for ${esc(v.brand || 'this brand')}</span>
          <textarea id="cr-note" rows="3" maxlength="4000" placeholder="What happened in the call">${esc(v.call_note || '')}</textarea></label>
        <label class="cr-f">Follow-up plan <span>saved as a Follow-up note on the client and shown on the Follow-up page</span>
          <textarea id="cr-plan" rows="2" maxlength="4000" placeholder="What to follow up on next time">${esc(v.follow_up || '')}</textarea></label>
        ${v.follow_up ? `<p class="cr-link"><button type="button" class="lnk" data-cr="fu-page">Open the Follow-up page for ${esc(ymLabel(v.month))} →</button></p>` : ''}
        <div class="cr-f cr-next" id="cr-next">Next appointment ${follow ? `<p class="cr-info">Booked for <b>${esc(short(follow.visit_date))}</b> on the Call cycle. Change or remove it there.</p>`
          : `<span>books the next visit for this client on the Call cycle: any working day after today, including next months</span>
          <button type="button" class="btn ghost cr-bk" data-cr="book-open">📅 Book next appointment</button>
          <span class="cr-bkrow" hidden><input type="date" id="cr-date" min="${iso(tom)}" aria-label="Next appointment date"><button type="button" class="btn" data-cr="book">Book</button></span><small id="cr-dmsg"></small>`}</div>
        <p class="cr-err" id="cr-err" aria-live="polite"></p>
        <div class="cr-act">
          ${v.visited ? '<button type="button" class="btn ghost" data-cr="untick">Untick visit</button>' : '<button type="button" class="btn ghost" data-cr="quick">Quick tick only</button>'}
          <span class="sp"></span><button type="button" class="btn ghost" data-cr="close">Cancel</button>
          <button type="button" class="btn red" data-cr="save">${v.visited ? 'Save changes' : 'Save and mark visited'}</button></div></div>`;
    }
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    const first = ov.querySelector('.cr-tasks input, [data-cr="close"]'); if (first) first.focus();
    const err = (t) => { const el = ov.querySelector('#cr-err'); if (el) el.textContent = t; };
    const date = ov.querySelector('#cr-date');
    if (date) date.onchange = () => {
      const s = date.value, why = s && window.TCVisits ? window.TCVisits.blocked(s) : null, m = ov.querySelector('#cr-dmsg');
      m.textContent = why ? `${why}: choose a working day.` : s ? `Click Book to add ${short(s)} to the Call cycle.` : '';
      m.className = why ? 'bad' : '';
    };
    const run = async (btn, visited, fields) => {
      btn.disabled = true; err('');
      const {data, error: e2} = await A().sb.rpc('save_call_report', {p_visit: id, p_visited: visited, p_tasks: fields.tasks, p_note: fields.note, p_follow_up: fields.plan, p_follow_date: fields.date || null});
      if (e2) { btn.disabled = false; err('Not saved: ' + e2.message); return; }
      cache.delete(id); close();
      const n = (fields.tasks || []).length;
      toast(!visited ? `Unticked ${short(v.visit_date)}.` : `Saved: ${client} visited${n ? ` · ${n} task${n === 1 ? '' : 's'}` : ''}${data && data.followup_visit ? ` · next appointment booked ${short(fields.date)}` : ''}.`);
      refresh();
    };
    // book the next appointment straight away (no need to save the report first)
    const book = async (btn) => {
      const d = date ? date.value : '';
      if (!d) return err('Pick a date for the next appointment.');
      const why = window.TCVisits ? window.TCVisits.blocked(d) : null;
      if (why) return err(`${why}: choose a working day for the next appointment.`);
      if (d <= today()) return err('Choose a date after today for the next appointment.');
      btn.disabled = true; err('');
      const {error: e3} = await A().sb.rpc('book_next_visit', {p_visit: id, p_date: d});
      if (e3) { btn.disabled = false; err('Not booked: ' + e3.message); return; }
      date.value = '';
      const box = ov.querySelector('#cr-next');
      if (box) box.innerHTML = `Next appointment <p class="cr-info cr-ok">✓ Booked for <b>${esc(short(d))}</b> on the Call cycle. Change or remove it there.</p>`;
      toast(`Next appointment booked: ${client}, ${short(d)}.`);
      refresh();
    };
    const goFollowUp = () => {
      close();
      if (S.f.brand && v.brand && S.f.brand !== v.brand) S.f.brand = v.brand;
      S.client = null; S.cdata = null; S.fmonth = v.month; S.fstatus = ''; S.tab = 'followup';
      A().render(); window.scrollTo(0, 0);
    };
    ov.querySelectorAll('[data-cr]').forEach((b) => b.onclick = () => {
      const k = b.dataset.cr;
      if (k === 'close') return close();
      if (k === 'fu-page') return goFollowUp();
      if (k === 'book-open') {
        const row = ov.querySelector('.cr-bkrow'); if (row) row.hidden = false; b.hidden = true;
        if (date) { date.focus(); try { if (date.showPicker) date.showPicker(); } catch (e) { /* picker opens on tap instead */ } }
        return;
      }
      if (k === 'book') return book(b);
      if (k === 'untick') return run(b, false, {});
      if (k === 'quick') return run(b, true, {tasks: v.tasks || [], note: v.call_note, plan: v.follow_up});
      const tasks = [...ov.querySelectorAll('.cr-tasks input:checked')].map((i) => i.value);
      const d = date ? date.value : '';
      if (d && window.TCVisits && window.TCVisits.blocked(d)) return err(`${window.TCVisits.blocked(d)}: choose a working day for the next appointment.`);
      if (d && d <= today()) return err('Choose a date after today for the next appointment.');
      run(b, true, {tasks, note: ov.querySelector('#cr-note').value, plan: ov.querySelector('#cr-plan').value, date: d});
    });
  }
  function reportView(v, follow) {
    const {esc} = A();
    const t = (v.tasks || []).map((x) => `${ICON[x] || ''} ${esc(x)}`).join(' · ');
    return `<div class="cr-view">${t ? `<p><b>Done:</b> ${t}</p>` : ''}${v.call_note ? `<p><b>Notes:</b> ${esc(v.call_note)}</p>` : ''}${v.follow_up ? `<p><b>Follow-up:</b> ${esc(v.follow_up)} <button type="button" class="lnk" data-cr="fu-page">See the Follow-up page →</button></p>` : ''}${follow ? `<p><b>Next appointment:</b> ${esc(short(follow.visit_date))}</p>` : ''}${!t && !v.call_note && !v.follow_up ? '<p>Ticked without a call report.</p>' : ''}</div>`;
  }

  // clicking a visit chip opens the call report (capture phase, ahead of the chip's own tick handler)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.vchip .vtick[data-vid]');
    if (!b || !window.TCApp || !A().S.me) return;
    e.preventDefault(); e.stopPropagation();
    openReport(Number(b.dataset.vid)).catch((err) => toast('Could not open the call report: ' + err.message, true));
  }, true);

  // ---------- task icons on visit chips ----------
  let pendIds = new Set(), iconTick;
  function markChips() {
    const btns = document.querySelectorAll('.vchip .vtick[data-vid]:not([data-cri])');
    if (!btns.length) return;
    for (const b of btns) { b.dataset.cri = '1'; const id = Number(b.dataset.vid); if (cache.has(id)) paintChip(b, cache.get(id)); else pendIds.add(id); }
    if (!pendIds.size) return;
    clearTimeout(iconTick);
    iconTick = setTimeout(async () => {
      const ids = [...pendIds]; pendIds = new Set();
      for (let i = 0; i < ids.length; i += 200) {
        const {data} = await A().sb.from('client_visits').select('id,tasks,call_note,follow_up,followup_of').in('id', ids.slice(i, i + 200));
        for (const r of data || []) cache.set(r.id, r);
      }
      document.querySelectorAll('.vchip .vtick[data-vid]').forEach((b) => { const r = cache.get(Number(b.dataset.vid)); if (r && !b.parentNode.querySelector('.cr-ic')) paintChip(b, r); });
    }, 120);
  }
  function paintChip(b, r) {
    if (b.parentNode.querySelector('.cr-ic')) return;
    const ic = (r.tasks || []).map((t) => ICON[t] || '').join('') + (r.call_note || r.follow_up ? '📝' : '') + (r.followup_of ? '↪' : '');
    if (!ic) return;
    const s = document.createElement('span'); s.className = 'cr-ic';
    s.title = [(r.tasks || []).join(', '), r.call_note ? 'Call notes' : '', r.follow_up ? 'Follow-up plan' : '', r.followup_of ? 'Follow-up visit' : ''].filter(Boolean).join(' · ');
    s.textContent = ic; b.after(s);
  }

  // ---------- Call cycle: call outcomes for the month ----------
  async function outcomes() {
    const {S, esc, cnt, ymLabel} = A();
    if (S.tab !== 'cycle') return;
    const ccm = document.getElementById('ccm'), kp = document.querySelector('#main .kpis');
    if (!ccm || !kp) return;
    const month = ccm.value, ccp = document.getElementById('ccp'), person = S.me.role === 'rep' ? '' : (ccp ? ccp.value : '');
    const sig = [month, person, S.f.brand || ''].join('|'), old = document.getElementById('cr-out');
    if (old && old.dataset.sig === sig) return;
    if (old) old.remove();
    const card = document.createElement('section'); card.className = 'card'; card.id = 'cr-out'; card.dataset.sig = sig;
    card.innerHTML = '<h2>Call outcomes</h2><div class="tc-loading">Loading call reports…</div>';
    kp.after(card);
    let vs;
    try { vs = await pageAll(() => A().sb.from('client_visits').select('*').eq('month', month).order('visit_date').order('id')); }
    catch (e) { card.innerHTML = `<h2>Call outcomes</h2><p class="msg err">${esc(e.message)}</p>`; return; }
    if (!document.body.contains(card)) return;
    const names = new Set(S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!person || r.rep === person)).map((r) => r.account));
    vs = vs.filter((v) => names.has(v.account) && (!S.f.brand || v.brand === S.f.brand));
    const t = today(), by = new Map();
    const blank = (who) => ({who, due: 0, done: 0, rep: 0, fu: 0, ...Object.fromEntries(TASKS.map(([k]) => [k, 0]))});
    const tot = blank('Total');
    for (const v of vs) {
      const who = repName(v), x = by.get(who) || blank(who); by.set(who, x);
      for (const y of [x, tot]) {
        if (v.visit_date <= t) y.due++;
        if (v.visited) { y.done++; if ((v.tasks || []).length || v.call_note || v.follow_up) y.rep++; for (const k of v.tasks || []) if (k in y) y[k]++; }
        if (v.followup_of) y.fu++;
      }
    }
    const rows = [...by.values()].sort((a, b) => a.who.localeCompare(b.who));
    const pc = (a, b) => (b ? Math.round(a / b * 100) + '%' : '–');
    const tr = (x, cls = '') => `<tr class="${cls}"><td class="l">${esc(x.who)}</td><td>${x.due}</td><td>${x.done}</td><td class="sec">${pc(x.rep, x.done)}</td>${TASKS.map(([k]) => `<td>${x[k]}${k === 'Placed order' ? `<div class="mini">${pc(x[k], x.done)}</div>` : ''}</td>`).join('')}<td class="sec">${x.fu}</td></tr>`;
    card.innerHTML = `<h2>Call outcomes – ${esc(ymLabel(month))}</h2>
      <p class="note">From the call reports on visits${S.f.brand ? ' for ' + esc(S.f.brand) : ''}. <b>Due</b> = visits dated today or earlier; <b>With report</b> = visited calls with tasks, notes or a follow-up recorded; the order % is orders ÷ visited calls. Click any visit to open its call report.</p>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Rep</th><th>Due</th><th>Visited</th><th class="sec">With report</th>${TASKS.map(([k, ic]) => `<th title="${esc(k)}">${ic} ${esc(k)}</th>`).join('')}<th class="sec">Follow-up visits</th></tr></thead><tbody>
      ${rows.map((x) => tr(x)).join('') || `<tr><td class="l" colspan="${TASKS.length + 5}">No visits for this selection.</td></tr>`}
      ${rows.length > 1 ? tr(tot, 'tot') : ''}</tbody></table></div>`;
  }

  // ---------- Export to Excel: a "Call reports" sheet for the planning month ----------
  const P = window.TCPlan;
  if (P && P.exportSheets) {
    const orig = P.exportSheets;
    P.exportSheets = async function (X, wb, rows, f, h) {
      const res = await orig.call(this, X, wb, rows, f, h);
      try {
        const {ymLabel} = A();
        const accs = new Set(rows.map((r) => r.account)), name = new Map(rows.map((r) => [r.account, r.client]));
        const all = await pageAll(() => A().sb.from('client_visits').select('*').eq('month', f.month).order('visit_date').order('account'));
        const fuDate = new Map(); for (const v of all) if (v.followup_of) fuDate.set(v.followup_of, v.visit_date);
        const vis = all.filter((v) => v.visited && accs.has(v.account) && (!f.brand || v.brand === f.brand));
        const cols = [['Date', 'text', (v) => v.visit_date, null, 12], ['Client', 'text', (v) => name.get(v.account) || '', null, 34], ['Account', 'text', (v) => v.account, null, 11],
          ['Brand', 'text', (v) => v.brand || '', null, 14], ['Rep', 'text', (v) => repName(v), null, 22],
          ...TASKS.map(([k]) => [k, 'text', (v) => ((v.tasks || []).includes(k) ? 'Yes' : ''), null, 11]),
          ['Call notes', 'text', (v) => v.call_note || '', null, 50], ['Follow-up plan', 'text', (v) => v.follow_up || '', null, 40],
          ['Follow-up visit', 'text', (v) => fuDate.get(v.id) || '', null, 13], ['Follow-up of', 'text', (v) => (v.followup_of ? 'Yes' : ''), null, 10],
          ['Ticked by', 'text', (v) => v.visited_by || '', null, 24], ['Report saved', 'text', (v) => (v.reported_at ? new Date(v.reported_at).toLocaleString('en-ZA') : ''), null, 18]];
        const sub = `${ymLabel(f.month)} · ${f.brand || 'all my brands'}${f.rep ? ' · ' + f.rep : ''} · visited calls with what was done, notes and follow-ups`;
        X.utils.book_append_sheet(wb, h.sheetOf(`Call reports – ${ymLabel(f.month)}`, sub, cols, vis, null), 'Call reports');
      } catch (e) { /* the rest of the workbook still downloads */ }
      return res;
    };
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.cr-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9998;padding:12px}' +
    '.cr-box{background:#fff;color:#111;border-radius:6px;border-top:4px solid var(--red,#F9423A);width:100%;max-width:520px;max-height:92vh;overflow:auto;padding:16px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.3)}' +
    '.cr-h h3{margin:0;font-size:1.05rem;text-transform:uppercase;letter-spacing:.04em}.cr-sub{margin:.2rem 0 .6rem;font-size:.85rem;color:#4A4A4A}' +
    '.cr-state{font-size:.8rem;margin:0 0 .6rem;padding:.35rem .6rem;background:#f4f4f4;border-radius:3px}.cr-state.on{background:#e7f4ea;color:#1f5c2e;font-weight:700}' +
    '.cr-tasks{border:1px solid #ddd;border-radius:4px;margin:0 0 .7rem;padding:.4rem .7rem .55rem}.cr-tasks legend{font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;padding:0 .3rem}' +
    '.cr-tasks label{display:flex;align-items:center;gap:.55rem;padding:.4rem 0;font-size:.92rem;cursor:pointer;min-height:36px}.cr-tasks input{width:20px;height:20px;accent-color:#F9423A}' +
    '.cr-f{display:flex;flex-direction:column;gap:.25rem;font-size:.8rem;font-weight:700;margin:0 0 .65rem}.cr-f span{font-weight:400;color:#666}.cr-f textarea,.cr-f input{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem;border:1px solid #999;border-radius:3px}' +
    '.cr-f small{font-weight:400;color:#1f5c2e}.cr-f small.bad{color:#a1150e}.cr-info{font-size:.85rem;font-weight:400;margin:.2rem 0 .6rem}.cr-err{color:#a1150e;font-size:.85rem;min-height:1em;margin:.2rem 0}' +
    '.cr-act{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-top:.4rem}.cr-act .sp{flex:1}.cr-view p{font-size:.85rem;margin:.3rem 0}' +
    '.cr-order{display:flex;align-items:center;flex-wrap:wrap;gap:.2rem .6rem;margin:0 0 .7rem;padding:.55rem .75rem;min-height:44px;background:#000;color:#fff;border-radius:4px;text-decoration:none;font-weight:700;font-size:.92rem}' +
    '.cr-order span{font-weight:400;font-size:.75rem;color:#ddd}.cr-order:hover,.cr-order:focus-visible{background:#F9423A;color:#fff}.cr-order:hover span,.cr-order:focus-visible span{color:#fff}' +
    '.cr-next .cr-bk{align-self:flex-start;min-height:40px}.cr-bkrow:not([hidden]){display:flex;gap:.5rem;align-items:stretch}.cr-bkrow input{flex:1;min-width:0}.cr-ok{color:#1f5c2e}' +
    '.cr-box [hidden]{display:none!important}.cr-link{margin:-.35rem 0 .65rem;font-size:.8rem}.cr-box .lnk{background:none;border:0;padding:0;color:#F9423A;font:inherit;font-weight:700;cursor:pointer;text-decoration:underline}' +
    '.cr-ic{display:inline-flex;align-items:center;padding:0 .3rem;font-size:.75rem;border-left:1px solid #ddd;white-space:nowrap;cursor:default}' +
    '#cr-toast{position:fixed;left:50%;bottom:18px;transform:translate(-50%,20px);background:#000;color:#fff;padding:.6rem 1rem;border-radius:4px;font-size:.85rem;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;z-index:9999;max-width:90vw}' +
    '#cr-toast.show{opacity:1;transform:translate(-50%,0)}#cr-toast.err{background:#a1150e}' +
    '@media (max-width:600px){.cr-box{max-height:96vh;padding:14px}.cr-act .btn{flex:1}.cr-act .sp{display:none}}@media (prefers-reduced-motion:reduce){#cr-toast{transition:none}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; markChips(); outcomes(); }, 60);
  }).observe(document.body, {childList: true, subtree: true});
})();
