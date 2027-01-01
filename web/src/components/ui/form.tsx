import { useId, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '@/api/client';
import { cn } from '@/lib/cn';

export const control = 'w-full min-w-0 rounded-lg border border-transparent bg-foreground/6 text-base transition-colors hover:bg-foreground/9 focus-visible:bg-transparent sm:text-sm aria-invalid:border-destructive disabled:opacity-60';

export type FieldProps = { label: ReactNode; hint?: ReactNode; error?: string | null; className?: string };

export function Field({ id, label, hint, error, className, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={cn('grid min-w-0 gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {error ? <p id={`${id}-note`} className="text-sm text-destructive">{error}</p>
        : hint && <p id={`${id}-note`} className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const describe = (id: string, { hint, error }: Pick<FieldProps, 'hint' | 'error'>) =>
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

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error instanceof Error ? error.message : String(error)}
      {error instanceof ApiError && error.code.startsWith('plan_') && <> <Link to="/my-plan" className="font-medium underline underline-offset-4">See plans</Link></>}
    </p>
  );
}
