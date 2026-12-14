# Twincare Sales Dashboard

Static web app (plain JavaScript, no build step) on Supabase project `Sales-Dashboard`, hosted on Vercel project `twincare-sales-dashboard` (root directory `src`).

- `src/` holds the live site. It was imported from the Vercel production deployment on 14 Dec 2026 and every file was checked against Vercel's file hashes.
- `src/vercel.json` (security headers) is not in this repo yet: it isn't served publicly, so the import couldn't fetch it. Deployments made from here reuse the copy already on Vercel.
- `src/battlecards.js` adds the **Battlecards** tab (competitive intelligence on the `ci_` tables).

Make changes here first, then deploy, so the live site and this repo stay the same.
