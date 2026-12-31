import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type RecurringRule } from '@/api/client';
import { useBooks, useRecurring, useWrite } from '@/api/queries';
import { TransactionDialog } from '@/components/TransactionDialog';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form';
import { Card, CategoryIcon, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { showDate } from '@/lib/dates';
import { money } from '@/lib/money';
import { every, planned } from '@/lib/recurring';

type Opened = { rule?: RecurringRule; due?: string };

/** How a rule is shown: its name, icon, account and amount. */
function useDescribe() {
  const { accounts, entity } = useBooks();
  const find = (id?: string | null) => accounts.find((a) => a.id === id);
  return (rule: RecurringRule) => {
    const p = planned(rule, rule.start_date, accounts);
    const category = find(p.splits[0]?.category_id);
    const transfer = p.kind === 'transfer';
    return {
      name: transfer ? `${find(p.account_id)?.name} → ${find(p.to_account_id)?.name}` : p.payee || `${category?.name}${p.splits.length > 1 ? ` +${p.splits.length - 1}` : ''}`,
      icon: transfer ? '⇄' : (category?.icon ?? null),
      color: category?.color ?? null,
      amount: `${p.kind === 'income' ? '+' : p.kind === 'expense' ? '−' : ''}${money(p.total_minor, p.currency)}`,
      income: p.kind === 'income',
      foreign: [p.account_id, p.to_account_id].some((id) => id && find(id)?.currency !== entity.base_currency),
    };
  };
}

export function Recurring() {
  const { entity, canPost } = useBooks();
  const recurring = useRecurring(entity.id);
  const describe = useDescribe();
  const [open, setOpen] = useState<Opened>();
  const rules = [...(recurring.data ?? [])].sort((a, b) => order(a).localeCompare(order(b)));
  const waiting = rules.flatMap((rule) => rule.waiting.map((w) => ({ rule, ...w }))).sort((a, b) => a.due_date.localeCompare(b.due_date));

  return (
    <div className="grid gap-4" aria-busy={recurring.isFetching}>
      <Title actions={canPost && <Button variant="outline" onClick={() => setOpen({})}><Plus /> Add recurring</Button>}>Recurring</Title>
      {recurring.error && !recurring.data ? <Card><LoadError error={recurring.error} retry={() => void recurring.refetch()} /></Card>
        : !recurring.data ? <Skeleton className="h-64" /> : (
          <>
            {waiting.length > 0 && (
              <Card>
                <h2 className="px-5 pt-5 text-sm font-semibold">Waiting for you</h2>
                <ul className="mt-2 divide-y">
                  {waiting.map((w) => <Waiting key={`${w.rule.id} ${w.due_date}`} {...w} onEdit={() => setOpen({ rule: w.rule, due: w.due_date })} />)}
                </ul>
              </Card>
            )}
            <Card>
              {!rules.length ? <Empty title="Nothing repeats yet">{canPost && 'Add rent, salary, subscriptions or a monthly transfer to savings once, and Myserly records them on time.'}</Empty> : (
                <ul className="divide-y">
                  {rules.map((rule) => {
                    const d = describe(rule);
                    return (
                      <li key={rule.id} className="relative flex items-center gap-3 px-5 py-3 text-sm first:rounded-t-2xl last:rounded-b-2xl hover:bg-muted/60">
                        <CategoryIcon icon={d.icon} color={d.color} />
                        <div className="min-w-0 flex-1">
                          <button type="button" onClick={() => setOpen({ rule })} className="block max-w-full truncate text-left font-medium after:absolute after:inset-0">{d.name}</button>
                          <p className="text-muted-foreground">
                            {every(`${rule.frequency}:${rule.interval}`)} · {rule.paused ? 'Paused' : rule.next_date ? `Next ${showDate(rule.next_date)}` : 'Ended'}
                            {!rule.auto_post && rule.next_date && !rule.paused && ' · Asks first'}
                          </p>
                        </div>
                        <span className={cn('font-medium tabular-nums', d.income && 'text-money-in', (rule.paused || !rule.next_date) && 'text-muted-foreground')}>{d.amount}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </>
        )}
      {open && <TransactionDialog {...open} repeating={!open.rule} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

/** Next date first, then the paused ones, then the ended ones. */
const order = (r: RecurringRule) => (r.next_date === null ? '3' : r.paused ? '2' : `1${r.next_date}`);

function Waiting({ rule, due_date, problem, onEdit }: { rule: RecurringRule; due_date: string; problem: string | null; onEdit: () => void }) {
  const { entity, canPost } = useBooks();
  const d = useDescribe()(rule);
  const [key] = useState(newKey);
  const add = useWrite(entity.id, () => api.confirmDate(entity.id, rule.id, due_date, {}, key), () => { toast.success('Added'); });
  const skip = useWrite(entity.id, () => api.skipDate(entity.id, rule.id, due_date), () => { toast.success('Skipped'); });
  const busy = add.isPending || skip.isPending;
  const label = `${d.name}, ${showDate(due_date)}`;
  // As planned isn't good enough when it failed before, or when the exchange rate has to be entered.
  const asPlanned = !problem && !d.foreign;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 text-sm">
      <CategoryIcon icon={d.icon} color={d.color} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{d.name}</p>
        <p className="text-muted-foreground">{showDate(due_date)}</p>
      </div>
      <span className={cn('font-medium tabular-nums', d.income && 'text-money-in')}>{d.amount}</span>
      {canPost && (
        <div className="flex justify-end gap-2 max-sm:w-full">
          <Button variant="ghost" size="sm" disabled={busy} aria-label={`Skip ${label}`} onClick={() => skip.mutate(undefined)}>Skip</Button>
          <Button variant={asPlanned ? 'outline' : 'default'} size="sm" disabled={busy} aria-label={`${asPlanned ? 'Edit' : 'Review'} ${label}`} onClick={onEdit}>{asPlanned ? 'Edit' : 'Review'}</Button>
          {asPlanned && <Button size="sm" busy={add.isPending} disabled={busy} aria-label={`Add ${label}`} onClick={() => add.mutate(undefined)}>Add</Button>}
        </div>
      )}
      {problem && <p className="w-full text-destructive">Couldn’t be added automatically: {problem}</p>}
      {(add.error ?? skip.error) && <div className="w-full"><FormError error={add.error ?? skip.error} /></div>}
    </li>
  );
}
