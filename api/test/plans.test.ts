import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { paidUntil } from '../src/ledger/plans.ts';
import { runJobs } from '../src/repo/jobs.ts';
import { exercised, isPlan, openBooks, operations, start, type Person, type World } from './harness.ts';

let w: World;
let boss: Person;
beforeAll(async () => {
  w = await start({ plans: true });
  boss = await w.signUp('boss');
  await w.sql("INSERT INTO user_plans (user_id, super_user, updated_at) VALUES (?, 1, '')", boss.id);
});
afterAll(() => w.stop());

const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const shop = (p: Person, name: string) => p.ok('POST', '/entities', { kind: 'business', name, country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' });
const openShop = async (p: Person) => ({ at: `/entities/${(await shop(p, 'Shop')).id}` });
const endTrial = (p: Person) => w.sql('UPDATE user_plans SET trial_ends_at = ? WHERE user_id = ?', days(-1), p.id);
const give = (p: Person, plan: string, until = days(30)) => w.sql('UPDATE user_plans SET trial_ends_at = ?, plan = ?, paid_until = ? WHERE user_id = ?', days(-40), plan, until, p.id);
const viewOnly = async (p: Person) => Object.fromEntries((await p.ok('GET', '/me')).entities.map((e: any) => [e.name, e.view_only]));
const account = { type: 'asset', subtype: 'bank', name: 'Bank' };
const code = async (p: Person, method: string, path: string, body?: unknown) => {
  const r = await p.call(method, path, { body });
  return r.status < 300 ? r.status : r.body.code;
};
const join = async (owner: Person, at: string, guest: Person, role = 'bookkeeper') => {
  const { url } = await owner.ok('POST', `${at}/invites`, { email: guest.email, role });
  return code(guest, 'POST', '/invites/accept', { token: url.split('#')[1] });
};

describe('the free month', () => {
  test('starts with the first books, has everything, and ends by itself', async () => {
    const me = await w.signUp();
    expect((await me.ok('GET', '/plan')).status).toBe('none');
    const b = await openBooks(me);
    const { plan } = await me.ok('GET', '/me');
    expect(plan.status).toBe('trial');
    expect(Math.round((Date.parse(plan.ends_at) - Date.now()) / DAY)).toBe(31);
    await shop(me, 'Shop');
    expect((await me.ok('GET', '/me')).plan.ends_at).toBe(plan.ends_at);

    await endTrial(me);
    expect((await me.ok('GET', '/me')).plan.status).toBe('ended');
    expect(await viewOnly(me)).toEqual({ Home: 'plan', Shop: 'plan' });
    expect(await code(me, 'POST', `${b.at}/accounts`, account)).toBe('plan_needed');
    expect(await code(me, 'PATCH', b.at, { name: 'X' })).toBe('plan_needed');
    expect(await code(me, 'POST', '/entities', { kind: 'personal', name: 'More', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' })).toBe('plan_needed');
    // Looking, downloading and deleting always work.
    for (const path of ['', '/accounts', '/transactions', '/journal-entries', '/summary?from=2026-01-01&to=2026-12-31']) expect((await me.call('GET', b.at + path)).status).toBe(200);
    expect((await me.call('DELETE', b.at)).status).toBe(202);
    // Deleting books doesn't start another free month.
    expect((await me.ok('GET', '/me')).plan.status).toBe('ended');
  });

  test('tries the chosen plan, and can change to another', async () => {
    const me = await w.signUp();
    const choose = (plan: string) => code(me, 'POST', '/plan/trial', { plan });
    expect(await me.ok('POST', '/plan/trial', { plan: 'home' })).toMatchObject({ status: 'trial', plan: 'home' });
    const { ends_at } = (await me.ok('GET', '/me')).plan;
    expect(Math.round((Date.parse(ends_at) - Date.now()) / DAY)).toBe(31);
    await openBooks(me);
    expect(await code(me, 'POST', '/entities', { kind: 'business', name: 'Shop', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' })).toBe('plan_limit');
    expect(await choose('solo')).toBe(200);
    await shop(me, 'Shop');
    expect((await me.ok('GET', '/me')).plan).toMatchObject({ plan: 'solo', ends_at });
    expect(await choose('home')).toBe('plan_limit');
    expect(await choose('gold')).toBe('invalid');
    await endTrial(me);
    expect(await choose('business')).toBe('plan_needed');
    expect((await me.ok('GET', '/me')).plan).toMatchObject({ status: 'ended', plan: null });
    // Nothing changes for someone who pays.
    await give(me, 'solo');
    expect(await me.ok('POST', '/plan/trial', { plan: 'home' })).toMatchObject({ status: 'paid', plan: 'solo' });
  });

  test('recurring entries wait while there is no plan, and are added later', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const from = days(-3).slice(0, 10);
    await me.ok('POST', `${b.at}/recurring`, { transaction: { kind: 'expense', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: 100 }] }, frequency: 'daily', start_date: days(2).slice(0, 10), auto_post: true });
    await w.sql('UPDATE recurring_rules SET start_date = ?, next_date = ? WHERE entity_id = ?', from, from, b.entity.id);
    await endTrial(me);
    await runJobs(w.env);
    expect(await b.balance(b.cash)).toBe(0);
    await give(me, 'home');
    await runJobs(w.env);
    expect(await b.balance(b.cash)).toBeLessThanOrEqual(-300);
  });
});

describe('what a plan covers', () => {
  test('the oldest books of each kind, as many as the plan allows', async () => {
    const me = await w.signUp();
    for (const name of ['P1', 'P2']) await openBooks(me, { name });
    for (const name of ['B1', 'B2']) await shop(me, name);
    await give(me, 'home');
    expect(await viewOnly(me)).toEqual({ P1: null, P2: 'plan', B1: 'plan', B2: 'plan' });
    await give(me, 'solo');
    expect(await viewOnly(me)).toEqual({ P1: null, P2: 'plan', B1: null, B2: 'plan' });
    expect(await code(me, 'POST', '/entities', { kind: 'business', name: 'B3', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' })).toBe('plan_limit');
    // Deleting the oldest makes room for the next.
    await me.ok('DELETE', `/entities/${(await me.ok('GET', '/me')).entities[2].id}`);
    expect(await viewOnly(me)).toEqual({ P1: null, P2: 'plan', B2: null });
    await give(me, 'business');
    expect(await viewOnly(me)).toEqual({ P1: null, P2: null, B2: null });
  });

  test('a few more days after the paid time, then only looking', async () => {
    const me = await w.signUp();
    await openBooks(me);
    await give(me, 'home', days(-5));
    expect((await me.ok('GET', '/me')).plan).toMatchObject({ status: 'late', plan: 'home' });
    expect(await viewOnly(me)).toEqual({ Home: null });
    await give(me, 'home', days(-8));
    expect((await me.ok('GET', '/me')).plan.status).toBe('ended');
    expect(await viewOnly(me)).toEqual({ Home: 'plan' });
  });

  test('people: owners first, then in the order they joined', async () => {
    const [me, a, b, c, late] = await Promise.all([1, 2, 3, 4, 5].map(() => w.signUp()));
    const books = await openShop(me!);
    for (const p of [a!, b!, c!]) expect(await join(me!, books.at, p)).toBe(200);
    await give(me!, 'solo');
    expect([await viewOnly(me!), await viewOnly(a!), await viewOnly(b!), await viewOnly(c!)]).toEqual([{ Shop: null }, { Shop: null }, { Shop: null }, { Shop: 'people' }]);
    expect(await code(c!, 'POST', `${books.at}/recurring`, {})).toBe('plan_needed');
    expect(await code(me!, 'POST', `${books.at}/invites`, { email: late!.email, role: 'viewer' })).toBe('plan_limit');
    await me!.ok('DELETE', `${books.at}/members/${a!.id}`);
    expect(await viewOnly(c!)).toEqual({ Shop: null });
    // A family keeps its five places in the personal books.
    const home = await openBooks(me!);
    for (const p of [a!, b!, c!, late!]) expect(await join(me!, home.at, p)).toBe(200);
    expect(await code(me!, 'POST', `${home.at}/invites`, { email: 'x@example.com', role: 'viewer' })).toBe('plan_limit');
  });

  test('an invite made earlier is refused when the plan has no room any more', async () => {
    const [me, a, b, c] = await Promise.all([1, 2, 3, 4].map(() => w.signUp()));
    const books = await openShop(me!);
    const { url } = await me!.ok('POST', `${books.at}/invites`, { email: c!.email, role: 'viewer' });
    await join(me!, books.at, a!);
    await join(me!, books.at, b!);
    await give(me!, 'solo');
    expect(await code(c!, 'POST', '/invites/accept', { token: url.split('#')[1] })).toBe('plan_limit');
  });

  test('someone invited needs no plan, and another owner’s plan also counts', async () => {
    const [me, other] = [await w.signUp(), await w.signUp()];
    const books = await openBooks(me);
    await join(me, books.at, other, 'admin');
    expect((await other.ok('GET', '/me')).plan.status).toBe('none');
    await endTrial(me);
    // The books can be handed over without a plan.
    await me.ok('PATCH', `${books.at}/members/${other.id}`, { role: 'owner' });
    expect(await viewOnly(other)).toEqual({ Home: 'plan' });
    await w.sql("INSERT INTO user_plans (user_id, plan, paid_until, updated_at) VALUES (?, 'home', ?, '')", other.id, days(9));
    expect([await viewOnly(other), await viewOnly(me)]).toEqual([{ Home: null }, { Home: null }]);
  });
});

describe('paying', () => {
  test('from asking to a confirmed plan', async () => {
    const me = await w.signUp();
    await openBooks(me);
    await endTrial(me);
    const wallet = await boss.ok('POST', '/admin/pay-methods', { name: 'Easypay', details: 'Number 1', currency: 'PKR' });
    await boss.ok('PUT', `/admin/pay-methods/${wallet.id}`, { name: 'Easypaisa', details: 'Number 1', currency: 'PKR' });
    expect((await me.ok('GET', '/plan')).methods.map((m: any) => m.name)).toEqual(['Easypaisa']);

    const order = { plan: 'solo', period: 'month', currency: 'PKR', method_id: wallet.id, reference: 'TX 77' };
    expect(await code(me, 'POST', '/plan/payments', { ...order, currency: 'USD' })).toBe('invalid');
    expect(await code(me, 'POST', '/plan/payments', { ...order, reference: ' ' })).toBe('invalid');
    const key = crypto.randomUUID();
    const first = await me.ok('POST', '/plan/payments', order, { key });
    expect(first).toMatchObject({ amount_minor: 120_000, method: 'Easypaisa', status: 'waiting' });
    expect((await me.ok('POST', '/plan/payments', order, { key })).id).toBe(first.id);
    expect(await code(me, 'POST', '/plan/payments', order)).toBe('payment_waiting');
    await me.ok('POST', `/plan/payments/${first.id}/withdraw`);
    expect(await code(me, 'POST', `/plan/payments/${first.id}/withdraw`)).toBe('not_found');
    const paid = await me.ok('POST', '/plan/payments', order);
    expect((await me.ok('GET', '/me')).plan.status).toBe('ended');

    expect((await boss.ok('GET', '/admin/overview')).waiting_payments).toBe(1);
    expect((await boss.ok('GET', '/admin/payments?status=waiting')).data[0]).toMatchObject({ id: paid.id, email: me.email, reference: 'TX 77' });
    // Two super users confirm it at once: it counts once.
    const both = await Promise.all([1, 2].map(() => boss.call('POST', `/admin/payments/${paid.id}/decide`, { body: { decision: 'received' } })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const { plan } = await me.ok('GET', '/me');
    expect(plan).toMatchObject({ status: 'paid', plan: 'solo' });
    expect((Date.parse(plan.ends_at) - Date.now()) / DAY).toBeLessThan(32);
    expect(await viewOnly(me)).toEqual({ Home: null });

    await boss.ok('POST', `/admin/payments/${paid.id}/decide`, { decision: 'refunded' });
    expect(await code(boss, 'POST', `/admin/payments/${paid.id}/decide`, { decision: 'declined' })).toBe('already_handled');
    await boss.ok('DELETE', `/admin/pay-methods/${wallet.id}`);
    expect(await code(boss, 'DELETE', `/admin/pay-methods/${wallet.id}`)).toBe('not_found');
    // No way to pay yet: it can still be asked for.
    expect((await me.ok('POST', '/plan/payments', { plan: 'home', period: 'year', currency: 'USD' })).amount_minor).toBe(4000);
  });

  test('time adds up', () => {
    const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
    const until = (now: string, plan: any, paid: string | null, trial: string | null, next: any, period: any) =>
      paidUntil(at(now), { plan, paidUntil: paid && `${paid}T00:00:00Z`, trialEndsAt: trial && `${trial}T00:00:00Z` }, next, period).slice(0, 10);
    expect(until('2027-01-31', null, null, null, 'home', 'month')).toBe('2027-02-28');
    expect(until('2027-01-10', null, null, '2027-01-20', 'home', 'month')).toBe('2027-02-20'); // the free month isn't lost
    expect(until('2027-01-10', 'home', '2027-01-20', null, 'home', 'year')).toBe('2028-01-20'); // early
    expect(until('2027-01-25', 'home', '2027-01-20', null, 'home', 'month')).toBe('2027-02-20'); // in the days of grace
    expect(until('2027-03-25', 'home', '2027-01-20', null, 'home', 'month')).toBe('2027-04-25'); // long after
    expect(until('2027-01-01', 'solo', '2027-01-20', null, 'business', 'month')).toBe('2027-02-10'); // 19 days of 9 are 9 days of 19
  });
});

describe('super users', () => {
  test('nobody else gets in', async () => {
    const me = await w.signUp();
    for (const o of operations.filter((o) => o.path.startsWith('/admin'))) {
      const body = o.method === 'get' || o.method === 'delete' ? undefined : {};
      expect(await code(me, o.method.toUpperCase(), o.path.replace(/\{\w+\}/, boss.id), body)).toBe('forbidden');
    }
  });

  test('see who uses Myserly, give plans, and make others super users', async () => {
    const me = await w.signUp('ayesha');
    await openBooks(me);
    await shop(me, 'Secret name');
    const { data } = await boss.ok('GET', '/admin/users?q=AYESHA');
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ id: me.id, status: 'trial', trial_plan: null, personal_books: 1, business_books: 1 });
    await me.ok('POST', '/plan/trial', { plan: 'solo' });
    expect((await boss.ok('GET', '/admin/users?q=AYESHA')).data[0]).toMatchObject({ status: 'trial', trial_plan: 'solo' });
    expect(await boss.ok('GET', `/admin/users/${me.id}`)).toMatchObject({ trial_plan: 'solo' });
    expect(JSON.stringify(await boss.ok('GET', `/admin/users/${me.id}`))).not.toContain('Secret name');
    expect((await boss.ok('GET', '/admin/users?status=super')).data.map((u: any) => u.id)).toEqual([boss.id]);
    expect((await boss.ok('GET', '/admin/users?cursor=5000')).next_cursor).toBeNull();

    expect(await code(boss, 'PATCH', `/admin/users/${me.id}`, { paid_until: days(60) })).toBe('invalid');
    expect(await code(boss, 'PATCH', `/admin/users/${me.id}`, {})).toBe('invalid');
    expect(await code(boss, 'PATCH', '/admin/users/nobody', { super_user: true })).toBe('not_found');
    const changed = await boss.ok('PATCH', `/admin/users/${me.id}`, { plan: 'home', paid_until: days(60), trial_ends_at: days(-1) });
    expect(changed).toMatchObject({ status: 'paid', plan: 'home', changes: [{ action: 'user.change', by: 'boss' }] });

    expect(await code(boss, 'PATCH', `/admin/users/${boss.id}`, { super_user: false })).toBe('sole_owner');
    expect(await code(boss, 'DELETE', '/me')).toBe('sole_owner');
    await boss.ok('PATCH', `/admin/users/${me.id}`, { super_user: true });
    await shop(me, 'Any number');
    for (let i = 0; i < 3; i++) await openBooks(me, { name: `P${i}` });
    expect(Object.values(await viewOnly(me)).every((v) => v === null)).toBe(true);
    await me.ok('PATCH', `/admin/users/${me.id}`, { super_user: false });
    expect(await code(me, 'GET', '/admin/overview')).toBe('forbidden');
    const { users } = await boss.ok('GET', '/admin/overview');
    expect(users.super).toBe(1);
  });

  test('payments stay after the login is deleted', async () => {
    const me = await w.signUp();
    const { id } = await me.ok('POST', '/plan/payments', { plan: 'home', period: 'month', currency: 'USD' });
    await boss.ok('POST', `/admin/payments/${id}/decide`, { decision: 'received' });
    await me.ok('POST', '/plan/payments', { plan: 'home', period: 'month', currency: 'USD' });
    await me.ok('DELETE', '/me');
    const mine = (await boss.ok('GET', '/admin/payments')).data.filter((p: any) => p.user_id === me.id);
    expect(mine.map((p: any) => [p.status, p.email])).toEqual([['withdrawn', null], ['received', null]]);
    expect(await w.sql('SELECT * FROM user_plans WHERE user_id = ?', me.id)).toEqual([]);
  });
});

test('every operation of plans was tested', () => {
  expect(operations.filter((o) => isPlan(o) && !exercised.has(o.id)).map((o) => o.id)).toEqual([]);
});
