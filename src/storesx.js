/* Twincare Sales Dashboard: 🏬 store column in the Excel export (Dec 2026).
   Export to Excel › the "Visits" sheet (Client visits – month, added by visits.js) gets a Store column after Brand: the store
   a multi-store account visit was booked for (client_visits.store_id, names from stores.js). Load after visits.js and stores.js.
   Also: Visit exceptions › Check-ins card (checkin.js) shows one row per person, salon, day and result; each store of a
   multi-store account counts as its own salon there (rows from checkin_report are told apart by their store). */
(() => {
  'use strict';
  const P = window.TCPlan;
  if (!P || !P.exportSheets) return;
  const orig = P.exportSheets;
  P.exportSheets = async function (X, wb, rows, f, h) {
    const S = window.TCStores;
    if (S) await S.ready().catch(() => {});
    const h2 = Object.create(h);
    h2.sheetOf = function (title, sub, cols, data, tot) {
      if (S && /^Client visits/.test(title) && Array.isArray(data) && data.some((v) => v && v.store_id)) {
        cols = cols.slice();
        const i = cols.findIndex((c) => c[0] === 'Brand');
        cols.splice(i < 0 ? cols.length : i + 1, 0, ['Store', 'text', (v) => (v && v.store_id ? S.storeName(v.store_id) : ''), null, 26]);
      }
      return h.sheetOf.call(h, title, sub, cols, data, tot);
    };
    return orig.call(this, X, wb, rows, f, h2);
  };
  // Check-ins card: keep check-ins at two different stores of one account on the same day as two rows
  const wrapRpc = () => {
    const sb = window.TCApp && window.TCApp.sb;
    if (!sb) return false;
    if (sb.__stx) return true;
    const rpc = sb.rpc.bind(sb);
    sb.rpc = (fn, args, ...more) => {
      const q = rpc(fn, args, ...more);
      if (fn !== 'checkin_report') return q;
      return q.then((res) => (res && Array.isArray(res.data)
        ? {...res, data: res.data.map((r) => (r && r.store_name && r.kind !== 'edu' ? {...r, kind: `${r.kind}#${r.store_name}`} : r))} : res));
    };
    sb.__stx = true;
    return true;
  };
  if (!wrapRpc()) { const t = setInterval(() => { if (wrapRpc()) clearInterval(t); }, 300); }
})();
