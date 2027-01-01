// Plans paid by card. Stripe keeps the card and charges it; `sync` copies what Stripe says into our tables (ADR-044).
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import type { Db, Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import type { Env } from '../env.ts';
import { PLANS, freeUntil, type Period, type PlanCurrency, type PlanId } from '../ledger/plans.ts';
import { ApiError } from '../lib/errors.ts';
import { STRIPE_VERSION, StripeError, cardMode, stripe, type Form } from '../lib/stripe.ts';
import { newId, nowIso } from '../lib/util.ts';

type Metadata = { plan?: PlanId; period?: Period };
type Subscription = {
  id: string; status: string; created: number; currency: string; metadata: Metadata; cancel_at_period_end: boolean; cancel_at: number | null; ended_at: number | null;
  items: { data: { id: string; current_period_start: number; current_period_end: number }[] };
};
type Invoice = { id: string; number: string | null; amount_paid: number; currency: string; created: number; status_transitions: { paid_at: number | null }; parent: { subscription_details: { metadata: Metadata | null } | null } | null };
type List<T> = { data: T[] };
export type CardOrder = { plan: PlanId; period: Period };

const HOUR = 3_600_000;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const earlier = (a: string | null | undefined, b: string) => (a && a < b ? a : b);
/** Ended ones never come back. An `incomplete` one never started. */
const LIVE = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];

const cardOf = async (db: Db, userId: string) => (await db.select().from(t.cardPlans).where(eq(t.cardPlans.userId, userId)))[0];
const planRow = async (db: Db, userId: string) => (await db.select().from(t.userPlans).where(eq(t.userPlans.userId, userId)))[0] ?? { plan: null, paidUntil: null, trialEndsAt: null };

/** Makes our tables say what Stripe says now. Safe to repeat, and in any order. Returns the running subscription. */
export async function sync(env: Env, db: Db, customerId: string): Promise<Subscription | undefined> {
  const [card] = await db.select().from(t.cardPlans).where(eq(t.cardPlans.customerId, customerId));
  // The Stripe account may also sell other things.
  if (!card) return;
  const { userId } = card;
  const [all, invoices, plan] = await Promise.all([
    stripe<List<Subscription>>(env, 'GET', 'subscriptions', { customer: customerId, status: 'all', limit: 20 }),
    stripe<List<Invoice>>(env, 'GET', 'invoices', { customer: customerId, status: 'paid', limit: 12 }),
    planRow(db, userId),
  ]);
  const ours = all.data.filter((s) => s.metadata.plan && s.metadata.plan in PLANS && s.items.data.length).sort((a, b) => b.created - a.created);
  const live = ours.find((s) => LIVE.includes(s.status));
  const now = nowIso();
  const statements: Statement[] = [];
  const setPlan = (planId: PlanId, paidUntil: string) => db.insert(t.userPlans).values({ userId, plan: planId, paidUntil, updatedAt: now })
    .onConflictDoUpdate({ target: t.userPlans.userId, set: { plan: planId, paidUntil, updatedAt: now } });
  if (live) {
    const { current_period_start: start, current_period_end: end } = live.items.data[0]!;
    const paying = live.status === 'active' || live.status === 'trialing';
    // Stripe starts the next period before the card is charged, so without the money only the time before it counts.
    statements.push(
      setPlan(live.metadata.plan!, paying ? iso(end) : earlier(plan.paidUntil, iso(start))),
      db.update(t.cardPlans).set({
        subscriptionId: live.id, status: paying ? 'active' : 'unpaid', period: live.metadata.period === 'year' ? 'year' : 'month', currency: live.currency.toUpperCase() as PlanCurrency,
        renews: !live.cancel_at_period_end && !live.cancel_at, nextAt: iso(end), updatedAt: now,
      }).where(eq(t.cardPlans.userId, userId)),
    );
  } else if (card.subscriptionId) {
    const over = ours.find((s) => s.id === card.subscriptionId);
    if (over?.ended_at && plan.plan) statements.push(setPlan(plan.plan, earlier(plan.paidUntil, iso(over.ended_at))));
    statements.push(db.update(t.cardPlans).set({ subscriptionId: null, status: null, renews: false, nextAt: null, updatedAt: now }).where(eq(t.cardPlans.userId, userId)));
  }
  for (const i of invoices.data) {
    const bought = i.parent?.subscription_details?.metadata;
    const currency = i.currency.toUpperCase();
    if (i.amount_paid <= 0 || !bought?.plan || !(bought.plan in PLANS) || (currency !== 'USD' && currency !== 'PKR')) continue;
    statements.push(db.insert(t.planPayments).values({
      id: newId(), userId, plan: bought.plan, period: bought.period === 'year' ? 'year' : 'month', amountMinor: i.amount_paid, currency, method: 'Card', reference: i.number ?? i.id,
      status: 'received', handledAt: iso(i.status_transitions.paid_at ?? i.created), requestKey: `stripe ${i.id}`, createdAt: iso(i.created),
    }).onConflictDoNothing());
  }
  if (statements.length) await db.batch(statements as [Statement]);
  return live;
}

