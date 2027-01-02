// Fills a local server with the two sets of books that the course shows: a family, and a small business.
import { writeFile } from 'node:fs/promises';

const SERVER = process.env.SERVER ?? 'http://localhost:8787';
const ORIGIN = process.env.WEB ?? 'http://localhost:5173';

export async function person(name, email) {
  const r = await fetch(`${SERVER}/auth/sign-up/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ name, email, password: 'password1' }) });
  if (!r.ok) throw new Error(`Sign up: ${r.status} ${await r.text()}`);
  const token = r.headers.get('set-auth-token') ?? (await r.json()).token;
  return async (method, path, body) => {
    const answer = await fetch(`${SERVER}/v1${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(method === 'POST' && { 'idempotency-key': crypto.randomUUID() }) },
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text}`);
    return text && JSON.parse(text);
  };
}

if (process.argv[1]?.endsWith('seed.mjs')) {
const id = Date.now();
const email = `sara.${id}@example.com`;
const call = await person('Sara Khan', email);

// ---------------------------------------------------------------- a family in Pakistan
await call('POST', '/plan/trial', { plan: 'business' });
const home = await call('POST', '/entities', { kind: 'personal', name: 'Our home', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' });
{
  const at = `/entities/${home.id}`;
  const all = (await call('GET', `${at}/accounts`)).data;
  const cat = (name) => (all.find((a) => a.name === name) ?? (() => { throw new Error(`${name}? ${all.map((a) => a.name)}`); })()).id;
  const cash = all.find((a) => a.subtype === 'cash').id;
  const add = async (type, subtype, name) => (await call('POST', `${at}/accounts`, { type, subtype, name, currency: 'PKR' })).id;
  const bank = await add('asset', 'bank', 'Main bank');
  const savings = await add('asset', 'bank', 'Savings');
  const card = await add('liability', 'credit_card', 'Visa card');
  for (const [account, amount] of [[cash, 1_500_000], [bank, 24_000_000], [savings, 60_000_000], [card, 1_850_000]]) await call('POST', `${at}/accounts/${account}/balance`, { date: '2026-09-30', balance_minor: amount });
  const tx = (kind, date, account_id, category, amount, payee, more) => call('POST', `${at}/transactions`, { kind, date, account_id, splits: [{ category_id: cat(category), amount_minor: amount * 100 }], payee, ...more });
  for (const [month, k] of [['2026-10', 0], ['2026-11', 1], ['2026-12', 2]]) {
    await tx('income', `${month}-01`, bank, 'Salary', 245_000, 'Crescent Textiles');
    await tx('expense', `${month}-02`, bank, 'Rent', 65_000, 'Landlord');
    await tx('expense', `${month}-04`, card, 'Groceries', 18_400 + k * 950, 'Imtiaz');
    await tx('expense', `${month}-06`, bank, 'Utilities', 14_320 - k * 2_100, 'K-Electric');
    await tx('expense', `${month}-08`, cash, 'Fuel', 6_500 + k * 250, 'Shell');
    await tx('expense', `${month}-11`, card, 'Eating Out', 4_850 - k * 300, 'Kolachi');
    await tx('expense', `${month}-13`, cash, 'Groceries', 7_250 + k * 410, 'Vegetable market');
    await tx('expense', `${month}-16`, bank, 'Education', 22_000, 'City School');
    await call('POST', `${at}/transfers`, { date: `${month}-03`, from_account_id: bank, to_account_id: cash, amount_minor: 3_000_000 });
    await call('POST', `${at}/transfers`, { date: `${month}-05`, from_account_id: bank, to_account_id: savings, amount_minor: 2_500_000 });
    if (k) await call('POST', `${at}/transfers`, { date: `${month}-15`, from_account_id: bank, to_account_id: card, amount_minor: 2_200_000 });
  }
  await tx('expense', '2026-12-18', cash, 'Health', 3_200, 'Dvago Pharmacy', { notes: 'Winter flu' });
  await tx('expense', '2026-12-17', bank, 'Clothes', 6_500, 'Tailor', { notes: 'Cheque 000123' });
  await tx('expense', '2026-12-19', card, 'Clothes', 9_800, 'Khaadi');
  await call('PUT', `${at}/budgets`, { month: '2026-12', account_id: null, amount_minor: 17_000_000 });
  for (const [name, amount] of [['Groceries', 30_000], ['Eating Out', 4_000], ['Fuel', 9_000], ['Education', 25_000]]) await call('PUT', `${at}/budgets`, { month: '2026-12', account_id: cat(name), amount_minor: amount * 100 });
  const repeat = (start_date, auto_post, kind, category, amount, payee, account_id = bank) => call('POST', `${at}/recurring`, { frequency: 'monthly', interval: 1, start_date, auto_post, transaction: { kind, account_id, splits: [{ category_id: cat(category), amount_minor: amount * 100 }], payee } });
  await repeat('2026-12-20', false, 'expense', 'Utilities', 4_999, 'StormFiber');
  await repeat('2027-01-02', true, 'expense', 'Rent', 65_000, 'Landlord');
  await repeat('2027-01-02', true, 'income', 'Salary', 245_000, 'Crescent Textiles');
  await call('PATCH', `${at}/accounts/${cat('Education')}`, { deductible: true }).catch((e) => console.log(e.message));
}

// ---------------------------------------------------------------- a business in Australia
const shop = await call('POST', '/entities', { kind: 'business', name: 'Harbour Coffee', country: 'AU', base_currency: 'AUD', timezone: 'Australia/Sydney' });
{
  const at = `/entities/${shop.id}`;
  await call('PATCH', at, { tax_registered: true, tax_number: '51 824 753 556', invoice_details: '1 King Street, Sydney NSW 2000\nhello@harbour.example\nBSB 000-000, account 12345678' });
  const all = (await call('GET', `${at}/accounts`)).data;
  const sales = all.find((a) => a.name === 'Sales').id, goods = all.find((a) => a.name === 'Cost of Goods Sold').id, cash = all.find((a) => a.subtype === 'cash').id;
  const bank = (await call('POST', `${at}/accounts`, { type: 'asset', subtype: 'bank', name: 'Business bank', currency: 'AUD' })).id;
  await call('POST', `${at}/accounts/${bank}/balance`, { date: '2026-09-30', balance_minor: 1_240_000 });
  await call('POST', `${at}/accounts/${cash}/balance`, { date: '2026-09-30', balance_minor: 35_000 });
  const gst = await call('POST', `${at}/tax-rates`, { name: 'GST', rate_ppm: 100_000, treatment: 'taxable' });
  const contact = (body) => call('POST', `${at}/contacts`, body);
  const cafe = await contact({ name: 'Corner Cafe', email: 'hello@corner.example', address: '22 Hill Road\nMelbourne VIC 3000', is_customer: true, payment_terms_days: 14 }).catch(() => contact({ name: 'Corner Cafe', email: 'hello@corner.example', address: '22 Hill Road\nMelbourne VIC 3000', is_customer: true }));
  const hotel = await contact({ name: 'Bayview Hotel', email: 'accounts@bayview.example', is_customer: true });
  const mill = await contact({ name: 'Mill & Co', email: 'orders@mill.example', is_vendor: true });
  const doc = async (type, c, account, date, due, lines, issue = true) => {
    const d = await call('POST', `${at}/documents`, { type, contact_id: c.id, issue_date: date, ...(due && { due_date: due }), lines: lines.map(([description, quantity, unit_price]) => ({ description, quantity, unit_price, account_id: account, tax_rate_id: gst.id })) });
    return issue ? call('POST', `${at}/documents/${d.id}/issue`, { revision: d.revision }) : d;
  };
  const pay = (d, date, amount) => call('POST', `${at}/payments`, { date, account_id: bank, documents: [{ document_id: d.id, amount_minor: amount ?? d.total_minor }] });
  await pay(await doc('invoice', hotel, sales, '2026-10-06', '2026-10-20', [['House blend, 1 kg bags', '40', '28.50']]), '2026-10-19');
  await pay(await doc('bill', mill, goods, '2026-10-08', '2026-11-07', [['Green beans, 60 kg', '1', '620']]), '2026-10-30');
  await pay(await doc('invoice', cafe, sales, '2026-11-04', '2026-11-18', [['House blend, 1 kg bags', '24', '28.50'], ['Delivery', '1', '15']]), '2026-11-17');
  await doc('invoice', hotel, sales, '2026-11-25', '2026-12-09', [['Espresso machine service', '2.5', '120']]);
  await doc('bill', mill, goods, '2026-12-02', '2027-01-15', [['Green beans, 60 kg', '1', '655']]);
  await doc('invoice', cafe, sales, '2026-12-10', '2027-01-09', [['House blend, 1 kg bags', '12', '28.50'], ['Delivery', '1', '15']]);
  await doc('estimate', cafe, sales, '2026-12-15', '2027-01-31', [['Coffee cart hire for a wedding, one day', '1', '480'], ['Barista, per hour', '6', '45']], false);
}
// The pictures show books that are in use for a while.
for (const books of [home, shop]) await call('POST', `/entities/${books.id}/setup/close`);
await writeFile(new URL('./.demo.json', import.meta.url), JSON.stringify({ email, home: home.id, shop: shop.id }));
console.log(email);
}
