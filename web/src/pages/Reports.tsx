import { Download, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { IncomeAndSpending, NetWorth } from '@/api/client';
import { useBooks, useIncomeAndSpending, useNetWorth } from '@/api/queries';
import { MonthsChart } from '@/components/MonthsChart';
import { NetWorthChart } from '@/components/NetWorthChart';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { Card, Empty, LoadError, Segments, Skeleton, Title } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { Amount, download, toCsv } from '@/lib/csv';
import { periods, showDate, showMonth, showShortMonth, today } from '@/lib/dates';
import { plainMoney } from '@/lib/money';

type View = 'income' | 'worth';

/** The report and its period live in the address, so a report can be bookmarked or shared. */
export function Reports() {
  const { entity } = useBooks();
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'worth' ? 'worth' : 'income';
  const choices = periods(today(entity.timezone), entity.fiscal_year_start_month);
  const preset = choices.find((p) => p.key === (params.get('period') ?? '6-months'));
  const custom = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const range = preset ?? custom;
  const valid = Boolean(range.from && range.to && range.from <= range.to);
  const set = (values: Record<string, string>) => setParams((old) => ({ ...Object.fromEntries(old), ...values }), { replace: true });

  return (
    <div className="grid gap-4">
      <Title actions={(
        <Segments label="Report" value={view} onChange={(v) => set({ view: v })} className="print:hidden"
          options={[{ value: 'income', label: 'Income and spending' }, { value: 'worth', label: 'Net worth' }]} />
      )}>Reports</Title>
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <Select label="Period" className="w-full sm:w-64" value={preset?.key ?? 'custom'}
          onChange={(e) => set(e.target.value === 'custom' ? { period: 'custom', from: range.from, to: range.to } : { period: e.target.value })}>
          {choices.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          <option value="custom">Other dates…</option>
        </Select>
        {!preset && (
          <>
            <Input label="From" type="date" className="flex-1 sm:max-w-44" value={custom.from} onChange={(e) => set({ from: e.target.value })} />
            <Input label="To" type="date" className="flex-1 sm:max-w-44" value={custom.to} onChange={(e) => set({ to: e.target.value })}
              error={custom.from && custom.to && !valid ? 'Must be after From' : null} />
          </>
        )}
      </div>
      {!valid ? <Card><Empty title="Choose both dates" /></Card>
        : view === 'income' ? <IncomeReport range={{ from: range.from, to: range.to }} /> : <WorthReport range={{ from: range.from, to: range.to }} />}
    </div>
  );
}

type Loaded<T> = { data?: T; error: Error | null; refetch: () => unknown; isFetching: boolean };

function Report<T>({ title, subtitle, result, csv, children }:
  { title: string; subtitle: ReactNode; result: Loaded<T>; csv: (data: T) => { name: string; rows: Parameters<typeof toCsv>[0] }; children: (data: T) => ReactNode }) {
  const { entity } = useBooks();
  const { data } = result;
  if (!data) return <Card>{result.error ? <LoadError error={result.error} retry={() => void result.refetch()} /> : <div className="p-5"><Skeleton className="h-80" /></div>}</Card>;
  return (
    <Card aria-busy={result.isFetching} className="min-w-0 overflow-hidden print:overflow-visible print:border-0">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">{title}<span className="hidden print:inline">: {entity.name}</span></h2>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={() => { const { name, rows } = csv(data); download(`${entity.name} ${name}`, toCsv(rows)); }}><Download /> CSV</Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Print or PDF</Button>
        </div>
      </div>
      {children(data)}
    </Card>
  );
}

/** A wide table scrolls sideways under a first column that stays in place. */
const Scroll = ({ label, children }: { label: string; children: ReactNode }) => (
  <div tabIndex={0} role="region" aria-label={label} className="isolate overflow-x-auto border-t print:overflow-visible">
    <table className="w-full text-sm print:text-[0.625rem]">{children}</table>
  </div>
);
const first = 'sticky left-0 z-[1] max-w-44 truncate bg-card py-2 pr-3 pl-5 text-left print:static print:max-w-none print:pl-0';
const number = 'py-2 pr-5 text-right whitespace-nowrap tabular-nums print:pr-2';

function IncomeReport({ range }: { range: { from: string; to: string } }) {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  const result = useIncomeAndSpending(entity.id, range);
  const wide = (r: IncomeAndSpending) => r.months.length > 1;

  const rowsOf = (r: IncomeAndSpending) => [
    { title: 'Income', section: r.income }, { title: 'Spending', section: r.spending },
  ];
  const csv = (r: IncomeAndSpending) => {
    const amounts = (x: { months: number[]; total_minor: number; previous_minor: number }) =>
      [...(wide(r) ? x.months : []), x.total_minor, x.previous_minor].map((v) => new Amount(v, currency));
    return {
      name: `income and spending ${r.from} to ${r.to}`,
      rows: [
        ['Section', 'Category', ...(wide(r) ? r.months : []), `Total (${currency})`, `${r.previous.from} to ${r.previous.to}`],
        ...rowsOf(r).flatMap(({ title, section }) => [
          ...section.categories.map((c) => [title, name(c.account_id), ...amounts(c)]),
          [title, 'Total', ...amounts(section)],
        ]),
        ['Saved', 'Total', ...amounts(r.saved)],
      ],
    };
  };

  return (
    <Report title="Income and spending" subtitle={`${showDate(range.from)} to ${showDate(range.to)}, in ${currency}`} result={result} csv={csv}>
      {(r) => {
        const cells = (x: { months: number[]; total_minor: number; previous_minor: number }) => (
          <>
            {wide(r) && x.months.map((v, i) => <td key={i} className={cn(number, 'font-normal')}>{plainMoney(v, currency)}</td>)}
            <td className={cn(number, 'font-medium')}>{plainMoney(x.total_minor, currency)}</td>
            <td className={cn(number, 'font-normal text-muted-foreground')}>{plainMoney(x.previous_minor, currency)}</td>
          </>
        );
        return (
          <>
            {wide(r) && r.months.length <= 12 && (
              <div className="px-5 pb-5">
                <MonthsChart currency={currency} months={r.months.map((month, i) => ({ month, income_minor: r.income.months[i]!, spending_minor: r.spending.months[i]! }))} />
              </div>
            )}
            <Scroll label="Income and spending table">
              <thead className="border-b text-muted-foreground">
                <tr>
                  <th scope="col" className={cn(first, 'font-medium')}>Category</th>
                  {wide(r) && r.months.map((m) => <th key={m} scope="col" className={cn(number, 'font-medium')}><abbr title={showMonth(m)} className="no-underline">{showShortMonth(m)} {m.slice(2, 4)}</abbr></th>)}
                  <th scope="col" className={cn(number, 'font-medium')}>Total</th>
                  <th scope="col" className={cn(number, 'font-medium')}>Period before</th>
                </tr>
              </thead>
              {rowsOf(r).map(({ title, section }) => (
                <tbody key={title} className="border-b">
                  <tr><th scope="rowgroup" className={cn(first, 'pt-4 font-semibold')}>{title}</th></tr>
                  {section.categories.map((c) => (
                    <tr key={c.account_id}>
                      <th scope="row" className={cn(first, 'font-normal')}>
                        <Link to={`../transactions?from=${range.from}&to=${range.to}&account=${c.account_id}`} className="underline-offset-4 hover:underline">{name(c.account_id)}</Link>
                      </th>
                      {cells(c)}
                    </tr>
                  ))}
                  <tr className="[&>*]:pb-4 [&>td]:font-medium"><th scope="row" className={cn(first, 'font-medium')}>Total {title.toLowerCase()}</th>{cells(section)}</tr>
                </tbody>
              ))}
              <tbody><tr className="[&>*]:py-4 [&>td]:font-semibold"><th scope="row" className={cn(first, 'font-semibold')}>Saved</th>{cells(r.saved)}</tr></tbody>
            </Scroll>
            <p className="border-t px-5 py-3 text-sm text-muted-foreground">The period before is {showDate(r.previous.from)} to {showDate(r.previous.to)}.</p>
          </>
        );
      }}
    </Report>
  );
}

function WorthReport({ range }: { range: { from: string; to: string } }) {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  const result = useNetWorth(entity.id, range);
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  const groups = (r: NetWorth) => [
    { title: 'What you have', total: 'Total you have', type: 'asset', key: 'owned_minor' as const },
    { title: 'What you owe', total: 'Total you owe', type: 'liability', key: 'owed_minor' as const },
  ].map((g) => ({ ...g, list: r.accounts.filter((a) => a.type === g.type) })).filter((g) => g.list.length);
  const csv = (r: NetWorth) => {
    const amounts = (values: number[]) => values.map((v) => new Amount(v, currency));
    return {
      name: `net worth ${r.from} to ${r.to}`,
      rows: [
        ['Section', `Account (amounts in ${currency})`, ...r.points.map((p) => p.date)],
        ...groups(r).flatMap((g) => [
          ...g.list.map((a) => [g.title, name(a.account_id), ...amounts(a.balances)]),
          [g.title, 'Total', ...amounts(r.points.map((p) => p[g.key]))],
        ]),
        ['Net worth', 'Total', ...amounts(r.points.map((p) => p.net_worth_minor))],
      ],
    };
  };
  const foreign = accounts.some((a) => a.currency !== currency);

  return (
    <Report title="Net worth" subtitle={`What you have minus what you owe at the end of each month, in ${currency}`} result={result} csv={csv}>
      {(r) => {
        const cells = (values: number[]) => values.map((v, i) => <td key={i} className={number}>{plainMoney(v, currency)}</td>);
        if (!r.points.length) return <Empty title="This period hasn’t started yet" />;
        return (
          <>
            {r.points.length > 1 && r.points.length <= 12 && <div className="px-5 pt-2 pb-5"><NetWorthChart points={r.points} currency={currency} /></div>}
            <Scroll label="Net worth table">
              <thead className="border-b text-muted-foreground">
                <tr><th scope="col" className={cn(first, 'font-medium')}>Account</th>
                  {r.points.map((p) => <th key={p.date} scope="col" className={cn(number, 'font-medium')}>{showDate(p.date)}</th>)}</tr>
              </thead>
              {groups(r).map((g) => (
                <tbody key={g.type} className="border-b">
                  <tr><th scope="rowgroup" className={cn(first, 'pt-4 font-semibold')}>{g.title}</th></tr>
                  {g.list.map((a) => <tr key={a.account_id}><th scope="row" className={cn(first, 'font-normal')}>{name(a.account_id)}</th>{cells(a.balances)}</tr>)}
                  <tr className="font-medium [&>*]:pb-4"><th scope="row" className={cn(first, 'font-medium')}>{g.total}</th>{cells(r.points.map((p) => p[g.key]))}</tr>
                </tbody>
              ))}
              <tbody><tr className="[&>*]:py-4 font-semibold"><th scope="row" className={cn(first, 'font-semibold')}>Net worth</th>{cells(r.points.map((p) => p.net_worth_minor))}</tr></tbody>
            </Scroll>
            {foreign && <p className="border-t px-5 py-3 text-sm text-muted-foreground">Accounts in other currencies count at the {currency} value you recorded, not today’s exchange rate.</p>}
          </>
        );
      }}
    </Report>
  );
}
