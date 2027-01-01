import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { lineAmounts } from '../src/ledger/amounts.ts';
import examples from './line-amounts.json';
import { exercised, isBusiness, operations, start, type Person, type World } from './harness.ts';

let w: World;
let me: Person;
beforeAll(async () => { w = await start(); me = await w.signUp(); });
afterAll(() => w.stop());

type Json = any;
const REVISION = { revision: 1 };

/** A business with a customer, a vendor and tax. */
async function shop() {
  const entity = await me.ok('POST', '/entities', { kind: 'business', name: 'Shop', country: 'AU', base_currency: 'AUD', timezone: 'Australia/Sydney' });
  const at = `/entities/${entity.id}`;
  await me.ok('PATCH', at, { tax_registered: true, tax_number: '51 824 753 556', invoice_details: '1 King St\nBSB 000-000' });
  const accounts = async (): Promise<Json[]> => (await me.ok('GET', `${at}/accounts?include_archived=true`)).data;
  const first = await accounts();
  const id = (name: string): string => first.find((a) => a.name === name)!.id;
  const contact = async (name: string) => (await me.ok('POST', `${at}/contacts`, { name })).id as string;
  const rate = async (name: string, rate_ppm: number, treatment: string) => (await me.ok('POST', `${at}/tax-rates`, { name, rate_ppm, treatment })).id as string;
  const [customer, vendor, gst, free] = [await contact('Cafe'), await contact('Mill'), await rate('GST', 100_000, 'taxable'), await rate('Free', 0, 'zero_rated')];
  const doc = (type: 'invoice' | 'bill', more: Json = {}): Json => ({
    type, contact_id: type === 'invoice' ? customer : vendor, issue_date: '2026-10-01', due_date: '2026-10-15',
    lines: [{ description: 'Coffee', quantity: '1', unit_price: '100', account_id: id(type === 'invoice' ? 'Sales' : 'Rent'), tax_rate_id: gst }], ...more,
  });
  const issue = async (body: Json): Promise<Json> => {
    const d = await me.ok('POST', `${at}/documents`, body);
    return me.ok('POST', `${at}/documents/${d.id}/issue`, { revision: d.revision });
  };
  const pay = (documents: [string, number][], more: Json = {}) =>
    me.call('POST', `${at}/payments`, { body: { date: '2026-10-10', account_id: id('Cash'), documents: documents.map(([document_id, amount_minor]) => ({ document_id, amount_minor })), ...more } });
  const get = (docId: string) => me.ok('GET', `${at}/documents/${docId}`);
  const balance = async (name: string) => (await accounts()).find((a) => a.name === name)?.balance_minor;
  return { at, entity, id, customer, vendor, gst, free, doc, issue, pay, get, balance, contact };
}

describe('line amounts', () => {
  // The phone app reads the same examples, because it calculates them itself while someone types (ADR-027).
  test.each(examples as [string, string, number, boolean, string, number, number][])('%s × %s, tax %i, inclusive %s, %s', (quantity, unit_price, rate, inclusive, currency, net, tax) => {
    expect(lineAmounts({ quantity, unit_price }, currency, rate, inclusive)).toEqual({ net, tax });
  });
});

