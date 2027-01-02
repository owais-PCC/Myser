// What people in the same books see of each other (ADR-049), the guided setup (ADR-048) and emails (ADR-050).
import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { openBooks, operations, start, type Person, type World } from './harness.ts';

let w: World;
beforeAll(async () => { w = await start(); });
afterAll(() => w.stop());

const join = async (owner: Person, at: string, guest: Person, more: object = {}) => {
  const { url } = await owner.ok('POST', `${at}/invites`, { email: guest.email, role: 'bookkeeper', ...more });
  return guest.ok('POST', '/invites/accept', { token: url.split('#')[1] });
};
const code = async (p: Person, method: string, path: string, body?: unknown) => {
  const r = await p.call(method, path, { body });
  return r.status < 300 ? r.status : r.body.code;
};
const spend = (b: { cash: string; food: string }, amount: number, more: object = {}) =>
  ({ kind: 'expense', date: '2026-12-10', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: amount }], ...more });
const MONTH = 'from=2026-12-01&to=2026-12-31';
const upload = (p: Person, at: string, text: string) => {
  const form = new FormData();
  form.append('file', new File([`%PDF-1.4 ${text}`], `${text}.pdf`));
  return p.call('POST', `${at}/receipts`, { form }).then((r) => r.body);
};

describe('someone who only sees their own entries', () => {
  test('sees theirs and the budgets, and nothing else', async () => {
    const [me, kid] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me);
    await me.ok('POST', `${b.at}/accounts/${b.cash}/balance`, { date: '2026-12-01', balance_minor: 900_000 });
    await me.ok('PUT', `${b.at}/budgets`, { month: '2026-12', account_id: b.food, amount_minor: 100_000 });
    const mine = await me.ok('POST', `${b.at}/transactions`, spend(b, 30_000, { payee: 'Jeweller' }));
    const bill = await upload(me, b.at, 'jeweller');
    expect(await join(me, b.at, kid, { sees: 'own' })).toMatchObject({ role: 'bookkeeper', sees: 'own' });

    const theirs = await kid.ok('POST', `${b.at}/transactions`, spend(b, 5_000, { payee: 'Canteen' }));
    expect((await kid.ok('GET', `${b.at}/transactions`)).data.map((t: any) => t.payee)).toEqual(['Canteen']);
    expect((await me.ok('GET', `${b.at}/transactions`)).data).toHaveLength(2);
    expect(await kid.ok('GET', `${b.at}/summary?${MONTH}`)).toMatchObject({ spending_minor: 5_000, net_worth_minor: 0 });
    expect((await kid.ok('GET', `${b.at}/accounts`)).data.every((a: any) => a.balance_minor === 0)).toBe(true);
    expect((await kid.ok('GET', `${b.at}/accounts/${b.cash}`)).balance_minor).toBe(0);
    expect((await kid.ok('GET', `${b.at}/budgets?month=2026-12`)).categories[0]).toMatchObject({ spent_minor: 35_000, remaining_minor: 65_000 });
    for (const [method, path, body] of [
      ['GET', `/transactions/${mine.id}`], ['PATCH', `/transactions/${mine.id}`, { notes: 'x' }], ['DELETE', `/transactions/${mine.id}`],
      ['POST', `/transactions/${mine.id}/replace`, spend(b, 1)], ['GET', `/receipts/${bill.id}`], ['GET', `/receipts/${bill.id}/content`],
    ] as const) expect(await code(kid, method, b.at + path, body), `${method} ${path}`).toBe('not_found');
    expect(await code(kid, 'POST', `${b.at}/transactions`, spend(b, 1, { receipt_ids: [bill.id] }))).toBe('invalid');

    // Whoever corrects an entry, it stays theirs.
    const fixed = await me.ok('POST', `${b.at}/transactions/${theirs.id}/replace`, spend(b, 6_000, { payee: 'Canteen' }));
    expect(fixed.created_by).toBe(kid.id);
    expect(await kid.ok('GET', `${b.at}/summary?${MONTH}`)).toMatchObject({ spending_minor: 6_000 });
    await me.ok('DELETE', `${b.at}/transactions/${fixed.id}`);
    expect(await kid.ok('GET', `${b.at}/summary?${MONTH}`)).toMatchObject({ spending_minor: 0 });
    expect((await kid.ok('GET', `${b.at}/transactions`)).data).toEqual([]);
  });

  test('everything else in the contract is closed to them', async () => {
    const [me, kid] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me, { kind: 'business' , name: 'Shop' }).catch(() => null);
    const { id } = b?.entity ?? (await me.ok('GET', '/me')).entities[0];
    await join(me, `/entities/${id}`, kid, { sees: 'own' });
    const open = ['getEntity', 'listMembers', 'removeMember', 'listAccounts', 'getAccount', 'getSummary', 'getBudgets', 'listTransactions', 'createTransaction', 'getTransaction',
      'updateTransactionDetails', 'voidTransaction', 'replaceTransaction', 'uploadReceipt', 'getReceipt', 'getReceiptContent', 'downloadReceipt'];
    const inside = operations.filter((o) => o.path.startsWith('/entities/{entityId}') && !open.includes(o.id));
    expect(inside.length).toBeGreaterThan(50);
    for (const o of inside) {
      const path = o.path.replace('{entityId}', id).replace(/\{date\}/g, '2026-12-01').replace(/\{\w+\}/g, '01ARZ3NDEKTSV4RRFFQ69G5FAV');
      const r = await kid.call(o.method.toUpperCase(), path);
      expect([o.id, r.status]).toEqual([o.id, 403]);
    }
  });

  test('only for editors, and changed by an admin', async () => {
    const [me, other] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me);
    expect(await code(me, 'POST', `${b.at}/invites`, { email: other.email, role: 'viewer', sees: 'own' })).toBe('invalid');
    expect((await join(me, b.at, other)).sees).toBe('all');
    const at = `${b.at}/members/${other.id}`;
    expect(await me.ok('PATCH', at, { sees: 'own' })).toMatchObject({ role: 'bookkeeper', sees: 'own' });
    expect(await code(other, 'PATCH', at, { sees: 'all' })).toBe('forbidden');
    expect(await me.ok('PATCH', at, { role: 'admin' })).toMatchObject({ role: 'admin', sees: 'all' });
    expect(await code(me, 'PATCH', at, { sees: 'own' })).toBe('invalid');
    expect(await code(me, 'PATCH', `${b.at}/members/${me.id}`, { sees: 'own' })).toBe('invalid');
  });
});

