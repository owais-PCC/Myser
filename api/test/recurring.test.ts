import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { runJobs } from '../src/repo/jobs.ts';
import { dueAfter, dueFrom, type Schedule } from '../src/lib/schedule.ts';
import { openBooks, start, type Person, type World } from './harness.ts';

let w: World;
let me: Person;
let b: Awaited<ReturnType<typeof openBooks>>;
beforeAll(async () => {
  w = await start();
  me = await w.signUp();
  // The tests move the clock, which must not end the session.
  await w.sql('UPDATE auth_session SET expires_at = ?', Date.parse('2090-01-01'));
});
afterEach(() => vi.useRealTimers());
afterAll(() => w.stop());

/** Noon in Karachi, and what the hourly job does then. */
const at = (date: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${date}T07:00:00Z`) });
const hour = async (date: string) => {
  at(date);
  await runJobs(w.env);
};
const rent = (over: object = {}, entry: object = {}) => ({
  transaction: { kind: 'expense', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: 4500 }], payee: 'Landlord', ...entry },
  frequency: 'monthly', start_date: '2027-01-31', auto_post: true, ...over,
});
const make = (over: object = {}, entry: object = {}) => me.ok('POST', `${b.at}/recurring`, rent(over, entry));
const get = (id: string) => me.ok('GET', `${b.at}/recurring/${id}`);
const dates = async (): Promise<string[]> => (await me.ok('GET', `${b.at}/transactions?limit=200`)).data.map((t: any) => t.date).reverse();
const refusal = async (body: object) => {
  const r = await me.call('POST', `${b.at}/recurring`, { body });
  return [r.status, r.body.code, r.body.errors?.[0]?.path];
};

describe('due dates', () => {
  const list = (s: Partial<Schedule>, count: number) => {
    const schedule = { frequency: 'monthly', interval: 1, startDate: '2027-01-31', endDate: null, ...s } as Schedule;
    const out: (string | null)[] = [dueFrom(schedule, schedule.startDate)];
    while (out.length < count && out.at(-1)) out.push(dueAfter(schedule, out.at(-1)!));
    return out;
  };
  test('never drift', () => {
    expect(list({}, 5)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    expect(list({ startDate: '2027-11-30', interval: 3 }, 3)).toEqual(['2027-11-30', '2028-02-29', '2028-05-30']);
    expect(list({ frequency: 'yearly', startDate: '2028-02-29' }, 5)).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
    expect(list({ frequency: 'weekly', interval: 2, startDate: '2027-12-20' }, 3)).toEqual(['2027-12-20', '2028-01-03', '2028-01-17']);
    expect(list({ frequency: 'daily', startDate: '2028-02-28', endDate: '2028-03-01' }, 9)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01', null]);
  });
  test('can be found from any day', () => {
    for (const frequency of ['daily', 'weekly', 'monthly', 'yearly'] as const) {
      for (const interval of [1, 3]) {
        const s: Schedule = { frequency, interval, startDate: '2024-01-31', endDate: null };
        const all: string[] = [];
        for (let d = '2024-01-31'; d < '2031-01-01'; d = dueAfter(s, d)!) all.push(d);
        for (let t = Date.parse('2023-12-01'); t < Date.parse('2030-01-01'); t += 86_400_000 * 5) {
          const day = new Date(t).toISOString().slice(0, 10);
          expect(dueFrom(s, day)).toBe(all.find((d) => d >= day));
        }
      }
    }
  });
});

test('entries are added when their day starts in the entity\'s timezone', async () => {
  at('2027-01-20');
  b = await openBooks(me);
  const rule = await make();
  expect(rule).toMatchObject({ next_date: '2027-01-31', waiting: [], paused: false, interval: 1, end_date: null });
  await hour('2027-01-30');
  expect(await dates()).toEqual([]);
  vi.setSystemTime(new Date('2027-01-30T19:30:00Z')); // half past midnight in Karachi
  await runJobs(w.env);
  await runJobs(w.env);
  expect(await dates()).toEqual(['2027-01-31']);
  await hour('2027-04-05'); // the job was down for two months
  expect(await dates()).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  const [tx] = (await me.ok('GET', `${b.at}/transactions`)).data;
  expect(tx).toMatchObject({ recurring_id: rule.id, payee: 'Landlord', total_minor: 4500, created_by: me.id });

  // Correcting one keeps the link and doesn't touch the rule. Deleting one doesn't bring it back.
  const { recurring_id } = await me.ok('POST', `${b.at}/transactions/${tx.id}/replace`, { ...rent().transaction, date: '2027-04-02' });
  expect(recurring_id).toBe(rule.id);
  await me.ok('DELETE', `${b.at}/transactions/${(await me.ok('GET', `${b.at}/transactions`)).data[1].id}`);
  await hour('2027-04-06');
  expect(await dates()).toEqual(['2027-01-31', '2027-04-02']);
  expect(await get(rule.id)).toMatchObject({ next_date: '2027-04-30', transaction: { splits: [{ amount_minor: 4500 }] } });
});

test('a start in the past fills in up to 31 dates', async () => {
  at('2027-03-10');
  b = await openBooks(me);
  expect((await make({ start_date: '2027-01-05', end_date: '2027-03-05' })).next_date).toBe(null);
  expect(await dates()).toEqual(['2027-01-05', '2027-02-05', '2027-03-05']);
  expect((await make({ frequency: 'daily', start_date: '2027-02-08' })).next_date).toBe('2027-03-11');
  expect(await dates()).toHaveLength(34);
  expect(await refusal(rent({ frequency: 'daily', start_date: '2027-02-07' }))).toEqual([422, 'invalid', 'start_date']);
  const key = crypto.randomUUID();
  const twice = await Promise.all([1, 2].map(() => me.call('POST', `${b.at}/recurring`, { body: rent({ start_date: '2027-03-01' }), key })));
  expect(twice.map((r) => [r.status, r.body.id])).toEqual([[201, twice[0]!.body.id], [201, twice[0]!.body.id]]);
  expect(await dates()).toHaveLength(35);
});

test('parallel runs record each date once', async () => {
  at('2027-01-20');
  b = await openBooks(me);
  await make({ frequency: 'weekly' });
  at('2027-03-31');
  await Promise.all([1, 2, 3].map(() => runJobs(w.env)));
  expect(await dates()).toHaveLength(9);
});

test('waiting dates can be added, changed or skipped, once', async () => {
  at('2027-03-10');
  b = await openBooks(me);
  const rule = await make({ start_date: '2027-01-05', auto_post: false });
  expect(await dates()).toEqual([]);
  expect(rule.waiting).toEqual(['2027-01-05', '2027-02-05', '2027-03-05'].map((due_date) => ({ due_date, problem: null })));
  const act = (date: string, action: string, body?: object, key?: string) => me.call('POST', `${b.at}/recurring/${rule.id}/dates/${date}/${action}`, { body, key });
  const key = crypto.randomUUID();
  const first = await act('2027-01-05', 'confirm', {}, key);
  expect(first.body).toMatchObject({ date: '2027-01-05', total_minor: 4500, recurring_id: rule.id });
  expect((await act('2027-01-05', 'confirm', {}, key)).body.id).toBe(first.body.id);
  expect((await act('2027-01-05', 'confirm', {})).body.code).toBe('already_handled');
  expect((await act('2027-01-05', 'skip')).status).toBe(409);

  const real = { transaction: { ...rent().transaction, date: '2027-02-07', splits: [{ category_id: b.household, amount_minor: 5123 }] } };
  const race = await Promise.all([1, 2, 3].map(() => act('2027-02-05', 'confirm', real)));
  expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  expect([(await act('2027-03-05', 'skip')).status, (await act('2027-03-05', 'skip')).status]).toEqual([204, 204]);
  expect((await act('2027-03-05', 'confirm', {})).status).toBe(409);
  expect((await act('2027-03-06', 'confirm', {})).status).toBe(404);
  expect(await dates()).toEqual(['2027-01-05', '2027-02-07']);
  expect(await get(rule.id)).toMatchObject({ waiting: [], next_date: '2027-04-05' });
});

test('what cannot be added by itself waits with the reason', async () => {
  at('2027-01-20');
  b = await openBooks(me);
  const [a, c] = [await make({ start_date: '2027-02-01' }), await make({ start_date: '2027-02-01' }, { splits: [{ category_id: b.household, amount_minor: 5 }] })];
  await me.ok('PATCH', `${b.at}/accounts/${b.food}`, { archived: true });
  await hour('2027-02-01');
  expect((await get(a.id)).waiting).toEqual([{ due_date: '2027-02-01', problem: 'Food is archived' }]);
  expect((await get(c.id)).waiting).toEqual([]);
  await me.ok('PATCH', b.at, { locked_through: '2027-03-15' });
  await hour('2027-03-02');
  expect((await get(c.id)).waiting).toEqual([{ due_date: '2027-03-01', problem: 'The books are locked through 2027-03-15' }]);
  await me.ok('PATCH', b.at, { locked_through: null });
  await me.ok('POST', `${b.at}/recurring/${c.id}/dates/2027-03-01/confirm`, {});
  expect(await dates()).toEqual(['2027-02-01', '2027-03-01']);
});

test('changing, pausing and deleting only affect what comes next', async () => {
  at('2027-01-20');
  b = await openBooks(me);
  const rule = await make({ start_date: '2027-01-10' });
  const put = (over: object, entry?: object) => me.ok('PUT', `${b.at}/recurring/${rule.id}`, rent({ start_date: '2027-01-10', ...over }, entry));
  expect(await put({}, { splits: [{ category_id: b.food, amount_minor: 4600 }] })).toMatchObject({ next_date: '2027-02-10' });
  await hour('2027-02-10');
  expect((await me.ok('GET', `${b.at}/transactions`)).data.map((t: any) => t.total_minor)).toEqual([4600, 4500]);
  await put({ paused: true });
  await hour('2027-05-20');
  expect(await dates()).toHaveLength(2);
  expect(await put({})).toMatchObject({ paused: false, next_date: '2027-06-10' });
  expect(await put({ frequency: 'daily' })).toMatchObject({ next_date: '2027-05-21' }); // today, not the whole gap
  expect(await dates()).toEqual(['2027-01-10', '2027-02-10', '2027-05-20']);
  expect(await put({ frequency: 'daily', interval: 2 })).toMatchObject({ next_date: '2027-05-22' });
  expect(await put({ end_date: '2027-05-01' })).toMatchObject({ next_date: null });
  expect((await me.call('DELETE', `${b.at}/recurring/${rule.id}`)).status).toBe(204);
  expect((await me.call('GET', `${b.at}/recurring/${rule.id}`)).status).toBe(404);
  const { data } = await me.ok('GET', `${b.at}/transactions`);
  expect(data.map((t: any) => t.recurring_id)).toEqual([null, null, null]);
  expect((await me.ok('GET', `${b.at}/recurring`)).data).toEqual([]);
});

test('transfers, other currencies and bad input', async () => {
  at('2027-01-20');
  b = await openBooks(me);
  const [bank, aud] = [await b.add('asset', 'bank', 'Bank'), await b.add('asset', 'bank', 'Aussie', 'AUD')];
  const transfer = { from_account_id: b.cash, to_account_id: bank, amount_minor: 700 };
  await me.ok('POST', `${b.at}/recurring`, { transfer, frequency: 'weekly', start_date: '2027-01-20', auto_post: true });
  expect([await b.balance(b.cash), await b.balance(bank)]).toEqual([-700, 700]);
  const foreign = { transfer: { ...transfer, to_account_id: aud, received_minor: 4 }, frequency: 'weekly', start_date: '2027-01-20' };
  expect(await refusal({ ...foreign, auto_post: true })).toEqual([422, 'invalid', 'auto_post']);
  expect((await me.ok('POST', `${b.at}/recurring`, { ...foreign, auto_post: false })).waiting).toHaveLength(1);
  expect(await refusal(rent({ transaction: undefined }))).toEqual([422, 'invalid', '']);
  expect(await refusal(rent({ transfer }))).toEqual([422, 'invalid', '']);
  expect(await refusal(rent({ end_date: '2027-01-30' }))).toEqual([422, 'invalid', 'end_date']);
  expect(await refusal(rent({ interval: 0 }))).toEqual([422, 'invalid', 'interval']);
  expect(await refusal(rent({}, { splits: [{ category_id: b.salary, amount_minor: 1 }] }))).toEqual([422, 'invalid', 'splits.0.category_id']);
});
