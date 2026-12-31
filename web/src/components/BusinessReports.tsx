import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { AgedReport, AgedType, BalanceSheet, TaxReport, TrialBalance } from '@/api/client';
import { useAged, useBalanceSheet, useBooks, useTaxReport, useTrialBalance } from '@/api/queries';
import { cn } from '@/lib/cn';
import { Amount } from '@/lib/csv';
import { showDate } from '@/lib/dates';
import { percent, WORDS } from '@/lib/documents';
import { plainMoney } from '@/lib/money';
import { first, number, Report, Scroll } from './Report';
import { Empty } from './ui/misc';

const Head = ({ columns }: { columns: string[] }) => (
  <thead className="border-b text-muted-foreground">
    <tr>{columns.map((c, i) => <th key={c} scope="col" className={cn(i ? number : first, 'font-medium')}>{c}</th>)}</tr>
  </thead>
);
const Note = ({ children }: { children: ReactNode }) => <p className="border-t px-5 py-3 text-sm text-muted-foreground">{children}</p>;

/** What the reports share: the currency, account names, and a row of amounts. */
function useTable() {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  return {
    entity, currency,
    name: (id: string) => accounts.find((a) => a.id === id)?.name ?? '',
    amounts: (values: number[]) => values.map((v) => new Amount(v, currency)),
    row: (label: ReactNode, values: (number | null)[], className?: string, key?: string) => (
      <tr key={key ?? String(label)} className={className}>
        <th scope="row" className={cn(first, !className && 'font-normal')}>{label}</th>
        {values.map((v, i) => <td key={i} className={number}>{v === null ? '' : plainMoney(v, currency)}</td>)}
      </tr>
    ),
  };
}
const TOTAL = 'font-medium [&>*]:pb-4';

export function BalanceSheetReport({ date }: { date: string }) {
  const { entity, currency, name, amounts, row } = useTable();
  const result = useBalanceSheet(entity.id, date);
  const groups = (r: BalanceSheet) => [
    { title: 'Assets', rows: r.assets.accounts.map((a) => [name(a.account_id), a.balance_minor] as const), total: r.assets.total_minor },
    { title: 'Liabilities', rows: r.liabilities.accounts.map((a) => [name(a.account_id), a.balance_minor] as const), total: r.liabilities.total_minor },
    {
      title: 'Equity', total: r.equity.total_minor, rows: [
        ...r.equity.accounts.map((a) => [name(a.account_id), a.balance_minor] as const),
        ['Profit from earlier years', r.equity.earlier_profit_minor] as const, [`Profit since ${showDate(r.year_from)}`, r.equity.year_profit_minor] as const,
      ],
    },
  ];
  return (
    <Report title="Balance sheet" subtitle={`At the end of ${showDate(date)}, in ${currency}`} result={result} csv={(r) => ({
      name: `balance sheet ${r.date}`,
      rows: [['Section', 'Account', currency], ...groups(r).flatMap((g) => [...g.rows.map(([label, v]) => [g.title, label, ...amounts([v])]), [g.title, 'Total', ...amounts([g.total])]])],
    })}>
      {(r) => (
        <>
          <Scroll label="Balance sheet table">
            <Head columns={['Account', 'Amount']} />
            {groups(r).map((g) => (
              <tbody key={g.title} className="border-b">
                <tr><th scope="rowgroup" className={cn(first, 'pt-4 font-semibold')}>{g.title}</th></tr>
                {g.rows.map(([label, v], i) => row(label, [v], undefined, String(i)))}
                {row(`Total ${g.title.toLowerCase()}`, [g.total], TOTAL)}
              </tbody>
            ))}
          </Scroll>
          <Note>Assets always equal liabilities plus equity: {plainMoney(r.assets.total_minor, currency)} = {plainMoney(r.liabilities.total_minor, currency)} + {plainMoney(r.equity.total_minor, currency)}.</Note>
        </>
      )}
    </Report>
  );
}

export function TrialBalanceReport({ date }: { date: string }) {
  const { entity, currency, name, amounts, row } = useTable();
  const result = useTrialBalance(entity.id, date);
  const rows = (r: TrialBalance) => {
    const e = r.earlier_profit;
    return [
      ...r.accounts.map((a) => ({ label: name(a.account_id), sides: [a.debit_minor, a.credit_minor] })),
      ...(e.debit_minor || e.credit_minor ? [{ label: 'Profit from earlier years', sides: [e.debit_minor, e.credit_minor] }] : []),
    ];
  };
  return (
    <Report title="Trial balance" subtitle={`At the end of ${showDate(date)}, in ${currency}`} result={result} csv={(r) => ({
      name: `trial balance ${r.date}`,
      rows: [['Account', 'Debit', 'Credit'], ...rows(r).map((x) => [x.label, ...amounts(x.sides)]), ['Total', ...amounts([r.debit_minor, r.credit_minor])]],
    })}>
      {(r) => (!rows(r).length ? <Empty title="Nothing recorded by this date" /> : (
        <>
          <Scroll label="Trial balance table">
            <Head columns={['Account', 'Debit', 'Credit']} />
            <tbody>{rows(r).map((x, i) => row(x.label, x.sides.map((v) => v || null), undefined, String(i)))}</tbody>
            <tbody className="border-t">{row('Total', [r.debit_minor, r.credit_minor], 'font-semibold [&>*]:py-4')}</tbody>
          </Scroll>
          <Note>Income and expenses count from {showDate(r.year_from)}, when the financial year started.</Note>
        </>
      ))}
    </Report>
  );
}

