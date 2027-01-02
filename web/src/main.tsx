import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { ApiError, type Me } from './api/client';
import { meQuery, queryClient } from './api/queries';
import { Layout } from './components/Layout';
import { LoadError, Skeleton } from './components/ui/misc';
import './index.css';
import { WORDS } from './lib/documents';
import { keptInvite } from './lib/invite';
import { Accounts } from './pages/Accounts';
import { Admin } from './pages/Admin';
import { Bank } from './pages/Bank';
import { Budgets } from './pages/Budgets';
import { Contacts } from './pages/Contacts';
import { DocumentEdit } from './pages/DocumentEdit';
import { Documents } from './pages/Documents';
import { DocumentView } from './pages/DocumentView';
import { Invite, InviteLink } from './pages/Invite';
import { More } from './pages/More';
import { MyPlan } from './pages/MyPlan';
import { Overview } from './pages/Overview';
import { Recurring } from './pages/Recurring';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { Setup } from './pages/Setup';
import { SignIn } from './pages/SignIn';
import { Start } from './pages/Start';
import { Transactions } from './pages/Transactions';
import { Welcome } from './pages/Welcome';

function SignedIn({ children }: { children: (me: Me) => ReactNode }) {
  const { data, error, refetch } = useQuery(meQuery);
  if (error instanceof ApiError && error.status === 401) return <Navigate to="/signin" replace />;
  if (data) return children(data);
  if (error) return <main className="grid min-h-dvh place-content-center"><LoadError error={error} retry={() => void refetch()} /></main>;
  return <main className="grid min-h-dvh place-content-center" aria-busy><Skeleton className="size-12" /></main>;
}

/** Opens a waiting invite, the books used last, or sets up the first ones. */
function Home({ me }: { me: Me }) {
  if (keptInvite()) return <Navigate to="/invite" replace />;
  const last = localStorage.getItem('myser.last-entity');
  const entity = me.entities.find((e) => e.id === last) ?? me.entities[0];
  return <Navigate to={entity ? `/e/${entity.id}` : me.plan.status === 'none' ? '/start' : '/new'} replace />;
}

const router = createBrowserRouter([
  { path: '/signin', element: <SignIn /> },
  // Online, "/" is the front page of the website, which site/ makes.
  { path: '/', element: <Navigate to="/open" replace /> },
  { path: '/open', element: <SignedIn>{(me) => <Home me={me} />}</SignedIn> },
  { path: '/my-plan', element: <SignedIn>{(me) => <MyPlan me={me} />}</SignedIn> },
  { path: '/admin', element: <SignedIn>{(me) => (me.plan.status === 'super' ? <Admin me={me} /> : <Navigate to="/open" replace />)}</SignedIn> },
  { path: '/invite', element: <InviteLink><SignedIn>{(me) => <Invite me={me} />}</SignedIn></InviteLink> },
  { path: '/start', element: <SignedIn>{(me) => <Start me={me} />}</SignedIn> },
  { path: '/new', element: <SignedIn>{(me) => <Welcome me={me} />}</SignedIn> },
  { path: '/e/:entityId/setup', element: <SignedIn>{(me) => <Setup me={me} />}</SignedIn> },
  {
    path: '/e/:entityId',
    element: <SignedIn>{(me) => <Layout me={me} />}</SignedIn>,
    children: [
      { index: true, element: <Overview /> },
      { path: 'transactions', element: <Transactions /> },
      ...(['invoice', 'bill', 'credit_note', 'vendor_credit', 'estimate'] as const).flatMap((type) => [
        { path: WORDS[type].path, element: <Documents key={type} type={type} /> },
        { path: `${WORDS[type].path}/new`, element: <DocumentEdit key={type} type={type} /> },
        { path: `${WORDS[type].path}/:documentId`, element: <DocumentView type={type} /> },
        { path: `${WORDS[type].path}/:documentId/edit`, element: <DocumentEdit key={type} type={type} /> },
      ]),
      { path: 'bank', element: <Bank /> },
      { path: 'contacts', element: <Contacts /> },
      { path: 'more', element: <More /> },
      { path: 'budgets', element: <Budgets /> },
      { path: 'recurring', element: <Recurring /> },
      { path: 'reports', element: <Reports /> },
      { path: 'accounts', element: <Accounts /> },
      { path: 'settings', element: <Settings /> },
    ],
  },
  { path: '*', element: <Navigate to="/open" replace /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster position="top-center" theme="system" toastOptions={{ style: { background: 'var(--dock)', color: '#fff', border: 'none', borderRadius: '1.25rem', fontFamily: 'inherit' }, classNames: { description: 'text-white/80' } }} />
    </QueryClientProvider>
  </StrictMode>,
);