describe('invoices', () => {
  test('a draft leaves the ledger alone, issuing posts it, paying settles it', async () => {
    const s = await shop();
    const draft = await me.ok('POST', `${s.at}/documents`, s.doc('invoice'));
    expect(draft).toMatchObject({ state: 'draft', number: null, subtotal_minor: 10000, tax_minor: 1000, total_minor: 11000, due_minor: 0 });
    expect(await s.balance('Sales')).toBe(0);

    const key = crypto.randomUUID();
    const issued = await me.ok('POST', `${s.at}/documents/${draft.id}/issue`, REVISION, { key });
    expect(issued).toMatchObject({ state: 'overdue', number: 'INV-0001', due_minor: 11000 });
    expect(await me.ok('POST', `${s.at}/documents/${draft.id}/issue`, REVISION, { key })).toEqual(issued); // a retry
    const entry = await me.ok('GET', `${s.at}/journal-entries/${issued.entry_id}`);
    expect(entry.kind).toBe('invoice');
    expect(entry.lines.map((l: Json) => l.amount_minor)).toEqual([11000, -10000, -1000]);
    expect([await s.balance('Accounts receivable'), await s.balance('GST'), await s.balance('Sales')]).toEqual([11000, 1000, 10000]);

    const part = await s.pay([[draft.id, 4000]]);
    expect(part.body).toMatchObject({ kind: 'payment', direction: 'in', total_minor: 4000, payee: 'Cafe', splits: [], documents: [{ document_id: draft.id, type: 'invoice', number: 'INV-0001', amount_minor: 4000 }] });
    expect(await s.get(draft.id)).toMatchObject({ state: 'overdue', paid_minor: 4000, due_minor: 7000 });
    const over = await s.pay([[draft.id, 7001]]);
    expect([over.status, over.body.errors[0].path]).toEqual([422, 'documents.0.amount_minor']);
    await s.pay([[draft.id, 7000]]);
    expect(await s.get(draft.id)).toMatchObject({ state: 'paid', due_minor: 0 });
    expect([await s.balance('Accounts receivable'), await s.balance('Cash')]).toEqual([0, 11000]);

    const list = (await me.ok('GET', `${s.at}/transactions?account_id=${s.id('Cash')}`)).data;
    expect(list.map((t: Json) => t.total_minor).sort()).toEqual([4000, 7000]);
    await me.ok('DELETE', `${s.at}/transactions/${part.body.id}`);
    expect(await s.get(draft.id)).toMatchObject({ state: 'overdue', due_minor: 4000 });
    expect(await s.balance('Accounts receivable')).toBe(4000);
  });

  test('numbers count on from the last one issued and are never used twice', async () => {
    const s = await shop();
    expect((await s.issue(s.doc('invoice', { number: '2027-099' }))).number).toBe('2027-099');
    expect((await s.issue(s.doc('invoice'))).number).toBe('2027-100');
    await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { number: '2027-101' })); // held by a draft
    const next = await s.issue(s.doc('invoice'));
    expect(next.number).toBe('2027-102');
    await me.ok('POST', `${s.at}/documents/${next.id}/void`);
    expect((await me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { number: '2027-102' }) })).body.code).toBe('number_taken');
    // Bills carry the vendor's number, or none.
    await s.issue(s.doc('bill'));
    await s.issue(s.doc('bill'));
    await s.issue(s.doc('bill', { number: 'A1' }));
    expect((await me.call('POST', `${s.at}/documents`, { body: s.doc('bill', { number: 'A1' }) })).body.code).toBe('number_taken');
    await s.issue(s.doc('bill', { number: 'A1', contact_id: s.customer }));
  });

  test('a draft can be changed and deleted, but only from its latest version', async () => {
    const s = await shop();
    const d = await me.ok('POST', `${s.at}/documents`, s.doc('invoice'));
    const changed = await me.ok('PUT', `${s.at}/documents/${d.id}`, { ...s.doc('invoice', { tax_inclusive: true }), revision: 1 });
    expect(changed).toMatchObject({ revision: 2, total_minor: 10000, tax_minor: 909, subtotal_minor: 9091 });
    expect((await me.call('PUT', `${s.at}/documents/${d.id}`, { body: { ...s.doc('invoice'), revision: 1 } })).body.code).toBe('changed_meanwhile');
    expect((await me.call('POST', `${s.at}/documents/${d.id}/issue`, { body: REVISION })).body.code).toBe('changed_meanwhile');
    await me.ok('DELETE', `${s.at}/documents/${d.id}`);
    expect((await me.call('GET', `${s.at}/documents/${d.id}`)).status).toBe(404);
  });

  test('once issued it can only be voided, after its payments are deleted', async () => {
    const s = await shop();
    const d = await s.issue(s.doc('invoice'));
    expect((await me.call('PUT', `${s.at}/documents/${d.id}`, { body: { ...s.doc('invoice'), revision: d.revision } })).body.code).toBe('wrong_kind');
    expect((await me.call('DELETE', `${s.at}/documents/${d.id}`)).body.code).toBe('wrong_kind');
    const payment = (await s.pay([[d.id, 100]])).body;
    expect((await me.call('POST', `${s.at}/documents/${d.id}/void`)).body.code).toBe('has_payments');
    await me.ok('DELETE', `${s.at}/transactions/${payment.id}`);
    expect(await me.ok('POST', `${s.at}/documents/${d.id}/void`)).toMatchObject({ state: 'void', number: 'INV-0001' });
    await me.ok('POST', `${s.at}/documents/${d.id}/void`);
    expect([await s.balance('Accounts receivable'), await s.balance('Sales'), await s.balance('GST'), await s.balance('Cash')]).toEqual([0, 0, 0, 0]);
    expect((await s.pay([[d.id, 100]])).status).toBe(422);
    // It stays in the list as void, and the ledger keeps its entry next to one that is its exact opposite.
    const list = async (state: string) => (await me.ok('GET', `${s.at}/documents?type=invoice${state}`)).data.map((x: any) => x.id);
    expect([await list(''), await list('&state=void')]).toEqual([[d.id], [d.id]]);
    const journal = (await me.ok('GET', `${s.at}/journal-entries`)).data;
    const entry = journal.find((e: any) => e.id === d.entry_id);
    const opposite = journal.find((e: any) => e.reverses_id === d.entry_id);
    expect(entry.reversed_by_id).toBe(opposite.id);
    const amounts = (e: any, sign: number) => e.lines.map((l: any) => [l.account_id, sign * l.amount_minor]);
    expect(amounts(opposite, -1)).toEqual(amounts(entry, 1));
  });

  test('lines share accounts, rates and discounts correctly', async () => {
    const s = await shop();
    const line = (unit_price: string, tax_rate_id: string | null, account = 'Sales') => ({ description: 'x', unit_price, account_id: s.id(account), tax_rate_id });
    const d = await s.issue(s.doc('invoice', { lines: [line('100', s.gst), line('-10', s.gst), line('50', s.free), line('5', null, 'Services'), line('0', s.gst)] }));
    expect(d).toMatchObject({ subtotal_minor: 14500, tax_minor: 900, total_minor: 15400 });
    const entry = await me.ok('GET', `${s.at}/journal-entries/${d.entry_id}`);
    expect(entry.lines.map((l: Json) => l.amount_minor)).toEqual([15400, -9000, -5000, -500, -900]);
    const zero = await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { lines: [line('10', null), line('-10', null)] }));
    expect((await me.call('POST', `${s.at}/documents/${zero.id}/issue`, { body: REVISION })).status).toBe(422);
  });

  test('wrong references are refused with their place in the request', async () => {
    const s = await shop();
    const other = await shop();
    const bad = async (body: Json) => (await me.call('POST', `${s.at}/documents`, { body })).body.errors?.[0].path;
    const line = s.doc('invoice').lines[0];
    expect(await bad(s.doc('invoice', { contact_id: other.customer }))).toBe('contact_id');
    expect(await bad(s.doc('invoice', { due_date: '2026-09-30' }))).toBe('due_date');
    expect(await bad(s.doc('invoice', { lines: [line, { ...line, account_id: s.id('Rent') }] }))).toBe('lines.1.account_id');
    expect(await bad(s.doc('invoice', { lines: [{ ...line, tax_rate_id: other.gst }] }))).toBe('lines.0.tax_rate_id');
    expect(await bad(s.doc('invoice', { lines: [{ ...line, quantity: '999999999', unit_price: '999999999999' }] }))).toBe('lines.0.unit_price');
    expect(await bad(s.doc('bill', { lines: [{ ...line, account_id: s.id('Cash') }] }))).toBe('lines.0.account_id');
    expect((await me.call('GET', `${other.at}/documents/${(await s.issue(s.doc('invoice'))).id}`)).status).toBe(404);
    await me.ok('PATCH', s.at, { tax_registered: false });
    expect(await bad(s.doc('invoice'))).toBe('lines.0.tax_rate_id');
  });

  test('the lock date also covers invoices and payments', async () => {
    const s = await shop();
    const [d, unissued] = [await s.issue(s.doc('invoice')), await me.ok('POST', `${s.at}/documents`, s.doc('invoice'))];
    await me.ok('PATCH', s.at, { locked_through: '2026-10-31' });
    expect((await me.call('POST', `${s.at}/documents/${d.id}/void`)).body.code).toBe('period_locked');
    expect((await me.call('POST', `${s.at}/documents/${unissued.id}/issue`, { body: REVISION })).body.code).toBe('period_locked');
    expect((await s.pay([[d.id, 100]])).body.code).toBe('period_locked');
  });

  test('lists filter, search and page', async () => {
    const s = await shop();
    const ids: string[] = [];
    for (const day of ['01', '02', '02']) ids.push((await s.issue(s.doc('invoice', { issue_date: `2026-10-${day}`, due_date: '2099-01-01' }))).id);
    await s.pay([[ids[0]!, 11000]]);
    await me.ok('POST', `${s.at}/documents`, s.doc('invoice'));
    const get = async (q: string) => me.ok('GET', `${s.at}/documents?type=invoice${q}`);
    const count = async (q: string) => (await get(q)).data.length;
    expect([await count(''), await count('&state=unpaid'), await count('&state=overdue'), await count('&state=paid'), await count('&state=draft'), await count('&state=void')]).toEqual([4, 2, 0, 1, 1, 0]);
    expect([await count('&q=caf'), await count('&q=0002'), await count('&q=%25'), await count(`&contact_id=${s.vendor}`)]).toEqual([4, 1, 0, 0]);
    const seen: string[] = [];
    let cursor = '';
    do {
      const page = await get(`&limit=1${cursor && `&cursor=${cursor}`}`);
      seen.push(...page.data.map((d: Json) => d.id));
      cursor = page.next_cursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(4);
    expect(seen).toHaveLength(4);
  });
});

