# Twincare Sales Dashboard

Static web app (plain JavaScript, no build step) on Supabase project `Sales-Dashboard`, hosted on Vercel project `twincare-sales-dashboard` (root directory `src`).

- `src/` holds the live site. It was imported from the Vercel production deployment on 14 Dec 2026 and every file was checked against Vercel's file hashes.
- `src/vercel.json` (security headers) is not in this repo yet: it isn't served publicly, so the import couldn't fetch it. Deployments made from here reuse the copy already on Vercel.
- `src/battlecards.js` adds the **Battlecards** tab (hidden for now: not loaded by `src/index.html` since 14 Dec 2026; add the jsDelivr script tag back to switch it on) (competitive intelligence on the `ci_` tables). The live page loads it from jsDelivr, pinned to a commit with an integrity hash (see the last script tag in `src/index.html`). After changing it: commit, then update the commit and the sha384 hash in that tag before deploying.
- Previous production deployment before Battlecards: `dpl_AXjWuaLcyzY3KHHr1XJ9ATXYukw2` (can be restored in Vercel if needed).

Make changes here first, then deploy, so the live site and this repo stay the same.
- `src/prospectwin.js` adds **How to win this salon** to the prospect page (facts only: `ci_arenas`, `ci_brand_arenas`, `ci_prospect_current`). Loaded from jsDelivr like Battlecards: after changing it, commit, then update the commit and sha384 hash in its script tag in `src/index.html` before deploying.
- `src/prospectcall.js` turns the call report on a **prospect visit** into one screen: check in, details, stage, photos, call notes, follow-ups and history (15 Dec 2026). It and `src/prospectplus.js` (which it uses for the stage and photo cards) are loaded from jsDelivr like `prospectwin.js`: after changing either, commit, then update the commit and sha384 hash in its script tag in `src/index.html` before deploying.
- Deploying with the Vercel API `files` list: give paths relative to `src` (e.g. `app.js`, not `src/app.js`), because the project's root directory is already `src`; `src/...` paths end up under `src/src/` and the site returns 404 (happened for one minute on 15 Dec 2026, rolled back at once). Check with list_deployment_files that paths read `src/<file>` before promoting.
