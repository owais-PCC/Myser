import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api, type BudgetInput } from '@/api/client';
import { useBooks, useBudgets, useWrite } from '@/api/queries';
import { accountOptions } from '@/components/accountOptions';
import { MonthNav, useMonth } from '@/components/MonthNav';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError, Input } from '@/components/ui/form';
import { Card, CategoryIcon, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { addMonths, monthRange, showMonth } from '@/lib/dates';
import { money, toMinor, toText } from '@/lib/money';

type Used = { budget_minor: number; spent_minor: number; remaining_minor: number };

/** The bar only helps the eye: the text next to it says the same. */
const Meter = ({ budget_minor, spent_minor, remaining_minor }: Used) => (
  <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
    <div className={cn('h-full rounded-r-full', remaining_minor < 0 ? 'bg-destructive' : 'bg-chart-spending')}
      style={{ width: `${remaining_minor < 0 ? 100 : budget_minor ? Math.max((spent_minor / budget_minor) * 100, 0) : 0}%` }} />
  </div>
);

const Left = ({ used, currency, className }: { used: Used; currency: string; className?: string }) => (
  <span className={cn('font-medium tabular-nums', used.remaining_minor < 0 && 'text-destructive', className)}>
    {money(Math.abs(used.remaining_minor), currency)} {used.remaining_minor < 0 ? 'over' : 'left'}
  </span>
);

/** `category`: an id, null for the overall limit, or undefined to choose one. */
type Editing = { category?: string | null; amount?: number };

export function Budgets() {
  const { entity, accounts, ownOnly, ...rights } = useBooks();
  // Someone who only sees their own entries sees what is left, but doesn't set it.
  const canPost = rights.canPost && !ownOnly;
  const currency = entity.base_currency;
  const { month, thisMonth } = useMonth();
  const range = monthRange(month);
  const budgets = useBudgets(entity.id, month);
  const [editing, setEditing] = useState<Editing>();
  const b = budgets.data;
  const taken = b?.categories.map((c) => c.account_id) ?? [];
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';

  return (
    <div className="grid gap-4" aria-busy={budgets.isFetching}>
      <Title actions={<MonthNav last={addMonths(thisMonth, 12)} />}>Budgets</Title>
      {budgets.error && !b ? <Card><LoadError error={budgets.error} retry={() => void budgets.refetch()} /></Card>
        : !b ? <><Skeleton className="h-36" /><Skeleton className="h-64" /></> : (
          <>
            <Card className="grid gap-3 p-5">
              <div className="flex min-h-10 items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">Monthly limit</h2>
                {canPost && (b.overall
                  ? <Button variant="ghost" size="icon" aria-label="Edit monthly limit" onClick={() => setEditing({ category: null, amount: b.overall!.budget_minor })}><Pencil /></Button>
                  : <Button variant="outline" size="sm" onClick={() => setEditing({ category: null })}><Plus /> Set limit</Button>)}
              </div>
              {b.overall ? (
                <>
                  <p className="text-2xl font-semibold tracking-tight"><Left used={b.overall} currency={currency} className="font-semibold" /></p>
                  <Meter {...b.overall} />
                  <p className="text-sm text-muted-foreground">{money(b.overall.spent_minor, currency)} spent of {money(b.overall.budget_minor, currency)}</p>
                </>
              ) : <p className="text-sm text-muted-foreground">No limit on all your spending together. You have spent {money(b.spending_minor, currency)} in {showMonth(month)}.</p>}
            </Card>

            <Card>
              <div className="flex min-h-14 items-center justify-between gap-3 px-5 pt-3">
                <h2 className="text-sm font-semibold">By category</h2>
                {canPost && <Button variant="outline" size="sm" onClick={() => setEditing({})}><Plus /> Add budget</Button>}
              </div>
              {!b.categories.length ? <Empty title="No category budgets">{canPost && 'Set one for anything you want to keep an eye on. You don’t need one for every category.'}</Empty> : (
                <>
                  <ul className="divide-y">
                    {b.categories.map((c) => {
                      const category = accounts.find((a) => a.id === c.account_id);
                      return (
                        <li key={c.account_id} className="flex items-center gap-3 py-3 pr-3 pl-5 text-sm">
                          <CategoryIcon icon={category?.icon ?? null} color={category?.color ?? null} />
                          <div className="grid min-w-0 flex-1 gap-1.5">
                            <div className="flex justify-between gap-3">
                              <Link to={`../transactions?from=${range.from}&to=${range.to}&account=${c.account_id}`} className="truncate font-medium underline-offset-4 hover:underline">{category?.name}</Link>
                              <Left used={c} currency={currency} className="shrink-0" />
                            </div>
                            <Meter {...c} />
                            <p className="text-muted-foreground">{money(c.spent_minor, currency)} of {money(c.budget_minor, currency)}</p>
                          </div>
                          {canPost && <Button variant="ghost" size="icon" aria-label={`Edit budget for ${category?.name}`} onClick={() => setEditing({ category: c.account_id, amount: c.budget_minor })}><Pencil /></Button>}
                        </li>
                      );
                    })}
                  </ul>
                  <dl className="grid gap-1 border-t px-5 py-4 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">All category budgets</dt><dd className="tabular-nums">{money(b.categories_budget_minor, currency)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Spent in other categories</dt><dd className="tabular-nums">{money(b.unbudgeted_spending_minor, currency)}</dd></div>
                  </dl>
                </>
              )}
            </Card>
          </>
        )}
      {editing && <BudgetDialog {...editing} title={editing.category === null ? 'Monthly limit' : editing.category ? `Budget: ${name(editing.category)}` : 'Add budget'}
        month={month} taken={taken} onClose={() => setEditing(undefined)} />}
    </div>
  );
}

function BudgetDialog({ category, amount, title, month, taken, onClose }: Editing & { title: string; month: string; taken: string[]; onClose: () => void }) {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  const [chosen, setChosen] = useState('');
  const [text, setText] = useState(amount === undefined ? '' : toText(amount, currency));
  const [checked, setChecked] = useState(false);
  const minor = toMinor(text, currency);
  const account_id = category === undefined ? chosen : category;
  const save = useWrite(entity.id, (amount_minor: BudgetInput['amount_minor']) => api.setBudget(entity.id, { month, account_id, amount_minor }), () => {
    toast.success('Budget saved');
    onClose();
  });
  const bad = { amount: minor === null || minor < 0, category: account_id === '' };
  return (
    <Dialog title={title} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (!bad.amount && !bad.category) save.mutate(minor);
      }}>
        {category === undefined && (
          <Select label="Category" value={chosen} onChange={setChosen} error={checked && bad.category ? 'Choose a category' : null}>
            <option value="">Choose</option>
            {accountOptions({ accounts: accounts.filter((a) => !taken.includes(a.id)), type: 'expense' })}
          </Select>
        )}
        <Input label={`Amount per month (${currency})`} value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" autoComplete="off" autoFocus={category !== undefined}
          error={checked && bad.amount ? 'Enter an amount' : null} hint={`Applies from ${showMonth(month)} until you change it. Earlier months stay as they are.`} />
        <FormError error={save.error} />
        <div className="flex justify-between gap-2">
          {amount !== undefined ? <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>Remove from {showMonth(month)}</Button> : <span />}
          <Button type="submit" busy={save.isPending}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}
