import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { payeeIn, readAmount, readDate, readStatement, sameness, type Hints, type Statement } from '../src/bank/statement.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string | Uint8Array, hints: Partial<Hints> = {}) => readStatement(typeof text === 'string' ? bytes(text) : text, { currency: 'PKR', country: 'PK', card: false, today: '2027-01-05', ...hints });
const lines = async (text: string | Uint8Array, hints?: Partial<Hints>) => (await read(text, hints)).lines.map((l) => [l.date, l.amount, l.description]);

test('amounts as banks write them', () => {
  const two = (text: string) => readAmount(text, 2);
  for (const [text, value] of Object.entries({
    '1,234.50': 123450, '1.234,50': 123450, '1 234,50': 123450, "1'234.50": 123450, '1,00,000.00': 10000000, '1,00,000': 10000000, '1,234': 123400, '1.234': 123400, '12,5': 1250, '0.50': 50, '.50': 50,
    '-12': -1200, '12.00-': -1200, '(12.00)': -1200, '−12.00': -1200, '+12.00': 1200, 'Rs. 1,500': 150000, 'PKR 1,500.00': 150000, '1,500.00 PKR': 150000, '-$5.25': -525, '$-5.25': -525, 'A$5': 500, '£5.00': 500,
    '55.00 DR': -5500, '55.00CR': 5500, '12.5000': 1250, '0.00': 0, '1.234.567': 123456700,
  })) expect([text, two(text)]).toEqual([text, value]);
  for (const text of ['', 'abc', '12.345.6x', '-', '1-2', 'REF12345', '0.005', '12345678901234567890', '01/02/2026']) expect([text, two(text)]).toEqual([text, null]);
  expect([readAmount('1,500', 0), readAmount('1500.00', 0), readAmount('1500.50', 0), readAmount('1.500', 3)]).toEqual([1500, 1500, null, 1500]);
});

test('dates as banks write them', () => {
  for (const text of ['2026-12-03', '2026/12/03', '20261203', '03/12/2026', '3-12-26', '03.12.2026', '03 Dec 2026', '03-Dec-26', '3 December 2026', 'Dec 3, 2026', 'Thu, 03 Dec 2026', '03/12/2026 14:05', '2026-12-03T10:00:00Z', '03Dec2026', '20261203120000']) {
    expect([text, readDate(text, 'dmy')]).toEqual([text, '2026-12-03']);
  }
  expect(readDate('12/03/2026', 'mdy')).toBe('2026-12-03');
  for (const text of ['31/02/2026', '13/13/2026', '1234.50', '', 'Total', '45678']) expect([text, readDate(text, 'dmy')]).toEqual([text, null]);
});