describe('estimates', () => {
  const offer = (s: Json, more: Json = {}) => s.doc('invoice', { type: 'estimate', due_date: '2099-01-01', ...more });
  const list = async (s: Json, state: string) => (await me.ok('GET', `${s.at}/documents?type=estimate&state=${state}`)).data.map((d: Json) => d.number);

  test('an estimate is accepted and becomes an invoice, without touching the ledger', async () => {
    const s = await shop();
    const key = crypto.randomUUID();
    const estimate = await me.ok('POST', `${s.at}/documents`, offer(s), { key });
    expect(estimate).toMatchObject({ type: 'estimate', state: 'open', number: 'EST-0001', due_date: '2099-01-01', subtotal_minor: 10000, tax_minor: 1000, total_minor: 11000, due_minor: 0, entry_id: null });
    expect(await me.ok('POST', `${s.at}/documents`, offer(s), { key })).toEqual(estimate); // a retry
    expect((await me.ok('PUT', `${s.at}/documents/${estimate.id}/answer`, { answer: 'accepted' })).state).toBe('accepted');

    const changed = await me.ok('PUT', `${s.at}/documents/${estimate.id}`, { ...offer(s, { lines: [{ ...s.doc('invoice').lines[0], quantity: '2' }] }), revision: 2 });
    expect(changed).toMatchObject({ state: 'open', number: 'EST-0001', total_minor: 22000, revision: 3 }); // the customer accepted something else
    expect((await me.call('PUT', `${s.at}/documents/${estimate.id}`, { body: { ...offer(s), revision: 2 } })).body.code).toBe('changed_meanwhile');
    expect([await s.balance('Accounts receivable'), await s.balance('Sales')]).toEqual([undefined, 0]);

    const invoice = await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { estimate_id: estimate.id }));
    expect(invoice).toMatchObject({ state: 'draft', estimate_id: estimate.id, estimate_number: 'EST-0001' });
    expect(await s.get(estimate.id)).toMatchObject({ state: 'invoiced', invoice_id: invoice.id, invoice_number: null });
    const code = async (r: Promise<Json>) => (await r).body.code;
    expect(await code(me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { estimate_id: estimate.id }) }))).toBe('already_handled');
    expect(await code(me.call('PUT', `${s.at}/documents/${estimate.id}`, { body: { ...offer(s), revision: 3 } }))).toBe('wrong_kind');
    expect(await code(me.call('PUT', `${s.at}/documents/${estimate.id}/answer`, { body: { answer: null } }))).toBe('wrong_kind');
    expect(await code(me.call('DELETE', `${s.at}/documents/${estimate.id}`))).toBe('wrong_kind');

    // Changing the draft keeps the link, and voiding the invoice makes room for another.
    const draft = await me.ok('PUT', `${s.at}/documents/${invoice.id}`, { ...s.doc('invoice'), revision: 1 });
    expect(draft.estimate_id).toBe(estimate.id);
    await me.ok('POST', `${s.at}/documents/${invoice.id}/issue`, { revision: 2 });
    expect((await s.get(estimate.id)).invoice_number).toBe('INV-0001');
    await me.ok('POST', `${s.at}/documents/${invoice.id}/void`);
    expect((await s.get(estimate.id)).state).toBe('open');
    expect(await code(me.call('DELETE', `${s.at}/documents/${estimate.id}`))).toBe('wrong_kind');
    const again = [1, 2].map(() => me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { estimate_id: estimate.id }) }));
    expect((await Promise.all(again)).map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('states, numbers and what an estimate refuses', async () => {
    const s = await shop();
    const make = (more: Json = {}) => me.ok('POST', `${s.at}/documents`, offer(s, more));
    const [a, b] = [await make({ number: 'Q-9' }), await make({ due_date: '2026-10-02' })];
    expect([b.number, b.state]).toEqual(['Q-10', 'expired']);
    const c = await make();
    await me.ok('PUT', `${s.at}/documents/${a.id}/answer`, { answer: 'declined' });
    await me.ok('PUT', `${s.at}/documents/${b.id}/answer`, { answer: 'accepted' }); // late, but fine
    expect(await Promise.all(['open', 'accepted', 'declined', 'expired', 'invoiced'].map((state) => list(s, state)))).toEqual([['Q-11'], ['Q-10'], ['Q-9'], [], []]);
    await me.ok('PUT', `${s.at}/documents/${b.id}/answer`, { answer: null });
    expect(await list(s, 'expired')).toEqual(['Q-10']);
    expect((await me.ok('GET', `${s.at}/documents?type=estimate&q=q-1&limit=1`)).next_cursor).not.toBeNull();

    const bad = async (body: Json) => { const r = await me.call('POST', `${s.at}/documents`, { body }); return r.body.errors?.[0].path ?? r.body.code; };
    expect(await bad(offer(s, { number: 'Q-9' }))).toBe('number_taken');
    expect(await bad(offer(s, { estimate_id: a.id }))).toBe('estimate_id');
    expect(await bad(s.doc('bill', { estimate_id: a.id }))).toBe('estimate_id');
    expect(await bad(s.doc('invoice', { estimate_id: crypto.randomUUID() }))).toBe('estimate_id');
    expect(await bad(offer(s, { lines: [{ ...s.doc('invoice').lines[0], unit_price: '0' }] }))).toBe('lines');
    for (const q of ['type=estimate&state=paid', 'type=invoice&state=accepted']) expect((await me.call('GET', `${s.at}/documents?${q}`)).status).toBe(422);
    expect((await me.call('POST', `${s.at}/documents/${c.id}/issue`, { body: REVISION })).status).toBe(404);
    await me.ok('DELETE', `${s.at}/documents/${c.id}`);
    expect((await me.call('GET', `${s.at}/documents/${c.id}`)).status).toBe(404);
    expect((await me.call('PUT', `${s.at}/documents/${c.id}/answer`, { body: { answer: null } })).status).toBe(404);
  });
});

