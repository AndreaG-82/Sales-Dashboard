/* Twincare Sales Dashboard: Battlecards (competitive intelligence).
   A "Battlecards" tab for admins, executives, managers and reps, built on the ci_ tables:
   - Compare: pick one of our brands and a competitor; both sides show the brand snapshot, catalogue size and price range
     (in each store's own currency; only ZAR rows are SA prices) and the sourced facts from the brand profiles, with the
     brand's own marketing claims labelled as claims. Below that, the battlecards for the pair.
   - Battlecards: managers (for their own brands) and admins create a card from the facts (pre-filled, then edited),
     save it as a draft and approve it. Reps only ever see approved cards for brands they sell (database rule,
     ci_battlecards RLS). Editing an approved card sends it back to "needs review" (database trigger).
   - To review: drafts and cards sent back (for example after a catalogue change on the 1st of the month).
   - Field intel: anyone logs what they hear in salons; reps see their own, managers see all and mark them verified.
   - Changes: the monthly catalogue change log (new / removed products, price changes).
   Uses window.TCApp. Facts come from ci_brands, ci_claims, ci_sources, ci_product_summary, ci_battlecards,
   ci_field_intel and ci_change_log; every rule about who sees what is enforced in the database. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  const C = {open: false, view: 'compare', tw: '', comp: '', card: null, edit: null, brands: null, facts: new Map(), msg: ''};
  const ROLES = ['admin', 'executive', 'manager', 'rep'];
  const role = () => (A() && A().S && A().S.me ? A().S.me.role : '');
  const canUse = () => ROLES.includes(role());
  const canWrite = () => role() === 'admin' || role() === 'manager';
  const isMgr = () => ['admin', 'executive', 'manager'].includes(role());
  const e = (s) => A().esc(s == null ? '' : String(s));

  const GROUPS = [
    ['positioning', 'Positioning', true], ['usp', 'Hero / featured products', true], ['technology', 'Technology & key ingredients', true],
    ['claim', 'Performance & product claims', true], ['pro_offer', 'Salon & education offer', false], ['range', 'Ranges', false],
    ['company', 'Company & origin', false], ['gap', 'Gaps / to verify', false]
  ];
  const ARENAS = ['Permanent colour', 'Demi / gloss colour', 'Lightening & blonding', 'Bond repair', 'Care (wash & treat)', 'Smoothing', 'Styling & finishing', 'Scalp & thinning hair', 'Electrical tools', "Men's & barber", 'Professional skincare', 'Waxing', 'Pedicure & body'];
  const AUD = {rep: 'Field rep', salon_owner: 'Salon owner pitch', management: 'Management', training: 'Training'};
  const STATUS = {draft: 'Draft', approved: 'Approved', needs_review: 'Needs review', retired: 'Retired'};
  const INTEL = {price: 'Price', promotion: 'Promotion / deal', switching: 'Salon switching', objection: 'Objection heard', launch: 'New launch', education: 'Education / event', other: 'Other'};

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '#bc-root{display:flex;flex-direction:column;gap:1rem}',
    '.bc-sub{display:flex;flex-wrap:wrap;gap:.4rem}',
    '.bc-sub button{border:1px solid #000;background:#fff;border-radius:3px;padding:.4rem .8rem;font-weight:700;cursor:pointer;min-height:36px}',
    '.bc-sub button.on{background:#000;color:#fff}',
    '.bc-sub .bc-count{display:inline-block;min-width:1.2rem;margin-left:.35rem;padding:0 .3rem;border-radius:9px;background:var(--red,#F9423A);color:#fff;font-size:.72rem}',
    '.bc-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,26rem),1fr));gap:1rem}',
    '.bc-brand h2{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}',
    '.bc-tag{display:inline-block;font-size:.65rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:.1rem .45rem;border-radius:2px;border:1px solid currentColor}',
    '.bc-tag.tw{color:var(--red,#F9423A)}.bc-tag.co{color:#444}',
    '.bc-st{display:inline-block;font-size:.7rem;font-weight:700;padding:.1rem .5rem;border-radius:9px;background:#eee;color:#111;white-space:nowrap}',
    '.bc-st.approved{background:#111;color:#fff}.bc-st.needs_review{background:var(--red,#F9423A);color:#fff}.bc-st.retired{background:#ddd;color:#666}',
    '.bc-g{margin:.6rem 0 0}.bc-g h3{font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;margin:0 0 .2rem;color:#444}',
    '.bc-g ul{margin:0;padding-left:1.1rem;font-size:.82rem}.bc-g li{margin:.15rem 0}',
    '.bc-claim{font-size:.65rem;font-weight:700;color:var(--red,#F9423A);margin-left:.3rem;white-space:nowrap}',
    '.bc-snap{font-size:.85rem;margin:.2rem 0 .5rem}',
    '.bc-card dl{display:grid;grid-template-columns:minmax(8rem,12rem) 1fr;gap:.4rem 1rem;margin:.5rem 0;font-size:.85rem}',
    '.bc-card dt{font-weight:700}.bc-card dd{margin:0;white-space:pre-wrap}',
    '.bc-form{display:grid;gap:.75rem}.bc-form label{display:grid;gap:.25rem;font-size:.8rem;font-weight:700}',
    '.bc-form textarea,.bc-form input,.bc-form select{font:inherit;font-weight:400;border:1px solid #ccc;border-radius:3px;padding:.45rem .55rem;width:100%}',
    '.bc-form textarea{min-height:5.5rem;resize:vertical}',
    '.bc-form .hint{font-weight:400;color:var(--muted,#666);font-size:.72rem}',
    '.bc-row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}',
    '.bc-msg{font-size:.85rem}.bc-msg.err{color:var(--red,#F9423A)}',
    '@media (max-width:700px){.bc-card dl{grid-template-columns:1fr}}'
  ].join('\n');
  document.head.appendChild(css);

  // ---------- data ----------
  const sb = () => A().sb;
  async function brands() {
    if (C.brands) return C.brands;
    const {data, error} = await sb().from('ci_brands').select('key,display_name,status,sector,dashboard_brand,snapshot,last_researched').order('display_name');
    if (error) throw error;
    C.brands = data || [];
    return C.brands;
  }
  const bName = (k) => { const b = (C.brands || []).find((x) => x.key === k); return b ? b.display_name : k; };
  async function facts(key) {
    if (C.facts.has(key)) return C.facts.get(key);
    const [cl, ps, so] = await Promise.all([
      sb().from('ci_claims').select('id,claim_type,claim,is_brand_claim,source_id').eq('brand_key', key).order('id'),
      sb().from('ci_product_summary').select('*').eq('brand_key', key),
      sb().from('ci_sources').select('id,kind,title,url,captured_at').eq('brand_key', key).order('id')
    ]);
    for (const r of [cl, ps, so]) if (r.error) throw r.error;
    const f = {claims: cl.data || [], products: ps.data || [], sources: so.data || []};
    C.facts.set(key, f);
    return f;
  }
  const money = (v, cur) => {
    if (v == null) return '–';
    const n = Number(v), code = String(cur || '').replace(/\s*\(verify\)/i, '');
    const s = n.toLocaleString('en-ZA', {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2});
    return code === 'ZAR' ? 'R' + s : s + ' ' + code;
  };

  // ---------- shell ----------
  function injectTab() {
    if (!canUse()) return;
    const nav = document.querySelector('#app nav.tabs');
    if (!nav || nav.dataset.edu === '1' || nav.querySelector('[data-bctab]')) return;
    const b = document.createElement('button'); b.type = 'button'; b.dataset.bctab = 'battle'; b.textContent = 'Battlecards';
    b.onclick = () => openTab();
    const after = nav.querySelector('[data-ftab]') || [...nav.children].filter((x) => x.tagName === 'BUTTON' && !x.classList.contains('tc-more-btn')).pop();
    if (after) after.after(b); else nav.appendChild(b);
    nav.addEventListener('click', (ev) => { const x = ev.target.closest('button'); if (x && !x.dataset.bctab && !x.classList.contains('tc-more-btn')) C.open = false; }, true);
    if (C.open) mark();
  }
  const mark = () => document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.bctab === 'battle'));
  function openTab() {
    const {S} = A();
    C.open = true; S.tab = 'battle'; S.client = null; mark();
    const main = document.getElementById('main'); if (!main) return;
    main.onclick = null;
    draw(main);
  }
  function main() { return document.getElementById('main'); }

  async function draw(m) {
    m = m || main(); if (!m) return;
    if (!document.getElementById('bc-root')) m.innerHTML = '<div id="bc-root"><div class="card"><p class="note">Loading battlecards…</p></div></div>';
    const root = document.getElementById('bc-root');
    try {
      await brands();
      const tabs = [['compare', 'Compare brands'], ['cards', 'Battlecards']];
      let pending = 0;
      if (isMgr()) {
        const {count} = await sb().from('ci_battlecards').select('id', {count: 'exact', head: true}).in('status', ['draft', 'needs_review']);
        pending = count || 0;
        tabs.push(['review', 'To review']);
      }
      tabs.push(['intel', 'Field intel'], ['changes', 'Catalogue changes']);
      const head = `<div class="card"><h2>Battlecards</h2><p class="note">Sourced facts about Twincare brands and competitors, and how to win the conversation. Brand marketing claims are labelled as claims: they are not Twincare findings. Prices are in each website's own currency; only rand prices are SA prices.</p>
        <div class="bc-sub" role="tablist">${tabs.map(([k, t]) => `<button type="button" data-cview="${k}" class="${C.view === k ? 'on' : ''}">${e(t)}${k === 'review' && pending ? `<span class="bc-count">${pending}</span>` : ''}</button>`).join('')}</div>
        ${C.msg ? `<p class="bc-msg ${C.msgErr ? 'err' : ''}">${e(C.msg)}</p>` : ''}</div>`;
      C.msg = ''; C.msgErr = false;
      let body = '';
      if (C.edit) body = await drawEditor();
      else if (C.card) body = await drawCard(C.card);
      else if (C.view === 'compare') body = await drawCompare();
      else if (C.view === 'cards') body = await drawList(false);
      else if (C.view === 'review') body = await drawList(true);
      else if (C.view === 'intel') body = await drawIntel();
      else if (C.view === 'changes') body = await drawChanges();
      root.innerHTML = head + body;
    } catch (err) {
      console.warn('battlecards.js', err);
      root.innerHTML = `<div class="card"><h2>Battlecards</h2><p class="bc-msg err">Could not load: ${e(err.message || err)}</p></div>`;
    }
  }

  // ---------- compare ----------
  function myBrandKeys() {
    const {S} = A(); const mine = new Set((S.rows || []).map((r) => r.brand));
    return new Set(C.brands.filter((b) => b.status === 'twincare' && mine.has(b.dashboard_brand)).map((b) => b.key));
  }
  function brandSelects() {
    const mine = myBrandKeys();
    const tw = C.brands.filter((b) => b.status === 'twincare').sort((a, b) => (mine.has(b.key) - mine.has(a.key)) || a.display_name.localeCompare(b.display_name));
    if (!C.tw) C.tw = (tw[0] || {}).key || '';
    const sector = (C.brands.find((b) => b.key === C.tw) || {}).sector;
    const co = C.brands.filter((b) => b.status === 'competitor').sort((a, b) => ((b.sector === sector) - (a.sector === sector)) || a.display_name.localeCompare(b.display_name));
    if (!C.comp || !co.some((b) => b.key === C.comp)) C.comp = (co[0] || {}).key || '';
    const opt = (b, sel, extra) => `<option value="${e(b.key)}" ${b.key === sel ? 'selected' : ''}>${e(b.display_name)}${extra ? ' · ' + e(extra) : ''}</option>`;
    return `<div class="filters"><label>Our brand <select data-csel="tw">${tw.map((b) => opt(b, C.tw, mine.has(b.key) ? 'yours' : '')).join('')}</select></label>
      <label>Competitor <select data-csel="comp">${co.map((b) => opt(b, C.comp, b.sector === sector ? b.sector : '')).join('')}</select></label></div>`;
  }
  function brandCol(b, f) {
    const by = new Map(); for (const c of f.claims) { if (!by.has(c.claim_type)) by.set(c.claim_type, []); by.get(c.claim_type).push(c); }
    const prod = f.products.length ? `<table class="t"><thead><tr><th class="l">Currency</th><th>Products</th><th>Priced</th><th>Lowest</th><th>Median</th><th>Highest</th></tr></thead><tbody>
      ${f.products.map((p) => `<tr><td class="l">${e(String(p.currency || '').replace(/\s*\(verify\)/i, ''))}${p.is_sa_price ? ' <span class="bc-claim">SA price</span>' : ''}${/verify/i.test(p.currency || '') ? ' <span class="bc-claim">currency to verify</span>' : ''}</td><td>${p.products}</td><td>${p.priced}</td><td>${money(p.price_min, p.currency)}</td><td>${money(p.price_median, p.currency)}</td><td>${money(p.price_max, p.currency)}</td></tr>`).join('')}
      </tbody></table><p class="note">From ${e(f.products.map((p) => p.sites).join(', '))}, checked ${e(f.products.map((p) => p.captured_at).filter(Boolean).sort().pop() || '')}.</p>`
      : '<p class="note">No public product feed for this brand: catalogue not captured.</p>';
    const groups = GROUPS.filter(([k]) => by.has(k)).map(([k, t, claim]) => `<div class="bc-g"><h3>${e(t)}</h3><ul>${by.get(k).map((c) => `<li>${e(c.claim)}${c.is_brand_claim && claim ? '<span class="bc-claim">brand claim</span>' : ''}</li>`).join('')}</ul></div>`).join('');
    const web = f.sources.filter((s) => s.url).slice(0, 4).map((s) => `<a href="${e(s.url)}" target="_blank" rel="noopener">${e(s.title || s.url)}</a>`).join(' · ');
    return `<section class="card bc-brand"><h2>${e(b.display_name)} <span class="bc-tag ${b.status === 'twincare' ? 'tw' : 'co'}">${b.status === 'twincare' ? 'Twincare' : 'Competitor'}</span> <span class="bc-tag co">${e(b.sector || '')}</span></h2>
      <p class="bc-snap">${e(b.snapshot)}</p>${prod}${groups || '<p class="note">No facts loaded yet.</p>'}
      <p class="note">Researched ${e(b.last_researched || '')}${web ? ' · Sources: ' + web : ''}</p></section>`;
  }
  async function cardsFor(tw, comp) {
    let q = sb().from('ci_battlecards').select('id,twincare_brand,competitor_brand,arena,audience,status,summary,version,updated_at,review_reason').order('updated_at', {ascending: false});
    if (tw) q = q.eq('twincare_brand', tw); if (comp) q = q.eq('competitor_brand', comp);
    const {data, error} = await q; if (error) throw error; return data || [];
  }
  function cardTable(rows, showPair) {
    if (!rows.length) return '<p class="note">No battlecards yet.</p>';
    return `<div class="scroll"><table class="t"><thead><tr>${showPair ? '<th class="l">Our brand</th><th class="l">Competitor</th>' : ''}<th class="l">Arena</th><th class="l">For</th><th class="l">Status</th><th class="l sec">Note</th><th>Updated</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="click" data-cardopen="${r.id}">${showPair ? `<td class="l">${e(bName(r.twincare_brand))}</td><td class="l">${e(bName(r.competitor_brand))}</td>` : ''}<td class="l">${e(r.arena)}</td><td class="l">${e(AUD[r.audience] || r.audience)}</td><td class="l"><span class="bc-st ${e(r.status)}">${e(STATUS[r.status] || r.status)}</span></td><td class="l sec">${e(r.review_reason || r.summary || '')}</td><td>${e(String(r.updated_at || '').slice(0, 10))}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
  async function drawCompare() {
    const sel = brandSelects();
    const tw = C.brands.find((b) => b.key === C.tw), co = C.brands.find((b) => b.key === C.comp);
    if (!tw || !co) return `<div class="card">${sel}</div>`;
    const [ft, fc, cards] = await Promise.all([facts(tw.key), facts(co.key), cardsFor(tw.key, co.key)]);
    return `<div class="card">${sel}</div><div class="bc-cols">${brandCol(tw, ft)}${brandCol(co, fc)}</div>
      <section class="card"><h2>Battlecards: ${e(tw.display_name)} vs ${e(co.display_name)}</h2>
      <p class="note">${role() === 'rep' ? 'You see the approved cards for the brands you sell.' : 'Drafts stay with managers and admins until a manager for the brand approves them.'}</p>
      ${cardTable(cards, false)}${canWrite() ? '<div class="bc-row" style="margin-top:.75rem"><button type="button" class="btn red" data-cnew="1">New battlecard from these facts</button></div>' : ''}</section>`;
  }

  // ---------- lists ----------
  async function drawList(review) {
    let q = sb().from('ci_battlecards').select('id,twincare_brand,competitor_brand,arena,audience,status,summary,version,updated_at,review_reason').order('updated_at', {ascending: false}).limit(300);
    q = review ? q.in('status', ['draft', 'needs_review']) : q.neq('status', 'retired');
    const {data, error} = await q; if (error) throw error;
    return `<section class="card"><h2>${review ? 'To review' : 'All battlecards'}</h2><p class="note">${review ? 'Drafts and cards sent back for review (for example after a product or price change on the 1st of the month). Open one to check, edit and approve it.' : role() === 'rep' ? 'Approved battlecards for the brands you sell.' : 'Every battlecard you can see, newest first.'}</p>${cardTable(data || [], true)}</section>`;
  }

  // ---------- one card ----------
  async function loadCard(id) {
    const {data, error} = await sb().from('ci_battlecards').select('*').eq('id', id).maybeSingle();
    if (error) throw error; return data;
  }
  async function drawCard(id) {
    const c = await loadCard(id);
    if (!c) { C.card = null; return '<div class="card"><p class="note">That battlecard is not available.</p></div>'; }
    const [ft, fc] = await Promise.all([facts(c.twincare_brand), facts(c.competitor_brand)]);
    const src = new Map([...ft.sources, ...fc.sources].map((s) => [s.id, s]));
    const srcLink = (sid) => { const s = src.get(Number(sid)); if (!s) return ''; return s.url ? ` <a href="${e(s.url)}" target="_blank" rel="noopener">[${e(s.title || 'source')}]</a>` : ` <span class="note">[${e(s.title || 'source')}]</span>`; };
    const pp = (c.proof_points || []).map((p) => `<li>${e(p.point)}${p.claim ? '<span class="bc-claim">brand claim</span>' : ''}${srcLink(p.source_id)}</li>`).join('');
    const ob = (c.objections || []).map((o) => `<li><b>${e(o.objection)}</b><br>${e(o.response)}</li>`).join('');
    const tools = [];
    if (canWrite()) {
      tools.push('<button type="button" class="btn ghost" data-cedit="1">Edit</button>');
      if (c.status !== 'approved') tools.push('<button type="button" class="btn red" data-cstatus="approved">Approve</button>');
      if (c.status === 'approved') tools.push('<button type="button" class="btn ghost" data-cstatus="needs_review">Send back for review</button>');
      if (c.status !== 'retired') tools.push('<button type="button" class="btn ghost" data-cstatus="retired">Retire</button>');
    }
    return `<section class="card bc-card"><div class="bc-row"><button type="button" class="btn ghost" data-cback="1">← Back</button></div>
      <h2 style="margin-top:.75rem">${e(bName(c.twincare_brand))} vs ${e(bName(c.competitor_brand))} · ${e(c.arena)}</h2>
      <p class="note"><span class="bc-st ${e(c.status)}">${e(STATUS[c.status] || c.status)}</span> · ${e(AUD[c.audience] || c.audience)} · version ${c.version}${c.approved_by ? ' · approved by ' + e(c.approved_by) + ' on ' + e(String(c.approved_at).slice(0, 10)) : ''}${c.review_reason && c.status !== 'approved' ? ' · ' + e(c.review_reason) : ''}</p>
      <dl><dt>In one line</dt><dd>${e(c.summary || '–')}</dd>
      <dt>Their strength</dt><dd>${e(c.their_strength || '–')}</dd>
      <dt>Our edge</dt><dd>${e(c.our_edge || '–')}</dd>
      <dt>Proof points</dt><dd>${pp ? `<ul style="margin:0;padding-left:1.1rem">${pp}</ul>` : '–'}</dd>
      <dt>Objections</dt><dd>${ob ? `<ul style="margin:0;padding-left:1.1rem">${ob}</ul>` : '–'}</dd>
      <dt>Do not say</dt><dd>${e(c.do_not_say || '–')}</dd></dl>
      ${tools.length ? `<div class="bc-row">${tools.join('')}</div>` : ''}</section>`;
  }

  // ---------- editor ----------
  function prefill(tw, comp, ft, fc) {
    const pick = (f, types, n) => f.claims.filter((c) => types.includes(c.claim_type)).slice(0, n);
    const lines = (arr) => arr.map((c) => '• ' + c.claim + (c.is_brand_claim && ['usp', 'technology', 'claim', 'positioning'].includes(c.claim_type) ? ' (brand claim)' : '')).join('\n');
    return {
      twincare_brand: tw, competitor_brand: comp, arena: '', audience: 'rep', summary: '',
      their_strength: lines(pick(fc, ['positioning', 'usp', 'technology', 'pro_offer'], 6)),
      our_edge: lines(pick(ft, ['positioning', 'usp', 'technology', 'pro_offer'], 6)),
      proof_points: pick(ft, ['claim', 'technology', 'usp'], 6).map((c) => ({point: c.claim, source_id: c.source_id, claim: !!c.is_brand_claim})),
      objections: [],
      do_not_say: 'Don\'t compare prices across currencies or quote overseas prices as SA prices.\nDon\'t present brand claims as Twincare test results.\nDon\'t run the competitor down: win on our strengths.'
    };
  }
  const ppText = (pp) => (pp || []).map((p) => p.point + (p.source_id ? ' | ' + p.source_id : '') + (p.claim ? ' | claim' : '')).join('\n');
  const obText = (ob) => (ob || []).map((o) => o.objection + ' => ' + o.response).join('\n');
  async function drawEditor() {
    const c = C.edit;
    const [ft, fc] = await Promise.all([facts(c.twincare_brand), facts(c.competitor_brand)]);
    const gaps = fc.claims.filter((x) => x.claim_type === 'gap').map((x) => '• ' + x.claim).join('\n');
    const srcs = [...ft.sources, ...fc.sources].map((s) => `${s.id} = ${s.title}`).join('\n');
    return `<section class="card"><div class="bc-row"><button type="button" class="btn ghost" data-ccancel="1">← Cancel</button></div>
      <h2 style="margin-top:.75rem">${c.id ? 'Edit' : 'New'} battlecard: ${e(bName(c.twincare_brand))} vs ${e(bName(c.competitor_brand))}</h2>
      <p class="note">Pre-filled from the sourced facts: check every line and rewrite it in your own words before approving. ${c.status === 'approved' ? 'Saving changes to an approved card sends it back for review.' : ''}</p>
      <form class="bc-form" id="bc-form">
        <div class="bc-row" style="align-items:end"><label style="flex:1 1 14rem">Arena<input name="arena" list="bc-arenas" required value="${e(c.arena)}" placeholder="e.g. Bond repair"><datalist id="bc-arenas">${ARENAS.map((a) => `<option value="${e(a)}">`).join('')}</datalist></label>
        <label style="flex:1 1 12rem">For<select name="audience">${Object.entries(AUD).map(([k, t]) => `<option value="${k}" ${k === c.audience ? 'selected' : ''}>${e(t)}</option>`).join('')}</select></label></div>
        <label>In one line<input name="summary" value="${e(c.summary)}" placeholder="The one sentence a rep should remember"></label>
        <label>Their strength <span class="hint">What the competitor does well: be fair, reps lose credibility otherwise.</span><textarea name="their_strength">${e(c.their_strength)}</textarea></label>
        <label>Our edge <span class="hint">Where we win for this salon and arena.</span><textarea name="our_edge">${e(c.our_edge)}</textarea></label>
        <label>Proof points <span class="hint">One per line: point | source number | claim (add "claim" when it is the brand's own marketing).</span><textarea name="proof_points">${e(ppText(c.proof_points))}</textarea></label>
        <label>Objections <span class="hint">One per line: what the salon says => how we answer.</span><textarea name="objections" placeholder="We're happy with what we use => …">${e(obText(c.objections))}</textarea></label>
        <label>Do not say<textarea name="do_not_say">${e(c.do_not_say)}</textarea></label>
        <div class="bc-row"><button type="submit" class="btn" data-csave="draft">Save draft</button>${canWrite() ? '<button type="submit" class="btn red" data-csave="approved">Save and approve</button>' : ''}</div>
      </form>
      ${gaps ? `<div class="bc-g"><h3>Competitor gaps to check (possible angles)</h3><p class="note" style="white-space:pre-wrap">${e(gaps)}</p></div>` : ''}
      <div class="bc-g"><h3>Source numbers</h3><p class="note" style="white-space:pre-wrap">${e(srcs)}</p></div></section>`;
  }
  function readForm(form) {
    const fd = new FormData(form), c = C.edit;
    const pp = String(fd.get('proof_points') || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const parts = l.split('|').map((x) => x.trim());
      const sid = parts.slice(1).find((x) => /^\d+$/.test(x));
      return {point: parts[0], source_id: sid ? Number(sid) : null, claim: parts.slice(1).some((x) => /^claim$/i.test(x))};
    });
    const ob = String(fd.get('objections') || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const i = l.indexOf('=>'); return i < 0 ? {objection: l, response: ''} : {objection: l.slice(0, i).trim(), response: l.slice(i + 2).trim()};
    });
    return {
      twincare_brand: c.twincare_brand, competitor_brand: c.competitor_brand,
      arena: String(fd.get('arena') || '').trim(), audience: fd.get('audience'), summary: String(fd.get('summary') || '').trim(),
      their_strength: String(fd.get('their_strength') || '').trim(), our_edge: String(fd.get('our_edge') || '').trim(),
      proof_points: pp, objections: ob, do_not_say: String(fd.get('do_not_say') || '').trim()
    };
  }
  async function save(form, status) {
    const row = readForm(form);
    if (!row.arena) { C.msg = 'Add an arena first (for example "Bond repair").'; C.msgErr = true; return draw(); }
    let res;
    if (C.edit.id) {
      res = await sb().from('ci_battlecards').update(row).eq('id', C.edit.id).select('id,status').maybeSingle();
      if (!res.error && status === 'approved') res = await sb().from('ci_battlecards').update({status: 'approved', review_reason: null}).eq('id', C.edit.id).select('id,status').maybeSingle();
    } else {
      res = await sb().from('ci_battlecards').insert({...row, status}).select('id,status').maybeSingle();
    }
    if (res.error) {
      C.msg = /duplicate key/i.test(res.error.message) ? 'There is already a card for this pair, arena and audience: open it from the list and edit it.' : 'Could not save: ' + res.error.message;
      C.msgErr = true; return draw();
    }
    if (!res.data) { C.msg = 'Not saved: you can only edit cards for your own brands.'; C.msgErr = true; return draw(); }
    C.msg = res.data.status === 'approved' ? 'Saved and approved: reps who sell this brand can see it now.' : res.data.status === 'needs_review' ? 'Saved. The card was approved before, so it is back in To review.' : 'Saved as a draft.';
    C.edit = null; C.card = res.data.id; draw();
  }
  async function setStatus(status) {
    const upd = {status}; if (status === 'approved') upd.review_reason = null;
    if (status === 'needs_review') upd.review_reason = 'Sent back by ' + (A().S.me.full_name || A().S.me.email);
    const {data, error} = await sb().from('ci_battlecards').update(upd).eq('id', C.card).select('id,status').maybeSingle();
    if (error || !data) { C.msg = error ? 'Could not update: ' + error.message : 'Not updated: you can only change cards for your own brands.'; C.msgErr = true; }
    else C.msg = status === 'approved' ? 'Approved: reps who sell this brand can see it now.' : status === 'retired' ? 'Retired: it no longer shows to reps.' : 'Sent back for review.';
    draw();
  }

  // ---------- field intel ----------
  async function drawIntel() {
    const {data, error} = await sb().from('ci_field_intel').select('*').order('reported_at', {ascending: false}).limit(200);
    if (error) throw error;
    const all = C.brands.slice().sort((a, b) => a.display_name.localeCompare(b.display_name));
    const tw = C.brands.filter((b) => b.status === 'twincare');
    const rows = (data || []).map((r) => `<tr><td class="l">${e(String(r.reported_at).slice(0, 10))}</td><td class="l">${e(bName(r.brand_key))}</td><td class="l">${e(INTEL[r.intel_type] || r.intel_type)}</td><td class="l" style="white-space:pre-wrap;min-width:16rem">${e(r.intel)}</td><td class="l sec">${e(r.account || '')}</td><td class="l sec">${e(r.reported_by)}</td><td class="l">${isMgr() && role() !== 'executive' ? `<label><input type="checkbox" data-cverify="${r.id}" ${r.verified ? 'checked' : ''}> Verified</label>` : r.verified ? 'Verified' : '–'}</td></tr>`).join('');
    return `<section class="card"><h2>Log what you heard</h2><p class="note">Competitor prices, deals, launches, salons switching, objections: anything that helps the team. Managers check and verify entries.</p>
      <form class="bc-form" id="bc-intel">
        <div class="bc-row" style="align-items:end"><label style="flex:1 1 12rem">About brand<select name="brand_key" required><option value="">Choose…</option>${all.map((b) => `<option value="${e(b.key)}">${e(b.display_name)}${b.status === 'twincare' ? ' (Twincare)' : ''}</option>`).join('')}</select></label>
        <label style="flex:1 1 12rem">Our brand affected<select name="twincare_brand"><option value="">–</option>${tw.map((b) => `<option value="${e(b.key)}">${e(b.display_name)}</option>`).join('')}</select></label>
        <label style="flex:1 1 10rem">Type<select name="intel_type">${Object.entries(INTEL).map(([k, t]) => `<option value="${k}">${e(t)}</option>`).join('')}</select></label>
        <label style="flex:1 1 12rem">Salon (optional)<input name="account" placeholder="Salon name or account code"></label></div>
        <label>What you heard<textarea name="intel" required placeholder="e.g. Rep offering 3+1 on colour in Durban North salons this month"></textarea></label>
        <div class="bc-row"><button type="submit" class="btn red">Add</button></div></form></section>
      <section class="card"><h2>${role() === 'rep' ? 'Your entries' : 'Field intel'}</h2>${rows ? `<div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Brand</th><th class="l">Type</th><th class="l">What was heard</th><th class="l sec">Salon</th><th class="l sec">By</th><th class="l">Checked</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="note">Nothing logged yet.</p>'}</section>`;
  }
  async function addIntel(form) {
    const fd = new FormData(form);
    const row = {brand_key: fd.get('brand_key') || null, twincare_brand: fd.get('twincare_brand') || null, intel_type: fd.get('intel_type'),
      account: String(fd.get('account') || '').trim() || null, intel: String(fd.get('intel') || '').trim(), reported_by: A().S.me.email.toLowerCase()};
    if (!row.brand_key || !row.intel) { C.msg = 'Choose the brand and say what you heard.'; C.msgErr = true; return draw(); }
    const {error} = await sb().from('ci_field_intel').insert(row);
    C.msg = error ? 'Could not add: ' + error.message : 'Thanks: added to field intel.'; C.msgErr = !!error;
    draw();
  }

  // ---------- catalogue changes ----------
  async function drawChanges() {
    const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
    const {data, error} = await sb().from('ci_change_log').select('*').gte('change_date', since).order('change_date', {ascending: false}).order('id', {ascending: false}).limit(500);
    if (error) throw error;
    const T = {new_product: 'New product', removed_product: 'Removed', price_change: 'Price change', page_change: 'Page change', new_document: 'New document', brand_info: 'Brand info', other: 'Other'};
    const rows = (data || []).map((r) => `<tr><td class="l">${e(r.change_date)}</td><td class="l">${e(bName(r.brand_key))}</td><td class="l">${e(T[r.change_type] || r.change_type)}</td><td class="l">${r.url ? `<a href="${e(r.url)}" target="_blank" rel="noopener">${e(r.summary)}</a>` : e(r.summary)}</td></tr>`).join('');
    return `<section class="card"><h2>Catalogue changes</h2><p class="note">Checked automatically on the 1st of every month from the brands' own websites (last 120 days shown). Prices are in each website's own currency. A change sends approved battlecards for that brand back for review.</p>
      ${rows ? `<div class="scroll"><table class="t"><thead><tr><th class="l">Date</th><th class="l">Brand</th><th class="l">Change</th><th class="l">What</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="note">No changes recorded yet. The first monthly check runs on the 1st.</p>'}</section>`;
  }

  // ---------- events ----------
  document.addEventListener('click', async (ev) => {
    if (!C.open || !ev.target.closest || !ev.target.closest('#bc-root')) return;
    const t = ev.target.closest('[data-cview],[data-cardopen],[data-cnew],[data-cback],[data-cedit],[data-ccancel],[data-cstatus]');
    if (!t) return;
    ev.preventDefault();
    try {
      if (t.dataset.cview) { C.view = t.dataset.cview; C.card = null; C.edit = null; }
      else if (t.dataset.cardopen) { C.card = Number(t.dataset.cardopen); C.edit = null; }
      else if (t.dataset.cnew) { const [ft, fc] = await Promise.all([facts(C.tw), facts(C.comp)]); C.edit = prefill(C.tw, C.comp, ft, fc); C.card = null; }
      else if (t.dataset.cback) { C.card = null; }
      else if (t.dataset.ccancel) { C.edit = null; }
      else if (t.dataset.cedit) { C.edit = await loadCard(C.card); }
      else if (t.dataset.cstatus) { return setStatus(t.dataset.cstatus); }
      draw();
      window.scrollTo({top: 0, behavior: 'smooth'});
    } catch (err) { C.msg = String(err.message || err); C.msgErr = true; draw(); }
  });
  document.addEventListener('change', async (ev) => {
    if (!C.open || !ev.target.closest || !ev.target.closest('#bc-root')) return;
    const s = ev.target.closest('[data-csel]');
    if (s) { C[s.dataset.csel] = s.value; if (s.dataset.csel === 'tw') C.comp = ''; return draw(); }
    const v = ev.target.closest('[data-cverify]');
    if (v) {
      const {error} = await sb().from('ci_field_intel').update({verified: v.checked}).eq('id', Number(v.dataset.cverify));
      if (error) { C.msg = 'Could not update: ' + error.message; C.msgErr = true; draw(); }
    }
  });
  document.addEventListener('submit', (ev) => {
    if (!C.open) return;
    if (ev.target.id === 'bc-form') { ev.preventDefault(); const b = ev.submitter; save(ev.target, b && b.dataset.csave === 'approved' ? 'approved' : 'draft'); }
    else if (ev.target.id === 'bc-intel') { ev.preventDefault(); addIntel(ev.target); }
  });

  // ---------- wiring ----------
  let tick;
  const start = () => {
    const app = document.getElementById('app'); if (!app) return;
    const check = () => {
      if (!window.TCApp || !A().S || !A().S.me || tick) return;
      tick = setTimeout(() => {
        tick = null;
        try {
          injectTab();
          const m = main();
          if (C.open && A().S.tab === 'battle' && m && !document.getElementById('bc-root')) { mark(); draw(m); }
        } catch (err) { console.warn('battlecards.js', err); }
      }, 60);
    };
    new MutationObserver(check).observe(app, {childList: true, subtree: true});
    check();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.TCBattle = {open: openTab, refresh: () => { C.facts.clear(); C.brands = null; draw(); }};
})();
