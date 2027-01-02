import { FileUp, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Account } from '@/api/client';
import { useBankImports, useBooks } from '@/api/queries';
import { AccountDialog, kindLabel, SetBalanceDialog } from '@/components/AccountDialogs';
import { isCategory, isWallet } from '@/components/accountOptions';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { Card, CategoryIcon, Segments, Title } from '@/components/ui/misc';
import { money } from '@/lib/money';

type Editing = { account?: Account; category?: 'expense' | 'income' };

export function Accounts() {
  const { entity, accounts, canPost, canManage } = useBooks();
  const waiting = useBankImports(entity.id).data?.open ?? [];
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'categories' ? 'categories' : 'accounts';
  const [editing, setEditing] = useState<Editing>();
  const [balancing, setBalancing] = useState<Account>();
  const [showArchived, setShowArchived] = useState(false);
  const visible = accounts.filter((a) => showArchived || !a.archived);
  const hidden = accounts.some((a) => a.archived);

  const editButton = (editing: Editing) => canManage && (
    <Button variant="ghost" size="icon" aria-label={`Edit ${editing.account!.name}`} onClick={() => setEditing(editing)}><Pencil /></Button>
  );
  const archivedTag = (a: Account) => a.archived && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">Archived</span>;

  return (
    <div className="grid gap-4">
      <Title actions={(
        <Segments label="Show" value={view} onChange={(v) => setParams(v === 'accounts' ? {} : { view: v }, { replace: true })}
          options={[{ value: 'accounts', label: 'Accounts' }, { value: 'categories', label: 'Categories' }]} />
      )}>{view === 'accounts' ? 'Accounts' : 'Categories'}</Title>

      {view === 'accounts'
        ? ([['asset', 'What you have'], ['liability', 'What you owe']] as const).map(([type, title]) => {
          const list = visible.filter((a) => a.type === type);
          return (type === 'asset' || list.length > 0) && (
            <Card key={type}>
              <div className="flex min-h-14 items-center justify-between px-5 pt-2">
                <h2 className="text-sm font-semibold">{title}</h2>
                {type === 'asset' && (
                  <div className="flex gap-2">
                    {canPost && <Link to="../bank?import=1" className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'max-sm:w-10 max-sm:px-0')} aria-label="Import bank statement"><FileUp /><span className="max-sm:hidden">Import statement</span></Link>}
                    {canManage && <Button size="sm" variant="outline" onClick={() => setEditing({})}><Plus /> Add account</Button>}
                  </div>
                )}
              </div>
              <ul className="divide-y">
                {list.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
                    <div className="min-w-32 flex-1">
                      <p className="font-medium wrap-anywhere">{a.name}{archivedTag(a)}</p>
                      <p className="text-muted-foreground">{kindLabel(a)}{!a.balance_confirmed_at && ' · balance not set'}</p>
                      {waiting.filter((w) => w.account_id === a.id).map((w) => (
                        <Link key={a.id} to={`../bank?account=${a.id}`} className="mt-1 inline-flex rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground hover:underline">{w.lines} from your bank to review</Link>
                      ))}
                    </div>
                    <span className="font-medium tabular-nums">{money(a.balance_minor, a.currency)}</span>
                    <div className="flex items-center">
                      {canPost && !a.archived && isWallet(a) && <Button variant="ghost" size="sm" onClick={() => setBalancing(a)}>Set balance</Button>}
                      {editButton({ account: a })}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
        : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {(['expense', 'income'] as const).map((type) => (
              <Card key={type}>
                <div className="flex min-h-14 items-center justify-between px-5 pt-2">
                  <h2 className="text-sm font-semibold">{type === 'expense' ? 'Spending' : 'Income'}</h2>
                  {canManage && <Button size="sm" variant="outline" aria-label={`Add ${type} category`} onClick={() => setEditing({ category: type })}><Plus /> Add</Button>}
                </div>
                <ul className="divide-y">
                  {visible.filter((a) => isCategory(a, type)).map((a) => (
                    <li key={a.id} className="flex items-center gap-3 py-2 pr-3 pl-5 text-sm">
                      <CategoryIcon icon={a.icon} color={a.color} />
                      <span className="min-w-0 flex-1 font-medium wrap-anywhere">{a.name}{archivedTag(a)}{a.deductible && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">Deductible</span>}</span>
                      {editButton({ account: a, category: type })}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      {hidden && <Button variant="link" size="link" className="justify-self-start" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Hide archived' : 'Show archived'}</Button>}
      {editing && <AccountDialog {...editing} onClose={() => setEditing(undefined)} />}
      {balancing && <SetBalanceDialog account={balancing} onClose={() => setBalancing(undefined)} />}
    </div>
  );
}