describe('credits', () => {
  const use = (s: Json, credit: string, documents: [string, number][]) =>
    me.call('POST', `${s.at}/documents/${credit}/applications`, { body: { documents: documents.map(([document_id, amount_minor]) => ({ document_id, amount_minor })) } });
  const credit = (s: Json, unit_price: string, more: Json = {}) =>
    s.issue(s.doc('invoice', { type: 'credit_note', due_date: undefined, lines: [{ ...s.doc('invoice').lines[0], unit_price }], ...more }));

  test('a credit note takes back income and tax, and settles invoices', async () => {
    const s = await shop();
    const invoice = await s.issue(s.doc('invoice'));
    const note = await credit(s, '40', { corrects_id: invoice.id, issue_date: '2026-10-05' });
    expect(note).toMatchObject({ type: 'credit_note', number: 'CN-0001', state: 'open', due_date: '2026-10-05', total_minor: 4400, due_minor: 4400, corrects_id: invoice.id, corrects_number: 'INV-0001', credits: [] });
    const entry = await me.ok('GET', `${s.at}/journal-entries/${note.entry_id}`);
    expect([entry.kind, entry.lines.map((l: Json) => l.amount_minor)]).toEqual(['credit_note', [-4400, 4000, 400]]);
    expect([await s.balance('Accounts receivable'), await s.balance('GST'), await s.balance('Sales')]).toEqual([6600, 600, 6000]);

    expect((await use(s, note.id, [[invoice.id, 4401]])).body.errors[0].path).toBe('documents');
    const used = (await use(s, note.id, [[invoice.id, 4000]])).body;
    expect(used).toMatchObject({ state: 'open', due_minor: 400, credits: [{ document_id: invoice.id, type: 'invoice', number: 'INV-0001', amount_minor: 4000 }] });
    expect(await s.get(invoice.id)).toMatchObject({ paid_minor: 4000, due_minor: 7000, payments: [], credits: [{ document_id: note.id, type: 'credit_note', number: 'CN-0001', amount_minor: 4000 }] });
    expect((await use(s, note.id, [[invoice.id, 1]])).body.errors[0].path).toBe('documents.0.document_id');
    expect(await s.balance('Accounts receivable')).toBe(6600);

    const code = async (path: string) => (await me.call('POST', `${s.at}/documents/${path}/void`)).body.code;
    expect([await code(invoice.id), await code(note.id)]).toEqual(['has_payments', 'has_payments']);
    for (let i = 0; i < 2; i++) await me.ok('DELETE', `${s.at}/documents/${note.id}/applications/${invoice.id}`);
    expect((await s.get(invoice.id)).due_minor).toBe(11000);
    expect(await code(invoice.id)).toBe('has_payments'); // the credit note is still about it
    await me.ok('POST', `${s.at}/documents/${note.id}/void`);
    await me.ok('POST', `${s.at}/documents/${invoice.id}/void`);
    expect([await s.balance('Accounts receivable'), await s.balance('GST'), await s.balance('Sales')]).toEqual([0, 0, 0]);
  });

  test('a paid invoice can be credited and the money paid back or used later', async () => {
    const s = await shop();
    const invoice = await s.issue(s.doc('invoice'));
    await s.pay([[invoice.id, 11000]]);
    const note = await credit(s, '100', { corrects_id: invoice.id });
    expect((await use(s, note.id, [[invoice.id, 1]])).body.errors[0].path).toBe('documents.0.amount_minor');
    const refund = (await s.pay([[note.id, 6000]])).body;
    expect(refund).toMatchObject({ direction: 'out', total_minor: 6000, description: 'Refund for credit note CN-0001', documents: [{ type: 'credit_note' }] });
    expect(await s.balance('Cash')).toBe(5000);
    const later = await s.issue(s.doc('invoice', { issue_date: '2026-11-01', due_date: '2026-11-15' }));
    expect((await use(s, note.id, [[later.id, 5001]])).body.errors[0].path).toBe('documents');
    expect((await use(s, note.id, [[later.id, 5000]])).body).toMatchObject({ state: 'paid', due_minor: 0, paid_minor: 11000 });
    expect((await s.pay([[note.id, 1]])).status).toBe(422);
    expect((await s.pay([[later.id, 1], [note.id, 1]])).status).toBe(422);
    const aged = async (date: string) => me.ok('GET', `${s.at}/reports/aged?type=invoice&date=${date}`);
    expect(await aged('2026-10-31')).toMatchObject({ buckets: [0, 0, 0, 0, 0], credit_minor: 5000, total_minor: -5000 }); // before the later invoice
    expect(await aged('2026-11-01')).toMatchObject({ buckets: [6000, 0, 0, 0, 0], credit_minor: 0, total_minor: 6000 });
    const sheet = await me.ok('GET', `${s.at}/reports/balance-sheet?date=2026-10-31`);
    const receivable = (await me.ok('GET', `${s.at}/accounts`)).data.find((r: Json) => r.subtype === 'receivable').id;
    expect(sheet.assets.accounts.find((r: Json) => r.account_id === receivable).balance_minor).toBe(-5000);
    expect((await me.ok('GET', `${s.at}/reports/tax?from=2026-10-01&to=2026-10-31`)).sales).toMatchObject({ net_minor: 0, tax_minor: 0 });
    await me.ok('DELETE', `${s.at}/transactions/${refund.id}`);
    expect((await s.get(note.id)).due_minor).toBe(6000);
  });

  test('a vendor credit lowers what is owed on bills', async () => {
    const s = await shop();
    const bill = await s.issue(s.doc('bill'));
    const back = await s.issue(s.doc('bill', { type: 'vendor_credit', due_date: undefined }));
    expect([back.number, await s.balance('Accounts payable'), await s.balance('Rent')]).toEqual([null, 0, 0]);
    expect((await use(s, back.id, [[bill.id, 11000]])).body.state).toBe('paid');
    expect((await s.get(bill.id)).state).toBe('paid');
    expect((await s.pay([[back.id, 1]])).status).toBe(422);
    const other = await s.issue(s.doc('bill', { type: 'vendor_credit', due_date: undefined }));
    expect((await s.pay([[other.id, 11000]])).body.direction).toBe('in');
  });

  test('wrong uses are refused', async () => {
    const s = await shop();
    const [invoice, bill] = [await s.issue(s.doc('invoice')), await s.issue(s.doc('bill', { contact_id: s.customer }))];
    const stranger = await s.issue(s.doc('invoice', { contact_id: s.vendor }));
    const note = await credit(s, '10');
    const path = async (reply: Promise<Json>) => (await reply).body.errors?.[0].path;
    expect(await path(use(s, note.id, [[bill.id, 1]]))).toBe('documents.0.document_id');
    expect(await path(use(s, note.id, [[stranger.id, 1]]))).toBe('documents.0.document_id');
    expect(await path(use(s, note.id, [[invoice.id, 1], [invoice.id, 1]]))).toBe('documents.1.document_id');
    expect((await use(s, invoice.id, [[note.id, 1]])).body.code).toBe('wrong_kind');
    const draft = (more: Json) => path(me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { type: 'credit_note', ...more }) }));
    expect(await draft({ corrects_id: bill.id })).toBe('corrects_id');
    expect(await draft({ corrects_id: stranger.id })).toBe('corrects_id');
    expect(await draft({ corrects_id: invoice.id, issue_date: '2026-09-30' })).toBe('issue_date');
    expect(await path(me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { corrects_id: invoice.id }) }))).toBe('corrects_id');
    expect(await path(me.call('POST', `${s.at}/documents`, { body: s.doc('invoice', { due_date: undefined }) }))).toBe('due_date');
    expect((await me.ok('GET', `${s.at}/documents?type=credit_note&state=overdue`)).data).toEqual([]);
    expect((await me.ok('GET', `${s.at}/documents?type=credit_note&state=unpaid`)).data).toHaveLength(1);
  });

  test('racing requests and direct writes cannot use a credit twice', async () => {
    const s = await shop();
    const [a, b] = [await s.issue(s.doc('invoice')), await s.issue(s.doc('invoice'))];
    const note = await credit(s, '100');
    const replies = await Promise.all([use(s, note.id, [[a.id, 11000]]), use(s, note.id, [[b.id, 11000]]), s.pay([[note.id, 11000]])]);
    expect(replies.filter((r) => r.status < 300)).toHaveLength(1);
    expect(replies.every((r) => [200, 201, 409, 422].includes(r.status))).toBe(true);
    const other = await credit(s, '10');
    const bill = await s.issue(s.doc('bill', { contact_id: s.customer }));
    const refused = (document: string, amount: number) => expect(w.sql('INSERT INTO allocations (source_entry_id, document_id, entity_id, amount_minor) VALUES (?, ?, ?, ?)', other.entry_id, document, s.entity.id, amount)).rejects.toThrow();
    await refused(bill.id, 1);
    await refused(other.id, 1);
    await s.pay([[other.id, 1000]]);
    const open = [await s.get(a.id), await s.get(b.id)].find((d) => d.due_minor > 0);
    if (open) await refused(open.id, 101);
    await refused(note.id, 1);
    await expect(w.sql("UPDATE documents SET corrects_id = ?, revision = revision + 1 WHERE id = ?", a.id, note.id)).rejects.toThrow();
  });
});

