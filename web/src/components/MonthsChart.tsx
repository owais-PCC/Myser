import type { Summary } from '@/api/client';
import { showMonth, showShortMonth } from '@/lib/dates';
import { compactMoney, money } from '@/lib/money';

/** A round number at or above `value`, that divides into four round steps. */
function ceiling(value: number, unit: number) {
  const target = Math.max(value / unit, 4);
  const power = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 4, 6, 8, 10].map((n) => n * power).find((n) => n >= target)! * unit;
}

/** Income and spending side by side for each month. */
export function MonthsChart({ months, currency, unit }: { months: Summary['months']; currency: string; unit: number }) {
  const top = ceiling(Math.max(...months.flatMap((m) => [m.income_minor, m.spending_minor])), unit);
  const height = (value: number) => `${(Math.max(value, 0) / top) * 100}%`;
  const series = [
    { key: 'income_minor', label: 'Income', className: 'bg-chart-income' },
    { key: 'spending_minor', label: 'Spending', className: 'bg-chart-spending' },
  ] as const;
  return (
    <div className="grid gap-4">
      <div className="flex gap-4 text-sm text-muted-foreground" aria-hidden>
        {series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><i className={`size-2.5 rounded-xs ${s.className}`} />{s.label}</span>)}
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        <div className="relative w-12 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
          {[0, 1, 2, 3, 4].map((n) => (
            <span key={n} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${n * 25}%` }}>{compactMoney((top / 4) * n, currency)}</span>
          ))}
        </div>
        <div className="relative h-48">
          {[0, 1, 2, 3, 4].map((n) => <div key={n} className="absolute inset-x-0 border-t" style={{ bottom: `${n * 25}%` }} />)}
          <ul className="absolute inset-0 flex">
            {months.map((m, i) => (
              <li key={m.month} tabIndex={0} className="group relative flex flex-1 items-end justify-center gap-0.5 rounded-sm hover:bg-muted/60"
                aria-label={`${showMonth(m.month)}: income ${money(m.income_minor, currency)}, spending ${money(m.spending_minor, currency)}`}>
                {series.map((s) => <div key={s.key} className={`w-2/5 max-w-6 rounded-t ${s.className}`} style={{ height: height(m[s.key]) }} />)}
                <div role="presentation" className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg border bg-card p-3 text-xs whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block ${i < 2 ? 'left-0' : i > months.length - 3 ? 'right-0' : ''}`}
                  style={{ bottom: 'auto', top: 0 }}>
                  <p className="mb-1.5 font-medium">{showMonth(m.month)}</p>
                  {series.map((s) => (
                    <p key={s.key} className="flex items-center gap-1.5"><i className={`size-2 rounded-xs ${s.className}`} />
                      <span className="text-muted-foreground">{s.label}</span><span className="ml-auto pl-4 font-medium tabular-nums">{money(m[s.key], currency)}</span></p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <span />
        <div className="mt-2 flex text-xs text-muted-foreground" aria-hidden>
          {months.map((m) => <span key={m.month} className="flex-1 text-center">{showShortMonth(m.month)}</span>)}
        </div>
      </div>
      <details className="text-sm">
        <summary className="text-muted-foreground">Show as a table</summary>
        <table className="mt-2 w-full">
          <thead><tr className="border-b text-muted-foreground">
            <th scope="col" className="py-1.5 text-left font-medium">Month</th>
            <th scope="col" className="py-1.5 text-right font-medium">Income</th>
            <th scope="col" className="py-1.5 text-right font-medium">Spending</th>
          </tr></thead>
          <tbody>{months.map((m) => (
            <tr key={m.month}><th scope="row" className="py-1.5 text-left font-normal">{showMonth(m.month)}</th>
              <td className="py-1.5 text-right tabular-nums">{money(m.income_minor, currency)}</td>
              <td className="py-1.5 text-right tabular-nums">{money(m.spending_minor, currency)}</td></tr>
          ))}</tbody>
        </table>
      </details>
    </div>
  );
}
