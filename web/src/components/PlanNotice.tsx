import { Link } from 'react-router';
import type { Entity, Me } from '@/api/client';
import { daysLeft, planLine } from '@/lib/plans';
import { buttonVariants } from './ui/button';
import { Card } from './ui/misc';

/** Above every page of the books: why nothing can be added, or that this will soon be so. */
export function PlanNotice({ me: { plan }, entity }: { me: Me; entity: Entity }) {
  const owner = entity.role === 'owner';
  const soon = owner && (plan.status === 'late' || ((plan.status === 'trial' || (plan.status === 'paid' && !plan.card?.renews)) && daysLeft(plan.ends_at!) <= 7));
  const ended = plan.status === 'ended' || plan.status === 'none';
  const text = entity.view_only === 'people' ? 'The plan of these books has room for fewer people, so you can only view them.'
    : entity.view_only === 'plan' ? (!owner ? 'You can only view these books for now. An owner needs a plan that covers them.'
      : `${ended ? planLine(plan) : 'Your plan doesn’t cover these books.'} You can still see and download everything, but adding needs ${ended ? 'a' : 'another'} plan.`)
      : soon ? planLine(plan) : null;
  if (!text) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent px-6 py-3 text-sm text-accent-foreground print:hidden">
      <p className="min-w-0 flex-1 basis-60">{text}</p>
      {owner && <Link to="/my-plan" className={buttonVariants({ size: 'sm' })}>See plans</Link>}
    </div>
  );
}

/** In the settings. */
export const PlanCard = ({ me: { plan } }: { me: Me }) => (
  <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
    <div className="min-w-0 flex-1 basis-52"><p className="font-medium">Your plan</p><p className="text-muted-foreground">{planLine(plan)}</p></div>
    {plan.status === 'super' ? <Link to="/admin" className={buttonVariants({ variant: 'outline' })}>Super admin</Link>
      : <Link to="/my-plan" className={buttonVariants({ variant: 'outline' })}>{plan.status === 'paid' ? 'Manage plan' : 'See plans'}</Link>}
  </Card>
);
