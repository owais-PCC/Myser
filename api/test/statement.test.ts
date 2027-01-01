import { describe, expect, test } from 'vitest';
import { payeeIn, readAmount, readDate, readStatement, sameness, type Hints } from '../src/bank/statement.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string | Uint8Array, hints: Partial<Hints> = {}) => readStatement(typeof text === 'string' ? bytes(text) : text, { currency: 'PKR', country: 'PK', card: false, ...hints });
const lines = (text: string | Uint8Array, hints?: Partial<Hints>) => read(text, hints).lines.map((l) => [l.date, l.amount, l.description]);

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
  test('separate columns for money in and out, below the details of the account', () => {
    const found = read(`\uFEFFAccount Title,A Person\nAccount No,"PK00 1234"\nPeriod,01-Dec-2026 to 31-Dec-2026\n\nDate,Particulars,Cheque No,Withdrawal,Deposit,Balance\n01-Dec-2026,Opening Balance,,,,"10,000.00"\n02-Dec-2026,"POS PURCHASE, CAREEM",,"1,250.00",,"8,750.00"\n05-Dec-2026,SALARY DEC,,,"150,000.00","158,750.00"\n,Total,,"1,250.00","150,000.00",\n`);
    expect(found.lines).toEqual([
      { date: '2026-12-02', amount: -125000, description: 'POS PURCHASE, CAREEM' }, { date: '2026-12-05', amount: 15000000, description: 'SALARY DEC' },
    ]);
    expect(found.columns).toMatchObject({ date: 0, description: 1, amount: null, money_out: 3, money_in: 4, reversed: false });
    expect(found.names).toEqual(['Date', 'Particulars', 'Cheque No', 'Withdrawal', 'Deposit', 'Balance']);
    expect(found.skipped).toBe(2);
  });

  test('a month in which nothing came in', () => {
    expect(lines('Date,Description,Debit,Credit,Balance\n02/12/2026,Shop,10.00,,90.00\n03/12/2026,Shop,20.00,,70.00')).toEqual([['2026-12-02', -1000, 'Shop'], ['2026-12-03', -2000, 'Shop']]);
  });

  test('one signed column, without names', () => {
    expect(lines('"15/12/2026","-45.20","WOOLWORTHS 1234 SYDNEY","+954.80"\n"14/12/2026","1000.00","PAY ACME","+1000.00"')).toEqual([
      ['2026-12-15', -4520, 'WOOLWORTHS 1234 SYDNEY'], ['2026-12-14', 100000, 'PAY ACME'],
    ]);
  });

  test('a column that says debit or credit', () => {
    expect(lines('Posting Date;Details;Type;Amount\n01.12.2026;Miete;DR;1.200,00\n03.12.2026;Gehalt;CR;3.000,00')).toEqual([['2026-12-01', -120000, 'Miete'], ['2026-12-03', 300000, 'Gehalt']]);
  });

  test('a card that shows spending as positive', () => {
    const text = 'Transaction Date,Post Date,Description,Category,Amount\n12/14/2026,12/15/2026,UBER TRIP,Travel,23.10\n12/10/2026,12/11/2026,AMAZON,Shopping,9.99\n12/01/2026,12/01/2026,PAYMENT THANK YOU,,-100.00';
    const found = read(text, { card: true, country: 'US', currency: 'USD' });
    expect(found.lines.map((l) => l.amount)).toEqual([-2310, -999, 10000]);
    expect(found.columns).toMatchObject({ date: 0, description: 2, amount: 4, reversed: true, day_order: 'mdy' });
    expect(read(text, { country: 'US' }).columns!.reversed).toBe(false);
  });

  test('the order of day and month comes from the file, and only then from the country', () => {
    const order = (dates: string[], country: string) => read(dates.map((d) => `${d},Shop,-1.00`).join('\n'), { country }).columns!.day_order;
    expect(order(['12/25/2026', '01/02/2026'], 'PK')).toBe('mdy');
    expect(order(['25/12/2026', '01/02/2026'], 'US')).toBe('dmy');
    expect(order(['03/01/2026', '04/01/2026', '11/01/2026', '02/02/2026'], 'US')).toBe('dmy');
    expect(order(['03/04/2026'], 'US')).toBe('mdy');
    expect(order(['03/04/2026'], 'PK')).toBe('dmy');
  });

  test('columns someone chose, and columns used before', () => {
    const text = 'When,Booked,What,Who,Amount\n01/12/2026,02/12/2026,Food,Shop,5.00';
    const columns = { ...read(text).columns!, date: 1, description: 3, reversed: true };
    expect(lines(text, { columns })).toEqual([['2026-12-02', -500, 'Shop']]);
    expect(lines(text, { remembered: (names) => (names[0] === 'When' ? columns : undefined) })).toEqual([['2026-12-02', -500, 'Shop']]);
    expect(() => read(text, { columns: { ...columns, date: 9 } })).toThrow();
    expect(lines(text, { columns: { ...columns, amount: null } })).toEqual([]);
  });

  test('other encodings, tabs, quotes and line breaks in cells', () => {
    const text = 'Date\tDescription\tAmount\r\n01/12/2026\t"Café ""Nero""\nLondon"\t-3.50\r\n';
    const expected = [['2026-12-01', -350, 'Café "Nero" London']];
    expect(lines(text)).toEqual(expected);
    expect(lines(new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from(text, (c) => c.charCodeAt(0)).buffer)]))).toEqual(expected);
    expect(lines(Uint8Array.from(text, (c) => c.charCodeAt(0)))).toEqual(expected);
  });

  test('reference numbers are not taken for the amount', () => {
    expect(read('Date,Reference,Details,Amount (PKR)\n01/12/2026,889911,Shop,-10.00').columns).toMatchObject({ amount: 3, description: 2 });
    expect(read('01/12/2026,889911,Shop,10.00').columns).toMatchObject({ amount: 3, description: 2 });
  });
});