describe('payments', () => {
  test('one can settle several bills of one vendor', async () => {
    const s = await shop();
    const [a, b] = [await s.issue(s.doc('bill')), await s.issue(s.doc('bill'))];
    const paid = await s.pay([[a.id, 11000], [b.id, 5000]]);
    expect(paid.body).toMatchObject({ direction: 'out', total_minor: 16000 });
    expect([(await s.get(a.id)).state, (await s.get(b.id)).due_minor]).toEqual(['paid', 6000]);
    expect([await s.balance('Accounts payable'), await s.balance('GST'), await s.balance('Cash')]).toEqual([6000, -2000, -16000]);
    const other = await s.issue(s.doc('bill', { contact_id: s.customer }));
    expect((await s.pay([[b.id, 1], [other.id, 1]])).body.errors[0].path).toBe('documents.1.document_id');
    expect((await s.pay([[b.id, 1], [b.id, 1]])).body.errors[0].path).toBe('documents.1.document_id');
    expect((await s.pay([[b.id, 1]], { date: '2026-09-30' })).body.errors[0].path).toBe('date');
  });

  test('racing requests cannot pay or issue anything twice', async () => {
    const s = await shop();
    const d = await s.issue(s.doc('invoice'));
    const replies = await Promise.all([1, 2, 3, 4].map(() => s.pay([[d.id, 11000]])));
    expect(replies.filter((r) => r.status === 201)).toHaveLength(1);
    expect(replies.every((r) => [201, 409, 422].includes(r.status))).toBe(true);
    expect(await s.balance('Accounts receivable')).toBe(0);
    const draft = await me.ok('POST', `${s.at}/documents`, s.doc('invoice'));
    const issues = await Promise.all([1, 2, 3].map(() => me.call('POST', `${s.at}/documents/${draft.id}/issue`, { body: REVISION })));
    expect(issues.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await s.balance('Accounts receivable')).toBe(11000);
  });

  test('nothing else can touch receivables and payables', async () => {
    const s = await shop();
    const d = await s.issue(s.doc('invoice'));
    const control = (await me.ok('GET', `${s.at}/accounts`)).data.find((a: Json) => a.subtype === 'receivable').id;
    const code = async (path: string, body: Json) => (await me.call('POST', `${s.at}${path}`, { body })).body.code;
    expect(await code('/transactions', { kind: 'income', date: '2026-10-01', account_id: control, splits: [{ category_id: s.id('Sales'), amount_minor: 1 }] })).toBe('system_account');
    expect(await code('/transfers', { date: '2026-10-01', from_account_id: control, to_account_id: s.id('Cash'), amount_minor: 1 })).toBe('system_account');
    expect(await code('/journal-entries', { date: '2026-10-01', description: 'x', lines: [{ account_id: control, amount_minor: 1 }, { account_id: s.id('Cash'), amount_minor: -1 }] })).toBe('system_account');
    expect(await code(`/accounts/${control}/balance`, { date: '2026-10-01', balance_minor: 1 })).toBe('system_account');
    expect(await code(`/journal-entries/${d.entry_id}/reverse`, {})).toBe('wrong_kind');
    expect(await code(`/transactions/${(await s.pay([[d.id, 1]])).body.id}/replace`, { kind: 'income', date: '2026-10-01', account_id: s.id('Cash'), splits: [{ category_id: s.id('Sales'), amount_minor: 1 }] })).toBe('wrong_kind');
  });

  test('the database refuses what the service would', async () => {
    const s = await shop();
    const d = await s.issue(s.doc('invoice'));
    const other = await s.issue(s.doc('invoice'));
    const payment = (await s.pay([[d.id, 100]])).body.id;
    const refused = (query: string, ...values: unknown[]) => expect(w.sql(query, ...values)).rejects.toThrow();
    await refused('UPDATE documents SET total_minor = 1, subtotal_minor = 1, tax_minor = 0, revision = revision + 1 WHERE id = ?', d.id);
    await refused("UPDATE documents SET status = 'void', revision = revision + 1 WHERE id = ?", d.id);
    await refused("UPDATE documents SET status = 'void', revision = revision + 1 WHERE id = ?", other.id);
    await refused('DELETE FROM document_lines WHERE document_id = ?', d.id);
    await refused('DELETE FROM documents WHERE id = ?', other.id);
    await refused('INSERT INTO allocations (source_entry_id, document_id, entity_id, amount_minor) VALUES (?, ?, ?, 1)', payment, other.id, s.entity.id);
    await refused('UPDATE allocations SET amount_minor = 1 WHERE document_id = ?', d.id);
    const draft = await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { lines: [{ description: 'x', unit_price: '1', account_id: s.id('Sales') }] }));
    await refused("UPDATE documents SET status = 'issued', number = 'X', entry_id = ?, revision = revision + 1 WHERE id = ?", payment, draft.id);
  });
});

