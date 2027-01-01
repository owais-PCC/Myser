// Does every exercise of the course on a local server, and compares with the answers printed in the lessons.
import { readFile } from 'node:fs/promises';
import { person } from './seed.mjs';

const today = new Date().toISOString().slice(0, 10);
let wrong = 0;
const is = (what, got, want) => { const ok = got === want * 100; if (!ok) wrong++; console.log(ok ? 'ok  ' : 'WRONG', what, got / 100, ok ? '' : `expected ${want}`); };
const call = await person('Practice', `practice.${Date.now()}@example.com`);
const books = async (kind, name) => { const e = await call('POST', '/entities', { kind, name, country: 'PK', base_currency: 'PKR', timezone: 'UTC' }); const at = `/entities/${e.id}`; return { at, list: async () => (await call('GET', `${at}/accounts`)).data }; };
const balance = async (b, name) => (await b.list()).find((a) => a.name === name).balance_minor;
const id = async (b, name) => (await b.list()).find((a) => a.name === name).id;
const net = async (b) => (await call('GET', `${b.at}/summary?from=${today.slice(0, 8)}01&to=${today}`)).net_worth_minor;

// Everyday money
const home = await books('personal', 'Practice home');
const cash = await id(home, 'Cash');
await call('POST', `${home.at}/accounts/${cash}/balance`, { date: today, balance_minor: 500_000 });
const bank = (await call('POST', `${home.at}/accounts`, { type: 'asset', subtype: 'bank', name: 'Practice bank', currency: 'PKR' })).id;
await call('POST', `${home.at}/accounts/${bank}/balance`, { date: today, balance_minor: 10_000_000 });
is('3 net worth', await net(home), 105_000);
const tx = async (kind, account_id, splits, payee) => call('POST', `${home.at}/transactions`, { kind, date: today, account_id, payee, splits: await Promise.all(splits.map(async ([c, a]) => ({ category_id: await id(home, c), amount_minor: a * 100 }))) });
const food = await tx('expense', cash, [['Groceries', 1_200]], 'Green Grocer');
const split = await tx('expense', bank, [['Groceries', 1_500], ['Health', 500]], 'City Mart');
is('4 cash', await balance(home, 'Cash'), 3_800); is('4 bank', await balance(home, 'Practice bank'), 98_000); is('4 net worth', await net(home), 101_800);
await tx('income', bank, [['Salary', 50_000]], 'Practice Company');
await call('POST', `${home.at}/transfers`, { date: today, from_account_id: bank, to_account_id: cash, amount_minor: 1_000_000 });
is('5 cash', await balance(home, 'Cash'), 13_800); is('5 bank', await balance(home, 'Practice bank'), 138_000); is('5 net worth', await net(home), 151_800);
await call('DELETE', `${home.at}/transactions/${split.id}`);
await call('DELETE', `${home.at}/transactions/${food.id}`); await tx('expense', cash, [['Groceries', 1_250]], 'Green Grocer');
is('6 cash', await balance(home, 'Cash'), 13_750); is('6 bank', await balance(home, 'Practice bank'), 140_000); is('6 net worth', await net(home), 153_750);
await tx('expense', bank, [['Utilities', 1_000]], 'Internet');
is('7 bank', await balance(home, 'Practice bank'), 139_000); is('7 net worth', await net(home), 152_750);
await call('PUT', `${home.at}/budgets`, { month: today.slice(0, 7), account_id: null, amount_minor: 500_000 });
const b = await call('GET', `${home.at}/budgets?month=${today.slice(0, 7)}`); is('8 left', b.overall.budget_minor - b.overall.spent_minor, 2_750);

// Bank statement
const st = (await call('POST', `${home.at}/accounts`, { type: 'asset', subtype: 'bank', name: 'Statement bank', currency: 'PKR' })).id;
await call('POST', `${home.at}/accounts/${st}/balance`, { date: '2026-11-30', balance_minor: 2_000_000 });
const content = (await readFile(new URL('./files/practice-statement.csv', import.meta.url))).toString('base64');
await call('POST', `${home.at}/bank-imports`, { account_id: st, file_name: 'practice-statement.csv', content });
const lines = (await call('GET', `${home.at}/bank-lines?account_id=${st}&limit=50`)).data; is('9 lines', lines.length * 100, 6);
const kind = { SALARY: 'Salary', GROCER: 'Groceries', ELECTRIC: 'Utilities', CINEMA: 'Entertainment', SMS: 'Other' };
await call('POST', `${home.at}/bank-lines/settle`, { lines: await Promise.all(lines.map(async (l) => ({ id: l.id, category_id: await id(home, kind[Object.keys(kind).find((k) => l.description.toUpperCase().includes(k))]) }))) });
is('10 statement bank', await balance(home, 'Statement bank'), 58_520);
const compared = await call('GET', `${home.at}/bank-checks/compare?account_id=${st}&date=2026-12-28`); is('10 books', compared.books_minor, 58_520); is('10 bank', compared.bank_minor, 58_520);
await call('POST', `${home.at}/bank-checks`, { account_id: st, date: '2026-12-28', balance_minor: 5_852_000, waiting: [] });

// Business
const shop = await books('business', 'Practice shop');
await call('PATCH', shop.at, { tax_registered: true });
const sales = await id(shop, 'Sales'), office = await id(shop, 'Office Supplies'), till = await id(shop, 'Cash');
const rate = await call('POST', `${shop.at}/tax-rates`, { name: 'Sales tax', rate_ppm: 100_000, treatment: 'taxable' });
const c = await call('POST', `${shop.at}/contacts`, { name: 'First Customer', is_customer: true }), v = await call('POST', `${shop.at}/contacts`, { name: 'Paper Store', is_vendor: true });
const doc = async (type, contact, account_id, quantity, unit_price) => { const d = await call('POST', `${shop.at}/documents`, { type, contact_id: contact.id, issue_date: today, ...(type === 'invoice' || type === 'bill' ? { due_date: today } : {}), lines: [{ description: 'x', quantity, unit_price, account_id, tax_rate_id: rate.id }] }); return call('POST', `${shop.at}/documents/${d.id}/issue`, { revision: d.revision }); };
const due = async (d) => (await call('GET', `${shop.at}/documents/${d.id}`)).due_minor;
const inv = await doc('invoice', c, sales, '2', '100'); is('invoice total', inv.total_minor, 220);
await call('POST', `${shop.at}/payments`, { date: today, account_id: till, documents: [{ document_id: inv.id, amount_minor: 12_000 }] }); is('invoice due', await due(inv), 100);
const bill = await doc('bill', v, office, '1', '50'); is('bill total', bill.total_minor, 55);
await call('POST', `${shop.at}/payments`, { date: today, account_id: till, documents: [{ document_id: bill.id, amount_minor: 5_500 }] });
const credit = await doc('credit_note', c, sales, '1', '50'); is('credit total', credit.total_minor, 55);
const profit = async () => (await call('GET', `${shop.at}/summary?from=${today.slice(0, 8)}01&to=${today}`)); const o = await profit();
is('profit', o.saved_minor, 100); is('till', await balance(shop, 'Cash'), 65);
const tax = await call('GET', `${shop.at}/reports/tax?from=${today.slice(0, 8)}01&to=${today}`); is('tax charged', tax.sales.tax_minor, 15); is('tax paid', tax.purchases.tax_minor, 5); is('tax to pay', tax.to_pay_minor, 10);
console.log(wrong ? `${wrong} wrong` : 'All answers are right');
process.exitCode = wrong ? 1 : 0;
