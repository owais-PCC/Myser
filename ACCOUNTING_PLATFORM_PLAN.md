# Myser → Accounting Platform — Plan (draft v1)

Status: APPROVED 2026-12-31. Decisions, dates and reasons are kept in [docs/ADR.md](./docs/ADR.md); where the two differ, the ADR wins.

## Decisions made
| Topic | Decision |
|---|---|
| Product | Standalone. Individuals first, then small shops, freelancers, online sellers. |
| ERP / POS integration | Out of scope for now. Revisit only after Myser stands on its own. Keep the API clean enough that it is possible later. |
| Backend | Cloudflare: Workers (API) + D1 (data) + R2 (files). VPS + Postgres is a possible later migration, so keep data access behind a repository layer. |
| Auth | Replace Firebase. Better Auth (D1 adapter) or equivalent; Google + Apple OAuth directly. |
| Web | React + Vite SPA, served by the API's Worker (ADR-026). Decided 2026-12-16, hosting changed 2026-12-31. |
| Markets | Pakistan (PKR, sales tax) and Australia (AUD, GST) first. Tax rates are per-entity data, not hard-coded. |
| Tiers | Both personal and business have a free tier. Paid-tier contents still open. |
| Phones | Flutter, one app for Android and iPhone, Android first ([ADR-029](./docs/ADR.md#adr-029)). |
| App modes | Removed (2026-12-16). No Budget/Tracker modes; a monthly limit and category budgets are optional and can be added any time. |
| Design | Indigo (#4338ca) theme; green only for money in and Groceries. shadcn/ui (on Base UI) for web, Material 3 for Android, one shared token set. |
| Testing | Physical devices over USB only. No emulators, ever. |
| Dev machine | All Android tooling installs on D:, never C: (see Environment). |

## Environment constraints
- Dev PC: i5-4210U (2 cores), 7.9 GB RAM, C: 10 GB free, D: 45 GB free. Android Studio is marginal here.
- Install Android Studio, SDK, Gradle home (`GRADLE_USER_HOME`), and `ANDROID_USER_HOME` on D:. Disable/never create AVDs.
- Heavy Android builds that are too slow locally can go through GitHub Actions.
- Backend and web work run fine on this machine, so they come first.

## Product scope
**Personal mode (already exists, to be redone properly):** expenses and income, budgets, receipt scan, reports, plus net worth, recurring bills, goals, loans/IOUs, safe-to-spend, plain-language insights.

**Small-business mode (same ledger, more screens):** invoices, bills, customers/vendors, receivables/payables with aging, tax rates, payments, simple inventory, bank/wallet reconciliation by statement import, P&L / balance sheet / cash flow / trial balance, roles and audit trail.

**Bridge:** one login, several entities (personal + business).

## Architecture
1. **Ledger core.** Accounts, balanced journal entries, immutable history (void = reversal), period locking. Personal "expense" is a UI shortcut over a real journal entry.
2. **All accounting rules server-side.** Clients never compute balances. This is what prevents Android/iOS/web drift.
3. **One contract.** OpenAPI spec is the source of truth; Dart and TypeScript clients are generated from it.
4. **Shared specs.** One design-system doc, one screen/flow list, both followed by every client.
5. **Online only.** No offline support or sync in the first version ([ADR-014](./docs/ADR.md#adr-014)). Writes carry an idempotency key so a retry never records twice.

### D1 specifics (new to us, so noted explicitly)
- D1 is SQLite, so our existing schema thinking and sql.js knowledge carry over.
- No interactive transactions. Multi-statement writes use `db.batch()` (atomic). Every ledger write is one batch, and a posting is one precomputed unit.
- Enforce balance with a server check plus a DB trigger/constraint as a second line of defense.
- Size cap per database (10 GB): start with one D1 and `entity_id` on every row; use ULIDs so rows can be sharded to per-entity databases later without rewriting keys.
- Per-entity write serialization, if needed later, via Durable Objects.
- Tooling: Hono on Workers, Drizzle ORM with D1, Wrangler migrations, Vitest with Miniflare for tests.
- Free tier is enough for prototyping; confirm limits and paid-plan pricing before launch.

## Phases
| # | Phase | Outcome |
|---|---|---|
| 0 | Cleanup + design | Commit in-flight work. Remove `logcat.txt` and `scratch/`. Fix README links. Write data model, OpenAPI spec, design system, screen list. Freeze the Capacitor app as the beta. |
| 1 | Backend core | Workers + D1 project, auth, entities and roles, ledger tables, posting service, audit log, full tests. **Built 2026-12-31 in [api/](./api/README.md); test version online.** |
| 2 | Web app | React web app for personal mode: dashboard, transactions, budgets, reports, receipts. Responsive, keyboard-friendly, data tables. *Started 2026-12-31 in `web/`: sign-in, overview, transactions, accounts, receipts, budgets, reports, recurring, members. Personal mode is complete; a test version is online, see [docs/DEPLOY.md](./docs/DEPLOY.md).* |
| 3 | Data migration | Import path for existing Firebase beta users into the new ledger. |
| 4 | Phone app (Flutter) | Personal mode to parity with today's app, then receipt scanning and sharing receipts to it. Tested on real phones. *Started 2026-12-31 in `mobile/`: sign-in, overview, transactions, adding expenses and income.* |
| 5 | Business mode | Contacts, invoices, bills, credits, payments, tax, reports, reconciliation. Web first, then Android. On the web everything but reconciliation is built ([ADR-027](./docs/ADR.md#adr-027), [ADR-028](./docs/ADR.md#adr-028)). |
| 6 | Polish and launch | Billing tiers, security review, backups, store listings. The iPhone version is released here. |

## Phase 0 tickets (proposed)
- **P0-1** Commit in-flight work (MYS-0) in the planned split commits.
- **P0-2** Repo hygiene: remove `logcat.txt` and `scratch/`, add them to `.gitignore`, fix README/doc links.
- **P0-3** Tag the current Capacitor app as `capacitor-beta-final`; stop feature work on it.
- **P0-4** Ledger data model doc: accounts, journal entries and lines, entities, members, contacts, documents, recurring rules. **Done, approved 2026-12-31:** [docs/ledger-data-model.md](./docs/ledger-data-model.md).
- **P0-5** OpenAPI v0 for auth, entities, accounts, journal entries, transactions, receipts. **Done, approved 2026-12-31:** [docs/openapi.yaml](./docs/openapi.yaml).
- **P0-6** Design system v0: tokens, components, the screens of personal mode (redesign, not a port).
- ~~**P0-7** Sync spec.~~ Dropped, see [ADR-014](./docs/ADR.md#adr-014).
- **P0-8** Dev environment on D:: Android Studio, SDK, Gradle home; confirm a USB device builds and runs a hello-world Compose app.

## Keeping the D1 → VPS/Postgres exit open
Rules for all backend code so a later move stays cheap:
- All SQL goes through one repository layer. No SQL in route handlers.
- Use a portable subset: ULID text primary keys, integer minor units for money (never floats), ISO-8601 UTC text timestamps, no SQLite-only functions in app code.
- Schema is defined in Drizzle with a dialect-neutral shape where possible; migrations are plain versioned files.
- Ledger atomicity is one "posting" unit (a list of statements), so it maps to `db.batch()` on D1 and a real transaction on Postgres.
- Keep a nightly export of all data to R2 as a dialect-neutral dump (needed for backups anyway, doubles as the migration path).
- Business rules live in TypeScript. Triggers repeat only the ledger's integrity checks ([ADR-013](./docs/ADR.md#adr-013)).

## Open questions
1. What the paid tier includes (limits, business extras, team seats).
2. Product name: keep Myserly or rebrand for the accounting version.
3. Faster PC or cloud machine for Android builds.
4. Receipt scanning: keep the Vercel LLM service or move into the new API.
