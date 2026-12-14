/* Twincare Sales Dashboard: client types on the Clients page (Find a client list), plus the Dashboard pie of
   % contribution by client type (see pie() below).
   Client types are saved per client per brand, so the column shows only when one brand is selected.
   Managers and admins choose a type next to each client and click "Save client types" at the top;
   everyone else sees the type read-only. Choosing "Salon & Online" or "Distribution & Online" shows an inline % box for
   Salon or Distribution; Online gets the rest (see splittype.js). "Set all clients listed below to…" marks many at once
   (only untyped ones by default) for review, with Undo before saving. Saving goes through TCApp.saveClientType (database function set_client_type, which checks access
   again). Unsaved choices stay marked until saved. Uses window.TCApp and window.TCSplit. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const SP = () => window.TCSplit;
  const isSplit = (v) => v === 'Salon & Online' || v === 'Distribution & Online';
  const pend = new Map(); // "brand|account" -> {b, a, v, p}; v '' = Not set, p = first type's % for a split type
  let busy = false, note = '', noteErr = false;
  const splitTxt = (type, p) => SP().splitTxt(type, p);

  const bad = () => [...pend.values()].filter((x) => isSplit(x.v) && x.p == null).length;
  const say = () => {
    const b = document.getElementById('cts'), m = document.getElementById('ctm2'); if (!b || !m) return;
    const n = pend.size, nb = bad();
    b.disabled = busy || !n || nb > 0;
    b.textContent = n ? `Save ${n} client type${n === 1 ? '' : 's'}` : 'Save client types';
    m.className = 'msg' + (noteErr || nb ? ' err' : '');
    m.textContent = busy ? `Saving ${n} client type${n === 1 ? '' : 's'}…`
      : nb ? `Enter a % between 1 and 99 for ${nb} split client type${nb === 1 ? '' : 's'} before saving.`
      : note || (n ? `${n} unsaved change${n === 1 ? '' : 's'}, marked in red.` : 'Choose a client type next to any client, then save.');
    const u = document.getElementById('blk-undo'); if (u) u.hidden = !undo;
  };

  async function save() {
    const app = A(), jobs = [...pend.entries()], fails = [];
    if (!jobs.length || busy || bad()) return;
    busy = true; note = ''; noteErr = false; undo = null; say();
    for (let i = 0; i < jobs.length; i += 8) {
      await Promise.all(jobs.slice(i, i + 8).map(([k, x]) => app.saveClientType(x.b, x.a, x.v, x.p)
        .then(() => pend.delete(k)).catch((e) => fails.push(`${x.a} (${e.message})`))));
    }
    busy = false;
    const ok = jobs.length - fails.length;
    noteErr = fails.length > 0;
    note = fails.length ? `Saved ${ok}; ${fails.length} not saved: ${fails.slice(0, 3).join('; ')}${fails.length > 3 ? '…' : ''}. Those are still marked; try Save again.`
      : `Saved ${ok} client type${ok === 1 ? '' : 's'}. They are kept when new extracts are published.`;
    app.render();
  }

  // one client's type cell (managers and admins): dropdown, plus the inline % box for a split type
  function fillCell(td, tb, acc) {
    const app = A(), {S, esc, CTYPES, NOT_SET} = app;
    const k = tb + '|' + acc, t = S.ctypes.get(k), now = t ? t.client_type : NOT_SET, nowP = t ? t.split_pct : null;
    const cur = now === NOT_SET ? '' : now;
    const pv = pend.get(k), v = pv ? pv.v : cur, p = pv ? pv.p : nowP;
    td.innerHTML = `<select class="ctl${pv ? ' dirty' : ''}" aria-label="Client type for ${esc(tb)}"><option value="">${NOT_SET}</option>${CTYPES.map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` +
      (isSplit(v) ? SP().editorHtml(v, p) : '');
    const sel = td.querySelector('select');
    const mark = (val, pct) => {
      if (val === cur && (!isSplit(val) || (pct != null && Number(pct) === Number(nowP)))) pend.delete(k);
      else pend.set(k, {b: tb, a: acc, v: val, p: isSplit(val) ? pct : null});
      note = ''; noteErr = false;
    };
    td.addEventListener('click', (e) => e.stopPropagation()); // don't open the client dashboard
    sel.addEventListener('change', () => {
      const val = sel.value;
      mark(val, isSplit(val) ? (val === now && nowP != null ? Number(nowP) : 70) : null);
      fillCell(td, tb, acc); say();
      const inp = td.querySelector('.sp-in'); if (inp) { inp.focus(); inp.select(); }
    });
    const ed = td.querySelector('.sp-ed');
    if (ed) ed.querySelector('.sp-in').addEventListener('input', () => {
      mark(sel.value, SP().readEditor(ed)); // live readout and validation, no redraw
      sel.classList.toggle('dirty', pend.has(k)); say();
    });
  }

  // bulk: set every client listed below to one type (only those with no type, by default). Changes are marked, not
  // saved, so they can be reviewed and undone before "Save".
  let undo = null;
  function bulkBar(card, tb) {
    const app = A(), {esc, CTYPES} = app;
    const box = document.createElement('div');
    box.className = 'ct-bulk';
    box.innerHTML = `<span class="ct-bulk-l">Set all clients listed below to</span>
      <select id="blk-t" aria-label="Client type to apply">${CTYPES.map((x) => `<option>${esc(x)}</option>`).join('')}</select>
      <span id="blk-p"></span>
      <label class="ct-bulk-c"><input type="checkbox" id="blk-only" checked> only those with no type yet</label>
      <button type="button" class="btn" id="blk-go">Apply</button>
      <button type="button" class="lnk" id="blk-undo" hidden>Undo</button>`;
    const t = box.querySelector('#blk-t'), pBox = box.querySelector('#blk-p');
    const drawP = () => { pBox.innerHTML = isSplit(t.value) ? SP().editorHtml(t.value, 70) : ''; const ed = pBox.firstChild; if (ed) ed.querySelector('.sp-in').addEventListener('input', () => SP().readEditor(ed)); };
    t.onchange = drawP; drawP();
    box.querySelector('#blk-go').onclick = (e) => {
      e.stopPropagation();
      const {S, NOT_SET} = A(), type = t.value, ed = pBox.firstChild, only = box.querySelector('#blk-only').checked;
      let pct = null;
      if (isSplit(type)) { pct = SP().readEditor(ed); if (pct == null) { ed.querySelector('.sp-in').focus(); return; } }
      const snap = new Map(pend); let n = 0, skipped = 0;
      for (const tr of document.querySelectorAll('#lbody tr[data-acc]')) {
        const acc = tr.dataset.acc, k = tb + '|' + acc, saved = S.ctypes.get(k);
        if (only && saved) { skipped++; continue; }
        if (saved && saved.client_type === type && (!isSplit(type) || Number(saved.split_pct) === pct)) { pend.delete(k); continue; }
        pend.set(k, {b: tb, a: acc, v: type, p: pct}); n++;
      }
      undo = snap; noteErr = false;
      note = n ? `${n} client${n === 1 ? '' : 's'} set to ${type}${pct != null ? ` (${SP().splitTxt(type, pct)})` : ''}, not saved yet${skipped ? `; ${skipped} already typed left as they are` : ''}. Review, then Save, or Undo.` : 'Nothing to change in this list.';
      document.querySelectorAll('#lbody td.ct-td').forEach((td) => td.remove()); enhance(); say();
    };
    box.querySelector('#blk-undo').onclick = (e) => {
      e.stopPropagation(); if (!undo) return;
      pend.clear(); for (const [k, x] of undo) pend.set(k, x); undo = null; note = 'Undone.'; noteErr = false;
      document.querySelectorAll('#lbody td.ct-td').forEach((td) => td.remove()); enhance(); say();
    };
    return box;
  }

  function enhance() {
    const app = A(); if (!app || !app.S.me) return;
    const {S, esc, CTYPES, NOT_SET} = app;
    if (S.tab !== 'clients' || S.client || !CTYPES) return;
    const table = document.getElementById('tb-list'), body = document.getElementById('lbody');
    if (!table || !body) return;
    const tb = S.f.brand && S.rows.some((r) => r.brand === S.f.brand) ? S.f.brand : '';
    const canType = S.me.role === 'admin' || S.me.role === 'manager';
    const card = table.closest('.card');
    if (card && !card.querySelector('.ct-hint')) {
      const box = document.createElement('div');
      box.innerHTML = (tb && canType ? '<div class="tools ct-bar" role="region" aria-label="Save client types"><button class="btn red" id="cts" disabled>Save client types</button><span class="msg" id="ctm2" aria-live="polite"></span></div>' : '') +
        `<p class="note ct-hint">${tb ? (canType ? `Client types shown and saved are for <b>${esc(tb)}</b>. For <b>Salon &amp; Online</b> or <b>Distribution &amp; Online</b>, type the % that is Salon or Distribution in the box that appears; Online gets the rest, and the client’s figures are split that way wherever client type is used.` : `Client types for <b>${esc(tb)}</b>; managers and admins set them.`) : 'Client types are saved per brand: pick a brand above to see and set them.'}</p>`;
      card.querySelector('h2').after(...box.childNodes);
      const b = document.getElementById('cts');
      if (b) { b.onclick = (e) => { e.stopPropagation(); save(); }; }
      setButtons(card);
      if (tb && canType) card.querySelector('.cts-tog').after(bulkBar(card, tb));
      say();
    }
    if (!tb) return;
    const hr = table.querySelector('thead tr');
    if (hr && !hr.querySelector('th.ct-th')) { const th = document.createElement('th'); th.className = 'l ct-th'; th.textContent = 'Client type'; hr.children[0].after(th); }
    for (const tr of body.querySelectorAll('tr[data-acc]')) {
      if (tr.querySelector('td.ct-td')) continue;
      const acc = tr.dataset.acc, t = S.ctypes.get(tb + '|' + acc), now = t ? t.client_type : NOT_SET, nowP = t ? t.split_pct : null;
      const td = document.createElement('td'); td.className = 'l ct-td';
      if (canType) fillCell(td, tb, acc);
      else td.innerHTML = now === NOT_SET ? `<span class="sub">${NOT_SET}</span>` : esc(now) + (isSplit(now) && nowP != null ? `<div class="mini">${esc(splitTxt(now, nowP))}</div>` : '');
      tr.children[0].after(td);
    }
  }

  // Clients page: "All / Type set / Not set" buttons (S.ctSet; the filtering itself is in splittype.js). Counts are
  // clients in view for the Brand, Rep and Client type filters; with all brands, a client counts under each that applies.
  function setButtons(card) {
    const app = A(), {S, esc, cnt} = app;
    if (card.querySelector('.cts-tog')) return;
    const base = SP() && SP().baseRows ? SP().baseRows() : S.rows;
    const rows = base.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!S.f.rep || r.rep === S.f.rep) && (!S.f.ctype || r.ctype === S.f.ctype));
    const all = new Set(), yes = new Set(), no = new Set();
    for (const r of rows) { all.add(r.account); (S.ctypes.has(r.brand + '|' + r.account) ? yes : no).add(r.account); }
    const cur = S.ctSet === 'set' || S.ctSet === 'notset' ? S.ctSet : '';
    const btn = (v, lab, n) => `<button type="button" class="lf-t ${cur === v ? 'on' : ''}" data-cts="${v}" aria-pressed="${cur === v}">${lab} <b>${cnt(n)}</b></button>`;
    const box = document.createElement('div');
    box.className = 'lf-tog cts-tog'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Client type set or not set');
    box.innerHTML = `<span class="cts-l">Client type:</span>${btn('', 'All', all.size)}${btn('set', 'Type set', yes.size)}${btn('notset', 'Not set', no.size)}` +
      (cur ? `<span class="mini cts-d">${cur === 'set' ? 'Showing brand lines that have a client type' : 'Showing brand lines with no client type yet'}${S.f.brand ? ' for ' + esc(S.f.brand) : ' (all your brands; totals cover only those lines)'}.</span>` : '');
    const hint = card.querySelector('.ct-hint');
    (hint || card.querySelector('h2')).after(box);
    box.querySelectorAll('[data-cts]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); S.ctSet = b.dataset.cts; app.render(); });
  }

  // ---------- Dashboard: % contribution by client type (pie) ----------
  // Share of this year's purchases (net, excl. VAT) by client type for the Brand and Rep filters; the Client type filter
  // is ignored here so every type shows, and the chosen type is highlighted. Click a slice or row to filter by that type.
  // A split line (Salon & Online, Distribution & Online) counts towards both types by its %.
  const PIE_COL = {'Salon': '#000000', 'Distribution': '#F9423A', 'Online': '#4A4A4A', 'Pure Player': '#8C8C8C', 'Specialist Retail': '#C8C8C8', 'Salon & Online': '#6E6E6E', 'Distribution & Online': '#6E6E6E', 'Not set': '#EFEFEF'};
  function pie() {
    const app = A(); if (!app || !app.S.me || !app.CTYPES) return;
    const {S, esc, rand, short, pct, neg, L, NOT_SET} = app;
    if (S.tab !== 'dash' || !S.rows.length || document.getElementById('ct-pie')) return;
    const anchor = document.getElementById('c-mon'), grid = anchor && anchor.closest('.grid');
    if (!grid) return;
    const rows = S.rows.filter((r) => (!S.f.brand || r.brand === S.f.brand) && (!S.f.rep || r.rep === S.f.rep));
    const by = new Map(app.CTYPES.filter((t) => !isSplit(t)).concat(NOT_SET).map((t) => [t, {t, cy: 0, py: 0, n: 0}]));
    let nSplit = 0;
    for (const r of rows) {
      const parts = SP() ? SP().partsOf(r, S.ctypes.get(r.brand + '|' + r.account)) : [{type: r.ctype, share: 1}];
      if (parts.length > 1) nSplit++;
      for (const p of parts) { const x = by.get(p.type) || by.get(NOT_SET); x.cy += r.cy * p.share; x.py += r.py * p.share; if (r.cy > 0) x.n++; }
    }
    const list = [...by.values()].filter((x) => x.cy || x.py);
    const posC = list.reduce((s, x) => s + Math.max(0, x.cy), 0), posP = list.reduce((s, x) => s + Math.max(0, x.py), 0);
    const shC = (x) => (posC > 0 ? Math.max(0, x.cy) / posC : null), shP = (x) => (posP > 0 ? Math.max(0, x.py) / posP : null);
    const p1 = (v) => (v == null ? '–' : (v * 100).toFixed(1) + '%');
    const R = 100, C = 110, sel = S.f.ctype;
    let svg = `<svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Share of purchases by client type">`;
    let a0 = -Math.PI / 2;
    list.filter((x) => shC(x) > 0).forEach((x, i) => {
      const f = shC(x), a1 = a0 + f * 2 * Math.PI, op = sel && sel !== x.t ? 0.3 : 1, stroke = x.t === NOT_SET ? '#9a9a9a' : '#fff';
      const tip = `${x.t}: ${p1(f)} (${rand(x.cy)})`;
      if (f > 0.99999) svg += `<circle class="ct-slice" data-ct="${esc(x.t)}" cx="${C}" cy="${C}" r="${R}" fill="${PIE_COL[x.t]}" stroke="${stroke}" opacity="${op}"><title>${esc(tip)}</title></circle>`;
      else {
        const pt = (a) => `${(C + R * Math.cos(a)).toFixed(2)} ${(C + R * Math.sin(a)).toFixed(2)}`;
        svg += `<path class="ct-slice" style="animation-delay:${i * 70}ms" data-ct="${esc(x.t)}" d="M ${C} ${C} L ${pt(a0)} A ${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${pt(a1)} Z" fill="${PIE_COL[x.t]}" stroke="${stroke}" stroke-width="1.5" opacity="${op}"><title>${esc(tip)}</title></path>`;
      }
      a0 = a1;
    });
    svg += posC > 0 ? '</svg>' : `<text x="${C}" y="${C}" text-anchor="middle" font-size="12" fill="#666">No purchases</text></svg>`;
    const l = L(), totC = list.reduce((s, x) => s + x.cy, 0), totP = list.reduce((s, x) => s + x.py, 0);
    const ns = by.get(NOT_SET), negs = list.filter((x) => x.cy < 0).map((x) => x.t);
    const card = document.createElement('section');
    card.className = 'card'; card.id = 'ct-pie';
    card.innerHTML = `<h2>Contribution by client type</h2>
      <p class="note">Share of ${esc(l.cy)} purchases so far (net, excl. VAT) by client type for ${S.f.brand ? esc(S.f.brand) : 'all your brands'}${S.f.rep ? ', ' + esc(S.f.rep) : ''}, with ${esc(l.py)} for the same period alongside. ${sel ? `The client type filter is ignored here so every type shows; <b>${esc(sel)}</b> is highlighted. ` : ''}${nSplit ? `${nSplit} split line${nSplit === 1 ? '' : 's'} (Salon &amp; Online, Distribution &amp; Online) ${nSplit === 1 ? 'is' : 'are'} counted towards both types by ${nSplit === 1 ? 'its' : 'their'} %. ` : ''}${ns.cy || ns.py ? 'Not set = lines no manager has typed yet; set them on the Clients page. ' : ''}${negs.length ? `Net credits in ${esc(negs.join(', '))} are left out of the shares. ` : ''}Click a type to filter the dashboard.</p>
      <div class="ct-pie-wrap"><div class="ct-pie-svg">${svg}</div>
      <div class="scroll"><table class="t"><thead><tr><th class="l">Client type</th><th>${esc(l.cy)}</th><th>Share</th><th class="sec">${esc(l.py)}</th><th class="sec">${esc(l.py)} share</th><th>Growth</th><th class="sec">Lines buying</th></tr></thead><tbody>
      ${list.map((x) => `<tr class="click${sel === x.t ? ' sel' : ''}" data-ct="${esc(x.t)}"><td class="l"><i class="ct-sw" style="background:${PIE_COL[x.t]}"></i>${esc(x.t)}</td><td>${rand(x.cy)}</td><td><b>${p1(shC(x))}</b></td><td class="sec">${rand(x.py)}</td><td class="sec">${p1(shP(x))}</td><td class="${neg(x.py > 0 ? x.cy - x.py : null)}">${x.py > 0 ? pct(x.cy / x.py - 1) : 'New'}</td><td class="sec">${x.n}</td></tr>`).join('') || '<tr><td class="l" colspan="7">No purchases for this selection.</td></tr>'}
      <tr class="tot"><td class="l">Total</td><td>${rand(totC)}</td><td>100%</td><td class="sec">${rand(totP)}</td><td class="sec">100%</td><td class="${neg(totP > 0 ? totC - totP : null)}">${totP > 0 ? pct(totC / totP - 1) : '–'}</td><td class="sec"></td></tr>
      </tbody></table></div></div>`;
    grid.after(card);
    card.addEventListener('click', (e) => {
      const el = e.target.closest('[data-ct]'); if (!el) return;
      e.stopPropagation();
      S.f.ctype = S.f.ctype === el.dataset.ct ? '' : el.dataset.ct;
      app.render();
    });
  }

  const css = document.createElement('style');
  css.textContent = '.ctl{font:inherit;font-size:.8rem;padding:.3rem;min-height:32px;max-width:11rem;border:1px solid #000;border-radius:3px;background:#fff}.ctl.dirty{outline:2px solid var(--red);outline-offset:1px}.ct-bar{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.78);-webkit-backdrop-filter:blur(16px) saturate(180%);backdrop-filter:blur(16px) saturate(180%);box-shadow:0 6px 12px -10px rgba(0,0,0,.35);padding:.45rem 0;align-items:center;gap:.6rem}.ct-hint{border-left:3px solid var(--red);padding:.35rem .6rem;background:#fafafa}.cts-tog{align-items:center}.cts-l{font-size:.8rem;font-weight:700;margin-right:.2rem}.cts-d{flex-basis:100%}' +
    '.ct-pie-wrap{display:flex;flex-wrap:wrap;gap:1.25rem;align-items:center}.ct-pie-svg{flex:0 0 220px;max-width:100%}.ct-pie-svg svg{max-width:100%;height:auto}.ct-pie-wrap .scroll{flex:1 1 340px}' +
    '.ct-sw{display:inline-block;width:.8rem;height:.8rem;border-radius:2px;margin-right:.45rem;vertical-align:-1px;border:1px solid #9a9a9a}.ct-slice{cursor:pointer;transition:opacity .2s;animation:ctIn .45s ease-out both}' +
    '@keyframes ctIn{from{opacity:0}}@media (prefers-reduced-motion:reduce){.ct-slice{animation:none}}' +
    '.ct-bulk{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem .6rem;margin:.5rem 0 .75rem;padding:.5rem .6rem;border:1px solid #E5E5E5;border-radius:8px;font-size:.8rem}' +
    '.ct-bulk-l{font-weight:700}.ct-bulk select{font:inherit;padding:.3rem;min-height:32px;border:1px solid #000;border-radius:6px;background:#fff}.ct-bulk-c{display:flex;align-items:center;gap:.3rem}' +
    '.ct-bulk .sp-ed{margin-top:0}.ct-td .sp-ed{max-width:13rem}' +
    '.cts-tog .lf-t:active,.ct-bulk .btn:active,.ct-bar .btn:active{transform:scale(.97);transition:transform 100ms ease-out}' +
    '@media (prefers-reduced-motion:reduce){.cts-tog .lf-t:active,.ct-bulk .btn:active,.ct-bar .btn:active{transform:none}}' +
    '@media (prefers-reduced-transparency:reduce){.ct-bar{background:#fff;-webkit-backdrop-filter:none;backdrop-filter:none}}' +
    '@media (prefers-contrast:more){.ct-bar{background:#fff;backdrop-filter:none;border-bottom:1px solid #000}}';
  document.head.appendChild(css);

  let tick;
  new MutationObserver(() => {
    if (tick) return;
    tick = setTimeout(() => { tick = null; enhance(); pie(); }, 40);
  }).observe(document.getElementById('app'), {childList: true, subtree: true});
})();
