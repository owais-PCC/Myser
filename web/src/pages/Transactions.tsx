import { useMutation } from '@tanstack/react-query';
import { Download, Repeat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useBooks, useTransactions } from '@/api/queries';
import { AccountOptions } from '@/components/AccountOptions';
import { TransactionTable } from '@/components/TransactionTable';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { Card, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { allTransactions, download, toCsv, transactionRows } from '@/lib/csv';

const FILTERS = ['q', 'kind', 'account', 'from', 'to'] as const;

/** Filters live in the address, so a filtered list can be bookmarked and Back works. */
export function Transactions() {
  const { entity, accounts, canPost } = useBooks();
  const [params, setParams] = useSearchParams();
  const value = (name: (typeof FILTERS)[number]) => params.get(name) ?? '';
  const set = (name: string, v: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (v) next.set(name, v);
    else next.delete(name);
    return next;
  }, { replace: true });

  // Search after a short pause instead of on every letter.
  const q = value('q');
  const [typed, setTyped] = useState(q);
  useEffect(() => setTyped(q), [q]);
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => set('q', typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const filter = { q, kind: value('kind'), account_id: value('account'), from: value('from'), to: value('to') };
  const list = useTransactions(entity.id, { ...filter, limit: 50 });
  const save = useMutation({
    mutationFn: () => allTransactions(entity.id, filter),
    onSuccess: (all) => download(`${entity.name} transactions`, toCsv(transactionRows(all, accounts, entity.base_currency))),
    onError: (error) => toast.error(error.message),
  });
  const rows = list.data?.pages.flatMap((p) => p.data);
  const filtered = FILTERS.some((name) => value(name));

  return (
    <div className="grid gap-4">
      <Title actions={(<>
        <Link to="../recurring" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'md:hidden')}><Repeat /> Recurring</Link>
        <Button variant="outline" size="sm" busy={save.isPending} disabled={!rows?.length} onClick={() => save.mutate()}>
          <Download /> {filtered ? 'Download these' : 'Download all'}
        </Button>
      </>)}>Transactions</Title>
      <Card className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-5">
        <Input label="Search" type="search" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder="Payee or notes" className="max-lg:col-span-2" />
        <Select label="Type" value={value('kind')} onChange={(e) => set('kind', e.target.value)}>
          <option value="">All</option><option value="expense">Expenses</option><option value="income">Income</option><option value="transfer">Transfers</option>
        </Select>
        <Select label="Account or category" value={value('account')} onChange={(e) => set('account', e.target.value)}>
          <option value="">All</option>
          <optgroup label="Accounts"><AccountOptions accounts={accounts} type="money" selected={value('account')} /></optgroup>
          <optgroup label="Spending"><AccountOptions accounts={accounts} type="expense" selected={value('account')} /></optgroup>
          <optgroup label="Income"><AccountOptions accounts={accounts} type="income" selected={value('account')} /></optgroup>
        </Select>
        <Input label="From" type="date" value={value('from')} max={value('to') || undefined} onChange={(e) => set('from', e.target.value)} />
        <Input label="To" type="date" value={value('to')} min={value('from') || undefined} onChange={(e) => set('to', e.target.value)} />
      </Card>
      <Card className="overflow-hidden" aria-busy={list.isFetching}>
        {list.error && !rows ? <LoadError error={list.error} retry={() => void list.refetch()} />
          : !rows ? <div className="grid gap-3 p-5">{[1, 2, 3, 4].map((n) => <Skeleton key={n} className="h-10" />)}</div>
            : rows.length ? <TransactionTable transactions={rows} />
              : filtered ? <Empty title="Nothing matches these filters"><Button variant="outline" onClick={() => { setTyped(''); setParams({}, { replace: true }); }}>Clear filters</Button></Empty>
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
