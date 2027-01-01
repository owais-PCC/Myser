import { useBooks } from '@/api/queries';
import { showMonth, showShortMonth } from '@/lib/dates';
import { decimalsOf, money } from '@/lib/money';
import { scale } from '@/lib/scale';
import { cn } from '@/lib/cn';
import { ChartColumn, ChartFrame, Legend } from './ChartFrame';

const seriesFor = (business: boolean) => [
  { key: 'income_minor', label: 'Income', className: 'bg-chart-income' },
  { key: 'spending_minor', label: business ? 'Expenses' : 'Spending', className: 'bg-chart-spending' },
] as const;

/** Income and spending side by side for each month. */
export function MonthsChart({ months, currency }: { months: { month: string; income_minor: number; spending_minor: number }[]; currency: string }) {
  const series = seriesFor(useBooks().entity.kind === 'business');
  const axis = scale(months.flatMap((m) => [m.income_minor, m.spending_minor]), 10 ** decimalsOf(currency));
  const zero = axis.position(0);
  return (
    <div className="grid gap-4">
      <Legend series={[...series]} />
      <ChartFrame axis={axis} currency={currency} labels={months.map((m) => showShortMonth(m.month))}>
        <ul className="absolute inset-0 flex">
          {months.map((m, i) => (
            <ChartColumn key={m.month} index={i} count={months.length} title={showMonth(m.month)}
              values={series.map((s) => ({ ...s, amount: money(m[s.key], currency) }))}
              currencyText={`${showMonth(m.month)}: ${series.map((s) => `${s.label.toLowerCase()} ${money(m[s.key], currency)}`).join(', ')}`}>
              {series.map((s) => {
                const at = axis.position(m[s.key]);
                // More refunded than spent gives a bar below zero.
                return (
                  <div key={s.key} className="relative h-full w-2/5 max-w-6">
                    <div className={cn('absolute inset-x-0', at < zero ? 'grow-down rounded-b-lg' : 'grow-up rounded-t-lg', s.className)} style={{ animationDelay: `${i * 50}ms`, bottom: `${Math.min(at, zero)}%`, height: `${Math.abs(at - zero)}%` }} />
                  </div>
                );
              })}
            </ChartColumn>
          ))}
        </ul>
      </ChartFrame>
    </div>
  );
}