describe('CSV', () => {
  test('separate columns for money in and out, below the details of the account', async () => {
    const found = await read(`\uFEFFAccount Title,A Person\nAccount No,"PK00 1234"\nPeriod,01-Dec-2026 to 31-Dec-2026\n\nDate,Particulars,Cheque No,Withdrawal,Deposit,Balance\n01-Dec-2026,Opening Balance,,,,"10,000.00"\n02-Dec-2026,"POS PURCHASE, CAREEM",,"1,250.00",,"8,750.00"\n05-Dec-2026,SALARY DEC,,,"150,000.00","158,750.00"\n,Total,,"1,250.00","150,000.00",\n`);
    expect(found.lines).toEqual([
      { date: '2026-12-02', amount: -125000, description: 'POS PURCHASE, CAREEM' }, { date: '2026-12-05', amount: 15000000, description: 'SALARY DEC' },
    ]);
    expect(found.columns).toMatchObject({ date: 0, description: 1, amount: null, money_out: 3, money_in: 4, reversed: false });
    expect(found.names).toEqual(['Date', 'Particulars', 'Cheque No', 'Withdrawal', 'Deposit', 'Balance']);
    expect(found.skipped).toBe(2);
  });

  test('a month in which nothing came in', async () => {
    expect(await lines('Date,Description,Debit,Credit,Balance\n02/12/2026,Shop,10.00,,90.00\n03/12/2026,Shop,20.00,,70.00')).toEqual([['2026-12-02', -1000, 'Shop'], ['2026-12-03', -2000, 'Shop']]);
  });

  test('one signed column, without names', async () => {
    expect(await lines('"15/12/2026","-45.20","WOOLWORTHS 1234 SYDNEY","+954.80"\n"14/12/2026","1000.00","PAY ACME","+1000.00"')).toEqual([
      ['2026-12-15', -4520, 'WOOLWORTHS 1234 SYDNEY'], ['2026-12-14', 100000, 'PAY ACME'],
    ]);
  });

  test('a column that says debit or credit', async () => {
    expect(await lines('Posting Date;Details;Type;Amount\n01.12.2026;Miete;DR;1.200,00\n03.12.2026;Gehalt;CR;3.000,00')).toEqual([['2026-12-01', -120000, 'Miete'], ['2026-12-03', 300000, 'Gehalt']]);
  });

  test('a card that shows spending as positive', async () => {
    const text = 'Transaction Date,Post Date,Description,Category,Amount\n12/14/2026,12/15/2026,UBER TRIP,Travel,23.10\n12/10/2026,12/11/2026,AMAZON,Shopping,9.99\n12/01/2026,12/01/2026,PAYMENT THANK YOU,,-100.00';
    const found = await read(text, { card: true, country: 'US', currency: 'USD' });
    expect(found.lines.map((l) => l.amount)).toEqual([-2310, -999, 10000]);
    expect(found.columns).toMatchObject({ date: 0, description: 2, amount: 4, reversed: true, day_order: 'mdy' });
    expect((await read(text, { country: 'US' })).columns!.reversed).toBe(false);
  });

  test('the order of day and month comes from the file, and only then from the country', async () => {
    const order = async (dates: string[], country: string) => (await read(dates.map((d) => `${d},Shop,-1.00`).join('\n'), { country })).columns!.day_order;
    expect(await order(['12/25/2026', '01/02/2026'], 'PK')).toBe('mdy');
    expect(await order(['25/12/2026', '01/02/2026'], 'US')).toBe('dmy');
    expect(await order(['03/01/2026', '04/01/2026', '11/01/2026', '02/02/2026'], 'US')).toBe('dmy');
    expect(await order(['03/04/2026'], 'US')).toBe('mdy');
    expect(await order(['03/04/2026'], 'PK')).toBe('dmy');
  });

  test('columns someone chose, and columns used before', async () => {
    const text = 'When,Booked,What,Who,Amount\n01/12/2026,02/12/2026,Food,Shop,5.00';
    const columns = { ...(await read(text)).columns!, date: 1, description: 3, reversed: true };
    expect(await lines(text, { columns })).toEqual([['2026-12-02', -500, 'Shop']]);
    expect(await lines(text, { remembered: (names) => (names[0] === 'When' ? columns : undefined) })).toEqual([['2026-12-02', -500, 'Shop']]);
    await expect(read(text, { columns: { ...columns, date: 9 } })).rejects.toThrow();
    expect(await lines(text, { columns: { ...columns, amount: null } })).toEqual([]);
  });

  test('other encodings, tabs, quotes and line breaks in cells', async () => {
    const text = 'Date\tDescription\tAmount\r\n01/12/2026\t"Café ""Nero""\nLondon"\t-3.50\r\n';
    const expected = [['2026-12-01', -350, 'Café "Nero" London']];
    expect(await lines(text)).toEqual(expected);
    expect(await lines(new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from(text, (c) => c.charCodeAt(0)).buffer)]))).toEqual(expected);
    expect(await lines(Uint8Array.from(text, (c) => c.charCodeAt(0)))).toEqual(expected);
  });

  test('reference numbers are not taken for the amount', async () => {
    expect((await read('Date,Reference,Details,Amount (PKR)\n01/12/2026,889911,Shop,-10.00')).columns).toMatchObject({ amount: 3, description: 2 });
    expect((await read('01/12/2026,889911,Shop,10.00')).columns).toMatchObject({ amount: 3, description: 2 });
  });
});

test('OFX, old and new', async () => {
  const old = 'OFXHEADER:100\n\n<OFX><BANKTRANLIST>\n<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20261203120000[-5:EST]\n<TRNAMT>-45.20\n<FITID>1\n<NAME>A &amp; B\n<MEMO>Lunch\n</STMTTRN>\n<STMTTRN><DTPOSTED>20261204<TRNAMT>10.00<NAME>Refund\n</BANKTRANLIST></OFX>';
  expect(await lines(old)).toEqual([['2026-12-03', -4520, 'A & B Lunch'], ['2026-12-04', 1000, 'Refund']]);
  const xml = '<?xml version="1.0"?><OFX><CURDEF>PKR</CURDEF><STMTTRN><DTPOSTED>20261203</DTPOSTED><TRNAMT>-5</TRNAMT><NAME>Shop</NAME><MEMO>Shop</MEMO></STMTTRN></OFX>';
  expect(await lines(xml)).toEqual([['2026-12-03', -500, 'Shop']]);
  await expect(lines(xml, { currency: 'USD' })).rejects.toThrow();
});

