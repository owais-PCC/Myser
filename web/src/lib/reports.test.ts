import { expect, test } from 'vitest';
import type { Account, Transaction } from '../api/client.ts';
import { Amount, toCsv, transactionRows } from './csv.ts';
import { periods } from './dates.ts';
import { scale } from './scale.ts';

test('report periods follow the financial year', () => {
  const at = (now: string, start: number, key: string) => {
    const p = periods(now, start).find((x) => x.key === key)!;
    return [p.from, p.to];
  };
  expect(at('2026-12-31', 7, 'year')).toEqual(['2026-07-01', '2027-06-30']);
  expect(at('2026-03-01', 7, 'year')).toEqual(['2025-07-01', '2026-06-30']);
  expect(at('2026-03-01', 7, 'last-year')).toEqual(['2024-07-01', '2025-06-30']);
  expect(at('2026-01-05', 1, 'year')).toEqual(['2026-01-01', '2026-12-31']);
  expect(at('2026-01-05', 1, '6-months')).toEqual(['2025-08-01', '2026-01-31']);
});

test('CSV is exact and safe to open', () => {
  expect(toCsv([['a,b', 'say "hi"', null, 3], ['=1+1', '-x', new Amount(-150050, 'PKR'), new Amount(9007199254740991, 'PKR')]]))
    .toBe(`"a,b","say ""hi""",,3\r\n'=1+1,'-x,-1500.50,90071992547409.91`);
});

test('a split transaction is one row per category, worth counted once', () => {
  const accounts = [['w', 'Wise', 'AUD'], ['f', 'Food', 'PKR'], ['h', 'Household', 'PKR']].map(([id, name, currency]) => ({ id, name, currency })) as Account[];
  const t = {
    id: 'T', kind: 'expense', date: '2026-12-01', account_id: 'w', to_account_id: null, received_minor: null, currency: 'AUD', total_minor: 300, base_total_minor: 55500,
    splits: [{ category_id: 'f', amount_minor: 100 }, { category_id: 'h', amount_minor: 200 }], payee: 'Shop', notes: null, description: null,
  } as unknown as Transaction;
  expect(toCsv(transactionRows([t], accounts, 'PKR')).split('\r\n').slice(1)).toEqual([
    '2026-12-01,expense,Shop,Food,Wise,,AUD,1,,,555,,T',
    '2026-12-01,expense,Shop,Household,Wise,,AUD,2,,,,,T',
  ]);
});

test('chart steps are round, include zero and cover every value', () => {
  for (const values of [[0], [1], [420], [-1030, 7770], [-900], [123456789], [99999, 100001]]) {
    const { ticks, position } = scale(values, 100);
    expect(ticks).toContain(0);
    expect(ticks.length).toBeLessThanOrEqual(7);
    expect(ticks.every(Number.isInteger)).toBe(true);
    for (const v of values) expect(position(v)).toSatisfy((p: number) => p >= 0 && p <= 100);
  }
});
