// Twincare Sales Dashboard: minimalist help text (15 Dec 2026).
// Long explanations under headings are shortened to one line on screen. The full text is kept, one tap away,
// behind an "i" button (nothing is deleted, so every rule and definition is still there when someone needs it).
// Hand-written summaries for the known paragraphs; anything else that is long falls back to its first sentence.
// Only help text is touched (note/sub/foot style elements), never data, client notes or anything people typed.
(function () {
  'use strict';
  const MIN = 120;                       // shorter text stays as it is
  const SEL = 'p.note, p.sub, div.sub, span.sub, footer.foot, .foot > p, p.ch-foot, p.ch-note, p.cr-info, p.cr-sub, ' +
    'p.pw-foot, div.cs-note, div.sc-s, p.sc-s, p.mp-note, p.cal-foot, p.cp-note, p.ce-note, div.mini, span.mini';
  // [start of the text, one-line summary]. A function gets the full text and returns the summary.
  const SUM = [
    [/^[A-Z][a-z]+ \d{4}: \d+ working days \(SA public holidays excluded\)\. Sales data runs to/, (t) => { const a = t.match(/^([A-Z][a-z]+ \d{4}): (\d+) working days/), d = t.match(/Sales data runs to ([^:]+):/), l = t.match(/(\d+) working days? left/); return `${a[1]}: ${a[2]} working days` + (d ? ` · sales to ${d[1]}` : '') + (l ? ` · ${l[1]} left` : '') + '.'; }],
    [/^Share of \d{4} purchases so far .*by client type/, 'This year’s purchases by client type, against last year. Tap a type to filter.'],
    [/^Target = FY [\d/]+ purchases × \(1 \+ brand growth/, (t) => 'Target vs achieved by brand' + ((t.match(/time gone \(([\d.]+%)\)/) || [])[1] ? ', against time gone (' + t.match(/time gone \(([\d.]+%)\)/)[1] + ').' : '.') + ' Tap a row to focus.'],
    [/^Graded per brand on FY/, 'A, B, C class per brand from last year’s purchases (CFM thresholds).'],
    [/^Core focus = 20 biggest declining/, 'Core focus = top 20 declining doors · Watch = next 20 · Zero = big doors with no purchases.'],
    [/^Full-year forecast as a share of each brand/, 'Full-year forecast against each brand’s target. Dashed line = 100%.'],
    [/^Source: Evolution BIC Twincare Sales Extract/, (t) => 'Sales extract' + ((t.match(/data to ([^;]+);/) || [])[1] ? ' to ' + t.match(/data to ([^;]+);/)[1] : '') + ' · excl. VAT, net of credits.'],
    [/^Clients are head accounts\./, 'Clients are head accounts; one rep per brand line, otherwise “No rep”.'],
    [/^Target = the manual target where one is set, otherwise last year/, 'Target = manual target, or last year’s month plus growth. Daily needed uses working days left.'],
    [/^Visit dates planned for /, 'Visits planned this month. ↻ = rescheduled. Full month on Call cycle.'],
    [/^Purchased = net purchases above zero in the month/, 'Clients who bought this month, against their goal and last year’s month. Tap a client to open.'],
    [/^Choose a rep above to see their full scorecard/, 'Choose a rep to see their scorecard.'],
    [/^Type each client’s .* turnover goal/, 'Type each client’s goal and plan, then Save once. Suggested spreads the month’s target.'],
    [/^Showing (\d+) of (\d+) clients, biggest last-year buyers first/, (t) => { const m = t.match(/^Showing (\d+) of (\d+) clients/), g = t.match(/(R [\d.,]+[mk]?) of the target is not in the suggestions/); return `Showing ${m[1]} of ${m[2]} clients, biggest first.` + (g ? ` ${g[1]} of the target isn’t in the suggestions.` : '') + ' 📅 books a visit · ↻ moves it.'; }],
    [/^The month’s planned visits by working day\./, (t) => { const m = t.match(/(\d+) working days in ([A-Za-z]+ \d{4})/); return (m ? `${m[1]} working days in ${m[2]}. ` : '') + 'Tap a visit to tick it, ↻ to move it.'; }],
    [/^From the call reports on visits\. Due =/, 'Call reports for visits due so far. Tap a visit to open its report.'],
    [/^Salons that aren’t customers yet\. Book visits with 📅/, 'Prospects: book, report and follow up like any client.'],
    [/^Salons that aren’t customers yet on your brands, added by you or by the reps/, 'Prospects on your brands. 📅 Book adds the visit to your call cycle.'],
    [/^Clients with a goal, plan or call follow-up for /, (t) => { const m = t.match(/so (\d+%) of each goal is expected by now/); return 'Clients with a goal, plan or follow-up this month' + (m ? `, ${m[1]} expected by now.` : '.'); }],
    [/^All prospect accounts on your brands/, 'All prospects on your brands. Tap one to open it; tick to reassign or delete.'],
    [/^Plan the doors that matter most for each brand/, 'Your top, declining and zero-purchase doors. Visits you book here are yours only.'],
    [/^Every visit .+ booked this month, including doors outside/, 'All your visits this month. ↻ moves a date (reason needed).'],
    [/^What was done on a day, by brand or by user/, 'One day’s visits, calls, orders and sales, by brand or by person.'],
    [/^Click a name for that person’s day\. Calls needed/, 'Tap a name to see that person’s day.'],
    [/^Annual, sick or unpaid leave\./, 'Book leave: move visits first, then your manager approves.'],
    [/^Curbside management scores from managers’ days/, 'Curbside scores from managers’ days with reps (1–5).'],
    [/^Every salon on your brands as the starting point, then whether a visit is booked/, 'Which salons have a visit booked in the period, and which were missed.'],
    [/^Each visit is checked in from the phone at the salon/, 'Check-ins at the salon. Too far, no location or no check-in are flagged.'],
    [/^Monthly targets by brand and by rep within each brand/, 'Monthly targets by brand and rep, against actuals and planned goals.'],
    [/^A manual target typed here is the true target for /, 'Type a target to override the calculated one, then Save targets.'],
    [/^Per rep code within each brand\. Planned =/, 'Rep targets against actuals and planned client goals.'],
    [/^Every client line for the brands you manage\. Change a rep/, 'Change or share a rep on any client line, then Save changes.'],
    [/^No rep: more than one rep code in Evolution/, 'No rep = more than one rep code. Shared = each rep gets their own sales.'],
    [/^One Excel workbook, one table per sheet, ready to copy into PowerPoint/, 'Weekly report: targets, calls and education, ready for PowerPoint.'],
    [/^Choose the brand, rep, planning month and dates, then download\./, 'Choose brand, rep, month and dates, then download.'],
    [/^Exports are not switched on yet\./, 'Exports switch on once the extract is published again.'],
    [/^Not available yet\. The product figures are added/, 'Available once the extract is published again.'],
    [/^Sent at 6pm on working days/, 'Daily activity email at 6pm on working days.'],
    [/^The Top 15 list used on every client dashboard/, 'Upload a new Top 15 list to replace the current one.'],
    [/^Upload the stores of a multi-store account/, 'Upload stores for multi-store accounts, with their reps.'],
    [/^Regular SA public holidays are built in/, 'SA public holidays are built in. Tap a day to add a once-off holiday.'],
    [/^1\. Open the extract folder and download the newest sales extract/, 'Choose the sales extract and CFM cheat sheet, check, then publish.'],
    [/^For a brand whose earlier sales are not in the Evolution extract/, 'Load sales history for a brand not yet in the extract.'],
    [/^Pick the educator and a day, then fill in the booking/, 'Pick an educator and a day, then book.'],
    [/^Bookings waiting for you\./, 'Confirm, move or decline new bookings.'],
    [/^What can be booked with you, per brand/, 'Education types you offer, with their duration.'],
    [/^Education you have booked\./, 'Your education bookings.'],
    [/^It goes straight onto your calendar\. The ticket target/, 'Adds the class to your calendar with its ticket target.'],
    [/^Each month counts its full Rep of the month total/, 'Rep of the month totals across the financial year.'],
    [/^New prospects for your brands\. They go onto the rep’s prospect list only once approved/, 'New prospects waiting for your approval.'],
    [/^Leads you added that are waiting for a brand manager/, 'Your leads waiting for approval.'],
    [/^Copy a rep’s visits for a day onto your call cycle/, 'Join a rep’s day, score each call, send a summary.']
  ];
  const sentence = (t) => { const m = t.match(/^(.{20,140}?[.!?])(\s|$)/); return m ? m[1] : t.slice(0, 100).replace(/\s+\S*$/, '') + '…'; };
  const summarise = (t) => { for (const [re, s] of SUM) if (re.test(t)) return typeof s === 'function' ? s(t) : s; return sentence(t); };

  function tidy(el) {
    if (el.dataset.tidy === '1' || el.closest('.tc-full, .tc-sum, table, dialog form [contenteditable]')) return;
    if (el.querySelector('input, select, textarea, button, table, canvas, svg')) return;
    const t = el.textContent.replace(/\s+/g, ' ').trim();
    if (t.length < MIN) return;
    const s = summarise(t);
    if (!s || s.length >= t.length - 10) return;
    el.dataset.tidy = '1';
    const full = document.createElement('span'); full.className = 'tc-full'; full.hidden = true;
    while (el.firstChild) full.appendChild(el.firstChild);
    const sum = document.createElement('span'); sum.className = 'tc-sum'; sum.textContent = s + ' ';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tc-i'; b.textContent = 'i';
    b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', 'More detail'); b.title = 'More detail';
    b.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); const open = full.hidden; full.hidden = !open; b.setAttribute('aria-expanded', String(open)); el.classList.toggle('tc-open', open); });
    sum.appendChild(b);
    el.append(sum, full);
    el.classList.add('tc-tidy');
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(SEL)) tidy(root);
    root.querySelectorAll && root.querySelectorAll(SEL).forEach(tidy);
  }
  let queued = false; const pend = new Set();
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      if (m.target.nodeType === 1 && m.target.dataset && m.target.dataset.tidy === '1' && !m.target.querySelector(':scope > .tc-sum')) delete m.target.dataset.tidy; // the page rewrote it
      const host = m.target.closest && m.target.closest('.tc-tidy');
      if (host && host.querySelector(':scope > .tc-sum')) {
        // the page added text straight into a shortened paragraph: keep it with the detail
        if (m.target === host) { const full = host.querySelector(':scope > .tc-full'); m.addedNodes.forEach((n) => { if (n.parentNode === host && !(n.classList && (n.classList.contains('tc-sum') || n.classList.contains('tc-full')))) full.appendChild(n); }); }
        continue;
      }
      pend.add(m.target.nodeType === 1 ? m.target : m.target.parentElement);
    }
    if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; const l = [...pend]; pend.clear(); l.forEach(scan); }); }
  });
  const css = document.createElement('style'); css.id = 'tc-tidy-css';
  css.textContent = '.tc-i{display:inline-flex;align-items:center;justify-content:center;width:1.25em;height:1.25em;margin-left:.15rem;padding:0;' +
    'border:1px solid currentColor;border-radius:50%;background:none;color:inherit;font:700 .75em/1 "Century Gothic","Futura","Avenir Next","Questrial",sans-serif;' +
    'font-style:italic;cursor:pointer;vertical-align:.08em;opacity:.7}.tc-i:hover,.tc-i[aria-expanded="true"]{opacity:1}' +
    '.tc-i:focus-visible{outline:2px solid #DA291C;outline-offset:2px}' +
    '@media (pointer:coarse){.tc-i{width:1.6em;height:1.6em;position:relative}.tc-i::after{content:"";position:absolute;inset:-10px}}' +
    '.tc-full[hidden]{display:none!important}.tc-full{display:block;margin-top:.45rem;padding:.55rem .75rem;border-left:3px solid #F9423A;background:rgba(240,238,233,.7);color:#4A4A4A;font-size:.8125rem;line-height:1.55;max-width:60rem}' +
    '.fx-hero .tc-full,.hd .tc-full{background:rgba(255,255,255,.08);color:rgba(255,255,255,.85)}' +
    'footer.foot.tc-tidy .tc-full p{margin:.25rem 0}';
  function boot() {
    document.head.appendChild(css);
    scan(document.body);
    mo.observe(document.body, {childList: true, subtree: true, characterData: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.TCTidy = {scan, summarise};
})();
