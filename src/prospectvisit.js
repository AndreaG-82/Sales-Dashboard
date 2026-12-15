/* Twincare Sales Dashboard: visit a new prospect before it is approved (15 Dec 2026).
   - Add-prospect forms (Call cycle / Prospecting and the Salon map): a "Visiting today" tick, on by default on working days.
     After the prospect is saved, today's visit is booked for the ticked brands (database: book_new_prospect_visit), so the
     rep can check in and do the call report at the salon straight away. Not shown when adding from a call-cycle day "+",
     because that flow books the chosen day itself.
   - While a brand manager hasn't approved it, the prospect stays off the prospect lists (as before) but its visits show on
     the call cycle of the person who added it, named "… (awaiting approval)". Once approved it joins the lists as usual;
     calls count from then (Challenge). If declined, its visits are removed (database trigger).
   Must load after the Supabase library and before app.js / map.js (it hooks supabase.createClient). Uses window.TCProspects. */
(function () {
  'use strict';
  const TAG = ' (awaiting approval)';
  const saDay = () => new Date(new Date().toLocaleString('en-US', {timeZone: 'Africa/Johannesburg'})).getDay();
  const workday = () => { const d = saDay(); return d >= 1 && d <= 5; };
  let last = null;      // {code, n, at}: the visit just booked, for the "added" message
  let client = null;

  // ---------- 1. after create_prospect: book today's visit when "Visiting today" is ticked ----------
  function patch(c) {
    if (!c || c.__tcpv) return c;
    c.__tcpv = true; client = c;
    const rpc = c.rpc.bind(c);
    c.rpc = function (name, args, opts) {
      const q = rpc(name, args, opts);
      if (name !== 'create_prospect') return q;
      const box = document.getElementById('tc-vtoday');
      if (!box || !box.checked) return q;
      return Promise.resolve(q).then(async (res) => {
        if (res && !res.error && res.data) {
          try {
            const r = await rpc('book_new_prospect_visit', {p_code: res.data, p_brands: (args && args.p_brands) || []});
            if (!r.error) { last = {code: res.data, n: r.data || 0, at: Date.now()}; pend.at = 0; }
            else console.warn('Visiting today:', r.error.message);
          } catch (e) { console.warn('Visiting today:', e); }
        }
        return res;
      });
    };
    return c;
  }
  const S = window.supabase;
  if (S && typeof S.createClient === 'function' && !S.__tcpv) {
    const cc = S.createClient;
    S.createClient = function (...a) { return patch(cc.apply(this, a)); };
    S.__tcpv = true;
  }

  // ---------- 2. the tick on the add forms ----------
  const css = document.createElement('style');
  css.textContent = '.tc-vtoday{display:flex;gap:.55rem;align-items:flex-start;margin:.6rem 0;padding:.6rem .75rem;background:#F0EEE9;border-left:3px solid #F9423A;' +
    'font-size:.875rem;line-height:1.4;cursor:pointer;color:#000}.tc-vtoday input{margin:.1rem 0 0;width:1.15rem;height:1.15rem;flex:none;accent-color:#DA291C}' +
    '.tc-vtoday b{display:block;font-weight:700}.tc-vtoday small{display:block;color:#4A4A4A;font-size:.8125rem}';
  (document.head || document.documentElement).appendChild(css);
  const tickHtml = '<label class="tc-vtoday"><input type="checkbox" id="tc-vtoday" checked><span><b>Visiting today</b>' +
    '<small>Puts today’s visit on your call cycle for the ticked brands, so you can check in and do the call report now.</small></span></label>';
  function addTick() {
    if (!workday() || document.getElementById('tc-vtoday')) return;
    // Call cycle / Prospecting: the "Add a prospect" form (not the edit form, not the call-cycle day "+" flow)
    const h = document.getElementById('pr-t');
    if (h && /^Add a prospect$/i.test(h.textContent.trim()) && !document.querySelector('[data-cpnew]')) {
      const box = h.closest('.cr-box, [role="dialog"], .cr-ov') || document, fs = box.querySelector('.pf-brands');
      if (fs) { fs.insertAdjacentHTML('afterend', tickHtml); return; }
    }
    // Salon map: the add-a-prospect sheet
    const mb = document.querySelector('.mp-brands');
    if (mb && document.getElementById('mp-fs')) mb.insertAdjacentHTML('afterend', tickHtml);
  }

  // ---------- 3. "added" messages mention today's visit ----------
  function fixToast() {
    if (!last || Date.now() - last.at > 20000 || !last.n) return;
    for (const id of ['cr-toast', 'mp-toast']) {
      const t = document.getElementById(id); if (!t) continue;
      const s = t.textContent || '';
      if (/call cycle: check in/.test(s) || /Today’s visit is booked/.test(s)) continue;
      const m = s.match(/^Sent (.+?) to the brand manager for approval\./);
      if (m) t.textContent = `Sent ${m[1]} for approval. Today’s visit is on your call cycle: check in and do the call report there. It joins your prospect list once approved.`;
      else if (/^(Prospect added|Added)\b/.test(s)) t.textContent = s.replace(/\s*Book a visit[^.]*\.?/, '') + ' Today’s visit is booked on your call cycle.';
    }
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; addTick(); fixToast(); }); })
    .observe(document.documentElement, {childList: true, subtree: true, characterData: true});

  // ---------- 4. call cycle: my waiting prospects show by name, with their brands; kept off the lists ----------
  const pend = {at: 0, rows: [], loading: null};
  async function pendingRows() {
    if (!client) return [];
    if (pend.at && Date.now() - pend.at < 30000) return pend.rows;
    if (pend.loading) return pend.loading;
    pend.loading = (async () => {
      try { const {data, error} = await client.rpc('my_pending_prospect_brands'); if (!error) { pend.rows = data || []; pend.at = Date.now(); } } catch (e) { /* keep the last list */ }
      return pend.rows;
    })();
    try { return await pend.loading; } finally { pend.loading = null; }
  }
  function wrapPX() {
    const px = window.TCProspects;
    if (!px || px.__pv) return !!px;
    const ol = px.load, lf = px.listFor;
    px.load = async function (...a) {
      const r = await ol.apply(this, a);
      try {
        for (const {code, brand} of await pendingRows()) {
          const p = px.get(code); if (!p) continue;
          if (!p.brands.includes(brand)) p.brands.push(brand);
          if (p.approval === 'pending' && !p.__pv) { p.name = String(p.name || code) + TAG; p.__pv = true; }
        }
      } catch (e) { console.warn('Waiting prospects:', e); }
      return r;
    };
    // the prospect lists keep only approved prospects (rule since 15 Dec); waiting ones show through their visits
    px.listFor = function (...a) { return lf.apply(this, a).filter((p) => p.approval !== 'pending'); };
    px.__pv = true;
    return true;
  }
  const boot = () => { if (!wrapPX()) { let n = 0; const t = setInterval(() => { if (wrapPX() || ++n > 40) clearInterval(t); }, 500); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.TCProspectVisit = {pendingRows, refresh: () => { pend.at = 0; }, last: () => last};
})();
