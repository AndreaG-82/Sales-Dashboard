/* Twincare Sales Dashboard: loads the next batches of a large table side by side.
   Many pages load big tables 1,000 rows at a time, one batch after another (each module's pageAll). From South Africa
   each request to the database (Ireland) takes about 0.4-0.9 s, so a 3-batch table costs 3 round trips. When a batch
   comes back full, this asks for the next batches straight away; when the module then asks for them it gets the answer
   that is already on its way. Same requests, same results, same order: only the timing changes.
   - Read-only requests only: GET, or a database function (rpc) call with a range. Writes are never touched.
   - Only follow-on batches of the same request chain are reused; a request that starts a new chain (e.g. the first batch
     again after an edit) clears what was fetched ahead for it, so a page never shows rows from an earlier load.
   - Anything fetched ahead and not used within 15 seconds is dropped. A failed batch is simply asked for again.
   Must load after the Supabase library and before app.js (it hooks supabase.createClient). */
(() => {
  'use strict';
  const AHEAD = 3, TTL = 15000;
  const cache = new Map(); // key + ' @' + offset -> {p, at, key}
  const sweep = () => { const now = Date.now(); for (const [k, v] of cache) if (now - v.at > TTL) cache.delete(k); };
  const purge = (key) => { for (const [k, v] of cache) if (v.key === key) cache.delete(k); };

  function patch(proto) {
    if (!proto || proto.__tcFast || typeof proto.then !== 'function') return;
    const then0 = proto.then;
    Object.defineProperty(proto, '__tcFast', {value: true});
    const info = (b) => {
      try {
        if (b.signal || b.isMaybeSingle) return null;
        const u = b.url instanceof URL ? b.url : new URL(String(b.url));
        if (!u.searchParams.has('offset') || !u.searchParams.has('limit')) return null;
        const m = String(b.method || 'GET').toUpperCase();
        if (!(m === 'GET' || (m === 'POST' && /\/rest\/v1\/rpc\//.test(u.pathname)))) return null;
        const off = Number(u.searchParams.get('offset')), lim = Number(u.searchParams.get('limit'));
        if (!(lim > 0) || !(off >= 0)) return null;
        const base = new URL(u); base.searchParams.delete('offset'); base.searchParams.delete('limit');
        let auth = '';
        try { auth = (b.headers && (typeof b.headers.get === 'function' ? b.headers.get('Authorization') : b.headers.Authorization)) || ''; } catch (e) { auth = ''; }
        const key = [m, base.toString(), b.body === undefined ? '' : JSON.stringify(b.body), auth.slice(-24), lim].join(' ');
        return {off, lim, key};
      } catch (e) { return null; }
    };
    const clone = (b, off) => {
      const c = Object.create(Object.getPrototypeOf(b));
      Object.assign(c, b);
      c.url = new URL(b.url); c.url.searchParams.set('offset', String(off));
      try { c.headers = typeof Headers !== 'undefined' && b.headers instanceof Headers ? new Headers(b.headers) : Object.assign({}, b.headers); } catch (e) { /* keep shared */ }
      return c;
    };
    const run = (b) => new Promise((res, rej) => { then0.call(b, res, rej); });
    const ahead = (b, i) => {
      for (let k = 1; k <= AHEAD; k++) {
        const off = i.off + k * i.lim, ck = i.key + ' @' + off;
        if (cache.has(ck)) continue;
        const p = run(clone(b, off)); p.catch(() => {});
        cache.set(ck, {p, at: Date.now(), key: i.key});
      }
    };
    proto.then = function (onOk, onErr) {
      const i = info(this);
      if (!i) return then0.call(this, onOk, onErr);
      sweep();
      const ck = i.key + ' @' + i.off, hit = cache.get(ck);
      let p;
      if (hit) {
        cache.delete(ck);
        p = hit.p.then((r) => (r && r.error ? run(this) : r), () => run(this));
      } else {
        purge(i.key); // a new chain: never mix in batches fetched for an earlier one
        p = run(this);
      }
      p = p.then((r) => { if (r && !r.error && Array.isArray(r.data) && r.data.length === i.lim) ahead(this, i); return r; });
      return p.then(onOk, onErr);
    };
  }
  const protoOf = (client) => {
    let p = Object.getPrototypeOf(client.from('tc_probe').select('*'));
    while (p && !Object.prototype.hasOwnProperty.call(p, 'then')) p = Object.getPrototypeOf(p);
    return p;
  };
  const S = window.supabase;
  if (S && typeof S.createClient === 'function') {
    const cc = S.createClient;
    S.createClient = function (...a) { const c = cc.apply(this, a); try { patch(protoOf(c)); } catch (e) { console.warn('fastpage:', e); } return c; };
  }
  // fallback: if the app made its client some other way, hook it as soon as it appears
  let tries = 0;
  const iv = setInterval(() => { tries++; try { if (window.TCApp && window.TCApp.sb) { patch(protoOf(window.TCApp.sb)); clearInterval(iv); } } catch (e) { clearInterval(iv); } if (tries > 200) clearInterval(iv); }, 50);
  window.TCFastPage = {patch, protoOf, size: () => cache.size};
})();
