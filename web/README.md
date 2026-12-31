# Myserly web

React + Vite app for the API in [`api/`](../api/README.md). Decisions are in [docs/ADR.md](../docs/ADR.md).

## Run it

Start the API first (see its README). Then, in `web/`:

```bash
npm install
```
```bash
npm run dev
```

Open http://localhost:5173 and create an account with any email. That form exists only in local development. To try an invite, open its link in a private window and create an account with the invited address. The Google and Apple buttons need their keys in the API.

`npm test` runs the unit tests, `npm run check` checks types and `npm run build` makes the site in `dist/`. After changing `docs/openapi.yaml`, run `npm run api` to update the types.

## Settings

`.env.example` lists them. Online, the API serves the app from its own address, so nothing needs setting. How to put it online is in [docs/DEPLOY.md](../docs/DEPLOY.md).

## Where things are

| Path | What |
|---|---|
| `src/api` | The client, its generated types, and data loading |
| `src/lib/money.ts` | Reading and printing amounts. Never uses floats. |
| `src/components/ui` | Buttons, fields, dialogs |
| `src/components`, `src/pages` | The app |
| `src/index.css` | Colours for light and dark |
