import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useBooks, useSummary, useTransactions } from '@/api/queries';
import { MonthsChart } from '@/components/MonthsChart';
import { SetBalanceDialog } from '@/components/AccountDialogs';
import { TransactionTable } from '@/components/TransactionTable';
import { Button } from '@/components/ui/button';
import { Card, CategoryIcon, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { addMonths, monthRange, showMonth, today } from '@/lib/dates';
import { decimalsOf, money } from '@/lib/money';

const Stat = ({ label, value, note, className }: { label: string; value?: string; note?: ReactNode; className?: string }) => (
  <Card className="p-5">
    <p className="text-sm text-muted-foreground">{label}</p>
    {value === undefined ? <Skeleton className="mt-1 h-8 w-32" /> : <p className={cn('mt-1 text-2xl font-semibold tracking-tight wrap-anywhere', className)}>{value}</p>}
    <p className="mt-1 text-sm text-muted-foreground">{note}&nbsp;</p>
  </Card>
);

const Heading = ({ children, link }: { children: ReactNode; link?: ReactNode }) => (
  <div className="flex items-center justify-between px-5 pt-5 text-sm"><h2 className="font-semibold">{children}</h2>{link}</div>
);

export function Overview() {
  const { entity, accounts, canPost } = useBooks();
  const currency = entity.base_currency;
  const thisMonth = today(entity.timezone).slice(0, 7);
  const [params, setParams] = useSearchParams();
  const asked = params.get('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : thisMonth;
  const go = (by: number) => setParams({ month: addMonths(month, by) }, { replace: true });

  const range = monthRange(month);
  const summary = useSummary(entity.id, range);
  const trend = useSummary(entity.id, { from: `${addMonths(month, -5)}-01`, to: range.to });
  const recent = useTransactions(entity.id, { ...range, limit: 5 });
  const [settingBalance, setSettingBalance] = useState(false);

  const s = summary.data;
  const before = trend.data?.months.at(-2);
  const spending = s?.categories.filter((c) => c.type === 'expense' && c.amount_minor > 0) ?? [];
  const most = spending[0]?.amount_minor ?? 1;
  const shown = spending.slice(0, 7);
  const unconfirmed = canPost && accounts.find((a) => !a.archived && (a.type === 'asset' || a.type === 'liability') && !a.balance_confirmed_at);
  const error = summary.error ?? trend.error ?? recent.error;
  if (error && !s) {
    return <Card><LoadError error={error} retry={() => { void summary.refetch(); void trend.refetch(); void recent.refetch(); }} /></Card>;
  }
  const rows = recent.data?.pages[0]?.data;

  return (
    <div className="grid gap-4">
      <Title actions={(
        <div className="flex items-center rounded-lg border bg-card">
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => go(-1)}><ChevronLeft /></Button>
          <span className="min-w-36 text-center text-sm font-medium" aria-live="polite">{showMonth(month)}</span>
          <Button variant="ghost" size="icon" aria-label="Next month" disabled={month >= thisMonth} onClick={() => go(1)}><ChevronRight /></Button>
        </div>
      )}>Overview</Title>

      {unconfirmed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent px-5 py-3 text-sm text-accent-foreground">
          <p>Tell Myserly how much is in <strong>{unconfirmed.name}</strong> so your net worth is right.</p>
          <Button size="sm" onClick={() => setSettingBalance(true)}>Set balance</Button>
          {settingBalance && <SetBalanceDialog account={unconfirmed} onClose={() => setSettingBalance(false)} />}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Spent" value={s && money(s.spending_minor, currency)} note={before && `${money(before.spending_minor, currency)} in ${showMonth(before.month)}`} />
        <Stat label="Income" value={s && money(s.income_minor, currency)} note={before && `${money(before.income_minor, currency)} in ${showMonth(before.month)}`} />
        <Stat label="Net worth" value={s && money(s.net_worth_minor, currency)} note={month === thisMonth ? 'Today' : `End of ${showMonth(month)}`} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <Heading>Where it went</Heading>
          {!s ? <div className="p-5"><Skeleton className="h-48" /></div> : !shown.length ? <Empty title="No spending this month" /> : (
            <ul className="grid gap-1 p-3">
              {shown.map((c) => {
                const category = accounts.find((a) => a.id === c.account_id);
                return (
                  <li key={c.account_id}>
                    <Link to={`../transactions?from=${range.from}&to=${range.to}&account=${c.account_id}`} className="flex items-center gap-3 rounded-lg p-2 hover:bg-muted">
                      <CategoryIcon icon={category?.icon ?? null} color={category?.color ?? null} />
                      <span className="grid min-w-0 flex-1 gap-1.5 text-sm">
                        <span className="flex justify-between gap-3"><span className="truncate">{category?.name}</span>
                          <span className="font-medium tabular-nums">{money(c.amount_minor, currency)}</span></span>
                        <span className="h-1.5 rounded-r bg-chart-spending" style={{ width: `${Math.max((c.amount_minor / most) * 100, 1)}%` }} />
                      </span>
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
        <Card>
          <Heading>Last six months</Heading>
          <div className="p-5">
            {trend.data ? <MonthsChart months={trend.data.months} currency={currency} unit={10 ** decimalsOf(currency)} /> : <Skeleton className="h-60" />}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <Heading link={<Link to="../transactions" className="text-accent-foreground underline-offset-4 hover:underline">See all</Link>}>Latest this month</Heading>
        <div className="mt-3">
          {!rows ? <div className="p-5"><Skeleton className="h-32" /></div> : rows.length ? <TransactionTable transactions={rows} />
            : <Empty title="Nothing recorded yet">{canPost && 'Use “Add” to record your first expense or income.'}</Empty>}
        </div>
      </Card>
    </div>
  );
}
