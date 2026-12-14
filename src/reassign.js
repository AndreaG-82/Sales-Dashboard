/* Reps page (managers and admins only; was "No rep", then "Assign reps").
   The one place to decide which rep each client line counts for. Everything is saved with one Save button:
   - Change the rep on any line (RPC save_rep_changes -> reassign_rep / assign_rep, tables rep_reassignments and
     rep_assignments). Kept and re-applied on every extract publish until changed back.
   - Share an account between several reps for a brand (RPC set_split_reps, table rep_split_picks). At the next extract
     publish each ticked rep gets their own copy of the client ("<account>-<rep code>") with only the sales invoiced under
     their own rep code; rep codes not ticked stay on the main line. The admin's processing reads the ticks through RPC
     split_picks_for_publish (hooked onto TCProcess.processExtract below).
   The client dashboard has no rep card any more; for managers and admins it links to this page instead. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  const RA = {list: null, asg: new Set(), picks: new Map(), loading: null, extra: null, busy: false};
  const canEdit = () => { const a = A(); return !!(a && a.S && a.S.me && (a.S.me.role === 'admin' || a.S.me.role === 'manager')); };
  const isSplitRow = (r) => /\s–\s.+\([A-Za-z0-9]+\)$/.test(String(r.client || '')) && String(r.account || '').includes('-');
  const headOf = (acc) => { const s = String(acc || ''), i = s.lastIndexOf('-'); return i > 0 ? s.slice(0, i) : s; };
  const keyOf = (brand, account) => brand + '|' + account;
  const unkey = (k) => { const i = k.indexOf('|'); return [k.slice(0, i), k.slice(i + 1)]; };

  const css = document.createElement('style');
  css.textContent = `#ra-card td{vertical-align:top}#ra-card select{max-width:15rem}
  .ra-tag{display:inline-block;font-size:.68rem;font-weight:700;padding:1px 6px;border-radius:3px;background:var(--red,#d0021b);color:#fff;margin-right:.3rem;vertical-align:1px}
  .ra-chg-t{background:#000}.ra-sh-t{background:#6b6b6b}tr.ra-chg td{background:#fff4c2}
  .ra-f input[type=search]{flex:1 1 16rem;min-width:12rem}
  .ra-bar{position:sticky;bottom:0;z-index:5;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;background:#fff;border-top:2px solid #000;padding:.6rem 0;margin-top:.6rem}
  .ra-bar input{flex:1 1 16rem;min-width:10rem}.ra-bar .msg{flex-basis:100%;margin:0}
  .ra-was{font-size:.72rem;color:#4a4a4a;margin-top:.15rem}
  .ra-share{margin-top:.3rem}.ra-share summary{cursor:pointer;font-size:.78rem;font-weight:700;padding:.25rem 0;min-height:32px;display:flex;align-items:center}
  .ra-share summary:focus-visible{outline:3px solid var(--red,#d0021b);outline-offset:1px}
  .ra-checks{display:flex;flex-direction:column;gap:.15rem;max-height:14rem;overflow:auto;padding:.3rem .4rem;border:1px solid #ddd;border-radius:4px;background:#fafafa;margin:.2rem 0}
  .ra-checks label{display:flex;gap:.4rem;align-items:center;font-size:.8rem;white-space:normal;min-height:30px}
  .ra-link{margin-top:.6rem}.ra-link a{font-weight:700}
  @media (max-width:700px){#ra-card table.t td{white-space:normal}#ra-card select{max-width:none;width:100%}}`;
  document.head.appendChild(css);

  // ---------- data ----------
  async function load(force) {
    if (RA.loading && !force) return RA.loading;
    RA.loading = (async () => {
      const {sb} = A();
      const [r, x, g, p] = await Promise.all([sb.from('rep_reassignments').select('*').order('assigned_at', {ascending: false}),
        RA.extra ? Promise.resolve({data: RA.extra}) : sb.rpc('brand_extra_reps'), sb.from('rep_assignments').select('brand,account'),
        sb.from('rep_split_picks').select('*').order('rep_code')]);
      if (r.error) throw r.error;
      RA.picks = new Map();
      ((p && p.data) || []).forEach((z) => { const k = keyOf(z.brand, z.account); if (!RA.picks.has(k)) RA.picks.set(k, []); RA.picks.get(k).push(z); });
      RA.list = new Map((r.data || []).map((z) => [keyOf(z.brand, z.account), z]));
      RA.asg = new Set(((g && g.data) || []).map((z) => keyOf(z.brand, z.account)));
      RA.extra = x && !x.error && Array.isArray(x.data) ? x.data : [];
      return RA.list;
    })().catch((e) => { console.warn('Reps:', e); RA.list = RA.list || new Map(); RA.extra = RA.extra || []; return RA.list; });
    return RA.loading;
  }
  // every rep of a brand: codes with client lines plus cheat-sheet codes of the brand with none yet
  function repsOf(brand) {
    const {S} = A(), m = new Map();
    for (const r of S.rows) if (r.brand === brand && r.rep_code !== 'NOREP' && !isSplitRow(r)) m.set(r.rep_code, r.rep);
    for (const r of S.rows) if (r.brand === brand && isSplitRow(r) && !m.has(r.rep_code)) m.set(r.rep_code, String(r.rep));
    for (const x of RA.extra || []) if (x.brand === brand && !m.has(x.rep_code)) m.set(x.rep_code, x.rep_name || x.rep_code);
    return [...m].sort((a, b) => String(a[1]).localeCompare(String(b[1])) || a[0].localeCompare(b[0]));
  }
  const evoOf = (r) => {
    const k = keyOf(r.brand, r.account), z = RA.list && RA.list.get(k);
    if (z) return {code: z.extract_rep_code, rep: z.extract_rep || z.extract_rep_code};
    return RA.asg.has(k) ? {code: 'NOREP', rep: 'No rep'} : {code: r.rep_code, rep: r.rep};
  };
  const copiesOf = (brand, account) => A().S.rows.filter((r) => r.brand === brand && isSplitRow(r) && headOf(r.account) === account);
  const savedPicks = (k) => (RA.picks.get(k) || []).map((x) => x.rep_code);

  // ---------- Reps page ----------
  const PAGE = 100;
  const T = {q: '', st: '', rep: '', shown: PAGE, pending: new Map(), share: new Map(), open: new Set(), reason: '', msg: '', err: false};
  const ST = [['', 'All'], ['norep', 'No rep'], ['changed', 'Changed here'], ['shared', 'Shared between reps'], ['evolution', 'Rep from Evolution']];

  // the lines shown: every client line, except reps' own rows of an account shared here (summed up on the account's line);
  // a shared account whose main line has no sales left gets one line built from the reps' rows
  function buildLines() {
    const {S} = A(), inBrand = (b) => !S.f.brand || b === S.f.brand, myBrands = new Set(S.rows.map((r) => r.brand));
    const out = [], have = new Set();
    for (const r of S.rows) {
      if (!inBrand(r.brand)) continue;
      if (isSplitRow(r) && RA.picks.has(keyOf(r.brand, headOf(r.account)))) continue;
      out.push(r); have.add(keyOf(r.brand, r.account));
    }
    for (const k of RA.picks.keys()) {
      if (have.has(k)) continue;
      const [brand, account] = unkey(k);
      if (!inBrand(brand) || !myBrands.has(brand)) continue;
      const cps = copiesOf(brand, account);
      out.push({virtual: true, brand, account, client: cps.length ? String(cps[0].client).replace(/\s–\s.*$/, '') : account,
        rep: 'Shared', rep_code: 'SHARED', prev_fy: cps.reduce((a, r) => a + r.prev_fy, 0), cy: cps.reduce((a, r) => a + r.cy, 0)});
    }
    return out;
  }
  const statusOf = (r) => {
    const k = keyOf(r.brand, r.account);
    if (r.virtual || RA.picks.has(k) || isSplitRow(r)) return 'shared';
    if (RA.list.has(k) || RA.asg.has(k)) return 'changed';
    return r.rep_code === 'NOREP' ? 'norep' : 'evolution';
  };
  const pickNames = (k) => (RA.picks.get(k) || []).map((x) => x.rep_name || x.rep_code);

  async function renderReps(main) {
    const {S, esc, rand, cnt, brandChips, bindChips} = A();
    if (!canEdit()) { main.innerHTML = '<div class="card"><h2>Reps</h2><p class="note">Only managers and admins can open the Reps page.</p></div>'; return; }
    main.innerHTML = '<div class="tc-loading">Loading client lines…</div>';
    await load(true);
    if (S.tab !== 'norep') return;
    const lines = buildLines();
    const counts = {}; lines.forEach((r) => { const s = statusOf(r); counts[s] = (counts[s] || 0) + 1; });
    const noRepValue = lines.filter((r) => statusOf(r) === 'norep').reduce((a, r) => a + r.cy, 0);
    const repNames = [...new Set(lines.filter((r) => !r.virtual).map((r) => r.rep).concat([...RA.picks.values()].flat().map((x) => x.rep_name || x.rep_code)))]
      .filter(Boolean).sort((a, b) => a.localeCompare(b));
    if (T.rep && !repNames.includes(T.rep)) T.rep = '';
    main.innerHTML = `
      <section><p class="sub">Every client line for the brands you manage. Change a rep in the list, or tick several reps to share an account, then press <b>Save changes</b> once. Your changes are kept and re-applied every time a new extract is published.</p></section>
      ${brandChips([...new Set(S.rows.map((r) => r.brand))].sort())}
      <section class="kpis">
        <div class="kpi"><div class="kl">Client lines</div><div class="kv">${cnt(lines.length)}</div><div class="ks">${esc(S.f.brand || 'All my brands')}</div></div>
        <div class="kpi"><div class="kl">No rep</div><div class="kv">${cnt(counts.norep || 0)}</div><div class="ks">${rand(noRepValue)} this year</div></div>
        <div class="kpi"><div class="kl">Changed here</div><div class="kv">${cnt(counts.changed || 0)}</div><div class="ks">Rep set by a manager or admin</div></div>
        <div class="kpi"><div class="kl">Shared between reps</div><div class="kv">${cnt(counts.shared || 0)}</div><div class="ks">Each rep gets their own invoiced sales</div></div>
      </section>
      <section class="card" id="ra-card"><h2>Reps by client</h2>
        <div class="filters ra-f">
          <input type="search" id="ra-q" placeholder="Search client, account or rep" value="${esc(T.q)}" autocomplete="off">
          <label>Rep <select id="ra-rep"><option value="">All reps</option>${repNames.map((p) => `<option ${p === T.rep ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        </div>
        <div class="chips" role="group" aria-label="Show">${ST.map(([k, l]) => `<button type="button" data-rst="${k}" class="${T.st === k ? 'on' : ''}">${l} <span>${cnt(k ? counts[k] || 0 : lines.length)}</span></button>`).join('')}</div>
        <p class="note"><b>No rep</b>: more than one rep code in Evolution, so the line counts for no one until you pick a rep. <b>Shared between reps</b>: each ticked rep gets their own row for the client with only the sales invoiced under their rep code; it takes effect when the next extract is published.</p>
        <p class="note" id="ra-n"></p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Client</th><th class="l">Brand</th><th class="sec">Prev FY</th><th>This year</th><th class="l">Rep</th></tr></thead><tbody id="ra-body"></tbody></table></div>
        <div class="tools" id="ra-more-w"></div>
        <div class="ra-bar"><input type="text" id="ra-why" maxlength="300" placeholder="Reason for these changes (optional), e.g. area moved to Sam" value="${esc(T.reason)}">
          <button class="btn ghost" id="ra-clear">Discard</button><button class="btn red" id="ra-save">Save changes</button><span class="msg" id="ra-msg"></span></div>
      </section>`;
    const redraw = () => renderReps(main);
    bindChips(main, () => { T.shown = PAGE; redraw(); });
    main.querySelectorAll('[data-rst]').forEach((b) => b.onclick = () => { T.st = b.dataset.rst; T.shown = PAGE; main.querySelectorAll('[data-rst]').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    let tq; document.getElementById('ra-q').oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => { T.q = e.target.value; T.shown = PAGE; draw(); }, 250); };
    document.getElementById('ra-rep').onchange = (e) => { T.rep = e.target.value; T.shown = PAGE; draw(); };
    document.getElementById('ra-why').oninput = (e) => { T.reason = e.target.value; };
    document.getElementById('ra-clear').onclick = () => { const n = T.pending.size + T.share.size; if (!n || confirm(`Discard ${n} unsaved change${n === 1 ? '' : 's'}?`)) { T.pending.clear(); T.share.clear(); T.msg = ''; draw(); } };
    document.getElementById('ra-save').onclick = () => saveAll(redraw);
    const body = document.getElementById('ra-body');
    const mark = (tr, k) => tr.classList.toggle('ra-chg', T.pending.has(k) || T.share.has(k));
    body.addEventListener('change', (e) => {
      const sel = e.target.closest('select.ra-sel');
      if (sel) {
        const k = keyOf(sel.dataset.b, sel.dataset.a); T.msg = '';
        if (sel.value === sel.dataset.cur) T.pending.delete(k); else T.pending.set(k, {brand: sel.dataset.b, account: sel.dataset.a, rep_code: sel.value});
        mark(sel.closest('tr'), k); bar(); return;
      }
      const box = e.target.closest('input.ra-pk');
      if (box) {
        const det = box.closest('details'), k = det.dataset.k; T.msg = '';
        const codes = [...det.querySelectorAll('input.ra-pk:checked')].map((i) => i.value).sort();
        const was = savedPicks(k).slice().sort();
        if (codes.join(',') === was.join(',')) T.share.delete(k); else T.share.set(k, codes);
        det.querySelector('summary').textContent = shareLabel(codes.length);
        mark(det.closest('tr'), k); bar();
      }
    });
    body.addEventListener('toggle', (e) => { const det = e.target; if (det.tagName !== 'DETAILS' || !det.dataset.k) return; if (det.open) T.open.add(det.dataset.k); else T.open.delete(det.dataset.k); }, true);
    const shareLabel = (n) => n ? `Shared with ${n} rep${n === 1 ? '' : 's'}` : 'Share with several reps';
    function shareBox(r) {
      const k = keyOf(r.brand, r.account), saved = savedPicks(k), picked = new Set(T.share.has(k) ? T.share.get(k) : saved);
      const cps = copiesOf(r.brand, r.account), live = new Set(cps.map((x) => x.rep_code));
      const waiting = saved.some((c) => !live.has(c)) || [...live].some((c) => !saved.includes(c));
      const state = !saved.length ? '' : waiting ? 'Saved; takes effect when the next extract is published.' : 'In effect.';
      return `<details class="ra-share" data-k="${esc(k)}" ${T.open.has(k) ? 'open' : ''}><summary>${shareLabel(picked.size)}</summary>
        <div class="ra-checks">${repsOf(r.brand).map(([c, n]) => `<label><input type="checkbox" class="ra-pk" value="${esc(c)}" ${picked.has(c) ? 'checked' : ''}>${esc(n)} (${esc(c)})</label>`).join('')}</div>
        <div class="ra-was">Untick everyone and save to stop sharing.</div></details>
        ${state || cps.length ? `<div class="ra-was">${esc(state)}${cps.length ? ' Own rows now: ' + cps.map((x) => esc(x.rep) + ' ' + rand(x.cy)).join(', ') + '.' : ''}</div>` : ''}`;
    }
    function repCell(r) {
      if (isSplitRow(r)) return `<span class="ra-tag ra-sh-t">Shared</span>${esc(r.rep)}<div class="ra-was">This rep’s own row, set automatically by rep code.</div>`;
      const k = keyOf(r.brand, r.account), st = statusOf(r), evo = evoOf(r), z = RA.list.get(k);
      const pend = T.pending.get(k), val = pend ? pend.rep_code : r.rep_code;
      const sel = r.virtual ? `<div><span class="ra-tag ra-sh-t">Shared</span>${esc(pickNames(k).join(', '))}</div>` :
        `<select class="ra-sel" data-b="${esc(r.brand)}" data-a="${esc(r.account)}" data-cur="${esc(r.rep_code)}" aria-label="Rep for ${esc(r.client)} ${esc(r.brand)}">${evo.code === 'NOREP' ? `<option value="NOREP" ${val === 'NOREP' ? 'selected' : ''}>No rep</option>` : ''}${repsOf(r.brand).map(([c, n]) => `<option value="${esc(c)}" ${c === val ? 'selected' : ''}>${esc(n)} (${esc(c)})${c === evo.code ? ' · Evolution' : ''}</option>`).join('')}</select>
        <div class="ra-was">${st === 'norep' ? '<span class="ra-tag">No rep</span>More than one rep code in Evolution' : z ? `<span class="ra-tag ra-chg-t">Changed</span>Evolution: ${esc(evo.rep)} · by ${esc(z.assigned_by)}${z.reason ? ' · ' + esc(z.reason) : ''}` : RA.asg.has(k) ? '<span class="ra-tag ra-chg-t">Changed</span>Was No rep in Evolution' : 'From Evolution'}</div>`;
      return sel + shareBox(r);
    }
    function draw() {
      const q = T.q.trim().toLowerCase();
      const hits = lines.filter((r) => {
        const k = keyOf(r.brand, r.account), names = pickNames(k);
        return (!T.st || statusOf(r) === T.st) && (!T.rep || r.rep === T.rep || names.includes(T.rep)) &&
          (!q || [r.client, r.account, r.rep, r.rep_code, ...names].some((v) => String(v || '').toLowerCase().includes(q)));
      }).sort((a, b) => String(a.client).localeCompare(String(b.client)) || a.brand.localeCompare(b.brand));
      const page = hits.slice(0, T.shown);
      document.getElementById('ra-n').textContent = `Showing ${cnt(page.length)} of ${cnt(hits.length)} client lines${T.st ? ' (' + ST.find((x) => x[0] === T.st)[1] + ')' : ''}${T.rep ? ' for ' + T.rep : ''}.`;
      body.innerHTML = page.map((r) => {
        const k = keyOf(r.brand, r.account);
        return `<tr class="${T.pending.has(k) || T.share.has(k) ? 'ra-chg' : ''}"><td class="l">${r.virtual ? esc(r.client) : `<a href="#" data-open="${esc(r.account)}">${esc(r.client)}</a>`}<div class="mini">${esc(r.account)}</div></td><td class="l">${esc(r.brand)}</td><td class="sec">${rand(r.prev_fy)}</td><td>${rand(r.cy)}</td><td class="l">${repCell(r)}</td></tr>`;
      }).join('') || '<tr><td class="l" colspan="5">No client lines match. Clear the search or pick another filter.</td></tr>';
      body.querySelectorAll('[data-open]').forEach((a) => a.onclick = (e) => { e.preventDefault(); A().openClient(a.dataset.open); });
      document.getElementById('ra-more-w').innerHTML = hits.length > page.length ? `<button class="btn ghost" id="ra-more">Show ${cnt(Math.min(PAGE, hits.length - page.length))} more</button>` : '';
      const more = document.getElementById('ra-more'); if (more) more.onclick = () => { T.shown += PAGE; draw(); };
      bar();
    }
    function bar() {
      const n = T.pending.size + T.share.size, sv = document.getElementById('ra-save'), m = document.getElementById('ra-msg');
      sv.textContent = n ? `Save ${n} change${n === 1 ? '' : 's'}` : 'Save changes'; sv.disabled = !n;
      document.getElementById('ra-clear').hidden = !n;
      if (T.msg) { m.className = 'msg' + (T.err ? ' err' : ''); m.textContent = T.msg; } else { m.className = 'msg'; m.textContent = n ? 'Unsaved changes are highlighted.' : ''; }
    }
    draw();
  }

  async function saveAll(redraw) {
    const {sb, reload} = A();
    const nRep = T.pending.size, shares = [...T.share.entries()];
    if ((!nRep && !shares.length) || RA.busy) return;
    const single = shares.filter(([, c]) => c.length === 1).map(([k]) => unkey(k).reverse().join(' '));
    if (single.length && !confirm(`Only one rep is ticked to share ${single.join(', ')}. That rep’s invoiced sales move to their own row and everything else stays on the main line. Continue?`)) return;
    RA.busy = true;
    const sv = document.getElementById('ra-save'), m = document.getElementById('ra-msg');
    sv.disabled = true; m.className = 'msg'; m.textContent = 'Saving…';
    const done = [], errs = [];
    try {
      if (nRep) {
        const {data, error} = await sb.rpc('save_rep_changes', {p_changes: [...T.pending.values()], p_reason: T.reason.trim() || null});
        if (error) throw error;
        if (data.saved) done.push(`${data.saved} rep change${data.saved === 1 ? '' : 's'}`);
        ((data && data.errors) || []).forEach((x) => errs.push(`${x.account} ${x.brand} (${x.error})`));
        T.pending.clear();
      }
      let ok = 0;
      for (const [k, codes] of shares) {
        const [brand, account] = unkey(k);
        const {error} = await sb.rpc('set_split_reps', {p_brand: brand, p_account: account, p_codes: codes});
        if (error) errs.push(`${account} ${brand} (${error.message})`); else { ok++; T.share.delete(k); }
      }
      if (ok) done.push(`${ok} shared account${ok === 1 ? '' : 's'} (takes effect at the next extract publish)`);
      T.msg = (done.length ? 'Saved ' + done.join(' and ') + '.' : '') + (errs.length ? ` ${errs.length} not saved: ${errs.join('; ')}` : '');
      T.err = errs.length > 0; if (!errs.length) T.reason = '';
      await load(true); if (nRep) await reload();
    } catch (e) { T.msg = 'Not saved: ' + (e.message || e); T.err = true; }
    finally { RA.busy = false; }
    await redraw();
  }
  if (window.TCPlan2) window.TCPlan2.renderNoRep = renderReps;

  // ---------- client dashboard: a pointer to the Reps page (no rep controls here) ----------
  function addClientLink(main) {
    const {S} = A();
    const card = [...main.querySelectorAll('section.card')].find((s) => { const h = s.querySelector('h2'); return h && h.textContent.trim() === 'Brands for this client'; });
    if (!card || card.querySelector('.ra-link')) return;
    const p = document.createElement('p'); p.className = 'note ra-link';
    p.innerHTML = 'To change this client’s rep or share it between reps, use the <a href="#">Reps</a> page.';
    p.querySelector('a').onclick = (e) => { e.preventDefault(); T.q = S.client || ''; T.st = ''; T.rep = ''; T.shown = PAGE; S.tab = 'norep'; A().render(); window.scrollTo(0, 0); };
    card.appendChild(p);
  }

  // ---------- wiring ----------
  let t = null;
  function scan() {
    const app = A(); if (!app || !app.S || !app.S.me || !canEdit()) return;
    const S = app.S;
    const tabBtn = document.querySelector('button[data-tab="norep"]');
    if (tabBtn && tabBtn.textContent !== 'Reps') tabBtn.textContent = 'Reps';
    const main = document.getElementById('main'); if (!main) return;
    if (S.tab === 'clients' && S.client) addClientLink(main);
  }
  function schedule() { clearTimeout(t); t = setTimeout(() => { try { scan(); } catch (e) { console.warn('Reps:', e); } }, 120); }
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true});
  schedule();
  // extract processing: pass the ticked reps to the processor (outermost wrapper, after the other add-ons' hooks)
  (function hookProcess() {
    const P = window.TCProcess;
    if (!P || !P.processExtract || !P.processExtract.rsHooked) return setTimeout(hookProcess, 200);
    if (P.processExtract.pkHooked) return;
    const orig = P.processExtract;
    P.processExtract = async function (opts) {
      try {
        const {data, error} = await A().sb.rpc('split_picks_for_publish');
        if (error) throw error;
        opts.splitPicks = data || [];
      } catch (e) { throw new Error('Could not read the reps ticked to split accounts (' + (e.message || e) + '). Try again.'); }
      return orig.apply(this, arguments);
    };
    Object.assign(P.processExtract, {pkHooked: true, rsHooked: true, sepHooked: true, csHooked: true});
  })();
  window.TCReassign = {load, repsOf};
})();