/** Like `sync`, for someone who may never have paid by card. */
async function syncUser(env: Env, db: Db, userId: string) {
  const card = await cardOf(db, userId);
  return card && sync(env, db, card.customerId);
}

const productId = (plan: PlanId) => `myserly_${plan}`;
const priceOf = ({ plan, period }: CardOrder, currency: PlanCurrency): Form => ({
  product: productId(plan), currency: currency.toLowerCase(), unit_amount: PLANS[plan].price[currency][period], recurring: { interval: period },
});

/** Our plans are added to Stripe the first time someone buys them, so nothing has to be set up there by hand. */
async function withProduct<T>(env: Env, plan: PlanId, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof StripeError && error.missing && error.param?.includes('product'))) throw error;
    await stripe(env, 'POST', 'products', { id: productId(plan), name: `Myserly ${PLANS[plan].name}`, description: PLANS[plan].text }).catch((e: unknown) => {
      if (!(e instanceof StripeError && e.stripeCode === 'resource_already_exists')) throw e;
    });
    return run();
  }
}

/** When the card is charged first. Stripe wants at least two days, so the customer gets those rather than lose any. */
function firstCharge(current: Parameters<typeof freeUntil>[1], plan: PlanId): number | undefined {
  const now = Date.now();
  const free = freeUntil(now, current, plan);
  return free > now ? Math.ceil(Math.min(Math.max(free, now + 49 * HOUR), now + 729 * 24 * HOUR) / 1000) : undefined;
}

export const cardPlanRuns = () => new ApiError('card_plan', 'This plan is paid by card and renews by itself');

/** Refuses while the card pays, because the next charge would undo the change. */
export async function withoutCard(db: Db, userId: string): Promise<void> {
  if ((await cardOf(db, userId))?.subscriptionId) throw cardPlanRuns();
}

/** Returns the address of Stripe's page where the customer enters the card. */
export async function checkout(env: Env, db: Db, user: { id: string; email: string; name: string }, order: CardOrder & { currency: PlanCurrency }): Promise<{ url: string }> {
  if (cardMode(env) === 'off') throw new StripeError('Paying by card isn’t set up yet');
  const [waiting] = await db.select({ id: t.planPayments.id }).from(t.planPayments).where(and(eq(t.planPayments.userId, user.id), eq(t.planPayments.status, 'waiting')));
  if (waiting) throw new ApiError('payment_waiting', 'You already told us about a payment. Take it back first to pay by card.');
  let card = await cardOf(db, user.id);
  if (card) {
    const old = card;
    try {
      if (await sync(env, db, old.customerId)) throw cardPlanRuns();
      // Two open pages could otherwise both be paid.
      const open = await stripe<List<{ id: string }>>(env, 'GET', 'checkout/sessions', { customer: old.customerId, status: 'open', limit: 10 });
      await Promise.all(open.data.map((s) => stripe(env, 'POST', `checkout/sessions/${s.id}/expire`)));
    } catch (error) {
      // The customer was removed in Stripe, or belongs to its test mode.
      if (!(error instanceof StripeError && error.missing)) throw error;
      await db.delete(t.cardPlans).where(eq(t.cardPlans.userId, user.id));
      card = undefined;
    }
  }
  if (!card) {
    const made = await stripe<{ id: string }>(env, 'POST', 'customers', { email: user.email, name: user.name, metadata: { user_id: user.id } });
    await db.insert(t.cardPlans).values({ userId: user.id, customerId: made.id, updatedAt: nowIso() }).onConflictDoNothing({ target: t.cardPlans.userId });
    card = (await cardOf(db, user.id))!;
  }
  const customer = card.customerId;
  const trialEnd = firstCharge(await planRow(db, user.id), order.plan);
  const session = await withProduct(env, order.plan, () => stripe<{ url: string }>(env, 'POST', 'checkout/sessions', {
    mode: 'subscription', customer, client_reference_id: user.id, payment_method_types: ['card'],
    success_url: `${env.WEB_ORIGIN}/my-plan?card=done`, cancel_url: `${env.WEB_ORIGIN}/my-plan`,
    line_items: [{ quantity: 1, price_data: priceOf(order, order.currency) }],
    subscription_data: { metadata: { plan: order.plan, period: order.period, user_id: user.id }, trial_end: trialEnd },
  }));
  return { url: session.url };
}

