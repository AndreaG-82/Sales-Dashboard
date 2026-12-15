/* Twincare Sales Dashboard: prospect visit screen (15 Dec 2026).
   Opening a prospect visit (PRSP-…) from the Call cycle, Planning, My month or Focus doors opens one screen for the whole
   visit, instead of the plain call report:
     1. the prospect's header (PROSPECT ACCOUNT, name, code, brands, rep, who added it) and this visit's date and brand
     2. 📍 Check in (checkin.js puts it straight under the header; required before the visit itself can be completed)
     3. contact details
     4. Stage (1 Identify … 6 Business meeting): saves straight away, logged as "in a call report"
     5. Photos (store front, retail area, other): save straight away
     5b. Add a note or follow-up: saves straight away
     Stage, photos and notes on the prospect can be changed at any time, with or without a check-in (decided 15 Dec 2026);
     only the visit report (tasks, call notes, follow-up plan, Save and mark visited) waits for the check-in.
     6. This visit: Place order link, tasks, call notes, follow-up plan, Book next appointment (callreport.js fields, saved
        with "Save and mark visited")
     7. History: earlier visits with their outcomes, and every note and follow-up on the prospect
   Everything saves to the same records as the prospect page (prospects, prospect_stage_log, prospect_photos,
   client_visits, client_notes), so the Prospecting tab shows the same stage, photos, visits, notes and follow-ups.
   Plugs in without changing callreport.js: a MutationObserver sees the call report as it is added (its callback runs before
   the other modules' timers and before the screen is drawn) and reshapes it for prospect visits.
   Uses window.TCApp, TCProspects, TCProspectPlus (stageCard, photosCard, canEdit), TCVisits. */