test('contacts and tax rates', async () => {
  const s = await shop();
  const list = async () => (await me.ok('GET', `${s.at}/contacts`)).data as Json[];
  await s.issue(s.doc('invoice'));
  await s.issue(s.doc('bill'));
  expect((await list()).map((c) => [c.name, c.is_customer, c.is_vendor, c.receivable_minor, c.payable_minor])).toEqual([['Cafe', true, false, 11000, 0], ['Mill', false, true, 0, 11000]]);
  await me.ok('PATCH', `${s.at}/contacts/${s.customer}`, { email: 'a@example.com', payment_terms_days: 14, archived: true });
  expect((await me.call('POST', `${s.at}/documents`, { body: s.doc('invoice') })).body.errors[0].path).toBe('contact_id');
  const rates = await me.ok('GET', `${s.at}/tax-rates`);
  expect([rates.data.length, rates.suggestions.length]).toEqual([2, 3]);
  await me.ok('PATCH', `${s.at}/tax-rates/${s.gst}`, { archived: true });
  expect((await me.call('POST', `${s.at}/documents`, { body: s.doc('bill') })).body.errors[0].path).toBe('lines.0.tax_rate_id');
  expect((await me.call('POST', `${s.at}/tax-rates`, { body: { name: 'x', rate_ppm: 5, treatment: 'exempt' } })).status).toBe(422);

  const helper = await w.signUp();
  await w.sql("INSERT INTO entity_members (entity_id, user_id, role, created_at, updated_at) VALUES (?, ?, 'viewer', '', '')", s.entity.id, helper.id);
  await helper.ok('GET', `${s.at}/documents?type=bill`);
  expect((await helper.call('POST', `${s.at}/documents`, { body: s.doc('bill') })).status).toBe(403);
  expect((await helper.call('POST', `${s.at}/contacts`, { body: { name: 'x' } })).status).toBe(403);
  await w.sql("UPDATE entity_members SET role = 'bookkeeper' WHERE user_id = ?", helper.id);
  await helper.ok('POST', `${s.at}/contacts`, { name: 'x' });
  expect((await helper.call('POST', `${s.at}/tax-rates`, { body: { name: 'x', rate_ppm: 5, treatment: 'taxable' } })).status).toBe(403);
});

