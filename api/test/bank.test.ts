import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { exercised, isBank, openBooks, operations, start, type Person, type World } from './harness.ts';

let w: World;
beforeAll(async () => { w = await start(); });
afterAll(() => w.stop());

type Books = Awaited<ReturnType<typeof openBooks>>;
const file = (account: string, text: string, more = {}) => ({ account_id: account, file_name: 'december.csv', content: btoa(text), ...more });
const open = async (me: Person, b: Books, query = '') => (await me.ok('GET', `${b.at}/bank-lines?state=open${query}`)).data;
const done = async (me: Person, b: Books) => (await me.ok('GET', `${b.at}/bank-lines?state=done`)).data;
const settle = (me: Person, b: Books, ...lines: object[]) => me.call('POST', `${b.at}/bank-lines/settle`, { body: { lines } });

const DECEMBER = `Date,Details,Out,In
2026-12-01,POS 4411 CAREEM RIDE,500.00,
2026-12-03,Salary ACME,,"1,000.00"
2026-12-05,Coffee,3.00,
2026-12-05,Coffee,3.00,`;

async function setUp(overrides = {}) {
  const me = await w.signUp();
  const b = await openBooks(me, overrides);
  return { me, b, bank: await b.add('asset', 'bank', 'Bank') };
}

const spend = (b: Books, account: string, date: string, amount: number, more = {}) => ({ kind: 'expense', date, account_id: account, splits: [{ category_id: b.food, amount_minor: amount }], ...more });

