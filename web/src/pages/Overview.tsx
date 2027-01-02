import { ArrowRight, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AgedReport } from '@/api/client';
import { useAged, useBooks, useBudgets, useRecurring, useSetup, useSummary, useTransactions } from '@/api/queries';
import { kindLabel, SetBalanceDialog } from '@/components/AccountDialogs';
import { isWallet } from '@/components/accountOptions';
import { Figure } from '@/components/Figure';
import { Light } from '@/components/Light';
import { MonthNav, useMonth } from '@/components/MonthNav';
import { SetupList } from '@/components/SetupList';
import { MonthsChart } from '@/components/MonthsChart';
import { TransactionTable } from '@/components/TransactionTable';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CategoryIcon, Empty, LoadError, Skeleton } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { addMonths, monthRange, showMonth, today } from '@/lib/dates';
import { money } from '@/lib/money';

const Heading = ({ children, to, link = 'See all' }: { children: ReactNode; to?: string; link?: string }) => (
  <div className="flex items-center justify-between gap-3 px-6 pt-5">
    <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
    {to && <Link to={to} className="text-sm text-accent-foreground underline-offset-4 hover:underline">{link}</Link>}
  </div>
);
const Notice = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent px-6 py-3 text-sm text-accent-foreground">{children}</div>
);

