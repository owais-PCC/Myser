import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import type { Me } from '@/api/client';
import { BooksContext, rightsIn, useAccounts, type Books } from '@/api/queries';
import { cn } from '@/lib/cn';
import { Brand } from './Brand';
import { pagesFor, phonePagesFor } from './pages';
import { NewMenu } from './NewMenu';
import { PlanNotice } from './PlanNotice';
import { Button } from './ui/button';
import { LoadError, Skeleton } from './ui/misc';
import { Select } from './ui/select';

export function Layout({ me }: { me: Me }) {
  const { entityId = '' } = useParams();
  const entity = me.entities.find((e) => e.id === entityId);
  const accounts = useAccounts(entityId);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [adding, setAdding] = useState(false);
  const canPost = entity !== undefined && rightsIn(entity).canPost;
  const ready = canPost && accounts.data !== undefined;

  useEffect(() => {
    if (entity) localStorage.setItem('myser.last-entity', entity.id);
  }, [entity]);

  // "n" opens the menu of what can be added from anywhere, unless the user is typing or a dialog is open.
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

  if (!entity) return <Navigate to="/open" replace />;
  // An old link to a page that is closed to them.
  const page = pathname.split('/')[3];
  if (entity.sees === 'own' && page && page !== 'more' && !pagesFor(entity).some((p) => p.to === page)) return <Navigate to={`/e/${entity.id}`} replace />;
  const books: Books | undefined = accounts.data && {
    me, entity, accounts: accounts.data, ...rightsIn(entity),
  };
  const switcher = (className: string) => (
    <Select label={<span className="sr-only">Books</span>} className={className} value={entity.id} onChange={(v) => navigate(v === 'new' ? '/new' : `/e/${v}`)}>
      {me.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      <option value="new">New set of books…</option>
    </Select>
  );
  const links = (className: string, pages = pagesFor(entity)) => pages.map(({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('springy', className, isActive ? 'bg-white/16 text-white' : 'text-white/75 hover:bg-white/8 hover:text-white')}>
      <Icon className="size-5 md:size-4.5" aria-hidden />{label}
    </NavLink>
  ));
  const [left, right] = [phonePagesFor(entity).slice(0, 2), phonePagesFor(entity).slice(2)];
  const inDock = 'grid h-13 content-center justify-items-center gap-0.5 rounded-[1.25rem] text-[0.6875rem] font-medium max-[360px]:text-[0.625rem]';

  return (
    <div className="md:grid md:grid-cols-[17rem_minmax(0,1fr)] print:block">
      <a href="#main" className="sr-only z-30 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <div className="sticky top-0 hidden h-dvh p-3 pr-0 md:block print:hidden">
        <aside className="flex h-full flex-col gap-4 overflow-y-auto rounded-[1.75rem] bg-dock bg-[radial-gradient(90%_45%_at_100%_0%,rgb(53_192_136/0.38),transparent)] p-4 text-white [--accent-foreground:#a9ecd0]">
          <div className="px-2 pt-1"><Brand /></div>
          {switcher('gap-0 [&_button]:bg-white/10 [&_button]:hover:bg-white/15 [&_button]:outline-white [&_svg]:text-white/75')}
          {canPost && <Button disabled={!ready} onClick={() => setAdding(true)} aria-keyshortcuts="n" className="bg-white text-[#0b5a41] hover:bg-[#e3f5ec]"><Plus /> New <kbd className="rounded-md bg-[#0b5a41]/10 px-1.5 font-sans text-xs">N</kbd></Button>}
          <nav aria-label="Main" className="grid gap-1">{links('flex h-10 items-center gap-3 rounded-full px-4 text-sm font-medium')}</nav>
        </aside>
      </div>
      <header className="flex items-center justify-between gap-3 px-4 pt-3 md:hidden print:hidden">
        <Brand />
        {switcher('gap-0 max-w-44')}
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl min-w-0 p-4 pb-32 outline-none md:p-8 print:max-w-none print:p-0">
        {books ? <BooksContext value={books}><PlanNotice me={me} entity={entity} /><div key={pathname} className="enter"><Outlet /></div></BooksContext>
          : accounts.error ? <LoadError error={accounts.error} retry={() => void accounts.refetch()} />
            : <div className="grid gap-4"><Skeleton className="h-72 rounded-[2rem]" /><Skeleton className="h-28" /><Skeleton className="h-64" /></div>}
      </main>

      <nav aria-label="Main" className={cn('fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mx-auto grid max-w-md items-center gap-0.5 rounded-[1.75rem] bg-dock p-1.5 shadow-2xl md:hidden print:hidden [--accent-foreground:#a9ecd0]', canPost ? 'grid-cols-[1fr_1fr_auto_1fr_1fr]' : 'grid-cols-4')}>
        {links(inDock, left)}
        {canPost && <Button size="icon" disabled={!ready} aria-label="Add something new" onClick={() => setAdding(true)} className="mx-1 size-13 bg-white text-[#0b5a41] hover:bg-[#e3f5ec] [&_svg]:size-6"><Plus /></Button>}
        {links(inDock, right)}
      </nav>
      {adding && books && <BooksContext value={books}><NewMenu onClose={() => setAdding(false)} /></BooksContext>}
    </div>
  );
}
