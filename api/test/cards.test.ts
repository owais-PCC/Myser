// Plans paid by card, against a small stand-in for Stripe that keeps customers, pages and subscriptions.
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { app } from '../src/index.ts';
import { runJobs } from '../src/repo/jobs.ts';
import { exercised, isCard, openBooks, operations, start, type Person, type World } from './harness.ts';

const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
const days = (n: number) => new Date(Date.now() + n * DAY * 1000).toISOString();
const near = (at: string, n: number) => Math.abs(Date.parse(at) - Date.now() - n * DAY * 1000) < DAY * 1000;

type Any = any;
class Stripe {
  calls: { method: string; path: string; form: URLSearchParams }[] = [];
  customers = new Set<string>();
  products = new Set<string>();
  sessions: Record<string, Any> = {};
  subs: Any[] = [];
  invoices: Any[] = [];
  hooks: Any[] = [];
  portals: Any[] = [];
  down = false;
  declines = false;
  due = 0;
  static n = 0;

  last = (path: string) => this.calls.findLast((c) => c.path.startsWith(path))!.form;
  /** What a customer does on Stripe's page. */
  pay(url: string) {
    const s = this.sessions[url.split('/').at(-1)!];
    expect(s.status).toBe('open');
    s.status = 'complete';
    const f: URLSearchParams = s.form, trial = Number(f.get('subscription_data[trial_end]')) || null;
    const meta = { plan: f.get('subscription_data[metadata][plan]'), period: f.get('subscription_data[metadata][period]') };
    const end = trial ?? now() + 30 * DAY;
    const sub = { id: `sub_${++Stripe.n}`, customer: f.get('customer'), status: trial ? 'trialing' : 'active', created: now() + Stripe.n, currency: f.get('line_items[0][price_data][currency]'), metadata: meta,
      cancel_at_period_end: false, cancel_at: null, ended_at: null, items: { data: [{ id: `si_${Stripe.n}`, current_period_start: now(), current_period_end: end }] } };
    this.subs.push(sub);
    if (!trial) this.charge(sub, Number(f.get('line_items[0][price_data][unit_amount]')));
    return sub as Any;
  }
  charge(sub: Any, amount: number) {
    this.invoices.push({ id: `in_${++Stripe.n}`, number: `M-${Stripe.n}`, customer: sub.customer, status: 'paid', amount_paid: amount, currency: sub.currency, created: now(), status_transitions: { paid_at: now() }, parent: { subscription_details: { metadata: { ...sub.metadata } } } });
  }

  fetch = async (input: string, init: { method: string; body?: URLSearchParams; headers: Record<string, string> }) => {
    const url = new URL(input), path = url.pathname.slice(4), form = init.body ?? url.searchParams, { method } = init;
    expect(url.origin).toBe('https://api.stripe.com');
    expect(init.headers.authorization).toBe('Bearer sk_test_x');
    this.calls.push({ method, path, form });
    if (this.down) throw new TypeError('fetch failed');
    const ok = (x: unknown) => Response.json(x);
    const no = (error: object, status = 400) => Response.json({ error }, { status });
    const missing = (param: string) => no({ type: 'invalid_request_error', code: 'resource_missing', param, message: 'No such thing' }, 404);
    const customer = form.get('customer');
    if (customer && !this.customers.has(customer)) return missing('customer');
    const product = [...form].find(([k]) => k.endsWith('[product]'))?.[1];
    if (product && !this.products.has(product)) return missing('line_items[0][price_data][product]');
    const [kind, id, action] = path.split('/');
    if (path === 'products') { this.products.add(form.get('id')!); return ok({ id: form.get('id') }); }
    if (path === 'customers') { const c = `cus_${++Stripe.n}`; this.customers.add(c); return ok({ id: c }); }
    if (kind === 'customers' && method === 'DELETE') { if (!this.customers.delete(id!)) return missing('id'); for (const s of this.subs) if (s.customer === id) Object.assign(s, { status: 'canceled', ended_at: now() }); return ok({ deleted: true }); }
    if (path === 'subscriptions') return ok({ data: this.subs.filter((s) => s.customer === customer) });
    if (path === 'invoices') return ok({ data: this.invoices.filter((s) => s.customer === customer) });
    if (path === 'invoices/create_preview') return ok({ amount_due: this.due });
    if (path === 'checkout/sessions') {
      if (method === 'GET') return ok({ data: Object.values(this.sessions).filter((s) => s.customer === customer && s.status === 'open') });
      const sid = `cs_${++Stripe.n}`;
      this.sessions[sid] = { id: sid, customer, status: 'open', form };
      return ok({ id: sid, url: `https://checkout.stripe.com/c/${sid}` });
    }
    if (kind === 'checkout' && path.endsWith('/expire')) { this.sessions[path.split('/')[2]!].status = 'expired'; return ok({}); }
    if (kind === 'subscriptions' && id && !action) {
      if (this.declines) return no({ type: 'card_error', code: 'card_declined', message: 'Your card was declined.' }, 402);
      const s = this.subs.find((x) => x.id === id);
      Object.assign(s, { metadata: { plan: form.get('metadata[plan]'), period: form.get('metadata[period]') }, cancel_at_period_end: false });
      if (form.get('trial_end')) s.items.data[0].current_period_end = Number(form.get('trial_end'));
      return ok(s);
    }
    if (path === 'billing_portal/configurations') { if (method === 'GET') return ok({ data: this.portals }); const c = { id: 'bpc_1', metadata: { app: form.get('metadata[app]') } }; this.portals.push(c); return ok(c); }
    if (path === 'billing_portal/sessions') return ok({ url: 'https://billing.stripe.com/p/1' });
    if (path === 'webhook_endpoints') { if (method === 'GET') return ok({ data: this.hooks }); const h = { id: 'we_1', url: form.get('url'), status: 'enabled' }; this.hooks.push(h); return ok(h); }
    throw new Error(`Stripe ${method} ${path}`);
  };
}

