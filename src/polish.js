/* Twincare Sales Dashboard: site-wide interaction polish, following Apple's design principles (instant feedback,
   inline validation, undo instead of "Are you sure?", a frosted tab bar that stays put).
   1. Press feedback: buttons, tabs, chips and toggles press in the moment they are touched (not on release).
   2. Money boxes (targets and goals: input.tin, #cg): checked as you type with the same rule the save uses (spaces, R
      and commas are ignored; a number of 0 or more, or empty). A small bubble says what's wrong, or shows the amount as
      rands ("= R 25 000") so missing or extra zeros are easy to spot.
   3. Deleting a note or removing a visit happens straight away with an "Undo" bar for 8 seconds instead of a pop-up
      question (database function undo_delete restores it). Removing a user and removing brand history keep their
      confirmation, because those are the genuinely destructive actions.
   4. The tab bar sticks to the top as you scroll, as a translucent layer with a soft edge shadow once content is under
      it. The Clients page save button and its status text sit at the top of the client list and scroll with the page;
      the "Set all clients listed below to…" bulk bar is hidden (client types are set one client at a time).
   5. Keeps one shared window.TCSplit: split client types (splittype.js) and main & colour accounts (acctsplit.js) both
      publish it, and acctsplit (loaded later) replaced the first, hiding the Salon/Distribution & Online % box.
   All of it respects the device's reduce-motion, reduce-transparency and more-contrast settings. Uses window.TCApp. */
