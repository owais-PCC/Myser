import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ClipboardList, CreditCard, FileText, HandCoins, Landmark, ReceiptText, Repeat, Undo2, UserPlus, WalletCards } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useBooks } from '@/api/queries';
import { AccountDialog } from './AccountDialogs';
import { ContactDialog } from './ContactDialog';
import { TransactionDialog } from './TransactionDialog';
import { Dialog } from './ui/dialog';

type Form = 'expense' | 'income' | 'transfer' | 'recurring' | 'contact' | 'account';
type Item = { label: string; text: string; icon: typeof FileText } & ({ form: Form } | { to: string });

/** Everything that can be added, in the words of someone who doesn't keep books for a living. */
export function NewMenu({ onClose }: { onClose: () => void }) {
  const { entity, canManage, ownOnly } = useBooks();
  const navigate = useNavigate();
  const [form, setForm] = useState<Form>();
  const business = entity.kind === 'business' && !ownOnly;
  const account: Item[] = canManage ? [{ label: 'Account', text: 'Bank, cash, wallet or card', icon: WalletCards, form: 'account' }] : [];
  const transfer: Item = { label: 'Transfer', text: 'Between your own accounts', icon: ArrowLeftRight, form: 'transfer' };
  const recurring: Item = { label: 'Recurring', text: 'Rent, salary, subscriptions', icon: Repeat, form: 'recurring' };
  const bank: Item = { label: 'Bank statement', text: 'Bring in what your bank recorded', icon: Landmark, to: 'bank?import=1' };
  const groups: { title: string; items: Item[] }[] = business ? [
    { title: 'Money out', items: [
      { label: 'Expense', text: 'Something you already paid', icon: ArrowUpRight, form: 'expense' },
      { label: 'Bill', text: 'An invoice you owe a vendor', icon: ReceiptText, to: 'bills/new' },
      { label: 'Pay a bill', text: 'Choose from what is unpaid', icon: CreditCard, to: 'bills?state=unpaid' },
      { label: 'Vendor credit', text: 'Also called a debit note', icon: Undo2, to: 'bills/credits/new' },
    ] },
    { title: 'Money in', items: [
      { label: 'Estimate', text: 'Also called a quote', icon: ClipboardList, to: 'invoices/estimates/new' },
      { label: 'Invoice', text: 'Ask a customer to pay you', icon: FileText, to: 'invoices/new' },
      { label: 'Receive payment', text: 'A customer paid an invoice', icon: HandCoins, to: 'invoices?state=unpaid' },
      { label: 'Income', text: 'Paid on the spot, no invoice', icon: ArrowDownLeft, form: 'income' },
      { label: 'Credit note', text: 'Take something off an invoice', icon: Undo2, to: 'invoices/credits/new' },
    ] },
    { title: 'Other', items: [{ label: 'Contact', text: 'A customer or vendor', icon: UserPlus, form: 'contact' }, transfer, recurring, bank, ...account] },
  ] : [
    { title: 'What happened?', items: [
      { label: 'Expense', text: 'Something you paid for', icon: ArrowUpRight, form: 'expense' }, { label: 'Income', text: 'Money you received', icon: ArrowDownLeft, form: 'income' }, ...(ownOnly ? [] : [transfer, recurring, bank]), ...account,
    ] },
  ];

  if (form === 'contact') return <ContactDialog onClose={onClose} />;
  if (form === 'account') return <AccountDialog onClose={onClose} />;
  if (form) return <TransactionDialog kind={form === 'recurring' ? undefined : form} repeating={form === 'recurring'} onClose={onClose} />;
  return (
    <Dialog title="Add something new" onClose={onClose} className={business ? 'sm:max-w-4xl' : 'sm:max-w-md'}>
      <div className={business ? 'grid gap-x-4 gap-y-5 sm:grid-cols-3' : undefined}>
        {groups.map((g) => (
          <section key={g.title} aria-labelledby={`new-${g.title}`}>
            <h3 id={`new-${g.title}`} className={business ? 'px-3 pb-1 text-sm font-medium text-muted-foreground' : 'sr-only'}>{g.title}</h3>
            <ul>
              {g.items.map(({ label, text, icon: Icon, ...item }) => (
                <li key={label}>
                  <button type="button" autoFocus={label === 'Expense'} aria-label={`${label}: ${text}`} className="springy flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted" onClick={() => {
                    if ('form' in item) return setForm(item.form);
                    onClose();
                    navigate(`/e/${entity.id}/${item.to}`);
                  }}>
                    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="size-5" aria-hidden /></span>
                    <span><span className="block font-medium">{label}</span><span className="block text-sm text-muted-foreground">{text}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
