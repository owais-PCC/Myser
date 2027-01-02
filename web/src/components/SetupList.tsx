import { Banknote, ChevronRight, Ellipsis, Hash, PiggyBank, Repeat, Store, UserPlus, WalletCards } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api, type Setup, type SetupStep } from '@/api/client';
import { useBooks, useWrite } from '@/api/queries';
import { Button } from './ui/button';
import { FormError } from './ui/form';
import { Card } from './ui/misc';

/** The steps of the setup, with what the overview calls them. */
export const STEPS: Record<SetupStep, { label: string; icon: typeof Store }> = {
  accounts: { label: 'Add the places you keep money', icon: WalletCards }, balances: { label: 'Say how much is in each', icon: Hash },
  invoice_details: { label: 'Add your business details', icon: Store }, budget: { label: 'Set a budget', icon: PiggyBank },
  people: { label: 'Add another person', icon: UserPlus }, recurring: { label: 'Add regular payments', icon: Repeat }, first_entry: { label: 'Record your first expense', icon: Banknote },
};

/** What was skipped in the setup, until it is done or hidden. */
export function SetupList({ setup }: { setup: Setup }) {
  const { entity } = useBooks();
  const hide = useWrite(entity.id, () => api.closeSetup(entity.id), () => toast.success('Hidden. You can still do all of it from the menu.'));
  // Places and what is in them are on the same page.
  const open = setup.steps.filter((s) => !s.done);
  const left = open.filter((s) => s.id !== 'balances' || !open.some((o) => o.id === 'accounts'));
  if (setup.closed || !left.length) return null;
  const items = left.slice(0, 3).map((s) => ({ ...STEPS[s.id], to: s.id }));
  if (left.length > 3) items.push({ label: `And ${left.length - 3} more`, icon: Ellipsis, to: left[3]!.id });
  return (
    <Card className="p-3">
      <div className="flex items-center justify-between gap-3 px-3 pt-1">
        <h2 className="text-lg font-semibold tracking-tight">Finish your setup</h2>
        <Button variant="ghost" size="sm" busy={hide.isPending} onClick={() => hide.mutate(undefined)}>Hide</Button>
      </div>
      <ul className="mt-1 grid sm:grid-cols-2">
        {items.map(({ label, icon: Icon, to }) => (
          <li key={to}>
            <Link to={`setup?step=${to}`} className="springy flex items-center gap-3 rounded-lg p-3 text-sm font-medium hover:bg-muted">
              <span className="grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-accent text-accent-foreground"><Icon className="size-4.5" aria-hidden /></span>
              <span className="min-w-0 flex-1">{label}</span><ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <FormError error={hide.error} />
    </Card>
  );
}
