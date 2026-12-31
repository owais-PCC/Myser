import { and, asc, eq, gte, inArray, isNotNull, lte, sql, sum as sqlSum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Scope } from '../db/client.ts';
import * as t from '../db/schema.ts';

/** Reports have a side for sales and one for purchases. Each includes its credits. */
type Side = 'invoice' | 'bill';
const CREDIT = { invoice: 'credit_note', bill: 'vendor_credit' } as const;

const add = (a: number, b: number) => a + b;
const total = (values: number[]) => values.reduce(add, 0);

function yearStart(date: string, month: number): string {
  const start = `${date.slice(0, 4)}-${String(month).padStart(2, '0')}-01`;
  return start <= date ? start : `${String(Number(date.slice(0, 4)) - 1).padStart(4, '0')}${start.slice(4)}`;
}

/** Every account's balance at the end of a day as the ledger stores it, and how much of it is from earlier financial years. */
async function balancesOn({ db, entity }: Scope, date: string) {
  const from = yearStart(date, entity.fiscalYearStartMonth);
  const l = t.journalLines;
  const rows = await db.select({
    id: t.accounts.id, type: t.accounts.type, all: sqlSum(l.baseMinor).mapWith(Number),
    earlier: sql`COALESCE(SUM(CASE WHEN ${l.entryDate} < ${from} THEN ${l.baseMinor} END), 0)`.mapWith(Number),
  }).from(l).innerJoin(t.accounts, eq(t.accounts.id, l.accountId))
    .where(and(eq(l.entityId, entity.id), eq(t.accounts.entityId, entity.id), lte(l.entryDate, date)))
    .groupBy(t.accounts.id).orderBy(asc(t.accounts.sortOrder), asc(t.accounts.name), asc(t.accounts.id));
  const result = rows.filter((r) => r.type === 'income' || r.type === 'expense');
  return { from, rows: rows.map((r) => ({ ...r, all: r.all ?? 0 })), earlierResult: total(result.map((r) => r.earlier)) };
}

const flip = (n: number) => 0 - n;

/** What the business has, what it owes, and what is left for the owner. */
export async function balanceSheet(scope: Scope, date: string) {
  const { from, rows, earlierResult } = await balancesOn(scope, date);
  const section = (type: 'asset' | 'liability' | 'equity') => {
    const list = rows.filter((r) => r.type === type && r.all !== 0)
      .map((r) => ({ account_id: r.id, balance_minor: type === 'asset' ? r.all : flip(r.all) }));
    return { accounts: list, total_minor: total(list.map((a) => a.balance_minor)) };
  };
  const result = flip(total(rows.filter((r) => r.type === 'income' || r.type === 'expense').map((r) => r.all)));
  const equity = section('equity');
  const earlier = flip(earlierResult);
  return {
    date,
    year_from: from,
    assets: section('asset'),
    liabilities: section('liability'),
    equity: { accounts: equity.accounts, earlier_profit_minor: earlier, year_profit_minor: result - earlier, total_minor: equity.total_minor + result },
  };
}

/** Income and expense accounts count from the start of the financial year; earlier profit is one amount. */
export async function trialBalance(scope: Scope, date: string) {
  const { from, rows, earlierResult } = await balancesOn(scope, date);
  const sides = (n: number) => ({ debit_minor: n > 0 ? n : 0, credit_minor: n < 0 ? -n : 0 });
  const order = ['asset', 'liability', 'equity', 'income', 'expense'];
  const accounts = rows
    .map((r) => ({ account_id: r.id, type: r.type, amount: r.type === 'income' || r.type === 'expense' ? r.all - r.earlier : r.all }))
    .filter((r) => r.amount !== 0)
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
    .map(({ amount, ...r }) => ({ ...r, ...sides(amount) }));
  const earlier = sides(earlierResult);
  return {
    date,
    year_from: from,
    accounts,
    earlier_profit: earlier,
    debit_minor: total([...accounts, earlier].map((r) => r.debit_minor)),
    credit_minor: total([...accounts, earlier].map((r) => r.credit_minor)),
  };
}

