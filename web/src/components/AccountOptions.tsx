import type { Account } from '@/api/client';

/** Options for a select. Archived accounts are left out unless one is already chosen. */
export function AccountOptions({ accounts, type, selected, entityCurrency }:
  { accounts: Account[]; type: 'money' | 'expense' | 'income'; selected?: string; entityCurrency?: string }) {
  const fits = (a: Account) => (type === 'money' ? a.type === 'asset' || a.type === 'liability' : a.type === type);
  return accounts.filter((a) => fits(a) && (!a.archived || a.id === selected)).map((a) => (
    <option key={a.id} value={a.id}>
      {a.icon ? `${a.icon} ` : ''}{a.name}{entityCurrency && a.currency !== entityCurrency ? ` (${a.currency})` : ''}
    </option>
  ));
}
