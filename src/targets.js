/* Twincare Sales Dashboard: target engine.
   Monthly target = manual brand/rep target where one is saved (the true source for that month),
   otherwise calculated = last year's same month x (1 + brand growth %).
   The 12 calculated months add up to the full-year formula target, so the full-year target is adjusted by
   (manual - calculated) for every month that has a manual target. Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  let cache = {sig: '', brand: new Map(), rep: new Map()};
  const r2 = (x) => Math.round(x * 100) / 100;

  async function load(force) {
    const {S, sb, fyMonths} = A();
    if (!S.me) return cache;
    const keys = fyMonths().map((x) => x.key), sig = keys[0] + '|' + S.me.email;
    if (!force && cache.sig === sig) return cache;
    const [b, r] = await Promise.all([
      sb.from('brand_targets').select('brand,month,target').in('month', keys),
      sb.from('rep_targets').select('brand,rep_code,month,target').in('month', keys)]);
    cache = {sig, brand: new Map((b.data || []).map((x) => [x.brand + '|' + x.month, Number(x.target)])),
      rep: new Map((r.data || []).map((x) => [x.brand + '|' + x.rep_code + '|' + x.month, Number(x.target)]))};
    return cache;
  }
  // brand growth % from the CFM cheat sheet; a line with a manual client annual target keeps the brand's % in growth_base
  // (its growth_req then holds the client's implied growth), so the brand figure never picks up one client's target
  const baseG = (r) => ('growth_base' in r ? r.growth_base : r.growth_req);
  const growth = (brand) => { const row = A().S.rows.find((r) => r.brand === brand && baseG(r) != null); return row ? baseG(row) : 0; };
  // calculated monthly target from last year's same month (brand level, or one rep code within the brand)
  function calcBrand(brand, key, code) {
    const mo = Number(key.slice(5)); let ly = 0;
    for (const m of A().S.monthly) if (m.brand === brand && m.month_no === mo && (code == null || m.rep_code === code)) ly += m.pfy || 0;
    return r2(ly * (1 + growth(brand)));
  }
  const calcRep = (brand, code, key) => calcBrand(brand, key, code);
  // true monthly targets: {value, manual}
  function brandTarget(brand, key, manualMap) {
    const m = manualMap ? manualMap.get(brand) : cache.brand.get(brand + '|' + key);
    return m != null ? {value: m, manual: true} : {value: calcBrand(brand, key), manual: false};
  }
  function repTarget(brand, code, key, manualMap) {
    const m = manualMap ? manualMap.get(brand + '|' + code) : cache.rep.get(brand + '|' + code + '|' + key);
    return m != null ? {value: m, manual: true} : {value: calcRep(brand, code, key), manual: false};
  }
  // full-year adjustment for a set of client lines: brand level for managers/executives/admins,
  // rep level for reps or when a rep filter is on; not applied with an accounts (salon/TPO) filter
  function fyAdjust(rows, opt = {}) {
    const {S, fyMonths} = A();
    if (opt.seg || !rows.length) return 0;
    const months = fyMonths().map((x) => x.key);
    let adj = 0;
    if (S.me.role === 'rep' || opt.rep) {
      const pairs = new Set(rows.filter((r) => r.rep_code !== 'NOREP').map((r) => r.brand + '|' + r.rep_code));
      for (const p of pairs) { const [b, c] = p.split('|'); for (const k of months) { const m = cache.rep.get(p + '|' + k); if (m != null) adj += m - calcRep(b, c, k); } }
    } else {
      for (const b of new Set(rows.map((r) => r.brand))) for (const k of months) { const m = cache.brand.get(b + '|' + k); if (m != null) adj += m - calcBrand(b, k); }
    }
    return r2(adj);
  }
  const manualCount = () => cache.brand.size + cache.rep.size;

  window.TCTargets = {load, calcBrand, calcRep, brandTarget, repTarget, fyAdjust, manualCount, growth};
})();