describe('a private expense', () => {
  test('shows others the amount and the account, and nothing else anywhere', async () => {
    const [me, wife] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me);
    await join(me, b.at, wife, { role: 'admin' });
    const receipt = await upload(me, b.at, 'goldring');
    // First as usual, and hidden a moment later.
    const shown = await me.ok('POST', `${b.at}/transactions`, spend(b, 50_000, { payee: 'Goldring shop', notes: 'goldring for her', receipt_ids: [receipt.id] }));
    const gift = await me.ok('POST', `${b.at}/transactions/${shown.id}/replace`, spend(b, 50_000, {
      private: true, payee: 'Goldring shop', description: 'goldring', notes: 'goldring for her', receipt_tax_minor: 777,
      items: [{ name: 'Goldring', category_id: b.food, total_minor: 50_000 }],
    }));
    expect(gift).toMatchObject({ private: true, hidden: false, payee: 'Goldring shop', receipts: [{ id: receipt.id }] });
    expect(gift.splits).toHaveLength(1);

    const seen = (await wife.ok('GET', `${b.at}/transactions`)).data;
    expect(seen).toMatchObject([{ id: gift.id, private: true, hidden: true, total_minor: 50_000, account_id: b.cash, payee: null, description: null, notes: null, receipt_tax_minor: null, items: [], receipts: [] }]);
    for (const path of [`/transactions/${gift.id}`, '/transactions', '/journal-entries', `/journal-entries/${shown.id}`, `/journal-entries/${gift.id}`, `/summary?${MONTH}`, '/accounts',
      `/reports/income-and-spending?${MONTH}`, '/budgets?month=2026-12', `/bank-checks/compare?account_id=${b.cash}&date=2026-12-31`]) {
      const r = await wife.call('GET', b.at + path);
      expect([path, r.status]).toEqual([path, 200]);
      expect(JSON.stringify(r.body).toLowerCase()).not.toMatch(new RegExp(`goldring|${receipt.id}`, 'i'));
    }
    expect((await wife.ok('GET', `${b.at}/transactions?q=goldring`)).data).toEqual([]);
    expect((await me.ok('GET', `${b.at}/transactions?q=goldring`)).data).toHaveLength(1);
    expect((await upload(wife, b.at, 'goldring')).duplicate_of_id).toBeNull();
    for (const path of ['', '/content']) expect(await code(wife, 'GET', `${b.at}/receipts/${receipt.id}${path}`)).toBe('not_found');
    expect(await code(wife, 'POST', `${b.at}/transactions`, spend(b, 1, { receipt_ids: [receipt.id] }))).toBe('invalid');

    // Totals agree for both, under "Private".
    const { categories } = await wife.ok('GET', `${b.at}/summary?${MONTH}`);
    expect(categories).toEqual([{ account_id: gift.splits[0].category_id, type: 'expense', amount_minor: 50_000 }]);
    expect((await me.ok('GET', `${b.at}/summary?${MONTH}`)).categories).toEqual(categories);
    expect(await b.balance(b.cash)).toBe(-50_000);
  });

  test('changes only by who added it, or anyone once they left', async () => {
    const [me, other] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me);
    await join(me, b.at, other);
    const t = await other.ok('POST', `${b.at}/transactions`, spend(b, 2_000, { private: true, payee: 'Secret' }));
    expect(await code(me, 'PATCH', `${b.at}/transactions/${t.id}`, { notes: 'x' })).toBe('forbidden');
    expect(await code(me, 'POST', `${b.at}/transactions/${t.id}/replace`, spend(b, 1))).toBe('forbidden');
    expect(await code(me, 'DELETE', `${b.at}/transactions/${t.id}`)).toBe('forbidden');
    // Hiding someone else's entry, or giving the category by hand, isn't possible.
    const open = await other.ok('POST', `${b.at}/transactions`, spend(b, 3_000));
    expect(await code(me, 'POST', `${b.at}/transactions/${open.id}/replace`, spend(b, 3_000, { private: true }))).toBe('invalid');
    expect(await code(me, 'POST', `${b.at}/transactions`, spend({ ...b, food: t.splits[0].category_id }, 1))).toBe('invalid');
    // Who added it can show it again, and remove it.
    const shown = await other.ok('POST', `${b.at}/transactions/${t.id}/replace`, spend(b, 2_000, { payee: 'Not secret' }));
    expect(await me.ok('GET', `${b.at}/transactions/${shown.id}`)).toMatchObject({ private: false, hidden: false, payee: 'Not secret' });
    const again = await other.ok('POST', `${b.at}/transactions`, spend(b, 4_000, { private: true }));
    await me.ok('DELETE', `${b.at}/members/${other.id}`);
    await me.ok('DELETE', `${b.at}/transactions/${again.id}`);
    expect(await b.balance(b.cash)).toBe(-5_000);
  });

  test('only expenses, only in personal books', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    expect(await code(me, 'POST', `${b.at}/transactions`, { ...spend(b, 1, { private: true }), kind: 'income', splits: [{ category_id: b.salary, amount_minor: 1 }] })).toBe('invalid');
    const shop = await me.ok('POST', '/entities', { kind: 'business', name: 'Shop', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' });
    const { data } = await me.ok('GET', `/entities/${shop.id}/accounts`);
    const id = (type: string) => data.find((a: any) => a.type === type).id;
    expect(await code(me, 'POST', `/entities/${shop.id}/transactions`, spend({ cash: id('asset'), food: id('expense') }, 1, { private: true }))).toBe('invalid');
  });
});

