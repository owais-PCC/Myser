import { and, eq, gte, inArray, lte, sql, sum as sqlSum } from 'drizzle-orm';
import type { Scope } from '../db/client.ts';
import { accounts, journalLines } from '../db/schema.ts';
import { monthsBetween } from '../lib/periods.ts';
import { todayIn } from '../lib/util.ts';

/** Income, spending and net worth in the entity's currency. */
export async function getSummary({ db, entity, sees, userId }: Scope, { from, to }: { from: string; to: string }) {
  const months = monthsBetween({ from, to });
  const today = todayIn(entity.timezone);
  const month = sql<string>`substr(${journalLines.entryDate}, 1, 7)`;
  const total = sqlSum(journalLines.baseMinor).mapWith(Number);
  const mine = sees === 'own'
    ? sql`EXISTS (SELECT 1 FROM journal_entries j LEFT JOIN journal_entries o ON o.id = j.reverses_entry_id WHERE j.id = ${journalLines.entryId} AND COALESCE(o.created_by, j.created_by) = ${userId})`
    : undefined;
  const lines = () => and(mine, eq(journalLines.entityId, entity.id), eq(accounts.entityId, entity.id));

  const [flows, worth] = await Promise.all([
    db.select({ id: accounts.id, type: accounts.type, month, total }).from(journalLines)
      .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
      .where(and(lines(), inArray(accounts.type, ['income', 'expense']), gte(journalLines.entryDate, from), lte(journalLines.entryDate, to)))
      .groupBy(accounts.id, month),
    mine ? [] : db.select({ total }).from(journalLines)
      .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
      .where(and(lines(), inArray(accounts.type, ['asset', 'liability']), lte(journalLines.entryDate, to < today ? to : today))),
  ]);

  const byMonth = new Map(months.map((m) => [m, { month: m, income_minor: 0, spending_minor: 0 }]));
  const byCategory = new Map<string, { account_id: string; type: 'income' | 'expense'; amount_minor: number }>();
  for (const f of flows) {
    if (f.type !== 'income' && f.type !== 'expense') continue;
    const amount = f.type === 'income' ? -f.total! : f.total!; // income is stored as credit (negative)
    if (amount === 0) continue; // everything in it was corrected or voided
    byMonth.get(f.month)![f.type === 'income' ? 'income_minor' : 'spending_minor'] += amount;
    const category = byCategory.get(f.id) ?? { account_id: f.id, type: f.type, amount_minor: 0 };
    category.amount_minor += amount;
    byCategory.set(f.id, category);
  }
  const all = [...byMonth.values()];
  const income = all.reduce((a, m) => a + m.income_minor, 0);
  const spending = all.reduce((a, m) => a + m.spending_minor, 0);
  return {
    from,
    to,
    income_minor: income,
    spending_minor: spending,
    saved_minor: income - spending,
    net_worth_minor: worth[0]?.total ?? 0,
    categories: [...byCategory.values()].filter((c) => c.amount_minor !== 0).sort((a, b) => b.amount_minor - a.amount_minor),
    months: all,
  };
}
