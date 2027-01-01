import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button } from './button';

export const Card = ({ className, ...props }: ComponentProps<'section'>) => (
  <section className={cn('min-w-0 rounded-2xl bg-card shadow-lift', className)} {...props} />
);

export const Skeleton = ({ className }: { className?: string }) => <div className={cn('animate-pulse rounded-lg bg-muted', className)} />;

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="grid justify-items-center gap-3 px-6 py-12 text-center">
    <p className="font-medium">{title}</p>
    {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
  </div>
);

export const LoadError = ({ error, retry }: { error: Error; retry: () => void }) => (
  <div role="alert" className="grid justify-items-center gap-3 px-6 py-12 text-center">
    <p className="text-sm">{error.message}</p>
    <Button variant="outline" onClick={retry}>Try again</Button>
  </div>
);

/** A row of choices where exactly one is on. */
export function Segments<T extends string>({ label, value, options, onChange, className }:
  { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; className?: string }) {
  return (
    <fieldset className={cn('flex rounded-full bg-foreground/6 p-1', className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className="flex-1 cursor-pointer rounded-full px-2.5 py-1.5 sm:px-4 text-center transition-colors duration-200 text-sm font-medium whitespace-nowrap text-muted-foreground has-checked:bg-card has-checked:text-foreground has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground">
          <input type="radio" className="sr-only" name={label} checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

export const Title = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => (
  <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{children}</h1>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/** A category's icon on a soft tint of its own colour. */
export const CategoryIcon = ({ icon, color, className }: { icon: string | null; color: string | null; className?: string }) => (
  <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-muted text-lg', className)}
    style={color ? { backgroundColor: `color-mix(in oklab, ${color} 18%, transparent)` } : undefined}>
    {icon ?? '•'}
  </span>
);
