import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { scale } from '@/lib/scale';
import { compactMoney } from '@/lib/money';

export type Series = { label: string; className: string };

export const Legend = ({ series }: { series: Series[] }) => (
  <div className="flex gap-4 text-sm text-muted-foreground" aria-hidden>
    {series.map((s) => <span key={s.label} className="flex items-center gap-1.5"><i className={cn('size-2.5 rounded-xs', s.className)} />{s.label}</span>)}
  </div>
);

/** Axis, grid lines and one column per month around whatever marks are drawn inside. */
export function ChartFrame({ axis, currency, labels, children }:
  { axis: ReturnType<typeof scale>; currency: string; labels: string[]; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3">
      <div className="relative w-14 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
        {axis.ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${axis.position(t)}%` }}>{compactMoney(t, currency)}</span>
        ))}
      </div>
      <div className="relative h-48">
        {axis.ticks.map((t) => <div key={t} className={cn('absolute inset-x-0 border-t', t === 0 && 'border-input')} style={{ bottom: `${axis.position(t)}%` }} />)}
        {children}
      </div>
      <span />
      <div className="mt-2 flex text-xs text-muted-foreground" aria-hidden>
        {labels.map((l, i) => <span key={i} className={cn('w-0 flex-1 text-center', labels.length > 6 && i % 2 === 1 && 'max-sm:invisible')}>{l}</span>)}
      </div>
    </div>
  );
}

/** One month's hover and keyboard target, with its amounts. */
export function ChartColumn({ index, count, title, values, currencyText, children }:
  { index: number; count: number; title: string; values: (Series & { amount: string })[]; currencyText: string; children?: ReactNode }) {
  return (
    <li tabIndex={0} className="group relative flex flex-1 items-end justify-center gap-0.5 rounded-sm hover:bg-muted/60" aria-label={currencyText}>
      {children}
      <div className={cn('pointer-events-none absolute top-0 z-10 hidden rounded-lg border bg-card p-3 text-xs whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block',
        index < count / 3 ? 'left-0' : index >= (count * 2) / 3 ? 'right-0' : 'left-1/2 -translate-x-1/2')}>
        <p className="mb-1.5 font-medium">{title}</p>
        {values.map((v) => (
          <p key={v.label} className="flex items-center gap-1.5"><i className={cn('size-2 rounded-xs', v.className)} />
            <span className="text-muted-foreground">{v.label}</span><span className="ml-auto pl-4 font-medium tabular-nums">{v.amount}</span></p>
        ))}
      </div>
    </li>
  );
}