describe('files', () => {
  test('a preview saves nothing, and says what it understood', async () => {
    const { me, b, bank } = await setUp();
    await me.ok('POST', `${b.at}/accounts/${bank}/balance`, { date: '2026-12-03', balance_minor: 500000 });
    const preview = await me.ok('POST', `${b.at}/bank-imports/preview`, file(bank, DECEMBER));
    expect(preview).toMatchObject({
      format: 'csv', names: ['Date', 'Details', 'Out', 'In'], lines: 4, new_lines: 4, skipped: 0, from: '2026-12-01', to: '2026-12-05', in_minor: 100000, out_minor: 50600,
      balance_date: '2026-12-03', before_balance: 2, examples: ['2026-12-01', 'POS 4411 CAREEM RIDE', '500.00', ''],
    });
    expect(preview.sample[0]).toEqual({ date: '2026-12-01', description: 'POS 4411 CAREEM RIDE', amount_minor: -50000 });
    expect(await me.ok('GET', `${b.at}/bank-imports`)).toEqual({ data: [], open: [] });
    const later = await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER, { columns: preview.columns, after: '2026-12-03' }));
    expect(later).toMatchObject({ lines: 2, open: 2, file_name: 'december.csv', account_id: bank });
  });

  test('lines of an overlapping file come in once, and equal ones on one day stay apart', async () => {
    const { me, b, bank } = await setUp();
    const key = crypto.randomUUID();
    const first = await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER), { key });
    expect(await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER), { key })).toEqual(first);
    expect(first.lines).toBe(4);
    const again = await me.call('POST', `${b.at}/bank-imports`, { body: file(bank, DECEMBER) });
    expect([again.status, again.body.errors[0].message]).toEqual([422, 'Every line of this file is already here']);
    const second = await me.ok('POST', `${b.at}/bank-imports`, file(bank, `${DECEMBER}\n2026-12-05,Coffee,3.00,\n2026-12-09,Shop,7.00,`));
    expect(second.lines).toBe(2);
    expect((await me.ok('GET', `${b.at}/bank-imports`)).open).toEqual([{ account_id: bank, lines: 6 }]);
    // Another account may have the very same lines.
    expect((await me.ok('POST', `${b.at}/bank-imports`, file(b.cash, DECEMBER))).lines).toBe(4);
    expect(await open(me, b, `&account_id=${bank}`)).toHaveLength(6);
    expect(await b.balance(bank)).toBe(0);
  });

  test('columns someone corrected are remembered for the next file of that account', async () => {
    const { me, b, bank } = await setUp();
    const head = 'Booked,Valued,Text,Name,Amount\n';
    const guessed = (await me.ok('POST', `${b.at}/bank-imports/preview`, file(bank, `${head}2026-12-01,2026-12-02,Food,Shop,-1.00`))).columns;
    const columns = { ...guessed, date: 1, description: 3 };
    expect(columns).not.toEqual(guessed);
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, `${head}2026-12-01,2026-12-02,Food,Shop,-1.00`, { columns }));
    expect((await me.ok('POST', `${b.at}/bank-imports/preview`, file(bank, `${head}2026-12-03,2026-12-04,Rent,Owner,-2.00`))).columns).toEqual(columns);
    expect((await me.ok('POST', `${b.at}/bank-imports/preview`, file(b.cash, `${head}2026-12-03,2026-12-04,Rent,Owner,-2.00`))).columns).toEqual(guessed);
  });

  test('a long file comes in whole and can be paged through in order', async () => {
    const { me, b, bank } = await setUp();
    const text = Array.from({ length: 1000 }, (_, i) => `2026-${String(1 + Math.floor(i / 90)).padStart(2, '0')}-01,Shop '${i}',-${i + 1}.00`).join('\n');
    expect((await me.ok('POST', `${b.at}/bank-imports`, file(bank, text))).lines).toBe(1000);
    const seen: number[] = [];
    for (let cursor: string | null = ''; cursor !== null;) {
      const page: { data: { amount_minor: number }[]; next_cursor: string | null } = await me.ok('GET', `${b.at}/bank-lines?limit=50${cursor && `&cursor=${cursor}`}`);
      seen.push(...page.data.map((l) => -l.amount_minor / 100));
      cursor = page.next_cursor;
      if (seen.length > 1000) break;
    }
    expect(seen).toEqual(Array.from({ length: 1000 }, (_, i) => 1000 - i));
    expect((await me.call('GET', `${b.at}/bank-lines?cursor=x`)).status).toBe(422);
  });

  test('a file can be taken back, except for what is in the books', async () => {
    const { me, b, bank } = await setUp();
    const one = await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER));
    const [line] = await open(me, b);
    await settle(me, b, { id: line.id, category_id: b.food });
    await me.ok('DELETE', `${b.at}/bank-imports/${one.id}`);
    expect((await me.ok('GET', `${b.at}/bank-imports`)).data).toMatchObject([{ id: one.id, lines: 1, open: 0 }]);
    await me.ok('POST', `${b.at}/bank-lines/${line.id}/reopen`);
    await me.ok('DELETE', `${b.at}/bank-imports/${one.id}`);
    expect((await me.ok('GET', `${b.at}/bank-imports`)).data).toEqual([]);
    expect((await me.call('DELETE', `${b.at}/bank-imports/${one.id}`)).status).toBe(404);
  });

  test('what can’t be read or used is refused', async () => {
    const { me, b, bank } = await setUp();
    const why = async (body: object) => { const r = await me.call('POST', `${b.at}/bank-imports`, { body }); return [r.status, r.body.errors?.[0].path]; };
    expect(await why({ ...file(bank, ''), content: '*' })).toEqual([422, 'content']);
    expect(await why(file(bank, 'hello'))).toEqual([422, 'content']);
    expect(await why(file(b.food, DECEMBER))).toEqual([422, 'account_id']);
    expect((await me.call('POST', `${b.at}/bank-imports/preview`, { body: file(bank, 'x'.repeat(1_100_000)) })).status).toBe(413);
  });
});

