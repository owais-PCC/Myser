import { expect, test } from 'vitest';
import { addMonths, monthRange, sameDay, weeksOf } from './dates.ts';
import { money, toMinor, toText } from './money.ts';

test('typed amounts become exact minor units', () => {
  const cases: [string, string, number | null][] = [
    ['1,500.50', 'PKR', 150050], ['1500', 'PKR', 150000], ['.5', 'PKR', 50], ['0.29', 'AUD', 29], ['1.10', 'AUD', 110],
    ['5.', 'AUD', 500], ['1.005', 'AUD', null], ['1.500', 'AUD', 150], ['12', 'JPY', 12], ['12.5', 'JPY', null], ['1.234', 'KWD', 1234],
    ['-20', 'PKR', -2000], ['-0', 'PKR', 0], ['', 'PKR', null], ['.', 'PKR', null], ['1e5', 'PKR', null], ['abc', 'PKR', null],
    ['90071992547409.91', 'PKR', 9007199254740991], ['90071992547409.92', 'PKR', null],
  ];
  for (const [text, currency, minor] of cases) expect([text, toMinor(text, currency)]).toEqual([text, minor]);
});

test('amounts survive a round trip and print every digit', () => {
  for (const minor of [0, 1, 99, 100, 150050, -5, 9007199254740991]) {
    for (const currency of ['PKR', 'JPY', 'KWD']) expect(toMinor(toText(minor, currency), currency)).toBe(minor);
  }
  expect(money(9007199254740991, 'AUD')).toContain('90,071,992,547,409.91');
  expect(money(150000, 'AUD')).toMatch(/1,500$/);
  expect(money(150000, 'AUD', { exact: true })).toMatch(/1,500\.00$/);
});

test('months', () => {
  expect([addMonths('2026-01', -1), addMonths('2026-12', 1), addMonths('2026-03', -15)]).toEqual(['2025-12', '2027-01', '2024-12']);
  expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
});

test('a calendar', () => {
  expect([sameDay('2026-01-31', 1), sameDay('2026-03-15', -3), sameDay('2024-02-29', 12)]).toEqual(['2026-02-28', '2025-12-15', '2025-02-28']);
  expect([weeksOf('2027-01-20', 1)[0]![0], weeksOf('2027-01-20', 7)[0]![0], weeksOf('2027-02-01', 1)[0]![0]]).toEqual(['2026-12-28', '2026-12-27', '2027-02-01']);
});
