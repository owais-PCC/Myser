import { api, type Account, type Transaction, type TransactionFilter } from '@/api/client';
import { toText } from './money';

type Cell = string | number | null | undefined;

function cell(value: Cell) {
  if (typeof value === 'number') return String(value);
  let text = value ?? '';
  // Spreadsheets run text that starts like a formula. Amounts are passed as `amount`, so real numbers aren't touched.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** An exact amount, without currency symbol or thousands separators. */
export class Amount {
  constructor(readonly minor: number, readonly currency: string) {}
}

export const toCsv = (rows: (Cell | Amount)[][]) =>
  rows.map((row) => row.map((c) => (c instanceof Amount ? toText(c.minor, c.currency) : cell(c))).join(',')).join('\r\n');

export function download(name: string, csv: string) {
  // The mark at the start makes Excel read it as UTF-8, so Urdu names survive.
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]/g, '-')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function transactionRows(transactions: Transaction[], accounts: Account[], base: string): (Cell | Amount)[][] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const name = (id: string | null) => (id ? byId.get(id)?.name : '');
  return [
    ['Date', 'Type', 'Payee', 'Category', 'Account', 'To account', 'Currency', 'Amount', 'Received', 'Received currency', `Whole transaction in ${base}`, 'Notes', 'Transaction'],
    ...transactions.flatMap((t) => {
      // One row per split. The whole transaction's worth is on the first only, so the column can be added up.
      const parts = t.splits.length ? t.splits.map((s) => ({ category: name(s.category_id), minor: s.amount_minor })) : [{ category: '', minor: t.total_minor }];
      return parts.map((p, i): (Cell | Amount)[] => {
        const received = t.to_account_id && t.received_minor !== null ? byId.get(t.to_account_id)?.currency : undefined;
        return [
          t.date, t.kind === 'payment' ? `payment ${t.direction}` : t.kind, t.hidden ? 'Private expense' : t.payee, p.category, name(t.account_id), name(t.to_account_id), t.currency, new Amount(p.minor, t.currency),
          received && new Amount(t.received_minor!, received), received, i === 0 ? new Amount(t.base_total_minor, base) : '', t.notes ?? t.description, t.id,
        ];
      });
    }),
  ];
}

export async function allTransactions(entityId: string, filter: TransactionFilter): Promise<Transaction[]> {
  const all: Transaction[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.transactions(entityId, { ...filter, limit: 200 }, cursor);
    all.push(...page.data);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return all;
}