describe('suggestions', () => {

  test('a transaction already in the books, the closest in time, and each only once', async () => {
    const { me, b, bank } = await setUp();
    const add = (date: string, amount: number, account = bank) => me.ok('POST', `${b.at}/transactions`, spend(b, account, date, amount, { payee: 'Cafe' }));
    const near = await add('2026-12-04', 300);
    const far = await add('2026-12-01', 300);
    await add('2026-11-20', 50000); // too long ago
    await add('2026-12-01', 50000, b.cash); // another account
    const gone = await add('2026-12-01', 50000);
    await me.ok('DELETE', `${b.at}/transactions/${gone.id}`);
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER));
    const lines = await open(me, b);
    expect(lines.map((l: any) => l.suggestion.transaction?.id ?? null).sort()).toEqual([near.id, far.id, null, null].sort());
    const [coffee] = lines.filter((l: any) => l.suggestion.transaction?.id === near.id);
    expect(coffee.suggestion.transaction).toEqual({ id: near.id, kind: 'expense', date: '2026-12-04', label: 'Cafe', category_id: b.food });
    const before = await b.balance(bank);
    expect((await settle(me, b, { id: coffee.id, transaction_id: near.id })).status).toBe(204);
    expect(await b.balance(bank)).toBe(before);
    expect(await done(me, b)).toMatchObject([{ id: coffee.id, state: 'matched', transaction: { id: near.id } }]);
    // Taken, so it can't stand for the other coffee.
    const other = (await open(me, b)).find((l: any) => l.description === 'Coffee');
    expect(other.suggestion.transaction.id).toBe(far.id);
    expect((await settle(me, b, { id: other.id, transaction_id: near.id })).status).toBe(409);
    expect((await settle(me, b, { id: other.id, transaction_id: gone.id })).status).toBe(422);
  });

  test('only a match whose name fits too is sure, and it goes first', async () => {
    const { me, b, bank } = await setUp();
    const add = (date: string, payee?: string) => me.ok('POST', `${b.at}/transactions`, spend(b, bank, date, 50000, { payee }));
    const suggestion = async () => (await open(me, b)).find((l: any) => l.amount_minor === -50000).suggestion;
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER));
    expect(await suggestion()).toMatchObject({ sure: false });
    const shell = await add('2026-12-01', 'Shell');
    expect(await suggestion()).toMatchObject({ sure: false, transaction: { id: shell.id } });
    const careem = await add('2026-11-27', 'Careem');
    expect(await suggestion()).toMatchObject({ sure: true, transaction: { id: careem.id } });
    await me.ok('DELETE', `${b.at}/transactions/${careem.id}`);
    await me.ok('DELETE', `${b.at}/transactions/${shell.id}`);
    const nameless = await add('2026-11-30');
    expect(await suggestion()).toMatchObject({ sure: true, transaction: { id: nameless.id } });
  });

  test('the category used for that shop before, also when it was typed in by hand', async () => {
    const { me, b, bank } = await setUp();
    await me.ok('POST', `${b.at}/transactions`, spend(b, b.cash, '2026-01-01', 1, { payee: 'Careem', splits: [{ category_id: b.household, amount_minor: 1 }] }));
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER));
    const line = async (text: string) => (await open(me, b)).find((l: any) => l.description.includes(text));
    expect(await line('CAREEM')).toMatchObject({ payee: 'Careem', suggestion: { category_id: b.household } });
    expect((await line('Salary')).suggestion.category_id).toBeNull();
    const coffee = await line('Coffee');
    await settle(me, b, { id: coffee.id, category_id: b.food, payee: 'Nero' });
    expect(await line('Coffee')).toMatchObject({ payee: 'Nero', suggestion: { category_id: b.food } });
    await me.ok('PATCH', `${b.at}/accounts/${b.food}`, { archived: true });
    expect((await line('Coffee')).suggestion.category_id).toBeNull();
  });

  test('an unpaid invoice or bill of that amount, and paying it', async () => {
    const me = await w.signUp();
    const entity = await me.ok('POST', '/entities', { kind: 'business', name: 'Shop', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' });
    const b = { at: `/entities/${entity.id}` } as Books;
    const bank = (await me.ok('POST', `${b.at}/accounts`, { type: 'asset', subtype: 'bank', name: 'Main' })).id;
    const contact = await me.ok('POST', `${b.at}/contacts`, { name: 'Acme' });
    const accounts = (await me.ok('GET', `${b.at}/accounts`)).data;
    const category = (type: string) => accounts.find((a: any) => a.type === type).id;
    const make = async (type: string, price: string) => {
      const d = await me.ok('POST', `${b.at}/documents`, { type, contact_id: contact.id, issue_date: '2026-11-20', due_date: '2026-12-20', number: `${type}-7`, lines: [{ description: 'x', quantity: '1', unit_price: price, account_id: category(type === 'invoice' ? 'income' : 'expense') }] });
      return me.ok('POST', `${b.at}/documents/${d.id}/issue`, { revision: d.revision });
    };
    const invoice = await make('invoice', '1000');
    await make('bill', '3');
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, DECEMBER));
    const lines = await open(me, b);
    const salary = lines.find((l: any) => l.amount_minor === 100000);
    expect(salary.suggestion).toEqual({ category_id: null, sure: false, document: { id: invoice.id, type: 'invoice', number: 'invoice-7', contact_name: 'Acme' } });
    // One bill, so only one of two coffees.
    expect(lines.filter((l: any) => l.suggestion.document?.type === 'bill')).toHaveLength(1);
    const pay = { date: salary.date, account_id: bank, documents: [{ document_id: invoice.id, amount_minor: 100000 }], bank_line_id: salary.id };
    const payment = await me.ok('POST', `${b.at}/payments`, pay);
    expect((await done(me, b))[0]).toMatchObject({ id: salary.id, state: 'added', transaction: { id: payment.id, kind: 'payment', category_id: null } });
    // Undoing it deletes the payment, so the invoice is unpaid again.
    await me.ok('POST', `${b.at}/bank-lines/${salary.id}/reopen`);
    expect(await me.ok('GET', `${b.at}/documents/${invoice.id}`)).toMatchObject({ due_minor: 100000 });
    expect((await open(me, b)).find((l: any) => l.id === salary.id).suggestion.document.id).toBe(invoice.id);
  });
});