test('OFX, old and new', () => {
  const old = 'OFXHEADER:100\n\n<OFX><BANKTRANLIST>\n<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20261203120000[-5:EST]\n<TRNAMT>-45.20\n<FITID>1\n<NAME>A &amp; B\n<MEMO>Lunch\n</STMTTRN>\n<STMTTRN><DTPOSTED>20261204<TRNAMT>10.00<NAME>Refund\n</BANKTRANLIST></OFX>';
  expect(lines(old)).toEqual([['2026-12-03', -4520, 'A & B Lunch'], ['2026-12-04', 1000, 'Refund']]);
  const xml = '<?xml version="1.0"?><OFX><CURDEF>PKR</CURDEF><STMTTRN><DTPOSTED>20261203</DTPOSTED><TRNAMT>-5</TRNAMT><NAME>Shop</NAME><MEMO>Shop</MEMO></STMTTRN></OFX>';
  expect(lines(xml)).toEqual([['2026-12-03', -500, 'Shop']]);
  expect(() => lines(xml, { currency: 'USD' })).toThrow();
});

test('files that can’t be read say what to do', () => {
  const why = (data: string | Uint8Array) => { try { read(data); } catch (e) { return (e as { errors?: { message: string }[] }).errors?.[0]?.message ?? (e as Error).message; } return ''; };
  expect(why(new Uint8Array([0x50, 0x4b, 3, 4]))).toMatch(/Excel/);
  expect(why('%PDF-1.7')).toMatch(/PDF/);
  expect(why('hello')).toMatch(/No dates/);
  expect(why(new Uint8Array(2_000_000))).toMatch(/1 MB/);
  expect(why(Array.from({ length: 2001 }, () => '01/12/2026,Shop,-1.00').join('\n'))).toMatch(/2000 lines/);
});

test('who it was', () => {
  expect(payeeIn('POS PURCHASE 441122 CAREEM RIDE KARACHI')).toBe('Careem Ride Karachi');
  expect(payeeIn('Netflix.com')).toBe('Netflix.com');
  expect(payeeIn('123456')).toBe('123456');
  expect(sameness('CAREEM*RIDE 99812 KARACHI')).toBe(sameness('POS Careem Ride 11002 Karachi'));
});
