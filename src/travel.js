/* Twincare Sales Dashboard: educators' travel (away start addresses), on the Education pages.
   - Moved from the Leave page (Dec 2026): Leave is only annual, sick and unpaid leave; travel lives with the educator.
     leave.js still draws its old Travel card (#lv-away) but it is hidden here; remove awayCard() from leave.js when it is
     next edited.
   - "My start address" card under the educator's calendar: Home (set by an admin on Education › Educators) and the
     travel dates, each with the address where the day starts while away; drive times on those days start there instead
     of Home (worked out in the edu-booking edge function), then go back to Home after the last day.
   - Who can change travel: the educator; the head of education and admins for any educator (on Education › Educators,
     under the chosen educator's calendar).
   - "✈ Travelling" button on the educator's calendar opens the same pop-up. Before saving, bookings already on those days
     (their times were worked out from Home) and leave days in the range are listed; the user can change the dates or
     save anyway.
   - Calendars show "📍 <town>" on travel days: the educator's calendar, and Book an educator (so bookers can see where the
     educator is). Bookers only get the town (edu_away_public), never the street address.
   How it plugs in: educators.js is not changed. This file watches the Education pages and adds to what educators.js draws
   (the same way leave.js marks leave on the Call cycle): the 📍 tags on #edu-root calendars (month from .edu-mlab or
   .edu-cal-h; educator from "My calendar", the selected row on Educators, or #e-edu on Book an educator), the ✈ Travelling
   button in the calendar's tools, the card after the calendar, and the calendar hint text.
   window.TCTravel: load(email, from, to), placeOn(email, day), canEdit(email), open(email, opts), refresh().
   Database: edu_away, edu_away_save, edu_away_delete, edu_away_public, edu_away_check. Uses window.TCApp, TCPlaces
   (educators.js). */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dOf = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00');
  const addDays = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return iso(d); };
  const today = () => iso(new Date());
  const dShort = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});
  const dLong = (s) => dOf(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'});
  const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const esc = (s) => (A() && A().esc ? A().esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])));
  const me = () => (A() && A().S ? A().S.me : null);
  const role = () => (me() ? me().role : '');
  const isHead = () => !!me() && String(((A().S && A().S.settings) || {}).edu_head || '').toLowerCase() === me().email;
  const low = (e) => String(e || '').toLowerCase();
  const canEdit = (email) => !!me() && (low(email) === me().email || role() === 'admin' || isHead());
  const STATUS = {tentative: 'waiting for educator', confirmed: 'confirmed', move_requested: 'new date proposed'};

  // ---------- travel days per educator (town only: anyone signed in) ----------
  const pub = new Map(); // email -> [{from_day, to_day, place}]
  async function load(email, from, to) {
    const e = low(email); if (!e || !A()) return [];
    try {
      const {data, error} = await A().sb.rpc('edu_away_public', {p_email: e, p_from: addDays(from, -7), p_to: addDays(to, 7)});
      if (error) throw error;
      pub.set(e, (data || []).map((r) => ({from: String(r.from_day).slice(0, 10), to: String(r.to_day).slice(0, 10), place: r.place || 'Away'})));
    } catch (err) { /* calendars still work without travel tags */ if (!pub.has(e)) pub.set(e, []); }
    return pub.get(e);
  }
  const placeOn = (email, day) => { const r = (pub.get(low(email)) || []).find((x) => x.from <= day && x.to >= day); return r ? r.place : ''; };
  const tag = (email, day) => { const p = placeOn(email, day); return p ? `<div class="tr-tag" title="Travelling: the day starts in ${esc(p)}">📍 ${esc(p)}</div>` : ''; };
  const mini = (email, day) => { const p = placeOn(email, day); return p ? `<em class="tr-mini" title="Travelling: the day starts in ${esc(p)}">📍 ${esc(p)}</em>` : ''; };
  const line = (email, day) => { const p = placeOn(email, day); return p ? `<p class="tr-line">📍 Travelling: the educator’s day starts in <b>${esc(p)}</b>. Start times allow for the drive from there.</p>` : ''; };

  // ---------- the card under the calendar ----------
  const C = {email: '', rows: [], home: null, onChange: null, flash: ''};
  async function card(email, opts) {
    const e = low(email); if (!canEdit(e)) return '';
    C.email = e; C.onChange = (opts && opts.onChange) || C.onChange;
    const sb = A().sb, own = e === me().email;
    const [a, h] = await Promise.all([
      sb.from('edu_away').select('*').eq('email', e).gte('to_day', addDays(today(), -60)).order('from_day'),
      sb.from('educator_profiles').select('start_address').eq('email', e).maybeSingle()]);
    C.rows = a.error ? [] : a.data || [];
    C.home = h.error || !h.data ? null : h.data.start_address || null;
    const name = (opts && opts.name) || e, t = today();
    const up = C.rows.filter((r) => r.to_day >= t), past = C.rows.filter((r) => r.to_day < t);
    const row = (r) => `<tr${r.to_day < t ? ' class="tr-past"' : r.from_day <= t ? ' class="tr-now"' : ''}><td class="l">${esc(dLong(r.from_day))}</td><td class="l">${esc(dLong(r.to_day))}</td>
      <td class="l">${esc(r.address)}${r.lat == null ? '<div class="mini">No map pin: looked up when used</div>' : ''}</td><td class="l">${esc(r.note || '')}</td>
      <td class="l tr-acts">${r.to_day >= t ? `<button type="button" class="btn ghost" data-tredit="${r.id}">Edit</button>` : ''}<button type="button" class="btn ghost" data-trdel="${r.id}">Remove</button></td></tr>`;
    return `<section class="card edu-card tr-card" id="tr-card"><h2>${own ? 'My start address' : esc(name) + '’s start address'}</h2>
      <p class="note">Drive times to the first booking of the day start here. Add travel dates when ${own ? 'you work' : 'they work'} away from home: on those days the day starts at the away address, then goes back to Home automatically.</p>
      <div class="tr-home"><span class="tr-lab">🏠 Home</span><span>${C.home ? esc(C.home) : '<i>No Home address set yet.</i>'}</span>
        <span class="mini">${role() === 'admin' ? 'Change it on Education › Educators › Edit.' : 'Set by an admin: ask them to change it.'}</span></div>
      <div class="tools tr-tools"><span class="tr-lab">✈ Travelling</span><span class="sp"></span><button type="button" class="btn red" data-tradd="1">✈ Add travel dates</button></div>
      <div class="scroll"><table class="t tr-t"><thead><tr><th class="l">From</th><th class="l">To</th><th class="l">Day starts at</th><th class="l">Note</th><th class="l"></th></tr></thead><tbody>
      ${up.map(row).join('') || `<tr><td class="l" colspan="5">No travel coming up.${own ? ' Use ✈ Add travel dates when you go away.' : ''}</td></tr>`}
      ${past.length ? `<tr class="tr-sep"><td class="l" colspan="5">Past 60 days</td></tr>${past.map(row).join('')}` : ''}
      </tbody></table></div><div class="msg" id="tr-msg">${esc(flash())}</div></section>`;
  }
  const flash = () => { const t = C.flash; C.flash = ''; return t; };
  const say = (t, err) => { const m = document.getElementById('tr-msg'); if (m) { m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; } };
  const changed = () => { if (C.onChange) C.onChange(); };

  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('#tr-card button'); if (!b) return;
    const ds = b.dataset;
    if (ds.tradd) { open(C.email, {onChange: C.onChange}); return; }
    if (ds.tredit) { const r = C.rows.find((x) => x.id === Number(ds.tredit)); if (r) open(C.email, {row: r, onChange: C.onChange}); return; }
    if (ds.trdel) {
      if (!confirm('Remove these travel dates? Drive times on those days start from Home again.')) return;
      b.disabled = true;
      const {error} = await A().sb.rpc('edu_away_delete', {p_id: Number(ds.trdel)});
      if (error) { b.disabled = false; say(error.message, true); return; }
      C.flash = 'Travel dates removed.'; pub.delete(C.email); changed();
    }
  });

  // ---------- the pop-up (add or edit travel dates) ----------
  let ov = null;
  const close = () => { if (ov) { ov.remove(); ov = null; document.removeEventListener('keydown', key); } };
  const key = (e) => { if (e.key === 'Escape') close(); };
  function open(email, opts) {
    const e = low(email || (me() || {}).email); if (!canEdit(e)) return;
    opts = opts || {};
    const x = opts.row || null, own = e === me().email;
    const first = x ? x.from_day : opts.day && opts.day >= today() ? opts.day : today();
    close();
    ov = document.createElement('div'); ov.className = 'edu-ov tr-ov';
    ov.innerHTML = `<div class="edu-dlg" role="dialog" aria-modal="true" aria-labelledby="tr-h"><h2 id="tr-h">${x ? 'Change travel dates' : '✈ Travelling'}</h2>
      <p class="note">Where does ${own ? 'your' : 'the educator’s'} day start while away (hotel, guesthouse, branch)? On these dates the drive to the first booking is worked out from this address instead of Home.</p>
      <div class="edu-form"><label>First day <input type="date" id="tr-from" value="${esc(first)}"></label><label>Last day <input type="date" id="tr-to" value="${esc(x ? x.to_day : first)}"></label>
        <label class="wide">Address where the day starts <input id="tr-addr" maxlength="300" value="${esc(x ? x.address : '')}" placeholder="Start typing the hotel, guesthouse or address"></label>
        <label class="wide">Note <input id="tr-note" maxlength="300" value="${esc(x ? x.note || '' : '')}" placeholder="Optional, e.g. Cape Town roadshow"></label></div>
      <div id="tr-warn"></div><div class="msg" id="tr-dmsg"></div>
      <div class="tools edu-foot"><button type="button" class="btn red" id="tr-save">${x ? 'Save changes' : 'Save travel dates'}</button><button type="button" class="btn ghost" data-trx>Cancel</button></div></div>`;
    document.body.appendChild(ov); document.addEventListener('keydown', key);
    ov.addEventListener('click', (ev) => { if (ev.target === ov || ev.target.closest('[data-trx]')) close(); });
    const dlg = ov.querySelector('.edu-dlg'), $ = (id) => dlg.querySelector('#' + id);
    const addr = $('tr-addr');
    if (x && x.lat != null) { addr.dataset.lat = x.lat; addr.dataset.lng = x.lng; }
    if (window.TCPlaces) window.TCPlaces.attach(addr);
    const msg = (t, err) => { const m = $('tr-dmsg'); m.className = 'msg' + (err ? ' err' : ''); m.textContent = t; };
    let ok = ''; // the dates the warnings were shown for: a second tap saves anyway
    const reset = () => { ok = ''; $('tr-warn').innerHTML = ''; $('tr-save').textContent = x ? 'Save changes' : 'Save travel dates'; };
    $('tr-from').addEventListener('change', () => { if (!$('tr-to').value || $('tr-to').value < $('tr-from').value) $('tr-to').value = $('tr-from').value; reset(); });
    $('tr-to').addEventListener('change', reset);
    $('tr-save').onclick = async (ev) => {
      const btn = ev.currentTarget, from = $('tr-from').value, to = $('tr-to').value || from, a = addr.value.trim();
      if (!from) return msg('Choose the first day away.', true);
      if (to < from) return msg('The last day is before the first day.', true);
      if (!a) return msg('Type the address where the day starts.', true);
      btn.disabled = true; msg('Checking the calendar…');
      const sig = from + '|' + to;
      if (ok !== sig) {
        const {data, error} = await A().sb.rpc('edu_away_check', {p_email: e, p_from: from, p_to: to});
        if (!ov) return;
        if (error) { btn.disabled = false; return msg(error.message, true); }
        const bk = data.bookings || [], lv = (data.leave || []).map((d) => String(d).slice(0, 10)).sort();
        if (bk.length || lv.length) {
          ok = sig; btn.disabled = false; msg('');
          $('tr-warn').innerHTML = `<div class="tr-warn">
            ${bk.length ? `<h3 class="h3">Already booked on those days (${bk.length})</h3>
              <p class="note">These times were worked out from Home. Once saved, the day starts at the away address: check ${own ? 'you' : 'they'} can still get to each one in time, and move any that don’t work (tap it on the calendar › Request new date).</p>
              <ul>${bk.map((b) => `<li><b>${esc(dShort(b.day))} ${hm(b.start_min)}–${hm(b.start_min + b.duration_min)}</b> · ${esc(b.kind === 'seminar' ? b.title || 'Class' : b.salon || b.title || '')} <span class="mini">(${esc(STATUS[b.status] || b.status)})</span></li>`).join('')}</ul>` : ''}
            ${lv.length ? `<h3 class="h3">On leave on ${lv.length === 1 ? 'one of those days' : lv.length + ' of those days'}</h3><p class="note">${lv.map((d) => esc(dShort(d))).join(', ')}. Nothing can be booked on leave days, so travel isn’t needed for them: shorten the dates, or save as they are.</p>` : ''}</div>`;
          btn.textContent = 'Save anyway';
          return;
        }
      }
      msg('Saving…');
      const {error} = await A().sb.rpc('edu_away_save', {p_id: x ? x.id : null, p_email: e, p_from: from, p_to: to, p_address: a,
        p_lat: addr.dataset.lat ? Number(addr.dataset.lat) : null, p_lng: addr.dataset.lng ? Number(addr.dataset.lng) : null, p_note: $('tr-note').value});
      if (error) { btn.disabled = false; return msg(error.message, true); }
      close(); pub.delete(e);
      C.flash = `Saved. From ${dShort(from)} to ${dShort(to)} drive times start from the away address.`;
      if (opts.onChange) opts.onChange();
    };
    setTimeout(() => (x ? addr : $('tr-from')).focus(), 30);
  }

  // ---------- adding it to the Education pages ----------
  const MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const monthOf = (txt) => { const m = String(txt || '').trim().toLowerCase().match(/^([a-z]+)\s+(\d{4})$/); const i = m ? MON.indexOf(m[1]) : -1; return i < 0 ? '' : `${m[2]}-${pad(i + 1)}`; };
  const lastOf = (ym) => `${ym}-${pad(new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate())}`;
  const loaded = new Map(); // email -> 'YYYY-MM' loaded, or a promise while loading
  function want(email, ym) {
    const k = loaded.get(email);
    if (k === ym && pub.has(email)) return true;
    if (k && typeof k === 'object' && k.ym === ym) return false;
    const p = load(email, `${ym}-01`, lastOf(ym)).then(() => { loaded.set(email, ym); schedule(); });
    p.ym = ym; loaded.set(email, p);
    return false;
  }
  let cardBusy = false;
  // the educator calendar on screen: its section, whose it is and the month
  function calNow() {
    const root = document.getElementById('edu-root'), lab = root && root.querySelector('.edu-mlab'), cc = lab ? lab.closest('section') : null;
    if (!cc || !cc.querySelector('.cc-grid') || !me()) return null;
    const h2 = cc.querySelector('h2'), own = !!h2 && /^My (education )?calendar/.test(h2.textContent);
    const selRow = root.querySelector('tr.sel[data-eteam]');
    const email = own ? me().email : selRow ? low(selRow.dataset.eteam) : '';
    const name = own ? '' : selRow ? (selRow.querySelector('b') || {}).textContent || email : '';
    return email ? {cc, own, email, name, ym: monthOf(lab.textContent)} : null;
  }
  async function decorate() {
    const root = document.getElementById('edu-root'); if (!root || !me()) return;
    // Book an educator: 📍 on the month grid and a line on the chosen day
    const sel = root.querySelector('#e-edu'), grid = root.querySelector('.edu-grid'), mh = root.querySelector('.edu-cal-h b');
    if (sel && grid && mh) {
      const email = low(sel.value), ym = monthOf(mh.textContent);
      if (email && ym && want(email, ym)) {
        grid.querySelectorAll('.edu-day[data-eday]:not(.off):not([data-tr])').forEach((b) => {
          b.dataset.tr = '1'; const h = mini(email, b.dataset.eday); if (!h) return;
          const bar = b.querySelector('.edu-load'); if (bar) bar.insertAdjacentHTML('beforebegin', h); else b.insertAdjacentHTML('beforeend', h);
        });
        const on = grid.querySelector('.edu-day.on[data-eday]'), dp = root.querySelector('.edu-dp');
        if (on && dp && !dp.querySelector('.tr-line') && !on.classList.contains('off')) { const h3 = dp.querySelector('h3'); const h = line(email, on.dataset.eday); if (h && h3) h3.insertAdjacentHTML('afterend', h); }
      }
    }
    // an educator's calendar (own, or the chosen educator on Educators)
    const cal = calNow(); if (!cal || !cal.ym) return;
    const {cc, email, name, ym} = cal;
    const note = cc.querySelector('p.note');
    if (note && note.firstChild && note.firstChild.nodeType === 3 && note.firstChild.textContent.includes('on the Leave tab')) {
      note.firstChild.textContent = note.firstChild.textContent.replace('Travelling? Add an away address on the Leave tab so drive times start from there.', 'Travelling? Tap ✈ Travelling so drive times start from where you stay; 📍 marks travel days.');
    }
    if (canEdit(email)) {
      const tools = cc.querySelector('.tools');
      if (tools && !tools.querySelector('[data-trbtn]')) tools.insertAdjacentHTML('beforeend', `<button type="button" class="btn ghost" data-trbtn="${esc(email)}">✈ Travelling</button>`);
      if (!document.getElementById('tr-card') && !cardBusy) {
        cardBusy = true;
        card(email, {name, onChange: refresh}).then((html) => {
          cardBusy = false;
          const now = calNow(); // the page may have moved on while loading (another educator or month)
          if (!now || now.email !== email) { schedule(); return; }
          if (!document.getElementById('tr-card') && html) now.cc.insertAdjacentHTML('afterend', html);
        }).catch(() => { cardBusy = false; });
      }
    }
    if (!want(email, ym)) return;
    cc.querySelectorAll('.cc-grid .cc-day:not(.cc-out):not([data-tr])').forEach((c) => {
      c.dataset.tr = '1'; if (c.classList.contains('cc-off')) return;
      const n = Number((c.querySelector('.cc-dh b') || {}).textContent); if (!n) return;
      const h = tag(email, `${ym}-${pad(n)}`); const dh = c.querySelector('.cc-dh'); if (h && dh) dh.insertAdjacentHTML('afterend', h);
    });
  }
  // after a change: fetch again and draw the tags and the card afresh
  function refresh() {
    pub.clear(); loaded.clear();
    document.querySelectorAll('.tr-tag, .tr-mini, .tr-line').forEach((x) => x.remove());
    document.querySelectorAll('[data-tr]').forEach((x) => delete x.dataset.tr);
    const c = document.getElementById('tr-card'); if (c) c.remove();
    schedule();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-trbtn]'); if (b) open(b.dataset.trbtn, {onChange: refresh});
  });
  let tick = null;
  const schedule = () => { if (!tick) tick = setTimeout(() => { tick = null; decorate().catch((e) => console.warn('Travel:', e)); }, 60); };
  new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true});

  window.TCTravel = {load, placeOn, canEdit, open, refresh};

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '#lv-away{display:none!important}', // the old Travel card on the Leave page
    '.tr-tag{margin:.15rem 0 .2rem;font-size:.7rem;font-weight:700;color:#000;background:#F4EFE6;border-left:3px solid #000;padding:.1rem .35rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.tr-mini{display:block;max-width:100%;font-style:normal;font-size:.66rem;font-weight:700;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.tr-line{margin:.2rem 0 .5rem;padding:.35rem .6rem;background:#F4EFE6;border-left:4px solid #000;font-size:.85rem}',
    '.tr-home{display:flex;flex-wrap:wrap;gap:.3rem .8rem;align-items:baseline;padding:.6rem .8rem;margin:.6rem 0;background:#fff;border:1px solid #E5E5E5;border-left:5px solid #000}',
    '.tr-lab{font-weight:700;letter-spacing:.03em}.tr-tools{display:flex;align-items:center;gap:.5rem;margin-top:.8rem}.tr-tools .sp{flex:1}',
    '.tr-t .tr-past td{color:#6B6B6B}.tr-t .tr-now td:first-child{box-shadow:inset 4px 0 0 var(--red,#F9423A)}.tr-t .tr-sep td{font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#6B6B6B;background:#fafafa}',
    '.tr-acts{white-space:nowrap}.tr-acts .btn{margin:.1rem}',
    '.tr-warn{border-left:4px solid var(--red,#F9423A);background:#fff;padding:.4rem .8rem;margin:.4rem 0}.tr-warn ul{margin:.3rem 0 .6rem;padding-left:1.1rem;font-size:.88rem}',
    '@media (max-width:600px){.tr-tools{flex-wrap:wrap}.tr-tools .btn{width:100%}.tr-acts{white-space:normal}.tr-tag{font-size:.64rem;white-space:normal;overflow-wrap:anywhere;padding:.1rem .2rem}.tr-mini{white-space:normal;overflow-wrap:anywhere;font-size:.6rem}}',
  ].join('\n');
  document.head.appendChild(css);
})();