export function TaxOwedReport({ range }: { range: { from: string; to: string } }) {
  const { entity, currency, amounts, row } = useTable();
  const result = useTaxReport(entity.id, range);
  const groups = (r: TaxReport) => [
    { title: 'Sales', side: r.sales, tax: 'Tax you charged' }, { title: 'Purchases', side: r.purchases, tax: 'Tax you paid' },
  ];
  const rate = (r: TaxReport['sales']['rates'][number]) => (r.rate_ppm && !r.name.includes('%') ? `${r.name} (${percent(r.rate_ppm)})` : r.name);
  return (
    <Report title="Tax" subtitle={`${showDate(range.from)} to ${showDate(range.to)}, in ${currency}`} result={result} csv={(r) => ({
      name: `tax ${r.from} to ${r.to}`,
      rows: [
        ['Section', 'Rate', 'Amount without tax', 'Tax'],
        ...groups(r).flatMap((g) => [...g.side.rates.map((x) => [g.title, rate(x), ...amounts([x.net_minor, x.tax_minor])]), [g.title, 'Total', ...amounts([g.side.net_minor, g.side.tax_minor])]]),
        ['To pay', '', '', ...amounts([r.to_pay_minor])],
      ],
    })}>
      {(r) => (
        <>
          <Scroll label="Tax table">
            <Head columns={['Rate', 'Amount without tax', 'Tax']} />
            {groups(r).map((g) => (
              <tbody key={g.title} className="border-b">
                <tr><th scope="rowgroup" className={cn(first, 'pt-4 font-semibold')}>{g.title}</th></tr>
                {g.side.rates.map((x) => row(rate(x), [x.net_minor, x.tax_minor], undefined, x.tax_rate_id))}
                {row(g.tax, [g.side.net_minor, g.side.tax_minor], TOTAL)}
              </tbody>
            ))}
            <tbody>{row(r.to_pay_minor < 0 ? 'Refund due to you' : 'To pay', [null, Math.abs(r.to_pay_minor)], 'font-semibold [&>*]:py-4')}</tbody>
          </Scroll>
          <Note>
            Counts invoices, bills and credits by their date, paid or not. Lines without a tax rate, and expenses added as plain transactions, aren’t included.
            Check with your accountant before you file.
          </Note>
        </>
      )}
    </Report>
  );
}

const BUCKETS = ['Not due yet', '1–30 days late', '31–60 days late', '61–90 days late', 'Over 90 days late'];

export function AgedDebtReport({ type, date }: { type: AgedType; date: string }) {
  const { entity, currency, amounts, row } = useTable();
  const result = useAged(entity.id, type, date);
  const credits = (r: AgedReport) => r.credit_minor > 0;
  const title = type === 'invoice' ? 'Owed by customers' : 'Owed to vendors';
  return (
    <Report<AgedReport> title={title} subtitle={`Unpaid ${WORDS[type].many.toLowerCase()} at the end of ${showDate(date)}, in ${currency}`} result={result} csv={(r) => ({
      name: `${title.toLowerCase()} ${r.date}`,
      rows: [[WORDS[type].contact, ...BUCKETS, 'Unused credit', 'Total'], ...r.contacts.map((c) => [c.name, ...amounts([...c.buckets, -c.credit_minor, c.total_minor])]), ['Total', ...amounts([...r.buckets, -r.credit_minor, r.total_minor])]],
    })}>
      {(r) => (!r.contacts.length ? <Empty title="Nothing was unpaid" /> : (
        <Scroll label={`${title} table`}>
          <Head columns={[WORDS[type].contact, ...BUCKETS, ...(credits(r) ? ['Unused credit'] : []), 'Total']} />
          <tbody>
            {r.contacts.map((c) => row(<Link className="underline-offset-4 hover:underline" to={`../${WORDS[type].path}?state=unpaid&contact=${c.contact_id}`}>{c.name}</Link>,
              [...c.buckets.map((v) => v || null), ...(credits(r) ? [-c.credit_minor || null] : []), c.total_minor], undefined, c.contact_id))}
          </tbody>
          <tbody className="border-t">{row('Total', [...r.buckets, ...(credits(r) ? [-r.credit_minor] : []), r.total_minor], 'font-semibold [&>*]:py-4')}</tbody>
        </Scroll>
      ))}
    </Report>
  );
}
