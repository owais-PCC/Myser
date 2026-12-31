import { expect, test } from 'vitest';
import { lineAmounts } from '@api/amounts';
import { addDays } from './dates.ts';
import { decimal, percent, showDecimal, toPpm } from './documents.ts';

test('quantities and prices become what the API accepts', () => {
  const price = (text: string) => decimal(text, { wholeDigits: 12, negative: true });
  expect(['1,250.50', '.5', '5.', '-007', '0', '', '.', '1.2.3', '1e5', '1.1234567', '1234567890123'].map(price))
    .toEqual(['1250.5', '0.5', '5', '-7', '0', null, null, null, null, null, null]);
  expect(decimal('-1', { wholeDigits: 9 })).toBeNull();
});

test('prices line up, quantities stay short', () => {
  expect([showDecimal('15', 'AUD'), showDecimal('0.1255', 'AUD'), showDecimal('1500', 'JPY'), showDecimal('1.5')]).toEqual(['15.00', '0.1255', '1,500', '1.5']);
});

test('tax percentages', () => {
  expect(['10', '17.5%', '0.0001', '100', '101', '1.00001', 'x'].map(toPpm)).toEqual([100_000, 175_000, 1, 1_000_000, null, null, null]);
  expect(percent(175_000)).toBe('17.5%');
});

test('totals while typing use the calculation the server uses', () => {
  expect(lineAmounts({ quantity: '3', unit_price: '1.005' }, 'AUD', 100_000, false)).toEqual({ net: 302, tax: 30 });
});

test('due dates cross months and years', () => {
  expect([addDays('2026-12-20', 14), addDays('2028-02-28', 1), addDays('2026-01-01', 0)]).toEqual(['2027-01-03', '2028-02-29', '2026-01-01']);
});