test('files that can’t be read say what to do', async () => {
  const why = async (data: string | Uint8Array) => { try { await read(data); } catch (e) { return (e as { errors?: { message: string }[] }).errors?.[0]?.message ?? (e as Error).message; } return ''; };
  expect(await why(new Uint8Array([0x50, 0x4b, 3, 4]))).toMatch(/Excel/);
  expect(await why('%PDF-1.7')).toMatch(/PDF/);
  expect(await why('hello')).toMatch(/No dates/);
  expect(await why(new Uint8Array(2_000_000))).toMatch(/1 MB/);
  expect(await why(Array.from({ length: 2001 }, () => '01/12/2026,Shop,-1.00').join('\n'))).toMatch(/2000 lines/);
});

test('who it was', async () => {
  expect(payeeIn('POS PURCHASE 441122 CAREEM RIDE KARACHI')).toBe('Careem Ride Karachi');
  expect(payeeIn('Netflix.com')).toBe('Netflix.com');
  expect(payeeIn('123456')).toBe('123456');
  expect(sameness('CAREEM*RIDE 99812 KARACHI')).toBe(sameness('POS Careem Ride 11002 Karachi'));
});

const fixture = (name: string) => new Uint8Array(readFileSync(`${import.meta.dirname}/files/${name}`));
const rows = (s: Statement) => s.lines.map((l) => [l.date, l.amount, l.description]);

describe('balances', () => {
  test('a file with balances says where it ended, and whether it adds up', async () => {
    const text = 'Date,Details,Debit,Credit,Balance\n04/12/2026,B,20.00,,80.00\n03/12/2026,A,,50.00,100.00\n02/12/2026,Opening,,,50.00';
    expect(await read(text)).toMatchObject({ closing: { date: '2026-12-04', amount: 8000 }, misfits: 0 });
    expect(await read(text.replace('50.00,100', '55.00,100'))).toMatchObject({ misfits: 1 });
    expect(await read('Date,Details,Amount\n04/12/2026,B,-20.00')).toMatchObject({ closing: null, misfits: null });
  });

  test('what is owed on a card is positive, however the file shows it', async () => {
    for (const text of ['Date,Details,Amount,Balance\n01/12/2026,A,10.00,110.00\n02/12/2026,B,20.00,130.00\n03/12/2026,Paid,-130.00,0.00\n04/12/2026,C,5.00,5.00', 'Date,Details,Amount,Balance\n01/12/2026,A,-10.00,-110.00\n02/12/2026,B,-20.00,-130.00\n03/12/2026,Paid,130.00,0.00\n04/12/2026,C,-5.00,-5.00']) {
      const found = await read(text, { card: true });
      expect([found.lines.map((l) => l.amount), found.closing, found.misfits]).toEqual([[-1000, -2000, 13000, -500], { date: '2026-12-04', amount: 500 }, 0]);
    }
  });

  test('amounts without a sign get it from the balance, and the choice can be taken back', async () => {
    const text = 'Date,Details,Amount,Balance\n01/12/2026,Shop,10.00,90.00\n02/12/2026,Sara,50.00,140.00\n03/12/2026,Shop,5.00,135.00';
    const found = await read(text);
    expect(found.columns).toMatchObject({ by_balance: true, balance: 3, amount: 2 });
    expect(found.lines.map((l) => l.amount)).toEqual([-1000, 5000, -500]);
    expect((await read(text, { columns: { ...found.columns!, by_balance: false } })).lines.map((l) => l.amount)).toEqual([1000, 5000, 500]);
    expect((await read(text.replaceAll('90.00', '110.00').replace('140.00', '160.00').replace('135.00', '165.00'), { card: true })).lines.map((l) => l.amount)).toEqual([-1000, -5000, -500]);
  });

  test('OFX', async () => {
    const text = '<OFX><STMTTRN><DTPOSTED>20261203<TRNAMT>-5.00<NAME>Shop</STMTTRN><LEDGERBAL><BALAMT>-120.50<DTASOF>20261231</LEDGERBAL><AVAILBAL><BALAMT>9.00<DTASOF>20261231</AVAILBAL></OFX>';
    expect((await read(text)).closing).toEqual({ date: '2026-12-31', amount: -12050 });
    expect((await read(text, { card: true })).closing).toEqual({ date: '2026-12-31', amount: 12050 });
  });
});

