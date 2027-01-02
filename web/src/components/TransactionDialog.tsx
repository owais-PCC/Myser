import { LockKeyhole, Paperclip, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type BankLine, type Receipt, type RecurringInput, type RecurringRule, type Transaction, type TransactionInput } from '@/api/client';
import { useBooks, useMembers, useWrite } from '@/api/queries';
import { cn } from '@/lib/cn';
import { showDate, today } from '@/lib/dates';
import { money, toMinor, toText } from '@/lib/money';
import { every, planned, REPEATS } from '@/lib/recurring';
import { AccountDialog } from './AccountDialogs';
import { accountOptions, isCategory, isWallet } from './accountOptions';
import { Button } from './ui/button';
import { Confirm, Dialog } from './ui/dialog';
import { DateInput } from './ui/date-input';
import { FormError, Input, Textarea } from './ui/form';
import { Segments } from './ui/misc';
import { Select } from './ui/select';

/** Payments are shown by PaymentDetails instead. */
type Kind = Exclude<Transaction['kind'], 'payment'>;
type SplitRow = { key: number; category: string; amount: string; description: string | null };

const KINDS: { value: Kind; label: string }[] = [
  { value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfer' },
];
/** What a recurring entry keeps: its dates are its own, and receipts belong to one transaction. */
function withoutDate<T extends { date: string; receipt_ids?: string[] }>({ date: _, receipt_ids: __, ...rest }: T) {
  return rest;
}
const LAST_ACCOUNT = 'myser.last-account';

type Props = {
  /** An existing transaction to show or edit. */
  transaction?: Transaction;
  /** A recurring entry to edit, or with `due`, the waiting date of it to record. */
  rule?: RecurringRule;
  due?: string;
  /** A line of a bank statement to record. Its account and amount are given. */
  line?: BankLine;
  /** What to start with when adding one. */
  kind?: Kind;
  /** What to fill in when adding one. */
  payee?: string;
  category?: string;
  /** Start with a repeat chosen. */
  repeating?: boolean;
  onClose: () => void;
};

/** Adds a transaction, once or repeating, or shows and edits an existing one. */
export function TransactionDialog({ transaction: old, rule, due, line, kind: wanted, payee: startPayee, category: startCategory, repeating, onClose }: Props) {
  const { entity, accounts, canPost, ownOnly } = useBooks();
  const base = entity.base_currency;
  const members = useMembers(entity.id).data ?? [];
  const wallets = accounts.filter((a) => isWallet(a) && !a.archived);
  const remembered = localStorage.getItem(`${LAST_ACCOUNT}.${entity.id}`);
  const firstWallet = wallets.find((a) => a.id === remembered)?.id ?? wallets[0]?.id ?? '';
  const currencyOf = (id: string) => accounts.find((a) => a.id === id)?.currency ?? base;
  const start = old ?? (rule && planned(rule, due ?? rule.start_date, accounts));
  const editingRule = rule !== undefined && due === undefined;
  const text = (minor: number | null | undefined, currency: string) => (minor == null ? '' : toText(minor, currency));

  const lineAmount = line ? toText(Math.abs(line.amount_minor), line.currency) : '';

  const [kind, setKind] = useState<Kind>((start?.kind as Kind | undefined) ?? wanted ?? 'expense');
  const [date, setDate] = useState(start?.date ?? line?.date ?? today(entity.timezone));
  const [account, setAccount] = useState(start?.account_id ?? (!line ? firstWallet : wanted === 'transfer' && line.amount_minor > 0 ? '' : line.account_id));
  const [to, setTo] = useState(start?.to_account_id ?? (line && line.amount_minor > 0 ? line.account_id : ''));
  const [payee, setPayee] = useState(start?.payee ?? line?.payee ?? startPayee ?? '');
  const [notes, setNotes] = useState(start?.notes ?? '');
  const [amount, setAmount] = useState(start?.kind === 'transfer' ? text(start.total_minor, start.currency) : lineAmount);
  const [received, setReceived] = useState(start?.to_account_id ? text(start.received_minor, currencyOf(start.to_account_id)) : line && line.amount_minor > 0 ? lineAmount : '');
  const [baseTotal, setBaseTotal] = useState(text(start?.base_total_minor, base));
  const [receipts, setReceipts] = useState<Receipt[]>(old?.receipts ?? []);
  const nextKey = useRef(1);
  const blank = (): SplitRow => ({ key: nextKey.current++, category: '', amount: '', description: null });
  const [splits, setSplits] = useState<SplitRow[]>(() =>
    start?.splits.length
      ? start.splits.map((s) => ({ key: nextKey.current++, category: old?.private ? '' : s.category_id, amount: text(s.amount_minor, start.currency), description: s.description ?? null }))
      : [{ ...blank(), category: line?.suggestion.category_id ?? startCategory ?? '', amount: lineAmount }]);
  const [repeat, setRepeat] = useState(rule && !due ? `${rule.frequency}:${rule.interval}` : repeating ? 'monthly:1' : '');
  const [endDate, setEndDate] = useState(rule?.end_date ?? '');
  const [auto, setAuto] = useState(rule?.auto_post ?? true);
  const [isPrivate, setPrivate] = useState(old?.private ?? false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [voiding, setVoiding] = useState(false);
  const [adding, setAdding] = useState(false);
  // The same key for every attempt to save this form, so a retry can never record it twice.
  const [idempotencyKey] = useState(newKey);

  const transfer = kind === 'transfer';
  // The others who use these books only see the amount (ADR-049).
  const canHide = kind === 'expense' && !repeat && !rule && (isPrivate || (entity.kind === 'personal' && members.length > 1));
  const hides = canHide && isPrivate;
  const currency = currencyOf(account);
  const toCurrency = currencyOf(to);
  const amounts = splits.map((s) => toMinor(s.amount, currency) ?? 0);
  const total = transfer ? (toMinor(amount, currency) ?? 0) : amounts.reduce((a, b) => a + b, 0);
  const needsReceived = transfer && to !== '' && toCurrency !== currency;
  const needsBase = transfer ? to !== '' && currency !== base && toCurrency !== base : currency !== base;

  // The server refuses to add these by itself, because the exchange rate differs each time.
  const foreign = currency !== base || (transfer && to !== '' && toCurrency !== base);

  const done = (message: string) => () => {
    toast.success(message);
    onClose();
  };
  const save = useWrite(entity.id, (run: () => Promise<unknown>) => run(), done(old ? 'Changes saved' : 'Saved'));
  const remove = useWrite(entity.id, () => api.voidTransaction(entity.id, old!.id), done('Deleted'));
  const saveRule = useWrite(entity.id, (run: () => Promise<RecurringRule>) => run(), (saved) => {
    toast.success(editingRule ? 'Changes saved' : saved.next_date ? `Saved. The next date is ${showDate(saved.next_date)}.` : 'Saved');
    onClose();
  });
  const removeRule = useWrite(entity.id, () => api.deleteRecurring(entity.id, rule!.id), done('Deleted'));
  const upload = useWrite(entity.id, (file: File) => api.uploadReceipt(entity.id, file), (receipt) => {
    setReceipts((list) => [...list, receipt]);
    if (receipt.duplicate_of_id) toast.warning('You have uploaded this receipt before. Check that the purchase isn’t recorded twice.');
  });

  function submit(paused = rule?.paused ?? false) {
    const found: Record<string, string> = {};
    const read = (name: string, value: string, unit: string): number => {
      const minor = toMinor(value, unit);
      if (minor === null || minor <= 0) found[name] = 'Enter an amount above zero';
      return minor ?? 0;
    };
    if (!date) found.date = 'Choose a date';
    if (repeat && endDate && endDate < date) found.end = 'Must not be before the first date';
    if (!account) found.account = 'Choose an account';
    const receipt_ids = receipts.map((r) => r.id);
    const baseMinor = needsBase ? read('base', baseTotal, base) : undefined;
    const texts = { notes: notes.trim() || undefined, description: start?.description ?? line?.description ?? undefined, receipt_ids, bank_line_id: line?.id };
    let run: () => Promise<unknown>;
    let entry: Pick<RecurringInput, 'transaction' | 'transfer'>;

    if (transfer) {
      const minor = read('amount', amount, currency);
      const receivedMinor = needsReceived ? read('received', received, toCurrency) : undefined;
      if (!to) found.to = 'Choose an account';
      else if (to === account) found.to = 'Choose a different account';
      const body = { date, from_account_id: account, to_account_id: to, amount_minor: minor, received_minor: receivedMinor, base_total_minor: baseMinor, ...texts };
      const sameMoney = old && old.date === date && old.account_id === account && old.to_account_id === to && old.total_minor === minor
        && old.received_minor === (receivedMinor ?? minor) && (baseMinor === undefined || old.base_total_minor === baseMinor);
      entry = { transfer: withoutDate(body) };
      run = rule ? () => api.confirmDate(entity.id, rule.id, due!, { transfer: body }, idempotencyKey)
        : !old ? () => api.createTransfer(entity.id, body, idempotencyKey)
        : sameMoney ? () => api.updateDetails(entity.id, old.id, { notes: notes.trim() || null, receipt_ids })
          : () => api.replaceTransfer(entity.id, old.id, body, idempotencyKey);
    } else {
      // The server keeps private expenses in a category of their own, whatever is sent here.
      const any = old?.private ? old.splits[0]!.category_id : accounts.find((a) => isCategory(a, 'expense') && !a.archived)?.id ?? '';
      const rows = splits.map((s) => {
        if (!s.category && !hides) found[`category${s.key}`] = 'Choose a category';
        return { category_id: hides ? any : s.category, amount_minor: read(`amount${s.key}`, s.amount, currency), description: s.description };
      });
      const body: TransactionInput = {
        kind, date, account_id: account, splits: rows, base_total_minor: baseMinor, payee: payee.trim() || undefined, ...(hides && { private: true }), ...texts,
        // Kept from the original, because a correction sends the whole record again.
        receipt_tax_minor: old?.receipt_tax_minor ?? undefined,
        items: old && old.kind === kind && old.items.length ? old.items : undefined,
      };
      const sameMoney = old && old.kind === kind && old.private === hides && old.date === date && old.account_id === account
        && (baseMinor === undefined || old.base_total_minor === baseMinor)
        && old.splits.length === rows.length && old.splits.every((s, i) => s.category_id === rows[i]!.category_id && s.amount_minor === rows[i]!.amount_minor);
      entry = { transaction: withoutDate({ ...body, private: undefined, receipt_tax_minor: undefined, items: undefined }) };
      run = rule ? () => api.confirmDate(entity.id, rule.id, due!, { transaction: body }, idempotencyKey)
        : !old ? () => api.createTransaction(entity.id, body, idempotencyKey)
        : sameMoney ? () => api.updateDetails(entity.id, old.id, { payee: payee.trim() || null, notes: notes.trim() || null, receipt_ids })
          : () => api.replaceTransaction(entity.id, old.id, body, idempotencyKey);
    }
    setProblems(found);
    if (Object.keys(found).length) return;
    if (!line) localStorage.setItem(`${LAST_ACCOUNT}.${entity.id}`, account);
    if (!repeat) return save.mutate(run);
    const [frequency, interval] = repeat.split(':') as [RecurringInput['frequency'], string];
    const body: RecurringInput = {
      ...entry, frequency, interval: Number(interval), start_date: date, end_date: endDate || null, auto_post: auto && !foreign, paused,
    };
    saveRule.mutate(() => (editingRule ? api.updateRecurring(entity.id, rule.id, body) : api.createRecurring(entity.id, body, idempotencyKey)));
  }

  const change = (key: number, patch: Partial<SplitRow>) => setSplits((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  function switchKind(next: Kind) {
    setKind(next);
    setProblems({});
    // Expense and income have different categories.
    if (next !== 'transfer') setSplits((rows) => rows.map((r) => ({ ...r, category: '' })));
  }

  const amountProps = { inputMode: 'decimal', autoComplete: 'off', placeholder: '0' } as const;

  if (voiding && editingRule) {
    return (
      <Confirm title="Stop repeating this?" action="Delete" busy={removeRule.isPending} error={removeRule.error}
        onConfirm={() => removeRule.mutate(undefined)} onClose={() => setVoiding(false)}>
        No more will be added, and dates still waiting for you are removed. Transactions it already added stay.
      </Confirm>
    );
  }
  if (voiding) {
    return (
      <Confirm title="Delete this transaction?" action="Delete" busy={remove.isPending} error={remove.error}
        onConfirm={() => remove.mutate(undefined)} onClose={() => setVoiding(false)}>
        It will no longer count in your balances. The history keeps a record that it was deleted.
      </Confirm>
    );
  }

  const title = editingRule ? (canPost ? 'Edit recurring entry' : 'Recurring entry') : old ? (canPost ? 'Edit transaction' : 'Transaction')
    : due ? `Add: ${showDate(due)}` : line && transfer ? 'Transfer between accounts' : 'Add transaction';
  const saving = repeat ? saveRule : save;
  const now = today(entity.timezone);

  return (
    <Dialog title={title} onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <fieldset disabled={!canPost || saving.isPending} className="grid gap-4">
          {!line && (!old || old.kind !== 'transfer') && (
            <Segments label="Type" value={kind} onChange={switchKind} options={old || ownOnly ? KINDS.slice(0, 2) : KINDS} />
          )}

          {line && <p className="rounded-lg bg-muted px-4 py-3 text-sm wrap-anywhere">Your bank says: <strong className="font-medium">{line.description}</strong>, {money(Math.abs(line.amount_minor), line.currency)} {line.amount_minor < 0 ? 'out' : 'in'} on {showDate(line.date)}</p>}
          {transfer ? (
            <>
              <Input label={`Amount (${currency})`} value={amount} onChange={(e) => setAmount(e.target.value)} error={problems.amount} autoFocus={!old} {...amountProps} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="From" value={account} disabled={line && line.amount_minor < 0} onChange={(v) => {
                  setAccount(v);
                  // In another currency, what was sent isn’t what the bank’s line says.
                  if (line) setAmount(currencyOf(v) === line.currency ? lineAmount : '');
                }} error={problems.account}>
                  {line && <option value="">Choose</option>}
                  {accountOptions({ accounts: line && line.amount_minor > 0 ? accounts.filter((a) => a.id !== line.account_id) : accounts, type: 'money', selected: account, entityCurrency: base })}
                </Select>
                <Select label="To" value={to} disabled={line && line.amount_minor > 0} onChange={setTo} error={problems.to}
                  hint={wallets.length < 2 ? 'Add a second account first, under Accounts.' : undefined}>
                  <option value="">Choose</option>
                  {accountOptions({ accounts: line && line.amount_minor < 0 ? accounts.filter((a) => a.id !== line.account_id) : accounts, type: 'money', selected: to, entityCurrency: base })}
                </Select>
              </div>
              {needsReceived && (
                <Input label={`Amount received (${toCurrency})`} value={received} onChange={(e) => setReceived(e.target.value)} error={problems.received} {...amountProps} />
              )}
            </>
          ) : (
            <>
              {splits.map((s, i) => (
                <div key={s.key} className={cn('grid grid-cols-[2fr_3fr] items-start gap-3', splits.length > 1 && 'grid-cols-[2fr_3fr_auto]')}>
                  <Input label={splits.length > 1 ? `Amount ${i + 1}` : `Amount (${currency})`} value={s.amount} autoFocus={!old && i === 0}
                    onChange={(e) => change(s.key, { amount: e.target.value })} error={problems[`amount${s.key}`]} {...amountProps} />
                  {hides ? <p className="mt-6.5 flex min-h-11 items-center gap-2 text-sm text-muted-foreground"><LockKeyhole className="size-4 shrink-0" aria-hidden />No category: it’s private</p> : <Select label={splits.length > 1 ? `Category ${i + 1}` : 'Category'} value={s.category}
                    onChange={(v) => change(s.key, { category: v })} error={problems[`category${s.key}`]}>
                    <option value="">Choose</option>
                    {accountOptions({ accounts, type: kind, selected: s.category })}
                  </Select>}
                  {splits.length > 1 && (
                    <Button variant="ghost" size="icon" className="mt-6.5" aria-label={`Remove split ${i + 1}`}
                      onClick={() => setSplits((rows) => rows.filter((r) => r.key !== s.key))}><X /></Button>
                  )}
                </div>
              ))}
              {canPost && !hides && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <Button variant="link" size="link" disabled={splits.length >= 50} onClick={() => setSplits((rows) => [...rows, blank()])}>
                    <Plus /> Split between categories
                  </Button>
                  {splits.length > 1 && <span>Total <strong className="tabular-nums">{money(total, currency)}</strong></span>}
                </div>
              )}
              {canHide && (
                <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-foreground/6 px-4 py-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground">
                  <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={isPrivate} onChange={(e) => {
                    setPrivate(e.target.checked);
                    // One amount, because it isn’t divided between categories.
                    if (e.target.checked && splits.length > 1) setSplits([{ ...blank(), amount: total ? toText(total, currency) : '' }]);
                  }} />
                  <span><span className="block font-medium">Private</span><span className="text-muted-foreground">The others see the amount and the date, but not what it was for.</span></span>
                </label>
              )}
              <Input label={kind === 'income' ? 'From' : 'Paid to'} value={payee} maxLength={200} onChange={(e) => setPayee(e.target.value)}
                placeholder={kind === 'income' ? 'Who paid you' : 'Shop or person'} />
              <div className="grid gap-2">
                <Select label={kind === 'income' ? 'Paid into' : 'Paid from'} value={account} disabled={Boolean(line)} onChange={setAccount} error={problems.account}>
                  {accountOptions({ accounts, type: 'money', selected: account, entityCurrency: base })}
                </Select>
                {canPost && !ownOnly && !line && <Button variant="link" size="link" className="justify-self-start" onClick={() => setAdding(true)}><Plus /> Add a bank, card or wallet</Button>}
              </div>
            </>
          )}

          {needsBase && (
            <Input label={`Worth in ${base}`} value={baseTotal} onChange={(e) => setBaseTotal(e.target.value)} error={problems.base}
              hint={`What the total was worth in ${base}, for example from your bank statement.`} {...amountProps} />
          )}
          <DateInput label={repeat ? 'First date' : 'Date'} value={date} onChange={setDate} error={problems.date}
            hint={repeat && !editingRule && date && date < now ? 'The dates from then until today are included.' : undefined} />
          {!old && !due && !line && !ownOnly && !hides && (
            <Select label="Repeat" value={repeat} onChange={setRepeat} disabled={receipts.length > 0}
              hint={receipts.length ? 'Remove the receipt first. A repeating entry can’t have one, but you can add it to each transaction later.' : undefined}>
              {!editingRule && <option value="">Doesn’t repeat</option>}
              {[...new Set([...REPEATS, ...(repeat ? [repeat] : [])])].map((r) => <option key={r} value={r}>{every(r)}</option>)}
            </Select>
          )}
          {repeat && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <Select label="On each date" value={auto && !foreign ? 'auto' : 'ask'} disabled={foreign} onChange={(v) => setAuto(v === 'auto')}
                hint={foreign ? 'You’ll be asked each time, because the exchange rate changes.' : undefined}>
                <option value="auto">Add it automatically</option>
                <option value="ask">Ask me first</option>
              </Select>
              <DateInput label="Last date (optional)" value={endDate} onChange={setEndDate} error={problems.end} />
            </div>
          )}
          <Textarea label="Notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />

          {editingRule && canPost && <p className="text-sm text-muted-foreground">Changes apply to dates still to come or waiting. Transactions already added stay as they are.</p>}
          {old?.recurring_id && (
            <p className="text-sm text-muted-foreground">
              Added by a <Link to={`/e/${entity.id}/recurring`} onClick={onClose} className="text-accent-foreground underline underline-offset-4">recurring entry</Link>. Changes here are for this date only.
            </p>
          )}
          {old && members.length > 1 && (
            <p className="text-sm text-muted-foreground">Added by {members.find((m) => m.user_id === old.created_by)?.name ?? 'someone who has left'} on {showDate(old.created_at.slice(0, 10))}.</p>
          )}

          {old && old.items.length > 0 && (
            <details className="text-sm">
              <summary className="font-medium">{old.items.length} items on the receipt</summary>
              <ul className="mt-2 grid gap-1">
                {old.items.map((item, i) => (
                  <li key={i} className="flex justify-between gap-4"><span>{item.quantity === '1' ? '' : `${item.quantity} × `}{item.name}</span>
                    <span className="tabular-nums">{money(item.total_minor, currency)}</span></li>
                ))}
              </ul>
            </details>
          )}
        </fieldset>

        {!repeat && <div className="mt-4 grid gap-2">
          {receipts.map((r) => (
            <div key={r.id} className="flex items-center gap-2 rounded-lg border pl-3 text-sm">
              <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <a href={api.receiptUrl(entity.id, r.id)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate py-2 underline-offset-4 hover:underline">{r.file_name}</a>
              {canPost && (
                <Button variant="ghost" size="icon" aria-label={`Remove ${r.file_name}`} onClick={() => setReceipts((list) => list.filter((x) => x.id !== r.id))}><X /></Button>
              )}
            </div>
          ))}
          {canPost && receipts.length < 20 && (
            <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-input text-sm hover:bg-muted has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground">
              <Paperclip className="size-4" aria-hidden /> {upload.isPending ? 'Uploading…' : 'Attach a receipt'}
              <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" disabled={upload.isPending}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) upload.mutate(file);
                }} />
            </label>
          )}
          <FormError error={upload.error} />
        </div>}

        {canPost && (
          <div className="mt-5 grid gap-3">
            <FormError error={saving.error} />
            <div className="flex justify-between gap-2">
              {old || editingRule ? <Button variant="destructive" onClick={() => setVoiding(true)}>Delete</Button> : <span />}
              <span className="flex gap-2">
                {editingRule && <Button variant="outline" disabled={saving.isPending} onClick={() => submit(!rule.paused)}>{rule.paused ? 'Resume' : 'Pause'}</Button>}
                <Button type="submit" busy={saving.isPending} disabled={upload.isPending}>{saving.error ? 'Try again' : 'Save'}</Button>
              </span>
            </div>
          </div>
        )}
      </form>
      {adding && <AccountDialog onAdded={(a) => setAccount(a.id)} onClose={() => setAdding(false)} />}
    </Dialog>
  );
}

/** Someone else's private expense: only what the others may know. Once its author has left, whoever keeps the books can take it out. */
export function PrivateDetails({ transaction: t, onClose }: { transaction: Transaction; onClose: () => void }) {
  const { entity, accounts, canPost } = useBooks();
  const members = useMembers(entity.id).data;
  const [voiding, setVoiding] = useState(false);
  const remove = useWrite(entity.id, () => api.voidTransaction(entity.id, t.id), () => { toast.success('Deleted'); onClose(); });
  const by = members?.find((m) => m.user_id === t.created_by);
  if (voiding) {
    return (
      <Confirm title="Delete this transaction?" action="Delete" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={() => setVoiding(false)}>
        It will no longer count in your balances. The history keeps a record that it was deleted.
      </Confirm>
    );
  }
  return (
    <Dialog title="Private expense" onClose={onClose} className="sm:max-w-md">
      <div className="grid gap-4 text-sm">
        <p className="text-3xl font-semibold tracking-tight tabular-nums">−{money(t.total_minor, t.currency)}</p>
        <p>{showDate(t.date)}, paid from {accounts.find((a) => a.id === t.account_id)?.name}. Added by {by?.name ?? 'someone who has left'}.</p>
        <p className="text-muted-foreground">What it was for is only shown to the person who added it.</p>
        {canPost && members && !by && <Button variant="destructive" className="justify-self-start" onClick={() => setVoiding(true)}>Delete</Button>}
      </div>
    </Dialog>
  );
}
