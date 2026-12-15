/* Twincare Sales Dashboard: prospect stage, photos and brand-manager approval (Dec 2026).
   Plugs in without changing other files:
   - Prospect page (prospects.js, .pr-ov): a Stage card (1 Identify · 2 Introduction · 3 Prospect · 4 Education · 5 Present ·
     6 Business meeting, with dated history; database: set_prospect_stage, prospect_stage_log) and a Photos card with three
     slots (Store front, Retail area, Other), each from the camera or the gallery. Photos are shrunk on the phone (longest side
     1600 px, JPEG) and kept in the private storage bucket prospect-photos (database: set_prospect_photo / remove_prospect_photo).
   - Call report (callreport.js, .cr-ov) on a prospect visit: a Stage picker that saves straight away (source 'call').
   - Approval: every new prospect (and every brand added to one) waits for a manager of that brand (database trigger on
     prospect_brands; email from the prospect-approval edge function). The Prospecting tab shows "Waiting for your approval"
     (with a count badge on the tab) and "Your new leads" (waiting / declined with the reason). Review opens a card with the
     details, stage and photos: approve the ticked brands, or decline them with a reason (database: decide_prospect_brands).
   - Email links: ?prospect=PRSP-0001&review=1 opens the review card after sign-in; ?prospect=PRSP-0001 opens the prospect.
   - Adding a prospect while approval is on: the "added" messages (form and map) say it was sent for approval.
   Uses window.TCApp, TCProspects. */
