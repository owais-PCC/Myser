# Architectural Decision Record (ADR)

What we decided, when, and why. Newest decisions are at the bottom.

**How to use it**
- Add an entry in the same change that makes or acts on the decision.
- Don't rewrite an accepted entry. Add a new one and mark the old one `Superseded by ADR-NNN`.
- Statuses: `Proposed` (needs the owner's yes), `Accepted`, `Superseded`.
- ADR-002 to ADR-009 were copied from ACCOUNTING_PLATFORM_PLAN.md on 2026-12-31. Their dates are when the decision was first written there. Where the plan gave no reason, the entry says so.

| ADR | Decision | Date | Status |
|---|---|---|---|
| [001](#adr-001) | Keep this record | 2026-12-31 | Accepted |
| [002](#adr-002) | Standalone product, Pakistan and Australia first | 2026-12-16 | Accepted |
| [003](#adr-003) | Cloudflare Workers, D1 and R2 | 2026-12-16 | Accepted |
| [004](#adr-004) | Replace Firebase Auth | 2026-12-16 | Accepted |
| [005](#adr-005) | React + Vite web app | 2026-12-16 | Accepted |
| [006](#adr-006) | Native Kotlin Android, iOS later, freeze the Capacitor app | 2026-12-16 | Replaced by [029](#adr-029) |
| [007](#adr-007) | No Budget/Tracker modes | 2026-12-16 | Accepted |
| [008](#adr-008) | Accounting rules on the server, one OpenAPI contract | 2026-12-16 | Accepted |
| [009](#adr-009) | Visual design base | 2026-12-31 | Accepted, colours replaced by [031](#adr-031) and [033](#adr-033) |
| [010](#adr-010) | One double-entry ledger; categories are accounts | 2026-12-31 | Accepted |
| [011](#adr-011) | Posted entries never change | 2026-12-31 | Accepted |
| [012](#adr-012) | Calculate balances; no closing entries | 2026-12-31 | Accepted |
| [013](#adr-013) | Database triggers as a second guard | 2026-12-31 | Accepted |
| [014](#adr-014) | No offline support or sync in the first version | 2026-12-31 | Accepted |
| [015](#adr-015) | API conventions | 2026-12-31 | Accepted |
| [016](#adr-016) | Receipts upload through the API | 2026-12-31 | Accepted |
| [017](#adr-017) | Keep the amounts typed when paying from a foreign wallet | 2026-12-31 | Accepted |
| [018](#adr-018) | Balance corrections are not income or spending | 2026-12-31 | Accepted |
| [019](#adr-019) | Backend layout and tests | 2026-12-31 | Accepted |
| [020](#adr-020) | How the web app is built | 2026-12-31 | Accepted |
| [021](#adr-021) | Email sign-in only on localhost | 2026-12-31 | Accepted |
| [022](#adr-022) | How budgets work | 2026-12-31 | Accepted |
| [023](#adr-023) | Personal reports and exports | 2026-12-31 | Accepted |
| [024](#adr-024) | How recurring entries work | 2026-12-31 | Accepted |
| [025](#adr-025) | How people are invited | 2026-12-31 | Accepted, emails added by [050](#adr-050) |
| [026](#adr-026) | One Worker serves the web app and the API | 2026-12-31 | Accepted |
| [027](#adr-027) | How invoices, bills and payments work | 2026-12-31 | Accepted |
| [028](#adr-028) | How credit notes and vendor credits work | 2026-12-31 | Accepted |
| [029](#adr-029) | Flutter for Android and iPhone | 2026-12-31 | Accepted |
| [030](#adr-030) | How the phone app looks and moves | 2026-12-31 | Accepted |
| [031](#adr-031) | The phone app is forest and mint, and its light keeps its colour | 2027-01-01 | Accepted |
| [032](#adr-032) | Receipts are read, and invoices made, on the phone | 2027-01-01 | Accepted |
| [033](#adr-033) | The website looks like the phone app | 2027-01-01 | Accepted |
| [034](#adr-034) | One menu to add anything, and categories that are tax-deductible | 2027-01-01 | Accepted |
| [035](#adr-035) | What is cancelled stays in the books | 2027-01-01 | Accepted |
| [036](#adr-036) | How estimates work | 2027-01-01 | Accepted |
| [037](#adr-037) | How bank statement import works | 2027-01-01 | Accepted |
| [038](#adr-038) | Excel is read by the server, PDFs by the device | 2027-01-01 | Accepted |
| [039](#adr-039) | A balance check is kept only when it agrees | 2027-01-01 | Accepted |
| [040](#adr-040) | Dropdowns and calendars of our own on the website | 2027-01-01 | Accepted |
| [041](#adr-041) | The course is a static folder made from this repository | 2027-01-01 | Accepted, its address replaced by [043](#adr-043) |
| [042](#adr-042) | Free month, three plans, payments confirmed by hand, super users | 2027-01-01 | Accepted, the free month changed by [048](#adr-048) |
| [043](#adr-043) | Website, course and web app at one address, from one Worker | 2027-01-01 | Accepted |
| [044](#adr-044) | Card payments with Stripe, renewing by themselves | 2027-01-01 | Accepted |
| [045](#adr-045) | The real version at myserly.tezztechgroup.com, and the app for Google Play | 2027-01-02 | Accepted |
| [046](#adr-046) | The ring as Myserly's sign, and Google's own button | 2027-01-02 | Accepted |
| [047](#adr-047) | Shared receipts wait on the phone, and the account is always in sight | 2027-01-02 | Accepted |
| [048](#adr-048) | A plan is chosen for the free month, then a guided setup | 2027-01-02 | Accepted |
| [049](#adr-049) | Members who see only their own entries, and private expenses | 2027-01-02 | Accepted |
| [050](#adr-050) | Emails go through the Tezz Messaging Hub | 2027-01-02 | Accepted |
| [051](#adr-051) | The phone app also runs in the browser, as an app for the home screen | 2027-01-02 | Accepted |
| [052](#adr-052) | New books ask one question, and the rest waits | 2027-01-02 | Accepted |

---

<a id="adr-001"></a>
## ADR-001: Keep this record
2026-12-31 · Accepted

**Decision.** Every architectural decision is saved in this file.
**Why.** So we know what we decided, when, and why.

<a id="adr-002"></a>
## ADR-002: Standalone product, Pakistan and Australia first
2026-12-16 · Accepted

**Decision.** Myser is a standalone accounting app: individuals first, then small shops, freelancers and online sellers. No ERP or POS integration for now. First markets are Pakistan (PKR, sales tax) and Australia (AUD, GST). Tax rates are data owned by each entity, not code.
**Why.** Integration is worth revisiting only once Myser stands on its own. The reason for these two markets was not recorded.
**Consequences.** The API stays clean enough to integrate with later.

<a id="adr-003"></a>
## ADR-003: Cloudflare Workers, D1 and R2
2026-12-16 · Accepted

**Decision.** Workers for the API, D1 for data, R2 for files, using Hono and Drizzle.
**Why.** D1 is SQLite, which we already know from the beta, and the free tier is enough for prototyping.
**Consequences.** D1 has no interactive transactions, so each ledger write is one atomic `db.batch()`. A database is capped at 10 GB, so every row carries `entity_id`. All SQL sits behind one repository layer, which keeps a later move to a VPS with Postgres cheap.

<a id="adr-004"></a>
## ADR-004: Replace Firebase Auth
2026-12-16 · Accepted

**Decision.** Better Auth (or equivalent) on D1, with Google and Apple sign-in directly.
**Why.** Not recorded in the plan.
**Open.** The beta also has email and password users. Whether to keep that method is undecided; it would need an email sending service.

<a id="adr-005"></a>
## ADR-005: React + Vite web app
2026-12-16 · Accepted

**Decision.** A React and Vite single-page app on Cloudflare Pages. (The hosting part is replaced by [ADR-026](#adr-026).)
**Why.** Not recorded in the plan.

<a id="adr-006"></a>
## ADR-006: Native Kotlin Android, iOS later, freeze the Capacitor app
2026-12-16 · Replaced by [ADR-029](#adr-029) on 2026-12-31, except that the Capacitor app stays frozen and testing is on real phones

**Decision.** Android is Kotlin with Jetpack Compose. iOS starts after the API and Android have proved the contract. The Capacitor app is frozen as the beta (tag `capacitor-beta-final`). Testing is on physical devices over USB, never emulators.
**Why.** iOS waits so the contract is proven first. Emulators are out because the development PC has 2 cores and under 8 GB of memory. The reason for going native was not recorded.
**Consequences.** Backend and web are built first, since they run well on that PC.

<a id="adr-007"></a>
## ADR-007: No Budget/Tracker modes
2026-12-16 · Accepted

**Decision.** One app with no modes. A monthly limit and category budgets are optional and can be added at any time.
**Why.** Not recorded beyond budgets being optional, which makes the modes unnecessary.

<a id="adr-008"></a>
## ADR-008: Accounting rules on the server, one OpenAPI contract
2026-12-16 · Accepted

**Decision.** Clients never compute balances. The OpenAPI spec is the source of truth, and the TypeScript, Kotlin and Swift clients are generated from it.
**Why.** It prevents Android, iOS and web from drifting apart.

<a id="adr-009"></a>
## ADR-009: Visual design base
2026-12-31 · Accepted, colours replaced by [ADR-031](#adr-031) and [ADR-033](#adr-033)

**Decision.** Indigo (#4338ca) theme, with green only for money in and Groceries. shadcn/ui on Base UI for web, Material 3 for Android, one shared set of design tokens.
**Why.** Not recorded in the plan.

<a id="adr-010"></a>
## ADR-010: One double-entry ledger; categories are accounts
2026-12-31 · Accepted

**Decision.** Personal and business mode share one ledger. A category is an income or expense account. Each line has one signed amount, debit positive and credit negative, in integer minor units.
**Why.** Splits, budgets and profit and loss need no special cases, and checking or totalling an entry is a plain sum.
**Consequences.** The API hides debits and credits from personal users and shows amounts with their everyday sign.

<a id="adr-011"></a>
## ADR-011: Posted entries never change
2026-12-31 · Accepted

**Decision.** Editing an amount, date or account posts a reversal and a replacement. Deleting posts a reversal. One lock date per entity closes the books.
**Why.** Full history and no silent changes to the books.
**Consequences.** One edit leaves three entries; lists show only the latest. A single month in the middle can't be reopened on its own.

<a id="adr-012"></a>
## ADR-012: Calculate balances; no closing entries
2026-12-31 · Accepted

**Decision.** Balances are summed from journal lines. Retained earnings is calculated in reports instead of being posted at year end.
**Why.** A stored balance can drift, and a yearly job can fail or be forgotten.
**Consequences.** Very large entities may need monthly rollups later.

<a id="adr-013"></a>
## ADR-013: Database triggers as a second guard
2026-12-31 · Accepted

**Decision.** Triggers enforce balanced entries, immutability, exact reversals and the lock date. This widens the plan, which allowed only the balance check.
**Why.** They protect the books from a bug in the posting code.
**Consequences.** The triggers must be rewritten for a move to Postgres. The posting service still checks everything first and returns readable errors.

<a id="adr-014"></a>
## ADR-014: No offline support or sync in the first version
2026-12-31 · Accepted

**Decision.** All clients are online only. No local database, operation queue, change feed or conflict rules. We come back to it only if it's ever needed. This replaces the plan's offline section and drops ticket P0-7.
**Why.** Offline sync is far more work than it sounds. The owner has built it several times and does not recommend spending time on it up front.
**Consequences.**
- Every screen needs a connection. If a save fails, the app keeps the form filled in and offers a retry.
- Idempotency keys stay, because a retry on a poor connection must not record an expense twice.
- The server creates all ids.
- If two people change the same transaction, the second gets an error and reloads. For simple settings, the last save wins.

<a id="adr-015"></a>
## ADR-015: API conventions
2026-12-31 · Accepted

**Decision.**
- The contract is [openapi.yaml](./openapi.yaml), written by hand in OpenAPI 3.0.3. The server is tested against it.
- Personal screens use `/transactions` and `/transfers`. `/journal-entries` exposes the raw ledger for business users. All three write to the same ledger.
- Correcting a transaction is `POST .../replace` and returns a new id. The old id still works and points to its replacement.
- Creating or replacing anything in the books requires an `Idempotency-Key` header.
- Money is an integer in minor units. Errors use `application/problem+json` with a stable `code`. Lists use cursors.
- An entity you don't belong to returns 404, not 403.

**Why.** 3.0.3 has the widest support in client generators, Kotlin included. Separate paths for transactions and transfers avoid union types, which generate awkward Kotlin. A 404 doesn't reveal that someone else's entity exists.

<a id="adr-016"></a>
## ADR-016: Receipts upload through the API
2026-12-31 · Accepted

**Decision.** The client sends the image or PDF (up to 10 MB) to the API, which stores it in R2. The beta's signed upload URLs are not carried over.
**Why.** One request instead of three, no half-finished uploads to clean up, and access is checked in one place.
**Consequences.** File traffic passes through Workers.

<a id="adr-017"></a>
## ADR-017: Keep the amounts typed when paying from a foreign wallet
2026-12-31 · Accepted

**Decision.** `journal_lines` has an extra column, `entered_minor`. It holds a split as the user typed it when the paying wallet isn't in the entity's currency.
**Why.** Categories are kept in the entity's currency, so the typed amount would otherwise be lost. Converting back doesn't give the exact figure because of rounding.
**Consequences.** It is for display only. No balance or report uses it.

<a id="adr-018"></a>
## ADR-018: Balance corrections are not income or spending
2026-12-31 · Accepted

**Decision.** The first time a user states an account's real balance, the difference posts to Opening balances. Later differences post to a second equity account, Balance adjustments.
**Why.** An unexplained difference isn't a known expense or income, so it shouldn't change spending totals or budgets.
**Consequences.** Business users who need a difference in profit and loss record an expense or a journal entry instead.

<a id="adr-019"></a>
## ADR-019: Backend layout and tests
2026-12-31 · Accepted

**Decision.**
- The backend is its own package in `api/`, separate from the frozen beta.
- Only tables in use are created. Budgets, recurring rules, invoices and payee rules get theirs when those features are built.
- Tests run the real app in Node against local D1 and R2. Every reply is checked against `openapi.yaml`, and a test fails if any operation in it isn't covered.
- A changing request made with the sign-in cookie must come from the web app's own address.

**Why.** The contract check stops the code and the spec from drifting apart. It needs a validator that can't run inside the Workers runtime, so tests run in Node. The address check stops other websites from acting as a signed-in user.

<a id="adr-020"></a>
## ADR-020: How the web app is built
2026-12-31 · Accepted

**Decision.**
- The web app is its own package in `web/`. Data loading uses TanStack Query, and pages use React Router.
- Request and response types are generated from `openapi.yaml`. The small client that sends requests is written by hand.
- Interface components are our own files on top of Base UI, using shadcn's token names, instead of files copied from shadcn.
- One `/summary` endpoint returns income, spending and net worth. The app doesn't add up transactions itself.
- After any change, everything shown about those books is loaded again. Nothing is shown as saved before the server confirms it.
- Each form keeps one idempotency key for all its attempts, so trying again after a lost connection can't record something twice.

**Why.** Generated types catch a mismatch with the API at build time. The tested client generator didn't run with our TypeScript version and brought dependencies with known vulnerabilities. We need about ten components, so our own files are less code to maintain. Loading again is simpler than updating copies in the browser, and totals always match the server.

<a id="adr-021"></a>
## ADR-021: Email sign-in only on localhost
2026-12-31 · Accepted

**Decision.** Email and password sign-in works only when the API runs on `http://localhost`. The built web app doesn't contain the form. Everyone else signs in with Google or Apple.
**Why.** Developers can run everything without provider keys. Offering it to users would need an email service for verification and password resets.

<a id="adr-022"></a>
## ADR-022: How budgets work
2026-12-31 · Accepted

**Decision.**
- A budget is an amount per month from a chosen month onward, until a later month has its own. Changing or removing it leaves earlier months as they were.
- There can be one overall monthly limit and one budget per spending category. They are independent: category budgets don't have to add up to the limit.
- What is left over doesn't move to the next month.
- Bookkeepers and above can set budgets.

**Why.** Most budgets stay the same for months, so nobody should have to enter them again. Keeping earlier months fixed means past results don't change. Carrying amounts over can be added later without changing stored data.

<a id="adr-023"></a>
## ADR-023: Personal reports and exports
2026-12-31 · Accepted

**Decision.**
- The first two reports are income and spending by category and month, and net worth at each month's end. The server calculates every total and comparison.
- A period is compared with the one just before it: whole months with as many whole months, otherwise as many days.
- CSV files are made in the browser. PDF is the browser's own print function with a print layout, instead of a PDF library.

**Why.** Printing gives the same result as the screen without a second layout to maintain. The beta needed a separate report generator. Trial balance, balance sheet and other business reports come with business mode.
**Consequences.** Emailing reports on a schedule would need PDFs made on the server.

<a id="adr-024"></a>
## ADR-024: How recurring entries work
2026-12-31 · Accepted

**Decision.**
- A rule holds the transaction or transfer to repeat, a frequency (every N days, weeks, months or years), a first date and an optional last date. Every date is counted from the first one, so nothing drifts.
- The server adds entries, once an hour, when the day starts in the entity's timezone. A rule either adds them by itself or lets each date wait for the user, who can add it, change it first or skip it.
- What can't be added by itself, for example because an account is archived or the books are locked, waits for the user with the reason. It is never dropped.
- Entries that involve another currency always wait, because the exchange rate has to be entered.
- A first date in the past fills in what was missed, up to 31 entries. Changing the schedule or resuming after a pause continues from today and fills in nothing.
- Each date is recorded at most once. The occurrence is written in the same batch as the entry, and its primary key refuses a second one.
- Changing or deleting a rule leaves the entries it made. Correcting or deleting one of those entries leaves the rule.
- Bookkeepers and above can manage rules. A rule belongs to the books, so it goes on when the person who made it leaves.

**Why.** The beta only caught up when the app was opened, and its dates moved a day early in Pakistan and Australia. On the server it works without any device being on.
**Consequences.** One hourly run handles at most 60 rules, because D1 limits the queries of one run. That is about 1,400 a day. Before there are thousands of users, this needs Cloudflare Queues.

<a id="adr-025"></a>
## ADR-025: How people are invited
2026-12-31 · Accepted

**Decision.**
- An owner or admin enters an email address and a role, and gets a link to send themselves. Myserly sends no email.
- A link works once, for 7 days, and only for someone signed in with that verified address. The server stores only a hash of it, so it is shown once.
- Inviting an address again replaces its earlier link. An invite also stops working when the person who made it is no longer an owner or admin, so someone removed can't come back with a link they made before.
- The person invited sees who invited them, to what and as what before joining. The others see their name and address.
- The app calls the bookkeeper role "Editor", which also fits a household. The API keeps `bookkeeper`.
- Everything a member added stays when they leave.

**Why.** Sending email needs a provider, a verified domain and handling of bounces. People can send the link with any app they already use. Binding it to an address means a forwarded link is useless to anyone else.
**Consequences.** Someone who hides their address with Apple has to be invited at the address Apple made for them. The app shows it to them. Sending the link by email can be added without changing stored data.

<a id="adr-026"></a>
## ADR-026: One Worker serves the web app and the API
2026-12-31 · Accepted (test version deployed) · Replaces the Cloudflare Pages part of ADR-005

**Decision.**
- Online, the web app's files are served by the API's Worker, at one address. `/v1`, `/auth` and `/health` go to the API and everything else to the app. Local development keeps two addresses.
- There is a separate `test` environment with its own database, file storage and secrets, at a free `workers.dev` address.
- A script deploys: it builds, updates the database, puts the Worker online and checks it. Secrets are never in the repository.
- The files normally go up as Cloudflare static assets. With `--pack` the script puts them inside the Worker instead, with the same addresses and headers. This is only for cloud sessions, where the separate upload can't work.

**Why.** New information since ADR-005: browsers treat `pages.dev` and `workers.dev` addresses as different sites, so the sign-in cookie would not be sent from one to the other. Pages would need our own domain from the first test on. One address also means the app and API are always the same version, and no cross-site rules to keep right.
**Consequences.** Every deploy replaces both. The database is updated first, so each migration must also suit the code that is still running. The free plan allows 50 database queries per run, so many recurring entries due in the same hour are spread over several hours there. Real users need the paid plan.

<a id="adr-027"></a>
## ADR-027: How invoices, bills and payments work
2026-12-31 · Accepted

**Decision.**
- An invoice or bill starts as a draft that isn't in the ledger. Issuing posts it on its own date and fixes it. A mistake is corrected by voiding it and issuing a corrected copy, never by editing.
- An invoice without a number gets the one after the invoice issued last. Numbers are never used twice, also not after voiding. A bill keeps the vendor's number, if it has one.
- Saving or issuing a draft says which version it is based on. If someone else changed it meanwhile, it is refused. This differs from ADR-014, where the last save wins, because issuing can't be undone quietly.
- One payment can settle several invoices or bills of one contact, fully or in part. It can't be more than what is due or dated before them. Paid and overdue are calculated, never stored.
- What customers owe and vendors are owed is kept in two accounts that only invoices, bills and payments can post to. So the reports by contact always add up to the balance sheet. Drafts and payments have triggers as a second guard too (ADR-013).
- Tax counts by invoice and bill date, not when paid. It is rounded per line. One account holds the tax charged minus the tax paid. Paying it to the tax office is a transfer to that account.
- A tax rate's percentage never changes. Common rates for Australia and Pakistan are offered, never added by themselves.
- The web app shows totals while someone types, using the server's own calculation file (`api/src/ledger/amounts.ts`). The server calculates again when saving, and its figures count. This is the only exception to ADR-008, and native apps have to match it.
- An invoice is printed, or saved as a PDF, by the browser (as in ADR-023). Myserly doesn't email it.

**Why.** Customers and tax offices rely on an issued invoice, so it must not change afterwards. Sharing one file for line amounts means the total on the screen can't differ from the one that is saved.
**Consequences.** Left out for now: credit notes, invoices in other currencies, overpayments and deposits, files attached to bills, inventory, matching with bank statements, and tax counted when paid. An accountant in each country still has to confirm the tax rates and what an invoice must show.

<a id="adr-028"></a>
## ADR-028: How credit notes and vendor credits work
2026-12-31 · Accepted

**Decision.**
- Credits are documents like invoices and bills, with the same draft, issue and void rules (ADR-027). A credit note goes to a customer, a vendor credit comes from a vendor. Issuing one posts the opposite of an invoice or bill, tax included, on the credit's own date.
- Credit notes have their own numbers, starting at CN-0001. A vendor credit keeps the vendor's number, if it has one.
- A credit can name the one invoice or bill it is about. That document can't be voided while the credit stands. A credit can also stand alone.
- Issuing a credit doesn't settle anything. Someone uses it on unpaid invoices or bills of the same contact, or pays it back, fully or in part. What is left stays available.
- Using a credit adds nothing to the ledger, because both documents are already in it. So it can also be done, or undone, when the books are locked. Paying it back is an ordinary payment in the other direction.
- A credit that was used or paid back can't be voided until that is undone. Triggers stop a credit from being spent twice, also when two people do it at the same moment (ADR-013).
- The lists of who owes what show unused credit in its own column and subtract it, so they still equal the balance sheet. Tax reports count credits by their own date.
- For Australian businesses registered for GST, a credit note is printed with the title "Adjustment note (credit)".

**Why.** An issued invoice never changes, so a return or a wrong price needs a document of its own. Keeping "issue" and "use" apart covers returns on invoices that were already paid.
**Consequences.** The database needed one new column and two replaced triggers. A credit isn't limited to the amount of the invoice it is about. An accountant still has to confirm what a credit note must show in each country.

<a id="adr-029"></a>
## ADR-029: Flutter for Android and iPhone
2026-12-31 · Accepted · Replaces [ADR-006](#adr-006)

**Decision.**
- The phone app is written once, in Flutter, for Android and iPhone. It lives in `mobile/`. Android comes first. The old Capacitor app stays frozen, and its features are the checklist for the new one.
- The app is new code on the new API, not a port. The old app kept its data on the phone and in Firebase.
- Its API client is generated from `docs/openapi.yaml` (ADR-008), in Dart. Values the app doesn't know, such as a new kind of transaction, must not break it, because phones keep old versions for a while.
- It shows Material 3 with the web app's colours (ADR-009) on both platforms, and has no offline mode (ADR-014).
- Sign-in happens on our own server, in the phone's browser. The server then sends the app a code that works once, within two minutes, and only for the app that asked (PKCE). The app gets its own session and keeps it in the phone's secure storage. The browser is signed out again.
- The app's id is `com.tezztechnologies.myserly`, so it can be installed next to the old one (`com.owais.myser`). The id can't change once the app is in a store.

**Why.** The owner wants an app that reaches the App Store with few changes. Plain Kotlin covers only Android, so the iPhone app would be written a second time. Kotlin can share screens with iPhone too (Compose Multiplatform), but Flutter has done so for longer and has more ready-made parts. Signing in through our server needs no new Google settings for each platform, and Apple sign-in will work the same way.
**Consequences.** Building for iPhone needs a Mac, or a build service that has one, and a paid Apple developer account. Apple also requires another private sign-in next to Google, such as its own, before an app is accepted. Signing in from the app signs that phone's browser out of the web app.

<a id="adr-030"></a>
## ADR-030: How the phone app looks and moves
2026-12-31 · Accepted, colours replaced by [ADR-031](#adr-031) · Adds to [ADR-009](#adr-009)

**Decision.**
- One signature: a light that drifts slowly behind the month's figure. Its colours follow the share of income that is spent, from cool blue to warm red. The same light opens the app and, in a pale version, takes the colour of the chosen category while adding something.
- Motion shows what happened: figures roll to their new value, the add screen grows out of its button, a saved entry ends in a tick that folds back into it, and the chosen tab opens to show its name.
- Indigo stays the brand colour and green still means money in. The typeface is Geist, kept in the app (its licence is in `mobile/assets/fonts/`).
- The figures are always written out. Colour and motion never carry something that isn't also in words.
- When the phone is set to reduce motion, everything stands still. The light comes to rest after about 20 seconds, to spare the battery.
- All motion is in `mobile/lib/motion.dart` and `mobile/shaders/`, without an animation library.

**Why.** The owner wants a design that brings people back. One idea that says something about the user's money lasts longer than many separate effects.
**Consequences.** Smoothness has to be judged on real phones, including slower ones. The web app keeps its plainer look until it is redesigned in the same direction.

<a id="adr-031"></a>
## ADR-031: The phone app is forest and mint, and its light keeps its colour
2027-01-01 · Accepted · Replaces indigo from [ADR-009](#adr-009) and the changing colours from [ADR-030](#adr-030), on phones

**Decision.**
- The brand colour of the phone app is a deep forest green with mint light. The website stays indigo until it is redesigned.
- The light behind the month's figure still drifts, but no longer changes with spending. Only the add screen changes colour, to that of the chosen category.
- Money in is green and always has a plus sign or words as well, because green is now also the brand.
- Charts show income in green and spending in terracotta. The pair was checked for colour blindness, and every chart also gives its figures in words.

**Why.** The owner chose this from several mockups. A colour that changed by itself was confusing.
**Consequences.** The phone app and the website look different for now.

<a id="adr-032"></a>
## ADR-032: Receipts are read, and invoices made, on the phone
2027-01-01 · Accepted

**Decision.**
- The text on a receipt is read on the phone: Google's ML Kit with its Latin model inside the app on Android, Apple's Vision on iPhone. Our own code (`mobile/lib/scan.dart`) finds the amount, date, shop and a likely category. It only fills in what is still empty, and the person checks it before saving.
- The connection to the phone is a small channel of our own (`myserly/phone`), not a plugin.
- On Android a receipt can be shared to Myserly from another app. The iPhone needs a share extension for this, which isn't made yet.
- The PDF of an invoice or credit note is made on the phone. Names and addresses in Urdu and Arabic print with a font inside the app.

**Why.** No cost per receipt, no receipt goes to another company to be read, and no key to keep. The old app read receipts on the phone too. We need only two calls, so a plugin would add more than it saves.
**Consequences.** The app is about 20 MB larger. Urdu text on a receipt isn't read. PDFs attached as receipts are stored but not read. How well reading works has to be judged with real receipts on real phones, and the iPhone part has never run.

<a id="adr-033"></a>
## ADR-033: The website looks like the phone app
2027-01-01 · Accepted · Replaces indigo from [ADR-009](#adr-009) on the website, and "stays indigo" in [ADR-031](#adr-031)

**Decision.**
- The website takes the phone app's forest and mint, its typeface Geist, its chart colours and its drifting light. Phones get the same floating dock, and wide screens a dark sidebar.
- The light is the phone's shader, drawn with WebGL (`web/src/components/Light.tsx`). Without WebGL a still gradient takes its place.
- The rules for motion are those of [ADR-030](#adr-030): it shows what happened, stands still when the device asks for less motion, and the light comes to rest after 20 seconds. It is made with CSS and a few lines of our own, without an animation library.
- Printed pages stay white and plain.

**Why.** The owner asked for the same design on both, because how it looks is a main reason to choose it over others.
**Consequences.** The shader and the colours now exist twice. A change to one has to be made in the other.

<a id="adr-034"></a>
## ADR-034: One menu to add anything, and categories that are tax-deductible
2027-01-01 · Accepted

**Decision.**
- A business adds everything from one "New" menu, on the website and on the phone, sorted into money out, money in and other. Each item says in plain words what it is for, such as "Bill: an invoice you owe a vendor". Personal books on the phone open the add screen directly.
- The overview of a business leads with its profit, then income, expenses, and what is unpaid and overdue.
- In shared books each transaction shows who added it.
- An expense category can be marked as tax-deductible. A report adds these up. The mark belongs to the category and not to each expense, and counts for what was spent before it was set.

**Why.** The owner wants what QuickBooks offers, easier and cheaper, and couldn't find where to enter a bill. Marking a category is done once, while marking each expense would be forgotten.
**Consequences.** Something that is only partly deductible needs a category of its own. The report says what was marked, not what a country's law allows.

<a id="adr-035"></a>
## ADR-035: What is cancelled stays in the books
2027-01-01 · Accepted · Confirms [ADR-011](#adr-011), [ADR-027](#adr-027) and [ADR-028](#adr-028)

**Decision.**
- Nothing that was posted is ever erased. Cancelling an expense, invoice or bill posts an entry that is its exact opposite, and the original stays. Database triggers refuse anything else.
- A voided invoice, bill or credit stays in its list, marked void, and keeps its number.
- An invoice or bill on which something was paid or credited can't be voided. It is corrected with a credit note, or with a vendor credit for a bill (also called a debit note). The screens say so and lead there.
- A deleted expense, income, transfer or payment disappears from the list of transactions. The ledger keeps it and its opposite.
- A payment that was recorded by mistake can still be deleted in this way. After that the invoice is unpaid again and can be voided.

**Why.** The owner asked for standard accounting practice. Hiding voided invoices was considered on the same day and rejected.
**Consequences.** Only drafts, which were never in the ledger, are really deleted.

<a id="adr-036"></a>
## ADR-036: How estimates work
2027-01-01 · Accepted

**Decision.**
- An estimate, also called a quote, is an offer to a customer. It never touches the ledger, the tax report or what customers owe.
- It gets its number on saving, starting at EST-0001, and has a last day it is valid, 30 days later unless changed. It has no draft stage.
- Someone records that the customer accepted or declined it. Changing it takes that answer away, because the customer answered something else. Expired and invoiced are calculated, never stored.
- It becomes one invoice. That starts as an ordinary draft, filled in from the estimate, which can still be changed. From then on the estimate stays as it is. Deleting the draft or voiding the invoice makes room for another.
- An estimate can be deleted until an invoice was made from it, because it isn't part of the books ([ADR-035](#adr-035)).
- Estimates have their own two tables, but the API and the apps treat them as one more type of document.

**Why.** The owner wants what QuickBooks offers, and businesses often have to quote a price first. Own tables leave the guarded tables of invoices as they are: SQLite can't add a type to them without rebuilding them together with their triggers.
**Consequences.** Left out for now: several invoices for one estimate, such as a deposit first, and a link where the customer accepts it. Myserly doesn't email estimates, as with invoices ([ADR-027](#adr-027)). An app older than 0.4.0 doesn't show them.

<a id="adr-037"></a>
## ADR-037: How bank statement import works
2027-01-01 · Accepted

**Decision.**
- Someone downloads a file from their bank and brings it in. CSV and OFX/QFX are read. Myserly never asks for a bank password and doesn't connect to banks.
- The server reads the file, so the website and the app understand it the same way. It guesses what the columns of a CSV file mean, shows the first lines, and lets the person correct it. The choice is remembered for the next file of that account with the same columns. The file itself isn't kept.
- Its lines wait in their own table, outside the ledger. Nothing reaches the books until someone confirms it.
- For each line the server suggests, in this order: an entry with the same amount at most a week before or three days after, an unpaid invoice or bill with exactly that amount due, or the category used for that shop before.
- Equal amounts alone are common. Only a match whose name fits as well, or that has no name and is at most three days away, is included when lines are confirmed together. Others are asked about.
- A line stands for exactly one entry with its account and amount. Triggers check this too. A transfer between two imported accounts can be tied to one line of each.
- Undoing an added line voids its entry ([ADR-035](#adr-035)); undoing a match only unties it. Voiding or changing an entry so that the money differs opens its line again.
- Lines that an earlier file already had are left out, so overlapping periods are safe. A file can be taken back: its open lines go, the rest stays.
- A balance someone stated already includes what came before it, so lines up to that day are left out unless they ask for them.
- At most 8 lines are recorded per request, because the free Cloudflare plan allows 50 queries. The apps send more in parts.

**Why.** The owner wants what QuickBooks offers. Typing in every purchase is what makes people stop keeping books. Files work with nearly every bank in every country and cost nothing, while direct connections cost money per customer and need a provider per country.
**Consequences.** Left out for now: Excel and PDF statements, comparing with the closing balance of the statement (reconciliation), rules that someone writes, and direct connections. Lines in a foreign currency are added with the details form, because the person has to say what they are worth. Identical purchases on one day are told apart by their order in the file.

<a id="adr-038"></a>
## ADR-038: Excel is read by the server, PDFs by the device

2027-01-01 · Accepted. Adds to ADR-037, which left both out.

**Decision.**
- The server reads `.xlsx`, `.xls`, and the web pages and XML that some banks call `.xls`, with small readers of our own.
- The website (PDF.js) and the phone app (PDFium) open a PDF themselves. They send its words with their places on the page as JSON, never the PDF or its password.
- The server turns those words into rows and columns. From there every format goes through the same table reader, so correcting columns works for all.
- Where a file shows a running balance, it decides the direction of amounts that have no sign, and every line is checked against it. The preview says whether all of them fit.

**Why.** Many banks here offer only Excel or PDF, and PDFs are often locked with an ID number, which we don't want to receive. PDF libraries don't fit in the processor time of a free Worker. Spreadsheet libraries are large and do far more than reading cells. The running balance is the only proof that a PDF was read correctly.

**Consequences.** Scanned PDFs can't be read, and people are told so. Each app needs a PDF library; the website loads it only when a PDF is chosen. Unusual PDF layouts will need fixes on the server, which then help both apps.

<a id="adr-039"></a>
## ADR-039: A balance check is kept only when it agrees

2027-01-01 · Accepted

**Decision.**
- A check says: on this day the bank had this balance, and the books agree once these transactions, which the bank didn't have yet, are left out. The server refuses one that doesn't agree. One is kept per account and day.
- A difference is explained first: lines still to review, and transactions that no statement has. What remains can be recorded with the existing "set balance".
- Checks don't lock anything. Whether the books still agree is calculated each time, so a later change shows.

**Why.** Accountants call this reconciliation, and it usually means ticking off every line. Here lines are already matched on import, so only the exceptions are left. Storing a result that can go stale would contradict ADR-008.

**Consequences.** The date lock stays the way to close a period. Without an imported statement only the two balances are compared.

<a id="adr-040"></a>
## ADR-040: Dropdowns and calendars of our own on the website

2027-01-01 · Accepted

**Decision.** `Select` and `DateInput` open lists and calendars that we draw with Base UI, instead of those of the browser. Lists with more than 8 options can be searched. Dates can still be typed.

**Why.** The browser's lists ignore our colours and shapes and look different on each system. Base UI keeps the keyboard and screen reader support that made us use the native ones at first.

**Consequences.** On phones, the website no longer opens the system's own pickers. The phone app is not affected.

<a id="adr-041"></a>
## ADR-041: The course is a static folder made from this repository

2027-01-01 · Accepted

**Decision.**
- The course lives in `course/`, as Markdown. A small script turns it into plain web pages, a PDF workbook, and text for AI assistants (`llms.txt`, `llms-full.txt`, and a `.md` next to each lesson). The result is uploaded to the company website as it is.
- A script takes every screenshot, with its numbers, from a local server with made-up books. Another does every exercise against the server and compares with the printed answers.

**Why.** A course is only useful while it matches the software. Next to the code, a change to a screen and its lesson can go together, and the pictures and answers can be made and checked again with one command. Plain files work on any website, and search engines and AI assistants can read them without running scripts.

**Consequences.** A change to a screen, a button's name or a rule should update its lesson in the same change. The course has its own address on the company website and isn't part of the app's deployment.

<a id="adr-042"></a>
## ADR-042: Free month, three plans, payments confirmed by hand, super users

2027-01-01 · Accepted

**Decision.**
- The first set of books starts a free month (31 days) with everything and without a card. After it, or 7 days after a paid period, the books can be viewed and downloaded but not changed. Nothing is deleted.
- Three plans: Home, Solo and Business. They differ in the number of books and people, and in business books. Prices and limits are only in `api/src/ledger/plans.ts`, which the server, the web app and the website share.
- The **owner's** plan covers the books; the people they invite need none. With more books or people than the plan allows, the oldest ones keep working and the rest can only view.
- Nothing renews by itself. The customer sends the money by bank transfer or wallet and enters its number. A super user confirms it, and the plan starts.
- Super users need no plan. They see who has which plan, confirm payments, give plans or free time, edit the ways to pay, and make others super users. Each such step is kept in `admin_log`. They can't open other people's books there. The last super user can't be removed. The first is made with `api/scripts/super-user.mjs`.
- The phone app says what plan there is, but shows no prices and no way to buy.

**Why.** The owner wants a trial without a card, plans well below the price of QuickBooks, and control over who pays. Stripe doesn't serve businesses in Pakistan, and transfers and wallets are how people there pay. Locking people out of their own records would be wrong, and would make them afraid to start. Google and Apple require their own payments, with a share for them, for anything sold inside an app.

**Consequences.** Someone has to check payments by hand, which is fine for the first customers and not for thousands. Card payments through a seller of record, for example Paddle, can later set the same `paid_until`. Myserly sends no emails, so people learn that a plan ends from the notice above their books.

<a id="adr-043"></a>
## ADR-043: Website, course and web app at one address, from one Worker

2027-01-01 · Accepted. Replaces where ADR-041 puts the course.

**Decision.**
- `/` is the front page, `/plans` the plans, `/learn/` the course, and everything else the web app. `api/src/site.ts` decides. The web app no longer has a page at `/`; its start is `/open`.
- The website is plain HTML made by `site/build.mjs`, without a framework. One deploy builds and checks all of it.
- Deploys with `--pack` put pictures and the PDF into a storage bucket, named after their content, because a free Worker may only be 3 MB.
- Search engines are kept out of the test address.

**Why.** A visitor becomes a customer without changing the address or signing in twice, and there is one thing to host, deploy and move to a new domain. Plain pages open fast on slow phones and can be read by search engines and AI assistants.

**Consequences.** A mistake on the website is fixed with a deploy of everything. After a move to another domain the course must be built again, because its files contain the address; the deploy does that.

<a id="adr-044"></a>
## ADR-044: Card payments with Stripe, renewing by themselves

2027-01-01 · Accepted. Adds to ADR-042, which had only payments confirmed by hand and nothing that renews.

Correction, 2027-01-01: the Stripe account is that of the owner's partner in Australia, who sets it up with [STRIPE_SETUP.md](./STRIPE_SETUP.md).

**Decision.**
- Cards are paid through the owner's Australian Stripe account. The customer enters the card on Stripe's page, and plans renew until cancelled. Payments by bank or wallet stay, confirmed by hand.
- The first charge comes when the free month, or time already paid for, is over. Another plan shows its price before it is charged.
- Stripe is the truth about card plans. `sync` in `api/src/repo/cards.ts` reads the customer's subscriptions and payments there and copies them into `card_plans`, `user_plans` and `plan_payments`. It can run at any time, in any order, and more than once.
- A message from Stripe only makes us look. Its address contains a secret derived from `BETTER_AUTH_SECRET`. We don't check Stripe's signature, because nothing in the message is believed. The hourly job looks too, if a renewal is overdue.
- The only thing to set up is the secret `STRIPE_SECRET_KEY`. Plans, the customer's page for cancelling, and the messages are set up by our code, the last one with **Connect** under **Super admin**.
- Deleting a login first removes the customer from Stripe, and fails if that fails.
- No library: about six kinds of calls, with the version of Stripe's API fixed.

**Why.** The owner doesn't want to confirm each payment. Stripe was chosen over Paddle because the owner already has an account, and it costs less for small amounts. Copying Stripe's state instead of adding up its messages removes the usual faults: messages that are lost, doubled, late or forged. One secret is the least that can be asked of an owner who isn't a developer.

**Consequences.** Unlike Paddle, Stripe doesn't take care of sales tax; the owner does, with an accountant. Refunds are made in Stripe and then marked as paid back by hand. While a card pays, super users can't change that person's plan or dates, because the next charge would undo it. The phone app still sells nothing.

<a id="adr-045"></a>
## ADR-045: The real version at myserly.tezztechgroup.com, and the app for Google Play

2027-01-02 · Accepted

**Decision.**
- Customers use `myserly.tezztechgroup.com`, a subdomain the owner already has. It is a second Worker with its own database, storage and secrets. The test version stays for trying changes.
- It stays on Cloudflare for now. The owner wants to look again, about a week later, at moving to their own VPS with containers and backups to Cloudflare.
- The app for Google Play is built for this address, and signed with an upload key that is kept outside the repository. Everything else is built for the test version, unless told otherwise.
- The privacy policy, terms, refunds and the page about deleting are part of the website (`site/legal.mjs`). They say "Draft", and search engines stay out, until `site/company.mjs` has the day from which they count. They have no menu, because the phone app opens them and may not lead to a page that sells plans.

**Why.** An own address lets the server move later without an update of the app. Separate data means that a test can't harm a customer. Google requires a privacy policy inside the app, and an address for deleting an account without the app.

**Consequences.** A changed rule about data, payment or deleting must also change `site/legal.mjs`. Moving to a VPS means replacing D1, R2 and the hourly trigger. Should Myserly get a domain of its own later, people who installed the app need an update, or the old address must go on working.

<a id="adr-046"></a>
## ADR-046: The ring as Myserly's sign, and Google's own button

2027-01-02 · Accepted

**Decision.** The sign is a ring, three quarters full, with a bright dot in the gap: what is spent of the month, and what is left. `brand/make.cjs` draws every icon from one drawing, and the app draws the ring as it opens. The button for signing in has Google's sign, colours and letters.

**Why.** People took the earlier letter M for a copy of Gmail's. The owner chose the ring out of six drawings. Google requires its own look for that button, and people trust what they know.

**Consequences.** The sign has no letter, so the name stands next to it wherever there is room. Nobody has checked whether another company owns a similar sign.

<a id="adr-047"></a>
## ADR-047: Shared receipts wait on the phone, and the account is always in sight

2027-01-02 · Accepted · Changes sharing in [ADR-032](#adr-032)

**Decision.**
- A receipt shared from another app no longer opens Myserly. It is copied into the app's own files and waits. The next time the app opens, it asks about each one: what it read, and what it was paid from. Nobody knows that yet, so no account is chosen beforehand, and nothing is recorded until the person saves. Closing one keeps it under "Receipts to check" on the overview. Up to 20 can be shared at once.
- A waiting receipt is not an entry. It isn't sent to the server before it is opened, and it isn't on the website or another phone.
- The accounts stand in a row under the amount, with a way to add one there. The overview lists them. The website offers adding one where an account is chosen.
- "You added this receipt before" only counts receipts that were saved with an entry.

**Why.** The owner tested the app and found neither the choice of account nor a way to add a bank, and wanted to share a receipt in passing and deal with it later. Recording a guess at once would put wrong figures in the books.

**Consequences.** This is no offline mode ([ADR-014](#adr-014)): saving still needs a connection, and there is nothing to merge. Deleting the app loses what waits. Receipts belong to the phone, not to a login, so somebody else who signs in on the same phone sees them too. The iPhone still needs a share extension.

<a id="adr-048"></a>
## ADR-048: A plan is chosen for the free month, then a guided setup

2027-01-02 · Accepted · Changes the free month in [ADR-042](#adr-042) · The setup is changed by [ADR-052](#adr-052)

**Decision.**
- After signing up, someone chooses Home, Solo or Business and starts the free month with it. No card, nothing to pay. The month allows what that plan allows. It can be changed to another plan as often as they like while it runs, which doesn't make it longer. Free months that started before this have everything until they end, unless a plan is chosen.
- The phone app shows the three plans with what they include, without prices and without a way to buy. It says that nothing is charged.
- Then the app leads through the setup: where the money is kept, how much is there now, business details (business books), a budget, another person, regular payments, the first entry. Each of these can be skipped. The first two steps, the plan and the name, country and currency of the books, can't.
- What was skipped stays on the overview as "Finish your setup" until it is done or hidden. The server works out what is done from the books themselves (`GET /entities/{id}/setup`) and keeps only whether the list was hidden. Books from before this don't show it.
- The budget step suggests 80% of a monthly income, divided among the categories the books started with. The person changes it before anything is saved.

**Why.** The owner wants people to meet the plans at the start, try one without paying, and have accounts with real balances and a budget from the first day. A month with everything would end in losing things people had got used to. Steps worked out from the books can't disagree with them, and the website and the phone continue where the other stopped.

**Consequences.** Someone with more books than a plan allows can't change their free month to it before deleting some. The suggested shares are a starting point, not advice.

<a id="adr-049"></a>
## ADR-049: Members who see only their own entries, and private expenses

2027-01-02 · Accepted

**Decision.**
- An editor can be limited to their own entries (`sees: own`). They add, change and see their own expenses and income, and see what is left of the shared budgets. They see no balances, no reports, no bank statements, no transfers and nothing of others. The server refuses everything that isn't expressly open to them.
- In personal books that are shared, an expense can be private. The others see "Private expense", its date, its amount and who added it. They don't see the shop, category, note or receipt. Only the person who added it can change or cancel it, or whoever may edit once that person has left.
- A private expense is posted to one category, "Private", in place of its own. Its amount counts in balances, budgets and reports like any other.

**Why.** Couples and families want to share a budget without showing every purchase. Hiding the amount as well would leave a balance that nobody can explain. One category for all of them keeps reports from telling what they hide. Business books have no private expenses, because whoever keeps them answers for every entry.

**Consequences.** Even the person who added a private expense doesn't find it under groceries or gifts in a report. Someone limited to their own can still see from the budget roughly what the others spent together in a category, which is the purpose of a shared budget.

<a id="adr-050"></a>
## ADR-050: Emails go through the Tezz Messaging Hub

2027-01-02 · Accepted · Changes [ADR-025](#adr-025)

**Decision.** Invites are emailed through the company's own Tezz Messaging Hub, which sends them with Brevo. The server signs each request with a secret that only it and the hub have. The link is still shown to the person who invites, and when no email could be sent the app says so and offers to share it. One person can have at most 15 invites emailed a day. The server keeps a hash of each address it wrote to and when it did so first. Without the hub's three settings, no email is sent and everything else works.
**Why.** The company already has emailing and WhatsApp messages set up there, with limits, opting out and a record of what was sent. Building it a second time would mean keeping two.
**Consequences.** Brevo and the hub process the invited person's address, which the privacy policy says. Reminders and invoices by email and WhatsApp can use the same way later.

<a id="adr-051"></a>
## ADR-051: The phone app also runs in the browser, as an app for the home screen

2027-01-02 · Accepted

**Decision.**
- `/app/` serves the Flutter app itself, built for browsers, as a progressive web app. It is the same code as the Android app. The website and its web app for computers stay as they are.
- On a phone, the page first shows how to put Myserly on the home screen. It can also be used in the browser.
- In the browser the sign-in is the same cookie as the web app's, which no script can read. Nothing that could be stolen is kept in the browser's storage.
- Each version has a folder named after its content, which browsers keep for good. Only the small first page is asked for each time, so nobody is stuck on an old version or gets a mix of two. An installed app that slept for six hours looks for a new version when it wakes.
- The service worker does one thing: it shows "No connection" when the app is opened without one ([ADR-014](#adr-014)). It keeps no copies.
- Everything comes from our own address. Emoji and rare letters are Google's fonts, fetched by our server, so Google doesn't learn who uses the app.
- Like the Android app, it shows no prices and no way to buy.

**Why.** The owner wants people on iPhone and Android to use Myserly while the stores review the app, looking exactly like the Android app. Shaping the website's pages into a phone app would mean building and keeping every phone screen twice, and they would still differ. The same code can't differ.

**Consequences.** The first opening downloads about 5 MB. Google's reader of receipts exists only for phones, so here a receipt is attached but not read, and other apps can't share receipts to it. An iPhone always writes the clock in white over an installed app, so light pages get a dark strip behind it there. Deploying needs Flutter on the computer that does it. A page that stays open during an update may have to be opened again before it can show a PDF.

<a id="adr-052"></a>
## ADR-052: New books ask one question, and the rest waits

2027-01-02 · Accepted · Changes the setup in [ADR-048](#adr-048)

**Decision.**
- New books ask only where the money is kept. Each place is added together with what is in it, which can be left empty. Then the books open. "Set up the rest now" goes on with everything else, for those who want it.
- The other steps wait on the overview. Opening one shows that step alone and leads back.
- Where several things can be added, the page lists what was added first, under "Added". Tiles that were used make way: places are hidden behind "Add another place", and a salary or rent that is already recorded isn't offered again. The button to go on says "That's all".
- The budget step no longer asks for an income. It asks for the most someone wants to spend in a month. They fill in the categories they know, such as the rent, and the server shares out only the rest (`GET /entities/{id}/budgets/suggestion`). It goes by what was spent in the three full months before, and by common shares while there is nothing to go by. The app says which of the two it was, and calls the second a rough guess.
- A sign-in that can't be finished leads back to the app or website it began in, not to a page of the sign-in library. In a browser, the phone app only closes when Back is used twice.

**Why.** The first person outside the team to try the app gave up half-way through the setup. They entered made-up amounts, because they first wanted to see whether they trust the app. After adding a bank they read "Bank account" as a request to add the one they had just added. They were asked for their income twice, and the shares left out snacks. Going back from the app led to Google's page, which used the same code a second time and ended on an error.

**Consequences.** Most books start without balances, a budget or regular payments, and the overview has to win people over to add them. The common shares are still a guess. They only help until there is a month of real spending.