let w: World;
let s: Stripe;
beforeAll(async () => { w = await start({ plans: true }); w.env.STRIPE_SECRET_KEY = 'sk_test_x'; });
afterAll(() => w.stop());
beforeEach(() => { s = new Stripe(); vi.stubGlobal('fetch', s.fetch); vi.spyOn(console, 'error').mockImplementation((...a) => { if (a.some((x) => x instanceof Error && !/fetch failed/.test(x.message))) console.log(...a); }); return () => { vi.unstubAllGlobals(); vi.restoreAllMocks(); }; });

const order = { plan: 'solo', period: 'month', currency: 'USD' };
const code = async (p: Person, path: string, body?: unknown) => { const r = await p.call('POST', path, { body }); return r.status < 300 ? r.status : r.body.code; };
const ended = (p: Person) => w.sql('UPDATE user_plans SET trial_ends_at = ? WHERE user_id = ?', days(-20), p.id);
const buyer = async ({ trial = false } = {}) => { const p = await w.signUp(); await openBooks(p); if (!trial) await ended(p); return p; };
const boss = async () => { const p = await w.signUp(); await w.sql("INSERT INTO user_plans (user_id, super_user, updated_at) VALUES (?, 1, '')", p.id); return p; };
/** Stripe's message to the address that we gave it. */
async function tell(customer: string, token?: string) {
  const admin = await boss();
  await admin.ok('POST', '/admin/card');
  const url = s.hooks[0].url as string;
  return app.fetch(new Request(token ? url.replace(/[^/]+$/, token) : url, { method: 'POST', body: JSON.stringify({ type: 'x', data: { object: { customer } } }) }), w.env, {} as ExecutionContext);
}
const subscribed = async (o = order) => { const p = await buyer(); const sub = s.pay((await p.ok('POST', '/plan/card', o)).url); await p.ok('POST', '/plan/card/refresh'); return { p, sub }; };

