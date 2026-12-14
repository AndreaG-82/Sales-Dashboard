/* Twincare Sales Dashboard: seminar (class) ticket sales with the buyer's details.
   - Each sale is one row: number of tickets, salon name (and account when it is one of the user's clients), the buyer's
     full name, contact number and email, who sold it and when. Tickets sold on the class = the sum of its sales.
   - Anyone signed in can sell a ticket, until 5 working days after the class (admins any time):
       · on the class itself (educator calendar › class › Tickets: TCTickets.panel), or
       · during a call: "🎟 Sell seminar ticket" in the call report, which lists the open classes (same brand first)
         and fills in the salon.
   - A sale can be removed by the person who sold it or the educator (until the class closes) or an admin.
   - Who sees the buyers: the seller, the class's educator, the head of education, admins, executives, and managers of the
     class's brand (database rule); everyone else sees only the totals.
   Database: seminar_tickets; edu_ticket_seminars, edu_ticket_add, edu_ticket_remove. Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const dShort = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const pctTxt = (v) => (v == null ? '–' : Math.round(v * 100) + '%');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const holiday = (s) => { const p = window.TCPlan2, y = Number(s.slice(0, 4)); return !!(p && (p.holidays(y).has(s) || p.extraHolidays().has(s))); };
  const addWorking = (s, n) => { const d = dOf(s); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); const x = iso(d); if (![0, 6].includes(d.getDay()) && !holiday(x)) k++; } return iso(d); };

  // the user's own clients for the salon box: [{account, name, brands:Set}]
  function clients() {
    const m = new Map();
    for (const r of A().S.rows || []) { if (!m.has(r.account)) m.set(r.account, {account: r.account, name: r.client, brands: new Set()}); m.get(r.account).brands.add(r.brand); }
    return [...m.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  const label = (c) => `${c.name} · ${c.account}`;

  // the sale form (shared by both places); fills `box`, calls done(result) after a sale
  function form(box, booking, opts) {
    const {esc} = A(), cl = clients(), pre = opts.prefill || {};
    const preC = pre.account ? cl.find((c) => c.account === pre.account) : null;
    box.innerHTML = `<div class="tk-form">
      <label>Tickets <input type="number" id="tk-qty" min="1" max="500" step="1" value="1"></label>
      <label class="wide">Salon name <input id="tk-salon" list="tk-salons" autocomplete="off" maxlength="200" value="${esc(preC ? preC.name : pre.salon || '')}" placeholder="Start typing one of your clients, or type the salon name"><datalist id="tk-salons">${cl.map((c) => `<option value="${esc(label(c))}"></option>`).join('')}</datalist><small class="mini" id="tk-acc">${preC ? 'Account ' + esc(preC.account) : ''}</small></label>
      <label class="wide">Buyer’s full name <input id="tk-name" maxlength="160" autocomplete="off"></label>
      <label>Contact number <input id="tk-phone" type="tel" maxlength="40" placeholder="082 123 4567"></label>
      <label>Email address <input id="tk-email" type="email" maxlength="160" placeholder="name@salon.co.za"></label>
    </div>
    <div class="tools"><button type="button" class="btn red" id="tk-save">Save ticket sale</button>${opts.cancel ? '<button type="button" class="btn ghost" id="tk-cancel">Cancel</button>' : ''}</div>
    <div class="msg" id="tk-msg"></div>`;
    const $ = (id) => box.querySelector('#' + id), msg = (t, err) => { $('tk-msg').className = 'msg' + (err ? ' err' : ''); $('tk-msg').textContent = t; };
    let account = preC ? preC.account : pre.account || null;
    $('tk-salon').onchange = (e) => {
      const c = cl.find((x) => label(x) === e.target.value);
      if (c) { e.target.value = c.name; account = c.account; $('tk-acc').textContent = 'Account ' + c.account; }
      else { account = null; $('tk-acc').textContent = e.target.value.trim() ? 'Not one of your clients: saved by name' : ''; }
    };
    if (opts.cancel) $('tk-cancel').onclick = opts.cancel;
    $('tk-save').onclick = async (e) => {
      const qty = Number($('tk-qty').value), salon = $('tk-salon').value.trim(), name = $('tk-name').value.trim(), phone = $('tk-phone').value.trim(), email = $('tk-email').value.trim();
      if (!(qty >= 1)) return msg('Enter how many tickets were bought.', true);
      if (!salon) return msg('Enter the salon name.', true);
      if (name.length < 3) return msg('Enter the buyer’s full name.', true);
      if (phone.replace(/\D/g, '').length < 9) return msg('Enter the buyer’s contact number.', true);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return msg('Enter the buyer’s email address.', true);
      e.target.disabled = true; msg('Saving…');
      const {data, error} = await A().sb.rpc('edu_ticket_add', {p_booking: booking.id, p_qty: qty, p_salon: salon, p_account: account, p_name: name, p_phone: phone, p_email: email, p_visit: opts.visitId || null});
      if (error) { e.target.disabled = false; return msg(error.message, true); }
      if (opts.done) opts.done(data);
    };
    setTimeout(() => { const f = $(preC || pre.salon ? 'tk-name' : 'tk-salon'); if (f) f.focus(); }, 30);
  }

  // ---------- on the class (educator calendar) ----------
  async function panel(el, booking, opt = {}) {
    const {esc, S, sb} = A();
    const lock = addWorking(String(booking.day).slice(0, 10), 5), isAdmin = S.me.role === 'admin', open = booking.status !== 'cancelled' && (today() <= lock || isAdmin);
    el.innerHTML = '<p class="note">Loading ticket sales…</p>';
    const {data, error} = await sb.from('seminar_tickets').select('*').eq('booking_id', booking.id).order('sold_at');
    if (error) { el.innerHTML = `<p class="msg err">${esc(error.message)}</p>`; return; }
    const rows = data || [], seen = rows.reduce((a, r) => a + r.qty, 0), sold = booking.tickets_sold || 0;
    const mayRemove = (r) => open && (isAdmin || r.sold_by === S.me.email || booking.educator_email === S.me.email);
    el.innerHTML = `${rows.length ? `<div class="scroll"><table class="t tk-t"><thead><tr><th>Qty</th><th class="l">Salon</th><th class="l">Buyer</th><th class="l">Contact</th><th class="l">Sold by</th><th class="l"></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.qty}</td><td class="l">${esc(r.salon_name)}${r.account ? `<div class="mini">${esc(r.account)}</div>` : ''}</td><td class="l">${esc(r.full_name)}</td><td class="l">${esc(r.phone)}<div class="mini">${esc(r.email)}</div></td>
        <td class="l">${esc(r.sold_by_name || r.sold_by)}<div class="mini">${esc(new Date(r.sold_at).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'}))}</div></td><td class="l">${mayRemove(r) ? `<button type="button" class="btn ghost" data-tkdel="${r.id}">Remove</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">No tickets sold yet.</p>'}
      ${seen < sold ? `<p class="mini">${sold - seen} more ticket${sold - seen === 1 ? '' : 's'} sold by others (buyers not shown to you).</p>` : ''}
      ${open ? '<div class="tools"><button type="button" class="btn red" data-tknew="1">🎟 Sell ticket</button></div><div id="tk-box"></div>' : ''}<div class="msg" id="tk-pmsg"></div>`;
    const refresh = async (msgText) => {
      const {data: b} = await sb.from('edu_bookings').select('*').eq('id', booking.id).maybeSingle();
      if (b) Object.assign(booking, b);
      if (opt.onChange) opt.onChange(booking);
      await panel(el, booking, opt);
      const m = el.querySelector('#tk-pmsg'); if (m && msgText) m.textContent = msgText;
      // keep the totals line above in step
      const dlg = el.closest('.edu-dlg'); if (dlg) dlg.querySelectorAll('p.note b').forEach((x, i) => { if (i === 1) x.textContent = booking.tickets_sold || 0; });
    };
    el.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tknew) { b.hidden = true; form(el.querySelector('#tk-box'), booking, {cancel: () => panel(el, booking, opt), done: (r) => refresh(`Ticket sale saved: ${r.sold} of ${r.target} sold.`)}); return; }
      if (b.dataset.tkdel) {
        if (!confirm('Remove this ticket sale?')) return;
        b.disabled = true;
        const {error: er} = await sb.rpc('edu_ticket_remove', {p_id: Number(b.dataset.tkdel)});
        if (er) { b.disabled = false; const m = el.querySelector('#tk-pmsg'); m.className = 'msg err'; m.textContent = er.message; return; }
        refresh('Ticket sale removed.');
      }
    };
  }

  // ---------- during a call (or anywhere): pick an open class, then the sale ----------
  let ov = null;
  function close() { if (ov) { ov.remove(); ov = null; } }
  async function sell(pre = {}) {
    const {esc, sb} = A();
    close();
    ov = document.createElement('div'); ov.className = 'tk-ov';
    ov.innerHTML = '<div class="tk-dlg" role="dialog" aria-modal="true" aria-labelledby="tk-h"><h2 id="tk-h">Sell a seminar ticket</h2><p class="note">Loading classes…</p></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-tkclose]')) close(); });
    const dlg = ov.querySelector('.tk-dlg');
    const {data, error} = await sb.rpc('edu_ticket_seminars');
    if (!ov) return;
    if (error) { dlg.innerHTML = `<h2>Sell a seminar ticket</h2><p class="msg err">${esc(error.message)}</p><div class="tools"><button type="button" class="btn ghost" data-tkclose>Close</button></div>`; return; }
    const list = (data || []).slice().sort((a, b) => Number(b.brand === pre.brand) - Number(a.brand === pre.brand) || String(a.day).localeCompare(String(b.day)) || a.start_min - b.start_min);
    if (!list.length) { dlg.innerHTML = '<h2>Sell a seminar ticket</h2><p class="note">There are no classes open for ticket sales right now. Educators add classes on their Education calendar.</p><div class="tools"><button type="button" class="btn ghost" data-tkclose>Close</button></div>'; return; }
    dlg.innerHTML = `<h2 id="tk-h">Sell a seminar ticket</h2>${pre.salon ? `<p class="note">For <b>${esc(pre.salon)}</b>${pre.brand ? ' · ' + esc(pre.brand) : ''}</p>` : ''}
      <div class="tk-form"><label class="wide">Class <select id="tk-sem">${list.map((s) => `<option value="${s.id}">${esc(dShort(s.day))} ${hm(s.start_min)} · ${esc(s.brand)} · ${esc(s.title)} · ${esc(s.educator_name || s.educator_email)} (${s.tickets_sold}/${s.ticket_target} sold)</option>`).join('')}</select></label></div>
      <p class="mini" id="tk-semi"></p><div id="tk-box2"></div><div class="tools"><button type="button" class="btn ghost" data-tkclose>Close</button></div>`;
    const sel = dlg.querySelector('#tk-sem');
    const show = () => {
      const s = list.find((x) => String(x.id) === sel.value);
      dlg.querySelector('#tk-semi').textContent = `${s.venue ? 'Venue: ' + s.venue + ' · ' : ''}Target ${s.ticket_target}, sold ${s.tickets_sold} (${pctTxt(s.ticket_target ? s.tickets_sold / s.ticket_target : null)}) · sales close ${dOf(s.locks_after).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short'})}`;
      form(dlg.querySelector('#tk-box2'), s, {prefill: pre, visitId: pre.visitId, done: (r) => {
        dlg.innerHTML = `<h2>Ticket sale saved</h2><p class="take">${esc(s.title)} (${esc(dShort(s.day))}): <b>${r.sold} of ${r.target}</b> tickets sold.</p><p class="note">The educator sees the buyer on the class.</p><div class="tools"><button type="button" class="btn red" data-tkagain="1">Sell another</button><button type="button" class="btn ghost" data-tkclose>Done</button></div>`;
        dlg.querySelector('[data-tkagain]').onclick = () => sell(pre);
      }});
    };
    sel.onchange = show; show();
  }

  // the call report: a "Sell seminar ticket" button under the CyberSales link
  function patchCallReport() {
    document.querySelectorAll('.cr-ov .cr-box:not([data-tk])').forEach((box) => {
      box.dataset.tk = '1';
      const anchor = box.querySelector('.cr-order'); if (!anchor) return;
      const sub = box.querySelector('.cr-sub'), client = sub && sub.querySelector('b') ? sub.querySelector('b').textContent.trim() : '';
      const brand = sub ? (sub.textContent.split(' · ')[1] || '').trim() : '';
      const row = (A().S.rows || []).find((r) => r.client === client && (!brand || r.brand === brand)) || (A().S.rows || []).find((r) => r.client === client);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost tk-cr';
      b.innerHTML = '🎟 Sell seminar ticket <span>record a class ticket for this salon</span>';
      b.onclick = () => sell({salon: client, account: row ? row.account : null, brand});
      anchor.after(b);
    });
  }

  const css = document.createElement('style');
  css.textContent = [
    '.tk-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem .8rem;margin:.6rem 0}',
    '.tk-form label{display:flex;flex-direction:column;gap:.2rem;font-size:.78rem;font-weight:700}.tk-form label.wide{grid-column:1/-1}',
    '.tk-form input,.tk-form select{font:inherit;font-size:.9rem;font-weight:400;padding:.45rem .5rem;border:1px solid #999;border-radius:3px;min-height:42px;width:100%;box-sizing:border-box;background:#fff}',
    '.tk-ov{position:fixed;inset:0;background:rgba(16,24,32,.55);display:flex;align-items:flex-start;justify-content:center;z-index:10000;overflow:auto;padding:4vh 10px}',
    '.tk-dlg{background:#fff;max-width:40rem;width:100%;padding:1.1rem 1.2rem 1rem;border-top:5px solid var(--red,#F9423A);box-shadow:0 18px 50px rgba(0,0,0,.3)}.tk-dlg h2{margin-top:0}',
    '.btn.tk-cr{display:flex;flex-direction:column;align-items:flex-start;width:100%;margin:.4rem 0;text-align:left}.btn.tk-cr span{font-size:.72rem;font-weight:400;color:#4A4A4A}',
    '@media (max-width:600px){.tk-form{grid-template-columns:1fr}}',
  ].join('\n');
  document.head.appendChild(css);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov) close(); });

  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => { tick = null; if (window.TCApp && A().S && A().S.me) patchCallReport(); }, 40);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCTickets = {panel, sell};
})();
