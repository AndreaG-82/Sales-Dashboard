/* Twincare Sales Dashboard: once-off import of Field Sales app leads into Prospects (Dec 2026). Page: import.html (admins).
   Upload the Field Sales Excel export (columns Salon, Brand, Type, Suburb, Owner, Phone, Email, Instagram, Facebook, Stage,
   Consultant, Comments, Next action, Next date, Manager notes, Actionables, Photos on file, Created, Last activity).
   1. Check: each consultant's rows go to import_field_sales_ui(rows, false), one consultant per call (8-second limit per call);
      the page adds up the report: prospects to add, merged salons, no-rep leads, by stage and consultant, every skipped row and why.
   2. Import: the same calls with commit = true. Rows already imported are skipped, so running it again adds nothing twice.
   Rules (database): stages Prospect 1, Contacted 2, Visit Booked 3, Sampling 4, Negotiation 6; same salon + suburb + consultant
   = one prospect with all its brands; already approved, added on the original Created date (no approval emails, no Challenge
   points now); comments, next action, manager notes and actionables become notes; no map pin (the first check-in sets it);
   skipped: marked delete/remove, already on the dashboard, already a customer for that brand. */
(() => {
  'use strict';
  const SB_URL = 'https://sezuukxcyvzuczdyebnf.supabase.co', SB_KEY = 'sb_publishable_ZQikvXYJDAKdlz9yapKd7A_4gjqeYdq';
  const sb = window.supabase.createClient(SB_URL, SB_KEY, {auth: {flowType: 'implicit', persistSession: true, detectSessionInUrl: false, autoRefreshToken: true}});
  const root = document.getElementById('fs');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const COLS = {'salon': 'salon', 'brand': 'brand', 'type': 'type', 'suburb': 'suburb', 'owner': 'owner', 'phone': 'phone', 'email': 'email', 'instagram': 'instagram',
    'facebook': 'facebook', 'stage': 'stage', 'consultant': 'consultant', 'comments': 'comments', 'next action': 'next_action', 'next date': 'next_date',
    'manager notes': 'manager_notes', 'actionables': 'actionables', 'photos on file': 'photos', 'created': 'created', 'last activity': 'last_activity'};
  const STAGE = {1: '1 · Identify', 2: '2 · Introduction', 3: '3 · Prospect', 4: '4 · Education', 5: '5 · Present', 6: '6 · Business meeting'};
  const S = {rows: null, file: '', report: null, done: false, busy: false};

  function readFile(f) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => {
        try {
          const wb = XLSX.read(new Uint8Array(r.result), {type: 'array', cellDates: true});
          const ws = wb.Sheets[wb.SheetNames[0]];
          const raw = XLSX.utils.sheet_to_json(ws, {header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: ''});
          const head = (raw[0] || []).map((h) => COLS[String(h).trim().toLowerCase()] || null);
          if (!head.includes('salon') || !head.includes('brand') || !head.includes('consultant')) throw new Error('This doesn’t look like the Field Sales export (needs Salon, Brand and Consultant columns).');
          const rows = [];
          raw.slice(1).forEach((line, i) => {
            if (!line.some((v) => String(v).trim())) return;
            const o = {row: i + 2};
            head.forEach((k, j) => { if (k) { const v = String(line[j] ?? '').trim(); o[k] = v || null; } });
            for (const k of ['created', 'last_activity']) if (o[k] && !/^\d{4}-\d{2}-\d{2}/.test(o[k])) { const d = new Date(o[k]); if (!isNaN(d)) o[k] = d.toISOString().slice(0, 10); }
            rows.push(o);
          });
          res(rows);
        } catch (e) { rej(e); }
      };
      r.onerror = () => rej(new Error('Could not read the file'));
      r.readAsArrayBuffer(f);
    });
  }

  // one call per consultant (all of a salon's rows for one consultant stay together)
  async function run(commit, onStep) {
    const by = new Map();
    for (const r of S.rows) { const k = (r.consultant || '').toLowerCase(); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    const tot = {rows: 0, to_import_rows: 0, prospects: 0, notes: 0, merged: 0, no_rep: 0, by_stage: {}, by_consultant: [], skipped: [], flagged: [], failed: []};
    let i = 0;
    for (const [, rows] of by) {
      i++; onStep(i, by.size);
      const {data, error} = await sb.rpc('import_field_sales_ui', {p_rows: rows, p_commit: commit});
      if (error) { tot.failed.push({who: rows[0].consultant || 'No consultant', rows: rows.length, why: error.message}); continue; }
      for (const k of ['rows', 'to_import_rows', 'prospects', 'notes', 'merged', 'no_rep']) tot[k] += Number(data[k] || 0);
      for (const [s, n] of Object.entries(data.by_stage || {})) tot.by_stage[s] = (tot.by_stage[s] || 0) + n;
      tot.by_consultant.push(...(data.by_consultant || []));
      tot.skipped.push(...(data.skipped || [])); tot.flagged.push(...(data.flagged || []));
    }
    tot.by_consultant.sort((a, b) => b.prospects - a.prospects);
    tot.skipped.sort((a, b) => String(a.why).localeCompare(String(b.why)) || a.row - b.row);
    tot.flagged.sort((a, b) => a.row - b.row);
    return tot;
  }

  function why(s) { return String(s).replace(/ \(PRSP-\d+.*$/, '').replace(/ \([A-Z0-9]+\)$/, '').replace(/^already a .* customer$/, 'already a customer for that brand'); }

  function paint(msg, bad) {
    const R = S.report;
    const groups = R ? Object.entries(R.skipped.reduce((m, s) => { const k = why(s.why); m[k] = (m[k] || 0) + 1; return m; }, {})) : [];
    root.innerHTML = `<header class="hd"><img src="logo.png" alt="Twincare International"><span class="ttl">Sales Dashboard</span><span class="sp"></span><a class="btn ghost" href="./" style="color:#fff;border-color:#fff">Back to the dashboard</a></header><div class="bar"></div>
      <main id="main" style="max-width:1100px;margin:0 auto;padding:1rem">
      <section class="card"><h2>Import prospects from the Field Sales app</h2>
        <p class="sub">A once-off move of the Field Sales leads into Prospects. Pick the Excel export, check the report, then import. Nothing is saved until you press <b>Import</b>, and running it again never adds a lead twice.</p>
        <ul class="sub" style="margin:.4rem 0 .8rem 1.1rem;padding:0;font-size:.85rem;line-height:1.5">
          <li>Stages: Prospect → 1 Identify · Contacted → 2 Introduction · Visit Booked → 3 Prospect · Sampling → 4 Education · Negotiation → 6 Business meeting.</li>
          <li>The same salon and suburb for one consultant becomes one prospect with all its brands; each consultant keeps their own leads.</li>
          <li>Leads come in already approved, dated on their Created date (no approval emails, no Challenge points now). Comments, next action, manager notes and actionables become notes.</li>
          <li>Skipped: rows marked delete/remove, salons already on the dashboard, and salons already buying that brand. No map pin is set: the first check-in sets it. Photos stay in the Field Sales app.</li></ul>
        <label class="btn red" style="display:inline-flex;position:relative;overflow:hidden;cursor:pointer">${S.rows ? 'Pick a different file' : 'Pick the Excel file'}<input type="file" id="fs-file" accept=".xlsx,.xls" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>
        ${S.rows ? `<span class="sub" style="margin-left:.6rem">${esc(S.file)} · ${S.rows.length} rows</span>` : ''}
        <p class="${bad ? 'msg err' : 'msg'}" id="fs-msg" aria-live="polite">${esc(msg || '')}</p></section>
      ${R ? `<section class="kpis">
        <div class="kpi"><div class="kl">${R.committed ? 'Prospects added' : 'Prospects to add'}</div><div class="kv">${R.prospects}</div><div class="ks">from ${R.to_import_rows} rows (${R.merged} salons merged)</div></div>
        <div class="kpi"><div class="kl">Notes</div><div class="kv">${R.notes}</div><div class="ks">one per row</div></div>
        <div class="kpi"><div class="kl">No rep</div><div class="kv">${R.no_rep}</div><div class="ks">managers can reassign them</div></div>
        <div class="kpi"><div class="kl">Skipped</div><div class="kv">${R.skipped.length}</div><div class="ks">of ${R.rows} rows</div></div></section>
      ${R.failed.length ? `<section class="card"><h2>Not done</h2><p class="msg err">${R.failed.map((f) => `${esc(f.who)} (${f.rows} rows): ${esc(f.why)}`).join('<br>')}</p><p class="sub">Run it again: rows already imported are skipped.</p></section>` : ''}
      <section class="card"><h2>${R.committed ? 'Imported' : 'Ready to import'}</h2>
        ${R.committed ? `<p class="msg">Done: ${R.prospects} prospects and ${R.notes} notes added. They’re on the Prospecting tab and the Call cycle’s prospect list.</p>` :
          `<p class="sub">Check the numbers below, then import. It takes about a minute.</p><button type="button" class="btn red" id="fs-go" ${R.prospects ? '' : 'disabled'}>Import ${R.prospects} prospects</button>`}
        <button type="button" class="btn ghost" id="fs-xl" style="margin-left:.5rem">Download this report (Excel)</button></section>
      <section class="card"><h2>By stage</h2><table class="t"><tbody>${Object.entries(R.by_stage).sort().map(([s, n]) => `<tr><td class="l">${esc(STAGE[s] || s)}</td><td>${n}</td></tr>`).join('')}</tbody></table></section>
      <section class="card"><h2>By consultant</h2><div class="scroll"><table class="t"><thead><tr><th class="l">Consultant</th><th>Prospects</th><th class="l">On the dashboard</th></tr></thead><tbody>
        ${R.by_consultant.map((c) => `<tr><td class="l">${esc(c.who)}</td><td>${c.prospects}</td><td class="l">${c.user ? 'Yes' : '<b>No</b>: comes in as No rep'}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="card"><h2>Skipped rows (${R.skipped.length})</h2><p class="sub">${groups.map(([k, n]) => `${esc(k)}: <b>${n}</b>`).join(' · ') || 'None'}</p>
        <div class="scroll"><table class="t"><thead><tr><th>Row</th><th class="l">Salon</th><th class="l">Brand</th><th class="l">Consultant</th><th class="l">Why</th></tr></thead><tbody>
        ${R.skipped.map((s) => `<tr><td>${s.row}</td><td class="l">${esc(s.salon)}</td><td class="l">${esc(s.brand)}</td><td class="l">${esc(s.consultant)}</td><td class="l">${esc(s.why)}</td></tr>`).join('')}</tbody></table></div></section>
      ${R.flagged.length ? `<section class="card"><h2>Imported, but worth a look (${R.flagged.length})</h2><p class="sub">These salons already buy other brands from Twincare.</p><div class="scroll"><table class="t"><thead><tr><th>Row</th><th class="l">Salon</th><th class="l">Brand pitched</th><th class="l">Note</th></tr></thead><tbody>
        ${R.flagged.map((s) => `<tr><td>${s.row}</td><td class="l">${esc(s.salon)}</td><td class="l">${esc(s.brand)}</td><td class="l">${esc(s.why)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}` : ''}
      </main>`;
    const f = root.querySelector('#fs-file');
    f.onchange = async () => {
      const file = f.files && f.files[0]; if (!file) return;
      S.report = null; S.rows = null; paint('Reading ' + file.name + '…');
      try { S.rows = await readFile(file); S.file = file.name; } catch (e) { paint(e.message, true); return; }
      paint('Checking ' + S.rows.length + ' rows…');
      S.report = Object.assign(await run(false, (i, n) => { const m = root.querySelector('#fs-msg'); if (m) m.textContent = `Checking… consultant ${i} of ${n}`; }), {committed: false});
      paint('');
    };
    const go = root.querySelector('#fs-go');
    if (go) go.onclick = async () => {
      if (!confirm(`Import ${S.report.prospects} prospects and ${S.report.notes} notes into the dashboard?\n\nThey go live for the reps straight away.`)) return;
      go.disabled = true;
      const r = await run(true, (i, n) => { go.textContent = `Importing… consultant ${i} of ${n}`; });
      S.report = Object.assign(r, {committed: true});
      paint(r.failed.length ? 'Some consultants weren’t imported: see “Not done”.' : '', !!r.failed.length);
    };
    const xl = root.querySelector('#fs-xl');
    if (xl) xl.onclick = () => {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(S.report.by_consultant.map((c) => ({Consultant: c.who, Prospects: c.prospects, 'On the dashboard': c.user ? 'Yes' : 'No (No rep)'}))), 'By consultant');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(S.report.skipped.map((s) => ({Row: s.row, Salon: s.salon, Brand: s.brand, Consultant: s.consultant, Why: s.why}))), 'Skipped');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(S.report.flagged.map((s) => ({Row: s.row, Salon: s.salon, Brand: s.brand, Note: s.why}))), 'Worth a look');
      XLSX.writeFile(wb, `Field Sales import ${S.report.committed ? 'result' : 'check'} ${new Date().toISOString().slice(0, 10)}.xlsx`);
    };
  }

  (async () => {
    const {data: {session}} = await sb.auth.getSession();
    if (!session) { root.innerHTML = '<main style="max-width:640px;margin:3rem auto;padding:1rem"><section class="card"><h2>Sign in first</h2><p>Open the <a href="./">Sales Dashboard</a>, sign in, then come back to this page.</p></section></main>'; return; }
    const {data: role} = await sb.rpc('my_role');
    if (role !== 'admin') { root.innerHTML = '<main style="max-width:640px;margin:3rem auto;padding:1rem"><section class="card"><h2>Admins only</h2><p>Only admins can import prospects.</p></section></main>'; return; }
    paint('');
  })().catch((e) => { root.innerHTML = `<p class="msg err" style="padding:1rem">${esc(e.message || e)}</p>`; });
})();
