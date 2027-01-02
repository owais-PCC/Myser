import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type Doc, type Transaction } from '@/api/client';
import { useBooks, useDocuments, useWrite } from '@/api/queries';
import { showDate, today } from '@/lib/dates';
import { paysIn, WORDS } from '@/lib/documents';
import { money, toMinor, toText } from '@/lib/money';
import { AccountDialog } from './AccountDialogs';
import { accountOptions, isWallet } from './accountOptions';
import { Button } from './ui/button';
import { Confirm, Dialog } from './ui/dialog';
import { DateInput } from './ui/date-input';
import { FormError, Input, Textarea } from './ui/form';
import { Select } from './ui/select';

/** Records money received for an invoice, paid for a bill, or a credit paid back, and for others of the same contact at once. */
export function PaymentDialog({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const { entity, accounts } = useBooks();
  const { currency } = doc;
  const incoming = paysIn(doc.type);
  const credit = Boolean(WORDS[doc.type].credits);
  const wallets = accounts.filter((a) => isWallet(a) && !a.archived && a.currency === currency);
  const unpaid = useDocuments(entity.id, { type: doc.type, state: 'unpaid', contact_id: doc.contact_id, limit: 49 }).data?.pages[0]?.data ?? [];
  const docs = [doc, ...unpaid.filter((d) => d.id !== doc.id)];
  const now = today(entity.timezone);
  const [date, setDate] = useState(now < doc.issue_date ? doc.issue_date : now);
  const [account, setAccount] = useState(wallets[0]?.id ?? '');
  const [amounts, setAmounts] = useState<Record<string, string>>({ [doc.id]: toText(doc.due_minor, currency) });
  const [notes, setNotes] = useState('');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [key] = useState(newKey);
  const total = docs.reduce((n, d) => n + (toMinor(amounts[d.id] ?? '', currency) ?? 0), 0);
  const save = useWrite(entity.id, (documents: { document_id: string; amount_minor: number }[]) =>
    api.createPayment(entity.id, { date, account_id: account, documents, notes: notes.trim() || undefined }, key), () => {
    toast.success(credit ? 'Refund recorded' : 'Payment recorded');
    onClose();
  });
  function submit() {
    const found: Record<string, string> = {};
    const paid = docs.filter((d) => (amounts[d.id] ?? '').trim());
    const documents = paid.map((d) => {
      const amount_minor = toMinor(amounts[d.id]!, currency) ?? 0;
      if (amount_minor <= 0) found[d.id] = 'Enter an amount above zero';
      else if (amount_minor > d.due_minor) found[d.id] = `Only ${money(d.due_minor, currency)} is ${credit ? 'left' : 'due'}`;
      return { document_id: d.id, amount_minor };
    });
    if (!paid.length) found[doc.id] = 'Enter an amount above zero';
    if (!date) found.date = 'Choose a date';
    else if (paid.some((d) => d.issue_date > date)) found.date = `Must not be before the date of the ${WORDS[doc.type].lower}`;
    if (!account) found.account = 'Choose an account';
    setProblems(found);
    if (!Object.keys(found).length) save.mutate(documents);
  }
  return (
    <Dialog title={credit ? 'Record a refund' : incoming ? 'Record money received' : 'Record money paid'} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {docs.map((d, i) => (
          <div key={d.id} className="contents">
            {i === 1 && <p className="border-t pt-4 text-sm font-medium">Also for {doc.contact_name}, if this payment covers more</p>}
            <Input label={`${d.number ?? WORDS[d.type].one} (${money(d.due_minor, currency)} ${credit ? 'left' : 'due'})`} value={amounts[d.id] ?? ''} inputMode="decimal" autoComplete="off" placeholder="0"
              autoFocus={i === 0} error={problems[d.id]} onChange={(e) => { setProblems({}); setAmounts((old) => ({ ...old, [d.id]: e.target.value })); }} />
          </div>
        ))}
        <div className="grid items-start gap-4 border-t pt-4 sm:grid-cols-2">
          <DateInput label="Date" value={date} error={problems.date} onChange={setDate} />
          <Select label={incoming ? 'Paid into' : 'Paid from'} value={account} error={problems.account} onChange={setAccount}
            hint={wallets.length ? undefined : `Add an account in ${currency} first.`}>
            <option value="">Choose</option>
            {accountOptions({ accounts: wallets, type: 'money' })}
          </Select>
        </div>
        <Button variant="link" size="link" className="justify-self-start" onClick={() => setAdding(true)}><Plus /> Add a bank, card or wallet</Button>
        <Textarea label="Notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        <FormError error={save.error} />
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>{docs.length > 1 && <>Total <strong className="tabular-nums">{money(total, currency)}</strong></>}</span>
          <Button type="submit" busy={save.isPending}>Save</Button>
        </div>
      </form>
      {adding && <AccountDialog currency={currency} onAdded={(a) => { if (a.currency === currency) setAccount(a.id); }} onClose={() => setAdding(false)} />}
    </Dialog>
  );
}

export function DeletePayment({ id, onDone, onClose }: { id: string; onDone: () => void; onClose: () => void }) {
  const { entity } = useBooks();
  const remove = useWrite(entity.id, () => api.voidTransaction(entity.id, id), () => {
    toast.success('Payment deleted');
    onDone();
  });
  return (
    <Confirm title="Delete this payment?" action="Delete" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={onClose}>
      What it settled is open again. The history keeps a record that it was deleted.
    </Confirm>
  );
}

/** A payment opened from the list of transactions. */
export function PaymentDetails({ payment, onClose }: { payment: Transaction; onClose: () => void }) {
  const { entity, accounts, canPost } = useBooks();
  const [deleting, setDeleting] = useState(false);
  if (deleting) return <DeletePayment id={payment.id} onDone={onClose} onClose={() => setDeleting(false)} />;
  return (
    <Dialog title={payment.direction === 'in' ? 'Payment received' : 'Payment made'} onClose={onClose} className="sm:max-w-md">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm [&_dt]:text-muted-foreground">
        <dt>Amount</dt><dd className="font-semibold tabular-nums">{money(payment.total_minor, payment.currency)}</dd>
        <dt>{payment.direction === 'in' ? 'From' : 'To'}</dt><dd>{payment.payee}</dd>
        <dt>Date</dt><dd>{showDate(payment.date)}</dd>
        <dt>Account</dt><dd>{accounts.find((a) => a.id === payment.account_id)?.name}</dd>
        {payment.notes && <><dt>Notes</dt><dd className="whitespace-pre-line">{payment.notes}</dd></>}
        <dt>For</dt>
        <dd className="grid gap-1">
          {payment.documents.map((d) => (
            <span key={d.document_id} className="flex justify-between gap-4">
              <Link to={`/e/${entity.id}/${WORDS[d.type].path}/${d.document_id}`} onClick={onClose} className="text-accent-foreground underline underline-offset-4">{d.number ?? WORDS[d.type].one}</Link>
              <span className="tabular-nums">{money(d.amount_minor, payment.currency)}</span>
            </span>
          ))}
        </dd>
      </dl>
      {canPost && (
        <div className="mt-5 grid gap-3">
          <p className="text-sm text-muted-foreground">To correct a payment, delete it and record it again.</p>
          <Button variant="destructive" className="justify-self-start" onClick={() => setDeleting(true)}>Delete</Button>
        </div>
      )}
    </Dialog>
  );
}