describe('setting up', () => {
  const steps = async (p: Person, at: string) => Object.fromEntries((await p.ok('GET', `${at}/setup`)).steps.map((s: any) => [s.id, s.done]));

  test('the list follows what is in the books, until it is closed', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    expect(await steps(me, b.at)).toEqual({ accounts: false, balances: false, budget: false, people: false, recurring: false, first_entry: false });
    const bank = await b.add('asset', 'bank', 'Meezan');
    for (const id of [b.cash, bank]) await me.ok('POST', `${b.at}/accounts/${id}/balance`, { date: '2026-12-01', balance_minor: 0 });
    await me.ok('PUT', `${b.at}/budgets`, { month: '2026-12', account_id: null, amount_minor: 100 });
    expect(await steps(me, b.at)).toEqual({ accounts: true, balances: true, budget: true, people: false, recurring: false, first_entry: false });
    await me.ok('POST', `${b.at}/invites`, { email: 'friend@example.com', role: 'viewer' });
    await me.ok('POST', `${b.at}/transactions`, spend(b, 1));
    await me.ok('POST', `${b.at}/recurring`, { transaction: { kind: 'income', account_id: bank, splits: [{ category_id: b.salary, amount_minor: 5 }] }, frequency: 'monthly', start_date: '2027-06-01', auto_post: true });
    expect(Object.values(await steps(me, b.at)).every(Boolean)).toBe(true);
    await me.ok('POST', `${b.at}/setup/close`);
    expect((await me.ok('GET', `${b.at}/setup`)).closed).toBe(true);
    const shop = await me.ok('POST', '/entities', { kind: 'business', name: 'Shop', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' });
    expect(await steps(me, `/entities/${shop.id}`)).toHaveProperty('invoice_details', false);
    expect(await me.ok('GET', `/entities/${shop.id}/budgets/suggestion?income_minor=100000`)).toEqual({ total_minor: 0, based_on: 'common', categories: [] });
  });

  test('a first budget goes by common shares, and later by what was spent', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const ask = (q: string) => me.ok('GET', `${b.at}/budgets/suggestion?${q}`);
    const of = (s: any, name: string) => s.categories.find((c: any) => c.account_id === b.id(name))?.amount_minor;
    const first = await ask('amount_minor=8000000');
    expect(first).toMatchObject({ based_on: 'common' });
    expect(first.total_minor).toBeGreaterThan(7_500_000);
    expect(first.total_minor).toBeLessThanOrEqual(8_000_000);
    // Everything people eat has a share.
    for (const name of ['Food', 'Groceries', 'Eating Out', 'Snacks']) expect(of(first, name), name).toBeGreaterThan(0);
    expect(of(first, 'Rent')).toBe(2_100_000);
    expect((await ask('amount_minor=7654321')).total_minor).toBeLessThanOrEqual(7_654_321);
    // What is decided gets nothing, and the others share everything.
    const rest = await ask(`amount_minor=5000000&without=${b.id('Rent')},${b.id('Snacks')}`);
    expect([of(rest, 'Rent'), of(rest, 'Snacks')]).toEqual([undefined, undefined]);
    expect(rest.total_minor).toBeGreaterThan(4_500_000);
    // The first phone apps send what comes in.
    expect((await ask('income_minor=10000000')).total_minor).toBe(first.total_minor);
    for (const q of ['amount_minor=0', '', 'amount_minor=5&income_minor=5']) expect(await code(me, 'GET', `${b.at}/budgets/suggestion?${q}`), q).toBe('invalid');

    const today = new Date();
    const before = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 15)).toISOString().slice(0, 10);
    const buy = (name: string, amount: number, date = before) => me.ok('POST', `${b.at}/transactions`, { kind: 'expense', date, account_id: b.cash, splits: [{ category_id: b.id(name), amount_minor: amount }] });
    await buy('Snacks', 300_000);
    await buy('Fuel', 100_000);
    await buy('Travel', 900_000, '2020-01-15');
    const real = await ask('amount_minor=1000000');
    expect(real).toMatchObject({ based_on: 'spending', total_minor: 1_000_000 });
    expect([of(real, 'Snacks'), of(real, 'Fuel'), of(real, 'Travel'), of(real, 'Rent')]).toEqual([750_000, 250_000, undefined, undefined]);
  });
});

