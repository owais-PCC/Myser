# Ledger data model (P0-4)

Status: approved 2026-12-31. Tables, constraints and triggers are in [ledger-schema.sql](./ledger-schema.sql). Context: [ACCOUNTING_PLATFORM_PLAN.md](../ACCOUNTING_PLATFORM_PLAN.md).

## The model in short

- An **entity** is one set of books: a person or a business. One login can belong to several.
- An **account** is anything that holds or explains money. Wallets, bank accounts and credit cards are accounts, and **a category is an account too** (type `income` or `expense`).
- A **journal entry** is one event. Its **lines** add up to zero: money that arrives in one account left another.
- Posted entries never change. An edit or delete adds new entries that cancel the old one.
- Personal and business mode use the same tables. Business mode only adds screens, plus invoices and bills that post to the same ledger.

## Decisions

Recorded in [ADR.md](./ADR.md) as ADR-010 to ADR-013.

| # | Decision | Why | Cost |
|---|---|---|---|
| 1 | Categories are accounts, not a separate table | Splits, P&L and budgets need no special cases | API must present them as "categories" in personal mode |
| 2 | One signed amount per line: debit is positive, credit negative | Balance check and balances are a plain `SUM` | Income totals are negative in storage; the API flips the sign |
| 3 | Editing a posted entry reverses it and posts a replacement | Full history, no silent changes | Three entries exist after one edit; lists show only the latest |
| 4 | One lock date per entity, no table of periods | Covers "books are closed up to 30 June" | Cannot reopen one month in the middle |
| 5 | No year-end closing entries; retained earnings is calculated in reports | No yearly job that can fail or be forgotten | Balance sheet query is slightly longer |
| 6 | Balances are summed from lines, not stored | A stored balance can drift | May need monthly rollups for very large entities |
| 7 | Triggers also guard immutability, reversals and the lock date | They protect the books from a buggy code path | **Goes beyond the plan**, which allowed a trigger only for the balance check. These must be rewritten for a move to Postgres |

## Tables

| Group | Tables |
|---|---|
| Entities | `entities`, `entity_members`, `entity_invites` |
| Setup | `accounts`, `contacts`, `tax_rates` |
| Ledger | `journal_entries`, `journal_lines`, `entry_items` |
| Invoices and bills | `documents`, `document_lines`, `allocations` |
| Files | `files` (stored in R2), `attachments` |
| Planning | `budgets`, `recurring_rules`, `recurring_occurrences`, `payee_rules` |
| Control | `operations` (idempotency), `audit_log` |

"Documents" here means invoices, bills and credits. The beta used that word for receipt images, which are now `files`.

Better Auth owns its own user and session tables. Its default `account` table should be named `auth_account` so it isn't confused with ours. User ids in the ledger are not foreign keys, so history survives when a member deletes their login.

Every table carries `entity_id`, and foreign keys include it. A line in one entity therefore cannot point at another entity's account, and one entity can later move to its own database.

## How everyday actions post

Amounts are in minor units (paisa, cents).

| Action | Lines |
|---|---|
| Spend Rs 500 cash on food | Food **+50000**, Cash **−50000** |
| One receipt, two categories | Groceries **+30000**, Household **+20000**, Cash **−50000** |
| Salary Rs 100,000 | Bank **+10000000**, Salary **−10000000** |
| Move bank to wallet | Wallet **+200000**, Bank **−200000** |
| Buy on credit card | Fuel **+300000**, Card **−300000** |
| Pay the card | Card **+300000**, Bank **−300000** |
| Lend a friend Rs 1,000 | Loans given (contact: friend) **+100000**, Cash **−100000** |
| Set a wallet's opening balance | Cash **+500000**, Opening balances **−500000** |
| Issue an invoice, A$100 + 10% GST | Receivable **+11000**, Sales **−10000**, GST payable **−1000** |
| Customer pays it | Bank **+11000**, Receivable **−11000**, plus an allocation to the invoice |

**Safe-to-spend, net worth and insights** are read from these lines and need no extra tables.

