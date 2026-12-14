/* Twincare Sales Dashboard: "How to win this salon" on the prospect page.
   For prospecting reps. On a prospect's pop-up the rep picks the brands the salon uses now (ci_prospect_current). For
   each of those brands, set against the Twincare brands on the prospect, the panel shows, from published facts only
   (brand websites, product catalogues and brand documents; nothing typed in by users):
   - Their strengths: the competitor's own positioning, hero products and technology (labelled as brand claims);
   - Gaps you can fill: categories (ci_arenas) our brand covers that are not found in the competitor's published facts;
   - Head to head: categories both cover where our brand has a published proof point (hero, technology or claim);
   - An opening angle and one question for the salon owner.
   "Not found" means not in the competitor's published facts, so the rep confirms it with the salon. Brands without a
   product catalogue are flagged, because their gaps are less certain.
   Data: ci_brands, ci_arenas, ci_brand_arenas, ci_brand_coverage, ci_claims, ci_prospect_current (database rules decide
   who sees which prospect). Uses window.TCApp and window.TCProspects. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const P = () => window.TCProspects;
  const cache = {brands: null, arenas: null, ev: new Map(), claims: new Map(), cov: new Map()};
  const open = new Set(); // competitor cards the rep has expanded (code|brand)

  const css = document.createElement('style');
  css.textContent = [
    '.pw{margin:.2rem 0 .6rem}',
    '.pw-use{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin:.3rem 0 .6rem}',
    '.pw-chip{display:inline-flex;align-items:center;gap:.35rem;border:1px solid #000;border-radius:16px;padding:.2rem .3rem .2rem .7rem;font-size:.82rem;font-weight:700;background:#fff}',
    '.pw-chip button{border:0;background:#000;color:#fff;border-radius:50%;width:22px;height:22px;line-height:22px;padding:0;cursor:pointer;font-size:.8rem}',
    '.pw-use select{font:inherit;font-size:.85rem;border:1px solid #999;border-radius:4px;padding:.3rem .4rem;min-height:34px;max-width:100%}',
    '.pw-card{border:1px solid var(--line,#e3e3e3);border-left:4px solid var(--red,#F9423A);border-radius:4px;padding:.6rem .75rem;margin:.5rem 0;background:#fff}',
    '.pw-card h5{margin:0;font-size:.9rem;display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}',
    '.pw-warn{font-size:.7rem;font-weight:700;color:#7a5200;background:#fff4d6;border-radius:3px;padding:.05rem .4rem}',
    '.pw-sec{margin:.45rem 0 0}.pw-sec b.t{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.05em;color:#444;margin-bottom:.1rem}',
    '.pw-sec ul{margin:0;padding-left:1.05rem;font-size:.84rem}.pw-sec li{margin:.12rem 0}',
    '.pw-us{margin-top:.55rem;padding-top:.45rem;border-top:1px dashed #ccc}',
    '.pw-us h6{margin:0 0 .1rem;font-size:.85rem;display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}',
    '.pw-angle{font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em;background:#111;color:#fff;border-radius:9px;padding:.08rem .5rem}',
    '.pw-claim{font-size:.62rem;font-weight:700;color:var(--red,#F9423A);margin-left:.25rem;white-space:nowrap}',
    '.pw-ask{margin:.35rem 0 0;font-size:.84rem;background:var(--canvas,#F0EEE9);border-radius:3px;padding:.35rem .5rem}',
    '.pw-more{border:0;background:none;color:var(--red,#F9423A);font-weight:700;cursor:pointer;padding:.2rem 0;font-size:.8rem}',
    '.pw-foot{font-size:.72rem;color:#555;margin:.3rem 0 0}'
  ].join('\n');
  document.head.appendChild(css);

  const e = (s) => A().esc(s == null ? '' : String(s));
  async function base() {
    const sb = A().sb;
    if (!cache.brands) {
      const [b, a] = await Promise.all([
        sb.from('ci_brands').select('key,display_name,status,sector,dashboard_brand').order('display_name'),
        sb.from('ci_arenas').select('key,label,pattern,question,sort,sectors').order('sort')]);
      if (b.error) throw b.error; if (a.error) throw a.error;
      cache.brands = b.data || [];
      cache.arenas = (a.data || []).map((x) => { let re = null; try { re = new RegExp(x.pattern.replace(/\\m|\\M/g, '\\b'), 'i'); } catch (err) { /* keep null */ } return {...x, re}; });
    }
  }
  async function facts(keys) {
    const need = keys.filter((k) => !cache.ev.has(k));
    if (need.length) {
      const sb = A().sb;
      const [ev, cl, cv] = await Promise.all([
        sb.from('ci_brand_arenas').select('*').in('brand_key', need),
        sb.from('ci_claims').select('brand_key,claim_type,claim,is_brand_claim').in('brand_key', need).in('claim_type', ['positioning', 'usp', 'technology', 'claim']).order('id'),
        sb.from('ci_brand_coverage').select('*').in('brand_key', need)]);
      for (const r of [ev, cl, cv]) if (r.error) throw r.error;
      for (const k of need) { cache.ev.set(k, new Map()); cache.claims.set(k, []); }
      for (const r of ev.data || []) cache.ev.get(r.brand_key).set(r.arena, r);
      for (const r of cl.data || []) if (!/^\s*(no |none|not )/i.test(r.claim)) cache.claims.get(r.brand_key).push(r);
      for (const r of cv.data || []) cache.cov.set(r.brand_key, r);
    }
  }
  const brand = (k) => cache.brands.find((b) => b.key === k);
  const arena = (k) => cache.arenas.find((a) => a.key === k);
  // the part of a fact that is about this category (a long range list is cut down to the matching items)
  const evidence = (r) => {
    if (!r) return '';
    const a = arena(r.arena), re = a && a.re;
    if (r.claims && r.claims.length) {
      const c = r.claims[0];
      if (!re) return c;
      const bits = [...new Set(c.split(/[;,()]|: /).map((x) => x.trim()).filter((x) => x && re.test(x)))];
      return bits.length && c.length > 110 ? bits.slice(0, 3).join(', ') : c;
    }
    const names = [...new Set(r.product_names || [])];
    if (names.length) return names.slice(0, 3).join(', ') + (r.products > names.length ? ` (${r.products} products)` : '');
    return '';
  };

  // the comparison: facts only, worked out the same way every time
  function compare(us, them) {
    const U = cache.ev.get(us) || new Map(), T = cache.ev.get(them) || new Map();
    const sec = (brand(them) || {}).sector;
    const order = (k) => (arena(k) || {sort: 999}).sort;
    const relevant = [...U.keys()].filter((k) => { const a = arena(k); return a && a.sectors.includes(sec); }).sort((a, b) => order(a) - order(b));
    const gaps = relevant.filter((k) => !T.has(k)).map((k) => ({arena: k, ours: U.get(k)}));
    const h2h = relevant.filter((k) => T.has(k) && U.get(k).has_proof).map((k) => ({arena: k, ours: U.get(k), theirs: T.get(k)}));
    const cov = cache.cov.get(them) || {facts: 0, products: 0};
    const thin = !cov.products;
    let angle, why;
    if (gaps.length >= 2) { angle = 'Add alongside'; why = `${gaps.length} categories not found in their published range`; }
    else if (h2h.length && gaps.length < 2) { angle = 'Win on proof'; why = 'same categories: lead with our proof points'; }
    else if (gaps.length === 1) { angle = 'Fill one gap'; why = 'one category not found in their published range'; }
    else { angle = 'Open play'; why = 'no clear gap in the facts: ask what is missing'; }
    const ask = (gaps[0] && arena(gaps[0].arena).question) || (h2h[0] && arena(h2h[0].arena).question) || 'What would you change about your current range if you could?';
    return {gaps, h2h, angle, why, ask, thin};
  }

  // ---------- drawing ----------
  function ourBrands(code) {
    const p = P() && P().get(code); if (!p) return [];
    return cache.brands.filter((b) => b.status === 'twincare' && p.brands.includes(b.dashboard_brand)).map((b) => b.key);
  }
  async function current(code) {
    const {data, error} = await A().sb.from('ci_prospect_current').select('brand_key').eq('code', code).order('added_at');
    if (error) throw error;
    return (data || []).map((r) => r.brand_key);
  }
  function themCard(code, us, them) {
    const t = brand(them); if (!t) return '';
    const strengths = (cache.claims.get(them) || []).filter((c) => ['positioning', 'usp', 'technology'].includes(c.claim_type)).slice(0, 3);
    const cmp = us.map((u) => ({u, ...compare(u, them)}));
    const key = code + '|' + them, full = open.has(key);
    const thin = cmp.length ? cmp[0].thin : !(cache.cov.get(them) || {}).products;
    const usBlocks = cmp.map((c) => {
      const g = c.gaps.slice(0, full ? 8 : 3), h = c.h2h.slice(0, full ? 6 : 2);
      return `<div class="pw-us"><h6>${e(brand(c.u).display_name)} <span class="pw-angle">${e(c.angle)}</span> <span class="sub">${e(c.why)}</span></h6>
        ${g.length ? `<div class="pw-sec"><b class="t">Gaps you can fill</b><ul>${g.map((x) => `<li><b>${e(arena(x.arena).label)}</b>: not found in their published range. Ours: ${e(evidence(x.ours))}</li>`).join('')}</ul></div>` : ''}
        ${h.length ? `<div class="pw-sec"><b class="t">Head to head</b><ul>${h.map((x) => `<li><b>${e(arena(x.arena).label)}</b>: ours, ${e(evidence(x.ours))}<span class="pw-claim">brand claim</span>${evidence(x.theirs) ? `; theirs, ${e(evidence(x.theirs))}` : ''}</li>`).join('')}</ul></div>` : ''}
        <p class="pw-ask"><b>Ask:</b> ${e(c.ask)}</p></div>`;
    }).join('');
    const more = cmp.some((c) => c.gaps.length > 3 || c.h2h.length > 2);
    return `<div class="pw-card"><h5>vs ${e(t.display_name)}${thin ? ' <span class="pw-warn" title="No public product catalogue for this brand: gaps come from its profile only">Fewer facts: check gaps with the salon</span>' : ''}</h5>
      ${strengths.length ? `<div class="pw-sec"><b class="t">Their strengths (respect these)</b><ul>${strengths.map((s) => `<li>${e(s.claim)}${s.is_brand_claim ? '<span class="pw-claim">brand claim</span>' : ''}</li>`).join('')}</ul></div>` : ''}
      ${usBlocks || '<p class="pw-foot">Add a Twincare brand to this prospect to see how to win against this brand.</p>'}
      ${more ? `<button type="button" class="pw-more" data-pwmore="${e(key)}">${full ? 'Show less' : 'Show all'}</button>` : ''}</div>`;
  }
  async function paint(sec, code) {
    try {
      await base();
      const us = ourBrands(code), cur = await current(code);
      await facts([...new Set([...us, ...cur])]);
      const comps = cache.brands.filter((b) => b.status === 'competitor' && !cur.includes(b.key));
      const chips = cur.map((k) => `<span class="pw-chip">${e((brand(k) || {}).display_name || k)}<button type="button" data-pwdel="${e(k)}" aria-label="Remove ${e((brand(k) || {}).display_name || k)}">×</button></span>`).join('');
      const pick = `<select data-pwadd aria-label="Add a brand the salon uses now"><option value="">＋ Add a brand they use now…</option>${comps.map((b) => `<option value="${e(b.key)}">${e(b.display_name)}</option>`).join('')}</select>`;
      const cards = cur.map((k) => themCard(code, us, k)).join('');
      sec.innerHTML = `<h4 class="pr-h">How to win this salon</h4>
        <div class="pw-use"><span class="sub">They use now:</span>${chips}${pick}</div>
        ${cur.length ? cards : '<p class="pw-foot">Pick the brands this salon uses now to see their strengths, the gaps our brands can fill and a question to open with.</p>'}
        ${cur.length ? '<p class="pw-foot">Built from the brands\' own websites, product catalogues and brand documents (checked monthly). Brand claims are the brand\'s own marketing. "Not found" means not in their published facts: confirm it with the salon before you rely on it.</p>' : ''}`;
      sec.dataset.code = code;
    } catch (err) {
      console.warn('prospectwin.js', err);
      sec.innerHTML = `<h4 class="pr-h">How to win this salon</h4><p class="pw-foot">Could not load: ${e(err.message || err)}</p>`;
    }
  }

  // ---------- wiring into the prospect pop-up ----------
  function codeOf(box) {
    const s = box.querySelector('.cr-sub'); if (!s) return '';
    const c = s.textContent.split('·')[0].trim();
    return /^PRSP-\d+$/.test(c) ? c : '';
  }
  function mount() {
    for (const box of document.querySelectorAll('.pr-box')) {
      const det = box.querySelector('.pr-det'); if (!det) continue; // view mode only (not the edit form)
      if (box.querySelector('.pw')) continue;
      const code = codeOf(box); if (!code) continue;
      const sec = document.createElement('section'); sec.className = 'pw';
      sec.innerHTML = '<h4 class="pr-h">How to win this salon</h4><p class="pw-foot">Loading…</p>';
      det.after(sec);
      paint(sec, code);
    }
  }
  document.addEventListener('change', async (ev) => {
    const s = ev.target.closest && ev.target.closest('.pw [data-pwadd]'); if (!s || !s.value) return;
    const sec = s.closest('.pw'), code = sec.dataset.code;
    const {error} = await A().sb.from('ci_prospect_current').insert({code, brand_key: s.value, added_by: A().S.me.email.toLowerCase()});
    if (error) { sec.querySelector('.pw-foot') && (sec.querySelector('.pw-foot').textContent = 'Could not save: ' + error.message); return; }
    paint(sec, code);
  });
  document.addEventListener('click', async (ev) => {
    const d = ev.target.closest && ev.target.closest('.pw [data-pwdel]');
    if (d) {
      const sec = d.closest('.pw'), code = sec.dataset.code;
      const {error} = await A().sb.from('ci_prospect_current').delete().eq('code', code).eq('brand_key', d.dataset.pwdel);
      if (!error) paint(sec, code);
      return;
    }
    const m = ev.target.closest && ev.target.closest('.pw [data-pwmore]');
    if (m) { const k = m.dataset.pwmore; if (open.has(k)) open.delete(k); else open.add(k); paint(m.closest('.pw'), m.closest('.pw').dataset.code); }
  });
  let q = false;
  const queue = () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; try { if (window.TCApp && A().S && A().S.me) mount(); } catch (err) { console.warn('prospectwin.js', err); } }); };
  const start = () => { new MutationObserver(queue).observe(document.body, {childList: true, subtree: true}); queue(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.TCWin = {compare: (u, t) => compare(u, t), refresh: () => { cache.brands = null; cache.ev.clear(); cache.claims.clear(); cache.cov.clear(); }};
})();