/** Invoices or bills that are still unpaid, and how much of that is late. */
function Unpaid({ title, path, aged, currency, lateColor, add }:
  { title: string; path: string; aged?: AgedReport; currency: string; lateColor: string; add?: string }) {
  const [early = 0, ...rest] = aged?.buckets ?? [];
  const late = rest.reduce((a, b) => a + b, 0);
  const parts = [
    { label: 'Overdue', amount: late, color: lateColor, state: 'overdue' }, { label: 'Not due yet', amount: early, color: 'bg-chart-income', state: 'unpaid' },
  ];
  return (
    <Card className="flex flex-col">
      <Heading to={path}>{title}</Heading>
      <div className="grid gap-4 p-6 pt-2">
        {!aged ? <Skeleton className="h-24" /> : (
          <>
            <p className="text-3xl font-semibold tracking-tight wrap-anywhere"><Figure minor={aged.total_minor} currency={currency} /></p>
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              {parts.filter((p) => p.amount > 0).map((p) => <div key={p.label} className={cn('grow-right min-w-2', p.color)} style={{ flexGrow: p.amount }} />)}
            </div>
            {!late && !early && !aged.credit_minor ? (
              <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">Nothing unpaid.{add && <Link to={`${path}/new`} className={buttonVariants({ variant: 'outline', size: 'sm' })}><Plus /> {add}</Link>}</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 text-sm">
                {parts.map((p) => (
                  <Link key={p.label} to={`${path}?state=${p.state}`} className="rounded-sm underline-offset-4 hover:underline">
                    <span className="flex items-center gap-1.5 text-muted-foreground"><i className={cn('size-2.5 rounded-full', p.color)} aria-hidden />{p.label}</span>
                    <span className="font-medium tabular-nums">{money(p.amount, currency)}</span>
                  </Link>
                ))}
                {aged.credit_minor > 0 && <p className="col-span-2 text-muted-foreground">Less {money(aged.credit_minor, currency)} in <Link to={`${path}/credits?state=unpaid`} className="underline underline-offset-4">credits not used yet</Link></p>}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

export function Overview() {
  const { entity, accounts, canPost, canManage, ownOnly } = useBooks();
  const currency = entity.base_currency;
  const { month, thisMonth } = useMonth();
  const range = monthRange(month);
  const summary = useSummary(entity.id, range);
  const trend = useSummary(entity.id, { from: `${addMonths(month, -5)}-01`, to: range.to });
  const recent = useTransactions(entity.id, { ...range, limit: 5 });
  const limit = useBudgets(entity.id, month).data?.overall;
  const recurring = useRecurring(entity.id, !ownOnly).data ?? [];
  const setup = useSetup(entity.id, canManage).data;
  const waiting = canPost ? recurring.reduce((n, r) => n + r.waiting.length, 0) : 0;
  const business = entity.kind === 'business' && !ownOnly;
  const now = today(entity.timezone);
  const [receivable, payable] = [useAged(entity.id, 'invoice', now, business).data, useAged(entity.id, 'bill', now, business).data];
  const [settingBalance, setSettingBalance] = useState(false);

  const s = summary.data;
  const spending = s?.categories.filter((c) => c.type === 'expense' && c.amount_minor > 0) ?? [];
  const most = spending[0]?.amount_minor ?? 1;
  const shown = spending.slice(0, 6);
  // The list of what is left of the setup asks for the balances already.
  const unconfirmed = canPost && !ownOnly && !(setup && !setup.closed && setup.steps.some((x) => x.id === 'balances' && !x.done)) && accounts.find((a) => !a.archived && (a.type === 'asset' || a.type === 'liability') && !a.balance_confirmed_at);
  const error = summary.error ?? trend.error ?? recent.error;
  if (error && !s) {
    return <Card><LoadError error={error} retry={() => { void summary.refetch(); void trend.refetch(); void recent.refetch(); }} /></Card>;
  }
  const rows = recent.data?.pages[0]?.data;
  const wallets = accounts.filter((a) => isWallet(a) && a.subtype !== 'tax_payable' && !a.archived);
  const facts = s && (ownOnly ? (s.income_minor ? [{ label: 'You added as income', minor: s.income_minor, to: `transactions?from=${range.from}&to=${range.to}&kind=income` }] : []) : business
    ? [{ label: 'Income', minor: s.income_minor, to: 'reports' }, { label: 'Expenses', minor: s.spending_minor, to: 'reports' }]
    : [{ label: 'Income', minor: s.income_minor, to: 'reports' }, { label: 'Net worth', minor: s.net_worth_minor, to: 'reports?view=worth' }]);

  return (
    <div className="grid gap-4 md:gap-5">
      <section className="relative isolate grid min-h-72 content-between gap-10 overflow-hidden rounded-[2rem] p-6 text-white md:min-h-80 md:p-9">
        <Light />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-semibold wrap-anywhere">{entity.name}<span className="sr-only"> overview</span></h1>
          <div className="[&>div]:bg-black/25 [&>div]:shadow-none [&_button:hover]:bg-white/15"><MonthNav last={thisMonth} /></div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div>
            <p className="font-medium">{ownOnly ? 'You spent' : business ? (s && s.saved_minor < 0 ? 'Loss' : 'Profit') : 'Spent'} in {showMonth(month)}</p>
            <p className="mt-1 text-5xl font-semibold tracking-tight wrap-anywhere md:text-7xl">
              {s ? <Figure minor={business ? Math.abs(s.saved_minor) : s.spending_minor} currency={currency} /> : <span aria-hidden>&nbsp;</span>}
            </p>
            {limit && (
              <div className="mt-4 max-w-md">
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-white/25"><div className="grow-right h-full rounded-full bg-white" style={{ width: `${limit.budget_minor > 0 ? Math.min((limit.spent_minor / limit.budget_minor) * 100, 100) : 100}%` }} /></div>
                <Link to={`budgets?month=${month}`} className="mt-2 inline-block text-sm underline-offset-4 hover:underline">{money(Math.abs(limit.remaining_minor), currency)} {limit.remaining_minor < 0 ? `over ${ownOnly ? 'the shared' : 'your'} limit` : `left of ${ownOnly ? 'the shared' : 'your'} limit`}</Link>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-3 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
            {facts?.map((f) => (
              <Link key={f.label} to={f.to} className="springy min-w-0 rounded-2xl bg-[#052a22]/55 px-5 py-4 backdrop-blur-md hover:bg-[#052a22]/75 sm:min-w-44">
                <span className="text-sm text-white/90">{f.label}</span>
                <span className="block text-xl font-semibold tracking-tight wrap-anywhere"><Figure minor={f.minor} currency={currency} /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {canManage && month === thisMonth && setup && <SetupList setup={setup} />}
      {waiting > 0 && (
        <Notice>
          <p>{waiting === 1 ? '1 recurring entry is' : `${waiting} recurring entries are`} waiting for you.</p>
          <Link to="recurring" className={buttonVariants({ size: 'sm' })}>Review</Link>
        </Notice>
      )}
      {unconfirmed && (
        <Notice>
          <p>Tell Myserly how much {unconfirmed.type === 'liability' ? 'you owe on' : 'is in'} <strong>{unconfirmed.name}</strong> so your net worth is right.</p>
          <Button size="sm" onClick={() => setSettingBalance(true)}>Set balance</Button>
          {settingBalance && <SetBalanceDialog account={unconfirmed} onClose={() => setSettingBalance(false)} />}
        </Notice>
      )}

      {business && (
        <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
          <Unpaid title="Customers owe you" path="invoices" aged={receivable} currency={currency} lateColor="bg-chart-spending" add={canPost ? 'New invoice' : undefined} />
          <Unpaid title="You owe vendors" path="bills" aged={payable} currency={currency} lateColor="bg-chart-spending" add={canPost ? 'New bill' : undefined} />
        </div>
      )}

      {!ownOnly && <div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
        <Card>
          <Heading to="reports" link="Reports">Last six months</Heading>
          <div className="p-6">
            {trend.data ? <MonthsChart months={trend.data.months} currency={currency} /> : <Skeleton className="h-60" />}
          </div>
        </Card>
        <Card>
          <Heading to="accounts" link="Manage">Accounts</Heading>
          <ul className="p-3">
            {wallets.slice(0, 5).map((a) => (
              <li key={a.id}>
                <Link to={`transactions?account=${a.id}`} className="springy flex items-center justify-between gap-3 rounded-lg p-3 hover:bg-muted">
                  <span className="min-w-0"><span className="block truncate font-medium">{a.name}</span><span className="block truncate text-sm text-muted-foreground">{kindLabel(a)}</span></span>
                  <span className="font-medium whitespace-nowrap tabular-nums">{a.type === 'liability' && a.balance_minor > 0 && <span className="sr-only">You owe </span>}{a.type === 'liability' && a.balance_minor > 0 ? money(-a.balance_minor, a.currency) : money(a.balance_minor, a.currency)}</span>
                </Link>
              </li>
            ))}
            {wallets.length > 5 && <li><Link to="accounts" className="flex items-center gap-1 p-3 text-sm text-accent-foreground">{wallets.length - 5} more <ArrowRight className="size-3.5" aria-hidden /></Link></li>}
          </ul>
        </Card>
      </div>}

      <div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[2fr_3fr]">
        <Card>
          <Heading>Where it went</Heading>
          {!s ? <div className="p-6"><Skeleton className="h-48" /></div> : !shown.length ? <Empty title={entity.kind === 'business' ? 'No expenses this month' : 'No spending this month'} /> : (
            <ul className="grid gap-2 p-4">
              {shown.map((c, i) => {
                const category = accounts.find((a) => a.id === c.account_id);
                return (
                  <li key={c.account_id}>
                    <Link to={business ? 'reports?period=month' : `transactions?from=${range.from}&to=${range.to}&account=${c.account_id}`}
                      className="springy relative isolate flex items-center gap-2 overflow-hidden rounded-[1.25rem] bg-muted py-2 pr-4 pl-2 font-medium hover:brightness-97">
                      <span aria-hidden className="grow-right absolute inset-y-0 left-0 -z-10 rounded-[1.25rem]"
                        style={{ width: `${Math.max((c.amount_minor / most) * 100, 4)}%`, backgroundColor: `color-mix(in oklab, ${category?.color ?? 'var(--chart-income)'} 30%, transparent)`, animationDelay: `${i * 70}ms` }} />
                      <CategoryIcon icon={category?.icon ?? null} color={null} className="bg-transparent" />
                      <span className="min-w-0 flex-1 truncate">{category?.name}</span>
                      <span className="tabular-nums">{money(c.amount_minor, currency)}</span>
                    </Link>
                  </li>
                );
              })}
              {spending.length > shown.length && (
                <li className="px-2 pt-1 text-sm text-muted-foreground">and {spending.length - shown.length} smaller {spending.length - shown.length === 1 ? 'category' : 'categories'}</li>
              )}
            </ul>
          )}
        </Card>
        <Card className="overflow-hidden">
          <Heading to="transactions">Latest this month</Heading>
          <div className="mt-3">
            {!rows ? <div className="p-6"><Skeleton className="h-32" /></div> : rows.length ? <TransactionTable transactions={rows} short />
              : <Empty title="Nothing recorded yet">{canPost && 'Use “New” to record your first expense or income.'}</Empty>}
          </div>
        </Card>
      </div>
    </div>
  );
}
