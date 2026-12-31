import { and, eq, gte, inArray, lte, sql, sum as sqlSum } from 'drizzle-orm';
import type { Scope } from '../db/client.ts';
import { accounts, journalLines } from '../db/schema.ts';
import { invalid } from '../lib/errors.ts';
import { todayIn } from '../lib/util.ts';

const MAX_MONTHS = 60;

function monthsBetween(from: string, to: string): string[] {
  const [year, month] = from.split('-').map(Number) as [number, number];
  const last = to.slice(0, 7);
  const months: string[] = [];
  for (let i = month - 1; ; i++) {
    const key = `${year + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
    if (key > last) return months;
    if (months.length === MAX_MONTHS) throw invalid('to', `At most ${MAX_MONTHS} months at a time`);
    months.push(key);
  }
}

/** Income, spending and net worth in the entity's currency. */
export async function getSummary({ db, entity }: Scope, { from, to }: { from: string; to: string }) {
  if (from > to) throw invalid('to', 'Must not be before from');
  const months = monthsBetween(from, to);
  const today = todayIn(entity.timezone);
  const month = sql<string>`substr(${journalLines.entryDate}, 1, 7)`;
  const total = sqlSum(journalLines.baseMinor).mapWith(Number);
  const lines = () => and(eq(journalLines.entityId, entity.id), eq(accounts.entityId, entity.id));

  const [flows, worth] = await Promise.all([
    db.select({ id: accounts.id, type: accounts.type, month, total }).from(journalLines)
      .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
      .where(and(lines(), inArray(accounts.type, ['income', 'expense']), gte(journalLines.entryDate, from), lte(journalLines.entryDate, to)))
      .groupBy(accounts.id, month),
    db.select({ total }).from(journalLines)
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
  return {
    from,
    to,
    income_minor: all.reduce((a, m) => a + m.income_minor, 0),
    spending_minor: all.reduce((a, m) => a + m.spending_minor, 0),
    net_worth_minor: worth[0]?.total ?? 0,
    categories: [...byCategory.values()].filter((c) => c.amount_minor !== 0).sort((a, b) => b.amount_minor - a.amount_minor),
    months: all,
  };
}