describe('recording lines', () => {
  const fill = async () => {
    const x = await setUp();
    await x.me.ok('POST', `${x.b.at}/bank-imports`, file(x.bank, DECEMBER));
    const lines = await open(x.me, x.b);
    return { ...x, lines, ride: lines.find((l: any) => l.amount_minor === -50000), salary: lines.find((l: any) => l.amount_minor === 100000) };
  };

  test('several at once, none twice, and undone again', async () => {
    const { me, b, bank, lines, ride, salary } = await fill();
    const body = { lines: lines.map((l: any) => ({ id: l.id, category_id: l.amount_minor > 0 ? b.salary : b.food })) };
    const key = crypto.randomUUID();
    await me.ok('POST', `${b.at}/bank-lines/settle`, body, { key });
    await me.ok('POST', `${b.at}/bank-lines/settle`, body, { key });
    expect(await b.balance(bank)).toBe(100000 - 50600);
    expect((await settle(me, b, body.lines[0])).status).toBe(409);
    const { data } = await me.ok('GET', `${b.at}/transactions`);
    expect(data).toHaveLength(4);
    expect(data.find((t: any) => t.total_minor === 50000)).toMatchObject({ kind: 'expense', payee: 'Careem Ride', description: 'POS 4411 CAREEM RIDE', date: '2026-12-01' });
    await me.ok('POST', `${b.at}/bank-lines/${salary.id}/reopen`);
    await me.ok('POST', `${b.at}/bank-lines/${salary.id}/reopen`);
    expect(await b.balance(bank)).toBe(-50600);
    // Deleting the transaction opens its line too.
    await me.ok('DELETE', `${b.at}/transactions/${(await done(me, b)).find((l: any) => l.id === ride.id).transaction.id}`);
    expect((await open(me, b)).map((l: any) => l.id).sort()).toEqual([ride.id, salary.id].sort());
  });

  test('two people at the same moment add it once', async () => {
    const { me, b, bank, ride } = await fill();
    const replies = await Promise.all([1, 2, 3].map(() => settle(me, b, { id: ride.id, category_id: b.food })));
    expect(replies.map((r) => r.status).sort()).toEqual([204, 409, 409]);
    expect(await b.balance(bank)).toBe(-50000);
  });

  test('all or none', async () => {
    const { me, b, bank, ride, salary } = await fill();
    const why = async (...lines: object[]) => { const r = await settle(me, b, ...lines); return [r.status, r.body?.errors?.[0].path]; };
    expect(await why({ id: ride.id, category_id: b.food }, { id: salary.id, category_id: b.food })).toEqual([422, 'lines.1.category_id']);
    expect(await why({ id: ride.id, category_id: b.food }, { id: ride.id, category_id: b.food })).toEqual([422, 'lines.1.id']);
    expect(await why({ id: b.cash, category_id: b.food })).toEqual([422, 'lines.0.id']);
    expect((await why({ id: ride.id }))[0]).toBe(422);
    await me.ok('PATCH', b.at, { locked_through: '2026-12-01' });
    expect((await settle(me, b, { id: salary.id, category_id: b.salary }, { id: ride.id, category_id: b.food })).body.code).toBe('period_locked');
    expect([await b.balance(bank), (await done(me, b)).length]).toEqual([0, 0]);
  });

  test('a transfer stands for a line on both statements', async () => {
    const { me, b, bank, ride } = await fill();
    await me.ok('POST', `${b.at}/bank-imports`, file(b.cash, '2026-12-02,From bank,500.00\n2026-12-02,Other,-1.00'));
    const body = { date: ride.date, from_account_id: bank, to_account_id: b.cash, amount_minor: 50000, bank_line_id: ride.id };
    expect((await me.call('POST', `${b.at}/transfers`, { body: { ...body, amount_minor: 1 } })).body.errors[0].path).toBe('bank_line_id');
    const transfer = await me.ok('POST', `${b.at}/transfers`, body);
    expect((await me.call('POST', `${b.at}/transfers`, { body })).status).toBe(409);
    const arrived = (await open(me, b, `&account_id=${b.cash}`)).find((l: any) => l.amount_minor === 50000);
    expect(arrived.suggestion.transaction).toMatchObject({ id: transfer.id, kind: 'transfer', category_id: null });
    await me.ok('POST', `${b.at}/bank-lines/settle`, { lines: [{ id: arrived.id, transaction_id: transfer.id }] });
    await me.ok('POST', `${b.at}/bank-lines/${ride.id}/reopen`);
    expect(await done(me, b)).toEqual([]);
  });

  test('a correction keeps the line while the money is the same', async () => {
    const { me, b, bank, ride } = await fill();
    const body = { kind: 'expense', date: '2026-12-01', account_id: bank, splits: [{ category_id: b.food, amount_minor: 20000 }, { category_id: b.household, amount_minor: 30000 }] };
    const first = await me.ok('POST', `${b.at}/transactions`, { ...body, bank_line_id: ride.id });
    const second = await me.ok('POST', `${b.at}/transactions/${first.id}/replace`, { ...body, splits: [{ category_id: b.food, amount_minor: 50000 }] });
    expect(await done(me, b)).toMatchObject([{ id: ride.id, state: 'added', transaction: { id: second.id } }]);
    await me.ok('POST', `${b.at}/transactions/${second.id}/replace`, { ...body, splits: [{ category_id: b.food, amount_minor: 49999 }] });
    expect(await done(me, b)).toEqual([]);
    expect(await open(me, b)).toHaveLength(4);
  });

  test('an account in another currency needs the value in that of the books', async () => {
    const { me, b } = await fill();
    const dollars = await b.add('asset', 'bank', 'Dollars', 'USD');
    await me.ok('POST', `${b.at}/bank-imports`, file(dollars, '2026-12-02,Shop,-5.00'));
    const [line] = await open(me, b, `&account_id=${dollars}`);
    expect(line.currency).toBe('USD');
    expect((await settle(me, b, { id: line.id, category_id: b.food })).status).toBe(422);
    await me.ok('POST', `${b.at}/transactions`, { kind: 'expense', date: line.date, account_id: dollars, splits: [{ category_id: b.food, amount_minor: 500 }], base_total_minor: 140000, bank_line_id: line.id });
    expect((await done(me, b))[0].id).toBe(line.id);
  });

  test('a line can be ignored and brought back', async () => {
    const { me, b, ride } = await fill();
    await me.ok('POST', `${b.at}/bank-lines/${ride.id}/ignore`);
    await me.ok('POST', `${b.at}/bank-lines/${ride.id}/ignore`);
    expect(await done(me, b)).toMatchObject([{ id: ride.id, state: 'ignored' }]);
    expect((await settle(me, b, { id: ride.id, category_id: b.food })).status).toBe(409);
    await me.ok('POST', `${b.at}/bank-lines/${ride.id}/reopen`);
    await settle(me, b, { id: ride.id, category_id: b.food });
    expect((await me.call('POST', `${b.at}/bank-lines/${ride.id}/ignore`)).status).toBe(409);
  });

  test('only members may see lines, and only bookkeepers change them', async () => {
    const { me, b, bank, ride } = await fill();
    const other = await w.signUp();
    expect((await other.call('GET', `${b.at}/bank-lines`)).status).toBe(404);
    const invite = await me.ok('POST', `${b.at}/invites`, { email: other.email, role: 'viewer' });
    await other.ok('POST', '/invites/accept', { token: invite.url.split(/[#=/]/).at(-1) });
    expect(await open(other, b)).toHaveLength(4);
    for (const [method, path, body] of [
      ['POST', 'bank-imports/preview', file(bank, DECEMBER)], ['POST', 'bank-imports', file(bank, DECEMBER)], ['DELETE', `bank-imports/${ride.id}`], ['POST', 'bank-lines/settle', { lines: [{ id: ride.id, category_id: b.food }] }],
      ['POST', `bank-lines/${ride.id}/ignore`], ['POST', `bank-lines/${ride.id}/reopen`],
    ] as const) expect([path, (await other.call(method, `${b.at}/${path}`, { body })).status]).toEqual([path, 403]);
    // Lines and entries of other books don't exist here.
    const theirs = await openBooks(other);
    expect((await settle(other, theirs, { id: ride.id, category_id: theirs.food })).status).toBe(422);
    expect((await other.call('POST', `${theirs.at}/bank-lines/${ride.id}/ignore`)).status).toBe(404);
  });
});

describe('comparing with the bank', () => {
  const compare = (me: Person, b: Books, account: string, date: string) => me.ok('GET', `${b.at}/bank-checks/compare?account_id=${account}&date=${date}`);
  const check = (me: Person, b: Books, body: object) => me.call('POST', `${b.at}/bank-checks`, { body });

  test('what differs is explained, and an agreement is kept', async () => {
    const { me, b, bank } = await setUp();
    await me.ok('POST', `${b.at}/accounts/${bank}/balance`, { date: '2026-11-30', balance_minor: 100000 });
    await me.ok('POST', `${b.at}/bank-imports`, file(bank, `Date,Details,Out,In,Balance\n2026-12-01,CAREEM,500.00,,500.00\n2026-12-03,Salary,,"1,000.00","1,500.00"`));
    const cheque = await me.ok('POST', `${b.at}/transactions`, spend(b, bank, '2026-12-02', 7000, { payee: 'Cheque' }));
    expect(await compare(me, b, bank, '2026-12-03')).toEqual({
      currency: 'PKR', books_minor: 93000, bank_minor: 150000, open_lines: 2, open_minor: 50000,
      unseen: [{ id: cheque.id, kind: 'expense', date: '2026-12-02', label: 'Cheque', effect_minor: -7000 }],
    });
    expect((await check(me, b, { account_id: bank, date: '2026-12-03', balance_minor: 150000, waiting: [cheque.id] })).body.code).toBe('balance_differs');
    const lines = await open(me, b);
    await settle(me, b, { id: lines[1].id, category_id: b.food }, { id: lines[0].id, category_id: b.salary });
    const saved = await check(me, b, { account_id: bank, date: '2026-12-03', balance_minor: 150000, waiting: [cheque.id] });
    expect([saved.status, saved.body]).toEqual([201, expect.objectContaining({ account_id: bank, balance_minor: 150000, waiting: 1, difference_minor: 0 })]);
    // The cheque still waits the next time. What was checked isn't asked about again.
    await me.ok('POST', `${b.at}/transactions`, spend(b, bank, '2026-12-03', 100, { payee: 'Later found' }));
    expect((await compare(me, b, bank, '2026-12-31')).unseen.map((x: any) => x.label)).toEqual(['Cheque']);
    expect((await me.ok('GET', `${b.at}/bank-checks`)).data).toEqual([expect.objectContaining({ id: saved.body.id, difference_minor: -100 })]);
    const again = await check(me, b, { account_id: bank, date: '2026-12-03', balance_minor: 142900, waiting: [] });
    expect((await me.ok('GET', `${b.at}/bank-checks`)).data).toEqual([again.body]);
  });

  test('a debt, other people’s transactions, and an account without statements', async () => {
    const { me, b, bank } = await setUp();
    const card = await b.add('liability', 'credit_card', 'Card');
    const spent = await me.ok('POST', `${b.at}/transactions`, spend(b, card, '2026-12-02', 7000));
    expect(await compare(me, b, card, '2026-12-03')).toMatchObject({ books_minor: 7000, bank_minor: null, open_lines: 0, open_minor: 0, unseen: [] });
    expect((await check(me, b, { account_id: card, date: '2026-12-03', balance_minor: 0, waiting: [spent.id] })).body.balance_minor).toBe(0);
    expect((await check(me, b, { account_id: bank, date: '2026-12-03', balance_minor: 0, waiting: [spent.id] })).status).toBe(422);
    expect((await check(me, b, { account_id: b.food, date: '2026-12-03', balance_minor: 0, waiting: [] })).status).toBe(422);
  });
});

test('every operation about banks was exercised', () => {
  expect(operations.filter(isBank).map((o) => o.id).filter((id) => !exercised.has(id))).toEqual([]);
});
