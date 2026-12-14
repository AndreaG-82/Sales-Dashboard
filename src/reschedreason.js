/* Twincare Sales Dashboard: a reason is required whenever a visit date is changed (↻ Change date).
   Picking the new day in the change-date calendar opens a small box asking why the visit is being moved. The reason is
   sent with the date change (client_visits.reschedule_reason); the database logs it in visit_reschedules (old date,
   new date, reason, who, when) for the 6pm daily email, and refuses any date change without a reason.
   Works alongside visits.js (which owns the calendar and the save) and uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const MIN = 3, MAX = 500;
  let pending = null, last = null;
  const dOf = (s) => new Date(s + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short'});

  // add the waiting reason to the next client_visits update that changes visit_date (visits.js: move())
  function wrapClient() {
    const sb = A() && A().sb;
    if (!sb || sb.__rr) return;
    const from = sb.from.bind(sb);
    sb.from = (t, ...rest) => {
      const q = from(t, ...rest);
      if (t !== 'client_visits' || !q || typeof q.update !== 'function') return q;
      const up = q.update.bind(q);
      q.update = (patch, ...more) => {
        if (!pending || !patch || typeof patch !== 'object' || !('visit_date' in patch)) return up(patch, ...more);
        const b = up({...patch, reschedule_reason: pending}, ...more);
        pending = null;
        if (b && typeof b.then === 'function') { // remember the result so an error can be shown here too
          const then = b.then.bind(b);
          b.then = (ok, bad) => then((r) => { last = r; return ok ? ok(r) : r; }, bad);
        }
        return b;
      };
      return q;
    };
    sb.__rr = true;
  }

  // picking a day in the change-date calendar: ask for the reason first (capture phase, ahead of visits.js)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.cal.vcal [data-vday]');
    if (!b || b.disabled || !window.TCApp) return;
    const cal = b.closest('.cal.vcal');
    if (!/^Change visit date/.test(cal.getAttribute('aria-label') || '')) return; // adding dates needs no reason
    e.preventDefault(); e.stopPropagation();
    ask(b, cal);
  }, true);

  function ask(b, cal) {
    const {esc} = A();
    if (document.querySelector('.rr-ov')) return;
    const day = b.dataset.vday;
    const head = (cal.querySelector('.vcal-head b') || {}).textContent || '';
    const was = head.replace(/^Change\s+/, '').replace(/\s*\(originally[^)]*\)/, '').replace(/\s*to…\s*$/, '').trim();
    const client = (cal.querySelector('.vcal-cl') || {}).textContent || '';
    const mv = document.querySelector('.vmove[aria-expanded="true"]');
    const vid = mv ? Number(mv.dataset.vmove) : null;
    const ov = document.createElement('div');
    ov.className = 'rr-ov vcal'; // "vcal" keeps the open calendar from closing while this box is in use
    ov.innerHTML = `<div class="rr-box" role="dialog" aria-modal="true" aria-labelledby="rr-t">
      <h3 id="rr-t">Why is this visit moving?</h3>
      <p class="rr-sub"><b>${esc(client)}</b><br>${was ? esc(was) + ' → ' : 'New date: '}<b>${esc(short(day))}</b></p>
      <label class="rr-f" for="rr-in">Reason <span>Required. It goes in tonight’s 6pm summary email to the rep and the brand’s managers and admins.</span></label>
      <textarea id="rr-in" rows="3" maxlength="${MAX}" placeholder="e.g. Owner away this week, asked for next Tuesday"></textarea>
      <p class="rr-err" id="rr-err" aria-live="polite"></p>
      <div class="rr-act"><button type="button" class="btn ghost" data-rr="x">Cancel</button><button type="button" class="btn red" data-rr="ok" disabled>Save new date</button></div></div>`;
    document.body.appendChild(ov);
    const inp = ov.querySelector('#rr-in'), ok = ov.querySelector('[data-rr="ok"]'), err = ov.querySelector('#rr-err');
    const valid = () => inp.value.trim().length >= MIN;
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }; // closes this box only, not the calendar
    document.addEventListener('keydown', key, true);
    ov.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === ov) close(); });
    inp.oninput = () => { ok.disabled = !valid(); err.textContent = ''; };
    inp.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && valid()) ok.click(); };
    ov.querySelector('[data-rr="x"]').onclick = close;
    ok.onclick = async () => {
      if (!valid()) { err.textContent = `Please type a reason (at least ${MIN} characters).`; return; }
      if (typeof b.onclick !== 'function') { err.textContent = 'The calendar was closed. Cancel, then use ↻ on the visit again.'; return; }
      ok.disabled = true; inp.disabled = true; ok.textContent = 'Saving…'; err.textContent = '';
      wrapClient();
      pending = inp.value.trim().slice(0, MAX); last = null;
      let threw = null;
      try { await b.onclick.call(b, {stopPropagation() {}, preventDefault() {}}); } catch (x) { threw = x; } // visits.js saves and repaints
      pending = null;
      let saved = !!(last && !last.error);
      if (vid) { // confirm against the database
        const {data} = await A().sb.from('client_visits').select('visit_date').eq('id', vid).maybeSingle();
        saved = !!data && data.visit_date === day;
      }
      if (saved) { close(); return; }
      ok.disabled = false; inp.disabled = false; ok.textContent = 'Save new date';
      err.textContent = 'Not saved: ' + ((last && last.error && last.error.message) || (threw && threw.message) || 'the date was not changed. Please try again.');
    };
    setTimeout(() => inp.focus(), 30);
  }

  const css = document.createElement('style');
  css.textContent = '.rr-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9998;padding:12px}' +
    '.rr-box{background:#fff;color:#111;border-radius:6px;border-top:4px solid var(--red,#F9423A);width:100%;max-width:460px;max-height:92vh;overflow:auto;padding:16px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.3)}' +
    '.rr-box h3{margin:0;font-size:1.05rem;text-transform:uppercase;letter-spacing:.04em}.rr-sub{margin:.3rem 0 .7rem;font-size:.9rem;color:#4A4A4A;line-height:1.4}' +
    '.rr-f{display:flex;flex-direction:column;gap:.2rem;font-size:.8rem;font-weight:700;margin:0 0 .3rem}.rr-f span{font-weight:400;color:#666}' +
    '.rr-box textarea{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:.5rem;border:1px solid #999;border-radius:3px;resize:vertical}' +
    '.rr-box textarea:focus{outline:2px solid var(--red,#F9423A);outline-offset:1px}.rr-err{color:#a1150e;font-size:.85rem;min-height:1em;margin:.3rem 0}' +
    '.rr-act{display:flex;justify-content:flex-end;gap:.5rem;flex-wrap:wrap}.rr-act .btn{min-height:40px}' +
    '@media (max-width:600px){.rr-box{padding:14px}.rr-act .btn{flex:1}}';
  document.head.appendChild(css);
})();
