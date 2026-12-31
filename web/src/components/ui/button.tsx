import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        outline: 'border bg-card hover:bg-muted',
        ghost: 'hover:bg-muted',
        destructive: 'border border-destructive/40 text-destructive hover:bg-destructive/10',
        link: 'text-accent-foreground underline-offset-4 hover:underline',
      },
      size: { default: 'h-10 px-4', sm: 'h-8 px-3', icon: 'size-10', link: 'h-auto' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({ className, variant, size, busy, children, type = 'button', disabled, ...props }:
  ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { busy?: boolean }) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy} {...props}>
      {busy && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
