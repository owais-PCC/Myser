import type { NetWorth } from '@/api/client';
import { showDate, showShortMonth } from '@/lib/dates';
import { decimalsOf, money } from '@/lib/money';
import { scale } from '@/lib/scale';
import { ChartColumn, ChartFrame } from './ChartFrame';

export function NetWorthChart({ points, currency }: { points: NetWorth['points']; currency: string }) {
  const axis = scale(points.map((p) => p.net_worth_minor), 10 ** decimalsOf(currency));
  const at = points.map((p, i) => ({ x: ((i + 0.5) / points.length) * 100, y: axis.position(p.net_worth_minor) }));
  return (
    <ChartFrame axis={axis} currency={currency} labels={points.map((p) => showShortMonth(p.date.slice(0, 7)))}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
        <polyline points={at.map((p) => `${p.x},${100 - p.y}`).join(' ')} fill="none" stroke="var(--chart-spending)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <ul className="absolute inset-0 flex">
        {points.map((p, i) => (
          <ChartColumn key={p.date} index={i} count={points.length} title={showDate(p.date)}
            values={[{ label: 'Net worth', className: 'bg-chart-spending', amount: money(p.net_worth_minor, currency) }]}
            currencyText={`${showDate(p.date)}: net worth ${money(p.net_worth_minor, currency)}`}>
            <span className="absolute left-1/2 size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-chart-spending ring-2 ring-card group-hover:size-2.5" style={{ bottom: `${at[i]!.y}%` }} />
          </ChartColumn>
        ))}
      </ul>
    </ChartFrame>
  );
}
