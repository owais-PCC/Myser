import { ChevronDown } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

const control = 'w-full min-w-0 rounded-lg border border-transparent bg-foreground/6 text-base transition-colors hover:bg-foreground/9 focus-visible:bg-transparent sm:text-sm aria-invalid:border-destructive disabled:opacity-60';

type FieldProps = { label: ReactNode; hint?: ReactNode; error?: string | null; className?: string };

function Field({ id, label, hint, error, className, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={cn('grid min-w-0 gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {error ? <p id={`${id}-note`} className="text-sm text-destructive">{error}</p>
        : hint && <p id={`${id}-note`} className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

const describe = (id: string, { hint, error }: Pick<FieldProps, 'hint' | 'error'>) =>
  ({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-note` : undefined });

export function Input({ label, hint, error, className, inputClassName, ...props }: FieldProps & { inputClassName?: string } & Omit<ComponentProps<'input'>, 'className'>) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error, className }}>
      <input {...describe(id, { hint, error })} className={cn(control, 'h-11 px-4', inputClassName)} {...props} />
    </Field>
  );
}

export function Textarea({ label, hint, error, className, ...props }: FieldProps & Omit<ComponentProps<'textarea'>, 'className'>) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error, className }}>
      <textarea {...describe(id, { hint, error })} rows={2} className={cn(control, 'px-4 py-3')} {...props} />
    </Field>
  );
}

/** The platform's own select: it works best with keyboards, screen readers and phones. */
export function Select({ label, hint, error, className, children, ...props }: FieldProps & Omit<ComponentProps<'select'>, 'className'>) {
  const id = useId();
  return (
    <Field {...{ id, label, hint, error, className }}>
      <div className="relative">
        <select {...describe(id, { hint, error })} className={cn(control, 'h-11 appearance-none truncate pr-10 pl-4 [&>option]:bg-card [&>optgroup]:bg-card')} {...props}>{children}</select>
        <ChevronDown className="pointer-events-none absolute top-3.5 right-4 size-4 text-muted-foreground" aria-hidden />
      </div>
    </Field>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}