(() => {
  'use strict';
  const A = () => window.TCApp, PX = () => window.TCProspects, PP = () => window.TCProspectPlus;
  const RX = /^PRSP-\d{1,8}$/;
  const isCode = (c) => RX.test(String(c || ''));
  const TAG = ' (awaiting approval)';
  const esc = (s) => (A() && A().esc ? A().esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])));
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});
  const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}); };
  const TASK_IC = {'Placed order': '🛒', 'Sold promotion': '🏷️', 'Sold line extensions': '➕', 'Booked education': '📅', 'Completed education': '🎓'};
  const ST_LABEL = {done: 'Visited', missed: 'Missed', resched: 'Rescheduled', plan: 'Planned'};
  const cleanName = (p, code) => String((p && p.name) || code).replace(TAG, '');

  async function pageAll(build) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const {data, error} = await build().range(from, from + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }

  function headHtml(p, code, v) {
    const pending = p && p.approval === 'pending';
    const st = !p ? '' : p.status === 'closed' ? '<span class="pr-st">Lost</span>' : p.status === 'won' ? '<span class="pr-st pr-st-ok">Won</span>' : p.status === 'converted' ? '<span class="pr-st pr-st-ok">Won · linked to customer</span>' : '';
    const sub = p ? `${esc(code)} · ${esc((p.brands || []).join(', '))} · Rep: ${esc(PX().repLabel(p)) || '–'} · added ${esc(stamp(p.created_at))} by ${esc(p.owner_name || p.owner_email || '')}` : esc(code);
    return `<span class="vp-banner">Prospect account</span>${pending ? '<span class="pr-st pv-wait">Awaiting approval</span>' : ''}${st}
      <h3 id="cr-t">${esc(cleanName(p, code))}</h3><p class="cr-sub pv-sub"><b hidden>${esc(cleanName(p, code))}</b>${sub}</p>
      <p class="pv-visit">Visit · <b>${v.visit_date ? esc(short(v.visit_date)) : '…'}</b> · ${esc(v.brand || '')}${v.original_date ? ` · moved from ${esc(short(v.original_date))}` : ''}${v.followup_of ? ' · follow-up visit' : ''}</p>`;
  }

  function detHtml(p, code) {
    if (!p) return '';
    const link = (t, href) => (t ? `<a href="${href}">${esc(t)}</a>` : '<span class="sub">–</span>');
    return `<div class="pr-det">
        <div><span>Contact</span>${p.contact ? esc(p.contact) : '<span class="sub">–</span>'}</div>
        <div><span>Phone</span>${link(p.phone, 'tel:' + encodeURIComponent(p.phone || ''))}</div>
        <div><span>Email</span>${link(p.email, 'mailto:' + encodeURIComponent(p.email || ''))}</div>
        <div><span>Area</span>${p.area ? esc(p.area) : '<span class="sub">–</span>'}</div>
        ${p.details ? `<div class="pr-wide"><span>About the salon</span>${esc(p.details)}</div>` : ''}
      </div>
      <p class="pv-more"><button type="button" class="lnk" data-pv="page">Edit details or close as Won / Lost on the prospect page →</button></p>`;
  }

  // ---------- history: earlier visits and all notes / follow-ups on the prospect ----------
  async function history(el, code, vid) {
    const {sb} = A();
    let vs = [], ns = [];
    try {
      [vs, ns] = await Promise.all([
        pageAll(() => sb.from('client_visits').select('*').eq('account', code).order('visit_date', {ascending: false}).order('id')),
        pageAll(() => sb.from('client_notes').select('*').eq('account', code).order('created_at', {ascending: false}).order('id'))]);
    } catch (e) { if (el.isConnected) el.innerHTML = `<h4 class="pr-h">History</h4><p class="cr-err">Could not load the history: ${esc(e.message)}</p>`; return; }
    if (!el.isConnected) return;
    vs = vs.filter((x) => x.id !== vid);
    const stOf = (x) => (window.TCVisits ? window.TCVisits.status(x) : x.visited ? 'done' : 'plan');
    const vrow = (x) => {
      const st = stOf(x), t = (x.tasks || []).map((k) => `${TASK_IC[k] || ''} ${esc(k)}`).join(' · ');
      const out = [t, x.call_note ? esc(x.call_note) : '', x.follow_up ? `<b>Follow-up:</b> ${esc(x.follow_up)}` : ''].filter(Boolean).join('<br>');
      return `<li><div class="mini">${esc(short(x.visit_date))} · ${esc(x.brand || '')} · <span class="st st-${st}">${ST_LABEL[st] || st}</span> · ${esc(String(x.planned_name || x.planned_by || '').split(' · ')[0])}</div>${out || (x.visited ? 'Ticked, no report' : '<span class="sub">No report yet</span>')}</li>`;
    };
    const nrow = (n) => `<li class="${n.kind === 'Follow-up' ? 'pv-fu' : ''}"><div class="mini">${esc(stamp(n.created_at))} · ${esc(n.brand || '')} · <b>${esc(n.kind)}</b> · ${esc(n.author_name || n.author_email || '')}</div>${esc(n.body)}</li>`;
    const MAX = 4;
    const list = (rows, fn, key, empty) => rows.length ? `<ul class="pr-notes pv-list">${rows.slice(0, MAX).map(fn).join('')}</ul>${rows.length > MAX ? `<ul class="pr-notes pv-list" data-more="${key}" hidden>${rows.slice(MAX).map(fn).join('')}</ul><button type="button" class="lnk" data-show="${key}">Show all ${rows.length}</button>` : ''}` : `<p class="sub">${empty}</p>`;
    el.innerHTML = `<h4 class="pr-h">Notes and follow-ups <span>${ns.length}</span></h4>
      ${list(ns, nrow, 'n', 'No notes yet. Call notes and follow-up plans from this visit show here once saved.')}
      <h4 class="pr-h">Other visits <span>${vs.length}</span></h4>
      ${list(vs, vrow, 'v', 'This is the first visit.')}`;
    el.querySelectorAll('[data-show]').forEach((b) => b.onclick = () => { const u = el.querySelector(`[data-more="${b.dataset.show}"]`); if (u) u.hidden = false; b.remove(); });
  }

  // ---------- add a note or follow-up to the prospect (any time, no check-in needed) ----------
  function noteBox(el, p, v, hist) {
    if (!el) return;
    const {S, sb} = A();
    if (p.status === 'converted' || !['admin', 'executive', 'manager', 'rep'].includes(S.me.role)) { el.remove(); return; }
    const pad = (n) => String(n).padStart(2, '0'), d = new Date(), month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const brands = (p.brands || []).length ? p.brands : [v.brand].filter(Boolean);
    const pick = brands.includes(v.brand) ? v.brand : brands[0];
    el.innerHTML = `<h4 class="pr-h">Add a note</h4>
      <div class="pv-nrow">${brands.length > 1 ? `<select id="pv-nb" aria-label="Brand for the note">${brands.map((b) => `<option ${b === pick ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>` : ''}
        <select id="pv-nk" aria-label="Type of note"><option value="Note">Note</option><option value="Follow-up">Follow-up</option></select></div>
      <textarea id="pv-nt" rows="2" maxlength="4000" placeholder="Anything about this salon, or what to follow up on"></textarea>
      <div class="pv-nrow"><button type="button" class="btn" data-pv="note">Add note</button><small class="pp-msg" aria-live="polite"></small></div>`;
    const msg = el.querySelector('.pp-msg'), ta = el.querySelector('#pv-nt');
    el.querySelector('[data-pv="note"]').onclick = async (e) => {
      const body = ta.value.trim(), kind = el.querySelector('#pv-nk').value, brand = el.querySelector('#pv-nb') ? el.querySelector('#pv-nb').value : pick;
      if (!body) { msg.className = 'pp-msg bad'; msg.textContent = 'Type the note first.'; ta.focus(); return; }
      e.target.disabled = true; msg.className = 'pp-msg'; msg.textContent = 'Saving…';
      const {error} = await sb.from('client_notes').insert({account: p.code, month, kind, body, author_email: String(S.me.email || '').toLowerCase(), author_name: S.me.full_name || null, brand});
      e.target.disabled = false;
      if (error) { msg.className = 'pp-msg bad'; msg.textContent = 'Not saved: ' + error.message; return; }
      ta.value = ''; msg.className = 'pp-msg ok'; msg.textContent = `${kind} saved on the prospect.`;
      history(hist, p.code, v.id);
    };
  }

  // ---------- turn the call report (callreport.js) into the prospect visit screen ----------
  // Runs before the report is added to the page. ov = the .cr-ov overlay, v = the visit row, o.editable = report can be saved.
  function decorate(ov, vid) {
    const box = ov.querySelector('.cr-box'); if (!box || box.dataset.pv) return;
    const t = box.querySelector('#cr-t'), sb0 = box.querySelector('.cr-h .cr-sub b');
    if (!t || !/^Call report$/i.test(t.textContent.trim()) || !sb0 || !isCode(sb0.textContent.trim())) return; // only call reports on prospect visits
    const code = sb0.textContent.trim(), p = PX() ? PX().get(code) : null;
    const v = {id: vid, account: code, visit_date: '', brand: ''};
    ov.dataset.pr = '1';            // prospects.js: name and banner are done here
    box.dataset.pv = '1'; box.dataset.pps = '1'; // prospectplus.js: the full stage card replaces the small picker
    box.classList.add('pv-box');
    const editable = !!box.querySelector('[data-cr="save"]');

    // 1. header
    const oldH = box.querySelector('.cr-h');
    const h = document.createElement('div'); h.className = 'cr-h pv-h'; h.innerHTML = headHtml(p, code, v);
    if (oldH) oldH.replaceWith(h); else box.prepend(h);

    // 3–5. details, stage, photos (straight after the header; the check-in goes between)
    const top = document.createElement('div'); top.className = 'pv-top';
    top.innerHTML = `<div class="pv-det">${detHtml(p, code)}</div><section class="pv-stage"><div></div></section><section class="pv-photos"><div></div></section><section class="pv-note"></section>`;
    h.after(top);

    // 6. this visit: label the call report part, and word it for a prospect
    const order = box.querySelector('.cr-order');
    const vh = document.createElement('h4'); vh.className = 'pr-h pv-vh';
    vh.innerHTML = editable ? 'This visit <span>tasks, call notes and follow-up plan · check in first, then “Save and mark visited”</span>' : 'This visit';
    (order || box.querySelector('.cr-info, .cr-state, .cr-tasks') || box.querySelector('.cr-act')).before(vh);
    for (const sp of box.querySelectorAll('.cr-f > span')) sp.textContent = sp.textContent.replace("saved on the client's notes", 'saved on the prospect’s notes').replace('saved as a Follow-up note on the client and shown on the Follow-up page', 'saved as a Follow-up note on the prospect').replace('for this client', 'for this prospect');
    box.querySelectorAll('[data-cr="fu-page"]').forEach((x) => { const pl = x.closest('.cr-link'); if (pl) pl.remove(); else x.remove(); });

    // 7. history, before the save buttons
    const hist = document.createElement('section'); hist.className = 'pv-hist';
    hist.innerHTML = '<h4 class="pr-h">Notes and follow-ups</h4><p class="sub">Loading…</p>';
    const anchor = box.querySelector('#cr-err') || box.querySelector('.cr-act');
    if (anchor) anchor.before(hist); else box.appendChild(hist);

    requestAnimationFrame(() => { box.scrollTop = 0; const t = h.querySelector('#cr-t'); if (t) { t.tabIndex = -1; t.focus({preventScroll: true}); } });
    fill(ov, box, top, hist, code, v, editable).catch((e) => console.warn('Prospect visit:', e));
  }

  async function fill(ov, box, top, hist, code, v, editable) {
    if (v.id) { const {data} = await A().sb.from('client_visits').select('id,account,brand,visit_date,original_date,followup_of').eq('id', v.id).maybeSingle(); if (data && data.account === code) Object.assign(v, data); }
    let p = PX() ? PX().get(code) : null;
    if (!p && PX()) { await PX().load(true); p = PX().get(code); }
    if (!box.isConnected) return;
    box.querySelector('.pv-h').innerHTML = headHtml(p, code, v);
    if (p) top.querySelector('.pv-det').innerHTML = detHtml(p, code);
    const page = box.querySelector('[data-pv="page"]');
    if (page) page.onclick = () => { const c = box.querySelector('[data-cr="close"]'); if (c) c.click(); else ov.remove(); PX().openPanel(code); };
    history(hist, code, v.id);
    if (!p || !PP() || !PP().stageCard) { top.querySelectorAll('.pv-stage, .pv-photos, .pv-note').forEach((x) => x.remove()); return; }
    const can = p.status !== 'converted' && await PP().canEdit(code);
    if (!box.isConnected) return;
    const sw = top.querySelector('.pv-stage'), pw = top.querySelector('.pv-photos'), sc = sw.firstElementChild, pc = pw.firstElementChild; // the cards set their own class names
    await Promise.all([
      PP().stageCard(sc, code, p, can && p.status === 'open', (n) => { p.stage = n; }, 'call'),
      PP().photosCard(pc, code, can)]);
    sw.classList.toggle('pv-ro', !(can && p.status === 'open')); pw.classList.toggle('pv-ro', !can);
    noteBox(top.querySelector('.pv-note'), p, v, hist);
  }

  // ---------- check-in wording on the prospect visit screen ----------
  function unpend() {
    document.querySelectorAll('.pv-box .ci-req').forEach((x) => { if (x.textContent !== 'required before you complete this visit') x.textContent = 'required before you complete this visit'; });
  }
  let lastVid = null;
  window.addEventListener('click', (e) => { const x = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (x) lastVid = Number(x.dataset.vid); }, true);
  let tick;
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType === 1 && n.classList.contains('cr-ov') && !n.classList.contains('pr-ov') && !n.dataset.ciOwn) {
        try { decorate(n, lastVid); } catch (e) { console.warn('Prospect visit:', e); }
      }
    }
    if (tick) return; tick = setTimeout(() => { tick = null; unpend(); }, 50);
  }).observe(document.body, {childList: true, subtree: true});

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '.cr-box.pv-box{max-width:720px}',
    '.pv-h .vp-banner{margin-bottom:.4rem}.pv-h .pr-st{margin:0 .4rem .35rem 0;vertical-align:top}.pv-h .pv-wait{background:#4A4A4A}',
    '.pv-h h3{font-size:1.15rem}.pv-sub{margin-bottom:.25rem}',
    '.pv-visit{margin:0 0 .7rem;font-size:.85rem;padding:.35rem .6rem;background:#F0EEE9;border-left:3px solid #000}',
    '.pv-top{margin:0 0 .2rem}.pv-det .pr-det{margin:.1rem 0 .3rem}.pv-more{margin:0 0 .4rem;font-size:.8rem}',
    '.pv-stage:not(.pv-ro) .pr-h::after,.pv-photos:not(.pv-ro) .pr-h::after,.pv-note .pr-h::after{content:"saves straight away";font-size:.7rem;font-weight:400;text-transform:none;letter-spacing:0;color:#4A4A4A;margin-left:.4rem}',
    '.pv-note{margin:.2rem 0 .4rem}.pv-note textarea{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:.45rem;border:1px solid #999;border-radius:3px;margin:.35rem 0}',
    '.pv-nrow{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap}.pv-nrow select{font:inherit;font-size:16px;min-height:40px;max-width:14rem}.pv-nrow .btn{min-height:40px}',
    '.pv-vh{margin-top:1.1rem}.pv-vh span{display:block;font-weight:400;text-transform:none;letter-spacing:0;font-size:.75rem;color:#4A4A4A;margin:.15rem 0 0}',
    '.pv-box .pr-h + .cr-order{margin-top:.5rem}',
    '.pv-hist{margin:.4rem 0 .6rem}.pv-list{max-height:none}.pv-list li.pv-fu{border-left:3px solid #F9423A;padding-left:.5rem}.pv-hist .lnk{font-size:.8rem}',
    '@media (max-width:600px){.pv-h h3{font-size:1.05rem}}'
  ].join('');
  document.head.appendChild(css);

  window.TCProspectCall = {isCode};
})();
