/* Twincare Sales Dashboard: Day with rep + Curbside management (Dec 2026).
   - Focus doors gets "👥 Day with rep": pick a date and a rep on the planner's brands; all of that rep's visits that day
     (every brand, prospects too) are copied onto the planner's call cycle (database: copy_rep_day). Copies follow the rep:
     moved with the rep's visit, removed when the rep cancels (unless already scored); the rep's order ticks carry over.
   - A copied visit opens Curbside management instead of the call report: 📍 check in (checkin.js mounts on this screen the
     same way it does on the call report), then score the rep 1–5 or N/A on 10 areas with an optional comment each, an
     overall comment, call notes and a follow-up plan (database: save_curbside). Saving completes the visit (a manager call;
     the strike rate uses the rep's order tick).
   - "✉ Curbside summary": at the end of the day the manager can email the rep a call-by-call summary with the day's average
     (edge function curbside-summary; the manager is on CC and reply-to).
   - Weekly report: a Curbside sheet, added when the weekly report workbook is saved (XLSX.writeFile is wrapped for it). The 6pm email has its own Curbside section.
   - Curbside page in the More menu (managers, executives, admins): every scored visit, averages by rep and area, monthly
     trend, Excel export. Reps don't see scores (only the summary emails their manager chooses to send).
   Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const AREAS = ['Salon Plan', 'Broad Reach', 'Shelf Space / Target Weaker comp', 'Stocktake / Top 15', 'Merchandising', 'Brand Champ',
    'Meeting with Manager / Focus Card', 'Brand Tools', 'Book Education', 'Close / Impact'];
  const MGR = ['manager', 'admin'], VIEW = ['manager', 'executive', 'admin'];
  const role = () => (A() && A().S && A().S.me ? A().S.me.role : '');
  const esc = (s) => A().esc(s);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const dLong = (s) => (s ? new Date(s + 'T12:00:00').toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'}) : '');
  const f1 = (v) => (v == null || v === '' ? '–' : Number(v).toFixed(1));
  const tone = (v) => (v == null ? '' : v >= 4 ? 'cb-hi' : v >= 3 ? 'cb-mid' : 'cb-lo');

  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 7000);
  }
  function modal(html, own) {
    const ov = document.createElement('div'); ov.className = 'cr-ov cb-ov'; if (own) ov.dataset.ciOwn = '1';
    ov.innerHTML = `<div class="cr-box cb-box" role="dialog" aria-modal="true" aria-labelledby="cb-t">${html}</div>`;
    document.body.appendChild(ov);
    const key = (e) => { if (e.key === 'Escape') close(); };
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    document.addEventListener('keydown', key);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    return {ov, box: ov.firstElementChild, close};
  }
  // the Focus doors planner (admins can plan for another manager)
  const planner = () => { const s = document.getElementById('fdm'); return (s && s.value) || A().S.me.email; };
  const refreshFocus = () => { const t = document.querySelector('#app nav.tabs [data-ftab]'); if (t) t.click(); };

  // ---------- Focus doors toolbar ----------
  function toolbar() {
    const root = document.getElementById('fd-root'); if (!root || root.querySelector('#cb-bar') || !MGR.includes(role())) return;
    const bar = document.createElement('section'); bar.id = 'cb-bar'; bar.className = 'card cb-bar';
    bar.innerHTML = `<div><b>Day with a rep</b><span class="sub">Copy a rep’s visits for a day onto your call cycle, score each call with Curbside management, then send the rep a summary.</span></div>
      <button type="button" class="btn red" id="cb-copy">👥 Day with rep</button><button type="button" class="btn ghost" id="cb-send">✉ Curbside summary</button>`;
    const filters = root.querySelector('.filters'); if (filters) filters.after(bar); else root.prepend(bar);
    bar.querySelector('#cb-copy').onclick = () => copyDialog();
    bar.querySelector('#cb-send').onclick = () => sendDialog();
  }
  async function repOptions(sel) {
    const {data, error} = await A().sb.rpc('curbside_reps', {p_manager: planner()});
    if (error) throw error;
    sel.innerHTML = '<option value="">Choose a rep…</option>' + (data || []).map((r) => `<option value="${esc(r.email)}">${esc(r.full_name || r.email)}</option>`).join('');
  }
  function copyDialog() {
    const who = planner(), self = who === A().S.me.email;
    const {box, close} = modal(`<div class="cr-h"><span class="vp-banner">Day with rep</span><h3 id="cb-t">Copy a rep’s day</h3>
        <p class="cr-sub">All the rep’s visits that day are added to ${self ? 'your' : 'this manager’s'} call cycle. If the rep moves or cancels a visit, the copy follows.</p></div>
      <div class="cb-two"><label class="cr-f">Date<input type="date" id="cb-day" value="${today()}" min="${iso(new Date(Date.now() - 31 * 864e5))}"></label>
        <label class="cr-f">Rep<select id="cb-rep"><option>Loading…</option></select></label></div>
      <p class="cr-err" id="cb-err" aria-live="polite"></p>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-x>Cancel</button><button type="button" class="btn red" id="cb-go">Copy the day</button></div>`, true);
    box.querySelector('[data-x]').onclick = close;
    repOptions(box.querySelector('#cb-rep')).catch((e) => { box.querySelector('#cb-err').textContent = e.message; });
    box.querySelector('#cb-go').onclick = async (e) => {
      const rep = box.querySelector('#cb-rep').value, day = box.querySelector('#cb-day').value, err = box.querySelector('#cb-err');
      if (!rep || !day) { err.textContent = 'Pick a date and a rep.'; return; }
      e.target.disabled = true; err.textContent = '';
      const {data, error} = await A().sb.rpc('copy_rep_day', {p_rep: rep, p_day: day, p_manager: self ? null : who});
      if (error) { e.target.disabled = false; err.textContent = error.message; return; }
      close();
      toast(data.copied ? `Copied ${data.copied} visit${data.copied === 1 ? '' : 's'} from ${data.rep}’s day (${dLong(day)})${data.already ? `; ${data.already} were already on the call cycle` : ''}. Open each one to check in and score it.` : `${data.rep}’s ${data.total} visit${data.total === 1 ? ' is' : 's are'} already on the call cycle.`);
      refreshFocus();
    };
  }
  function sendDialog() {
    if (planner() !== A().S.me.email) { toast('Only the manager who scored the calls can send the summary.', true); return; }
    const {box, close} = modal(`<div class="cr-h"><span class="vp-banner">Curbside management</span><h3 id="cb-t">Send the day’s summary to the rep</h3>
        <p class="cr-sub">A call-by-call summary of your scores with the day’s average, emailed to the rep with you on copy.</p></div>
      <div class="cb-two"><label class="cr-f">Date<input type="date" id="cb-day" value="${today()}"></label><label class="cr-f">Rep<select id="cb-rep"><option>Loading…</option></select></label></div>
      <div id="cb-prev"></div><p class="cr-err" id="cb-err" aria-live="polite"></p>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-x>Close</button><button type="button" class="btn red" id="cb-go" disabled>Send to rep</button></div>`, true);
    box.querySelector('[data-x]').onclick = close;
    const rs = box.querySelector('#cb-rep'), ds = box.querySelector('#cb-day'), go = box.querySelector('#cb-go'), prev = box.querySelector('#cb-prev'), err = box.querySelector('#cb-err');
    const load = async () => {
      go.disabled = true; prev.innerHTML = ''; err.textContent = '';
      if (!rs.value || !ds.value) return;
      const {data: d, error} = await A().sb.rpc('curbside_day', {p_rep: rs.value, p_day: ds.value});
      if (error) { err.textContent = error.message; return; }
      const n = (d.calls || []).length;
      prev.innerHTML = n ? `<div class="cb-sum"><div><span>Calls scored</span><b>${n}</b></div><div><span>Daily average</span><b class="${tone(d.avg)}">${f1(d.avg)} / 5</b></div>${d.pending ? `<div><span>Not scored yet</span><b>${d.pending}</b></div>` : ''}</div>
          <ul class="cb-calls">${d.calls.map((c) => `<li><b>${esc(c.client)}</b> <span class="mini">${esc(c.brand || '')}</span> <span class="${tone(c.avg)}">${f1(c.avg)}</span>${c.sent_at ? ' <span class="mini">· sent before</span>' : ''}</li>`).join('')}</ul>
          ${d.pending ? `<p class="cr-info">${d.pending} copied visit${d.pending === 1 ? ' isn’t' : 's aren’t'} scored yet; ${d.pending === 1 ? 'it’s' : 'they’re'} left out.</p>` : ''}`
        : `<p class="cr-info">No Curbside scores with this rep on ${esc(dLong(ds.value))} yet.</p>`;
      go.disabled = !n;
    };
    repOptions(rs).catch((e) => { err.textContent = e.message; });
    rs.onchange = load; ds.onchange = load;
    go.onclick = async () => {
      go.disabled = true; err.textContent = '';
      const {data, error} = await A().sb.functions.invoke('curbside-summary', {body: {rep: rs.value, day: ds.value}});
      const msg = error ? (error.context && typeof error.context.json === 'function' ? (await error.context.json().catch(() => ({}))).error : error.message) : data && data.error;
      if (error || !data || !data.sent) { go.disabled = false; err.textContent = 'Not sent: ' + (msg || 'try again'); return; }
      close(); toast(`Summary sent to ${rs.options[rs.selectedIndex].text}: ${data.calls} call${data.calls === 1 ? '' : 's'}, average ${f1(data.avg)}/5.`);
    };
  }

  // ---------- copied visits on the call cycle: mark them, open Curbside instead of the call report ----------
  const copies = new Map(); let copyKey = '';
  // copied visits show on Focus doors (for the planner chosen there) and on the manager's own Call cycle
  async function markChips() {
    const root = document.getElementById('main'); if (!root || !MGR.includes(role())) return;
    const ids = [...root.querySelectorAll('.vchip .vtick[data-vid]:not([data-cbd])')].map((b) => Number(b.dataset.vid)); if (!ids.length) return;
    const mgr = document.getElementById('fd-root') ? planner() : A().S.me.email;
    const key = mgr + '|' + ids.join(',');
    if (key !== copyKey) {
      copyKey = key;
      const now = Date.now(), from = iso(new Date(now - 70 * 864e5)), to = iso(new Date(now + 70 * 864e5));
      const {data, error} = await A().sb.rpc('my_copied_visits', {p_from: from, p_to: to, p_manager: mgr === A().S.me.email ? null : mgr});
      if (error) throw error;
      for (const r of data || []) copies.set(Number(r.id), r);
    }
    root.querySelectorAll('.vchip .vtick[data-vid]:not([data-cbd])').forEach((b) => {
      const r = copies.get(Number(b.dataset.vid)); if (!r) return;
      b.dataset.cbd = '1'; b.dataset.curb = '1';
      b.title = `With ${r.rep_name || 'rep'} · ${r.client}${r.scored ? ' · Curbside scored' : ' · open to check in and score'}`;
      const t = document.createElement('span'); t.className = 'cb-tag' + (r.scored ? ' done' : ''); t.textContent = `👥 ${String(r.rep_name || '').split(' ')[0]}${r.scored ? ' ★' : ''}`;
      b.after(t);
    });
  }
  window.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.vchip .vtick[data-curb]');
    if (!b || !A() || !A().S || !A().S.me) return;
    e.preventDefault(); e.stopPropagation();
    openCurbside(Number(b.dataset.vid)).catch((err) => toast('Could not open Curbside: ' + err.message, true));
  }, true);

  async function openCurbside(id) {
    const {data: d, error} = await A().sb.rpc('curbside_get', {p_visit: id});
    if (error) throw error;
    const v = d.visit, rv = d.review, mine = true, future = v.day > today();
    const sc = new Map(((rv && rv.scores) || []).map((s) => [s.area, s]));
    const repDone = d.rep && d.rep.visited;
    const repLine = repDone ? `<p class="cr-info"><b>${esc(d.rep.name)}’s call report:</b> ${(d.rep.tasks || []).map(esc).join(' · ') || 'no ticks'}${d.rep.note ? ` · ${esc(d.rep.note)}` : ''}</p>` : `<p class="cr-info">${esc((d.rep && d.rep.name) || 'The rep')} hasn’t completed their call report yet; their order tick counts here once they do.</p>`;
    const row = (name, i) => { const s = sc.get(i + 1) || {}; const val = s.area ? (s.score == null ? 'na' : String(s.score)) : '';
      return `<div class="cb-row"><div class="cb-an"><b>${i + 1}.</b> ${esc(name)}</div>
        <div class="cb-sc" role="radiogroup" aria-label="${esc(name)}">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="cb${i + 1}" value="${n}" ${val === String(n) ? 'checked' : ''}><span>${n}</span></label>`).join('')}<label class="na"><input type="radio" name="cb${i + 1}" value="na" ${val === 'na' ? 'checked' : ''}><span>N/A</span></label></div>
        <input type="text" class="cb-cm" data-cm="${i + 1}" maxlength="500" placeholder="Comment (optional)" value="${esc(s.comment || '')}"></div>`; };
    const {box, close} = modal(`<div class="cr-h"><span class="vp-banner">Curbside management</span>${rv ? `<span class="pr-st pr-st-ok">Scored · ${f1(rv.avg)}/5</span>` : ''}
        <h3 id="cb-t">${esc(d.client)}</h3><p class="cr-sub">${esc(v.brand || '')} · ${esc(dLong(v.day))} · with ${esc((d.rep && d.rep.name) || 'rep')}</p></div>
      ${repLine}
      ${future ? `<p class="cr-info">This visit is on ${esc(dLong(v.day))}. Curbside opens on the day, after you check in.</p><div class="cr-act"><span class="sp"></span><button type="button" class="btn red" data-x>Close</button></div>` : `
      <p class="sub cb-how">Score ${esc(((d.rep && d.rep.name) || 'the rep').split(' ')[0])} on each area: 1 = poor, 5 = excellent, N/A when it didn’t apply on this call.</p>
      <div class="cr-tasks cb-form">${AREAS.map(row).join('')}</div>
      <label class="cr-f">Overall comment<textarea id="cb-overall" rows="2" maxlength="2000" placeholder="What went well, what to work on">${esc((rv && rv.overall) || '')}</textarea></label>
      <label class="cr-f">Call notes<textarea id="cr-note" rows="2" maxlength="4000">${esc(v.call_note || '')}</textarea></label>
      <label class="cr-f">Follow-up plan<textarea id="cr-plan" rows="2" maxlength="4000">${esc(v.follow_up || '')}</textarea></label>
      <p class="cr-err" id="cb-err" aria-live="polite"></p>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-x>Close</button><button type="button" class="btn red" data-cr="save">${rv ? 'Save changes' : 'Save Curbside'}</button></div>`}`, false);
    box.querySelectorAll('[data-x]').forEach((b) => b.onclick = close);
    const save = box.querySelector('[data-cr="save"]'); if (!save || !mine) return;
    save.onclick = async () => {
      const scores = AREAS.map((_, i) => { const r = box.querySelector(`input[name="cb${i + 1}"]:checked`); const c = box.querySelector(`[data-cm="${i + 1}"]`).value.trim();
        return {area: i + 1, score: r && r.value !== 'na' ? Number(r.value) : null, comment: c || null, set: !!r}; });
      const err = box.querySelector('#cb-err');
      if (scores.some((s) => !s.set)) { err.textContent = `Score every area or mark it N/A (missing: ${scores.filter((s) => !s.set).map((s) => s.area).join(', ')}).`; return; }
      if (!scores.some((s) => s.score)) { err.textContent = 'Score at least one area.'; return; }
      save.disabled = true; err.textContent = '';
      const {data, error: e} = await A().sb.rpc('save_curbside', {p_visit: id, p_scores: scores.map(({area, score, comment}) => ({area, score, comment})),
        p_overall: box.querySelector('#cb-overall').value, p_note: box.querySelector('#cr-note').value, p_follow_up: box.querySelector('#cr-plan').value});
      if (e) { save.disabled = false; err.textContent = 'Not saved: ' + e.message; return; }
      close(); copyKey = ''; copies.delete(id);
      toast(`Curbside saved: ${f1(data.avg)}/5 over ${data.scored} area${data.scored === 1 ? '' : 's'}. The visit is complete.`);
      refreshFocus();
    };
  }

  // ---------- Curbside page (More menu) ----------
  const P = {open: false, from: iso(new Date(Date.now() - 90 * 864e5)), to: today(), rep: '', brand: '', data: null, openId: null};
  function injectTab() {
    if (!VIEW.includes(role())) return;
    const nav = document.querySelector('#app nav.tabs'); if (!nav || nav.dataset.edu === '1') return;
    const panel = document.getElementById('tc-more-panel'); const host = panel && nav.querySelector(':scope > .tc-more-btn') ? panel : nav;
    let b = document.querySelector('[data-cbtab]');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.dataset.cbtab = '1'; b.textContent = 'Curbside'; b.onclick = () => openTab(); }
    if (b.parentElement !== host) { const day = host.querySelector('[data-drtab]'); if (day) day.after(b); else host.appendChild(b); }
    if (P.open && A().S.tab === 'curbside') mark();
  }
  const mark = () => {
    document.querySelectorAll('nav.tabs button').forEach((x) => { const on = !!x.dataset.cbtab; if (x.classList.contains('on') !== on) x.classList.toggle('on', on); });
    const m = document.querySelector('#app nav.tabs > .tc-more-btn'), b = document.querySelector('[data-cbtab]');
    if (m && b && b.closest('#tc-more-panel') && !m.classList.contains('on')) m.classList.add('on');
  };
  document.addEventListener('click', (e) => { const x = e.target.closest && e.target.closest('nav.tabs button'); if (x && !x.dataset.cbtab && !x.classList.contains('tc-more-btn')) P.open = false; }, true);
  function openTab() { const {S} = A(); P.open = true; S.tab = 'curbside'; S.client = null; mark(); const main = document.getElementById('main'); main.onclick = null; render(main, true); }

  async function load() {
    const {sb} = A();
    const {data: rv, error} = await sb.from('curbside_reviews').select('*').gte('visit_date', P.from).lte('visit_date', P.to).order('visit_date', {ascending: false}).limit(2000);
    if (error) throw error;
    const ids = (rv || []).map((r) => r.visit_id), scores = [];
    for (let i = 0; i < ids.length; i += 200) { const {data, error: e} = await sb.from('curbside_scores').select('*').in('visit_id', ids.slice(i, i + 200)); if (e) throw e; scores.push(...data); }
    const by = new Map(); for (const s of scores) { if (!by.has(s.visit_id)) by.set(s.visit_id, []); by.get(s.visit_id).push(s); }
    P.data = (rv || []).map((r) => ({...r, scores: (by.get(r.visit_id) || []).sort((a, b) => a.area - b.area)}));
  }
  async function render(main, fresh) {
    if (fresh || !P.data) { main.innerHTML = '<div class="tc-loading" id="cb-root">Loading Curbside…</div>'; try { await load(); } catch (e) { main.innerHTML = `<div id="cb-root"><p class="msg err">Could not load Curbside: ${esc(e.message)}</p></div>`; return; } }
    if (!P.open || A().S.tab !== 'curbside') return;
    paint(main);
  }
  const avg = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  function paint(main) {
    const all = P.data || [];
    const reps = [...new Map(all.map((r) => [r.rep_email, r.rep_name || r.rep_email])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const brands = [...new Set(all.map((r) => r.brand).filter(Boolean))].sort();
    const list = all.filter((r) => (!P.rep || r.rep_email === P.rep) && (!P.brand || r.brand === P.brand));
    const allScores = list.flatMap((r) => r.scores.map((s) => s.score));
    const byRep = [...new Set(list.map((r) => r.rep_email))].map((e) => { const rs = list.filter((r) => r.rep_email === e);
      return {e, name: rs[0].rep_name || e, n: rs.length, days: new Set(rs.map((r) => r.visit_date)).size, avg: avg(rs.flatMap((r) => r.scores.map((s) => s.score))),
        areas: AREAS.map((_, i) => avg(rs.flatMap((r) => r.scores.filter((s) => s.area === i + 1).map((s) => s.score))))}; }).sort((a, b) => a.name.localeCompare(b.name));
    const months = [...new Set(list.map((r) => r.visit_date.slice(0, 7)))].sort();
    const cell = (v) => `<td class="${tone(v)}">${f1(v)}</td>`;
    main.innerHTML = `<div id="cb-root">
      <section><p class="sub">Curbside management scores from managers’ days with reps (1 = poor, 5 = excellent; N/A left out of averages). Reps only see the summaries their manager emails them.</p></section>
      <div class="filters"><label>From <input type="date" id="cbf" value="${P.from}"></label><label>To <input type="date" id="cbt" value="${P.to}"></label>
        <label>Rep <select id="cbr"><option value="">All reps</option>${reps.map(([e, n]) => `<option value="${esc(e)}" ${e === P.rep ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label>Brand <select id="cbb"><option value="">All brands</option>${brands.map((b) => `<option ${b === P.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <button type="button" class="btn ghost" id="cbx" ${list.length ? '' : 'disabled'}>Download Excel</button></div>
      <section class="kpis"><div class="kpi"><div class="kl">Calls scored</div><div class="kv">${list.length}</div><div class="ks">${new Set(list.map((r) => r.rep_email + r.visit_date)).size} days with reps</div></div>
        <div class="kpi"><div class="kl">Average score</div><div class="kv ${tone(avg(allScores))}">${f1(avg(allScores))}</div><div class="ks">out of 5</div></div>
        <div class="kpi"><div class="kl">Reps</div><div class="kv">${byRep.length}</div><div class="ks">scored in this period</div></div></section>
      ${list.length ? `<section class="card"><h2>By rep and area</h2><div class="scroll"><table class="t cb-t"><thead><tr><th class="l">Rep</th><th>Calls</th><th>Avg</th>${AREAS.map((a, i) => `<th title="${esc(a)}">${i + 1}</th>`).join('')}</tr></thead><tbody>
        ${byRep.map((r) => `<tr><td class="l">${esc(r.name)}</td><td>${r.n}</td>${cell(r.avg)}${r.areas.map(cell).join('')}</tr>`).join('')}</tbody></table></div>
        <p class="note">${AREAS.map((a, i) => `${i + 1} ${esc(a)}`).join(' · ')}</p></section>
      <section class="card"><h2>Trend by month</h2><div class="scroll"><table class="t cb-t"><thead><tr><th class="l">Rep</th>${months.map((m) => `<th>${esc(A().ymLabel ? A().ymLabel(m) : m)}</th>`).join('')}</tr></thead><tbody>
        ${byRep.map((r) => `<tr><td class="l">${esc(r.name)}</td>${months.map((m) => cell(avg(list.filter((x) => x.rep_email === r.e && x.visit_date.startsWith(m)).flatMap((x) => x.scores.map((s) => s.score))))).join('')}</tr>`).join('')}</tbody></table></div></section>
      <section class="card"><h2>Scored calls</h2><ul class="cb-list">${list.map((r) => `<li class="${P.openId === r.visit_id ? 'open' : ''}"><button type="button" class="cb-li" data-cbo="${r.visit_id}">
          <span>${esc(dLong(r.visit_date))}</span><b>${esc(r.client || r.account)}</b><span class="mini">${esc(r.brand || '')} · ${esc(r.rep_name || r.rep_email)} · by ${esc(r.manager_name || r.manager_email)}${r.sent_at ? ' · summary sent' : ''}</span><span class="${tone(r.avg_score)} cb-avg">${f1(r.avg_score)}</span></button>
          ${P.openId === r.visit_id ? `<div class="cb-det"><table class="t"><tbody>${r.scores.map((s) => `<tr><td class="l">${s.area}. ${esc(AREAS[s.area - 1])}</td><td class="${tone(s.score)}">${s.score == null ? 'N/A' : s.score}</td><td class="l mini">${esc(s.comment || '')}</td></tr>`).join('')}</tbody></table>${r.overall_comment ? `<p><b>Overall:</b> ${esc(r.overall_comment)}</p>` : ''}</div>` : ''}</li>`).join('')}</ul></section>`
      : '<section class="card"><p class="sub">No Curbside scores in this period yet. Managers score calls from Focus doors › 👥 Day with rep.</p></section>'}</div>`;
    const re = () => render(main, true);
    main.querySelector('#cbf').onchange = (e) => { P.from = e.target.value; re(); };
    main.querySelector('#cbt').onchange = (e) => { P.to = e.target.value; re(); };
    main.querySelector('#cbr').onchange = (e) => { P.rep = e.target.value; paint(main); };
    main.querySelector('#cbb').onchange = (e) => { P.brand = e.target.value; paint(main); };
    main.querySelectorAll('[data-cbo]').forEach((b) => b.onclick = () => { const id = Number(b.dataset.cbo); P.openId = P.openId === id ? null : id; paint(main); });
    const x = main.querySelector('#cbx'); if (x) x.onclick = () => excel(list, byRep);
  }
  function excel(list, byRep) {
    const X = window.XLSX; if (!X) { toast('Excel export isn’t available right now.', true); return; }
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(byRep.map((r) => Object.assign({Rep: r.name, Calls: r.n, Days: r.days, Average: r.avg == null ? '' : +r.avg.toFixed(2)},
      Object.fromEntries(AREAS.map((a, i) => [a, r.areas[i] == null ? '' : +r.areas[i].toFixed(2)]))))), 'By rep');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(list.map((r) => Object.assign({Date: r.visit_date, Rep: r.rep_name, Manager: r.manager_name, Salon: r.client, Account: r.account, Brand: r.brand,
      Average: r.avg_score == null ? '' : Number(r.avg_score)}, Object.fromEntries(AREAS.map((a, i) => { const s = r.scores.find((x) => x.area === i + 1); return [a, s ? (s.score == null ? 'N/A' : s.score) : '']; })),
      {'Overall comment': r.overall_comment || '', 'Summary sent': r.sent_at ? r.sent_at.slice(0, 10) : ''}))), 'Scored calls');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(list.flatMap((r) => r.scores.filter((s) => s.comment).map((s) => ({Date: r.visit_date, Rep: r.rep_name, Salon: r.client, Area: AREAS[s.area - 1], Score: s.score == null ? 'N/A' : s.score, Comment: s.comment})))), 'Comments');
    X.writeFile(wb, `Curbside ${P.from} to ${P.to}.xlsx`);
  }

  // ---------- weekly report sheet: added to the weekly report workbook (weeklyreport.js) as it is saved ----------
  async function weeklySheet(wb, brand) {
    const X = window.XLSX; if (!X || !VIEW.includes(role())) return;
    const now = new Date(), mStart = `${today().slice(0, 7)}-01`, wk = iso(new Date(now.getTime() - 6 * 864e5));
    const from = wk < mStart ? wk : mStart;
    let q = A().sb.from('curbside_reviews').select('visit_id,rep_email,rep_name,manager_name,brand,visit_date').gte('visit_date', from).lte('visit_date', today()).order('visit_date').limit(3000);
    if (brand) q = q.eq('brand', brand);
    const {data: rv, error} = await q; if (error) throw error;
    const ids = (rv || []).map((r) => r.visit_id), sc = [];
    for (let i = 0; i < ids.length; i += 200) { const {data, error: e} = await A().sb.from('curbside_scores').select('visit_id,area,score').in('visit_id', ids.slice(i, i + 200)); if (e) throw e; sc.push(...data); }
    const by = new Map(); for (const s of sc) { if (!by.has(s.visit_id)) by.set(s.visit_id, []); by.get(s.visit_id).push(s); }
    const reps = [...new Set((rv || []).map((r) => r.rep_email))].map((e) => {
      const all = rv.filter((r) => r.rep_email === e), mtd = all.filter((r) => r.visit_date >= mStart), w7 = all.filter((r) => r.visit_date >= wk);
      const s = (rs) => rs.flatMap((r) => (by.get(r.visit_id) || []).map((x) => x.score)), s2 = (rs, a) => rs.flatMap((r) => (by.get(r.visit_id) || []).filter((x) => x.area === a).map((x) => x.score));
      const r2 = (v) => (v == null ? '' : Math.round(v * 100) / 100);
      return [all[0].rep_name || e, [...new Set(all.map((r) => r.manager_name).filter(Boolean))].join(', '), mtd.length, new Set(mtd.map((r) => r.visit_date)).size, r2(avg(s(mtd))),
        w7.length, r2(avg(s(w7))), ...AREAS.map((_, i) => r2(avg(s2(mtd, i + 1))))];
    }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const font = {name: 'Century Gothic', sz: 10};
    const head = ['Rep', 'Scored by', 'Calls MTD', 'Days MTD', 'Average MTD', 'Calls last 7 days', 'Average last 7 days', ...AREAS.map((a, i) => `${i + 1} ${a}`)];
    const aoa = [['Curbside management'], [`${brand || 'All my brands'} · month to date from ${mStart} and the last 7 days from ${wk} · 1 = poor, 5 = excellent, N/A left out`], [], head, ...reps];
    if (!reps.length) aoa.push(['No Curbside scores in this period.']);
    aoa.push([], ['Scores come from Curbside management on Focus doors (a manager’s day with a rep). Areas are month to date.']);
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = head.map((h, i) => ({wch: i === 0 ? 24 : i === 1 ? 22 : i < 7 ? 12 : 16}));
    ws['!rows'] = [{hpt: 22}, {hpt: 14}, {hpt: 6}, {hpt: 44}];
    const set = (r, c, st) => { const ref = X.utils.encode_cell({r, c}); if (ws[ref]) ws[ref].s = st; };
    set(0, 0, {font: {...font, sz: 14, bold: true}}); set(1, 0, {font: {...font, sz: 9, color: {rgb: '4A4A4A'}}});
    head.forEach((h, i) => set(3, i, {font: {...font, bold: true, color: {rgb: 'FFFFFF'}}, fill: {fgColor: {rgb: '101820'}}, alignment: {horizontal: 'center', vertical: 'center', wrapText: true}, border: {bottom: {style: 'medium', color: {rgb: 'DA291C'}}}}));
    reps.forEach((row, k) => row.forEach((v, i) => set(4 + k, i, {font: {...font, bold: i === 0, color: i >= 4 && i !== 5 && typeof v === 'number' && v < 3 ? {rgb: 'DA291C'} : undefined},
      numFmt: i >= 4 && i !== 5 ? '0.0' : undefined, alignment: {horizontal: i < 2 ? 'left' : 'right'}, fill: k % 2 ? {fgColor: {rgb: 'F7F6F3'}} : undefined})));
    X.utils.book_append_sheet(wb, ws, 'Curbside');
  }

  (function hookWeekly() {
    const X = window.XLSX; if (!X || !X.writeFile || X.writeFile._cb) { if (!X) setTimeout(hookWeekly, 1500); return; }
    const orig = X.writeFile;
    const wrapped = function (wb, name, ...rest) {
      if (!/^Twincare weekly report/.test(String(name || '')) || !wb || (wb.SheetNames || []).includes('Curbside')) return orig.call(this, wb, name, ...rest);
      const sel = document.getElementById('wr-brand');
      weeklySheet(wb, sel ? sel.value : '').catch((e) => console.warn('Curbside sheet:', e)).finally(() => orig.call(X, wb, name, ...rest));
    };
    wrapped._cb = true; X.writeFile = wrapped;
  })();

  // ---------- styles ----------
  const css = document.createElement('style'); css.id = 'cb-css';
  css.textContent = [
    '.cb-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem 1rem;border-left:4px solid #F9423A}.cb-bar>div{flex:1 1 18rem}.cb-bar .sub{display:block;font-size:.82rem}.cb-bar .btn{min-height:40px}',
    '.cb-tag{display:inline-block;margin-left:.2rem;padding:0 .3rem;border-radius:2px;background:#000;color:#fff;font-size:.62rem;font-weight:700;letter-spacing:.03em;vertical-align:middle;white-space:nowrap}.cb-tag.done{background:#1f5c2e}',
    '.cb-two{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}.cb-two input,.cb-two select{font:inherit;font-size:16px;min-height:40px;width:100%}',
    '.cb-box{max-width:760px}.cb-how{margin:.2rem 0 .5rem;font-size:.82rem}.cb-ov .vp-banner{display:block;font-size:.68rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#F9423A;margin:0 0 .15rem}',
    '.cb-form.cr-tasks{border:0;padding:0}.cb-form.cr-tasks label{padding:0;min-height:0;gap:0}.cb-form.cr-tasks .cb-sc input{position:absolute;opacity:0;width:1px;height:1px}',
    '.cb-form.cr-tasks input.cb-cm{width:100%;height:auto;accent-color:auto}.cb-ov .cr-f textarea{font-size:16px}',
    '.cb-form{display:grid;gap:.15rem;margin:.2rem 0 .6rem}.cb-row{display:grid;grid-template-columns:minmax(10rem,1.2fr) auto minmax(8rem,1fr);gap:.3rem .7rem;align-items:center;padding:.4rem 0;border-top:1px solid var(--line,#E5E5E5)}',
    '.cb-an{font-size:.86rem}.cb-sc{display:flex;gap:3px}.cb-sc label{position:relative;cursor:pointer}.cb-sc input{position:absolute;opacity:0;width:1px;height:1px}',
    '.cb-sc span{display:inline-flex;align-items:center;justify-content:center;min-width:36px;height:36px;padding:0 .3rem;border:1px solid #000;background:#fff;font-weight:700;font-size:.85rem}',
    '.cb-sc .na span{font-size:.7rem;min-width:40px}.cb-sc input:checked+span{background:#F9423A;border-color:#F9423A;color:#fff}.cb-sc .na input:checked+span{background:#000;border-color:#000}',
    '.cb-sc input:focus-visible+span{outline:2px solid #F9423A;outline-offset:2px}.cb-sc input:disabled+span{opacity:.45;cursor:not-allowed}',
    '.cb-cm{font:inherit;font-size:16px;min-height:36px;padding:.2rem .45rem;border:1px solid #999;border-radius:4px;width:100%}',
    '.cb-sum{display:flex;flex-wrap:wrap;gap:.6rem 1.4rem;margin:.6rem 0}.cb-sum span{display:block;font-size:.66rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#4A4A4A}.cb-sum b{font-size:1.4rem}',
    '.cb-calls{list-style:none;margin:.2rem 0;padding:0}.cb-calls li{padding:.3rem 0;border-top:1px solid var(--line,#E5E5E5);font-size:.88rem}',
    '.cb-hi{color:#1f5c2e;font-weight:700}.cb-mid{color:#000;font-weight:700}.cb-lo{color:#a1150e;font-weight:700}',
    '.cb-t th,.cb-t td{text-align:center}.cb-t td.l,.cb-t th.l{text-align:left}',
    '.cb-list{list-style:none;margin:0;padding:0}.cb-list li{border-top:1px solid var(--line,#E5E5E5)}',
    '.cb-li{display:grid;grid-template-columns:8rem 1fr auto;grid-template-rows:auto auto;gap:0 .8rem;width:100%;text-align:left;background:none;border:0;padding:.55rem .2rem;font:inherit;cursor:pointer;color:inherit}',
    '.cb-li .mini{grid-column:2}.cb-li .cb-avg{grid-row:1/3;grid-column:3;align-self:center;font-size:1.1rem}.cb-det{padding:.2rem .2rem .8rem}.cb-det p{font-size:.85rem;margin:.4rem 0 0}',
    '@media (max-width:700px){.cb-row{grid-template-columns:1fr}.cb-two{grid-template-columns:1fr}.cb-li{grid-template-columns:1fr auto}.cb-li .mini{grid-column:1}.cb-li .cb-avg{grid-column:2}.cb-bar .btn{width:100%}}'
  ].join('\n');
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!A() || !A().S || !A().S.me) return;
      try {
        injectTab(); toolbar(); markChips().catch((e) => console.warn('Curbside chips:', e));
        if (P.open && A().S.tab === 'curbside' && !A().S.client) { const main = document.getElementById('main'); if (main && !document.getElementById('cb-root')) { mark(); render(main, true); } }
      } catch (e) { console.warn('Curbside:', e); }
    }, 60);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCCurbside = {openCurbside, copyDialog, sendDialog, weeklySheet};
})();
