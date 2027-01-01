import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { allocate } from '../src/ledger/money.ts';
import { openBooks, start, type Person, type World } from './harness.ts';

let w: World;
let me: Person;
let b: Awaited<ReturnType<typeof openBooks>>;
beforeAll(async () => {
  w = await start();
  me = await w.signUp();
});
afterAll(async () => {
  // Whatever the tests did, every posted entry balances and nothing is half posted.
  const broken = await w.sql(`SELECT e.id FROM journal_entries e LEFT JOIN journal_lines l ON l.entry_id = e.id
    GROUP BY e.id HAVING e.status <> 'posted' OR COUNT(l.id) < 2 OR SUM(l.base_minor) <> 0`);
  await w.stop();
  expect(broken).toEqual([]);
});

const fresh = async (overrides = {}) => (b = await openBooks(me, overrides));
const expense = (over = {}) => ({
  kind: 'expense', date: '2026-12-10', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: 50000 }], ...over,
});
const code = async (path: string, body: unknown, method = 'POST') => {
  const r = await me.call(method, b.at + path, { body });
  return [r.status, r.body?.code, r.body?.errors?.[0]?.path].filter((v) => v !== undefined);
};

test('allocate always adds up', () => {
  expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
  expect(allocate(10, [1, 2, 7])).toEqual([1, 2, 7]);
  const big = [Number.MAX_SAFE_INTEGER - 5, 3, 2];
  expect(allocate(Number.MAX_SAFE_INTEGER, big).reduce((a, x) => a + x, 0)).toBe(Number.MAX_SAFE_INTEGER);
  for (let i = 0; i < 300; i++) {
    const weights = Array.from({ length: 1 + (i % 9) }, () => 1 + Math.floor(Math.random() * 1e6));
    const total = Math.floor(Math.random() * 1e9);
    const parts = allocate(total, weights);
    expect(parts.reduce((a, x) => a + x, 0)).toBe(total);
    const whole = weights.reduce((a, x) => a + x, 0);
    parts.forEach((p, j) => expect(Math.abs(p - (total * weights[j]!) / whole)).toBeLessThan(1.001));
  }
});

