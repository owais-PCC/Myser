import { expect, test } from 'vitest';
import type { Account, RecurringRule } from '../api/client.ts';
import { every, planned } from './recurring.ts';

const accounts = [{ id: 'w', currency: 'PKR' }, { id: 'a', currency: 'AUD' }] as Account[];

test('repeats in words', () => {
  expect(['daily:1', 'weekly:2', 'monthly:1', 'yearly:5'].map(every)).toEqual(['Every day', 'Every 2 weeks', 'Every month', 'Every 5 years']);
});

test('a rule fills the form like a transaction would', () => {
  const splits = [{ category_id: 'x', amount_minor: 100 }, { category_id: 'y', amount_minor: 250 }];
  expect(planned({ transaction: { kind: 'expense', account_id: 'w', splits, payee: 'Shop' } } as RecurringRule, '2027-01-31', accounts))
    .toMatchObject({ kind: 'expense', date: '2027-01-31', currency: 'PKR', total_minor: 350, splits, payee: 'Shop', to_account_id: null });
  const transfer = { from_account_id: 'w', to_account_id: 'a', amount_minor: 900 };
  expect(planned({ transfer } as RecurringRule, '2027-01-31', accounts)).toMatchObject({ kind: 'transfer', to_account_id: 'a', received_minor: 900 });
  expect(planned({ transfer: { ...transfer, received_minor: 5 } } as RecurringRule, '2027-01-31', accounts)).toMatchObject({ received_minor: 5 });
});