(() => {
  'use strict';
  const A = () => window.TCApp;

  // ---------- 1. press feedback ----------
  document.addEventListener('touchstart', () => {}, {passive: true}); // lets :active show on press in iOS Safari

  // ---------- 2. inline checks for money boxes ----------
  const MONEY = 'input.tin, #cg';
  const amountOf = (v) => {
    const raw = String(v == null ? '' : v).replace(/[\sR,]/gi, '');
    if (!raw) return {ok: true, n: null};
    const n = Number(raw);
    return {ok: isFinite(n) && n >= 0, n};
  };
  let tip = null;
  function showTip(el, text, err) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'tc-tip'; tip.setAttribute('role', 'status'); document.body.appendChild(tip); }
    tip.textContent = text;
    tip.classList.toggle('err', !!err);
    const r = el.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - 220, r.left)) + 'px';
    tip.style.top = (r.bottom + 6) + 'px';
    tip.hidden = false;
  }
  const hideTip = () => { if (tip) tip.hidden = true; };
  function check(el) {
    const {ok, n} = amountOf(el.value);
    el.classList.toggle('vbad', !ok);
    el.setAttribute('aria-invalid', ok ? 'false' : 'true');
    const rand = A() && A().rand;
    if (!ok) showTip(el, 'Numbers only, e.g. 25000 or R 25 000', true);
    else if (n != null && n >= 1000 && rand) showTip(el, '= ' + rand(n));
    else hideTip();
  }
  document.addEventListener('input', (e) => { const el = e.target; if (el && el.matches && el.matches(MONEY)) check(el); }, true);
  document.addEventListener('focusin', (e) => { const el = e.target; if (el && el.matches && el.matches(MONEY) && el.value) check(el); }, true);
  document.addEventListener('focusout', (e) => { const el = e.target; if (el && el.matches && el.matches(MONEY)) hideTip(); }, true);
  window.addEventListener('scroll', hideTip, {passive: true, capture: true});

  // ---------- 3. undo instead of "Are you sure?" ----------
  let toastEl = null, toastTimer = 0;
  function toast(text, action, onAction, ms) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'tc-toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    clearTimeout(toastTimer);
    toastEl.innerHTML = '';
    const span = document.createElement('span'); span.textContent = text; toastEl.appendChild(span);
    if (action) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tc-toast-act'; b.textContent = action;
      b.onclick = () => { b.disabled = true; onAction(); };
      toastEl.appendChild(b);
    }
    toastEl.classList.remove('out'); toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.classList.add('out'); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 220); }, ms || 8000);
  }
  const UNDOABLE = [
    {re: /^Delete this note\?/, tbl: 'client_notes', done: 'Note deleted'},
    {re: /^Remove the visit on /, tbl: 'client_visits', done: 'Visit removed'}
  ];
  const nativeConfirm = window.confirm.bind(window);
  window.confirm = function (message) {
    const u = UNDOABLE.find((x) => x.re.test(String(message)));
    if (!u) return nativeConfirm(message);
    const t0 = Date.now();
    setTimeout(() => toast(u.done + '.', 'Undo', () => undo(u, t0)), 350);
    return true;
  };
  async function undo(u, t0) {
    const app = A();
    const {data, error} = await app.sb.rpc('undo_delete', {p_tbl: u.tbl, p_within_ms: Date.now() - t0 + 5000});
    if (error) { toast('Could not undo: ' + error.message, null, null, 5000); return; }
    try {
      if (u.tbl === 'client_visits' && window.TCVisits && window.TCVisits.load && data && data.month) await window.TCVisits.load(data.month);
      if (u.tbl === 'client_notes') app.S.cdata = null;
      await app.render();
    } catch (e) { /* the restore itself worked; a reload shows it */ }
    toast('Restored.', null, null, 2500);
  }

  // ---------- 4. frosted tab bar with a scroll-edge shadow ----------
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const nav = document.querySelector('nav.tabs');
      if (nav) nav.classList.toggle('edge', nav.getBoundingClientRect().top <= 0 && window.scrollY > 0);
    });
  }, {passive: true});

  // ---------- 5. one shared window.TCSplit ----------
  // polish.js loads after splittype.js and before acctsplit.js; once every script has run, both sets of functions are
  // put on the one object (their names don't overlap), so the % box, the client-type pie and the colour split all work.
  const splitApi = window.TCSplit;
  const mergeSplit = () => { const cur = window.TCSplit; if (splitApi && cur && cur !== splitApi) window.TCSplit = Object.assign(splitApi, cur); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mergeSplit); else mergeSplit();

  const css = document.createElement('style');
  css.textContent = [
    // 1. press feedback (the existing .btn already presses in)
    'nav.tabs button,.hd button,.chips button,.lf-t,.lnk,.vadd,.tc-toast-act{transition:transform 100ms ease-out}',
    'nav.tabs button:active,.hd button:active,.chips button:active,.lf-t:active,.vadd:active,.tc-toast-act:active{transform:scale(.96)}',
    '.lnk:active{opacity:.6}table.t tr.click:active td{background:#ffe9e7}',
    // 2. inline checks
    'input.tin.vbad,#cg.vbad{border-color:var(--red);background:#fff3f2;box-shadow:0 0 0 3px rgba(249,66,58,.15)}',
    '.tc-tip{position:fixed;z-index:1000;max-width:210px;font-size:.72rem;font-variant-numeric:tabular-nums;background:#111;color:#fff;border-radius:8px;padding:.3rem .55rem;pointer-events:none;box-shadow:0 6px 16px rgba(0,0,0,.18)}',
    '.tc-tip.err{background:var(--red)}',
    // 3. undo bar: a translucent floating layer, enters and leaves along the same path
    '.tc-toast{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:1001;display:flex;align-items:center;gap:1rem;' +
      'max-width:min(92vw,30rem);padding:.55rem .55rem .55rem 1rem;border-radius:14px;color:#fff;font-size:.85rem;background:rgba(17,17,17,.82);' +
      '-webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);box-shadow:0 12px 32px rgba(0,0,0,.28);animation:tc-toast-in .28s cubic-bezier(.2,.8,.2,1) both}',
    '.tc-toast.out{animation:tc-toast-out .2s cubic-bezier(.8,.2,.8,.2) both}',
    '.tc-toast-act{background:none;border:0;color:#ff8a84;font:inherit;font-weight:700;padding:.35rem .6rem;border-radius:8px;cursor:pointer;min-height:36px}',
    '.tc-toast-act:hover{background:rgba(255,255,255,.08)}',
    '@keyframes tc-toast-in{from{opacity:0;transform:translate(-50%,10px)}to{opacity:1;transform:translate(-50%,0)}}',
    '@keyframes tc-toast-out{from{opacity:1;transform:translate(-50%,0)}to{opacity:0;transform:translate(-50%,10px)}}',
    // 4. frosted sticky tab bar; Clients-page save bar in place at the top of the list (not sticky or floating)
    'nav.tabs{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.8);-webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);transition:box-shadow .2s ease}',
    'nav.tabs.edge{box-shadow:0 10px 18px -14px rgba(0,0,0,.45)}',
    '.ct-bar{position:static;background:none;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:none}',
    '.ct-bar .msg{margin:0;font-size:.8rem}',
    '.ct-bulk{display:none!important}',
    // device settings
    '@media (prefers-reduced-motion:reduce){nav.tabs button:active,.hd button:active,.chips button:active,.lf-t:active,.vadd:active,.tc-toast-act:active,.btn:active{transform:none!important}.tc-toast,.tc-toast.out{animation:none!important}}',
    '@media (prefers-reduced-transparency:reduce){nav.tabs{background:#fff;-webkit-backdrop-filter:none;backdrop-filter:none}.tc-toast{background:#111;-webkit-backdrop-filter:none;backdrop-filter:none}.ct-bar{background:#fff!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}}',
    '@media (prefers-contrast:more){nav.tabs{background:#fff;backdrop-filter:none;border-bottom:1px solid #000}.tc-toast{background:#000;border:1px solid #fff}}'
  ].join('');
  document.head.appendChild(css);
})();
