import { Link, useSearchParams } from 'react-router';
import type { IncomeAndSpending, NetWorth } from '@/api/client';
import { useBooks, useIncomeAndSpending, useNetWorth } from '@/api/queries';
import { AgedDebtReport, BalanceSheetReport, TaxOwedReport, TrialBalanceReport } from '@/components/BusinessReports';
import { MonthsChart } from '@/components/MonthsChart';
import { NetWorthChart } from '@/components/NetWorthChart';
import { first, number, Report, Scroll } from '@/components/Report';
import { Input, Select } from '@/components/ui/form';
import { Card, Empty, Title } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { Amount } from '@/lib/csv';
import { periods, showDate, showMonth, showShortMonth, today } from '@/lib/dates';
import { plainMoney } from '@/lib/money';

const VIEWS = {
  personal: { income: 'Income and spending', worth: 'Net worth', deductible: 'Tax-deductible spending' },
  business: {
    income: 'Profit and loss', sheet: 'Balance sheet', invoice: 'Owed by customers', bill: 'Owed to vendors', tax: 'Tax', deductible: 'Tax-deductible expenses', trial: 'Trial balance',
  },
};
/** These show one day instead of a period. */
const DAY_VIEWS = ['sheet', 'invoice', 'bill', 'trial'];

/** The report and its period live in the address, so a report can be bookmarked or shared. */
export function Reports() {
  const { entity } = useBooks();
  const [params, setParams] = useSearchParams();
  const views: Record<string, string> = VIEWS[entity.kind === 'business' ? 'business' : 'personal'];
  const asked = params.get('view') ?? '';
  const view = asked in views ? asked : 'income';
  const now = today(entity.timezone);
  const date = params.get('date') ?? now;
  const choices = periods(now, entity.fiscal_year_start_month);
  const preset = choices.find((p) => p.key === (params.get('period') ?? ({ tax: '3-months', deductible: 'year' }[view] ?? '6-months')));
  const custom = { from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const range = preset ? { from: preset.from, to: preset.to } : custom;
  const onDay = DAY_VIEWS.includes(view);
  const valid = onDay ? Boolean(date) : Boolean(range.from && range.to && range.from <= range.to);
  const set = (values: Record<string, string>) => setParams((old) => ({ ...Object.fromEntries(old), ...values }), { replace: true });

  return (
    <div className="grid gap-4">
      <Title>Reports</Title>
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <Select label="Report" className="w-full sm:w-64" value={view} onChange={(e) => set({ view: e.target.value })}>
          {Object.entries(views).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        {onDay ? <Input label="At the end of" type="date" className="w-full sm:w-44" value={date} onChange={(e) => set({ date: e.target.value })} /> : (
          <Select label="Period" className="w-full sm:w-64" value={preset?.key ?? 'custom'}
            onChange={(e) => set(e.target.value === 'custom' ? { period: 'custom', from: range.from, to: range.to } : { period: e.target.value })}>
            {choices.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            <option value="custom">Other dates…</option>
          </Select>
        )}
        {!onDay && !preset && (
          <>
            <Input label="From" type="date" className="flex-1 sm:max-w-44" value={custom.from} onChange={(e) => set({ from: e.target.value })} />
            <Input label="To" type="date" className="flex-1 sm:max-w-44" value={custom.to} onChange={(e) => set({ to: e.target.value })}
              error={custom.from && custom.to && !valid ? 'Must be after From' : null} />
          </>
        )}
      </div>
      {!valid ? <Card><Empty title={onDay ? 'Choose a date' : 'Choose both dates'} /></Card>
        : view === 'worth' ? <WorthReport range={range} />
          : view === 'sheet' ? <BalanceSheetReport date={date} />
            : view === 'trial' ? <TrialBalanceReport date={date} />
              : view === 'tax' ? <TaxOwedReport range={range} />
                : view === 'invoice' || view === 'bill' ? <AgedDebtReport key={view} type={view} date={date} />
                  : <IncomeReport key={view} range={range} only={view === 'deductible'} />}
    </div>
  );
}

/** With `only`, just the part that can be deducted from taxable income. */
function IncomeReport({ range, only }: { range: { from: string; to: string }; only: boolean }) {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '';
  const business = entity.kind === 'business';
  const words = only ? { title: business ? 'Tax-deductible expenses' : 'Tax-deductible spending', spending: business ? 'Expenses' : 'Spending', saved: '' } : business ? { title: 'Profit and loss', spending: 'Expenses', saved: 'Profit' } : { title: 'Income and spending', spending: 'Spending', saved: 'Saved' };
  const result = useIncomeAndSpending(entity.id, range);
  const wide = (r: IncomeAndSpending) => r.months.length > 1;

  const rowsOf = (r: IncomeAndSpending) => only ? [{ title: words.spending, section: r.deductible }] : [
    { title: 'Income', section: r.income }, { title: words.spending, section: r.spending },
  ];
  const csv = (r: IncomeAndSpending) => {
    const amounts = (x: { months: number[]; total_minor: number; previous_minor: number }) =>
      [...(wide(r) ? x.months : []), x.total_minor, x.previous_minor].map((v) => new Amount(v, currency));
    return {
      name: `${words.title.toLowerCase()} ${r.from} to ${r.to}`,
      rows: [
        ['Section', 'Category', ...(wide(r) ? r.months : []), `Total (${currency})`, `${r.previous.from} to ${r.previous.to}`],
        ...rowsOf(r).flatMap(({ title, section }) => [
          ...section.categories.map((c) => [title, name(c.account_id), ...amounts(c)]),
          [title, 'Total', ...amounts(section)],
        ]),
        ...(only ? [] : [[words.saved, 'Total', ...amounts(r.saved)]]),
      ],
    };
  };

  return (
    <Report title={words.title} subtitle={`${showDate(range.from)} to ${showDate(range.to)}, in ${currency}`} result={result} csv={csv}>
      {(r) => {
        if (only && !r.deductible.categories.length) return <Empty title="Nothing to deduct in this period"><p>Mark the categories you can deduct, such as donations or work expenses. What you already spent counts too.</p><Link to="../accounts?view=categories" className="mt-3 inline-block text-accent-foreground underline underline-offset-4">Choose categories</Link></Empty>;
        const cells = (x: { months: number[]; total_minor: number; previous_minor: number }) => (
          <>
            {wide(r) && x.months.map((v, i) => <td key={i} className={cn(number, 'font-normal')}>{plainMoney(v, currency)}</td>)}
            <td className={cn(number, 'font-medium')}>{plainMoney(x.total_minor, currency)}</td>
            <td className={cn(number, 'font-normal text-muted-foreground')}>{plainMoney(x.previous_minor, currency)}</td>
          </>
        );
        return (
          <>
            {!only && wide(r) && r.months.length <= 12 && (
              <div className="px-5 pb-5">
                <MonthsChart currency={currency} months={r.months.map((month, i) => ({ month, income_minor: r.income.months[i]!, spending_minor: r.spending.months[i]! }))} />
              </div>
            )}
            <Scroll label={`${words.title} table`}>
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
                        {/* A business also has invoices and bills, which the list of transactions doesn't show. */}
                        {business ? name(c.account_id) : <Link to={`../transactions?from=${range.from}&to=${range.to}&account=${c.account_id}`} className="underline-offset-4 hover:underline">{name(c.account_id)}</Link>}
                      </th>
                      {cells(c)}
                    </tr>
                  ))}
                  <tr className="[&>*]:pb-4 [&>td]:font-medium"><th scope="row" className={cn(first, 'font-medium')}>Total {title.toLowerCase()}</th>{cells(section)}</tr>
                </tbody>
              ))}
              {!only && <tbody><tr className="[&>*]:py-4 [&>td]:font-semibold"><th scope="row" className={cn(first, 'font-semibold')}>{words.saved}</th>{cells(r.saved)}</tr></tbody>}
            </Scroll>
            <p className="border-t px-5 py-3 text-sm text-muted-foreground">The period before is {showDate(r.previous.from)} to {showDate(r.previous.to)}.{only && ' Whether and how much you can deduct depends on your country’s rules. Check with your accountant.'}</p>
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
