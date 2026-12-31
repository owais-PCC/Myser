import { Paperclip } from 'lucide-react';
import { useState } from 'react';
import type { Transaction } from '@/api/client';
import { useBooks } from '@/api/queries';
import { cn } from '@/lib/cn';
import { showDate } from '@/lib/dates';
import { money } from '@/lib/money';
import { PaymentDetails } from './Payment';
import { TransactionDialog } from './TransactionDialog';
import { CategoryIcon } from './ui/misc';

const PAYMENTS = { invoice: 'Invoice payment', bill: 'Bill payment', credit_note: 'Refund paid', vendor_credit: 'Refund received' };

export function TransactionTable({ transactions }: { transactions: Transaction[] }) {
  const { accounts } = useBooks();
  const [open, setOpen] = useState<Transaction>();
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const name = (id: string | null) => (id && byId.get(id)?.name) || '';

  return (
    <>
      <table className="w-full table-fixed text-sm">
        <thead className="border-b text-left text-muted-foreground max-md:hidden">
          <tr>
            <th scope="col" className="w-32 py-2.5 pl-5 font-medium">Date</th>
            <th scope="col" className="py-2.5 font-medium">Details</th>
            <th scope="col" className="w-1/5 py-2.5 font-medium">Category</th>
            <th scope="col" className="w-1/5 py-2.5 font-medium">Account</th>
            <th scope="col" className="w-36 py-2.5 pr-5 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {transactions.map((t) => {
            const category = byId.get(t.splits[0]?.category_id ?? '');
            const what = t.kind === 'transfer' ? 'Transfer' : t.kind === 'payment' ? PAYMENTS[t.documents[0]?.type ?? 'invoice'] : t.splits.length > 1 ? `${category?.name} +${t.splits.length - 1}` : category?.name;
            const where = t.kind === 'transfer' ? `${name(t.account_id)} → ${name(t.to_account_id)}` : name(t.account_id);
            return (
              <tr key={t.id} className="relative hover:bg-muted/60">
                <td className="py-3 pl-5 text-muted-foreground max-md:hidden">{showDate(t.date)}</td>
                <td className="py-3 max-md:pl-4">
                  <div className="flex items-center gap-3">
                    <CategoryIcon icon={t.kind === 'transfer' ? '⇄' : t.kind === 'payment' ? '🧾' : (category?.icon ?? null)} color={category?.color ?? null} />
                    <div className="min-w-0">
                      {/* Stretched over the whole row, so the row is one target for mouse, touch and keyboard. */}
                      <button type="button" onClick={() => setOpen(t)} className="flex max-w-full items-center gap-1.5 text-left font-medium after:absolute after:inset-0">
                        <span className="truncate">{t.payee || t.description || what}</span>
                        {t.receipts.length > 0 && <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="Has a receipt" />}
                      </button>
                      <p className="truncate text-muted-foreground md:hidden">{showDate(t.date)} · {where}</p>
                      {t.notes && <p className="truncate text-muted-foreground max-md:hidden">{t.notes}</p>}
                    </div>
                  </div>
                </td>
                <td className="truncate py-3 pr-3 max-md:hidden">{what}</td>
                <td className="truncate py-3 pr-3 text-muted-foreground max-md:hidden">{where}</td>
                <td className={cn('w-32 py-3 pr-4 text-right font-medium tabular-nums md:pr-5', t.direction === 'in' && 'text-money-in')}>
                  {{ in: '+', out: '−', between: '' }[t.direction]}{money(t.total_minor, t.currency)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {open?.kind === 'payment' ? <PaymentDetails payment={open} onClose={() => setOpen(undefined)} /> : open && <TransactionDialog key={open.id} transaction={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}
