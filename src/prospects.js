/* Twincare Sales Dashboard: prospect accounts.
   Salons that aren't customers yet, added by anyone (reps, managers, executives, admins) for their own brands. Each gets a
   code (PRSP-0001…) and is booked, reported and noted exactly like a client: visits (client_visits), call reports with
   Book next appointment, notes and follow-ups (client_notes) all use the prospect code as the account.
   - Call cycle: "＋ Add prospect" and a "Prospect accounts" card (visits.js draws them); prospect visits are marked PROSPECT.
   - Prospect page (pop-up): details, brands, rep, every visit with its call outcome, notes (add by brand), reopen, and
     "Close as Won or Lost": Won asks for the Sage Evolution account number. If that account is already in the sales extract
     the prospect's visits, call reports and notes move to it straight away; if not, the prospect waits as Won and links
     automatically when the account first appears in a sales extract load (database: close_prospect, link_won_prospects).
     Lost takes an optional reason, saved as a note.
   - Prospect visits count as calls seen; the scorecard keeps them out of the strike rate.
   - Visibility (database): reps see the prospects they added or that are on their rep codes; managers, executives and
     admins see prospects on their brands. Prospect visits are not held by the monthly plan lock.
   Uses window.TCApp, TCVisits. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const RX = /^PRSP-\d+$/;
  const isCode = (a) => RX.test(String(a || ''));
  const pad = (n) => String(n).padStart(2, '0');
  const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const dOf = (s) => new Date(s + 'T00:00:00');
  const short = (s) => dOf(s).toLocaleDateString('en-ZA', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});
  const stamp = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}); };
  const TASK_IC = {'Placed order': '🛒', 'Sold promotion': '🏷️', 'Sold line extensions': '➕', 'Booked education': '📅', 'Completed education': '🎓'};
  const ST_LABEL = {done: 'Visited', missed: 'Missed', resched: 'Rescheduled', plan: 'Planned'};
  const TAG = '<em class="vp-tag">PROSPECT</em>';

  // ---------- data ----------
  const D = {list: [], by: new Map(), at: 0, loading: null};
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
  // cached for a minute; a failure never stops the call cycle (prospects just don't show)
  async function load(force) {
    if (!force && D.at && Date.now() - D.at < 60000) return D.list;
    if (D.loading) return D.loading;
    D.loading = (async () => {
      try {
        const sb = A().sb;
        const [ps, bs] = await Promise.all([pageAll(() => sb.from('prospects').select('*').order('code')), pageAll(() => sb.from('prospect_brands').select('code,brand').order('code').order('brand'))]);
        const m = new Map(); for (const b of bs) { if (!m.has(b.code)) m.set(b.code, []); m.get(b.code).push(b.brand); }
        D.list = ps.map((p) => ({...p, brands: m.get(p.code) || []}));
        D.by = new Map(D.list.map((p) => [p.code, p])); D.at = Date.now();
      } catch (e) { console.warn('Prospects not loaded:', e && e.message); }
      return D.list;
    })();
    try { return await D.loading; } finally { D.loading = null; }
  }
  const get = (code) => D.by.get(code) || null;
  const name = (code) => (D.by.get(code) || {}).name || null;
  const myBrands = () => [...new Set(A().S.rows.map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
  const repOf = (code) => { if (!code) return ''; const r = A().S.rows.find((x) => x.rep_code === code); return r ? r.rep : code; };
  const repLabel = (p) => repOf(p.rep_code) || p.owner_name || p.owner_email || '';
  // brands a visit to this prospect can be for: its brands the user works on
  const brandsFor = (code) => { const p = D.by.get(code); if (!p) return []; const mine = new Set(myBrands()); const bs = p.brands.filter((b) => mine.has(b)); return bs.length ? bs : p.brands.slice(); };
  // in the current view: brand chip and (for managers) the chosen rep
  function inView(p, person) {
    const {S} = A(), fb = S.f && S.f.brand;
    if (fb && !p.brands.includes(fb)) return false;
    if (person && repOf(p.rep_code) !== person) return false;
    return true;
  }
  const scope = (person) => new Map(D.list.filter((p) => inView(p, person)).map((p) => [p.code, p.name]));
  const listFor = (person) => D.list.filter((p) => inView(p, person)).sort((a, b) => (a.status !== 'open') - (b.status !== 'open') || a.name.localeCompare(b.name));

  // ---------- toast (shares the call report's toast) ----------
  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 5000);
  }
  // ---------- pop-up ----------
  function modal(html) {
    const ov = document.createElement('div');
    ov.className = 'cr-ov pr-ov';
    ov.innerHTML = `<div class="cr-box pr-box" role="dialog" aria-modal="true" aria-labelledby="pr-t">${html}</div>`;
    document.body.appendChild(ov);
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.cal.vcal')) close(); };
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    document.addEventListener('keydown', key);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    return {ov, box: ov.querySelector('.pr-box'), close};
  }

  // ---------- add / edit form ----------
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function repsFor(brands) {
    const set = new Set(brands), m = new Map();
    for (const r of A().S.rows) if (r.rep_code && r.rep_code !== 'NOREP' && set.has(r.brand) && !m.has(r.rep_code)) m.set(r.rep_code, r.rep);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
  }
  function formHtml(p) {
    const {S, esc} = A(), mgr = S.me.role !== 'rep', mine = myBrands();
    const all = [...new Set([...mine, ...(p ? p.brands : [])])].sort((a, b) => a.localeCompare(b));
    const sel = new Set(p ? p.brands : S.f.brand ? [S.f.brand] : mine.length === 1 ? mine : []);
    const v = (k) => esc(p && p[k] ? p[k] : '');
    return `<label class="cr-f">Salon name <span>required</span><input id="pf-name" maxlength="120" value="${v('name')}" autocomplete="off" placeholder="e.g. Studio Hair Rosebank"></label>
      <div id="pf-dupe" class="pf-dupe" aria-live="polite"></div>
      <fieldset class="cr-tasks pf-brands"><legend>Brands being pitched</legend>${all.map((b) => `<label><input type="checkbox" value="${esc(b)}" ${sel.has(b) ? 'checked' : ''}><span>${esc(b)}</span></label>`).join('') || '<p class="cr-info">You have no brands yet.</p>'}</fieldset>
      ${mgr ? `<label class="cr-f">Rep <span>whose prospect this is: that rep sees it and can book it. Leave on “Me” to keep it with you.</span><select id="pf-rep"><option value="">Me (no rep)</option>${repsFor(all).map(([c, n]) => `<option value="${esc(c)}" ${p && p.rep_code === c ? 'selected' : ''}>${esc(n)} (${esc(c)})</option>`).join('')}</select></label>` : ''}
      <div class="pf-two"><label class="cr-f">Contact person<input id="pf-contact" maxlength="120" value="${v('contact')}" autocomplete="off"></label>
        <label class="cr-f">Phone<input id="pf-phone" type="tel" maxlength="40" value="${v('phone')}" autocomplete="off"></label></div>
      <div class="pf-two"><label class="cr-f">Email<input id="pf-email" type="email" maxlength="160" value="${v('email')}" autocomplete="off"></label>
        <label class="cr-f">Area / suburb<input id="pf-area" maxlength="120" value="${v('area')}" autocomplete="off"></label></div>
      <label class="cr-f">About the salon <span>e.g. brands they use now, size, what the owner is interested in</span><textarea id="pf-details" rows="3" maxlength="2000">${v('details')}</textarea></label>`;
  }
  function readForm(box) {
    const val = (id) => { const el = box.querySelector('#' + id); return el ? el.value.trim() : ''; };
    return {p_name: val('pf-name'), p_brands: [...box.querySelectorAll('.pf-brands input:checked')].map((i) => i.value), p_contact: val('pf-contact'), p_phone: val('pf-phone'),
      p_email: val('pf-email'), p_area: val('pf-area'), p_details: val('pf-details'), p_rep_code: val('pf-rep') || null};
  }
  function checkForm(f) {
    if (f.p_name.length < 2) return 'Type the salon name.';
    if (!f.p_brands.length) return 'Tick at least one brand.';
    if (f.p_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.p_email)) return 'That email address doesn’t look right.';
    return '';
  }
  // live warning when the salon may already be a customer or a prospect
  function bindDupe(box, self) {
    const {S, esc} = A(), inp = box.querySelector('#pf-name'), out = box.querySelector('#pf-dupe');
    if (!inp || !out) return;
    const run = () => {
      const q = norm(inp.value);
      if (q.length < 3) { out.innerHTML = ''; return; }
      const cust = new Map(); for (const r of S.rows) if (!cust.has(r.account) && norm(r.client).includes(q)) cust.set(r.account, r.client);
      const pros = D.list.filter((p) => p.code !== self && norm(p.name).includes(q));
      const c = [...cust].slice(0, 4), pr = pros.slice(0, 4);
      out.innerHTML = c.length || pr.length ? `<b>Check first:</b> ${c.map(([a, n]) => `${esc(n)} (customer ${esc(a)})`).concat(pr.map((p) => `${esc(p.name)} (prospect ${esc(p.code)}${p.status !== 'open' ? ', ' + p.status : ''})`)).join(' · ')}` : '';
    };
    let t; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 200); }); run();
  }

  async function openAdd(opts = {}) {
    await load();
    const {box, close} = modal(`<div class="cr-h"><span class="vp-banner">Prospect account</span><h3 id="pr-t">Add a prospect</h3>
        <p class="cr-sub">A salon that isn’t a customer yet. Once added, book visits with 📅 in <b>Prospect accounts</b> on the Call cycle.</p></div>
      ${formHtml(null)}<p class="cr-err" id="pr-err" aria-live="polite"></p>
      <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-pa="close">Cancel</button><button type="button" class="btn red" data-pa="save">Save prospect</button></div>`);
    bindDupe(box, null);
    const first = box.querySelector('#pf-name'); if (first) setTimeout(() => first.focus(), 30);
    box.querySelector('[data-pa="close"]').onclick = close;
    box.querySelector('[data-pa="save"]').onclick = async (e) => {
      const f = readForm(box), bad = checkForm(f), err = box.querySelector('#pr-err');
      if (bad) { err.textContent = bad; return; }
      e.target.disabled = true; err.textContent = '';
      const {data: code, error} = await A().sb.rpc('create_prospect', f);
      if (error) { e.target.disabled = false; err.textContent = 'Not saved: ' + error.message; return; }
      await load(true);
      close();
      toast(`Prospect added: ${f.p_name} (${code}). Book a visit with 📅 in Prospect accounts.`);
      if (opts.onSaved) opts.onSaved(code);
    };
  }

  // ---------- prospect page ----------
  async function openPanel(code, opts = {}) {
    await load(true);
    if (!D.by.get(code)) { toast('That prospect isn’t available to you.', true); return; }
    const {S, sb, esc, ymLabel} = A();
    const {box, close} = modal('<div class="tc-loading">Loading prospect…</div>');
    let mode = 'view';
    const changed = () => { if (opts.onChange) opts.onChange(); };
    const canWrite = (p) => S.me.role !== 'rep' || p.owner_email === S.me.email || S.rows.some((r) => r.rep_code === p.rep_code);
    async function paint(msg, bad) {
      const p = D.by.get(code); if (!p) { close(); return; }
      let vs = [], ns = [];
      try {
        [vs, ns] = await Promise.all([
          pageAll(() => sb.from('client_visits').select('*').eq('account', code).order('visit_date', {ascending: false}).order('id')),
          pageAll(() => sb.from('client_notes').select('*').eq('account', code).order('created_at', {ascending: false}).order('id'))]);
      } catch (e) { msg = 'Could not load visits and notes: ' + e.message; bad = true; }
      if (!document.body.contains(box)) return;
      const open = p.status === 'open', write = canWrite(p) && p.status !== 'converted';
      const stOf = (v) => (window.TCVisits ? window.TCVisits.status(v) : v.visited ? 'done' : 'plan');
      const head = `<div class="cr-h"><span class="vp-banner">Prospect account</span>${p.status === 'closed' ? '<span class="pr-st">Lost</span>' : p.status === 'won' ? `<span class="pr-st pr-st-ok">Won · waiting for ${esc(p.evolution_account || '')}</span>` : p.status === 'converted' ? '<span class="pr-st pr-st-ok">Won · linked to customer</span>' : ''}
        <h3 id="pr-t">${esc(p.name)}</h3><p class="cr-sub">${esc(p.code)} · ${esc(p.brands.join(', '))} · Rep: ${esc(repLabel(p)) || '–'} · added ${esc(stamp(p.created_at))} by ${esc(p.owner_name || p.owner_email)}</p></div>`;
      const note = msg ? `<p class="${bad ? 'cr-err' : 'cr-info cr-ok'}" aria-live="polite">${esc(msg)}</p>` : '';
      if (mode === 'edit') {
        box.innerHTML = `${head}${formHtml(p)}<p class="cr-err" id="pr-err" aria-live="polite"></p>
          <div class="cr-act"><span class="sp"></span><button type="button" class="btn ghost" data-pp="cancel">Cancel</button><button type="button" class="btn red" data-pp="save">Save changes</button></div>`;
        bindDupe(box, code);
        box.querySelector('[data-pp="cancel"]').onclick = () => { mode = 'view'; paint(); };
        box.querySelector('[data-pp="save"]').onclick = async (e) => {
          const f = readForm(box), badf = checkForm(f), err = box.querySelector('#pr-err');
          if (badf) { err.textContent = badf; return; }
          e.target.disabled = true; err.textContent = '';
          const {error} = await sb.rpc('update_prospect', {p_code: code, ...f});
          if (error) { e.target.disabled = false; err.textContent = 'Not saved: ' + error.message; return; }
          await load(true); mode = 'view'; changed(); paint('Details saved.');
        };
        return;
      }
      const link = (t, href) => (t ? `<a href="${href}">${esc(t)}</a>` : '<span class="sub">–</span>');
      const det = `<div class="pr-det">
          <div><span>Contact</span>${p.contact ? esc(p.contact) : '<span class="sub">–</span>'}</div>
          <div><span>Phone</span>${link(p.phone, 'tel:' + encodeURIComponent(p.phone || ''))}</div>
          <div><span>Email</span>${link(p.email, 'mailto:' + encodeURIComponent(p.email || ''))}</div>
          <div><span>Area</span>${p.area ? esc(p.area) : '<span class="sub">–</span>'}</div>
          ${p.details ? `<div class="pr-wide"><span>About the salon</span>${esc(p.details)}</div>` : ''}
          ${p.status === 'won' ? `<div class="pr-wide"><span>Evolution account</span><b>${esc(p.evolution_account || '')}</b>: not in the dashboard’s sales data yet. This prospect links to it automatically, with its visits, call reports and notes, when the account first appears in a sales extract.</div>` : ''}
          ${p.status === 'converted' ? `<div class="pr-wide"><span>Customer</span>Linked to <b>${esc(p.converted_to)}</b> on ${esc(stamp(p.converted_at))}; its visits, call reports and notes moved to the customer. <button type="button" class="lnk" data-pp="customer">Open the customer →</button></div>` : ''}
        </div>`;
      const vrows = vs.map((v) => {
        const st = stOf(v), t = (v.tasks || []).map((x) => `${TASK_IC[x] || ''} ${esc(x)}`).join(' · ');
        return `<tr><td class="l">${esc(short(v.visit_date))}${v.original_date ? `<div class="mini">was ${esc(short(v.original_date))}</div>` : ''}</td><td class="l">${esc(v.brand || '')}</td><td class="l"><span class="st st-${st}">${ST_LABEL[st]}</span>${v.followup_of ? '<div class="mini">↪ next appointment</div>' : ''}</td>
          <td class="l mini">${t ? t + '<br>' : ''}${v.call_note ? esc(v.call_note) : ''}${v.follow_up ? `<br><b>Follow-up:</b> ${esc(v.follow_up)}` : ''}${!t && !v.call_note && !v.follow_up ? (v.visited ? 'Ticked, no report' : '–') : ''}</td><td class="l mini">${esc(v.planned_name || v.planned_by)}</td></tr>`;
      }).join('');
      const nrows = ns.map((n) => `<li><div class="mini">${esc(stamp(n.created_at))} · ${esc(n.brand || '')} · ${esc(n.kind)} · ${esc(n.author_name || n.author_email)}</div>${esc(n.body)}</li>`).join('');
      const accOpts = (() => { const m = new Map(); for (const r of S.rows) if (!m.has(r.account)) m.set(r.account, r.client); return [...m].sort((a, b) => a[1].localeCompare(b[1])); })();
      box.innerHTML = `${head}${note}${det}
        <h4 class="pr-h">Visits <span>${vs.length}</span></h4>
        <p class="cr-info">${open ? 'Book visits with 📅 in <b>Prospect accounts</b> on the Call cycle. Click a visit there to complete its call report and book the next appointment.' : 'This prospect is closed, so no new visits can be booked from the Call cycle.'}</p>
        <div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Brand</th><th class="l">Status</th><th class="l">Call outcome</th><th class="l">By</th></tr></thead><tbody>${vrows || '<tr><td class="l" colspan="5">No visits yet.</td></tr>'}</tbody></table></div>
        <h4 class="pr-h">Notes <span>${ns.length}</span></h4>
        ${p.status !== 'converted' ? `<div class="pr-addnote"><select id="pn-brand" aria-label="Brand for the note">${p.brands.map((b) => `<option ${S.f.brand === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
          <textarea id="pn-body" rows="2" maxlength="4000" placeholder="Add a note about this prospect"></textarea><button type="button" class="btn" data-pp="note">Add note</button></div>` : ''}
        <ul class="pr-notes">${nrows || '<li class="sub">No notes yet. Call notes and follow-ups from call reports show here too.</li>'}</ul>
        ${write && open ? `<div class="pr-conv" hidden><h4 class="pr-h">Close this prospect</h4>
          <div class="pr-out" role="radiogroup" aria-label="Outcome"><label><input type="radio" name="pr-out" value="won"><span><b>Won</b> · the salon opened an account</span></label><label><input type="radio" name="pr-out" value="lost"><span><b>Lost</b> · not interested for now</span></label></div>
          <div class="pr-won" hidden><label class="cr-f">Evolution account number <span>as opened in Evolution. If it isn’t in the dashboard yet, the prospect links automatically when the account first appears in a sales extract.</span>
            <input id="pc-acc" list="pc-list" placeholder="e.g. ABCD01" autocomplete="off" maxlength="20"></label><datalist id="pc-list">${accOpts.map(([a, n]) => `<option value="${esc(a)}">${esc(n)}</option>`).join('')}</datalist><small id="pc-who"></small></div>
          <div class="pr-lost" hidden><label class="cr-f">Reason <span>optional; saved as a note on the prospect</span><textarea id="pc-why" rows="2" maxlength="500" placeholder="e.g. Happy with current supplier, try again in March"></textarea></label></div>
          <div class="pr-convrow"><button type="button" class="btn red" data-pp="close-save" disabled>Close prospect</button></div></div>` : ''}
        <p class="cr-err" id="pr-err" aria-live="polite"></p>
        <div class="cr-act">${write ? (open ? '<button type="button" class="btn ghost" data-pp="edit">Edit details</button><button type="button" class="btn ghost" data-pp="conv-open">Close as Won or Lost…</button>' : p.status === 'closed' || p.status === 'won' ? '<button type="button" class="btn ghost" data-pp="reopen">Reopen</button>' : '') : ''}
          <span class="sp"></span><button type="button" class="btn red" data-pp="close">Close</button></div>`;
      const err = (t) => { const el = box.querySelector('#pr-err'); if (el) el.textContent = t; };
      const on = (k, fn) => { const b = box.querySelector(`[data-pp="${k}"]`); if (b) b.onclick = fn; };
      on('close', close);
      on('edit', () => { mode = 'edit'; paint(); });
      on('customer', () => { close(); A().openClient(p.converted_to); });
      on('conv-open', (e) => { const c = box.querySelector('.pr-conv'); if (c) { c.hidden = false; e.target.hidden = true; const i = c.querySelector('#pc-acc'); if (i) i.focus(); } });
      const accIn = box.querySelector('#pc-acc'), whyIn = box.querySelector('#pc-why'), saveC = box.querySelector('[data-pp="close-save"]');
      const outcome = () => { const r = box.querySelector('input[name="pr-out"]:checked'); return r ? r.value : ''; };
      const accHit = () => { const a = (accIn ? accIn.value : '').trim().toUpperCase(); return {a, hit: accOpts.find(([x]) => x.toUpperCase() === a), ok: /^[A-Z0-9]{2,20}$/.test(a)}; };
      const syncClose = () => {
        const o = outcome(), w = box.querySelector('.pr-won'), l = box.querySelector('.pr-lost'); if (!w) return;
        w.hidden = o !== 'won'; l.hidden = o !== 'lost';
        const {a, hit, ok} = accHit(), who = box.querySelector('#pc-who');
        who.className = hit || !a ? '' : ok ? 'pr-wait' : 'bad';
        who.textContent = !a ? '' : hit ? `Customer: ${hit[1]} (${hit[0]}). Its history moves there straight away.` : ok ? `${a} isn’t in the dashboard yet: the prospect will link automatically when it appears in a sales extract.` : 'Letters and numbers only.';
        saveC.disabled = !(o === 'lost' || (o === 'won' && ok));
        saveC.textContent = o === 'won' ? (hit ? 'Close as Won and move history' : 'Close as Won') : o === 'lost' ? 'Close as Lost' : 'Close prospect';
      };
      box.querySelectorAll('input[name="pr-out"]').forEach((r) => { r.onchange = () => { syncClose(); const f = outcome() === 'won' ? accIn : whyIn; if (f) f.focus(); }; });
      if (accIn) accIn.oninput = syncClose;
      on('note', async (e) => {
        const body = (box.querySelector('#pn-body').value || '').trim(), brand = box.querySelector('#pn-brand').value;
        if (!body) return err('Type the note first.');
        e.target.disabled = true; err('');
        const {error} = await sb.from('client_notes').insert({account: code, month: thisMonth(), kind: 'Note', body, author_email: String(S.me.email || '').toLowerCase(), author_name: S.me.full_name || null, brand});
        if (error) { e.target.disabled = false; return err('Not saved: ' + error.message); }
        paint('Note added.');
      });
      const setStatus = async (st, done) => {
        const {error} = await sb.rpc('set_prospect_status', {p_code: code, p_status: st});
        if (error) return err('Not saved: ' + error.message);
        await load(true); changed(); paint(done);
      };
      on('reopen', () => setStatus('open', 'Prospect reopened.'));
      on('close-save', async (e) => {
        const o = outcome(), {a, hit, ok} = accHit();
        if (o === 'won' && !ok) return err('Type the Evolution account number (letters and numbers only).');
        if (o === 'won' && hit && !confirm(`Close ${p.name} as Won and link it to ${hit[1]} (${hit[0]})?\n\nIts ${vs.length} visit${vs.length === 1 ? '' : 's'} and ${ns.length} note${ns.length === 1 ? '' : 's'} move to the customer. This can’t be undone from the dashboard.`)) return;
        if (o === 'won' && !hit && !confirm(`Close ${p.name} as Won with Evolution account ${a}?\n\nIt links to that account, with its visits and notes, when ${a} first appears in a sales extract. Check the number: a wrong one links to the wrong customer. Until then you can reopen it.`)) return;
        e.target.disabled = true; err('');
        const {data, error} = await sb.rpc('close_prospect', {p_code: code, p_outcome: o, p_account: o === 'won' ? a : null, p_reason: o === 'lost' && whyIn ? whyIn.value.trim() : null});
        if (error) { e.target.disabled = false; return err('Not closed: ' + error.message); }
        await load(true); changed();
        const r = data || {};
        if (o === 'lost') return paint('Closed as Lost.' + (whyIn && whyIn.value.trim() ? ' The reason is saved as a note.' : ''));
        if (!r.linked) return paint(`Closed as Won. It links to ${r.account} automatically when that account appears in a sales extract.`);
        paint(`Closed as Won and linked to ${hit ? hit[1] : r.account}: ${r.visits || 0} visit${r.visits === 1 ? '' : 's'} and ${r.notes || 0} note${r.notes === 1 ? '' : 's'} moved.${r.not_moved ? ` ${r.not_moved} visit${r.not_moved === 1 ? '' : 's'} stayed here because the customer already had a visit that day.` : ''}${r.brands_not_bought ? ` History for ${r.brands_not_bought} shows on the customer once they buy that brand.` : ''}`);
      });
    }
    paint();
  }

  // ---------- call reports on prospect visits: show the name and mark them ----------
  function patchReport(ov) {
    if (ov.dataset.pr) return;
    const b = ov.querySelector('.cr-sub b'); if (!b) return;
    const code = b.textContent.trim();
    ov.dataset.pr = '1';
    if (!isCode(code)) return;
    b.textContent = name(code) || code;
    if (!name(code)) load(true).then(() => { if (name(code)) b.textContent = name(code); });
    b.insertAdjacentHTML('afterend', ' ' + TAG);
    const h = ov.querySelector('.cr-h'); if (h) h.insertAdjacentHTML('afterbegin', '<span class="vp-banner">Prospect account</span>');
    for (const sp of ov.querySelectorAll('.cr-f > span')) sp.textContent = sp.textContent.replace("on the client's notes", 'on the prospect’s notes').replace(' on the client and shown on the Follow-up page', ' on the prospect (see its page)');
    ov.querySelectorAll('[data-cr="fu-page"]').forEach((x) => {
      const nb = document.createElement('button'); nb.type = 'button'; nb.className = 'lnk'; nb.textContent = 'Open the prospect’s page →';
      nb.onclick = () => { const c = ov.querySelector('[data-cr="close"]'); if (c) c.click(); else ov.remove(); openPanel(code); };
      x.replaceWith(nb);
    });
  }
  function patchRows() {
    const {esc} = A();
    for (const a of document.querySelectorAll('#vp-card a[data-prosp]')) {
      const tr = a.closest('tr'); if (!tr || tr.dataset.prs) continue;
      tr.dataset.prs = '1';
      const p = D.by.get(a.dataset.prosp), mini = tr.querySelector('.mini'); if (!p || !mini) continue;
      if (p.status === 'closed') mini.innerHTML = mini.innerHTML.replace('<b>Closed</b>', '<b>Lost</b>');
      if (p.status === 'won') mini.insertAdjacentHTML('beforeend', ` · <b>Won · waiting for ${esc(p.evolution_account || '')}</b>`);
      if (p.status === 'converted') mini.innerHTML = mini.innerHTML.replace('<b>Customer', '<b>Won · customer');
    }
  }
  function patchToast() {
    const el = document.getElementById('cr-toast');
    if (!el || !/PRSP-\d+/.test(el.textContent)) return;
    el.textContent = el.textContent.replace(/PRSP-\d+/g, (c) => name(c) || c);
  }

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = '.pr-box{max-width:720px}.vp-banner{display:inline-block;background:#F9423A;color:#fff;font-size:.68rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:.15rem .5rem;border-radius:2px;margin:0 .4rem .35rem 0}' +
    '.pr-st{display:inline-block;background:#000;color:#fff;font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:.15rem .5rem;border-radius:2px}.pr-st-ok{background:#1f5c2e}' +
    '.pr-det{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem .9rem;margin:.2rem 0 .8rem;font-size:.9rem}.pr-det span{display:block;font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#4A4A4A}.pr-det .pr-wide{grid-column:1/-1}.pr-det a{color:#000}' +
    '.pr-h{margin:.9rem 0 .3rem;font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;border-bottom:2px solid #000;padding-bottom:.2rem}.pr-h span{font-weight:400;color:#4A4A4A;margin-left:.3rem}' +
    '.pr-notes{list-style:none;margin:.3rem 0 .6rem;padding:0;max-height:16rem;overflow:auto}.pr-notes li{border-bottom:1px solid #E5E5E5;padding:.4rem 0;font-size:.88rem;white-space:pre-wrap}' +
    '.pr-addnote{display:flex;gap:.4rem;align-items:stretch;flex-wrap:wrap}.pr-addnote textarea{flex:1 1 14rem;font:inherit;font-size:16px;padding:.4rem;border:1px solid #999;border-radius:3px}.pr-addnote select{font:inherit;font-size:16px;max-width:12rem}' +
    '.pr-convrow{display:flex;gap:.4rem;flex-wrap:wrap}.pr-convrow input{flex:1 1 14rem;font:inherit;font-size:16px;padding:.45rem;border:1px solid #999;border-radius:3px}.pr-conv small{display:block;margin-top:.25rem;color:#1f5c2e}.pr-conv[hidden]{display:none}' +
    '.pr-out{display:flex;flex-direction:column;gap:.3rem;margin:.2rem 0 .6rem}.pr-out label{display:flex;gap:.55rem;align-items:center;min-height:40px;padding:.3rem .6rem;border:1px solid #E5E5E5;border-radius:4px;cursor:pointer;font-size:.9rem}.pr-out input{width:20px;height:20px;accent-color:#F9423A;margin:0}.pr-out label:has(input:checked){border-color:#000}' +
    '.pr-conv small.pr-wait{color:#6b5000}.pr-conv small.bad{color:#a1150e}.pr-won[hidden],.pr-lost[hidden]{display:none}' +
    '.pr-box .cr-f input,.pr-box .cr-f select,.pr-box .cr-f textarea{font-size:16px}.pf-two{display:grid;grid-template-columns:1fr 1fr;gap:0 .7rem}.pf-dupe{font-size:.8rem;color:#a1150e;margin:-.4rem 0 .5rem;min-height:0}' +
    '.pf-brands{display:grid;grid-template-columns:repeat(auto-fill,minmax(11rem,1fr));gap:0 .6rem}.pf-brands legend{grid-column:1/-1}' +
    '@media (max-width:600px){.pr-det,.pf-two{grid-template-columns:1fr}.pr-box{padding:12px}}';
  document.head.appendChild(css);

  // ---------- hooks ----------
  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!window.TCApp || !A().S || !A().S.me) return;
      const app = A();
      if (!app.__prw && typeof app.openClient === 'function') { // a prospect code opened anywhere goes to its prospect page
        const o = app.openClient; app.openClient = function (acc, ...rest) { return isCode(acc) ? openPanel(acc) : o.call(this, acc, ...rest); }; app.__prw = true;
      }
      document.querySelectorAll('.cr-ov:not(.pr-ov)').forEach(patchReport);
      patchRows();
      patchToast();
    }, 30);
  }).observe(document.body, {childList: true, subtree: true, characterData: true});

  window.TCProspects = {load, isCode, get, name, brandsFor, scope, listFor, repLabel, openPanel, openAdd};
})();
