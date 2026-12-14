/* Twincare Sales Dashboard: salon opportunity map (map.html, opened in the dashboard's 🗺 Map tab or on its own).
   - Where Twincare's salons are: a heat layer of client salons with a map pin (salon address set from Google, or the first
     check-in), dots for clients and prospects, and a brand filter. Pins fill in as the team checks in and adds addresses.
   - Over-supplied areas: where 3 or more stockists of the same brand sit within 3 km of each other (settings
     map_oversupply_min / map_oversupply_km), drawn as red zones and listed.
   - Untapped opportunities: "Find opportunities here" asks Google (edge function salon-map) for hair salons, barbers, beauty
     salons, nail bars and spas around the middle of the map, with Google's star rating and review count. They are listed best
     rated first (rating weighted by reviews) and can be filtered by the eight salon types along the top. Each is marked as a
     Twincare client, prospect, possibly a client
     (same name, no pin yet) or untapped. Untapped salons can be added as prospects in one tap (create_prospect, then
     set_salon_address and map_link_prospect), or hidden as not relevant.
   - Who sees what (database map_points): reps see only their own clients and prospects and search only around their own
     area; managers, executives and admins see every salon on the map. No sales figures are shown on the map.
   - Camera: the map opens zoomed out over the Indian Ocean, drifts west like the turning earth, then flies in to the user's
     salons (reps) or the chosen brand's salons (others). 📍 Find me flies to where the user is; Show brand (managers) flies to the
     brand's salons.
   The page has its own security headers (vercel.json) because Google's map script needs them; the rest of the dashboard
   keeps its stricter ones. Signs in with the dashboard's own session (same browser storage). */
