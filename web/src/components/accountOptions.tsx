import type { Account } from '@/api/client';

/** Accounts money moves through. What customers owe and vendors are owed only changes with invoices, bills and payments. */
export const isWallet = (a: Account) => (a.type === 'asset' || a.type === 'liability') && a.subtype !== 'receivable' && a.subtype !== 'payable';

/** To choose for an expense or income. Private expenses get a category of their own, which nobody chooses (ADR-049). */
export const isCategory = (a: Account, type: 'expense' | 'income') => a.type === type && !(a.system && type === 'expense');

/** Options for a select. Archived accounts are left out unless one is already chosen. */
export function accountOptions({ accounts, type, selected, entityCurrency }:
  { accounts: Account[]; type: 'money' | 'expense' | 'income'; selected?: string; entityCurrency?: string }) {
  const fits = (a: Account) => (type === 'money' ? isWallet(a) : isCategory(a, type));
  return accounts.filter((a) => fits(a) && (!a.archived || a.id === selected)).map((a) => (
    <option key={a.id} value={a.id} data-icon={a.icon ?? undefined}>
      {a.name}{entityCurrency && a.currency !== entityCurrency ? ` (${a.currency})` : ''}
    </option>
  ));
}
