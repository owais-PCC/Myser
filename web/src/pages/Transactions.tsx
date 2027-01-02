import { useMutation } from '@tanstack/react-query';
import { Download, Repeat } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useBooks, useTransactions } from '@/api/queries';
import { accountOptions } from '@/components/accountOptions';
import { TransactionTable } from '@/components/TransactionTable';
import { Button, buttonVariants } from '@/components/ui/button';
import { DateInput } from '@/components/ui/date-input';
import { Input } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { Card, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { useFilters } from '@/lib/filters';
import { allTransactions, download, toCsv, transactionRows } from '@/lib/csv';

const FILTERS = ['q', 'kind', 'account', 'from', 'to'] as const;

/** Filters live in the address, so a filtered list can be bookmarked and Back works. */
export function Transactions() {
  const { entity, accounts, canPost, ownOnly } = useBooks();
  const { value, set, typed, setTyped, filtered, clear } = useFilters(FILTERS);
  const filter = { q: value('q'), kind: value('kind'), account_id: value('account'), from: value('from'), to: value('to') };
  const list = useTransactions(entity.id, { ...filter, limit: 50 });
  const save = useMutation({
    mutationFn: () => allTransactions(entity.id, filter),
    onSuccess: (all) => download(`${entity.name} transactions`, toCsv(transactionRows(all, accounts, entity.base_currency))),
    onError: (error) => toast.error(error.message),
  });
  const rows = list.data?.pages.flatMap((p) => p.data);

  return (
    <div className="grid gap-4">
      <Title actions={(<>
        <Link to="../recurring" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'md:hidden', ownOnly && 'hidden')}><Repeat /> Recurring</Link>
        <Button variant="outline" size="sm" busy={save.isPending} disabled={!rows?.length} onClick={() => save.mutate()}>
          <Download /> {filtered ? 'Download these' : 'Download all'}
        </Button>
      </>)}>Transactions</Title>
      <Card className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-5">
        <Input label="Search" type="search" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder="Payee or notes" className="max-lg:col-span-2" />
        <Select label="Type" value={value('kind')} onChange={(v) => set('kind', v)}>
          <option value="">All</option><option value="expense">Expenses</option><option value="income">Income</option>{!ownOnly && <option value="transfer">Transfers</option>}
          {!ownOnly && entity.kind === 'business' && <option value="payment">Payments</option>}
        </Select>
        <Select label="Account or category" value={value('account')} onChange={(v) => set('account', v)}>
          <option value="">All</option>
          <optgroup label="Accounts">{accountOptions({ accounts, type: 'money', selected: value('account') })}</optgroup>
          <optgroup label="Spending">{accountOptions({ accounts, type: 'expense', selected: value('account') })}</optgroup>
          <optgroup label="Income">{accountOptions({ accounts, type: 'income', selected: value('account') })}</optgroup>
        </Select>
        <DateInput label="From" value={value('from')} max={value('to') || undefined} onChange={(v) => set('from', v)} />
        <DateInput label="To" value={value('to')} min={value('from') || undefined} onChange={(v) => set('to', v)} />
      </Card>
      <Card className="overflow-hidden" aria-busy={list.isFetching}>
        {list.error && !rows ? <LoadError error={list.error} retry={() => void list.refetch()} />
          : !rows ? <div className="grid gap-3 p-5">{[1, 2, 3, 4].map((n) => <Skeleton key={n} className="h-10" />)}</div>
            : rows.length ? <TransactionTable transactions={rows} />
              : filtered ? <Empty title="Nothing matches these filters"><Button variant="outline" onClick={clear}>Clear filters</Button></Empty>
                : <Empty title="Nothing recorded yet">{canPost && 'Use “Add” to record your first expense or income.'}</Empty>}
        {list.hasNextPage && (
          <div className="border-t p-3 text-center">
            <Button variant="ghost" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show more</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
