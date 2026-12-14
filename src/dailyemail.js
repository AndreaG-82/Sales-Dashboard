/* Twincare Sales Dashboard: daily activity email (admin card on the Data & extract tab).
   The email itself is built and sent by the edge function "daily-summary" at 6pm on working days.
   Here an admin can switch it on or off (settings.daily_email), preview anyone's email for any day,
   send that preview to themselves, and see the last run's results (daily_email_log). Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  let users = null;

  async function call(body) {
    const {data, error} = await A().sb.functions.invoke('daily-summary', {body});
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the generic message */ }
      throw new Error(msg);
    }
    return data;
  }

  async function card() {
    const {S, sb, esc} = A();
    if (S.tab !== 'data' || !S.me || S.me.role !== 'admin' || document.getElementById('dm-card')) return;
    const main = document.getElementById('main'), first = main && main.querySelector('section.card'); if (!first) return;
    const box = document.createElement('section'); box.className = 'card'; box.id = 'dm-card';
    box.innerHTML = '<h2>Daily activity email</h2><div class="tc-loading">Loading…</div>';
    first.after(box);
    if (!users) {
      const {data} = await sb.from('app_users').select('email,full_name,role,active').eq('active', true).order('full_name');
      users = data || [];
    }
    const {data: last} = await sb.from('daily_email_log').select('run_date').order('run_date', {ascending: false}).limit(1);
    const lastDate = last && last[0] ? last[0].run_date : null;
    let log = [];
    if (lastDate) { const {data} = await sb.from('daily_email_log').select('*').eq('run_date', lastDate).order('sent_at'); log = data || []; }
    if (!document.body.contains(box)) return;
    const on = S.settings.daily_email === 'on';
    const sent = log.filter((x) => x.status === 'sent').length, errs = log.filter((x) => x.status === 'error');
    const label = (u) => `${u.full_name || u.email} · ${u.role === 'rep' ? 'Rep' : u.role === 'admin' ? 'Admin' : u.role === 'executive' ? 'Executive' : 'Manager'}`;
    box.innerHTML = `<h2>Daily activity email</h2>
      <p class="note">Sent at <b>6pm on working days</b> (weekends and SA public holidays skipped) from the dashboard mailbox. <b>Reps</b> get their own day: visits done vs planned with call outcomes, follow-ups and next appointments, the next working day’s visits, and month to date (target vs actual as at the latest extract, strike rate, calls seen vs needed). <b>Managers, executives and admins</b> get each of their brands by person, visits not done, and their own day. <b>Visits moved</b> that day are listed with the reason given, for the rep and for managers and admins of that brand. Admins get the email every working day; anyone else with nothing at all to report that day gets no email.</p>
      <p class="dm-state ${on ? 'on' : ''}">${on ? '● On: emails go out at 6pm on working days.' : '○ Off: no emails are sent.'} <button class="btn ${on ? 'ghost' : 'red'}" id="dm-tog">${on ? 'Switch off' : 'Switch on'}</button></p>
      <div class="form"><label>Person<select id="dm-who">${users.map((u) => `<option value="${esc(u.email)}" ${u.email === S.me.email ? 'selected' : ''}>${esc(label(u))}</option>`).join('')}</select></label>
        <label>Day<input type="date" id="dm-day" value="${today()}" max="${today()}"></label>
        <button class="btn" id="dm-prev">Preview</button><button class="btn ghost" id="dm-test">Email this preview to me</button></div>
      <div class="msg" id="dm-msg"></div>
      <div id="dm-view" hidden><p class="note" id="dm-subj"></p><div class="dm-frame" id="dm-html"></div></div>
      <p class="note">${lastDate ? `Last run ${esc(lastDate)}: ${sent} sent${errs.length ? `, <span class="neg">${errs.length} not sent</span>` : ''}.` : 'No emails sent yet.'}</p>
      ${errs.length ? `<ul class="note dm-errs">${errs.map((e) => `<li>${esc(e.email)}: ${esc(e.detail || '')}</li>`).join('')}</ul>` : ''}`;
    const msg = (t, err) => { const m = document.getElementById('dm-msg'); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };
    document.getElementById('dm-tog').onclick = async (e) => {
      e.target.disabled = true;
      const {error} = await sb.from('settings').upsert({key: 'daily_email', value: on ? 'off' : 'on'});
      if (error) { e.target.disabled = false; return msg('Not saved: ' + error.message, true); }
      await A().reload(); A().render();
    };
    const run = async (action, btn) => {
      btn.disabled = true; msg(action === 'test' ? 'Sending…' : 'Building the preview…');
      try {
        const r = await call({action, email: document.getElementById('dm-who').value, date: document.getElementById('dm-day').value});
        if (r.empty) { document.getElementById('dm-view').hidden = true; msg(r.message); return; }
        if (action === 'test') { msg(`Sent to ${r.sentTo}: “${r.subject}”.`); return; }
        const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(r.html);
        document.getElementById('dm-subj').innerHTML = `<b>Subject:</b> ${esc(r.subject)}`;
        document.getElementById('dm-html').innerHTML = body ? body[1] : r.html;
        document.getElementById('dm-view').hidden = false; msg('');
      } catch (e) { msg((action === 'test' ? 'Not sent: ' : 'Preview failed: ') + e.message, true); }
      finally { btn.disabled = false; }
    };
    document.getElementById('dm-prev').onclick = (e) => run('preview', e.target);
    document.getElementById('dm-test').onclick = (e) => run('test', e.target);
  }

  const css = document.createElement('style');
  css.textContent = '.dm-state{display:flex;align-items:center;gap:.8rem;flex-wrap:wrap;font-size:.85rem;font-weight:700;margin:.2rem 0 .8rem}.dm-state.on{color:#1f5c2e}' +
    '.dm-frame{border:1px solid var(--line,#e3e3e3);border-radius:4px;max-height:70vh;overflow:auto;background:#f6f6f6}.dm-errs{margin:.2rem 0 0 1rem;padding:0}';
  document.head.appendChild(css);
  let tick;
  new MutationObserver(() => {
    if (!window.TCApp || !A().S || !A().S.me || tick) return;
    tick = setTimeout(() => { tick = null; card().catch(() => {}); }, 80);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
})();
