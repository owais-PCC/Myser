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
| `src/ledger/amounts.ts` | Amounts of invoice lines. The web app uses this file too. |
| `src/db/client.ts` | Atomic batches (`commit`) and safe retries (`once`) |
| `src/db/schema.ts` | Tables. After a change run `npm run db:generate` |
| `migrations/0001_guards.sql`, `0005_document_guards.sql`, `0007_credit_guards.sql` | Triggers that protect the ledger, invoices, credits and payments |

If a migration ever rebuilds `journal_entries`, `journal_lines`, `audit_log`, `documents`, `document_lines` or `allocations`, SQLite drops their triggers. Create them again in the same migration.

## Put it online

See [docs/DEPLOY.md](../docs/DEPLOY.md).
