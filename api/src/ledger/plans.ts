// What each plan allows and costs (ADR-042). The server, the website and its prices page all read this.

export type PlanId = 'home' | 'solo' | 'business';
export type Period = 'month' | 'year';
export type PlanCurrency = 'USD' | 'PKR';

type PerKind = { personal: number; business: number };
/** `people` counts everyone who can open one set of books of that kind, the owner included. */
export type Limits = { books: PerKind; people: PerKind };
export type Plan = Limits & { name: string; text: string; includes: string[]; price: Record<PlanCurrency, Record<Period, number>> };

/** A year costs as much as ten months. Prices are in minor units: cents and paisa. */
const price = (usd: number, pkr: number) => ({
  USD: { month: usd * 100, year: usd * 1000 },
  PKR: { month: pkr * 100, year: pkr * 1000 },
});

export const PLANS: Record<PlanId, Plan> = {
  home: {
    name: 'Home', text: 'For you and your family', books: { personal: 1, business: 0 }, people: { personal: 5, business: 0 }, price: price(4, 450),
    includes: ['1 set of personal books', 'Shared with up to 5 people', 'Accounts, budgets and repeating entries', 'Receipts and bank statements', 'Reports to download'],
  },
  // For business books, one person more than we advertise, because the accountant comes free.
  solo: {
    name: 'Solo', text: 'For a freelancer or one small shop', books: { personal: 1, business: 1 }, people: { personal: 5, business: 3 }, price: price(9, 1200),
    includes: ['Everything in Home', '1 set of business books', 'Invoices, estimates and credit notes', 'Bills and what you owe', 'Sales tax and profit reports', '2 people, and your accountant free'],
  },
  business: {
    name: 'Business', text: 'For a growing business with a team', books: { personal: 3, business: 3 }, people: { personal: 11, business: 11 }, price: price(19, 2500),
    includes: ['Everything in Solo', '3 sets of business books', '3 sets of personal books', '10 people, and your accountant free'],
  },
};
export const PLAN_IDS = ['home', 'solo', 'business'] as const satisfies PlanId[];

/** A free month that started before people chose a plan for it has everything. Others have what their plan has (ADR-048). */
export const TRIAL: Limits = PLANS.business;
export const TRIAL_DAYS = 31;
/** A late payment doesn't stop anyone's work at once. */
export const GRACE_DAYS = 7;

const DAY = 86_400_000;

/** The same day some months later, or the last day of that month if it is shorter. */
function addMonths(time: number, months: number): number {
  const d = new Date(time);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

type Current = { plan: PlanId | null; paidUntil: string | null; trialEndsAt: string | null };

/**
 * When the time someone already has ends, if they now choose this plan. What is left of another plan is turned into
 * time of the new one by price, and a free month that is still running isn't lost. Days of grace make it earlier than now.
 */
export function freeUntil(now: number, current: Current, plan: PlanId): number {
  const start = Math.max(now, current.trialEndsAt ? Date.parse(current.trialEndsAt) : 0);
  let left = current.plan && current.paidUntil ? Date.parse(current.paidUntil) - start : 0;
  if (left > 0) left *= PLANS[current.plan!].price.USD.month / PLANS[plan].price.USD.month;
  // The days of grace were used, so they count.
  else if (left < -GRACE_DAYS * DAY) left = 0;
  return Math.round(start + left);
}

/** Until when a payment carries someone. It adds to the time they already have. */
export const paidUntil = (now: number, current: Current, plan: PlanId, period: Period): string =>
  new Date(addMonths(freeUntil(now, current, plan), period === 'year' ? 12 : 1)).toISOString();
