# Myser API

Cloudflare Worker (Hono) with D1 for data and R2 for files. The contract is [docs/openapi.yaml](../docs/openapi.yaml), the design is [docs/ledger-data-model.md](../docs/ledger-data-model.md) and the decisions are in [docs/ADR.md](../docs/ADR.md).

## Run it

```bash
npm install
```
```bash
cp .dev.vars.example .dev.vars
```
Fill in `BETTER_AUTH_SECRET`, plus the Google keys if you want to sign in. Then:
```bash
npm run db:local
```
```bash
npm run dev
```

`npm test` runs the real app on local D1 and R2 and needs no setup. It checks every response against the contract. `npm run check` checks types.

## Where things are

| Folder | What |
|---|---|
| `src/routes` | Reads and validates requests, checks roles. No SQL. |
| `src/repo` | All queries, and the rules for each kind of record |
| `src/ledger/posting.ts` | The only code that writes journal entries |
| `src/db/client.ts` | Atomic batches (`commit`) and safe retries (`once`) |
| `src/db/schema.ts` | Tables. After a change run `npm run db:generate` |
| `migrations/0001_guards.sql` | Triggers that protect the ledger |

If a migration ever rebuilds `journal_entries`, `journal_lines` or `audit_log`, SQLite drops their triggers. Create them again in the same migration.

## First deploy

1. `npx wrangler d1 create myser` and put the id in `wrangler.jsonc`.
2. `npx wrangler r2 bucket create myser-files`.
3. Set `API_ORIGIN` and `WEB_ORIGIN` in `wrangler.jsonc`. Both should be subdomains of the same domain, or browsers will not send the sign-in cookie.
4. `npx wrangler secret put BETTER_AUTH_SECRET`, and the same for each Google and Apple key.
5. In the Google and Apple consoles, allow the redirect URLs `<API_ORIGIN>/auth/callback/google` and `<API_ORIGIN>/auth/callback/apple`.
6. `npx wrangler d1 migrations apply DB --remote`, then `npm run deploy`.