(() => {
  'use strict';
  const A = () => window.TCApp, PX = () => window.TCProspects;
  const STAGES = [[1, 'Identify'], [2, 'Introduction'], [3, 'Prospect'], [4, 'Education'], [5, 'Present'], [6, 'Business meeting']];
  const stageName = (n) => (STAGES.find(([k]) => k === Number(n)) || [0, ''])[1];
  const SLOTS = [['store', 'Store front'], ['retail', 'Retail area'], ['other', 'Other']];
  const BUCKET = 'prospect-photos';
  const ready = () => !!(window.TCApp && A().S && A().S.me);
  const esc = (s) => A().esc(s);
  const isCode = (c) => /^PRSP-\d{1,8}$/.test(String(c || ''));
  const dShort = (s) => (s ? new Date(s).toLocaleDateString('en-ZA', {day: 'numeric', month: 'short', year: 'numeric'}) : '');
  const dTime = (s) => (s ? new Date(s).toLocaleString('en-ZA', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '');

  function toast(t, err) {
    let el = document.getElementById('cr-toast');
    if (!el) { el = document.createElement('div'); el.id = 'cr-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.className = err ? 'err show' : 'show';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 7000);
  }

  // ---------- who can change a prospect (asked once per prospect) ----------
  const editCache = new Map();
  async function canEdit(code) {
    if (editCache.has(code)) return editCache.get(code);
    const {data, error} = await A().sb.rpc('can_edit_prospect', {p_code: code});
    const ok = !error && data === true; editCache.set(code, ok); return ok;
  }

  // ---------- photos ----------
  const urls = new Map(); // storage path -> data: URL (the site only shows data: images)
  async function photoUrl(path) {
    if (urls.has(path)) return urls.get(path);
    const {data, error} = await A().sb.storage.from(BUCKET).download(path);
    if (error) throw error;
    const u = await readData(data); urls.set(path, u); return u;
  }
  const readData = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the photo')); r.readAsDataURL(blob); });
  async function shrink(file) {
    if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Pick a photo.');
    try {
      const img = new Image();
      await new Promise(async (res, rej) => { img.onload = res; img.onerror = () => rej(new Error('decode')); img.src = await readData(file); });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
      if (blob && blob.size) return blob;
    } catch (e) { /* fall through */ }
    if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= 6 * 1024 * 1024) return file;
    throw new Error('This photo can’t be read on this device. Try another photo, or take it with the camera.');
  }
  async function uploadPhoto(code, slot, file) {
    const {sb} = A();
    const blob = await shrink(file);
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${code}/${slot}-${Date.now()}.${ext}`;
    const {error} = await sb.storage.from(BUCKET).upload(path, blob, {contentType: blob.type || 'image/jpeg', upsert: false});
    if (error) throw error;
    const {data: old, error: e2} = await sb.rpc('set_prospect_photo', {p_code: code, p_slot: slot, p_path: path});
    if (e2) { sb.storage.from(BUCKET).remove([path]).catch(() => {}); throw e2; }
    if (old) sb.storage.from(BUCKET).remove([old]).catch(() => {});
    return path;
  }
  function viewer(src, title) {
    const ov = document.createElement('div'); ov.className = 'pp-view'; ov.dataset.ciOwn = '1';
    ov.innerHTML = `<figure><img src="${esc(src)}" alt="${esc(title)}"><figcaption>${esc(title)} <button type="button" class="btn">Close</button></figcaption></figure>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('button')) close(); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(ov);
  }

  // Photos card: el gets filled; edit = can add/replace/remove
  async function photosCard(el, code, edit) {
    const {sb} = A();
    el.className = 'pp-card pp-photos';
    el.innerHTML = '<h4 class="pr-h">Photos</h4><p class="sub">Loading photos…</p>';
    const {data: rows, error} = await sb.from('prospect_photos').select('*').eq('code', code);
    if (!el.isConnected) return;
    if (error) { el.innerHTML = `<h4 class="pr-h">Photos</h4><p class="cr-err">Could not load photos: ${esc(error.message)}</p>`; return; }
    const by = new Map((rows || []).map((r) => [r.slot, r]));
    el.innerHTML = `<h4 class="pr-h">Photos <span>${by.size} of 3</span></h4>
      ${edit ? '<p class="sub pp-tip">Take each photo with the camera or pick it from the gallery. Photos are made smaller before they upload.</p>' : ''}
      <div class="pp-grid">${SLOTS.map(([k, t]) => { const r = by.get(k); return `<figure class="pp-slot${r ? ' has' : ''}" data-slot="${k}">
        <button type="button" class="pp-img" ${r ? '' : 'disabled'} aria-label="${r ? 'View ' + esc(t) : esc(t) + ': no photo yet'}">${r ? '<span class="pp-load">…</span>' : '<span class="pp-ph" aria-hidden="true">📷</span>'}</button>
        <figcaption><b>${esc(t)}</b>${r ? `<small>${esc(r.uploaded_name || r.uploaded_by || '')} · ${esc(dShort(r.uploaded_at))}</small>` : '<small>No photo yet</small>'}</figcaption>
        ${edit ? `<div class="pp-btns"><label class="btn ghost pp-pick">📷 Camera<input type="file" accept="image/*" capture="environment" data-up="${k}"></label><label class="btn ghost pp-pick">🖼 Gallery<input type="file" accept="image/*" data-up="${k}"></label>${r ? `<button type="button" class="lnk pp-rm" data-rm="${k}">Remove</button>` : ''}</div>` : ''}
        <p class="pp-msg" aria-live="polite"></p></figure>`; }).join('')}</div>`;
    for (const [k, t] of SLOTS) {
      const r = by.get(k), fig = el.querySelector(`[data-slot="${k}"]`); if (!r || !fig) continue;
      const b = fig.querySelector('.pp-img');
      photoUrl(r.path).then((u) => { if (!b.isConnected) return; b.innerHTML = `<img src="${esc(u)}" alt="${esc(t)}">`; b.onclick = () => viewer(u, t); })
        .catch(() => { if (b.isConnected) b.innerHTML = '<span class="pp-ph" title="Could not load">⚠</span>'; });
    }
    if (!edit) return;
    el.querySelectorAll('input[data-up]').forEach((inp) => inp.onchange = async () => {
      const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
      const fig = inp.closest('.pp-slot'), msg = fig.querySelector('.pp-msg');
      fig.classList.add('busy'); msg.className = 'pp-msg'; msg.textContent = 'Uploading…';
      try { await uploadPhoto(code, inp.dataset.up, f); await photosCard(el, code, edit); }
      catch (e) { fig.classList.remove('busy'); msg.className = 'pp-msg bad'; msg.textContent = 'Not saved: ' + (e.message || e); }
    });
    el.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
      const t = (SLOTS.find(([k]) => k === b.dataset.rm) || [])[1];
      if (!confirm(`Remove the ${t.toLowerCase()} photo?`)) return;
      b.disabled = true;
      const {data: old, error: e} = await sb.rpc('remove_prospect_photo', {p_code: code, p_slot: b.dataset.rm});
      if (e) { b.disabled = false; const m = b.closest('.pp-slot').querySelector('.pp-msg'); m.className = 'pp-msg bad'; m.textContent = 'Not removed: ' + e.message; return; }
      if (old) sb.storage.from(BUCKET).remove([old]).catch(() => {});
      await photosCard(el, code, edit);
    });
  }

  // ---------- stage ----------
  // st = {stage}; edit = can change; onSet(n) after a change
  async function stageCard(el, code, st, edit, onSet, source = 'page') {
    const {sb} = A();
    el.className = 'pp-card pp-stage';
    const {data: log} = await sb.from('prospect_stage_log').select('*').eq('code', code).order('changed_at', {ascending: false}).order('id', {ascending: false});
    if (!el.isConnected) return;
    const cur = Number(st.stage) || 1, last = (log || []).find((x) => x.stage === cur);
    el.innerHTML = `<h4 class="pr-h">Stage <span>${cur} · ${esc(stageName(cur))}</span></h4>
      <ol class="pp-steps" aria-label="Prospect stage">${STAGES.map(([n, t]) => `<li><button type="button" data-stage="${n}" class="${n < cur ? 'done' : n === cur ? 'on' : ''}" aria-pressed="${n === cur}" ${edit ? '' : 'disabled'}><i>${n}</i><span>${esc(t)}</span></button></li>`).join('')}</ol>
      <p class="pp-since">${last ? `At stage ${cur} since ${esc(dShort(last.changed_at))}${last.changed_name || last.changed_by ? ' · ' + esc(last.changed_name || last.changed_by) : ''}` : 'Stage 1 when added'}
        ${(log || []).length > 1 ? ' · <button type="button" class="lnk" data-hist>History</button>' : ''}${edit ? '' : ' · <span class="sub">only the rep or a manager can change it</span>'}</p>
      <ul class="pp-hist" hidden>${(log || []).map((x) => `<li><b>${x.stage} · ${esc(stageName(x.stage))}</b> <span class="mini">${esc(dTime(x.changed_at))} · ${esc(x.changed_name || x.changed_by || '')}${x.source === 'call' ? ' · in a call report' : x.source === 'added' ? ' · when added' : ''}</span></li>`).join('')}</ul>
      <p class="pp-msg" aria-live="polite"></p>`;
    const h = el.querySelector('[data-hist]'); if (h) h.onclick = () => { const u = el.querySelector('.pp-hist'); u.hidden = !u.hidden; };
    if (!edit) return;
    el.querySelectorAll('[data-stage]').forEach((b) => b.onclick = async () => {
      const n = Number(b.dataset.stage); if (n === cur) return;
      el.querySelectorAll('[data-stage]').forEach((x) => { x.disabled = true; });
      const {error} = await sb.rpc('set_prospect_stage', {p_code: code, p_stage: n, p_source: source});
      if (error) { const m = el.querySelector('.pp-msg'); m.className = 'pp-msg bad'; m.textContent = 'Not saved: ' + error.message; el.querySelectorAll('[data-stage]').forEach((x) => { x.disabled = false; }); return; }
      st.stage = n; if (onSet) onSet(n);
      await stageCard(el, code, st, edit, onSet, source);
      const m = el.querySelector('.pp-msg'); if (m) { m.className = 'pp-msg ok'; m.textContent = `Stage saved: ${n} · ${stageName(n)}.`; }
    });
  }

  // ---------- prospect page: add the Stage and Photos cards ----------
  async function onPanel(det) {
    det.dataset.pp = '1';
    const box = det.closest('.pr-box'); if (!box) return;
    const sub = box.querySelector('.cr-h .cr-sub'); const code = ((sub && sub.textContent.match(/PRSP-\d+/)) || [])[0]; if (!code) return;
    const p = PX() && PX().get(code); if (!p || p.status === 'deleted') return;
    const wrap = document.createElement('div'); wrap.className = 'pp-wrap';
    const sc = document.createElement('section'), pc = document.createElement('section');
    wrap.append(sc, pc); det.after(wrap);
    const edit = p.status !== 'converted' && await canEdit(code);
    if (!wrap.isConnected) return;
    await Promise.all([
      stageCard(sc, code, p, edit && p.status === 'open', (n) => { p.stage = n; }),
      photosCard(pc, code, edit)]);
  }

  // ---------- call report on a prospect visit: stage picker ----------
  let lastVid = null;
  document.addEventListener('click', (e) => { const v = e.target.closest && e.target.closest('.vchip .vtick[data-vid]'); if (v) lastVid = Number(v.dataset.vid); }, true);
  async function onReport(box) {
    box.dataset.pps = '1';
    if (box.classList.contains('pv-box')) return; // prospect visit screen (prospectcall.js) has the full stage card
    const t = box.querySelector('#cr-t');
    if (!lastVid || !t || !/^Call report$/i.test(t.textContent.trim())) return; // only the call report itself
    const vid = lastVid; lastVid = null;
    const {data: v} = await A().sb.from('client_visits').select('id,account').eq('id', vid).maybeSingle();
    if (!v || !isCode(v.account) || !box.isConnected) return;
    const p = PX() && PX().get(v.account); if (!p || p.status !== 'open') return;
    const edit = !!box.querySelector('[data-cr="save"]') && await canEdit(p.code);
    const act = box.querySelector('.cr-act'); if (!act || !box.isConnected || box.querySelector('.pp-crst')) return;
    const el = document.createElement('div'); el.className = 'pp-crst';
    el.innerHTML = `<label class="cr-f">Prospect stage <span>${edit ? 'where this salon is now; saves straight away' : 'only the rep or a manager can change it'}</span>
      <select ${edit ? '' : 'disabled'}>${STAGES.map(([n, t]) => `<option value="${n}" ${n === Number(p.stage || 1) ? 'selected' : ''}>${n} · ${esc(t)}</option>`).join('')}</select></label><small class="pp-msg" aria-live="polite"></small>`;
    act.before(el);
    const sel = el.querySelector('select'), msg = el.querySelector('.pp-msg');
    sel.onchange = async () => {
      const n = Number(sel.value); sel.disabled = true; msg.className = 'pp-msg'; msg.textContent = 'Saving…';
      const {error} = await A().sb.rpc('set_prospect_stage', {p_code: p.code, p_stage: n, p_source: 'call'});
      sel.disabled = false;
      if (error) { msg.className = 'pp-msg bad'; msg.textContent = 'Not saved: ' + error.message; sel.value = String(p.stage || 1); return; }
      p.stage = n; msg.className = 'pp-msg ok'; msg.textContent = `Saved: stage ${n} · ${stageName(n)}.`;
    };
  }

  // ---------- approvals ----------
  const AP = {data: {decide: [], mine: []}, at: 0, busy: null};
  async function loadApprovals(force) {
    if (!force && Date.now() - AP.at < 60000) return AP.data;
    if (AP.busy) return AP.busy;
    AP.busy = (async () => {
      const {data, error} = await A().sb.rpc('prospect_approvals_for_me');
      AP.busy = null;
      if (!error && data) { AP.data = data; AP.at = Date.now(); }
      paintBadge(); paintSections();
      return AP.data;
    })();
    return AP.busy;
  }
  function paintBadge() {
    const b = document.querySelector('#app nav.tabs [data-ptab]'); if (!b) return;
    const n = (AP.data.decide || []).length;
    let s = b.querySelector('.pp-badge');
    if (!n) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('span'); s.className = 'pp-badge'; b.appendChild(s); }
    if (s.textContent !== String(n)) s.textContent = String(n);
    s.title = `${n} new prospect${n === 1 ? '' : 's'} waiting for your approval`;
  }
  function paintSections() {
    const root = document.querySelector('#pm-root:not(.pm-maproot):not(.tc-loading)'); if (!root) return;
    let el = root.querySelector('#pp-appr');
    const d = AP.data.decide || [], m = AP.data.mine || [];
    const sig = JSON.stringify([d.map((x) => [x.code, x.brands]), m.map((x) => [x.code, x.brands])]);
    if (el && el.dataset.sig === sig) return;
    if (!d.length && !m.length) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'pp-appr'; const sw = root.querySelector('.pm-switch'); if (sw) sw.after(el); else root.prepend(el); }
    el.dataset.sig = sig;
    const chip = (b) => `<span class="pp-bs pp-${b.status}" title="${esc(b.status === 'declined' ? `Declined by ${b.by || ''}: ${b.reason || ''}` : b.status === 'approved' ? 'Approved' : 'Waiting for the brand manager')}">${esc(b.brand)} · ${b.status === 'pending' ? 'waiting' : b.status}</span>`;
    el.innerHTML = `${d.length ? `<section class="card pp-dec"><h2>Waiting for your approval <span class="pp-n">${d.length}</span></h2>
        <p class="sub">New prospects for your brands. They go onto the rep’s prospect list only once approved; declining needs a short reason, which the person who added it gets by email.</p>
        <ul class="pp-list">${d.map((x) => `<li><div><b>${esc(x.name)}</b><div class="mini">${esc([x.area, (x.brands || []).join(', '), 'stage ' + x.stage + ' · ' + stageName(x.stage), x.photos ? x.photos + ' photo' + (x.photos > 1 ? 's' : '') : ''].filter(Boolean).join(' · '))}</div>
          <div class="mini">Added by ${esc(x.owner)} · ${esc(dTime(x.created_at))}</div></div><button type="button" class="btn red" data-review="${esc(x.code)}">Review</button></li>`).join('')}</ul></section>` : ''}
      ${m.length ? `<section class="card pp-mine"><h2>Your new leads</h2><p class="sub">Leads you added that are waiting for a brand manager, or were declined in the last 60 days. Approved leads move to the list below.</p>
        <ul class="pp-list">${m.map((x) => `<li><div><b>${esc(x.name)}</b> <span class="mini">${esc(x.code)}${x.area ? ' · ' + esc(x.area) : ''} · added ${esc(dShort(x.created_at))}</span>
          <div class="pp-chips">${(x.brands || []).map(chip).join('')}</div>
          ${(x.brands || []).filter((b) => b.status === 'declined' && b.reason).map((b) => `<div class="mini pp-why"><b>${esc(b.brand)}</b> declined by ${esc(b.by || '')}: “${esc(b.reason)}”</div>`).join('')}</div>
          <button type="button" class="btn ghost" data-review="${esc(x.code)}">Open</button></li>`).join('')}</ul></section>` : ''}`;
    el.querySelectorAll('[data-review]').forEach((b) => b.onclick = () => openReview(b.dataset.review));
  }

  function modal(html) {
    const ov = document.createElement('div'); ov.className = 'cr-ov pp-ov'; ov.dataset.ciOwn = '1';
    ov.innerHTML = `<div class="cr-box pr-box" data-ci="1" data-pps="1" role="dialog" aria-modal="true" aria-labelledby="pp-t">${html}</div>`;
    document.body.appendChild(ov);
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.pp-view')) close(); };
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    document.addEventListener('keydown', key);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    return {ov, box: ov.firstElementChild, close};
  }

  async function openReview(code) {
    const {sb} = A();
    const {box, close} = modal('<div class="tc-loading">Loading prospect…</div>');
    const paint = async (msg, bad) => {
      const {data: d, error} = await sb.rpc('prospect_approval_detail', {p_code: code});
      if (!box.isConnected) return;
      if (error || !d) { box.innerHTML = `<div class="cr-h"><span class="vp-banner">Prospect approval</span><h3 id="pp-t">${esc(code)}</h3></div><p class="cr-err">${esc(error ? error.message : 'Not found')}</p><div class="cr-act"><span class="sp"></span><button type="button" class="btn red" data-x>Close</button></div>`; box.querySelector('[data-x]').onclick = close; return; }
      const mine = d.brands.filter((b) => b.mine), own = d.owner_email === A().S.me.email;
      const rep = d.rep_code ? (PX() && PX().repLabel ? PX().repLabel({rep_code: d.rep_code}) : d.rep_code) : '';
      const stLab = (b) => (b.status === 'pending' ? 'Waiting' : b.status === 'approved' ? 'Approved' : 'Declined');
      box.innerHTML = `<div class="cr-h"><span class="vp-banner">${mine.length ? 'Prospect to approve' : 'New prospect'}</span>${d.approval !== 'approved' ? `<span class="pr-st${d.approval === 'declined' ? '' : ' pp-wait'}">${d.approval === 'declined' ? 'Declined' : 'Waiting for approval'}</span>` : '<span class="pr-st pr-st-ok">Approved</span>'}
          <h3 id="pp-t">${esc(d.name)}</h3><p class="cr-sub">${esc(d.code)} · added ${esc(dTime(d.created_at))} by ${esc(d.owner)}${rep ? ' · Rep: ' + esc(rep) : ''}</p></div>
        ${msg ? `<p class="${bad ? 'cr-err' : 'cr-info cr-ok'}" aria-live="polite">${esc(msg)}</p>` : ''}
        <div class="pr-dt pp-det"><div><span>Contact</span>${esc(d.contact || '–')}</div><div><span>Phone</span>${d.phone ? `<a href="tel:${esc(encodeURIComponent(d.phone))}">${esc(d.phone)}</a>` : '–'}</div>
          <div><span>Area</span>${esc(d.area || '–')}</div><div><span>Email</span>${esc(d.email || '–')}</div>${d.details ? `<div class="pp-wide"><span>About the salon</span>${esc(d.details)}</div>` : ''}</div>
        <section id="pp-rs"></section><section id="pp-rp"></section>
        <h4 class="pr-h">Brands</h4>
        <ul class="pp-blist">${d.brands.map((b) => `<li class="pp-${b.status}">${b.mine ? `<label><input type="checkbox" data-b="${esc(b.brand)}" checked> <b>${esc(b.brand)}</b></label>` : `<b>${esc(b.brand)}</b>`}
          <span class="pp-bs pp-${b.status}">${stLab(b)}</span>${b.status !== 'pending' && b.by ? `<span class="mini">by ${esc(b.by)} · ${esc(dShort(b.at))}</span>` : ''}${b.reason && b.status === 'declined' ? `<div class="mini pp-why">“${esc(b.reason)}”</div>` : ''}
          ${b.status === 'pending' && !b.mine ? '<span class="mini">waiting for that brand’s manager</span>' : ''}</li>`).join('')}</ul>
        ${mine.length ? `<div class="pp-decl" hidden><label class="cr-f">Reason for declining <span>required; the person who added it gets this by email</span>
            <textarea id="pp-why" rows="2" maxlength="500" placeholder="e.g. Already supplied by another distributor in this centre"></textarea></label></div>` : ''}
        <p class="cr-err" id="pp-err" aria-live="polite"></p>
        <div class="cr-act">${mine.length ? '<button type="button" class="btn ghost pp-no" data-act="decline">Decline…</button><span class="sp"></span><button type="button" class="btn ghost" data-x>Later</button><button type="button" class="btn red" data-act="approve">Approve</button>' : `<span class="sp"></span><button type="button" class="btn red" data-x>Close</button>`}</div>`;
      box.querySelectorAll('[data-x]').forEach((b) => b.onclick = close);
      const err = (t) => { box.querySelector('#pp-err').textContent = t; };
      const picked = () => [...box.querySelectorAll('input[data-b]:checked')].map((i) => i.dataset.b);
      const decide = async (kind, btn) => {
        const bs = picked(); if (!bs.length) return err('Tick at least one brand.');
        const why = (box.querySelector('#pp-why') || {}).value || '';
        if (kind === 'decline' && why.trim().length < 3) { box.querySelector('.pp-decl').hidden = false; box.querySelector('#pp-why').focus(); return err('Type a reason for declining.'); }
        btn.disabled = true; err('');
        const {data: r, error: e} = await sb.rpc('decide_prospect_brands', {p_code: code, p_brands: bs, p_decision: kind, p_reason: kind === 'decline' ? why.trim() : null});
        if (e) { btn.disabled = false; return err('Not saved: ' + e.message); }
        const sk = (r && r.skipped) || [];
        await loadApprovals(true);
        if (PX()) PX().load(true).catch(() => {});
        const done = r && r.done ? `${kind === 'approve' ? 'Approved' : 'Declined'} ${bs.length === 1 ? bs[0] : bs.length + ' brands'}.${kind === 'approve' ? ' It’s now on the rep’s prospect list.' : ' The person who added it gets an email with your reason.'}` : '';
        toast(done || 'Nothing changed.');
        paint(done + (sk.length ? ` Not changed: ${sk.map((s) => `${s.brand} (${s.reason})`).join('; ')}.` : ''), !r || !r.done);
      };
      const ap = box.querySelector('[data-act="approve"]'), de = box.querySelector('[data-act="decline"]');
      if (ap) ap.onclick = () => decide('approve', ap);
      if (de) de.onclick = () => { const w = box.querySelector('.pp-decl'); if (w.hidden) { w.hidden = false; de.textContent = 'Decline'; box.querySelector('#pp-why').focus(); return; } decide('decline', de); };
      const edit = own && d.approval !== 'declined' && await canEdit(code);
      if (!box.isConnected) return;
      const st = {stage: d.stage};
      stageCard(box.querySelector('#pp-rs'), code, st, edit && d.status === 'open', null);
      photosCard(box.querySelector('#pp-rp'), code, edit);
    };
    await paint();
  }

  // ---------- "added" messages while approval is on ----------
  async function pendingMine(code) {
    const d = await loadApprovals(true);
    return (d.mine || []).find((x) => x.code === code && x.approval === 'pending');
  }
  function wrapAdd() {
    const px = PX(); if (!px || px.__pp) return;
    const orig = px.openAdd;
    px.openAdd = function (opts = {}) {
      return orig.call(this, Object.assign({}, opts, {onSaved: async (code) => {
        try { const w = await pendingMine(code); if (w) toast(`Sent ${w.name} to the brand manager for approval. It joins your prospects (and can be booked) once approved; see “Your new leads” on the Prospecting tab.`); } catch (e) { /* keep the usual message */ }
        if (opts.onSaved) opts.onSaved(code);
      }}));
    };
    px.__pp = true;
  }
  window.addEventListener('message', async (e) => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'tc-map-prospect' || !isCode(e.data.code)) return;
    const w = await pendingMine(e.data.code).catch(() => null); if (!w) return;
    try {
      const f = document.getElementById('mp-frame'), t = f && f.contentDocument && f.contentDocument.querySelector('#mp-toast');
      if (t) { t.textContent = `Sent ${w.name} to the brand manager for approval. It joins your prospects once approved.`; t.className = 'mp-toast show'; clearTimeout(t._t); t._t = setTimeout(() => { t.className = 'mp-toast'; }, 7000); }
    } catch (x) { /* the map is a separate page; its own message stays */ }
  });

  // ---------- list: stage under each open prospect's status ----------
  function paintStages() {
    document.querySelectorAll('#pm-table tr[data-pcode] td.pm-stc:not([data-pps])').forEach((td) => {
      td.dataset.pps = '1';
      const p = PX() && PX().get(td.closest('tr').dataset.pcode); if (!p || p.status !== 'open') return;
      const s = document.createElement('div'); s.className = 'pp-sb'; s.textContent = `Stage ${p.stage || 1} · ${stageName(p.stage || 1)}`; td.appendChild(s);
    });
  }

  // ---------- email links ----------
  let link = null;
  try {
    const q = new URLSearchParams(location.search), c = q.get('prospect');
    if (isCode(c)) {
      link = {code: c, review: q.get('review') === '1'};
      q.delete('prospect'); q.delete('review');
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
  } catch (e) { /* ignore */ }
  async function followLink() {
    const l = link; link = null;
    if (l.review) return openReview(l.code);
    if (PX()) { await PX().load(true).catch(() => {}); if (PX().get(l.code)) return PX().openPanel(l.code); }
    return openReview(l.code); // not on the list (yet): the review card shows where it stands
  }

  // ---------- styles ----------
  const css = document.createElement('style'); css.id = 'pp-css';
  css.textContent = [
    '.pp-wrap{display:grid;gap:.2rem;margin:.4rem 0}.pp-card{margin:.2rem 0}.pp-card .pr-h span{font-weight:400}',
    '.pp-steps{list-style:none;margin:.4rem 0;padding:0;display:grid;grid-template-columns:repeat(6,1fr);gap:4px}',
    '.pp-steps button{width:100%;min-height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:.35rem .2rem;border:1px solid #000;background:#fff;color:#000;font:inherit;font-size:.68rem;letter-spacing:.03em;text-transform:uppercase;line-height:1.15;cursor:pointer;transition:background .15s ease,color .15s ease}',
    '.pp-steps button i{font-style:normal;font-weight:700;font-size:.95rem}.pp-steps button.done{background:#F0EEE9}.pp-steps button.on{background:#F9423A;border-color:#F9423A;color:#fff}',
    '.pp-steps button:disabled{cursor:default;opacity:1}.pp-steps button:not(:disabled):hover{background:#F0EEE9}.pp-steps button.on:not(:disabled):hover{background:#DA291C}',
    '.pp-steps button:focus-visible{outline:2px solid #F9423A;outline-offset:2px}',
    '.pp-since{margin:.2rem 0;font-size:.8rem;color:#4A4A4A}.pp-hist{margin:.3rem 0;padding-left:1.1rem;font-size:.82rem}.pp-hist li{margin:.15rem 0}',
    '.pp-msg{display:block;margin:.25rem 0 0;font-size:.8rem;min-height:1em}.pp-msg.bad{color:#a1150e}.pp-msg.ok{color:#1f5c2e}',
    '.pp-tip{margin:.1rem 0 .4rem;font-size:.8rem}',
    '.pp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.6rem}.pp-slot{margin:0;display:flex;flex-direction:column;gap:.3rem;min-width:0}',
    '.pp-img{position:relative;display:flex;align-items:center;justify-content:center;width:100%;aspect-ratio:4/3;padding:0;border:1px dashed #999;background:#F0EEE9;cursor:pointer;overflow:hidden}',
    '.pp-slot.has .pp-img{border-style:solid;border-color:#000}.pp-img:disabled{cursor:default}.pp-img img{width:100%;height:100%;object-fit:cover;display:block}',
    '.pp-ph{font-size:1.6rem;opacity:.45}.pp-load{color:#4A4A4A}.pp-slot.busy .pp-img{opacity:.5}',
    '.pp-slot figcaption{font-size:.8rem;line-height:1.25}.pp-slot figcaption small{display:block;color:#4A4A4A;font-size:.72rem}',
    '.pp-btns{display:flex;flex-wrap:wrap;gap:.3rem;align-items:center}.pp-pick{position:relative;overflow:hidden;font-size:.74rem;padding:.35rem .5rem;min-height:36px;cursor:pointer}',
    '.pp-pick input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:0}',
    '.pp-rm{background:none;border:0;color:#a1150e;text-decoration:underline;cursor:pointer;font:inherit;font-size:.76rem;padding:.2rem}',
    '.pp-view{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:12px}',
    '.pp-view figure{margin:0;max-width:100%;max-height:100%;display:flex;flex-direction:column;gap:.5rem;align-items:center}.pp-view img{max-width:96vw;max-height:82vh;object-fit:contain;background:#fff}',
    '.pp-view figcaption{color:#fff;display:flex;gap:.8rem;align-items:center;font-weight:700;letter-spacing:.04em;text-transform:uppercase;font-size:.8rem}',
    '.pp-crst{margin:.4rem 0;padding:.55rem .7rem;border:1px solid #000;border-left:4px solid #F9423A;background:#fff}.pp-crst select{font:inherit;font-size:16px;min-height:40px;width:100%;margin-top:.25rem}',
    '.pp-badge{display:inline-block;min-width:1.15rem;margin-left:.35rem;padding:0 .32rem;border-radius:9px;background:#DA291C;color:#fff;font-size:.66rem;line-height:1.15rem;text-align:center;letter-spacing:0;vertical-align:middle}',
    '#pp-appr .card h2 .pp-n{display:inline-block;min-width:1.4rem;padding:0 .4rem;border-radius:999px;background:#DA291C;color:#fff;font-size:.75rem;text-align:center;vertical-align:middle}',
    '.pp-dec{border-left:4px solid #F9423A}.pp-list{list-style:none;margin:.4rem 0 0;padding:0}',
    '.pp-list li{display:flex;align-items:center;gap:.8rem;padding:.6rem 0;border-top:1px solid var(--line,#E5E5E5)}.pp-list li>div{flex:1;min-width:0}.pp-list .btn{flex:0 0 auto;min-height:40px}',
    '.pp-chips{display:flex;flex-wrap:wrap;gap:.3rem;margin-top:.25rem}',
    '.pp-bs{display:inline-block;font-size:.66rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:.12rem .45rem;border-radius:2px;white-space:nowrap}',
    '.pp-bs.pp-pending{background:#fff;color:#000;border:1px solid #000}.pp-bs.pp-approved{background:#1f5c2e;color:#fff}.pp-bs.pp-declined{background:#000;color:#fff}',
    '.pp-why{margin-top:.2rem;color:#4A4A4A}.pr-st.pp-wait{background:#fff;color:#000;border:1px solid #000}',
    '.pp-blist{list-style:none;margin:.3rem 0 .6rem;padding:0}.pp-blist li{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem .6rem;padding:.5rem 0;border-top:1px solid var(--line,#E5E5E5)}',
    '.pp-blist label{display:inline-flex;align-items:center;gap:.45rem;cursor:pointer}.pp-blist input{width:20px;height:20px;accent-color:#F9423A}.pp-blist .pp-why{flex-basis:100%}',
    '.pp-det{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4rem .9rem;margin:.4rem 0 .6rem;font-size:.9rem}.pp-det span{display:block;font-size:.66rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#4A4A4A}.pp-det .pp-wide{grid-column:1/-1}',
    '.pp-no{color:#a1150e;border-color:#a1150e}.pp-sb{margin-top:.2rem;font-size:.7rem;color:#4A4A4A;white-space:nowrap}',
    '@media (max-width:700px){.pp-steps{grid-template-columns:repeat(3,1fr)}.pp-grid{grid-template-columns:1fr 1fr}.pp-grid .pp-slot:last-child{grid-column:1/-1}',
    '  .pp-grid .pp-slot:last-child .pp-img{aspect-ratio:16/9}.pp-list li{flex-wrap:wrap}.pp-list .btn{width:100%}.pp-det{grid-template-columns:1fr}}',
    '@media (prefers-reduced-motion:reduce){.pp-steps button{transition:none}}'
  ].join('\n');
  document.head.appendChild(css);

  // ---------- wiring ----------
  let tick, started = false;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => {
      tick = null;
      if (!ready()) return;
      try {
        wrapAdd();
        if (!started) { started = true; loadApprovals(true); setInterval(() => { if (document.visibilityState === 'visible') loadApprovals(true); }, 300000); }
        paintBadge();
        if (link && PX()) followLink();
        document.querySelectorAll('.pr-ov .pr-box .pr-det:not([data-pp])').forEach((d) => onPanel(d).catch((e) => console.warn('Prospect stage/photos:', e)));
        document.querySelectorAll('.cr-ov:not(.pr-ov):not([data-ci-own]) .cr-box:not([data-pps])').forEach((b) => onReport(b).catch((e) => console.warn('Prospect stage (call):', e)));
        if (document.querySelector('#pm-root:not(.pm-maproot):not(.tc-loading)') && !document.getElementById('pp-appr')) { paintSections(); loadApprovals(false); }
        paintStages();
      } catch (e) { console.warn('Prospect stage/photos/approval:', e); }
    }, 60);
  }).observe(document.body, {childList: true, subtree: true});

  window.TCProspectPlus = {openReview, loadApprovals, stageCard, photosCard, canEdit, stageName};
})();
