import { PLANS, type PlanId } from '@api/plans';
import type { MyPlan } from '@/api/client';
import { showDate } from './dates';

/** The day of a moment, where the user is. */
export const dayOf = (at: string) => showDate(new Intl.DateTimeFormat('en-CA').format(new Date(at)));
export const daysLeft = (at: string, now = Date.now()) => Math.ceil((Date.parse(at) - now) / 86_400_000);

/** A plan in one line, for its owner. */
export function planLine({ status, plan, ends_at, card }: MyPlan): string {
  const day = ends_at ? dayOf(ends_at) : '';
  const name = plan ? PLANS[plan as PlanId].name : '';
  return {
    super: 'You’re a super user, so you need no plan.',
    paid: card?.renews ? `${name} plan, renews on ${day}.` : `${name} plan, paid until ${day}.`,
    trial: plan ? `${name} plan, free until ${day}.` : `Your free month, until ${day}. Everything is included.`,
    late: card ? `Your last card payment failed. Update the card by ${day} to keep adding.` : `Your ${name} plan is over. Pay by ${day} to keep adding.`,
    ended: plan ? `Your ${name} plan has ended.` : 'Your free month is over.',
    none: 'No plan yet. You only need one for books of your own, and the first month is free.',
  }[status];
}
