import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type Account, type AccountCreate } from '@/api/client';
import { useBooks, useWrite } from '@/api/queries';
import { CURRENCIES } from '@/lib/places';
import { today } from '@/lib/dates';
import { toMinor, toText } from '@/lib/money';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { DateInput } from './ui/date-input';
import { FormError, Input } from './ui/form';
import { Select } from './ui/select';

export function SetBalanceDialog({ account, on, minor: wanted, onClose }: { account: Account; /** The day and the balance to begin with. */ on?: string; minor?: number; onClose: () => void }) {
  const { entity } = useBooks();
  const foreign = account.currency !== entity.base_currency;
  const owed = account.type === 'liability';
  const [date, setDate] = useState(on ?? today(entity.timezone));
  const [balance, setBalance] = useState(wanted !== undefined ? toText(wanted, account.currency) : account.balance_confirmed_at ? toText(account.balance_minor, account.currency) : '');
  const [worth, setWorth] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [key] = useState(newKey);
  const minor = toMinor(balance, account.currency);
  const base = toMinor(worth, entity.base_currency);
  const save = useWrite(entity.id, () =>
    api.setBalance(entity.id, account.id, { date, balance_minor: minor!, base_balance_minor: foreign ? base! : undefined }, key), () => {
    toast.success('Balance updated');
    onClose();
  });
  const wrong = 'Enter an amount. Zero is fine.';
  return (
    <Dialog title={`Set balance: ${account.name}`} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        const bad = minor === null || (foreign && base === null) || !date;
        setInvalid(bad);
        if (!bad) save.mutate(undefined);
      }}>
        <Input label={`${owed ? 'Amount you owe' : 'Balance'} (${account.currency})`} value={balance} onChange={(e) => setBalance(e.target.value)}
          inputMode="text" autoComplete="off" autoFocus error={invalid && minor === null ? wrong : null}
          hint="Myserly records the difference. It won’t count as income or spending." />
        {foreign && (
          <Input label={`Worth in ${entity.base_currency}`} value={worth} onChange={(e) => setWorth(e.target.value)} autoComplete="off" error={invalid && base === null ? wrong : null} />
        )}
        <DateInput label="As of the end of" value={date} onChange={setDate} error={invalid && !date ? 'Choose a date' : null} />
        <FormError error={save.error} />
        <Button type="submit" busy={save.isPending} className="justify-self-end">Save</Button>
      </form>
    </Dialog>
  );
}

const MONEY_KINDS = [
  { value: 'asset/bank', label: 'Bank account' }, { value: 'asset/cash', label: 'Cash' }, { value: 'asset/wallet', label: 'Mobile wallet' },
  { value: 'liability/credit_card', label: 'Credit card' }, { value: 'asset/loan_given', label: 'Money I lent' },
  { value: 'liability/loan_taken', label: 'Money I borrowed' }, { value: 'asset/other', label: 'Something else I own' },
  { value: 'liability/other', label: 'Something else I owe' },
];
const SYSTEM_KINDS: Record<string, string> = { receivable: 'Unpaid invoices', payable: 'Unpaid bills', tax_payable: 'Tax on invoices and bills' };
export const kindLabel = (a: Account) => SYSTEM_KINDS[a.subtype] ?? MONEY_KINDS.find((k) => k.value === `${a.type}/${a.subtype}`)?.label ?? 'Account';

/** Adds or edits an account, or a category when `category` is given. */
export function AccountDialog({ account, category, currency: wanted, onAdded, onClose }:
  { account?: Account; category?: 'expense' | 'income'; currency?: string; onAdded?: (account: Account) => void; onClose: () => void }) {
  const { entity } = useBooks();
  const [name, setName] = useState(account?.name ?? '');
  const [icon, setIcon] = useState(account?.icon ?? '');
  const [kind, setKind] = useState('asset/bank');
  const [currency, setCurrency] = useState(wanted ?? entity.base_currency);
  const [deductible, setDeductible] = useState(account?.deductible ?? false);
  const [missing, setMissing] = useState(false);
  const [key] = useState(newKey);
  const done = (message: string) => () => {
    toast.success(message);
    onClose();
  };
  const tax = category === 'expense' ? { deductible } : {};
  const save = useWrite(entity.id, () => {
    if (account) return api.updateAccount(entity.id, account.id, category ? { name, icon: icon.trim() || null, ...tax } : { name });
    const [type, subtype] = (category ? [category, 'category'] : kind.split('/')) as [AccountCreate['type'], AccountCreate['subtype']];
    return api.createAccount(entity.id, category ? { type, subtype, name, icon: icon.trim() || undefined, ...tax } : { type, subtype, name, currency }, key);
  }, (saved) => {
    if (!account) onAdded?.(saved);
    done('Saved')();
  });
  const archive = useWrite(entity.id, () => api.updateAccount(entity.id, account!.id, { archived: !account!.archived }), done(account?.archived ? 'Restored' : 'Archived'));
  return (
    <Dialog title={`${account ? 'Edit' : 'Add'} ${category ? 'category' : 'account'}`} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        setMissing(!name.trim());
        if (name.trim()) save.mutate(undefined);
      }}>
        <div className="flex gap-3">
          {category && <Input label="Icon" value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={8} placeholder="🍎" className="w-16" inputClassName="text-center" />}
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus className="flex-1" error={missing && !name.trim() ? 'Enter a name' : null} />
        </div>
        {category === 'expense' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-foreground/6 px-4 py-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={deductible} onChange={(e) => setDeductible(e.target.checked)} />
            <span><span className="block font-medium">Tax-deductible</span><span className="text-muted-foreground">Adds it up for you in the tax-deductible report.</span></span>
          </label>
        )}
        {!account && !category && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Kind" value={kind} onChange={setKind}>
              {MONEY_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
            <Select label="Currency" value={currency} onChange={setCurrency}>
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </Select>
          </div>
        )}
        <FormError error={save.error ?? archive.error} />
        <div className="flex justify-between gap-2">
          {account && !account.system ? (
            <Button variant="outline" busy={archive.isPending} disabled={save.isPending} onClick={() => archive.mutate(undefined)}>{account.archived ? 'Restore' : 'Archive'}</Button>
          ) : <span />}
          <Button type="submit" busy={save.isPending} disabled={archive.isPending}>Save</Button>
        </div>
        {account && !account.archived && <p className="text-sm text-muted-foreground">Archiving hides it from new entries. Past transactions stay as they are.</p>}
      </form>
    </Dialog>
  );
}
