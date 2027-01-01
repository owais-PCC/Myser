import { and, asc, eq, gte, inArray, lte, sql, sum as sqlSum } from 'drizzle-orm';
import type { Scope } from '../db/client.ts';
import { accounts, journalLines } from '../db/schema.ts';
import { monthEnd, monthsBetween, previousPeriod } from '../lib/periods.ts';
import { todayIn } from '../lib/util.ts';

type Period = { from: string; to: string };

const month = sql<string>`substr(${journalLines.entryDate}, 1, 7)`;
const total = sqlSum(journalLines.baseMinor).mapWith(Number);
const add = (a: number, b: number) => a + b;

/** What each account of these types gained per month, in the entity's currency and as the ledger stores it. */
const monthly = ({ db, entity }: Scope, types: ('asset' | 'liability' | 'income' | 'expense')[], { from, to }: Partial<Period>) =>
  db.select({ id: accounts.id, type: accounts.type, deductible: accounts.deductible, month, total }).from(journalLines)
    .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
    .where(and(
      eq(journalLines.entityId, entity.id), eq(accounts.entityId, entity.id), inArray(accounts.type, types),
      from ? gte(journalLines.entryDate, from) : undefined, to ? lte(journalLines.entryDate, to) : undefined,
    ))
    .groupBy(accounts.id, month).orderBy(asc(accounts.sortOrder), asc(accounts.id), month);

/** Income and spending per category and month, compared with the period before. */
export async function incomeAndSpending(scope: Scope, period: Period) {
  const months = monthsBetween(period);
  const before = previousPeriod(period);
  const [now, then] = await Promise.all([
    monthly(scope, ['income', 'expense'], period), monthly(scope, ['income', 'expense'], before),
  ]);

  const section = (type: 'income' | 'expense', only: (row: { deductible: boolean }) => boolean = () => true) => {
    const sign = type === 'income' ? -1 : 1; // income is stored as credit (negative)
    const rows = new Map<string, { account_id: string; total_minor: number; previous_minor: number; months: number[] }>();
    const row = (id: string) => {
      const found = rows.get(id) ?? { account_id: id, total_minor: 0, previous_minor: 0, months: months.map(() => 0) };
      rows.set(id, found);
      return found;
    };
    for (const f of now.filter((f) => f.type === type && f.total && only(f))) {
      const r = row(f.id);
      r.months[months.indexOf(f.month)]! += f.total! * sign;
      r.total_minor += f.total! * sign;
    }
    for (const f of then.filter((f) => f.type === type && f.total && only(f))) row(f.id).previous_minor += f.total! * sign;
    const categories = [...rows.values()].sort((a, b) => b.total_minor - a.total_minor || b.previous_minor - a.previous_minor);
    return {
      total_minor: categories.map((c) => c.total_minor).reduce(add, 0),
      previous_minor: categories.map((c) => c.previous_minor).reduce(add, 0),
      months: months.map((_, i) => categories.map((c) => c.months[i]!).reduce(add, 0)),
      categories,
    };
  };

  const [income, spending] = [section('income'), section('expense')];
  return {
    ...period,
    previous: before,
    months,
    income,
    spending,
    /** The part of spending in categories marked as tax-deductible now, whenever it was spent. */
    deductible: section('expense', (row) => row.deductible),
    saved: {
      total_minor: income.total_minor - spending.total_minor,
      previous_minor: income.previous_minor - spending.previous_minor,
      months: months.map((_, i) => income.months[i]! - spending.months[i]!),
    },
  };
}

/** What was owned and owed at the end of each month, or today for the current one. */
export async function netWorth(scope: Scope, period: Period) {
  const today = todayIn(scope.entity.timezone);
  const months = monthsBetween(period).filter((m) => `${m}-01` <= today);
  const last = period.to < today ? period.to : today;
  const dates = months.map((m) => (monthEnd(m) < last ? monthEnd(m) : last));
  // Everything ever posted up to then, because a balance is the sum of all of it.
  const changes = dates.length ? await monthly(scope, ['asset', 'liability'], { to: last }) : [];

  const rows = new Map<string, { account_id: string; type: 'asset' | 'liability'; balances: number[] }>();
  for (const c of changes) {
    const type = c.type as 'asset' | 'liability';
    const row = rows.get(c.id) ?? { account_id: c.id, type, balances: dates.map(() => 0) };
    rows.set(c.id, row);
    months.forEach((m, i) => {
      if (c.month <= m) row.balances[i]! += type === 'asset' ? c.total! : -c.total!;
    });
  }
  const list = [...rows.values()].filter((r) => r.balances.some((b) => b !== 0));
  const sum = (type: string, i: number) => list.filter((r) => r.type === type).map((r) => r.balances[i]!).reduce(add, 0);
  return {
    ...period,
    points: dates.map((date, i) => {
      const [owned, owed] = [sum('asset', i), sum('liability', i)];
      return { date, owned_minor: owned, owed_minor: owed, net_worth_minor: owned - owed };
    }),
    accounts: list,
  };
}
