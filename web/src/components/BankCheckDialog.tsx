import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type Account, type BankComparison, type BankImport } from '@/api/client';
import { useBankComparison, useBooks, useWrite } from '@/api/queries';
import { cn } from '@/lib/cn';
import { showDate, today } from '@/lib/dates';
import { money, toMinor, toText } from '@/lib/money';
import { SetBalanceDialog } from './AccountDialogs';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { DateInput } from './ui/date-input';
import { FormError, Input } from './ui/form';
import { Skeleton } from './ui/misc';

type Unseen = BankComparison['unseen'][number];
const KIND = { expense: 'Expense', income: 'Income', transfer: 'Transfer', payment: 'Payment' };

/** Compares the books with what the bank says on a day, and helps to find why they differ. */
export function BankCheckDialog({ account, imports, onReview, onClose }: { account: Account; imports: BankImport[]; onReview: () => void; onClose: () => void }) {
  const { entity } = useBooks();
  const stated = imports.flatMap((i) => (i.account_id === account.id && i.closing_date ? [i.closing_date] : [])).sort().at(-1);
  const [date, setDate] = useState(stated ?? today(entity.timezone));
  const [typed, setTyped] = useState<string>();
  const [waiting, setWaiting] = useState<Unseen[]>([]);
  const [adjusting, setAdjusting] = useState(false);
  const [key, setKey] = useState(newKey);
  const query = useBankComparison(entity.id, account.id, date);
  const found = query.isPlaceholderData || !date ? undefined : query.data;
  const cash = (minor: number) => `${minor < 0 ? '−' : ''}${money(Math.abs(minor), account.currency)}`;

  const text = typed ?? (found?.bank_minor == null ? '' : toText(found.bank_minor, account.currency));
  const bank = toMinor(text, account.currency);
  const ticked = waiting.filter((w) => w.date <= date);
  const later = ticked.reduce((n, w) => n + w.effect_minor, 0);
  const expected = found && found.books_minor - later;
  const difference = bank === null || expected === undefined ? undefined : bank - expected;
  // What was ticked stays, also once a set balance covers it.
  const entries = found ? [...found.unseen, ...ticked.filter((w) => !found.unseen.some((u) => u.id === w.id))] : [];

  const save = useWrite(entity.id, () => api.saveBankCheck(entity.id, { account_id: account.id, date, balance_minor: bank!, waiting: ticked.map((w) => w.id) }, key), () => {
    toast.success(`${account.name} matches your bank`);
    onClose();
  });
  const tick = (entry: Unseen, on: boolean) => {
    setWaiting((old) => (on ? [...old, entry] : old.filter((w) => w.id !== entry.id)));
    setKey(newKey());
  };
  if (adjusting && bank !== null) return <SetBalanceDialog account={account} on={date} minor={bank + later} onClose={() => setAdjusting(false)} />;

  const row = (label: string, value: string) => <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>;
  return (
    <Dialog title={`Check ${account.name}`} onClose={onClose} className="sm:max-w-lg">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (difference === 0) save.mutate(undefined); }}>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <DateInput label="At the end of" value={date} onChange={(v) => { setDate(v); setTyped(undefined); setKey(newKey()); }} />
          <Input label={`${account.type === 'liability' ? 'Your bank says you owe' : 'Your bank says'} (${account.currency})`} value={text} inputMode="text" autoComplete="off"
            onChange={(e) => { setTyped(e.target.value); setKey(newKey()); }} hint={typed === undefined && found?.bank_minor != null ? 'From the file you imported.' : 'The closing balance on your statement.'} />
        </div>
        <FormError error={query.error} />
        {!found ? !query.error && date && <Skeleton className="h-28" /> : (
          <>
            <dl className="grid gap-1.5 rounded-2xl bg-muted/60 p-4 text-sm" aria-live="polite">
              {row('Your books say', cash(found.books_minor))}
              {ticked.length > 0 && row('Without what isn’t at the bank yet', cash(expected!))}
              {bank !== null && row('Your bank says', cash(bank))}
              {difference !== undefined && (
                <div className={cn('mt-1.5 flex items-center gap-2 border-t pt-3 font-medium', difference === 0 && 'text-accent-foreground')}>
                  {difference === 0 ? <><CircleCheck className="size-5 text-money-in" aria-hidden /> They match</>
                    : <><TriangleAlert className="size-5" aria-hidden /> <span className="flex-1">Your bank has {money(Math.abs(difference), account.currency)} {difference > 0 ? 'more' : 'less'}</span></>}
                </div>
              )}
            </dl>
            {difference !== 0 && found.open_lines > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent/60 p-4 text-sm">
                <p className="min-w-0 flex-1 basis-48">{found.open_lines === 1 ? '1 line' : `${found.open_lines} lines`} from your statement {found.open_lines === 1 ? 'is' : 'are'} still to review.{' '}
                  {difference !== undefined && found.open_minor === difference ? 'That explains all of it.' : 'Go through them first.'}</p>
                <Button size="sm" variant="outline" onClick={onReview}>Review</Button>
              </div>
            )}
            {entries.length > 0 && (difference !== 0 || ticked.length > 0) && (
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">In your books, but on no statement</legend>
                <p className="text-sm text-muted-foreground">Tick what your bank doesn’t have yet, such as a cheque. Something here twice, or by mistake? Delete it under Transactions.</p>
                <ul className="max-h-64 divide-y overflow-y-auto rounded-2xl border px-4 text-sm">
                  {entries.map((x) => (
                    <li key={x.id}>
                      <label className="flex cursor-pointer items-center gap-3 py-3">
                        <input type="checkbox" className="size-4.5 accent-primary" checked={ticked.some((w) => w.id === x.id)} onChange={(e) => tick(x, e.target.checked)} />
                        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.label ?? KIND[x.kind]}</span>
                          <span className="block text-muted-foreground">{showDate(x.date)}{difference !== undefined && difference !== 0 && x.effect_minor === -difference && !ticked.some((w) => w.id === x.id) && ' · exactly the difference'}</span></span>
                        <span className="tabular-nums">{x.effect_minor > 0 ? '+' : '−'}{money(Math.abs(x.effect_minor), account.currency)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            {difference !== undefined && difference !== 0 && (
              <p className="text-sm text-muted-foreground">Can’t find it? You can <button type="button" className="font-medium text-accent-foreground underline underline-offset-4" onClick={() => setAdjusting(true)}>record the difference</button>. It won’t count as income or spending.</p>
            )}
          </>
        )}
        <FormError error={save.error} />
        <Button type="submit" busy={save.isPending} disabled={difference !== 0}>{difference === 0 ? 'Mark as checked' : bank === null ? 'Enter the bank’s balance' : 'Not matching yet'}</Button>
      </form>
    </Dialog>
  );
}