## Rules

### Posting
1. The server inserts the entry as `pending`, inserts its lines, then sets it to `posted`, all in one `db.batch()`. The last step fires the checks; a failure rolls everything back.
2. An entry needs at least two lines, and `base_minor` must sum to zero.
3. The `operations` row is written in the same batch. Its `op_id` is the request's `Idempotency-Key`. A retry by the same user with the same key returns the stored result; the same key with a different body is an error.
4. `pending` should never be visible outside a batch. A nightly check reports any that are left.

### Editing and deleting
- **Edit** (amount, date, account or split): a reversal plus a replacement, in one batch. Attachments move to the replacement.
- **Delete:** a reversal only.
- **Text edits** (payee, contact, description, notes) update the entry in place and go to the audit log.
- The reversal uses the original date, so past months stay correct. If that date is locked, the edit is refused and the user records an adjustment on an open date.
- Lists hide reversals and the entries they cancel. Totals include both, and they cancel out.
- An entry posted by an invoice, bill or recurring rule is changed through that record, not directly.

### Accounts
- `type` drives the reports; `subtype` drives the interface. Initial subtypes: `cash`, `bank`, `wallet`, `credit_card`, `receivable`, `payable`, `loan_given`, `loan_taken`, `tax_receivable`, `tax_payable`, `inventory`, `opening_balance`, `fx_gain_loss`, `category`.
- `system_key` marks accounts the server posts to itself. They can be renamed but not archived.
- Type and currency are fixed once an account has lines. Accounts with lines are archived, never deleted. The beta deleted a category's transactions along with it; this model does not.

