import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as Base } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button, buttonVariants } from './button';
import { FormError, Input } from './form';

const backdrop = 'fixed inset-0 bg-[#052a22]/45 backdrop-blur-sm transition-opacity duration-300 data-ending-style:opacity-0 data-starting-style:opacity-0';
const popup = 'fixed z-10 flex flex-col overflow-hidden bg-card shadow-2xl transition duration-300 ease-settle data-ending-style:opacity-0 data-ending-style:duration-150 data-starting-style:opacity-0 motion-safe:max-sm:data-starting-style:translate-y-full motion-safe:sm:data-starting-style:scale-90 inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[1.75rem] sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:max-h-[90dvh] sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[1.75rem]';

/** A sheet from the bottom on phones, a centred window on larger screens. */
export function Dialog({ title, onClose, children, className }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  return (
    <Base.Root open onOpenChange={(open) => !open && onClose()}>
      <Base.Portal>
        <Base.Backdrop className={backdrop} />
        <Base.Popup className={cn(popup, 'sm:max-w-lg', className)}>
          <div className="flex items-center justify-between pt-4 pr-3 pb-1 pl-6">
            <Base.Title className="text-xl font-semibold tracking-tight">{title}</Base.Title>
            <Base.Close className={buttonVariants({ variant: 'ghost', size: 'icon' })} aria-label="Close"><X /></Base.Close>
          </div>
          <div className="overflow-y-auto p-6 pt-3">{children}</div>
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

export function Confirm({ title, children, action, dismiss = 'Cancel', busy, error, primary, word, onConfirm, onClose }:
  { title: string; children: ReactNode; action: string; dismiss?: string; busy: boolean; error?: unknown; /** Not something to be warned about. */ primary?: boolean; /** Has to be typed before the button works. For what can never be brought back. */ word?: string; onConfirm: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const sure = !word || typed.trim().toLowerCase() === word.trim().toLowerCase();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdrop} />
        <AlertDialog.Popup className={cn(popup, 'gap-4 p-6 sm:max-w-md')}>
          <AlertDialog.Title className="text-xl font-semibold tracking-tight">{title}</AlertDialog.Title>
          <AlertDialog.Description render={<div />} className="text-sm text-muted-foreground">{children}</AlertDialog.Description>
          {word && <Input label={`Type “${word}” to confirm`} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />}
          <FormError error={error} />
          <div className="flex justify-end gap-2">
            <AlertDialog.Close className={buttonVariants({ variant: 'outline' })}>{dismiss}</AlertDialog.Close>
            <Button variant={primary ? 'default' : 'destructive'} busy={busy} disabled={!sure} onClick={onConfirm}>{action}</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
