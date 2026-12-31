import { ArrowLeftRight, ChartColumn, Gauge, House, Plus, Repeat, Settings, WalletCards } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import type { Me } from '@/api/client';
import { BooksContext, useAccounts, type Books } from '@/api/queries';
import { cn } from '@/lib/cn';
import { Brand } from './Brand';
import { TransactionDialog } from './TransactionDialog';
import { Button, buttonVariants } from './ui/button';
import { Select } from './ui/form';
import { LoadError, Skeleton } from './ui/misc';

const PAGES = [
  { to: '.', label: 'Overview', icon: House, end: true },
  { to: 'transactions', label: 'Transactions', icon: ArrowLeftRight, end: false },
  { to: 'recurring', label: 'Recurring', icon: Repeat, end: false },
  { to: 'budgets', label: 'Budgets', icon: Gauge, end: false },
  { to: 'reports', label: 'Reports', icon: ChartColumn, end: false },
  { to: 'accounts', label: 'Accounts', icon: WalletCards, end: false },
  { to: 'settings', label: 'Settings', icon: Settings, end: false },
];
// Settings is in the phone's header, and Recurring is reached from Transactions.
const PHONE_PAGES = PAGES.filter((p) => p.to !== 'recurring' && p.to !== 'settings');

export function Layout({ me }: { me: Me }) {
  const { entityId = '' } = useParams();
  const entity = me.entities.find((e) => e.id === entityId);
  const accounts = useAccounts(entityId);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const canPost = entity !== undefined && entity.role !== 'viewer';
  const ready = canPost && accounts.data !== undefined;

  useEffect(() => {
    if (entity) localStorage.setItem('myser.last-entity', entity.id);
  }, [entity]);

  // "n" adds a transaction from anywhere, unless the user is typing or a dialog is open.
  useEffect(() => {
    if (!ready) return;
    const listen = (e: KeyboardEvent) => {
      const busy = (e.target as Element).closest('input, select, textarea, [role=dialog], [role=alertdialog]') || document.querySelector('[role=dialog], [role=alertdialog]');
      if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey || busy) return;
      e.preventDefault();
      setAdding(true);
    };
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, [ready]);

  if (!entity) return <Navigate to="/" replace />;
  const books: Books | undefined = accounts.data && {
    me, entity, accounts: accounts.data, canPost, canManage: entity.role === 'owner' || entity.role === 'admin',
  };
  const switcher = (className: string) => (
    <Select label={<span className="sr-only">Books</span>} className={className} value={entity.id} onChange={(e) => navigate(e.target.value === 'new' ? '/new' : `/e/${e.target.value}`)}>
      {me.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      <option value="new">New set of books…</option>
    </Select>
  );
  const links = (className: string, pages = PAGES) => pages.map(({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => cn(className, isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted')}>
      <Icon className="size-5 md:size-4" aria-hidden />{label}
    </NavLink>
  ));

  return (
    <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)] print:block">
      <a href="#main" className="sr-only z-30 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 border-r bg-card p-4 md:flex print:hidden">
        <div className="px-1 pt-1"><Brand /></div>
        {switcher('gap-0')}
        {canPost && <Button disabled={!ready} onClick={() => setAdding(true)} aria-keyshortcuts="n"><Plus /> Add <kbd className="rounded bg-white/20 px-1.5 text-xs">N</kbd></Button>}
        <nav aria-label="Main" className="grid gap-1">{links('flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium')}</nav>
      </aside>
      <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-2 md:hidden print:hidden">
        <Brand />
        <div className="flex items-center gap-1">
          {switcher('gap-0 w-36')}
          <NavLink to="settings" aria-label="Settings" className={({ isActive }) => cn(buttonVariants({ variant: 'ghost', size: 'icon' }), isActive && 'bg-accent text-accent-foreground')}><Settings /></NavLink>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl min-w-0 p-4 pb-28 outline-none md:p-8 print:max-w-none print:p-0">
        {books ? <BooksContext value={books}><Outlet key={entity.id} /></BooksContext>
          : accounts.error ? <LoadError error={accounts.error} retry={() => void accounts.refetch()} />
            : <div className="grid gap-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-28" /><Skeleton className="h-64" /></div>}
      </main>

      {canPost && (
        <Button size="icon" disabled={!ready} aria-label="Add transaction" onClick={() => setAdding(true)}
          className="fixed right-4 z-20 bottom-[calc(5rem+env(safe-area-inset-bottom))] size-14 rounded-2xl shadow-lg md:hidden print:hidden [&_svg]:size-6"><Plus /></Button>
      )}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 gap-0.5 border-t bg-card p-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] md:hidden print:hidden">
        {links('grid justify-items-center gap-1 rounded-lg py-2 text-[0.6875rem] font-medium max-[360px]:text-[0.625rem] max-[360px]:tracking-tight', PHONE_PAGES)}
      </nav>
      {adding && books && <BooksContext value={books}><TransactionDialog onClose={() => setAdding(false)} /></BooksContext>}
    </div>
  );
}
