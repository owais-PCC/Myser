import { and, desc, eq, isNull, lte, sql, sum as sqlSum } from 'drizzle-orm';
import { audit, commit, type Scope } from '../db/client.ts';
import { accounts, budgets, journalLines } from '../db/schema.ts';
import { invalid } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { usable } from './accounts.ts';

/** Each budget in force in the month, with what was spent against it. */
export async function getBudgets({ db, entity }: Scope, month: string) {
  const [rows, spent] = await Promise.all([
    db.select().from(budgets)
      .where(and(eq(budgets.entityId, entity.id), lte(budgets.fromMonth, month)))
      .orderBy(desc(budgets.fromMonth)),
    db.select({ id: accounts.id, total: sqlSum(journalLines.baseMinor).mapWith(Number) }).from(journalLines)
      .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
      .where(and(
        eq(journalLines.entityId, entity.id), eq(accounts.entityId, entity.id), eq(accounts.type, 'expense'),
        sql`${journalLines.entryDate} BETWEEN ${`${month}-01`} AND ${`${month}-31`}`,
      ))
      .groupBy(accounts.id),
  ]);
  const byCategory = new Map(spent.map((s) => [s.id, s.total ?? 0]));
  const all = spent.reduce((sum, s) => sum + (s.total ?? 0), 0);

  const latest = new Map<string | null, (typeof rows)[number]>();
  for (const row of rows) if (!latest.has(row.accountId)) latest.set(row.accountId, row);
  const active = [...latest.values()].flatMap((row) => {
    if (row.amountMinor === null) return [];
    const used = row.accountId ? (byCategory.get(row.accountId) ?? 0) : all;
    return [{ account_id: row.accountId, from_month: row.fromMonth, budget_minor: row.amountMinor, spent_minor: used, remaining_minor: row.amountMinor - used }];
  });
  const categories = active.flatMap((a) => (a.account_id ? [{ ...a, account_id: a.account_id }] : []))
    .sort((a, b) => b.budget_minor - a.budget_minor || (a.account_id < b.account_id ? -1 : 1));
  const overall = active.find((a) => a.account_id === null);
  return {
    month,
    spending_minor: all,
    overall: overall ? { from_month: overall.from_month, budget_minor: overall.budget_minor, spent_minor: all, remaining_minor: overall.remaining_minor } : null,
    categories,
    categories_budget_minor: categories.reduce((sum, c) => sum + c.budget_minor, 0),
    unbudgeted_spending_minor: all - categories.reduce((sum, c) => sum + c.spent_minor, 0),
  };
}

/** Sets an amount from a month onward, until a later month has its own. Null ends the budget there. */
export async function setBudget(scope: Scope, input: { month: string; account_id: string | null; amount_minor: number | null }) {
  const { db, entity } = scope;
  const { month, account_id: accountId, amount_minor: amountMinor } = input;
  if (accountId && amountMinor !== null) await usable(scope, [{ id: accountId, path: 'account_id', types: ['expense'] }]);
  const target = accountId ? eq(budgets.accountId, accountId) : isNull(budgets.accountId);
  if (amountMinor === null) {
    // Also reached for an archived category, whose budget can still be ended.
    const [any] = await db.select({ id: budgets.id }).from(budgets).where(and(eq(budgets.entityId, entity.id), target)).limit(1);
    if (!any) throw invalid('amount_minor', 'There is no budget to end');
  }
  const now = nowIso();
  await commit(db, [
    db.insert(budgets).values({ id: newId(), entityId: entity.id, accountId, fromMonth: month, amountMinor, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: accountId ? [budgets.entityId, budgets.accountId, budgets.fromMonth] : [budgets.entityId, budgets.fromMonth],
        targetWhere: accountId ? sql`account_id IS NOT NULL` : sql`account_id IS NULL`,
        set: { amountMinor, updatedAt: now },
      }),
    audit(scope, 'budget.set', accountId ?? entity.id, { after: input }),
  ]);
  return getBudgets(scope, month);
}