describe('Excel', () => {
  test.each(['statement.xlsx', 'statement.xls'])('%s', async (name) => {
    const found = await read(fixture(name));
    expect(rows(found).slice(0, 2)).toEqual([['2026-12-02', -125010, 'POS CAREEM & CO'], ['2026-12-05', 15000000, 'SALARY “ACME” کراچی']]);
    expect(found).toMatchObject({ format: 'excel', names: ['Date', 'Particulars', 'Ref', 'Debit', 'Credit', 'Balance'], misfits: 0, closing: { date: '2026-12-05', amount: 15874990 } });
    expect(found.lines).toHaveLength(2);
  });

  test('a web page called .xls, and an XML spreadsheet', async () => {
    const page = '<html><style>td{x:y}</style><table border=1><tr><td colspan="3">My <b>bank</b></td></tr><tr><th>Date</th><th>Details</th><th>Amount</th></tr><tr><td>03/12/2026</td><td>A&nbsp;&amp;<br>B</td><td align=right>-1,200.00</td></tr></table></html>';
    expect(await read(page)).toMatchObject({ format: 'excel', lines: [{ date: '2026-12-03', amount: -120000, description: 'A & B' }] });
    const xml = '<?xml version="1.0"?><Workbook xmlns:ss="x"><Worksheet ss:Name="a"><Table><Row><Cell><Data ss:Type="String">Date</Data></Cell><Cell><Data ss:Type="String">Details</Data></Cell><Cell><Data ss:Type="String">Amount</Data></Cell></Row><Row><Cell><Data ss:Type="DateTime">2026-12-03T00:00:00.000</Data></Cell><Cell><Data ss:Type="String">Shop</Data></Cell><Cell><Data ss:Type="Number">-5.5</Data></Cell></Row></Table></Worksheet></Workbook>';
    expect(rows(await read(xml))).toEqual([['2026-12-03', -550, 'Shop']]);
  });

  test('broken files say so', async () => {
    for (const name of ['statement.xlsx', 'statement.xls']) {
      for (const size of [100, 600, 3000, 5000]) await expect(read(fixture(name).slice(0, size))).rejects.toMatchObject({ status: 422 });
    }
  });
});

// The same files, as the website and as the phone read them.
describe.each(['web', 'phone'])('PDF from the %s', (from) => {
  const pdf = (name: string, hints?: Partial<Hints>) => read(fixture(`${name}.${from}.json`), hints);

  test('two pages, two dates, and text over several lines', async () => {
    const found = await pdf('bank');
    expect(rows(found)).toEqual([
      ['2026-12-02', -125000, 'POS PURCHASE 4411 CAREEM RIDE KARACHI'], ['2026-12-05', 15000000, 'SALARY ACME LTD'],
      ['2026-12-09', -700000, 'USD 25.00 NETFLIX.COM'], ['2026-12-15', -2000000, 'ATM CLIFTON'],
    ]);
    expect(found).toMatchObject({ format: 'pdf', names: ['Date', 'Description', 'Debit', 'Credit', 'Balance'], misfits: 0, closing: { date: '2026-12-15', amount: 13175000 } });
  });

  test('days without a year, which count for the lines below', async () => {
    const found = await pdf('days', { country: 'AU', currency: 'AUD' });
    expect(rows(found)).toEqual([['2026-12-28', -4520, 'Card Purchase WOOLWORTHS 1234 SYDNEY'], ['2026-12-28', 200000, 'Direct Credit ACME PAY'], ['2027-01-03', -90000, 'Rent']]);
    expect(found).toMatchObject({ misfits: 0, closing: { date: '2027-01-04', amount: 205480 } });
  });

  test('a card with the month first', async () => {
    expect(rows(await pdf('card', { card: true, country: 'US', currency: 'USD' }))).toEqual([
      ['2026-12-03', -2310, 'UBER TRIP HELP.UBER.COM'], ['2026-12-10', -100999, 'AMAZON MKTPL'], ['2026-12-20', 10000, 'PAYMENT THANK YOU'],
    ]);
  });

  test('narrow columns, one amount without a sign, and the latest first', async () => {
    expect(rows(await pdf('plain'))).toEqual([
      ['2026-12-28', -500, 'COFFEE SHOP'], ['2026-12-27', 50000, 'TRANSFER FROM SARA'], ['2026-12-21', -4000, 'BOOKS AND MORE'], ['2026-12-20', -10000, 'CHEQUE 000123'],
    ]);
  });

  test('columns without names', async () => {
    expect(rows(await pdf('bare'))).toEqual([['2026-12-01', -1000, 'SHOP ONE'], ['2026-12-02', -2000, 'SHOP TWO'], ['2026-12-03', 50000, 'MR CUSTOMER']]);
  });

  test('a scan, and words that are no words', async () => {
    await expect(pdf('scan')).rejects.toMatchObject({ errors: [{ message: expect.stringMatching(/picture/) }] });
    await expect(read('{"pages":[[["a"]]]}')).rejects.toMatchObject({ status: 422 });
    await expect(read('{"pages":')).rejects.toMatchObject({ status: 422 });
  });
});