### Currencies
- Spending from a foreign wallet also keeps each split as the user typed it, in `entered_minor` ([ADR-017](./ADR.md#adr-017)).
- Each line stores `amount_minor` in the account's currency and `base_minor` in the entity's base currency. The rate is the ratio of the two, so it isn't stored.
- Income, expense and equity accounts always use the base currency.
- Receivable and payable accounts are created per currency when first needed. Differences on settlement post to FX gain/loss.
- Minor units follow ISO 4217 (2 for PKR and AUD, 0 for JPY) and live in shared code.

### Tax
- Rates are rows owned by the entity. New entities get suggestions for their country, which the user confirms. A used rate is archived and replaced, never edited.
- Lines are tagged with the rate and as `base` or `tax`, which gives a tax report both the taxable amount and the tax.
- `zero_rated` and `exempt` stay separate because returns can treat them differently.
- If the entity isn't tax-registered, tax is part of the expense. The figure printed on a receipt goes in `noted_tax_minor` for information only.
- Tax is rounded per document line, half away from zero, once, on the server.

### Invoices, bills and payments
- Drafts don't touch the ledger. Issuing assigns the number and posts the entry; from then on the amounts are fixed.
- Paid, part-paid and overdue are calculated from allocations and the due date, never stored.
- Allocations cannot exceed the document total or the payment. The posting service checks this, and triggers check it again.
- Only documents and their payments post to the receivable and payable accounts, always with a contact.
- An estimate (`estimates`) is an offer to a customer and never touches the ledger. `documents.estimate_id` is the invoice made from it (ADR-036).
- A credit note or vendor credit posts the opposite of an invoice or bill. Using it is an allocation from the credit's posting to the invoice or bill. Paying it back is a payment allocated to the credit.
- Details and what is left out for now: [ADR-027](./ADR.md#adr-027) and [ADR-028](./ADR.md#adr-028).
- Voiding a payment removes its allocations. Voiding a document requires removing its allocations first.

### Budgets
- Optional. A row sets an amount from a month onward, so a steady budget is one row. A null amount ends it.
- No `account_id` means the overall monthly limit.

### Recurring
- Due dates are counted from `start_date`, not from the previous date. A bill on the 31st falls on 28 February, then 31 March.
- With `auto_post` off, an occurrence waits for the user to confirm it.
- The `(rule_id, due_date)` key prevents double posting. Each occurrence is written together with its entry.
- An occurrence that can't be posted waits for the user, with the reason in `problem`.

### Bank statements
- `bank_imports` is a file someone brought in, `bank_lines` its lines. They are not part of the ledger: a line only points at the entry that stands for it, in `entry_id`.
- `added` says whether the entry was made from the line or was there before. `fingerprint` keeps a line from coming in twice.
- Triggers keep what the bank said unchangeable, and make sure that the entry has the same account and amount. Details: [ADR-037](./ADR.md#adr-037).
- `bank_checks` says that the books agreed with the bank on a day, apart from the entries in `waiting`. Whether they still do is calculated ([ADR-039](./ADR.md#adr-039)).

### Roles

| | Owner | Admin | Bookkeeper | Viewer |
|---|---|---|---|---|
| View and export | ✓ | ✓ | ✓ | ✓ |
| Post, edit, invoice | ✓ | ✓ | ✓ | |
| Accounts, tax, lock date | ✓ | ✓ | | |
| Members | ✓ | ✓ | | |
| Billing, delete entity, transfer ownership | ✓ | | | |

Each entity always has at least one owner. Checked in the API.

### Deleting an entity
Setting `status = 'purging'` is the only state in which ledger rows can be deleted. It exists for account deletion requests and is owner-only. R2 files are removed too. Backups expire on their own schedule, which the privacy policy must state.

## Importing beta data

| Beta | New |
|---|---|
| `categories` | `accounts` of type income or expense |
| `transactions` | One two-line entry each, against a "Main wallet" account |
| `transactions.line_items` | `entry_items` |
| `transactions.tax_amount` | `noted_tax_minor` |
| `transactions.note`, `comment` | `payee` and `notes` |
| `budgets`, `monthly_budget` | `budgets`; months the beta left empty become a null row |
| `auto_repeat` transactions | `recurring_rules` |
| `documents` and image data | `files` and `attachments` |
| `merchant_memory` | `payee_rules` |

Things the importer must handle, found in the beta's code:

1. **The cloud copy is incomplete.** `uploadAllData()` rewrites every category and transaction without `type`, `line_items`, `tax_amount` or the recurring fields, and it runs after adding a transaction. `pullFromCloud()` ignores those fields as well. Income restored on a new device becomes an expense, and the detail is lost. **Import from the device's local database where possible.** From the cloud, infer income from the default income categories (ids 101–106) and have the user review the rest.
2. **Currency is not synced.** It is only in the device's local storage, so the importer must ask.
3. **Recurring dates drift.** `addMonths()` converts local midnight to UTC, which gives a date one day early in Pakistan and Australia. Take the anchor from the original transaction's date, not from `next_occurrence_date`.
4. **There were no wallets.** The imported balance is only income minus expenses. Leave `balance_confirmed_at` empty, ask for the real balance, and post the difference as an opening entry.
5. **Amounts are floats.** Convert with the currency's minor units and compare monthly totals before and after.

Each imported row's `op_id` is derived from its beta id, so running the import twice changes nothing.

## Left for later

| Topic | Where it fits |
|---|---|
| Offline support and sync | Not planned ([ADR-014](./ADR.md#adr-014)) |
| Simple inventory | Phase 5. Items and stock movements; the `inventory` subtype is reserved |
| Savings goals | Phase 2. A target linked to an account |
| Plans and scan quotas | Phase 6. Belong to billing, not the ledger |

## Open questions

1. **Cash-basis tax.** Is reporting tax when paid, rather than when invoiced, needed at business launch? The first version only reports it when invoiced. The model can support the other through allocations.
2. **Tax rules.** An accountant in each market should confirm the default rates, return formats and how long records must be kept before businesses use this for real.
3. **Bookkeeper access.** Should bookkeepers see every account, or should some (such as the owner's personal bank) be hidden?

## Checks

The schema was loaded into SQLite 3.55 and exercised: posting, splits, foreign currency, edits, purging, and rejection of unbalanced, cross-entity, fractional, locked-period and tampering writes. The tables built so far are now covered by `api/test`, which runs against local D1.