describe('transactions', () => {
  test('a split expense moves money and shows everyday signs', async () => {
    await fresh();
    const tx = await me.ok('POST', `${b.at}/transactions`, expense({
      payee: 'Imtiaz', receipt_tax_minor: 900,
      splits: [{ category_id: b.food, amount_minor: 30000, description: 'dal' }, { category_id: b.household, amount_minor: 20000 }],
      items: [{ name: 'Dal', category_id: b.food, quantity: '1.5', unit_price: '200', total_minor: 30000 }],
    }));
    expect(tx).toMatchObject({ kind: 'expense', state: 'active', total_minor: 50000, base_total_minor: 50000, currency: 'PKR', payee: 'Imtiaz' });
    expect(tx.splits.map((s: any) => s.amount_minor)).toEqual([30000, 20000]);
    expect(tx.items).toHaveLength(1);
    expect(await b.balance(b.cash)).toBe(-50000);
    expect(await b.balance(b.food)).toBe(30000);
    const entry = await me.ok('GET', `${b.at}/journal-entries/${tx.id}`);
    expect(entry.lines.map((l: any) => l.amount_minor)).toEqual([-50000, 30000, 20000]);
  });

  test('income is positive for both the wallet and the category', async () => {
    await fresh();
    await me.ok('POST', `${b.at}/transactions`, expense({ kind: 'income', splits: [{ category_id: b.salary, amount_minor: 700 }] }));
    expect([await b.balance(b.cash), await b.balance(b.salary)]).toEqual([700, 700]);
  });

  test('the largest allowed request fits D1 limits', async () => {
    await fresh();
    const splits = Array.from({ length: 50 }, () => ({ category_id: b.food, amount_minor: 1 }));
    const items = Array.from({ length: 200 }, (_, i) => ({ name: `i${i}`, category_id: b.food, total_minor: 1 }));
    const tx = await me.ok('POST', `${b.at}/transactions`, expense({ splits, items }));
    expect([tx.splits.length, tx.items.length, tx.items[199].name]).toEqual([50, 200, 'i199']);
  });

  test('bad input is refused with the field at fault', async () => {
    await fresh();
    const other = await openBooks(me, { name: 'Other' });
    expect(await code('/transactions', expense({ splits: [] }))).toEqual([422, 'invalid', 'splits']);
    expect(await code('/transactions', expense({ splits: [{ category_id: b.food, amount_minor: 1.5 }] }))).toEqual([422, 'invalid', 'splits.0.amount_minor']);
    expect(await code('/transactions', expense({ splits: [{ category_id: b.food, amount_minor: -5 }] }))).toEqual([422, 'invalid', 'splits.0.amount_minor']);
    expect(await code('/transactions', expense({ date: '2026-02-30' }))).toEqual([422, 'invalid', 'date']);
    expect(await code('/transactions', expense({ amount: 5 }))).toEqual([422, 'invalid', '']);
    expect(await code('/transactions', '{')).toEqual([422, 'invalid']);
    expect(await code('/transactions', expense({ splits: [{ category_id: b.salary, amount_minor: 5 }] }))).toEqual([422, 'invalid', 'splits.0.category_id']);
    expect(await code('/transactions', expense({ account_id: other.cash }))).toEqual([422, 'invalid', 'account_id']);
    expect(await code('/transactions', expense({ base_total_minor: 5 }))).toEqual([422, 'invalid', 'base_total_minor']);
    const max = Number.MAX_SAFE_INTEGER;
    expect(await code('/transactions', expense({ splits: [{ category_id: b.food, amount_minor: max }, { category_id: b.food, amount_minor: 1 }] })))
      .toEqual([422, 'invalid', 'splits']);
    expect(await w.sql('SELECT id FROM journal_entries WHERE entity_id = ?', b.entity.id)).toEqual([]);
  });

  test('correcting keeps the history and only the latest counts', async () => {
    await fresh();
    const old = await me.ok('POST', `${b.at}/transactions`, expense());
    const next = await me.ok('POST', `${b.at}/transactions/${old.id}/replace`, expense({ splits: [{ category_id: b.household, amount_minor: 400 }] }));
    expect(next.replaces_id).toBe(old.id);
    expect([await b.balance(b.cash), await b.balance(b.food), await b.balance(b.household)]).toEqual([-400, 0, 400]);
    expect(await me.ok('GET', `${b.at}/transactions/${old.id}`)).toMatchObject({ state: 'replaced', replaced_by_id: next.id, total_minor: 50000 });
    expect((await me.ok('GET', `${b.at}/transactions`)).data.map((t: any) => t.id)).toEqual([next.id]);
    expect((await me.ok('GET', `${b.at}/journal-entries`)).data).toHaveLength(3);
    expect(await code(`/transactions/${old.id}/replace`, expense())).toEqual([409, 'already_replaced']);
    expect(await code(`/transactions/${old.id}`, undefined, 'DELETE')).toEqual([409, 'already_replaced']);
    expect(await code(`/transactions/${old.id}`, { notes: 'x' }, 'PATCH')).toEqual([409, 'already_replaced']);
  });

  test('of two corrections at once, exactly one wins', async () => {
    await fresh();
    const old = await me.ok('POST', `${b.at}/transactions`, expense());
    const results = await Promise.all([1, 2, 3].map((n) =>
      me.call('POST', `${b.at}/transactions/${old.id}/replace`, { body: expense({ splits: [{ category_id: b.food, amount_minor: n }] }) })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await b.balance(b.food)).toBe(results.find((r) => r.status === 201)!.body.total_minor);
  });

  test('voiding is repeatable', async () => {
    await fresh();
    const tx = await me.ok('POST', `${b.at}/transactions`, expense());
    const replies = await Promise.all([1, 2].map(() => me.call('DELETE', `${b.at}/transactions/${tx.id}`)));
    expect(replies.map((r) => r.status)).toEqual([204, 204]);
    expect((await me.call('DELETE', `${b.at}/transactions/${tx.id}`)).status).toBe(204);
    expect(await b.balance(b.cash)).toBe(0);
    expect(await me.ok('GET', `${b.at}/transactions/${tx.id}`)).toMatchObject({ state: 'voided', replaced_by_id: null });
    expect((await me.ok('GET', `${b.at}/transactions`)).data).toEqual([]);
  });

  test('details change in place', async () => {
    await fresh();
    const tx = await me.ok('POST', `${b.at}/transactions`, expense({ payee: 'A', notes: 'keep' }));
    expect(await me.ok('PATCH', `${b.at}/transactions/${tx.id}`, { payee: null, description: 'lunch' }))
      .toMatchObject({ id: tx.id, payee: null, description: 'lunch', notes: 'keep' });
    expect(await code(`/transactions/${tx.id}`, {}, 'PATCH')).toEqual([422, 'invalid', '']);
    expect(await code(`/transactions/${tx.id}`, { date: '2026-01-01' }, 'PATCH')).toEqual([422, 'invalid', '']);
  });
});

describe('listing', () => {
  test('pages, filters and search', async () => {
    await fresh();
    for (const [i, date] of ['2026-11-30', '2026-12-01', '2026-12-01', '2026-12-01', '2026-12-05'].entries()) {
      await me.ok('POST', `${b.at}/transactions`, expense({ date, payee: i === 2 ? '100% Halal_Co' : `Shop ${i}` }));
    }
    const all: any[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const page: any = await me.ok('GET', `${b.at}/transactions?limit=2${cursor && `&cursor=${cursor}`}`);
      all.push(...page.data);
      cursor = page.next_cursor;
    }
    expect(all.map((t) => t.payee)).toEqual(['Shop 4', 'Shop 3', '100% Halal_Co', 'Shop 1', 'Shop 0']);
    const count = async (query: string) => (await me.ok('GET', `${b.at}/transactions?${query}`)).data.length;
    expect(await count('from=2026-12-01&to=2026-12-01')).toBe(3);
    expect(await count(`q=${encodeURIComponent('0% halal_')}`)).toBe(1);
    expect(await count('q=%25')).toBe(1);
    expect(await count(`account_id=${b.food}`)).toBe(5);
    expect(await count(`account_id=${b.household}`)).toBe(0);
    expect(await count('kind=income&kind=transfer')).toBe(0);
    expect(await count('kind=expense')).toBe(5);
    expect((await me.call('GET', `${b.at}/transactions?cursor=x`)).status).toBe(422);
    expect((await me.call('GET', `${b.at}/transactions?limit=0`)).status).toBe(422);
  });

  test('a page of 200 stays within D1 limits', async () => {
    await fresh();
    // 205 expenses straight into the database, then a few through the API at the same time.
    const seq = 'WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 205)';
    const id = "substr(?1, 1, 23) || printf('%03d', n)";
    const line = (no: number, account: string, amount: number) => w.sql(`${seq} INSERT INTO journal_lines (id, entity_id, entry_id, line_no, entry_date, account_id, amount_minor, base_minor)
      SELECT ${id} || '-${no}', ?1, ${id}, ${no}, '2026-12-10', ?2, ${amount}, ${amount} FROM s`, b.entity.id, account);
    await w.sql(`${seq} INSERT INTO journal_entries (id, entity_id, entry_no, entry_date, kind, created_by, created_at)
      SELECT ${id}, ?1, n, '2026-12-10', 'expense', 'seed', '2026-12-10T00:00:00Z' FROM s`, b.entity.id);
    await line(0, b.cash, -1);
    await line(1, b.food, 1);
    await w.sql(`UPDATE journal_entries SET status = 'posted' WHERE entity_id = ?`, b.entity.id);
    await Promise.all(Array.from({ length: 5 }, () => me.ok('POST', `${b.at}/transactions`, expense({ splits: [{ category_id: b.food, amount_minor: 1 }] }))));
    const page = await me.ok('GET', `${b.at}/transactions?limit=200`);
    expect(page.data).toHaveLength(200);
    expect(page.next_cursor).not.toBeNull();
    // Parallel posts still got distinct, gapless entry numbers.
    expect(await w.sql('SELECT COUNT(*) n, MAX(entry_no) m FROM journal_entries WHERE entity_id = ?', b.entity.id)).toEqual([{ n: 210, m: 210 }]);
    expect(await b.balance(b.food)).toBe(210);
  });
});

describe('currencies and transfers', () => {
  test('spending from a foreign wallet', async () => {
    await fresh();
    const aud = await b.add('asset', 'bank', 'Aussie', 'AUD');
    const body = expense({
      account_id: aud, base_total_minor: 10000,
      splits: [1, 1, 1].map(() => ({ category_id: b.food, amount_minor: 100 })),
    });
    const tx = await me.ok('POST', `${b.at}/transactions`, body);
    expect(tx).toMatchObject({ currency: 'AUD', total_minor: 300, base_total_minor: 10000 });
    expect(tx.splits.map((s: any) => s.amount_minor)).toEqual([100, 100, 100]);
    expect([await b.balance(aud), await b.balance(b.food)]).toEqual([-300, 10000]);
    expect(await code('/transactions', { ...body, base_total_minor: undefined })).toEqual([422, 'invalid', 'base_total_minor']);
    expect(await code('/transactions', { ...body, base_total_minor: 2 })).toEqual([422, 'invalid', 'splits.2.amount_minor']);
    await me.ok('POST', `${b.at}/transactions/${tx.id}/replace`, { ...body, base_total_minor: 9000 });
    expect([await b.balance(aud), await b.balance(b.food)]).toEqual([-300, 9000]);
  });

  test('transfers within and between currencies', async () => {
    await fresh();
    const bank = await b.add('asset', 'bank', 'Bank');
    const card = await b.add('liability', 'credit_card', 'Card');
    const aud = await b.add('asset', 'bank', 'Aussie', 'AUD');
    const usd = await b.add('asset', 'bank', 'Dollar', 'USD');
    const send = (from: string, to: string, amount: number, over = {}) =>
      ({ date: '2026-12-10', from_account_id: from, to_account_id: to, amount_minor: amount, ...over });

    await me.ok('POST', `${b.at}/transactions`, expense({ account_id: card }));
    expect(await b.balance(card)).toBe(50000); // money owed
    const paid = await me.ok('POST', `${b.at}/transfers`, send(bank, card, 50000));
    expect(paid).toMatchObject({ kind: 'transfer', to_account_id: card, received_minor: 50000, splits: [] });
    expect([await b.balance(card), await b.balance(bank)]).toEqual([0, -50000]);

    await me.ok('POST', `${b.at}/transfers`, send(bank, aud, 18500, { received_minor: 100 }));
    expect(await me.ok('POST', `${b.at}/transfers`, send(aud, usd, 100, { received_minor: 65, base_total_minor: 18400 })))
      .toMatchObject({ total_minor: 100, received_minor: 65, base_total_minor: 18400 });
    expect([await b.balance(aud), await b.balance(usd)]).toEqual([0, 65]);

    expect(await code('/transfers', send(bank, bank, 1))).toEqual([422, 'invalid', 'to_account_id']);
    expect(await code('/transfers', send(bank, aud, 1))).toEqual([422, 'invalid', 'received_minor']);
    expect(await code('/transfers', send(bank, card, 5, { received_minor: 4 }))).toEqual([422, 'invalid', 'received_minor']);
    expect(await code('/transfers', send(aud, usd, 1, { received_minor: 1 }))).toEqual([422, 'invalid', 'base_total_minor']);
    expect(await code('/transfers', send(bank, b.food, 1))).toEqual([422, 'invalid', 'to_account_id']);

    const fixed = await me.ok('POST', `${b.at}/transfers/${paid.id}/replace`, send(bank, card, 40000));
    expect(await b.balance(card)).toBe(10000);
    expect(await code(`/transactions/${fixed.id}/replace`, expense())).toEqual([409, 'wrong_kind']);
  });
});

describe('balances and journal', () => {
  test('stating a balance posts only the difference', async () => {
    await fresh();
    await me.ok('POST', `${b.at}/transactions`, expense());
    const set = (balance_minor: number, date = '2026-12-10', id = b.cash, over = {}) =>
      me.ok('POST', `${b.at}/accounts/${id}/balance`, { date, balance_minor, ...over });
    const first = await set(200000);
    expect(first.balance_minor).toBe(200000);
    expect(first.balance_confirmed_at).not.toBeNull();
    expect(await b.balance(b.id('Opening balances'))).toBe(250000);
    await set(200000);
    await set(190000);
    expect(await b.balance(b.id('Balance adjustments'))).toBe(-10000);
    const { data } = await me.ok('GET', `${b.at}/journal-entries`);
    expect(data.map((e: any) => e.kind)).toEqual(['adjustment', 'opening', 'expense']);

    const card = await b.add('liability', 'credit_card', 'Card');
    expect((await set(7000, '2026-12-10', card)).balance_minor).toBe(7000);
    const aud = await b.add('asset', 'bank', 'Aussie', 'AUD');
    expect((await set(100, '2026-12-10', aud, { base_balance_minor: 18500 })).balance_minor).toBe(100);
    expect(await code(`/accounts/${aud}/balance`, { date: '2026-12-10', balance_minor: 1 })).toEqual([422, 'invalid', 'base_balance_minor']);
    expect(await code(`/accounts/${b.food}/balance`, { date: '2026-12-10', balance_minor: 1 })).toEqual([409, 'wrong_kind']);

    const opening = data.find((e: any) => e.kind === 'opening');
    expect((await me.ok('POST', `${b.at}/journal-entries/${opening.id}/reverse`)).reverses_id).toBe(opening.id);
    expect(await me.ok('GET', `${b.at}/accounts/${b.cash}`)).toMatchObject({ balance_minor: -60000, balance_confirmed_at: null });
    expect(await code(`/journal-entries/${opening.id}/reverse`, undefined)).toEqual([409, 'already_replaced']);
  });

  test('future entries do not count yet', async () => {
    await fresh();
    await me.ok('POST', `${b.at}/transactions`, expense({ date: '2099-01-01' }));
    expect(await b.balance(b.cash)).toBe(0);
  });

  test('manual entries must balance', async () => {
    await fresh();
    const entry = (...amounts: number[]) => ({
      date: '2026-12-10', description: 'fix', lines: amounts.map((amount_minor, i) => ({ account_id: i ? b.food : b.cash, amount_minor })),
    });
    expect(await me.ok('POST', `${b.at}/journal-entries`, entry(-300, 100, 200))).toMatchObject({ kind: 'adjustment', entry_no: 1 });
    expect(await code('/journal-entries', entry(-300, 100))).toEqual([422, 'unbalanced']);
    expect(await code('/journal-entries', entry(0, 0))).toEqual([422, 'invalid', 'lines.0.amount_minor']);
    const tx = await me.ok('POST', `${b.at}/transactions`, expense());
    expect(await code(`/journal-entries/${tx.id}/reverse`, undefined)).toEqual([409, 'wrong_kind']);
  });

  test('the lock date closes the books', async () => {
    await fresh();
    const tx = await me.ok('POST', `${b.at}/transactions`, expense());
    await me.ok('PATCH', b.at, { locked_through: '2026-12-10' });
    expect(await code('/transactions', expense())).toEqual([409, 'period_locked']);
    expect(await code(`/transactions/${tx.id}`, undefined, 'DELETE')).toEqual([409, 'period_locked']);
    expect(await code(`/transactions/${tx.id}/replace`, expense({ date: '2026-12-11' }))).toEqual([409, 'period_locked']);
    await me.ok('PATCH', `${b.at}/transactions/${tx.id}`, { notes: 'still editable' });
    await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-12-11' }));
    await me.ok('PATCH', b.at, { locked_through: null });
    expect((await me.call('DELETE', `${b.at}/transactions/${tx.id}`)).status).toBe(204);
  });

  test('the database itself refuses to alter the books', async () => {
    await fresh();
    const tx = await me.ok('POST', `${b.at}/transactions`, expense());
    const lines = `entry_id = '${tx.id}'`;
    await expect(w.sql(`UPDATE journal_lines SET amount_minor = 1 WHERE ${lines}`)).rejects.toThrow('never updated');
    await expect(w.sql(`DELETE FROM journal_lines WHERE ${lines}`)).rejects.toThrow('never deleted');
    await expect(w.sql(`UPDATE journal_entries SET entry_date = '2020-01-01' WHERE id = '${tx.id}'`)).rejects.toThrow('immutable');
    await expect(w.sql(`DELETE FROM journal_entries WHERE id = '${tx.id}'`)).rejects.toThrow('cannot be deleted');
    await expect(w.sql(`UPDATE audit_log SET action = 'x' WHERE entity_id = '${b.entity.id}'`)).rejects.toThrow('append-only');
    await w.sql(`INSERT INTO journal_entries (id, entity_id, entry_no, entry_date, kind, created_by, created_at) VALUES ('half', ?, 99, '2026-12-10', 'expense', 'u', 't')`, b.entity.id);
    await expect(w.sql(`UPDATE journal_entries SET status = 'posted' WHERE id = 'half'`)).rejects.toThrow('at least two lines');
    await w.sql(`DELETE FROM journal_entries WHERE id = 'half'`);
  });
});

test('budgets', async () => {
  await fresh();
  const other = await openBooks(me);
  const set = (month: string, account_id: string | null, amount_minor: number | null) => me.ok('PUT', `${b.at}/budgets`, { month, account_id, amount_minor });
  const get = (month: string) => me.ok('GET', `${b.at}/budgets?month=${month}`);
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-10-31' }));
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-11-01', splits: [{ category_id: b.food, amount_minor: 700 }, { category_id: b.household, amount_minor: 40 }] }));
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-11-02', kind: 'income', splits: [{ category_id: b.salary, amount_minor: 9 }] }));
  expect(await get('2026-10')).toEqual({ month: '2026-10', spending_minor: 50000, overall: null, categories: [], categories_budget_minor: 0, unbudgeted_spending_minor: 50000 });

  await set('2026-10', b.food, 60000);
  expect(await set('2026-10', b.food, 60001)).toMatchObject({ categories: [{ budget_minor: 60001 }] }); // the same month again
  await set('2026-11', b.food, 500);
  await set('2026-10', null, 1000);
  await set('2026-12', null, null);
  expect(await get('2026-09')).toMatchObject({ overall: null, categories: [] });
  expect(await get('2026-10')).toMatchObject({ overall: { remaining_minor: -49000 }, categories: [{ from_month: '2026-10', remaining_minor: 10001 }] });
  expect(await get('2026-11')).toEqual({
    month: '2026-11', spending_minor: 740, overall: { from_month: '2026-10', budget_minor: 1000, spent_minor: 740, remaining_minor: 260 },
    categories: [{ account_id: b.food, from_month: '2026-11', budget_minor: 500, spent_minor: 700, remaining_minor: -200 }],
    categories_budget_minor: 500, unbudgeted_spending_minor: 40,
  });
  expect(await get('2030-01')).toMatchObject({ overall: null, categories: [{ budget_minor: 500, spent_minor: 0 }] });

  const put = (over: object) => code('/budgets', { month: '2026-12', account_id: b.household, amount_minor: 5, ...over }, 'PUT');
  expect(await put({ account_id: b.salary })).toEqual([422, 'invalid', 'account_id']);
  expect(await put({ account_id: other.food })).toEqual([422, 'invalid', 'account_id']);
  expect(await put({ month: '2026-13' })).toEqual([422, 'invalid', 'month']);
  expect(await put({ amount_minor: -1 })).toEqual([422, 'invalid', 'amount_minor']);
  expect(await put({ amount_minor: null })).toEqual([422, 'invalid', 'amount_minor']); // nothing to end
  await me.ok('PATCH', `${b.at}/accounts/${b.food}`, { archived: true });
  expect(await put({ account_id: b.food })).toEqual([409, 'account_archived']);
  expect(await set('2026-12', b.food, null)).toMatchObject({ categories: [] });
});

test('reports', async () => {
  await fresh();
  const card = await b.add('liability', 'credit_card', 'Visa');
  const add = (date: string, category_id: string, amount_minor: number, over = {}) =>
    me.ok('POST', `${b.at}/transactions`, expense({ date, splits: [{ category_id, amount_minor }], ...over }));
  await add('2026-08-31', b.food, 1000);
  await add('2026-09-15', b.household, 30);
  await add('2026-10-01', b.salary, 9000, { kind: 'income' });
  await add('2026-10-31', b.food, 200, { account_id: card });
  await add('2026-11-30', b.food, 300);
  const gone = await add('2026-11-30', b.household, 5);
  await me.ok('DELETE', `${b.at}/transactions/${gone.id}`);
  const get = (name: string, from: string, to: string) => me.ok('GET', `${b.at}/reports/${name}?from=${from}&to=${to}`);

  expect(await get('income-and-spending', '2026-10-01', '2026-11-30')).toEqual({
    from: '2026-10-01', to: '2026-11-30', previous: { from: '2026-08-01', to: '2026-09-30' }, months: ['2026-10', '2026-11'],
    income: { total_minor: 9000, previous_minor: 0, months: [9000, 0], categories: [{ account_id: b.salary, total_minor: 9000, previous_minor: 0, months: [9000, 0] }] },
    spending: {
      total_minor: 500, previous_minor: 1030, months: [200, 300],
      categories: [{ account_id: b.food, total_minor: 500, previous_minor: 1000, months: [200, 300] }, { account_id: b.household, total_minor: 0, previous_minor: 30, months: [0, 0] }],
    },
    deductible: { total_minor: 0, previous_minor: 0, months: [0, 0], categories: [] },
    saved: { total_minor: 8500, previous_minor: -1030, months: [8800, -300] },
  });
  // Marking a category counts what was already spent in it too.
  expect(await me.ok('PATCH', `${b.at}/accounts/${b.food}`, { deductible: true })).toMatchObject({ deductible: true });
  expect((await get('income-and-spending', '2026-10-01', '2026-11-30')).deductible).toEqual({
    total_minor: 500, previous_minor: 1000, months: [200, 300], categories: [{ account_id: b.food, total_minor: 500, previous_minor: 1000, months: [200, 300] }],
  });
  expect(await code(`/accounts/${b.salary}`, { deductible: true }, 'PATCH')).toEqual([422, 'invalid', 'deductible']);
  expect(await code('/accounts', { type: 'asset', subtype: 'cash', name: 'X', deductible: true })).toEqual([422, 'invalid', 'deductible']);
  const previous = async (from: string, to: string) => Object.values((await get('income-and-spending', from, to)).previous);
  expect(await previous('2026-03-01', '2026-03-31')).toEqual(['2026-02-01', '2026-02-28']);
  expect(await previous('2026-01-01', '2026-12-31')).toEqual(['2025-01-01', '2025-12-31']);
  expect(await previous('2026-03-01', '2026-03-10')).toEqual(['2026-02-19', '2026-02-28']);

  expect(await get('net-worth', '2026-09-10', '2026-11-15')).toEqual({
    from: '2026-09-10', to: '2026-11-15',
    points: [
      { date: '2026-09-30', owned_minor: -1030, owed_minor: 0, net_worth_minor: -1030 },
      { date: '2026-10-31', owned_minor: 7970, owed_minor: 200, net_worth_minor: 7770 },
      { date: '2026-11-15', owned_minor: 7970, owed_minor: 200, net_worth_minor: 7770 },
    ],
    accounts: [{ account_id: b.cash, type: 'asset', balances: [-1030, 7970, 7970] }, { account_id: card, type: 'liability', balances: [0, 200, 200] }],
  });
  expect(await get('net-worth', '2990-01-01', '2990-02-01')).toMatchObject({ points: [], accounts: [] });
  for (const name of ['income-and-spending', 'net-worth']) {
    expect(await code(`/reports/${name}?from=2026-12-02&to=2026-12-01`, undefined, 'GET')).toEqual([422, 'invalid', 'to']);
    expect(await code(`/reports/${name}?from=2001-01-01&to=2026-12-01`, undefined, 'GET')).toEqual([422, 'invalid', 'to']);
  }
});

test('summary', async () => {
  await fresh();
  const aud = await b.add('asset', 'bank', 'Aussie', 'AUD');
  await me.ok('POST', `${b.at}/accounts/${aud}/balance`, { date: '2026-10-01', balance_minor: 100, base_balance_minor: 18500 });
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-10-31' }));
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-12-01', kind: 'income', splits: [{ category_id: b.salary, amount_minor: 90000 }] }));
  const gone = await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-12-02', splits: [{ category_id: b.household, amount_minor: 7 }] }));
  await me.ok('DELETE', `${b.at}/transactions/${gone.id}`);
  await me.ok('POST', `${b.at}/transactions`, expense({ date: '2026-12-03', splits: [{ category_id: b.food, amount_minor: 100 }] }));
  const get = (from: string, to: string) => me.ok('GET', `${b.at}/summary?from=${from}&to=${to}`);
  expect(await get('2026-10-01', '2026-12-31')).toEqual({
    from: '2026-10-01', to: '2026-12-31', income_minor: 90000, spending_minor: 50100, saved_minor: 39900, net_worth_minor: 18500 - 50000 + 90000 - 100,
    categories: [{ account_id: b.salary, type: 'income', amount_minor: 90000 }, { account_id: b.food, type: 'expense', amount_minor: 50100 }],
    months: [
      { month: '2026-10', income_minor: 0, spending_minor: 50000 },
      { month: '2026-11', income_minor: 0, spending_minor: 0 },
      { month: '2026-12', income_minor: 90000, spending_minor: 100 },
    ],
  });
  expect(await get('2026-11-01', '2026-11-30')).toMatchObject({ net_worth_minor: -31500, categories: [], spending_minor: 0 });
  expect((await get('2025-11-15', '2026-02-01')).months.map((m: any) => m.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  expect((await me.call('GET', `${b.at}/summary?from=2026-12-02&to=2026-12-01`)).status).toBe(422);
  expect((await me.call('GET', `${b.at}/summary?from=2001-01-01&to=2026-12-01`)).status).toBe(422);
  expect((await me.call('GET', `${b.at}/summary`)).status).toBe(422);
});

describe('retries', () => {
  test('the same key records once, also in parallel', async () => {
    await fresh();
    const key = crypto.randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => me.call('POST', `${b.at}/transactions`, { body: expense(), key })));
    expect(replies.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(replies.map((r) => r.body.id)).size).toBe(1);
    expect(await b.balance(b.food)).toBe(50000);
    expect((await me.call('POST', `${b.at}/transactions`, { body: expense({ payee: 'other' }), key })).body.code).toBe('idempotency_mismatch');
  });

  test('a retried correction returns the correction, not a conflict', async () => {
    await fresh();
    const old = await me.ok('POST', `${b.at}/transactions`, expense());
    const key = crypto.randomUUID();
    const go = () => me.call('POST', `${b.at}/transactions/${old.id}/replace`, { body: expense({ payee: 'n' }), key });
    const replies = [...(await Promise.all([go(), go(), go()])), await go()];
    expect(replies.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(replies.map((r) => r.body.id)).size).toBe(1);
  });

  test('a refused request can be fixed and sent again with the same key', async () => {
    await fresh();
    const key = crypto.randomUUID();
    expect((await me.call('POST', `${b.at}/transactions`, { body: expense({ account_id: b.food }), key })).status).toBe(422);
    expect((await me.call('POST', `${b.at}/transactions`, { body: expense(), key })).status).toBe(201);
  });

  test('the key is required', async () => {
    await fresh();
    const r = await me.call('POST', `${b.at}/transactions`, { body: expense(), headers: { 'idempotency-key': '' } });
    expect([r.status, r.body.errors[0].path]).toEqual([422, 'Idempotency-Key']);
  });
});