test('reports agree with each other and with the ledger', async () => {
  const s = await shop();
  const report = (name: string, q: string) => me.ok('GET', `${s.at}/reports/${name}?${q}`);
  await me.ok('POST', `${s.at}/accounts/${s.id('Cash')}/balance`, { date: '2026-05-01', balance_minor: 500000 });
  await s.issue(s.doc('invoice', { issue_date: '2026-06-20', due_date: '2026-06-30' })); // the financial year before
  const a = await s.issue(s.doc('invoice'));
  await s.issue(s.doc('invoice', { due_date: '2026-12-31' }));
  await s.issue(s.doc('bill'));
  const gone = await s.issue(s.doc('invoice'));
  await me.ok('POST', `${s.at}/documents/${gone.id}/void`);
  await s.pay([[a.id, 6000]]);
  await s.pay([[a.id, 1000]], { date: '2026-12-01' });

  const sheet = await report('balance-sheet', 'date=2026-11-20');
  expect(sheet.assets.total_minor).toBe(sheet.liabilities.total_minor + sheet.equity.total_minor);
  expect(sheet).toMatchObject({ year_from: '2026-07-01', equity: { earlier_profit_minor: 10000, year_profit_minor: 10000, total_minor: 520000 } });
  const trial = await report('trial-balance', 'date=2026-11-20');
  expect(trial.debit_minor).toBe(trial.credit_minor);
  expect(trial.accounts.find((r: Json) => r.account_id === s.id('Sales')).credit_minor).toBe(20000);
  expect(trial.earlier_profit).toEqual({ debit_minor: 0, credit_minor: 10000 });

  const aged = await report('aged', 'type=invoice&date=2026-11-20');
  expect(aged).toMatchObject({ buckets: [11000, 0, 5000, 0, 11000], total_minor: 27000 });
  const receivable = (await me.ok('GET', `${s.at}/accounts`)).data.find((r: Json) => r.subtype === 'receivable').id;
  expect(sheet.assets.accounts.find((r: Json) => r.account_id === receivable).balance_minor).toBe(aged.total_minor);
  expect((await report('aged', 'type=bill&date=2026-10-15')).buckets).toEqual([11000, 0, 0, 0, 0]);
  expect((await report('aged', 'type=bill&date=2026-10-16')).buckets).toEqual([0, 11000, 0, 0, 0]);

  const tax = await report('tax', 'from=2026-10-01&to=2026-12-31');
  expect(tax).toMatchObject({ sales: { net_minor: 20000, tax_minor: 2000 }, purchases: { net_minor: 10000, tax_minor: 1000 }, to_pay_minor: 1000 });
  expect(tax.sales.rates).toHaveLength(1);
});