describe('paying by card', () => {
  test('starts the plan by itself, once Stripe has the money', async () => {
    const me = await buyer();
    expect((await me.ok('GET', '/plan')).card_payments).toBe('test');
    const { url } = await me.ok('POST', '/plan/card', order);
    const sent = s.last('checkout/sessions');
    expect(Object.fromEntries(sent)).toMatchObject({ mode: 'subscription', 'line_items[0][quantity]': '1', 'line_items[0][price_data][unit_amount]': '900', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][recurring][interval]': 'month', 'payment_method_types[0]': 'card' });
    expect(sent.has('subscription_data[trial_end]')).toBe(false);
    // Coming back without paying changes nothing.
    await me.ok('POST', '/plan/card/refresh');
    expect((await me.ok('GET', '/plan')).status).toBe('ended');

    const sub = s.pay(url);
    expect((await tell(sub.customer)).status).toBe(204);
    const page = await me.ok('GET', '/plan');
    expect(page).toMatchObject({ status: 'paid', plan: 'solo', card: { status: 'active', period: 'month', currency: 'USD', renews: true } });
    expect(near(page.ends_at, 30)).toBe(true);
    expect(page.payments).toMatchObject([{ plan: 'solo', amount_minor: 900, currency: 'USD', method: 'Card', status: 'received' }]);
    // The same message again adds nothing.
    await tell(sub.customer);
    expect((await me.ok('GET', '/plan')).payments).toHaveLength(1);
  });

  test('never takes the word of a message, only of Stripe', async () => {
    const me = await buyer();
    await me.ok('POST', '/plan/card', order);
    const [{ customer_id }] = await w.sql('SELECT customer_id FROM card_plans WHERE user_id = ?', me.id);
    expect((await tell(customer_id)).status).toBe(204);
    expect((await me.ok('GET', '/plan')).status).toBe('ended');
    expect((await tell(customer_id, 'wrong')).status).toBe(404);
    expect((await tell('cus_someone_else')).status).toBe(204);
  });

  test('keeps the free month, and charges when it ends', async () => {
    const me = await buyer({ trial: true });
    const { url } = await me.ok('POST', '/plan/card', order);
    expect(near(new Date(Number(s.last('checkout/sessions').get('subscription_data[trial_end]')) * 1000).toISOString(), 31)).toBe(true);
    s.pay(url);
    await me.ok('POST', '/plan/card/refresh');
    const page = await me.ok('GET', '/plan');
    expect(page).toMatchObject({ status: 'paid', plan: 'solo', payments: [] });
    expect(near(page.card.next_at, 31)).toBe(true);
  });

  test('turns time paid by hand into time of the new plan, and gives at least two days', async () => {
    const me = await buyer();
    await w.sql("UPDATE user_plans SET plan = 'solo', paid_until = ? WHERE user_id = ?", days(8), me.id);
    await me.ok('POST', '/plan/card', { ...order, plan: 'home' });
    const end = () => new Date(Number(s.last('checkout/sessions').get('subscription_data[trial_end]')) * 1000).toISOString();
    expect(near(end(), 18)).toBe(true);
    await w.sql("UPDATE user_plans SET paid_until = ? WHERE user_id = ?", days(0.5), me.id);
    await me.ok('POST', '/plan/card', order);
    expect(Date.parse(end()) - Date.now()).toBeGreaterThan(2 * DAY * 1000);
  });

  test('a second page closes the first, and one card plan is enough', async () => {
    const me = await buyer();
    const first = await me.ok('POST', '/plan/card', order);
    const second = await me.ok('POST', '/plan/card', order);
    expect(s.sessions[first.url.split('/').at(-1)].status).toBe('expired');
    expect(s.customers.size).toBe(1);
    s.pay(second.url);
    expect(await code(me, '/plan/card', order)).toBe('card_plan');
    expect(await code(me, '/plan/payments', order)).toBe('card_plan');
  });

  test('not while a payment by hand is waiting', async () => {
    const me = await buyer();
    await me.ok('POST', '/plan/payments', order);
    expect(await code(me, '/plan/card', order)).toBe('payment_waiting');
  });

  test('says so when Stripe is down or the card is declined', async () => {
    const { p } = await subscribed();
    s.declines = true;
    const r = await p.call('POST', '/plan/card/change', { body: { plan: 'business', period: 'month' } });
    expect(r.body).toMatchObject({ code: 'card_failed', title: 'Your card was declined.' });
    expect((await p.ok('GET', '/plan')).plan).toBe('solo');
    s.down = true;
    expect(await code(p, '/plan/card/refresh')).toBe('card_failed');
    // The books don't depend on Stripe.
    expect((await p.ok('GET', '/me')).plan.status).toBe('paid');
  });

  test('a customer that Stripe no longer knows is made again', async () => {
    const me = await buyer();
    await me.ok('POST', '/plan/card', order);
    s.customers.clear();
    s.pay((await me.ok('POST', '/plan/card', order)).url);
    await me.ok('POST', '/plan/card/refresh');
    expect((await me.ok('GET', '/plan')).status).toBe('paid');
  });
});

describe('while it runs', () => {
  test('renews each month, also when Stripe’s message is lost', async () => {
    const { p, sub } = await subscribed();
    const item = sub.items.data[0];
    Object.assign(item, { current_period_start: now() - 60, current_period_end: now() + 30 * DAY });
    await w.sql('UPDATE card_plans SET next_at = ? WHERE user_id = ?', days(-0.01), p.id);
    await w.sql('UPDATE user_plans SET paid_until = ? WHERE user_id = ?', days(-0.01), p.id);
    s.charge(sub, 900);
    await runJobs(w.env);
    const page = await p.ok('GET', '/plan');
    expect(page.status).toBe('paid');
    expect(page.payments).toHaveLength(2);
  });

  test('a failed charge gives a week, and paying makes it good', async () => {
    const { p, sub } = await subscribed();
    sub.status = 'past_due';
    Object.assign(sub.items.data[0], { current_period_start: now() - 60, current_period_end: now() + 30 * DAY });
    await tell(sub.customer);
    let page = await p.ok('GET', '/plan');
    expect(page).toMatchObject({ status: 'late', card: { status: 'unpaid' } });
    expect(near(page.ends_at, 7)).toBe(true);
    // Another month without money doesn't buy another week.
    Object.assign(sub.items.data[0], { current_period_start: now() + 20 * DAY, current_period_end: now() + 50 * DAY });
    await tell(sub.customer);
    expect(near((await p.ok('GET', '/plan')).ends_at, 7)).toBe(true);
    expect(await code(p, '/plan/card/change', { plan: 'home', period: 'month' })).toBe('card_failed');
    sub.status = 'active';
    await tell(sub.customer);
    page = await p.ok('GET', '/plan');
    expect(page).toMatchObject({ status: 'paid', card: { status: 'active' } });
  });

  test('cancelling keeps what was paid for', async () => {
    const { p, sub } = await subscribed();
    expect((await p.ok('POST', '/plan/card/portal')).url).toContain('billing.stripe.com');
    await p.ok('POST', '/plan/card/portal');
    expect(s.portals).toHaveLength(1);
    sub.cancel_at_period_end = true;
    await tell(sub.customer);
    expect(await p.ok('GET', '/plan')).toMatchObject({ status: 'paid', card: { renews: false } });
    // Later it is over, and another way to pay is open again.
    Object.assign(sub, { status: 'canceled', ended_at: now() - 60 });
    await tell(sub.customer);
    const page = await p.ok('GET', '/plan');
    expect(page).toMatchObject({ status: 'late', card: null });
    await p.ok('POST', '/plan/payments', order);
    const admin = await boss();
    await admin.ok('PATCH', `/admin/users/${p.id}`, { plan: 'home', paid_until: days(90) });
    await tell(sub.customer);
    expect((await p.ok('GET', '/plan')).plan).toBe('home');
  });

  test('another plan: says the price first, then changes', async () => {
    const { p } = await subscribed();
    s.due = 1000;
    const preview = await p.ok('POST', '/plan/card/change', { plan: 'business', period: 'month', preview: true });
    expect(preview).toMatchObject({ due_minor: 1000, currency: 'USD' });
    expect((await p.ok('GET', '/plan')).plan).toBe('solo');
    await p.ok('POST', '/plan/card/change', { plan: 'business', period: 'month' });
    expect(Object.fromEntries(s.last('subscriptions/'))).toMatchObject({ 'items[0][price_data][unit_amount]': '1900', proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete' });
    expect((await p.ok('GET', '/plan')).plan).toBe('business');
  });

  test('time not yet charged is worth less on a dearer plan', async () => {
    const me = await buyer();
    await w.sql("UPDATE user_plans SET plan = 'home', paid_until = ? WHERE user_id = ?", days(190), me.id);
    s.pay((await me.ok('POST', '/plan/card', { ...order, plan: 'home' })).url);
    await me.ok('POST', '/plan/card/refresh');
    await me.ok('POST', '/plan/card/change', { plan: 'business', period: 'month' });
    expect(near((await me.ok('GET', '/plan')).ends_at, 40)).toBe(true);
  });

  test('super users see it, but can’t set dates the next charge would undo', async () => {
    const { p } = await subscribed();
    const admin = await boss();
    expect(await admin.ok('GET', `/admin/users/${p.id}`)).toMatchObject({ card: { renews: true }, payments: [{ method: 'Card' }] });
    const r = await admin.call('PATCH', `/admin/users/${p.id}`, { body: { paid_until: days(400) } });
    expect(r.body.code).toBe('card_plan');
    await admin.ok('PATCH', `/admin/users/${p.id}`, { super_user: true });
  });

  test('deleting the login stops the card first', async () => {
    const { p, sub } = await subscribed();
    s.down = true;
    expect((await p.call('DELETE', '/me')).body.code).toBe('card_failed');
    s.down = false;
    await p.ok('GET', '/me');
    await p.ok('DELETE', '/me');
    expect(sub.status).toBe('canceled');
    expect(await w.sql('SELECT * FROM card_plans WHERE user_id = ?', p.id)).toHaveLength(0);
  });
});

test('connecting is done once, and only by a super user', async () => {
  const admin = await boss();
  expect(await admin.ok('GET', '/admin/card')).toEqual({ mode: 'test', connected: false });
  expect(await admin.ok('POST', '/admin/card')).toEqual({ mode: 'test', connected: true });
  await admin.ok('POST', '/admin/card');
  expect(s.hooks).toHaveLength(1);
  expect((await (await buyer()).call('POST', '/admin/card')).status).toBe(403);
  w.env.STRIPE_SECRET_KEY = '';
  const me = await buyer();
  expect((await me.ok('GET', '/plan')).card_payments).toBe('off');
  expect(await code(me, '/plan/card', order)).toBe('card_failed');
  expect(await admin.ok('GET', '/admin/card')).toEqual({ mode: 'off', connected: false });
  w.env.STRIPE_SECRET_KEY = 'sk_test_x';
});

test('every operation of cards was tested', () => {
  expect(operations.filter((o) => isCard(o) && !exercised.has(o.id)).map((o) => o.id)).toEqual([]);
});
