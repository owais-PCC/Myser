# The Myserly website

The pages everyone can see: the front page, the plans, and the course under `/learn/`. `node build.mjs` adds them to the built web app in `web/dist`, where the app itself becomes `app.html` (ADR-043). `api/scripts/deploy.mjs` runs all of it.

- `build.mjs`: the text and the pages. Plans and prices come from `api/src/ledger/plans.ts`.
- `style.css`, `site.js`: how they look and move.
- `shots/`: pictures without numbers, from `CLEAN=1 OUT=<folder> node shoot.cjs` in `course/`.
- `check.cjs`: opens the finished site in a browser. Start it first with `npx wrangler dev --env test --local` in `api/`.

`SITE_ORIGIN` is the address of the website. Search engines are only allowed in with `SITE_PUBLIC=yes`.