test('a business with invoices can be deleted, and its currency is fixed', async () => {
  const s = await shop();
  const d = await me.ok('POST', `${s.at}/documents`, s.doc('invoice'));
  expect((await me.call('PATCH', s.at, { body: { base_currency: 'NZD' } })).body.code).toBe('currency_fixed');
  await me.ok('POST', `${s.at}/documents/${d.id}/issue`, REVISION);
  await s.pay([[d.id, 100]]);
  const note = await s.issue(s.doc('invoice', { type: 'credit_note', corrects_id: d.id }));
  await me.ok('POST', `${s.at}/documents/${note.id}/applications`, { documents: [{ document_id: d.id, amount_minor: 500 }] });
  const estimate = await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { type: 'estimate' }));
  await me.ok('POST', `${s.at}/documents`, s.doc('invoice', { estimate_id: estimate.id }));
  await me.ok('DELETE', s.at);
  await w.settle();
  for (const table of ['estimates', 'estimate_lines', 'documents', 'document_lines', 'allocations', 'contacts', 'journal_entries', 'entities']) {
    expect(await w.sql(`SELECT 1 FROM ${table} WHERE ${table === 'entities' ? 'id' : 'entity_id'} = ?`, s.entity.id)).toEqual([]);
  }
});

test('every business operation in the contract was exercised', () => {
  expect(operations.filter((o) => isBusiness(o) && !exercised.has(o.id)).map((o) => o.id)).toEqual([]);
});
