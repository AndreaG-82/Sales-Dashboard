/* Twincare Sales Dashboard: brand-specific notes and visits.
   Every client note and visit is saved against one brand, and people only see notes and visits for the brands
   they are assigned to (enforced in the database; this file handles the screen side).
   - Saving: the brand comes from the Brand filter when one is chosen, or from the only brand the user can see for
     that client; otherwise a small chooser asks which brand the note or visit is for.
   - Showing: each note is tagged with its brand ("[OLAPLEX] ...") and each visit shows its brand next to the
     planner's name. With a brand selected in the Brand filter, only that brand's notes and visits show.
   Loaded before app.js: it wraps the Supabase client that app.js creates. */
(() => {
  'use strict';
  const TABLES = new Set(['client_notes', 'client_visits']);
  const S = () => (window.TCApp && window.TCApp.S) || null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // brands this user can see for a client, from the rows already loaded under their access rules
  const brandsFor = (acc) => {
    const st = S(); if (!st || !Array.isArray(st.rows)) return [];
    return [...new Set(st.rows.filter((r) => r.account === acc && r.brand).map((r) => r.brand))].sort((a, b) => a.localeCompare(b));
  };
  const myBrandCount = () => { const st = S(); return st && Array.isArray(st.rows) ? new Set(st.rows.map((r) => r.brand)).size : 0; };
  const clientName = (acc) => { const st = S(); const r = st && st.rows && st.rows.find((x) => x.account === acc); return r ? r.client : acc; };
  const filterBrand = () => { const st = S(); return (st && st.f && st.f.brand) || ''; };

  // ---------- brand chooser ----------
  const choose = (items, table) => new Promise((resolve) => {
    const what = table === 'client_visits' ? 'visit' : 'note';
    const ov = document.createElement('div');
    ov.className = 'bs-ov';
    ov.innerHTML = `<div class="bs-box" role="dialog" aria-modal="true" aria-labelledby="bs-h">
      <h3 id="bs-h">Which brand is this ${what} for?</h3>
      <p class="bs-sub">${items.length === 1 ? `This client buys more than one of your brands.` : `These clients buy more than one of your brands.`} The ${what} will only be visible to people on the brand you choose.</p>
      ${items.map((it, i) => `<label class="bs-row"><span>${esc(clientName(it.account))}</span>
        <select data-i="${i}"><option value="">Choose a brand…</option>${it.brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>`).join('')}
      <p class="bs-err" aria-live="polite"></p>
      <div class="bs-act"><button type="button" class="bs-cancel">Cancel</button><button type="button" class="bs-ok">Save</button></div></div>`;
    document.body.appendChild(ov);
    const first = ov.querySelector('select'); if (first) first.focus();
    const done = (v) => { ov.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(null); };
    document.addEventListener('keydown', key);
    ov.querySelector('.bs-cancel').onclick = () => done(null);
    ov.querySelector('.bs-ok').onclick = () => {
      const sels = [...ov.querySelectorAll('select')];
      if (sels.some((s) => !s.value)) { ov.querySelector('.bs-err').textContent = 'Choose a brand for each client.'; return; }
      done(sels.map((s) => s.value));
    };
  });

  // ---------- showing ----------
  const decorate = (table, rows) => {
    if (!Array.isArray(rows)) return rows;
    let out = rows;
    const tag = myBrandCount() > 1 || out.some((r) => r.brand == null);
    if (table === 'client_notes') {
      out = out.map((r) => (typeof r.body === 'string' && 'brand' in r && (tag || r.brand == null)
        ? {...r, body: `[${r.brand || 'Brand not set'}] ${r.body}`} : r));
    } else if (tag) {
      out = out.map((r) => ('brand' in r && ('planned_name' in r || 'planned_by' in r)
        ? {...r, planned_name: `${r.planned_name || r.planned_by || ''} · ${r.brand || 'Brand not set'}`} : r));
    }
    return out;
  };
  const decorateResult = (table, res) => {
    if (!res || res.error || res.data == null) return res;
    if (Array.isArray(res.data)) return {...res, data: decorate(table, res.data)};
    if (typeof res.data === 'object') {
      const [one] = decorate(table, [res.data]);
      return {...res, data: one === undefined ? res.data : one};
    }
    return res;
  };
  // patch a query builder so its awaited result is decorated (filter methods return the same builder)
  const hookThen = (table, qb) => {
    if (!qb || typeof qb.then !== 'function' || qb.__bs) return qb;
    const orig = qb.then.bind(qb);
    qb.then = (ok, bad) => orig((res) => decorateResult(table, res)).then(ok, bad);
    qb.__bs = true;
    return qb;
  };
  const withBrandCol = (cols) => {
    if (cols == null || cols === '*' || /(^|,)\s*\*\s*(,|$)/.test(cols) || /(^|,)\s*brand\s*(,|$)/.test(cols)) return cols;
    return `${cols},brand`;
  };

  // ---------- saving ----------
  const fillBrands = async (table, values) => {
    const list = Array.isArray(values) ? values.map((v) => ({...v})) : [{...values}];
    const fb = filterBrand(), need = [];
    for (const row of list) {
      if (row.brand || !row.account) continue;
      const cands = brandsFor(row.account);
      if (fb && cands.includes(fb)) row.brand = fb;
      else if (cands.length === 1) row.brand = cands[0];
      else if (cands.length > 1) need.push({row, account: row.account, brands: cands});
    }
    if (need.length) {
      // one question per client, even if the same client has several rows
      const byAcc = new Map(); for (const n of need) { if (!byAcc.has(n.account)) byAcc.set(n.account, {account: n.account, brands: n.brands, rows: []}); byAcc.get(n.account).rows.push(n.row); }
      const items = [...byAcc.values()];
      const picked = await choose(items, table);
      if (!picked) return null;
      items.forEach((it, i) => it.rows.forEach((r) => { r.brand = picked[i]; }));
    }
    return Array.isArray(values) ? list : list[0];
  };
  const lazyInsert = (table, realFrom, values, opts) => {
    const chain = [];
    let started = null;
    const run = () => started || (started = (async () => {
      const filled = await fillBrands(table, values);
      if (filled === null) return {data: null, error: {message: 'Not saved: no brand chosen.', code: 'brand_cancelled'}, status: 400};
      let q = realFrom().insert(filled, opts);
      for (const [m, a] of chain) q = q[m](...a);
      return decorateResult(table, await q);
    })());
    const proxy = new Proxy({}, {
      get(_, p) {
        if (p === 'then') return (ok, bad) => run().then(ok, bad);
        if (p === 'catch') return (bad) => run().catch(bad);
        if (p === 'finally') return (f) => run().finally(f);
        return (...a) => { chain.push([p, a]); return proxy; };
      }
    });
    return proxy;
  };

  const wrapClient = (client) => {
    if (!client || client.__bs) return client;
    const from = client.from.bind(client);
    client.from = (table) => {
      const qb = from(table);
      if (!TABLES.has(table)) return qb;
      const sel = qb.select.bind(qb), ins = qb.insert.bind(qb), upd = qb.update.bind(qb), del = qb.delete.bind(qb);
      qb.select = (cols, o) => {
        let q = sel(withBrandCol(cols), o);
        const fb = filterBrand();
        if (fb && q && typeof q.eq === 'function') q = q.eq('brand', fb);  // Brand filter chosen: only that brand
        return hookThen(table, q);
      };
      qb.insert = (values, o) => lazyInsert(table, () => from(table), values, o);
      qb.update = (v, o) => {
        // never write a display tag back into the database
        const clean = {...v}; if (table === 'client_visits') delete clean.planned_name;
        if (table === 'client_notes' && typeof clean.body === 'string') clean.body = clean.body.replace(/^\[[^\]]+\]\s/, '');
        return hookThen(table, upd(clean, o));
      };
      qb.delete = (o) => del(o);
      return qb;
    };
    client.__bs = true;
    return client;
  };

  const install = () => {
    const sup = window.supabase;
    if (!sup || typeof sup.createClient !== 'function' || sup.__bs) return;
    const orig = sup.createClient.bind(sup);
    sup.createClient = (...a) => wrapClient(orig(...a));
    sup.__bs = true;
  };
  install();

  const css = document.createElement('style');
  css.textContent = `.bs-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}
.bs-box{background:#fff;color:#111;border-radius:10px;max-width:440px;width:100%;max-height:85vh;overflow:auto;padding:18px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.3);font-family:inherit}
.bs-box h3{margin:0 0 6px;font-size:1.05rem}.bs-sub{margin:0 0 12px;font-size:.85rem;color:#555}
.bs-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;border-top:1px solid #eee;font-size:.9rem}
.bs-row select{min-width:160px;padding:6px;font:inherit}.bs-err{color:#c8102e;min-height:1em;font-size:.85rem;margin:8px 0 0}
.bs-act{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}.bs-act button{padding:8px 14px;border-radius:6px;border:1px solid #ccc;background:#fff;font:inherit;cursor:pointer}
.bs-act .bs-ok{background:#c8102e;border-color:#c8102e;color:#fff}`;
  document.head.appendChild(css);
  window.TCBrandScope = {brandsFor, decorate, withBrandCol};
})();
