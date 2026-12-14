/* Twincare Sales Dashboard: landing page after sign-in.
   - Reps land on the 🏆 Challenge tab (challenge.js, window.TCChallenge.open) once per sign-in, instead of the Dashboard.
   - Only when the app is still on its default page (Dashboard) and no link from an email (a ?query in the address) is
     being opened, so a rep who has already tapped another tab is never pulled away. Signing out and in again lands again.
   - Other roles keep their usual landing page. Uses window.TCApp, TCChallenge. */
(() => {
  'use strict';
  const A = () => window.TCApp;
  let landed = ''; // the rep (email) already sent to the Challenge in this sign-in
  const fromLink = (() => { try { return !!location.search && location.search !== '?'; } catch (e) { return false; } })();
  function check() {
    const S = A() && A().S, me = S && S.me;
    if (!me) { landed = ''; return; } // signed out: the next sign-in lands again
    if (landed === me.email) return;
    if (me.role !== 'rep') { landed = me.email; return; }
    if (!S.loaded) return; // the app draws its pages after the data has loaded
    const nav = document.querySelector('#app nav.tabs'), main = document.getElementById('main');
    if (!nav || !main || !nav.querySelector('[data-ctab]') || !window.TCChallenge) return; // not drawn yet
    landed = me.email;
    if (fromLink || S.client || (S.tab && S.tab !== 'dash')) return; // opening something else: leave it
    window.TCChallenge.open();
  }
  let tick;
  new MutationObserver(() => { if (!tick) tick = setTimeout(() => { tick = null; check(); }, 80); }).observe(document.body, {childList: true, subtree: true});
})();
