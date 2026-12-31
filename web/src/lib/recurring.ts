import type { Account, RecurringRule, Transaction } from '@/api/client';

/** The repeats offered in the form, as frequency:interval. */
export const REPEATS = ['daily:1', 'weekly:1', 'weekly:2', 'monthly:1', 'monthly:3', 'monthly:6', 'yearly:1'];
const UNITS: Record<string, string> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

/** "monthly:3" as "Every 3 months". */
export function every(repeat: string): string {
  const [frequency, interval] = repeat.split(':') as [string, string];
  return interval === '1' ? `Every ${UNITS[frequency]}` : `Every ${interval} ${UNITS[frequency]}s`;
}

type Planned = Pick<Transaction, 'kind' | 'date' | 'account_id' | 'to_account_id' | 'currency' | 'payee' | 'description' | 'notes' | 'total_minor' | 'splits'>
  & { received_minor: number | null; base_total_minor: number | null };

/** What a rule records on a date, in the shape of a transaction. */
export function planned(rule: RecurringRule, date: string, accounts: Account[]): Planned {
  const { transaction: tx, transfer } = rule;
  const currency = (id: string) => accounts.find((a) => a.id === id)?.currency ?? '';
  const shared = (e: { description?: string; notes?: string; base_total_minor?: number }) =>
    ({ date, description: e.description ?? null, notes: e.notes ?? null, base_total_minor: e.base_total_minor ?? null });
  if (transfer) {
    return {
      ...shared(transfer), kind: 'transfer', account_id: transfer.from_account_id, to_account_id: transfer.to_account_id, currency: currency(transfer.from_account_id),
      payee: null, total_minor: transfer.amount_minor, received_minor: transfer.received_minor ?? transfer.amount_minor, splits: [],
    };
  }
  return {
    ...shared(tx!), kind: tx!.kind, account_id: tx!.account_id, to_account_id: null, currency: currency(tx!.account_id),
    payee: tx!.payee ?? null, total_minor: tx!.splits.reduce((sum, s) => sum + s.amount_minor, 0), received_minor: null, splits: tx!.splits,
  };
}