/** Another plan or period on the same card. With `preview` it only says what would be charged now. */
export async function changeCardPlan(env: Env, db: Db, userId: string, order: CardOrder, preview: boolean): Promise<{ due_minor: number; currency: PlanCurrency; next_at: string }> {
  const live = await syncUser(env, db, userId);
  if (!live) throw new ApiError('not_found', 'You have no plan that is paid by card');
  if (live.status !== 'active' && live.status !== 'trialing') throw new StripeError('Your last card payment failed. Update the card first.');
  const currency = live.currency.toUpperCase() as PlanCurrency;
  const item = live.items.data[0]!;
  const items = [{ id: item.id, price_data: priceOf(order, currency) }];
  // Time that wasn't charged yet is turned into time of the new plan, as with any change of plan.
  const trialEnd = live.status === 'trialing'
    ? firstCharge({ plan: live.metadata.plan!, paidUntil: iso(item.current_period_end), trialEndsAt: (await planRow(db, userId)).trialEndsAt }, order.plan) : undefined;
  if (preview) {
    const invoice = await withProduct(env, order.plan, () => stripe<{ amount_due: number }>(env, 'POST', 'invoices/create_preview', {
      subscription: live.id, subscription_details: { items, proration_behavior: 'always_invoice', trial_end: trialEnd },
    }));
    return { due_minor: trialEnd ? 0 : Math.max(0, invoice.amount_due), currency, next_at: trialEnd ? iso(trialEnd) : iso(item.current_period_end) };
  }
  await withProduct(env, order.plan, () => stripe(env, 'POST', `subscriptions/${live.id}`, {
    items, proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete', cancel_at_period_end: false, trial_end: trialEnd,
    metadata: { plan: order.plan, period: order.period },
  }));
  const after = await syncUser(env, db, userId);
  return { due_minor: 0, currency, next_at: iso((after ?? live).items.data[0]!.current_period_end) };
}

/** After coming back from Stripe's page, so that the plan is on even before Stripe tells us. */
export async function refreshCard(env: Env, db: Db, userId: string): Promise<void> {
  await syncUser(env, db, userId);
}

/** Stripe's page for another card, the receipts, and cancelling. */
export async function portal(env: Env, db: Db, userId: string): Promise<{ url: string }> {
  const card = await cardOf(db, userId);
  if (!card) throw new ApiError('not_found', 'You have no plan that is paid by card');
  const known = await stripe<List<{ id: string; metadata: { app?: string } }>>(env, 'GET', 'billing_portal/configurations', { active: true, limit: 100 });
  const back = `${env.WEB_ORIGIN}/my-plan?card=back`;
  const configuration = known.data.find((c) => c.metadata.app === 'myserly') ?? await stripe<{ id: string }>(env, 'POST', 'billing_portal/configurations', {
    metadata: { app: 'myserly' }, default_return_url: back,
    features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: 'at_period_end' } },
  });
  const { url } = await stripe<{ url: string }>(env, 'POST', 'billing_portal/sessions', { customer: card.customerId, configuration: configuration.id, return_url: back });
  return { url };
}

/** Part of deleting a login: ends the plan at once and removes the person from Stripe. Fails rather than leave a card being charged. */
export async function forgetCard(env: Env, db: Db, userId: string): Promise<void> {
  const card = await cardOf(db, userId);
  if (!card || (cardMode(env) === 'off' && !card.subscriptionId)) return;
  await stripe(env, 'DELETE', `customers/${card.customerId}`).catch((e: unknown) => {
    if (!(e instanceof StripeError && e.missing)) throw e;
  });
}

/** Renewals that Stripe should have told us about. */
export async function syncDue(env: Env, db: Db): Promise<void> {
  if (cardMode(env) === 'off') return;
  const due = await db.select({ customerId: t.cardPlans.customerId }).from(t.cardPlans)
    .where(and(isNotNull(t.cardPlans.subscriptionId), lt(t.cardPlans.nextAt, nowIso()))).orderBy(t.cardPlans.updatedAt).limit(10);
  for (const { customerId } of due) await sync(env, db, customerId).catch((error: unknown) => console.error('card renewal', customerId, error));
}

// ---------------------------------------------------------------- Stripe telling us

const EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed'];

/** Only Stripe and we know this address. And an event is only a hint to look: what counts is what Stripe answers then. */
async function hookToken(env: Env): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.BETTER_AUTH_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('stripe events'));
  return [...new Uint8Array(mac).slice(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const hookUrl = async (env: Env) => `${env.API_ORIGIN}/v1/stripe/${await hookToken(env)}`;

export async function receive(env: Env, db: Db, token: string, event: unknown): Promise<void> {
  if (token !== await hookToken(env)) throw new ApiError('not_found', 'Page not found');
  const customer = (event as { data?: { object?: { customer?: unknown } } } | null)?.data?.object?.customer;
  if (typeof customer === 'string' && cardMode(env) !== 'off') await sync(env, db, customer);
}

type Hook = { id: string; url: string; status: string };
const findHook = async (env: Env) => {
  const url = await hookUrl(env);
  return (await stripe<List<Hook>>(env, 'GET', 'webhook_endpoints', { limit: 100 })).data.find((h) => h.url === url && h.status === 'enabled');
};

/** For super users. `connected`: Stripe tells us about payments. */
export async function cardSetup(env: Env) {
  const mode = cardMode(env);
  return { mode, connected: mode !== 'off' && Boolean(await findHook(env)) };
}

export async function connectCards(env: Env) {
  if (!(await findHook(env))) await stripe(env, 'POST', 'webhook_endpoints', { url: await hookUrl(env), enabled_events: EVENTS, api_version: STRIPE_VERSION, description: 'Myserly plans' });
  return cardSetup(env);
}
