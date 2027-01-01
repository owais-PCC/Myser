// Comparing the books with the balance the bank shows. See ADR-038.
import { and, count, desc, eq, gt, inArray, isNull, lte, max, min, notExists, sql, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { audit, once, type Operation, type Scope } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { ApiError, invalid, notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { balances, everydaySign, usable } from './accounts.ts';
import { KINDS } from './transactions.ts';

const e = t.journalEntries;
const jl = t.journalLines;
const MOST = 50;

const flip = (n: number, sign: number) => n * sign || 0;

const checks = ({ db, entity }: Scope, id?: string) => db.select({
  check: t.bankChecks, type: t.accounts.type,
  // The ledger is asked again, so a later change shows.
  books: sql<number>`(SELECT COALESCE(SUM(l.amount_minor), 0) FROM journal_lines l WHERE l.account_id = ${t.bankChecks.accountId} AND l.entry_date <= ${t.bankChecks.date})`.mapWith(Number),
}).from(t.bankChecks).innerJoin(t.accounts, eq(t.accounts.id, t.bankChecks.accountId))
  .where(and(eq(t.bankChecks.entityId, entity.id), id ? eq(t.bankChecks.id, id) : undefined)).orderBy(desc(t.bankChecks.date), desc(t.bankChecks.id)).limit(100);

const toCheck = ({ check, type, books }: Awaited<ReturnType<typeof checks>>[number]) => ({
  id: check.id,
  account_id: check.accountId,
  date: check.date,
  balance_minor: check.balanceMinor,
  waiting: check.waiting.length,
  /** What the books have more than the bank said, now. Zero while nothing changed. */
  difference_minor: flip(books - check.waitingMinor, everydaySign(type)) - check.balanceMinor,
  created_at: check.createdAt,
});

export const listChecks = async (scope: Scope) => (await checks(scope)).map(toCheck);

/** What the books say on a day, and what could explain another balance at the bank. */
export async function compare(scope: Scope, { account_id, date }: { account_id: string; date: string }) {
  const { db, entity } = scope;
  const account = (await usable(scope, [{ id: account_id, path: 'account_id', types: ['asset', 'liability'] }])).get(account_id)!;
  const onAccount = and(eq(t.bankLines.entityId, entity.id), eq(t.bankLines.accountId, account_id));
  const [ledger, [lines], [stated], [open], [last], [file]] = await Promise.all([
    balances(scope, date, account_id),
    db.select({ from: min(t.bankLines.date) }).from(t.bankLines).where(onAccount),
    db.select({ date: max(e.entryDate) }).from(e).innerJoin(jl, eq(jl.entryId, e.id))
      .where(and(eq(e.entityId, entity.id), inArray(e.kind, ['opening', 'adjustment']), eq(jl.accountId, account_id), lte(e.entryDate, date))),
    db.select({ lines: count(), amount: sum(t.bankLines.amountMinor).mapWith(Number) }).from(t.bankLines)
      .where(and(onAccount, isNull(t.bankLines.entryId), eq(t.bankLines.ignored, false), lte(t.bankLines.date, date))),
    db.select({ date: t.bankChecks.date, waiting: t.bankChecks.waiting }).from(t.bankChecks)
      .where(and(eq(t.bankChecks.entityId, entity.id), eq(t.bankChecks.accountId, account_id), lte(t.bankChecks.date, date))).orderBy(desc(t.bankChecks.date)).limit(1),
    db.select({ date: t.bankImports.closingDate, balance: t.bankImports.closingMinor }).from(t.bankImports)
      .where(and(eq(t.bankImports.entityId, entity.id), eq(t.bankImports.accountId, account_id), eq(t.bankImports.closingDate, date))).orderBy(desc(t.bankImports.id)).limit(1),
  ]);
  // Without any statement nothing is known about what the bank has. What a stated balance or an earlier check covers was settled then.
  const from = [stated?.date ?? '', last?.date ?? '', lines?.from ? dayBefore(lines.from) : ''].sort().at(-1)!;
  const undone = alias(e, 'undone');
  const unseen = and(
    eq(e.entityId, entity.id), eq(e.status, 'posted'), inArray(e.kind, KINDS), eq(jl.accountId, account_id), lte(e.entryDate, date),
    notExists(db.select({ id: undone.id }).from(undone).where(eq(undone.reversesEntryId, e.id))),
    notExists(db.select({ id: t.bankLines.id }).from(t.bankLines).where(and(eq(t.bankLines.entryId, e.id), eq(t.bankLines.accountId, account_id)))),
  );
  const columns = { id: e.id, kind: e.kind, date: e.entryDate, label: sql<string | null>`COALESCE(${e.payee}, ${e.description}, ${e.notes})`, amount_minor: jl.amountMinor };
  const [fresh, older] = !lines?.from ? [[], []] : await Promise.all([
    db.select(columns).from(e).innerJoin(jl, eq(jl.entryId, e.id)).where(and(unseen, gt(e.entryDate, from))).orderBy(desc(e.entryDate), desc(e.id)).limit(MOST),
    last?.waiting.length ? db.select(columns).from(e).innerJoin(jl, eq(jl.entryId, e.id)).where(and(unseen, lte(e.entryDate, from), inArray(e.id, last.waiting))).orderBy(desc(e.entryDate)) : [],
  ]);
  const sign = everydaySign(account.type);
  return {
    currency: account.currency,
    books_minor: flip(ledger.get(account_id)?.amount ?? 0, sign),
    /** What the last file of that day said. */
    bank_minor: file?.balance ?? null,
    /** Lines still to review, and what the balance becomes more by once they are added. */
    open_lines: open!.lines,
    open_minor: flip(open!.amount ?? 0, sign),
    unseen: [...fresh, ...older].slice(0, MOST).map(({ amount_minor, ...x }) => ({ ...x, effect_minor: flip(amount_minor, sign) })),
  };
}
const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);

/** Keeps that the books and the bank agree, apart from entries the bank doesn't have yet. */
export async function saveCheck(scope: Scope, input: { account_id: string; date: string; balance_minor: number; waiting: string[] }, op: Operation) {
  const { db, entity } = scope;
  const id = await once(scope, op, async () => {
    const account = (await usable(scope, [{ id: input.account_id, path: 'account_id', types: ['asset', 'liability'] }])).get(input.account_id)!;
    const waiting = [...new Set(input.waiting)];
    const [ledger, entries] = await Promise.all([
      balances(scope, input.date, account.id),
      waiting.length ? db.select({ id: e.id, amount: jl.amountMinor }).from(e).innerJoin(jl, eq(jl.entryId, e.id))
        .where(and(eq(e.entityId, entity.id), inArray(e.id, waiting), eq(jl.accountId, account.id), lte(e.entryDate, input.date))) : [],
    ]);
    if (new Set(entries.map((x) => x.id)).size !== waiting.length) throw invalid('waiting', 'Each must be a transaction on this account, up to that day');
    const later = entries.reduce((n, x) => n + x.amount, 0);
    if (flip((ledger.get(account.id)?.amount ?? 0) - later, everydaySign(account.type)) !== input.balance_minor) {
      throw new ApiError('balance_differs', 'Your books don’t come to this balance yet');
    }
    const id = newId();
    return {
      id, entityId: entity.id,
      statements: [
        db.delete(t.bankChecks).where(and(eq(t.bankChecks.entityId, entity.id), eq(t.bankChecks.accountId, account.id), eq(t.bankChecks.date, input.date))),
        db.insert(t.bankChecks).values({
          id, entityId: entity.id, accountId: account.id, date: input.date, balanceMinor: input.balance_minor, waiting, waitingMinor: later, createdBy: scope.userId, createdAt: nowIso(),
        }),
        audit(scope, 'bank.check', id, { after: input }),
      ],
    };
  });
  const [row] = await checks(scope, id);
  if (!row) throw notFound('Check');
  return toCheck(row);
}