(() => {
  'use strict';
  const SB_URL = 'https://sezuukxcyvzuczdyebnf.supabase.co', SB_KEY = 'sb_publishable_ZQikvXYJDAKdlz9yapKd7A_4gjqeYdq';
  const sb = window.supabase.createClient(SB_URL, SB_KEY, {auth: {flowType: 'implicit', persistSession: true, detectSessionInUrl: false, autoRefreshToken: true}});
  const EMBED = new URLSearchParams(location.search).has('embed');
  const root = document.getElementById('mp');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const RED = '#F9423A', DEEP = '#DA291C', DEEP_RED = '#AB2328', INK = '#101820', GREY = '#4A4A4A';
  const rrect = (x, a, b, w, h, r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); };
  const SA = {lat: -28.8, lng: 24.7};

  // ---------- state ----------
  const S = {
    data: null, reps: [], brand: '', layers: {heat: true, clients: true, prospects: true, zones: true, opps: true},
    zones: [], search: null, show: 'open', types: new Set(), sort: 'rated', map: null, gm: null, overlay: null, info: null, here: null, busy: false, sel: null, userMoved: false,
  };
  const isRep = () => S.data && S.data.role === 'rep';

  // ---------- geometry ----------
  function dist(a, b) {
    const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const km = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : Math.round(m) + ' m');

  // Over-supplied zones: for each brand, salons with at least `min` stockists of that brand (themselves included) within
  // `r` metres; greedy, biggest groups first, each salon in at most one zone per brand.
  function zonesFor(points, brands, r, min) {
    const out = [];
    for (const brand of brands) {
      const P = points.filter((p) => p.b.includes(brand));
      if (P.length < min) continue;
      const cell = r / 111000, grid = new Map(), key = (la, ln) => `${Math.floor(la / cell)}|${Math.floor(ln / cell)}`;
      P.forEach((p, i) => { const k = key(p.lat, p.lng); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
      const nb = P.map((p) => {
        const gi = Math.floor(p.lat / cell), gj = Math.floor(p.lng / cell), list = [];
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const j of grid.get(`${gi + a}|${gj + b}`) || []) if (P[j] !== p && dist(p, P[j]) <= r) list.push(j);
        return list;
      });
      const used = new Set();
      const order = P.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length);
      for (const i of order) {
        if (used.has(i)) continue;
        const mem = [i, ...nb[i].filter((j) => !used.has(j))];
        // count each account once (a multi-store account can have several stores close together)
        const accs = new Set(mem.map((j) => P[j].a));
        if (accs.size < min) continue;
        mem.forEach((j) => used.add(j));
        const c = {lat: mem.reduce((s, j) => s + P[j].lat, 0) / mem.length, lng: mem.reduce((s, j) => s + P[j].lng, 0) / mem.length};
        const rad = Math.max(600, ...mem.map((j) => dist(c, P[j]))) + 250;
        out.push({brand, c, rad, doors: accs.size, members: mem.map((j) => P[j])});
      }
    }
    return out.sort((a, b) => b.doors - a.doors || a.brand.localeCompare(b.brand));
  }

  // ---------- data ----------
  async function load() {
    const [{data, error}, reps] = await Promise.all([sb.rpc('map_points'), sb.rpc('map_reps').then((r) => r.data || []).catch(() => [])]);
    if (error) throw error;
    S.data = data; S.reps = reps || [];
    S.data.clients = (data.clients || []).filter((p) => p.lat != null);
    S.data.prospects = (data.prospects || []).filter((p) => p.lat != null);
    recompute();
  }
  const brandList = () => (S.data ? (isRep() ? S.data.my_brands : S.data.all_brands) : []) || [];
  const clientsShown = () => S.data.clients.filter((p) => !S.brand || p.b.includes(S.brand));
  const prospectsShown = () => S.data.prospects.filter((p) => !S.brand || p.b.includes(S.brand));
  function recompute() {
    const r = Number(S.data.radius_km || 3) * 1000, min = Number(S.data.min_doors || 3);
    S.zones = zonesFor(S.data.clients, S.brand ? [S.brand] : brandList(), r, min);
  }
  const pinnedAccounts = () => new Set(S.data.clients.map((p) => p.a)).size;

  async function fnCall(body) {
    const {data, error} = await sb.functions.invoke('salon-map', {body});
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the generic message */ }
      throw new Error(msg);
    }
    return data;
  }

  // ---------- page ----------
  // salon types (match.js catsOf in the salon-map function) and the map layers (switched on and off from the legend)
  const TYPES = [['hair_salon', 'Hair Salon'], ['hair_stylist', 'Hair Stylist'], ['hair', 'Hair'], ['barber', 'Barber'], ['barber_shop', 'Barber shop'], ['spa', 'Spa'], ['beauty_salon', 'Beauty Salon'], ['nail_bar', 'Nail Bar']];
  const TYPE_LABEL = Object.fromEntries(TYPES);
  const typeOk = (p) => !S.types.size || (p.cats || []).some((c) => S.types.has(c));
  const LAYERS = [['heat', 'k-heat', 'Twincare density'], ['clients', 'k-client', 'Clients'], ['prospects', 'k-pros', 'Prospects'], ['zones', 'k-zone', 'Over-supplied'], ['opps', 'k-opp', 'Google salons']];
  const ratedFirst = (a, b) => ((b.score ?? -1) - (a.score ?? -1)) || a.m - b.m;
  const sortPlaces = (arr) => arr.slice().sort(S.sort === 'near' ? (a, b) => a.m - b.m : ratedFirst);
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  function shell() {
    root.innerHTML = `
      <div class="mp-top">
        ${EMBED ? '' : '<a class="mp-back" href="./" aria-label="Back to the dashboard">←</a><img class="mp-logo" src="logo.png" alt="Twincare International">'}
        <div class="mp-title"><h1>Salon map</h1><small>Where we are · where we’re crowded · where we’re missing</small></div>
        <span class="mp-sel"><select id="mp-brand" aria-label="Brand"><option value="">All brands</option>${brandList().map((b) => `<option ${S.brand === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></span>
        ${isRep() ? '' : '<button type="button" class="mp-btn" id="mp-showbrand" data-act="brand" title="Fly to the salons of the chosen brand">Show brand</button>'}
        <div class="mp-layers mp-types" id="mp-types" role="group" aria-label="Salon types"></div>
        <span class="mp-sp"></span>
        <button type="button" class="mp-btn" id="mp-here" data-act="here">📍 Find me</button>
        <button type="button" class="mp-btn red" id="mp-find" data-act="find">Find opportunities here</button>
        ${EMBED ? '<a class="mp-full" href="map.html" target="_blank" rel="noopener">Full screen ↗</a>' : ''}
      </div>
      <div class="mp-stage">
        <div id="mp-map"></div><canvas id="mp-cv"></canvas>
        <div class="mp-legend" id="mp-legend"></div>
        <div class="mp-toast" id="mp-toast" role="status"></div>
        <div class="mp-fab"><button type="button" class="mp-btn" data-act="here">📍 Find me</button><button type="button" class="mp-btn red" data-act="find">Find opportunities here</button></div>
        <aside class="mp-panel" id="mp-panel"><button type="button" class="mp-grab" id="mp-grab" aria-label="Show or hide the details"><span id="mp-grabt"></span></button><div class="mp-scroll" id="mp-side"></div></aside>
      </div>`;
    root.querySelector('#mp-brand').onchange = (e) => { S.brand = e.target.value; LIM.zones = 8; recompute(); side(); draw(); showBrand(); };
    root.querySelectorAll('[data-act="find"]').forEach((b) => b.onclick = find);
    root.querySelectorAll('[data-act="here"]').forEach((b) => b.onclick = findMe);
    root.querySelectorAll('[data-act="brand"]').forEach((b) => b.onclick = showBrand);
    sheetInit();
    typeChips(); legend(); side();
  }
  function busyBtns(on, label) {
    root.querySelectorAll('[data-act="find"]').forEach((b) => { b.disabled = on; b.innerHTML = on ? `<span class="spin"></span>${label}` : 'Find opportunities here'; });
  }
  // the eight salon types along the top: none picked = all types; counts appear once Google has been searched
  function typeChips() {
    const el = root.querySelector('#mp-types'); if (!el) return;
    const all = S.search ? S.search.places.filter((p) => p.status !== 'dismissed') : null;
    const n = (k) => (all ? all.filter((p) => (p.cats || []).includes(k)).length : null);
    el.innerHTML = `<span class="mp-tl">Salon types</span><button type="button" class="mp-chip ${S.types.size ? '' : 'on'}" data-ty="" aria-pressed="${!S.types.size}"><span class="t">All types</span>${all ? `<em>${all.length}</em>` : ''}</button>`
      + TYPES.map(([k, l]) => { const c = n(k); return `<button type="button" class="mp-chip ${S.types.has(k) ? 'on' : ''}${c === 0 ? ' none' : ''}" data-ty="${k}" aria-pressed="${S.types.has(k)}"><span class="t">${l}</span>${c != null ? `<em>${c}</em>` : ''}</button>`; }).join('');
    el.title = S.search ? '' : 'Filters the salons Google finds when you tap Find opportunities here';
    el.querySelectorAll('[data-ty]').forEach((b) => b.onclick = () => {
      const k = b.dataset.ty;
      if (!k) S.types.clear(); else if (S.types.has(k)) S.types.delete(k); else S.types.add(k);
      LIM.opps = 8; typeChips(); side(); draw();
      if (!S.search && k) toast('Pick the types first, then tap Find opportunities here: only those salons are shown.');
    });
  }
  // legend doubles as the layer switches: tap an item to show or hide it on the map
  function legend() {
    const el = root.querySelector('#mp-legend'); if (!el) return;
    el.innerHTML = `<b class="mp-lt">Show</b>` + LAYERS.filter(([k]) => k !== 'opps' || S.search).map(([k, c, l]) => `<button type="button" class="${S.layers[k] ? 'on' : ''}" data-ly="${k}" aria-pressed="${S.layers[k]}"><i class="${c}"></i>${k === 'opps' ? 'Untapped' : l}</button>`).join('')
      + (S.search && S.layers.opps ? '<span><i class="k-maybe"></i>Possibly a client</span>' : '') + (S.here ? '<span><i class="k-you"></i>You</span>' : '');
    el.querySelectorAll('[data-ly]').forEach((b) => b.onclick = () => { const k = b.dataset.ly; S.layers[k] = !S.layers[k]; legend(); draw(); });
  }
  function toast(t, bad) {
    const el = root.querySelector('#mp-toast'); if (!el) return;
    el.textContent = t; el.className = 'mp-toast show' + (bad ? ' bad' : '');
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'mp-toast'; }, 6000);
  }

  // ---------- pull-up sheet (phones) ----------
  let sheet = 'peek';
  function setSheet(s) {
    sheet = s; const p = root.querySelector('#mp-panel'); if (!p) return;
    p.classList.toggle('half', s === 'half'); p.classList.toggle('full', s === 'full');
    if (s === 'peek') { const sc = root.querySelector('#mp-side'); if (sc) sc.scrollTop = 0; }
  }
  function sheetInit() {
    const p = root.querySelector('#mp-panel'), g = root.querySelector('#mp-grab'); if (!p || !g) return;
    let y0 = null, t0 = 0, base = 0, moved = false;
    const pos = () => { const r = p.getBoundingClientRect(); return r.top; };
    g.addEventListener('pointerdown', (e) => { if (!isPhone()) return; y0 = e.clientY; base = pos(); moved = false; t0 = Date.now(); p.classList.add('drag'); g.setPointerCapture(e.pointerId); });
    g.addEventListener('pointermove', (e) => {
      if (y0 == null) return; const dy = e.clientY - y0; if (Math.abs(dy) > 4) moved = true;
      const H = p.parentElement.clientHeight, top = Math.min(H - 110, Math.max(H * 0.12, base + dy));
      p.style.transform = `translateY(${top - (H - p.offsetHeight)}px)`;
    });
    const end = (e) => {
      if (y0 == null) return; const dy = e.clientY - y0, fast = Math.abs(dy) / Math.max(1, Date.now() - t0) > 0.5;
      p.classList.remove('drag'); p.style.transform = ''; y0 = null;
      if (!moved) { setSheet(sheet === 'peek' ? 'half' : sheet === 'half' ? 'full' : 'peek'); return; }
      const order = ['peek', 'half', 'full'], i = order.indexOf(sheet);
      if (dy < -40 || (fast && dy < 0)) setSheet(order[Math.min(2, i + (fast && dy < -200 ? 2 : 1))]);
      else if (dy > 40 || (fast && dy > 0)) setSheet(order[Math.max(0, i - (fast && dy > 200 ? 2 : 1))]);
      else setSheet(sheet);
    };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  }

  // ---------- panel ----------
  const LIM = {opps: 8, zones: 8};
  const STATUS = {open: ['Untapped', 'st-open'], maybe: ['Possibly a client', 'st-maybe'], client: ['Twincare client', 'st-client'], prospect: ['Prospect', 'st-pros'], dismissed: ['Hidden', 'st-dis']};
  const nf = (n) => Number(n || 0).toLocaleString('en-ZA');
  function side() {
    const el = root.querySelector('#mp-side'); if (!el || !S.data) return;
    const D = S.data, pinned = pinnedAccounts(), cs = clientsShown(), ps = prospectsShown();
    const pct = D.total_clients ? Math.max(pinned ? 1 : 0, Math.round(pinned / D.total_clients * 100)) : 0;
    const zones = S.zones;
    const gt = root.querySelector('#mp-grabt');
    let opp = '';
    if (S.search) {
      const all = S.search.places, cnt = (s) => all.filter((p) => p.status === s).length;
      const list = sortPlaces(all.filter((p) => (S.show === 'all' ? p.status !== 'dismissed' : S.show === 'hidden' ? p.status === 'dismissed' : p.status === 'open' || p.status === 'maybe') && typeOk(p)));
      const typesTxt = S.types.size ? [...S.types].map((k) => TYPE_LABEL[k]).join(', ') : 'All salon types';
      if (gt) gt.textContent = `${cnt('open')} untapped salon${cnt('open') === 1 ? '' : 's'} here`;
      opp = `<section class="mp-sec mp-opps">
        <div class="mp-h"><h2>Opportunities</h2><small>${km(S.search.radius)} around the search point · ${esc(typesTxt)}</small></div>
        <div class="mp-kpis"><div class="mp-kpi hero"><b>${cnt('open')}</b><span>untapped</span></div><div class="mp-kpi"><b>${cnt('maybe')}</b><span>possibly clients</span></div><div class="mp-kpi dark"><b>${cnt('client') + cnt('prospect')}</b><span>ours already</span></div></div>
        <div class="mp-seg" role="group" aria-label="Show" style="margin-top:.75rem">${[['open', 'To follow up'], ['all', 'All'], ['hidden', `Hidden · ${cnt('dismissed')}`]].map(([k, l]) => `<button type="button" data-show="${k}" class="${S.show === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="mp-seg" role="group" aria-label="Order">${[['rated', '★ Top rated first'], ['near', 'Nearest first']].map(([k, l]) => `<button type="button" data-sort="${k}" class="${S.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${S.sort === 'rated' ? '<p class="mp-note mp-rank">Ranked by Google stars, weighted by the number of reviews. Work down the list with Show more.</p>' : ''}
        <ul class="mp-list">${list.slice(0, LIM.opps).map((p, i) => oppItem(p, i)).join('') || '<li class="mp-none">Nothing to show here.</li>'}</ul>
        ${list.length > LIM.opps ? `<button type="button" class="mp-btn sm mp-more" data-more="opps">Show ${Math.min(20, list.length - LIM.opps)} more of ${list.length}</button>` : ''}
        <p class="mp-g">Salon listings, stars and reviews from Google${S.search.left_today != null ? ` · ${S.search.left_today} searches left for you today` : ''}.</p>
      </section>`;
    } else if (gt) gt.textContent = zones.length ? `${zones.length} over-supplied area${zones.length === 1 ? '' : 's'} · find salons` : 'Salons on the map · find salons';
    el.innerHTML = `
      ${opp}
      <section class="mp-sec">
        <div class="mp-h"><h2>${isRep() ? 'My salons' : 'Twincare salons'}</h2><small>${S.brand ? esc(S.brand) : 'All brands'}</small></div>
        <div class="mp-kpis"><div class="mp-kpi dark"><b>${nf(cs.length)}</b><span>client salons on the map</span></div><div class="mp-kpi"><b>${nf(ps.length)}</b><span>prospects</span></div><div class="mp-kpi"><b>${nf(zones.length)}</b><span>over-supplied areas</span></div></div>
        <div class="mp-bar" aria-hidden="true"><i data-w="${pct}"></i></div>
        <div class="mp-barlab"><span>${nf(pinned)} of ${nf(D.total_clients)} accounts pinned</span><b>${pct}%</b></div>
        <p class="mp-note">Salons get their pin at the first check-in, or when their address is added with 📍 on Planning or the client. The map fills in as the team visits.</p>
      </section>
      ${!S.search ? `<section class="mp-sec"><div class="mp-h"><h2>Find untapped salons</h2></div>
        <ol class="mp-how"><li>Move the map to a suburb, or tap <b>📍 Find me</b>.</li><li>Pick salon types along the top if you like, then tap <b>Find opportunities here</b>. Google’s hair salons, barbers, beauty salons, nail bars and spas around the middle of the map come back best rated first and are checked against our clients and prospects.</li><li>Add the untapped ones as prospects in one tap${isRep() ? '. You can search around your own salons, prospects and check-ins, or where you are now' : ''}.</li></ol></section>` : ''}
      <section class="mp-sec mp-zones">
        <div class="mp-h"><h2>Over-supplied</h2><small>${Number(D.min_doors || 3)}+ stockists of one brand within ${Number(D.radius_km || 3)} km${isRep() ? ' · your salons' : ''}</small></div>
        ${!S.brand && zones.length ? '<p class="mp-note" style="margin:0 0 .4rem">Pick a brand at the top to see its own zones clearly.</p>' : ''}
        <ul class="mp-list">${zones.slice(0, LIM.zones).map((z, i) => `<li><button type="button" class="mp-z" data-z="${i}"><span class="n">${z.doors}</span><b>${esc(z.brand)} · within ${km(z.rad)}</b><small>${esc(z.members.map((m) => m.st ? `${m.n} (${m.st})` : m.n).slice(0, 4).join(' · '))}${z.members.length > 4 ? ` +${z.members.length - 4}` : ''}</small></button></li>`).join('')
          || `<li class="mp-none">${pinned < 20 ? 'Not enough salons are pinned yet to judge over-supply. Zones appear here as check-ins add pins.' : 'No over-supplied areas for this selection.'}</li>`}</ul>
        ${zones.length > LIM.zones ? `<button type="button" class="mp-btn sm mp-more" data-more="zones">Show ${Math.min(20, zones.length - LIM.zones)} more of ${zones.length}</button>` : ''}
      </section>`;
    requestAnimationFrame(() => el.querySelectorAll('.mp-bar i').forEach((i) => { i.style.width = i.dataset.w + '%'; }));
    el.querySelectorAll('[data-show]').forEach((b) => b.onclick = () => { S.show = b.dataset.show; LIM.opps = 8; side(); draw(); });
    el.querySelectorAll('[data-more]').forEach((b) => b.onclick = () => { LIM[b.dataset.more] += 20; side(); });
    el.querySelectorAll('[data-sort]').forEach((b) => b.onclick = () => { S.sort = b.dataset.sort; LIM.opps = 8; side(); });
    el.querySelectorAll('[data-z]').forEach((b) => b.onclick = () => { const z = S.zones[Number(b.dataset.z)]; if (z && S.map) { if (isPhone()) setSheet('peek'); fitCircle(z.c, z.rad); popup(z.c, zoneHtml(z)); } });
    el.querySelectorAll('[data-pl]').forEach((b) => b.onclick = () => { const p = S.search.places.find((x) => x.id === b.dataset.pl); if (p && S.map) { if (isPhone()) setSheet('peek'); select(p); S.map.panTo(p); if (S.map.getZoom() < 15) S.map.setZoom(15); popup(p, placeHtml(p)); } });
    el.querySelectorAll('li.mp-pl').forEach((li) => {
      li.onmouseenter = () => { const p = S.search.places.find((x) => x.id === li.dataset.id); if (p) select(p, true); };
    });
    el.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => addProspect(b.dataset.add));
    el.querySelectorAll('[data-hide]').forEach((b) => b.onclick = () => hideMenu(b));
    el.querySelectorAll('[data-unhide]').forEach((b) => b.onclick = () => unhide(b.dataset.unhide));
    bindOpen(el);
  }
  function oppItem(p, i) {
    const [lab, cls] = STATUS[p.status] || ['', ''];
    const who = p.match_name ? `: ${esc(p.match_name)}` : p.status === 'client' || p.status === 'maybe' ? (isRep() && !p.mine ? ' (another rep’s account)' : '') : '';
    return `<li class="mp-pl ${cls}${S.sel && S.sel.id === p.id ? ' sel' : ''}" data-id="${esc(p.id)}" style="animation-delay:${Math.min(i, 10) * 35}ms"><button type="button" class="mp-pn" data-pl="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc(p.address)}</small></button>
      <div class="mp-tags">${stars(p)}<span class="mp-st ${cls}">${lab}${p.chain ? ' group' : ''}${who}</span>${catTag(p)}<span class="mp-k">${km(p.m)}</span>${p.temp_closed ? '<span class="mp-k bad">Temporarily closed</span>' : ''}${p.why ? `<span class="mp-k">${esc(p.why)}</span>` : ''}</div>
      <div class="mp-act">${p.status === 'open' || p.status === 'maybe' ? `<button type="button" class="mp-btn red sm" data-add="${esc(p.id)}">＋ Add as prospect</button><button type="button" class="mp-btn sm" data-hide="${esc(p.id)}">Not relevant</button>` : ''}
        ${p.status === 'dismissed' && !isRep() ? `<button type="button" class="mp-btn sm" data-unhide="${esc(p.id)}">↺ Show again</button>` : ''}
        ${(p.status === 'client' || p.status === 'prospect' || p.status === 'maybe') && p.match && EMBED ? `<button type="button" class="mp-btn sm" data-open="${esc(p.match)}">Open ${p.status === 'prospect' ? 'prospect' : 'client'}</button>` : ''}
        ${p.url ? `<a class="mp-lnk" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>` : ''}</div></li>`;
  }
  function stars(p) {
    if (p.rating == null) return p.score === undefined ? '' : '<span class="mp-k">No Google rating yet</span>';
    return `<span class="mp-rate" title="Google rating from ${nf(p.reviews)} review${p.reviews === 1 ? '' : 's'}"><b>★ ${Number(p.rating).toFixed(1)}</b> (${nf(p.reviews)})</span>`;
  }
  const catTag = (p) => (p.cats && p.cats.length ? `<span class="mp-k">${esc(TYPE_LABEL[p.cats.find((c) => c !== 'hair') || p.cats[0]] || '')}</span>` : `<span class="mp-k">${p.kind === 'hair' ? 'Hair' : 'Beauty & spa'}</span>`);
  function bindOpen(el) {
    el.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => {
      if (window.parent !== window) window.parent.postMessage({type: 'tc-map-open', account: b.dataset.open}, location.origin);
    });
  }
  // highlight a salon on the map (and its card in the list)
  let pulseAt = 0;
  function select(p, quiet) {
    S.sel = p; pulseAt = performance.now();
    root.querySelectorAll('li.mp-pl').forEach((li) => li.classList.toggle('sel', !!p && li.dataset.id === p.id));
    animate(quiet ? 700 : 1500);
  }

  // ---------- Google map ----------
  function loadGoogle(key) {
    return new Promise((res, rej) => {
      window.__tcMapReady = () => res();
      window.gm_authFailure = () => { banner('Google rejected the map key. Check that the key allows this web address and the Maps JavaScript API.'); };
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__tcMapReady&region=ZA&language=en`;
      s.async = true; s.onerror = () => rej(new Error('Google Maps could not load (check the internet connection).'));
      document.head.appendChild(s);
    });
  }
  function banner(t) {
    const box = root.querySelector('.mp-stage'); if (!box) return;
    let b = box.querySelector('.mp-banner'); if (!b) { b = document.createElement('div'); b.className = 'mp-banner'; box.appendChild(b); }
    b.innerHTML = t;
  }
  // Cloud Dancer map: quiet neutrals so Twincare red stands out
  const MAP_STYLE = [
    {elementType: 'geometry', stylers: [{color: '#F0EEE9'}]},
    {elementType: 'labels.icon', stylers: [{visibility: 'off'}]},
    {elementType: 'labels.text.fill', stylers: [{color: '#6b6b6b'}]},
    {elementType: 'labels.text.stroke', stylers: [{color: '#F0EEE9'}, {weight: 3}]},
    {featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{color: '#cfccc5'}]},
    {featureType: 'administrative.land_parcel', stylers: [{visibility: 'off'}]},
    {featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{color: '#101820'}]},
    {featureType: 'poi', stylers: [{visibility: 'off'}]},
    {featureType: 'poi.park', elementType: 'geometry', stylers: [{visibility: 'on'}, {color: '#E4E2DA'}]},
    {featureType: 'road', elementType: 'geometry', stylers: [{color: '#FFFFFF'}]},
    {featureType: 'road', elementType: 'labels.text.fill', stylers: [{color: '#8a8a8a'}]},
    {featureType: 'road.highway', elementType: 'geometry', stylers: [{color: '#E3DFD6'}]},
    {featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{color: '#d6d1c6'}]},
    {featureType: 'road.local', elementType: 'labels', stylers: [{visibility: 'off'}]},
    {featureType: 'transit', stylers: [{visibility: 'off'}]},
    {featureType: 'water', elementType: 'geometry', stylers: [{color: '#D5D3CC'}]},
    {featureType: 'water', elementType: 'labels.text.fill', stylers: [{color: '#8a8a8a'}]},
  ];
  // padding so pins aren't hidden under the panel (desktop) or the sheet (phones)
  const pad = () => (isPhone() ? {top: 40, left: 30, right: 30, bottom: 60} : {top: 50, left: 60, bottom: 50, right: (root.querySelector('#mp-panel') || {offsetWidth: 380}).offsetWidth + 50});
  function startMap() {
    const g = window.google.maps; S.gm = g;
    S.map = new g.Map(document.getElementById('mp-map'), {
      center: REDUCED ? SA : START, zoom: REDUCED ? 5 : START.zoom, minZoom: 2, isFractionalZoomEnabled: true, gestureHandling: 'greedy', clickableIcons: false, streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
      zoomControl: !isPhone(), zoomControlOptions: {position: g.ControlPosition.LEFT_TOP}, backgroundColor: '#F0EEE9', styles: MAP_STYLE,
    });
    class Layer extends g.OverlayView { onAdd() {} draw() { draw(); } onRemove() {} }
    S.overlay = new Layer(); S.overlay.setMap(S.map);
    S.info = new g.InfoWindow();
    let raf = 0; const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
    S.map.addListener('bounds_changed', later);
    S.map.addListener('idle', later);
    window.addEventListener('resize', later);
    S.map.addListener('click', (e) => hit(e));
    // the user takes over: stop any fly-in
    S.map.addListener('dragstart', () => { S.userMoved = true; stopCam(); });
    document.getElementById('mp-map').addEventListener('wheel', () => { S.userMoved = true; stopCam(); }, {passive: true});
    g.event.addListenerOnce(S.map, 'idle', () => intro(homeView()));
  }

  // ---------- camera: fly-in, Find me, Show brand ----------
  const START = {lat: -16, lng: 64, zoom: 2.3};
  const mercY = (lat) => { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return Math.log((1 + s) / (1 - s)) / 2; };
  const latOfY = (y) => Math.atan(Math.sinh(y)) * 180 / Math.PI;
  // centre and zoom that fit the points in the part of the map not covered by the panel (desktop) or sheet (phones)
  function viewFor(pts, maxZ = 14) {
    const el = document.getElementById('mp-map'), W = el.clientWidth || 800, H = el.clientHeight || 600, P = pad();
    const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
    const x0 = Math.min(...lngs), x1 = Math.max(...lngs), y0 = mercY(Math.min(...lats)), y1 = mercY(Math.max(...lats));
    const w = Math.max(80, W - P.left - P.right), h = Math.max(80, H - P.top - P.bottom);
    const zx = Math.log2(w * 360 / (256 * Math.max(1e-6, x1 - x0))), zy = Math.log2(h * 2 * Math.PI / (256 * Math.max(1e-6, y1 - y0)));
    const z = Math.max(3, Math.min(maxZ, zx, zy)), world = 256 * Math.pow(2, z);
    return {lat: latOfY((y0 + y1) / 2 - ((P.bottom - P.top) / 2) * 2 * Math.PI / world), lng: (x0 + x1) / 2 + ((P.right - P.left) / 2) * 360 / world, zoom: z};
  }
  // reps: their own salons and prospects; everyone else: the chosen brand's salons (all brands when none is chosen)
  function homeView() {
    const pts = [...clientsShown(), ...prospectsShown()];
    return pts.length ? viewFor(pts) : {lat: SA.lat, lng: SA.lng, zoom: 5};
  }
  let camRaf = 0;
  function stopCam() { if (camRaf) cancelAnimationFrame(camRaf); camRaf = 0; }
  function setCam(lat, lng, zoom) {
    if (S.map.moveCamera) S.map.moveCamera({center: {lat, lng}, zoom});
    else { S.map.setCenter({lat, lng}); S.map.setZoom(Math.round(zoom)); }
  }
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function leg(t, ms) {
    const c = S.map.getCenter(), z0 = S.map.getZoom(), x0 = c.lng(), y0 = mercY(c.lat()), y1 = mercY(t.lat), z1 = t.zoom;
    let dx = t.lng - x0; if (dx > 180) dx -= 360; if (dx < -180) dx += 360;
    const s0 = Math.pow(2, z0), s1 = Math.pow(2, z1);
    return new Promise((res) => {
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms), e = easeInOut(k), z = z0 + (z1 - z0) * e, s = Math.pow(2, z);
        // move the centre in step with the zoom, so the destination glides into place instead of rushing past
        const f = Math.abs(s1 - s0) < 1e-6 ? e : (1 - s0 / s) / (1 - s0 / s1);
        setCam(latOfY(y0 + (y1 - y0) * f), x0 + dx * f, z);
        if (k < 1) camRaf = requestAnimationFrame(step); else { camRaf = 0; res(); }
      };
      camRaf = requestAnimationFrame(step);
    });
  }
  // fly to a view; long hops zoom out first, then in (like turning a globe)
  async function flyTo(t, ms = 1600) {
    if (!S.map) return;
    stopCam(); S.userMoved = false;
    if (REDUCED) { setCam(t.lat, t.lng, t.zoom); return; }
    const c = S.map.getCenter(), cur = {lat: c.lat(), lng: c.lng()}, z0 = S.map.getZoom();
    const el = document.getElementById('mp-map'), zmin = Math.min(z0, t.zoom), world = 256 * Math.pow(2, zmin);
    const far = Math.hypot((t.lng - cur.lng) * world / 360, (mercY(t.lat) - mercY(cur.lat)) * world / (2 * Math.PI)) > 1.2 * Math.max(el.clientWidth, el.clientHeight);
    if (far) { const mid = viewFor([cur, t], zmin); mid.zoom = Math.min(mid.zoom - 0.6, zmin); await leg(mid, ms * 0.55); if (S.userMoved) return; await leg(t, ms * 0.7); }
    else await leg(t, ms);
  }
  // opening: the earth turns (drift west over the Indian Ocean towards Africa), then the map flies in
  async function intro(target) {
    if (REDUCED) { setCam(target.lat, target.lng, target.zoom); return; }
    await new Promise((res) => {
      const t0 = performance.now();
      const step = (now) => {
        if (S.userMoved) { camRaf = 0; return res(); }
        const k = Math.min(1, (now - t0) / 1900), e = 1 - Math.pow(1 - k, 2);
        setCam(START.lat + (-24 - START.lat) * e, START.lng + (28 - START.lng) * e, START.zoom + 0.5 * e);
        if (k < 1) camRaf = requestAnimationFrame(step); else { camRaf = 0; res(); }
      };
      camRaf = requestAnimationFrame(step);
    });
    if (!S.userMoved) await leg(target, 2000);
  }
  function showBrand() {
    if (!S.map) return;
    if (isPhone()) setSheet('peek');
    const pts = [...clientsShown(), ...prospectsShown()];
    if (!pts.length) { toast(`No ${S.brand ? S.brand + ' ' : ''}salons are pinned on the map yet.`, true); return; }
    flyTo(viewFor(pts), 1700);
  }
  function fitCircle(c, r) {
    const g = S.gm, b = new g.LatLngBounds(), d = r / 111000, dl = d / Math.cos(c.lat * Math.PI / 180);
    b.extend({lat: c.lat - d, lng: c.lng - dl}); b.extend({lat: c.lat + d, lng: c.lng + dl});
    S.map.fitBounds(b, pad());
  }
  function popup(pos, html) {
    if (!S.info) return;
    S.info.setContent(html); S.info.setPosition(pos); S.info.open({map: S.map});
    S.gm.event.addListenerOnce(S.info, 'domready', () => {
      const box = document.querySelector('.gm-style-iw');
      if (!box) return;
      box.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => { S.info.close(); addProspect(b.dataset.add); });
      box.querySelectorAll('[data-hide]').forEach((b) => b.onclick = () => { S.info.close(); const it = root.querySelector(`[data-hide="${CSS.escape(b.dataset.hide)}"]`); if (it) hideMenu(it); else dismiss(b.dataset.hide, 'Not relevant'); });
      bindOpen(box);
    });
  }
  const clientHtml = (p) => `<div class="mp-iw"><b>${esc(p.n)}</b>${p.st ? `<div>🏬 ${esc(p.st)}</div>` : ''}<div class="mini">${esc(p.a)}${p.ad ? ' · ' + esc(p.ad) : ''}</div>
    <div class="mini">${esc((p.b || []).join(', '))}</div>${p.r && p.r.length ? `<div class="mini">Rep: ${esc(p.r.join(', '))}</div>` : ''}${EMBED ? `<button type="button" class="mp-btn sm" data-open="${esc(p.a)}">Open client</button>` : ''}</div>`;
  const prospectHtml = (p) => `<div class="mp-iw"><span class="mp-st st-pros">Prospect</span> <b>${esc(p.n)}</b><div class="mini">${esc(p.a)}${p.st === 'won' ? ' · Won' : ''}${p.ad ? ' · ' + esc(p.ad) : ''}</div>
    <div class="mini">${esc((p.b || []).join(', '))}${p.o ? ' · added by ' + esc(p.o) : ''}</div>${EMBED ? `<button type="button" class="mp-btn sm" data-open="${esc(p.a)}">Open prospect</button>` : ''}</div>`;
  const zoneHtml = (z) => `<div class="mp-iw"><b>⚠ ${esc(z.brand)}: ${z.doors} doors within ${km(z.rad)}</b><ul>${z.members.slice(0, 12).map((m) => `<li>${esc(m.n)}${m.st ? ` (${esc(m.st)})` : ''}</li>`).join('')}</ul>${z.members.length > 12 ? `<div class="mini">+${z.members.length - 12} more</div>` : ''}</div>`;
  function placeHtml(p) {
    const [lab, cls] = STATUS[p.status] || ['', ''];
    return `<div class="mp-iw"><span class="mp-st ${cls}">${lab}</span> <b>${esc(p.name)}</b><div class="mini">${esc(p.address)}</div>${p.rating != null ? `<div class="mini">${stars(p)}</div>` : ''}${p.match_name ? `<div class="mini">Matches: ${esc(p.match_name)}</div>` : ''}
      <div class="mp-act">${p.status === 'open' || p.status === 'maybe' ? `<button type="button" class="mp-btn red sm" data-add="${esc(p.id)}">＋ Add as prospect</button><button type="button" class="mp-btn sm" data-hide="${esc(p.id)}">✕ Not relevant</button>` : ''}
      ${p.url ? `<a class="mp-lnk" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>` : ''}</div></div>`;
  }

  // ---------- drawing (one canvas over the map) ----------
  let animUntil = 0, animRaf = 0, popAt = 0;
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function animate(ms) {
    if (REDUCED) { draw(); return; }
    animUntil = Math.max(animUntil, performance.now() + ms);
    if (!animRaf) { const loop = () => { draw(); animRaf = performance.now() < animUntil ? requestAnimationFrame(loop) : 0; if (!animRaf) draw(); }; animRaf = requestAnimationFrame(loop); }
  }
  const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
  const backOut = (t) => { t = Math.min(1, Math.max(0, t)); const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  const oppsShown = () => (S.search && S.layers.opps ? S.search.places.filter((p) => (S.show === 'hidden' ? p.status === 'dismissed' : p.status !== 'dismissed') && typeOk(p)) : []);
  let heatRamp = null;
  function ramp() {
    if (heatRamp) return heatRamp;
    const c = document.createElement('canvas'); c.width = 256; c.height = 1; const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, 'rgba(249,180,174,0)'); gr.addColorStop(0.2, 'rgba(249,180,174,0.4)'); gr.addColorStop(0.55, 'rgba(249,66,58,0.6)'); gr.addColorStop(1, 'rgba(171,35,40,0.8)');
    x.fillStyle = gr; x.fillRect(0, 0, 256, 1);
    heatRamp = x.getImageData(0, 0, 256, 1).data; return heatRamp;
  }
  function px(p) {
    const proj = S.overlay && S.overlay.getProjection(); if (!proj) return null;
    const q = proj.fromLatLngToContainerPixel(new S.gm.LatLng(p.lat, p.lng)); return q ? {x: q.x, y: q.y} : null;
  }
  function mPerPx(lat) { return 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, S.map.getZoom()); }
  function draw() {
    const cv = document.getElementById('mp-cv'), box = document.getElementById('mp-map');
    if (!cv || !S.map || !S.overlay || !S.overlay.getProjection()) return;
    const w = box.clientWidth, h = box.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    const cs = clientsShown(), ps = prospectsShown(), in_ = (q, m = 40) => q && q.x > -m && q.y > -m && q.x < w + m && q.y < h + m;
    const center = S.map.getCenter(), mpp = mPerPx(center.lat());
    // heat
    if (S.layers.heat && cs.length) {
      const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), off = document.createElement('canvas'); off.width = hw; off.height = hh;
      const o = off.getContext('2d'), rad = Math.max(9, Math.min(36, 1200 / mpp / 2));
      for (const p of cs) {
        const q = px(p); if (!in_(q, rad * 2)) continue;
        const gx = q.x / 2, gy = q.y / 2, gr = o.createRadialGradient(gx, gy, 0, gx, gy, rad);
        gr.addColorStop(0, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        o.fillStyle = gr; o.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
      }
      const img = o.getImageData(0, 0, hw, hh), d = img.data, rp = ramp();
      for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (!a) continue; const k = Math.min(255, a * 1.25 | 0) * 4; d[i] = rp[k]; d[i + 1] = rp[k + 1]; d[i + 2] = rp[k + 2]; d[i + 3] = rp[k + 3]; }
      o.putImageData(img, 0, 0);
      x.imageSmoothingEnabled = true; x.drawImage(off, 0, 0, w, h);
    }
    // over-supplied zones
    if (S.layers.zones) for (const z of (S.brand ? S.zones : S.zones.slice(0, 15))) {
      const q = px(z.c), r = z.rad / mPerPx(z.c.lat); if (!in_(q, r + 20)) continue;
      x.beginPath(); x.arc(q.x, q.y, Math.max(r, 14), 0, Math.PI * 2);
      if (S.brand) { x.fillStyle = 'rgba(249,66,58,0.10)'; x.fill(); }
      x.setLineDash([5, 5]); x.lineWidth = S.brand ? 1.8 : 1.2; x.strokeStyle = S.brand ? DEEP_RED : 'rgba(171,35,40,0.6)'; x.stroke(); x.setLineDash([]);
      // label pill: "5 · Moroccanoil" (count only when all brands are shown)
      const lab = S.brand ? `${z.doors} doors` : `${z.doors}`, ty = q.y - Math.max(r, 14);
      x.font = '700 11px "Century Gothic",Futura,Questrial,Arial,sans-serif'; const tw = Math.max(22, x.measureText(lab).width + 14);
      const gr = x.createLinearGradient(q.x - tw / 2, ty - 10, q.x + tw / 2, ty + 10); gr.addColorStop(0, RED); gr.addColorStop(0.55, DEEP); gr.addColorStop(1, DEEP_RED);
      x.fillStyle = gr; rrect(x, q.x - tw / 2, ty - 10, tw, 20, 10); x.fill();
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(lab, q.x, ty + 0.5);
    }
    // last search area
    if (S.search) { const q = px(S.search.center), r = S.search.radius / mPerPx(S.search.center.lat); if (q) { x.beginPath(); x.arc(q.x, q.y, r, 0, Math.PI * 2); x.setLineDash([3, 5]); x.lineWidth = 1.5; x.strokeStyle = 'rgba(16,24,32,0.55)'; x.stroke(); x.setLineDash([]); } }
    const dot = (q, r, fill, stroke, lw = 1.5) => { x.beginPath(); x.arc(q.x, q.y, r, 0, Math.PI * 2); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.lineWidth = lw; x.strokeStyle = stroke; x.stroke(); } };
    const small = S.map.getZoom() < 9, now = performance.now();
    const shadow = (on, c = 'rgba(16,24,32,0.35)', b = 4) => { x.shadowColor = on ? c : 'transparent'; x.shadowBlur = on ? b : 0; x.shadowOffsetY = on ? 1 : 0; };
    if (S.layers.clients) { shadow(!small); for (const p of cs) { const q = px(p); if (in_(q)) dot(q, small ? 2.6 : 4.6, INK, '#fff', small ? 0.9 : 1.6); } shadow(false); }
    if (S.layers.prospects) { shadow(!small); for (const p of ps) { const q = px(p); if (in_(q)) dot(q, small ? 3 : 5, '#fff', DEEP, 2.4); } shadow(false); }
    const opps = oppsShown();
    opps.forEach((p, i) => {
      const q = px(p); if (!in_(q)) return;
      const k = REDUCED ? 1 : backOut((now - popAt - Math.min(i, 30) * 28) / 420); if (k <= 0) return;
      if (p.status === 'open') { // Ember star with a soft red glow
        const r = 9.5 * k; x.beginPath(); for (let j = 0; j < 10; j++) { const a = -Math.PI / 2 + j * Math.PI / 5, rr = j % 2 ? r * 0.46 : r; x.lineTo(q.x + rr * Math.cos(a), q.y + rr * Math.sin(a)); }
        x.closePath(); const gr = x.createLinearGradient(q.x - r, q.y - r, q.x + r, q.y + r); gr.addColorStop(0, RED); gr.addColorStop(0.55, DEEP); gr.addColorStop(1, DEEP_RED);
        shadow(true, 'rgba(218,41,28,0.55)', 8); x.fillStyle = gr; x.fill(); shadow(false); x.lineWidth = 1.6; x.strokeStyle = '#fff'; x.stroke();
      } else if (p.status === 'maybe') { shadow(true); dot(q, 5.5 * k, '#fff', GREY, 2.4); shadow(false); }
      else if (p.status === 'dismissed') dot(q, 3.5 * k, '#d6d3cc', '#fff', 1);
      else if (p.status === 'prospect' && !S.layers.prospects) dot(q, 5 * k, '#fff', DEEP, 2.4);
      else if (p.status === 'client' && !S.layers.clients) dot(q, 4.6 * k, INK, '#fff', 1.6);
    });
    if (S.here) { const q = px(S.here); if (in_(q)) { x.beginPath(); x.arc(q.x, q.y, 15, 0, Math.PI * 2); x.fillStyle = 'rgba(249,66,58,0.16)'; x.fill(); shadow(true); dot(q, 6.5, RED, '#fff', 2.6); shadow(false); } }
    if (S.sel) {
      const q = px(S.sel);
      if (q) {
        const t = REDUCED ? 1 : (now - pulseAt) / 1500;
        if (t < 1) { const a = (t * 2) % 1; x.beginPath(); x.arc(q.x, q.y, 10 + a * 22, 0, Math.PI * 2); x.strokeStyle = `rgba(249,66,58,${0.55 * (1 - a)})`; x.lineWidth = 2; x.stroke(); }
        dot(q, 13, null, '#fff', 5); dot(q, 13, null, RED, 2.5);
      }
    }
  }
  // what was clicked: the nearest thing drawn within 14 px
  function hit(e) {
    const q0 = px({lat: e.latLng.lat(), lng: e.latLng.lng()}); if (!q0) return;
    let best = null; const consider = (p, kind, extra = 0) => { const q = px(p); if (!q) return; const d = Math.hypot(q.x - q0.x, q.y - q0.y) - extra; if (d < 14 && (!best || d < best.d)) best = {p, kind, d}; };
    for (const p of oppsShown()) consider(p, 'place', 2);
    if (S.layers.prospects) for (const p of prospectsShown()) consider(p, 'prospect', 1);
    if (S.layers.clients) for (const p of clientsShown()) consider(p, 'client');
    if (best) {
      select(best.kind === 'place' ? best.p : {id: null, lat: best.p.lat, lng: best.p.lng});
      popup({lat: best.p.lat, lng: best.p.lng}, best.kind === 'place' ? placeHtml(best.p) : best.kind === 'prospect' ? prospectHtml(best.p) : clientHtml(best.p));
      return;
    }
    if (S.layers.zones) for (const z of S.zones) { if (dist(z.c, {lat: e.latLng.lat(), lng: e.latLng.lng()}) <= z.rad) { popup(z.c, zoneHtml(z)); return; } }
    S.sel = null; root.querySelectorAll('li.mp-pl.sel').forEach((li) => li.classList.remove('sel')); draw(); if (S.info) S.info.close();
  }

  // ---------- near me / find ----------
  function locate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('This browser can’t share its location.'));
      navigator.geolocation.getCurrentPosition((p) => res({lat: p.coords.latitude, lng: p.coords.longitude}), (e) => rej(new Error(e.code === 1 ? 'Location is switched off for the dashboard in the phone’s settings.' : 'The phone couldn’t find its location.')), {enableHighAccuracy: false, timeout: 15000, maximumAge: 60000});
    });
  }
  async function findMe() {
    const bs = root.querySelectorAll('[data-act="here"]'); bs.forEach((b) => { b.disabled = true; b.textContent = 'Finding you…'; });
    try {
      S.here = await locate(); legend();
      if (isPhone()) setSheet('peek');
      if (S.map) await flyTo({lat: S.here.lat, lng: S.here.lng, zoom: 14}, 1800);
      toast('You’re here. Tap Find opportunities here to see the salons around you.');
    } catch (e) { toast(e.message, true); }
    bs.forEach((b) => { b.disabled = false; b.textContent = '📍 Find me'; });
  }
  async function find() {
    if (!S.map) return toast('The map isn’t loaded yet.', true);
    if (S.busy) return;
    const c = S.map.getCenter(), b = S.map.getBounds();
    const ctr = {lat: c.lat(), lng: c.lng()};
    let radius = 2000;
    if (b) { const ne = b.getNorthEast(), sw = b.getSouthWest(); radius = Math.min(dist(ctr, {lat: ne.lat(), lng: ctr.lng}), dist(ctr, {lat: ctr.lat, lng: ne.lng()}), dist(ctr, {lat: sw.lat(), lng: ctr.lng})); }
    if (S.map.getZoom() < 11) return toast('Zoom in to a town or suburb first (the search covers up to 5 km around the middle of the map).', true);
    radius = Math.max(500, Math.min(5000, Math.round(radius)));
    S.busy = true; busyBtns(true, 'Searching Google…');
    try {
      const r = await fnCall({action: 'search', lat: ctr.lat, lng: ctr.lng, radius, here: S.here});
      S.search = r; S.show = 'open'; S.layers.opps = true; S.sel = null; LIM.opps = 8; popAt = performance.now();
      const open = r.places.filter((p) => p.status === 'open').length;
      toast(`${r.places.length} salons found within ${km(r.radius)}: ${open} untapped, best rated first.${r.places.length >= 38 ? ' Busy area: zoom in for more.' : ''}`);
      typeChips(); side(); legend(); animate(1400);
      if (isPhone()) setSheet('half'); else { const sc = root.querySelector('#mp-side'); if (sc) sc.scrollTo({top: 0, behavior: 'smooth'}); }
    } catch (e) { toast(e.message, true); }
    S.busy = false; busyBtns(false);
  }

  // ---------- hide (not relevant) ----------
  function hideMenu(btn) {
    const li = btn.closest('li'); if (!li || li.querySelector('.mp-why')) return;
    const id = btn.dataset.hide;
    const m = document.createElement('div'); m.className = 'mp-why';
    m.innerHTML = `<span>Why?</span>${['Not a hair or beauty salon', 'Closed', 'Already a client', 'Not a fit for our brands'].map((r) => `<button type="button" class="mp-btn sm">${r}</button>`).join('')}`;
    m.querySelectorAll('button').forEach((b) => b.onclick = () => dismiss(id, b.textContent));
    li.appendChild(m);
  }
  async function dismiss(id, reason) {
    try {
      await fnCall({action: 'dismiss', place_id: id, reason});
      const p = S.search.places.find((x) => x.id === id); if (p) { p.status = 'dismissed'; p.why = reason; }
      toast('Hidden for everyone. Managers can show it again under Hidden.'); typeChips(); side(); draw();
    } catch (e) { toast('Not saved: ' + e.message, true); }
  }
  async function unhide(id) {
    try {
      await fnCall({action: 'undismiss', place_id: id});
      const p = S.search.places.find((x) => x.id === id); if (p) { p.status = 'open'; p.why = null; }
      side(); draw();
    } catch (e) { toast('Not saved: ' + e.message, true); }
  }

  // ---------- add as prospect ----------
  function suburb(addr) {
    const parts = String(addr || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cleaned = parts.filter((s) => !/^\d{4}$/.test(s) && !/south africa|namibia/i.test(s));
    return (cleaned.length >= 2 ? cleaned[cleaned.length - 2] + ', ' + cleaned[cleaned.length - 1] : cleaned[0] || '').replace(/\s\d{4}$/, '').slice(0, 120);
  }
  function addProspect(id) {
    const p = S.search && S.search.places.find((x) => x.id === id); if (!p) return;
    const mine = (S.data.my_brands || []);
    const pre = new Set(S.brand && mine.includes(S.brand) ? [S.brand] : mine.length === 1 ? mine : []);
    const reps = S.reps || [];
    const ov = document.createElement('div'); ov.className = 'mp-ov';
    ov.innerHTML = `<div class="mp-dlg" role="dialog" aria-modal="true" aria-labelledby="mp-at">
      <div class="mp-dlg-h"><span class="mp-tag">New prospect</span><h3 id="mp-at">${esc(p.name)}</h3><p>${esc(p.address)}</p></div>
      ${p.status === 'maybe' ? `<p class="mp-warn">This may already be a Twincare client${p.match_name ? `: <b>${esc(p.match_name)}</b>` : ''}. Check before adding it.</p>` : ''}
      <label>Salon name<input id="mp-fn" maxlength="120" value="${esc(p.name)}"></label>
      <fieldset class="mp-brands"><legend>Brands being pitched</legend>${mine.map((b) => `<label><input type="checkbox" value="${esc(b)}" ${pre.has(b) ? 'checked' : ''}><span>${esc(b)}</span></label>`).join('') || '<p class="mini">You have no brands yet.</p>'}</fieldset>
      ${!isRep() ? `<label>Rep <small>whose prospect this is (leave on “Me” to keep it with you)</small><select id="mp-fr"><option value="">Me (no rep)</option>${reps.map((r) => `<option value="${esc(r.c)}" data-b="${esc((r.b || []).join('|'))}">${esc(r.n)} (${esc(r.c)})</option>`).join('')}</select></label>` : ''}
      <div class="mp-two"><label>Contact person<input id="mp-fc" maxlength="120"></label><label>Phone<input id="mp-fp" type="tel" maxlength="40"></label></div>
      <label>Area / suburb<input id="mp-fa" maxlength="120" value="${esc(suburb(p.address))}"></label>
      <label>About the salon<textarea id="mp-fd" rows="2" maxlength="2000">Found on the salon map (${p.kind === 'hair' ? 'hair' : 'beauty & spa'}).</textarea></label>
      <p class="mp-err" id="mp-fe" aria-live="polite"></p>
      <div class="mp-row"><span class="mp-sp" style="flex:1"></span><button type="button" class="mp-btn ghost" data-x>Cancel</button><button type="button" class="mp-btn red" id="mp-fs">Save prospect</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    ov.querySelector('[data-x]').onclick = close;
    const err = (t) => { ov.querySelector('#mp-fe').textContent = t; };
    ov.querySelector('#mp-fs').onclick = async (e) => {
      const v = (k) => (ov.querySelector('#' + k) || {}).value || '';
      const brands = [...ov.querySelectorAll('.mp-brands input:checked')].map((i) => i.value);
      const name = v('mp-fn').trim();
      if (name.length < 2) return err('Type the salon name.');
      if (!brands.length) return err('Tick at least one brand.');
      const rep = v('mp-fr') || null;
      if (rep) { const o = ov.querySelector(`#mp-fr option[value="${CSS.escape(rep)}"]`), rb = o ? o.dataset.b.split('|') : []; if (!brands.some((b) => rb.includes(b))) return err('That rep doesn’t work on the ticked brands. Pick another rep or tick their brand.'); }
      e.target.disabled = true; err('');
      const {data: code, error} = await sb.rpc('create_prospect', {p_name: name, p_brands: brands, p_contact: v('mp-fc').trim(), p_phone: v('mp-fp').trim(), p_email: '', p_area: v('mp-fa').trim(), p_details: v('mp-fd').trim(), p_rep_code: rep});
      if (error) { e.target.disabled = false; return err('Not saved: ' + error.message); }
      const [a1, a2] = await Promise.all([
        sb.rpc('set_salon_address', {p_account: code, p_address: p.address || name, p_lat: p.lat, p_lng: p.lng}),
        sb.rpc('map_link_prospect', {p_code: code, p_place_id: p.id})]);
      close();
      p.status = 'prospect'; p.match = code; p.match_name = name; p.mine = true;
      S.data.prospects.push({a: code, n: name, lat: p.lat, lng: p.lng, st: 'open', b: brands, ad: p.address, o: 'you'});
      side(); draw();
      toast(`Added ${name} as prospect ${code}. Book a visit from Call cycle › Prospect accounts.${a1.error || a2.error ? ' (The map pin didn’t save; add the address on the prospect.)' : ''}`, !!(a1.error || a2.error));
      if (window.parent !== window) window.parent.postMessage({type: 'tc-map-prospect', code}, location.origin);
    };
    setTimeout(() => ov.querySelector('#mp-fn').focus(), 30);
  }

  // ---------- start ----------
  async function start() {
    const {data: {session}} = await sb.auth.getSession();
    if (!session) { root.innerHTML = '<div class="mp-msg"><h2>Sign in first</h2><p>Open the <a href="./">Sales Dashboard</a>, sign in, then open the map from the 🗺 Map tab.</p></div>'; return; }
    try { await load(); }
    catch (e) { root.innerHTML = `<div class="mp-msg"><h2>The map couldn’t load</h2><p>${esc(e.message || e)}</p><button type="button" class="mp-btn red" id="mp-retry">Try again</button></div>`; root.querySelector('#mp-retry').onclick = () => location.reload(); return; }
    shell();
    if (!S.data.key) { banner('<b>The Google map isn’t switched on yet.</b> An admin needs to add the browser map key. The lists on the right already work.'); return; }
    try { await loadGoogle(S.data.key); startMap(); }
    catch (e) { banner(esc(e.message || e)); }
  }
  start();
  window.TCMap = {zonesFor, dist, state: S};
})();
