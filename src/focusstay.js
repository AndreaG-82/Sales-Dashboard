/* Twincare Sales Dashboard: keep Focus doors open after a call report.
   Before: saving a call report (Save, Quick tick, Untick or Book next appointment) on a Focus doors visit asked the app
   to redraw (TCApp.render). The app only knows its built-in tabs, so it switched to the main Dashboard.
   Now, while Focus doors is on screen, that redraw refreshes Focus doors in place instead (fresh visits, goals and notes;
   same place on the page). Every other tab redraws exactly as before. Loaded after app.js and focus.js. */
(() => {
  'use strict';
  function hook() {
    const T = window.TCApp;
    if (!T || typeof T.render !== 'function' || T.render._fdStay) return !!(T && T.render && T.render._fdStay);
    const orig = T.render;
    const wrapped = function () {
      const S = T.S, btn = document.querySelector('nav.tabs [data-ftab="focus"]');
      if (S && S.tab === 'focus' && !S.client && btn && typeof btn.onclick === 'function' && document.getElementById('fd-root')) {
        return btn.onclick(); // Focus doors' own refresh: reloads its visits and plans, keeps the scroll position
      }
      return orig.apply(this, arguments);
    };
    wrapped._fdStay = true;
    T.render = wrapped;
    return true;
  }
  if (!hook()) document.addEventListener('DOMContentLoaded', hook);
})();
