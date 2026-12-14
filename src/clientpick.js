/* Clients page (Find a client list): select accounts, then set their client types.
   Managers and admins tick one or more accounts (tick box at the start of each row, plus "Select all listed").
   "Set client types" opens a panel listing every brand each ticked account buys (brands the user has), each with its own
   type dropdown and, for Salon & Online or Distribution & Online, the % box. "Set all to" fills one type into every row
   at once; rows can then be changed one by one. Only changed rows are saved, through TCApp.saveClientType (database
   function set_client_type, which checks access again). Reps and executives never see the tick boxes.
   Works with or without a brand chosen on the page. Uses window.TCApp and window.TCSplit. */
(function () {
  'use strict';
  const A = () => window.TCApp;
  const SP = () => window.TCSplit;
  const isSplit = (v) => v === 'Salon & Online' || v === 'Distribution & Online';
  const picked = new Set(); // ticked accounts (kept while sorting and filtering)
  let flash = ''; // message shown in the selection bar after saving
  const canType = () => { const a = A(); return !!(a && a.S && a.S.me && (a.S.me.role === 'admin' || a.S.me.role === 'manager')); };

  const css = document.createElement('style');
  css.textContent = `
  .cp-cb{width:1.15rem;height:1.15rem;margin:0 .5rem 0 0;vertical-align:-3px;accent-color:#D52B1E;cursor:pointer}
  .cp-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .6rem;margin:.5rem 0 .6rem;padding:.5rem .6rem;border:1px solid #E5E5E5;border-radius:8px;font-size:.8rem}
  .cp-bar b{font-weight:700}.cp-bar .lnk{background:none;border:0;color:#D52B1E;font:inherit;text-decoration:underline;cursor:pointer;padding:0}
  tr.cp-on td{background:#fff3f2}
  .cp-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:1000;display:flex;align-items:center;justify-content:center;padding:12px}
  .cp-box{background:#fff;color:#111;max-width:860px;width:100%;max-height:90vh;display:flex;flex-direction:column;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.3);animation:cpIn .18s ease-out}
  @keyframes cpIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.cp-box{animation:none}}
  .cp-hd{padding:14px 18px 8px;border-bottom:1px solid #eee}.cp-hd h3{margin:0;font-size:17px}.cp-hd .cp-sub{color:#666;font-size:12px;margin-top:2px}
  .cp-x{float:right;border:0;background:none;font-size:24px;line-height:1;cursor:pointer;color:#444}
  .cp-all{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .6rem;margin-top:.6rem;font-size:.8rem}
  .cp-all select,.cp-t select{font:inherit;font-size:.8rem;padding:.3rem;min-height:34px;border:1px solid #000;border-radius:6px;background:#fff;max-width:12rem}
  .cp-bd{overflow:auto;padding:4px 18px}
  .cp-t{border-collapse:collapse;width:100%;font-size:12.5px}
  .cp-t th,.cp-t td{padding:6px;border-bottom:1px solid #eee;text-align:left;vertical-align:top}
  .cp-t th{background:#111;color:#fff;font-weight:600;position:sticky;top:0;z-index:1}
  .cp-t tr.cp-acc td{background:#f6f6f6;font-weight:700;border-top:2px solid #111}
  .cp-t select.dirty{outline:2px solid #D52B1E;outline-offset:1px}
  .cp-t .sp-ed{margin-top:4px;max-width:14rem}
  .cp-ft{padding:10px 18px 14px;border-top:1px solid #eee;display:flex;flex-wrap:wrap;gap:.5rem .8rem;align-items:center}
  @media (max-width:600px){.cp-box{max-height:94vh}.cp-hd,.cp-bd,.cp-ft{padding-left:12px;padding-right:12px}
    .cp-t thead{display:none}.cp-t tr:not(.cp-acc){display:grid;grid-template-columns:1fr;padding:6px 0;border-bottom:1px solid #eee}
    .cp-t tr:not(.cp-acc) td{border:0;padding:2px 6px}.cp-t td[data-l]::before{content:attr(data-l) ': ';color:#666;font-weight:400}}`;
  document.head.appendChild(css);

  // ---------- Clients list: tick boxes and the selection bar ----------
  function enhance() {
    const app = A(); if (!app || !app.S || !app.S.me || !app.CTYPES) return;
    const {S, esc} = app;
    if (S.tab !== 'clients' || S.client || !canType()) return;
    const table = document.getElementById('tb-list'), body = document.getElementById('lbody'); if (!table || !body) return;
    for (const tr of body.querySelectorAll('tr[data-acc]')) {
      const td = tr.children[0]; if (!td || td.querySelector('.cp-cb')) continue;
      const acc = tr.dataset.acc, cb = document.createElement('input');
      cb.type = 'checkbox'; cb.className = 'cp-cb'; cb.checked = picked.has(acc);
      cb.setAttribute('aria-label', 'Select ' + (td.textContent || acc).trim().slice(0, 60));
      cb.addEventListener('click', (e) => e.stopPropagation()); // don't open the client dashboard
      cb.addEventListener('change', () => { flash = ''; if (cb.checked) picked.add(acc); else picked.delete(acc); tr.classList.toggle('cp-on', cb.checked); bar(); });
      tr.classList.toggle('cp-on', cb.checked);
      td.prepend(cb);
    }
    const card = table.closest('.card');
    if (card && !card.querySelector('.cp-bar')) {
      const b = document.createElement('div'); b.className = 'cp-bar'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Selected accounts');
      const anchor = card.querySelector('.cts-tog') || card.querySelector('.ct-hint') || card.querySelector('h2');
      anchor.after(b);
    }
    bar();
  }
  function listed() { return [...document.querySelectorAll('#lbody tr[data-acc]')].map((tr) => tr.dataset.acc); }
  function bar() {
    const b = document.querySelector('.cp-bar'); if (!b) return;
    const n = picked.size, shown = listed();
    const allOn = shown.length && shown.every((a) => picked.has(a));
    const sig = [n, shown.length, allOn, flash].join('|');
    if (b.dataset.sig === sig) return; // nothing changed: leave the bar alone (it is watched for changes)
    b.dataset.sig = sig;
    b.innerHTML = `<span><b>${n}</b> account${n === 1 ? '' : 's'} selected</span>
      <button type="button" class="lnk" data-cp="all">${allOn ? 'Clear the listed' : 'Select all listed (' + shown.length + ')'}</button>
      ${n ? '<button type="button" class="lnk" data-cp="none">Clear selection</button>' : ''}
      <button type="button" class="btn red" data-cp="go" ${n ? '' : 'disabled'}>Set client types</button>
      <span class="mini">${flash ? A().esc(flash) : 'Tick accounts in the list, then set their client types per brand.'}</span>`;
    b.querySelector('[data-cp="all"]').onclick = (e) => { e.stopPropagation(); shown.forEach((a) => (allOn ? picked.delete(a) : picked.add(a))); sync(); };
    const nb = b.querySelector('[data-cp="none"]'); if (nb) nb.onclick = (e) => { e.stopPropagation(); picked.clear(); sync(); };
    b.querySelector('[data-cp="go"]').onclick = (e) => {
      e.stopPropagation();
      const inline = document.getElementById('cts');
      if (inline && !inline.disabled) { const m = document.getElementById('ctm2'); if (m) { m.className = 'msg err'; m.textContent = 'Save the client types already changed in the list first, then use Set client types.'; } return; }
      openPanel();
    };
  }
  function sync() {
    document.querySelectorAll('#lbody tr[data-acc]').forEach((tr) => { const cb = tr.querySelector('.cp-cb'), on = picked.has(tr.dataset.acc); if (cb) cb.checked = on; tr.classList.toggle('cp-on', on); });
    bar();
  }

  // ---------- the panel ----------
  function openPanel() {
    const app = A(), {S, esc, CTYPES, NOT_SET} = app;
    // every brand line of the ticked accounts that this user has (S.rows only holds the user's own brands)
    const byAcc = new Map();
    for (const r of S.rows) {
      if (!picked.has(r.account)) continue;
      let a = byAcc.get(r.account); if (!a) { a = {account: r.account, client: r.client, brands: new Map()}; byAcc.set(r.account, a); }
      if (!a.brands.has(r.brand)) a.brands.set(r.brand, r);
    }
    const accs = [...byAcc.values()].sort((x, y) => String(x.client).localeCompare(String(y.client)));
    const lines = [];
    accs.forEach((a) => [...a.brands.keys()].sort((x, y) => x.localeCompare(y)).forEach((b) => {
      const t = S.ctypes.get(b + '|' + a.account);
      lines.push({k: b + '|' + a.account, a: a.account, b, cur: t ? t.client_type : '', curP: t ? t.split_pct : null, v: t ? t.client_type : '', p: t ? t.split_pct : null});
    }));
    const opts = (v) => `<option value="">${esc(NOT_SET)}</option>` + CTYPES.map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const label = (l) => (l.cur ? esc(l.cur) + (isSplit(l.cur) && l.curP != null ? `<div class="mini">${esc(SP().splitTxt(l.cur, l.curP))}</div>` : '') : `<span class="sub">${esc(NOT_SET)}</span>`);
    const ov = document.createElement('div'); ov.className = 'cp-ov';
    ov.innerHTML = `<div class="cp-box" role="dialog" aria-modal="true" aria-labelledby="cp-h">
      <div class="cp-hd"><button type="button" class="cp-x" aria-label="Close">\u00d7</button><h3 id="cp-h">Set client types</h3>
        <div class="cp-sub">${accs.length} account${accs.length === 1 ? '' : 's'}, ${lines.length} brand line${lines.length === 1 ? '' : 's'}. Each brand keeps its own type; only changed lines are saved.</div>
        <div class="cp-all"><b>Set all to</b><select id="cp-at" aria-label="Type for all lines">${CTYPES.map((x) => `<option>${esc(x)}</option>`).join('')}</select><span id="cp-ap"></span>
          <button type="button" class="btn" id="cp-ago">Apply to all</button><span class="mini">then change any line below</span></div></div>
      <div class="cp-bd"><table class="cp-t"><thead><tr><th>Brand</th><th>Current type</th><th>New type</th></tr></thead><tbody>
        ${accs.map((a) => `<tr class="cp-acc"><td colspan="3">${esc(a.client)} <span class="mini">(${esc(a.account)})</span></td></tr>` +
          [...a.brands.keys()].sort((x, y) => x.localeCompare(y)).map((b) => `<tr data-k="${esc(b + '|' + a.account)}"><td data-l="Brand">${esc(b)}</td><td data-l="Current">${label(lines.find((l) => l.k === b + '|' + a.account))}</td><td data-l="New" class="cp-cell"></td></tr>`).join('')).join('') ||
          '<tr><td colspan="3">None of the ticked accounts buys a brand you manage.</td></tr>'}
      </tbody></table></div>
      <div class="cp-ft"><button type="button" class="btn red" id="cp-save" disabled>Save</button><button type="button" class="btn ghost" id="cp-cancel">Cancel</button><span class="msg" id="cp-msg" aria-live="polite"></span></div></div>`;
    document.body.appendChild(ov);
    const box = ov.querySelector('.cp-box'), msg = ov.querySelector('#cp-msg'), save = ov.querySelector('#cp-save');
    let busy = false, note = '', err = false;
    const changed = () => lines.filter((l) => l.v !== l.cur || (isSplit(l.v) && Number(l.p) !== Number(l.curP)));
    const missingPct = () => lines.filter((l) => isSplit(l.v) && (l.p == null || !(l.p > 0 && l.p < 100)));
    const say = () => {
      const n = changed().length, nb = missingPct().length;
      save.disabled = busy || !n || nb > 0;
      save.textContent = n ? `Save ${n} change${n === 1 ? '' : 's'}` : 'Save';
      msg.className = 'msg' + (err || nb ? ' err' : '');
      msg.textContent = busy ? `Saving ${n}\u2026` : nb ? `Enter a % between 1 and 99 for ${nb} split line${nb === 1 ? '' : 's'}.` : note || (n ? `${n} unsaved change${n === 1 ? '' : 's'}, marked in red.` : 'Choose a type for any line.');
    };
    const cell = (l) => {
      const td = ov.querySelector(`tr[data-k="${CSS.escape(l.k)}"] .cp-cell`); if (!td) return;
      td.innerHTML = `<select aria-label="New type for ${esc(l.b)}" class="${l.v !== l.cur || (isSplit(l.v) && Number(l.p) !== Number(l.curP)) ? 'dirty' : ''}">${opts(l.v)}</select>` + (isSplit(l.v) ? SP().editorHtml(l.v, l.p == null ? 70 : l.p) : '');
      const sel = td.querySelector('select');
      sel.onchange = () => { l.v = sel.value; l.p = isSplit(l.v) ? (l.v === l.cur && l.curP != null ? Number(l.curP) : 70) : null; note = ''; err = false; cell(l); say(); };
      const ed = td.querySelector('.sp-ed');
      if (ed) { const inp = ed.querySelector('.sp-in'); inp.addEventListener('input', () => { l.p = SP().readEditor(ed); sel.classList.toggle('dirty', l.v !== l.cur || Number(l.p) !== Number(l.curP)); say(); }); }
    };
    lines.forEach(cell);
    // set all
    const at = ov.querySelector('#cp-at'), ap = ov.querySelector('#cp-ap');
    const drawAp = () => { ap.innerHTML = isSplit(at.value) ? SP().editorHtml(at.value, 70) : ''; const ed = ap.firstElementChild; if (ed) ed.querySelector('.sp-in').addEventListener('input', () => SP().readEditor(ed)); };
    at.onchange = drawAp; drawAp();
    ov.querySelector('#cp-ago').onclick = () => {
      let p = null;
      if (isSplit(at.value)) { const ed = ap.firstElementChild; p = ed ? SP().readEditor(ed) : null; if (p == null) { const i = ap.querySelector('.sp-in'); if (i) i.focus(); return; } }
      lines.forEach((l) => { l.v = at.value; l.p = p; cell(l); });
      note = `All ${lines.length} line${lines.length === 1 ? '' : 's'} set to ${at.value}${p != null ? ' (' + SP().splitTxt(at.value, p) + ')' : ''}. Change any line, then Save.`; err = false; say();
    };
    // close
    const close = () => { ov.remove(); document.removeEventListener('keydown', esc1); };
    const esc1 = (e) => { if (e.key === 'Escape' && !busy) close(); };
    document.addEventListener('keydown', esc1);
    ov.querySelector('.cp-x').onclick = () => { if (!busy) close(); };
    ov.querySelector('#cp-cancel').onclick = () => { if (!busy) close(); };
    ov.addEventListener('click', (e) => { if (e.target === ov && !busy) close(); });
    box.addEventListener('click', (e) => e.stopPropagation());
    // save the changed lines, eight at a time
    save.onclick = async () => {
      const jobs = changed(); if (!jobs.length || busy || missingPct().length) return;
      busy = true; note = ''; err = false; say();
      const fails = [];
      for (let i = 0; i < jobs.length; i += 8) {
        await Promise.all(jobs.slice(i, i + 8).map((l) => app.saveClientType(l.b, l.a, l.v, isSplit(l.v) ? l.p : null)
          .then(() => { l.cur = l.v; l.curP = isSplit(l.v) ? l.p : null; })
          .catch((e) => fails.push(`${l.b} \u2013 ${l.a} (${e.message || e})`))));
      }
      busy = false;
      const ok = jobs.length - fails.length;
      if (!fails.length) { picked.clear(); flash = `Saved ${ok} client type${ok === 1 ? '' : 's'}. They are kept when new extracts are published.`; close(); app.render(); return; }
      err = true; note = `Saved ${ok}; ${fails.length} not saved: ${fails.slice(0, 3).join('; ')}${fails.length > 3 ? '\u2026' : ''}. Try Save again.`;
      ov.querySelectorAll('tr[data-k]').forEach((tr) => { const l = lines.find((x) => x.k === tr.dataset.k); if (l) { tr.children[1].innerHTML = label(l); cell(l); } });
      say();
    };
    say();
    const first = ov.querySelector('#cp-at'); if (first) first.focus();
  }

  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(enhance, 60); }).observe(document.documentElement, {childList: true, subtree: true});
})();