describe('emailing invites', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ['HUB_URL', 'HUB_KEY', 'HUB_SIGNING_SECRET'] as const) delete w.env[k];
  });
  const hub = (answer: (path: string, body: any) => Response) => {
    Object.assign(w.env, { HUB_URL: 'https://hub.example.com/', HUB_KEY: 'key', HUB_SIGNING_SECRET: 'secret' });
    const calls: { path: string; body: any; key: string | null }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const [path, headers, raw] = [new URL(url).pathname, new Headers(init.headers), String(init.body)];
      const at = headers.get('x-hub-timestamp');
      expect(headers.get('x-hub-signature')).toBe(`hmac-sha256=${createHmac('sha256', 'secret').update(`${at}.POST.${path}.${raw}`).digest('hex')}`);
      expect(headers.get('authorization')).toBe('Bearer key');
      calls.push({ path, body: JSON.parse(raw), key: headers.get('idempotency-key') });
      return answer(path, JSON.parse(raw));
    });
    return calls;
  };

  test('goes through the hub, which learns about us with the first one', async () => {
    const me = await w.signUp('Ali <b>evil.example.com</b>');
    const b = await openBooks(me);
    let known = false;
    const calls = hub((path) => {
      if (path === '/v1/workspaces') { known = true; return Response.json({}, { status: 201 }); }
      return known ? Response.json({ id: '1', status: 'queued' }, { status: 202 }) : Response.json({ error: 'workspace_not_found' }, { status: 404 });
    });
    const sent = await me.ok('POST', `${b.at}/invites`, { email: 'new@example.com', role: 'bookkeeper', sees: 'own' });
    expect(sent.emailed).toBe(true);
    expect(calls.map((c) => c.path)).toEqual(['/v1/messages', '/v1/workspaces', '/v1/messages']);
    const { body, key } = calls[2]!;
    expect(key).toBe(`invite-${sent.invite.id}`);
    expect(body).toMatchObject({ workspace_id: 'myserly', channel: 'brevo', to: 'new@example.com', opt_in: { captured_by: me.id } });
    expect(body.text).toContain(sent.url);
    expect(body.html).toContain(sent.url);
    expect(body.html).not.toContain('<b>');
    expect(body.subject + body.html).not.toContain('evil.example.com');
    // The date of consent stays that of the first email, so an opt-out in between counts.
    await me.ok('POST', `${b.at}/invites`, { email: 'new@example.com', role: 'viewer' });
    expect(calls[3]!.body.opt_in.consented_at).toBe(body.opt_in.consented_at);
  });

  test('an invite is still made when no email goes out', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const invite = async (n: number) => (await me.ok('POST', `${b.at}/invites`, { email: `p${n}@example.com`, role: 'viewer' })).emailed;
    expect(await invite(0)).toBe(false);
    hub(() => Response.json({ error: 'recipient_opted_out' }, { status: 422 }));
    expect(await invite(1)).toBe(false);
    hub(() => { throw new Error('down'); });
    expect(await invite(2)).toBe(false);
    hub(() => Response.json({}, { status: 202 }));
    const results: boolean[] = [];
    for (let n = 3; n < 18; n++) results.push(await invite(n));
    expect(results.filter(Boolean)).toHaveLength(12);
    expect(results.at(-1)).toBe(false);
  });
});