/** Tax on invoices, bills and credits by issue date, whether or not they are paid. */
export async function taxReport({ db, entity }: Scope, { from, to }: { from: string; to: string }) {
  const [l, e, original] = [t.journalLines, t.journalEntries, alias(t.journalEntries, 'original')];
  // A reversal counts on the side of what it cancels.
  const kind = sql<string>`COALESCE(${original.kind}, ${e.kind})`;
  const rows = await db.select({ rate: t.taxRates, kind, role: l.taxRole, amount: sqlSum(l.baseMinor).mapWith(Number) }).from(l)
    .innerJoin(t.taxRates, eq(t.taxRates.id, l.taxRateId))
    .innerJoin(e, eq(e.id, l.entryId))
    .leftJoin(original, eq(original.id, e.reversesEntryId))
    .where(and(eq(l.entityId, entity.id), isNotNull(l.taxRateId), gte(l.entryDate, from), lte(l.entryDate, to)))
    .groupBy(t.taxRates.id, kind, l.taxRole).orderBy(asc(t.taxRates.createdAt), asc(t.taxRates.id));
  const side = (of: Side) => {
    const list = new Map<string, { tax_rate_id: string; name: string; rate_ppm: number; treatment: string; net_minor: number; tax_minor: number }>();
    for (const r of rows.filter((r) => (r.kind === of || r.kind === CREDIT[of]) && r.amount)) {
      const row = list.get(r.rate.id) ?? { tax_rate_id: r.rate.id, name: r.rate.name, rate_ppm: r.rate.ratePpm, treatment: r.rate.treatment, net_minor: 0, tax_minor: 0 };
      row[r.role === 'tax' ? 'tax_minor' : 'net_minor'] += of === 'invoice' ? flip(r.amount!) : r.amount!;
      list.set(r.rate.id, row);
    }
    const rates = [...list.values()];
    return { rates, net_minor: total(rates.map((r) => r.net_minor)), tax_minor: total(rates.map((r) => r.tax_minor)) };
  };
  const [sales, purchases] = [side('invoice'), side('bill')];
  return { from, to, sales, purchases, to_pay_minor: sales.tax_minor - purchases.tax_minor };
}

const DAY = 86_400_000;
const LIMITS = [0, 30, 60, 90];

/** What was unpaid at the end of a day, by how long it was overdue, and credits not used yet. Adds up to the matching ledger account. */
export async function agedReport({ db, entity }: Scope, { type, date }: { type: Side; date: string }) {
  const d = t.documents;
  // A payment counts from its own date, and a credit from the day both it and what it was used on exist.
  const settled = sql<number>`(SELECT COALESCE(SUM(a.amount_minor), 0) FROM allocations a
    JOIN journal_entries s ON s.id = a.source_entry_id JOIN documents o ON o.id = a.document_id
    WHERE (a.document_id = documents.id OR a.source_entry_id = documents.entry_id) AND s.entry_date <= ${date} AND o.issue_date <= ${date})`;
  const rows = await db.select({ type: d.type, contactId: d.contactId, name: t.contacts.name, dueDate: d.dueDate, due: sql`${d.totalMinor} - ${settled}`.mapWith(Number) }).from(d)
    .innerJoin(t.contacts, eq(t.contacts.id, d.contactId))
    .where(and(eq(d.entityId, entity.id), inArray(d.type, [type, CREDIT[type]]), eq(d.status, 'issued'), lte(d.issueDate, date), sql`${settled} < ${d.totalMinor}`))
    .orderBy(asc(sql`${t.contacts.name} COLLATE NOCASE`), asc(d.contactId));
  const contacts = new Map<string, { contact_id: string; name: string; buckets: number[]; credit_minor: number; total_minor: number }>();
  for (const r of rows) {
    const contact = contacts.get(r.contactId) ?? { contact_id: r.contactId, name: r.name, buckets: [0, 0, 0, 0, 0], credit_minor: 0, total_minor: 0 };
    if (r.type === type) {
      const late = (Date.parse(date) - Date.parse(r.dueDate)) / DAY;
      contact.buckets[LIMITS.filter((limit) => late > limit).length]! += r.due;
      contact.total_minor += r.due;
    } else {
      contact.credit_minor += r.due;
      contact.total_minor -= r.due;
    }
    contacts.set(r.contactId, contact);
  }
  const list = [...contacts.values()];
  return {
    date, type, contacts: list, buckets: [0, 1, 2, 3, 4].map((i) => total(list.map((c) => c.buckets[i]!))),
    credit_minor: total(list.map((c) => c.credit_minor)), total_minor: total(list.map((c) => c.total_minor)),
  };
}
