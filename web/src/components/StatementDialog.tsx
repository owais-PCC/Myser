import { ArrowDownLeft, ArrowUpRight, CircleCheck, FileUp, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type BankColumns, type BankFile } from '@/api/client';
import { useBankPreview, useBooks, useWrite } from '@/api/queries';
import { cn } from '@/lib/cn';
import { showDate } from '@/lib/dates';
import { money } from '@/lib/money';
import { isPdf, PasswordNeeded, wordsOfPdf } from '@/lib/pdf';
import { accountOptions, isWallet } from './accountOptions';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { FormError, Input } from './ui/form';
import { Segments, Skeleton } from './ui/misc';
import { Select } from './ui/select';

const LAST = 'myser.last-statement';

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

/** Chooses a bank's file, shows how it was understood, and brings in its lines. */
export function StatementDialog({ account: wanted, onDone, onClose }: { account?: string; onDone: (account: string) => void; onClose: () => void }) {
  const { entity, accounts } = useBooks();
  const wallets = accounts.filter((a) => isWallet(a) && !a.archived);
  const last = localStorage.getItem(`${LAST}.${entity.id}`);
  const first = [wanted, last].map((id) => wallets.find((a) => a.id === id)).find(Boolean) ?? wallets.find((a) => a.subtype === 'bank' && a.currency === entity.base_currency) ?? wallets.find((a) => a.subtype === 'bank') ?? wallets.find((a) => a.subtype === 'credit_card') ?? wallets[0];
  const [account, setAccount] = useState(first?.id ?? '');
  const [file, setFile] = useState<{ key: string; name: string; content: string }>();
  const [columns, setColumns] = useState<BankColumns>();
  const [adjusting, setAdjusting] = useState(false);
  const [all, setAll] = useState<boolean>();
  const [locked, setLocked] = useState<{ name: string; bytes: Uint8Array; wrong: boolean }>();
  const [password, setPassword] = useState('');
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [key, setKey] = useState(newKey);

  const body: BankFile | undefined = file && { account_id: account, file_name: file.name, content: file.content, columns };
  const query = useBankPreview(entity.id, file && body ? { key: file.key, body } : undefined);
  const preview = file && !query.error ? query.data : undefined;
  const currency = accounts.find((a) => a.id === account)?.currency ?? entity.base_currency;
  // The balance someone stated already includes what came before it. If nothing came after, they want the history.
  const takeAll = all ?? (preview ? preview.before_balance === preview.new_lines : true);
  const count = preview ? preview.new_lines - (takeAll ? 0 : preview.before_balance) : 0;

  const save = useWrite(entity.id, () => api.importBankFile(entity.id, {
    ...body!, columns: preview?.columns, after: takeAll ? undefined : preview?.balance_date ?? undefined,
  }, key), (saved) => {
    localStorage.setItem(`${LAST}.${entity.id}`, account);
    toast.success(saved.lines === 1 ? '1 line is ready to review' : `${saved.lines} lines are ready to review`);
    onDone(account);
  });

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    setColumns(undefined);
    setAdjusting(false);
    setAll(undefined);
    setKey(newKey());
    save.reset();
    setFile(undefined);
    setLocked(undefined);
    setPassword('');
    setProblem(undefined);
    if (chosen.size > 20 * 1024 * 1024) return setProblem('This file is over 20 MB. Download a shorter period from your bank.');
    await read(chosen.name.slice(0, 200), new Uint8Array(await chosen.arrayBuffer()));
  }
  async function read(name: string, bytes: Uint8Array, password?: string) {
    setReading(true);
    try {
      const sent = isPdf(bytes) ? new TextEncoder().encode(await wordsOfPdf(bytes, password)) : bytes;
      if (sent.length > 1024 * 1024) return setProblem('This file is over 1 MB. Download a shorter period from your bank.');
      setLocked(undefined);
      setFile({ key: newKey(), name, content: base64(sent) });
    } catch (error) {
      if (error instanceof PasswordNeeded) setLocked({ name, bytes, wrong: error.wrong });
      else setProblem((error as Error).message);
    } finally {
      setReading(false);
    }
  }
  /** What is sent changed, so this is another attempt. */
  function change(patch: Partial<BankColumns>) {
    setColumns({ ...(preview?.columns ?? columns)!, ...patch });
    setKey(newKey());
  }

  const now = preview?.columns;
  const understood = preview && preview.lines > 0;
  const column = (label: string, value: number | null, set: (at: number | null) => void, optional = false) => (
    <Select label={label} value={value ?? ''} onChange={(v) => set(v === '' ? null : Number(v))}>
      <option value="">{optional ? 'None' : 'Choose'}</option>
      {preview!.names.map((name, i) => <option key={i} value={i}>{name}{preview!.examples[i] ? `: ${preview!.examples[i]!.slice(0, 30)}` : ''}</option>)}
    </Select>
  );

  return (
    <Dialog title="Import a bank statement" onClose={onClose} className="sm:max-w-xl">
      <div className="grid gap-4">
        <Select label="Which account is it for?" value={account} onChange={(v) => { setAccount(v); setColumns(undefined); setAll(undefined); setKey(newKey()); }}>
          {accountOptions({ accounts: wallets, type: 'money', entityCurrency: entity.base_currency })}
        </Select>

        <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]); }}
          className={cn('springy flex cursor-pointer items-center gap-4 rounded-2xl border border-dashed border-input p-5 hover:bg-muted has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground', !file && !locked && 'flex-col py-9 text-center', over && 'scale-[1.02] bg-accent')}>
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><FileUp className="size-5" aria-hidden /></span>
          <span className="min-w-0 text-sm">
            <span className="block font-medium wrap-anywhere">{file?.name ?? locked?.name ?? 'Choose the file from your bank'}</span>
            <span className="block text-muted-foreground">{file || locked ? 'Choose another file' : 'Excel, CSV, PDF or OFX, from your bank’s website or app. Choose it here or drop it.'}</span>
          </span>
          <input type="file" className="sr-only" accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf,.ofx,.qfx,application/pdf,text/csv,text/plain,application/x-ofx" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {locked && (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (password) void read(locked.name, locked.bytes, password); }}>
            <Input label="Password of this PDF" type="password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
              error={locked.wrong && !reading ? 'That isn’t the password. Try again.' : null} hint="Your bank sets it, often from your date of birth or ID number. It stays on this device." />
            <Button type="submit" className="justify-self-end" busy={reading} disabled={!password}>Open</Button>
          </form>
        )}
        <FormError error={problem ?? query.error} />

        {((file && !preview && !query.error) || (reading && !locked)) && !problem && <Skeleton className="h-48" />}
        {preview && !problem && (
          <div className="grid gap-4" aria-busy={query.isFetching}>
            {understood ? (
              <>
                <div>
                  <p className="font-medium">{preview.new_lines === 1 ? '1 new line' : `${preview.new_lines} new lines`}, {preview.from === preview.to ? showDate(preview.from!) : `${showDate(preview.from!)} to ${showDate(preview.to!)}`}</p>
                  <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><ArrowDownLeft className="size-4 text-money-in" aria-hidden />{money(preview.in_minor, currency)} in</span>
                    <span className="inline-flex items-center gap-1"><ArrowUpRight className="size-4" aria-hidden />{money(preview.out_minor, currency)} out</span>
                    {preview.lines > preview.new_lines && <span>{preview.lines - preview.new_lines} already here</span>}
                  </p>
                </div>
                <ul className="divide-y rounded-2xl bg-muted/60 px-4 text-sm" aria-label="The first lines of the file">
                  {preview.sample.map((l, i) => (
                    <li key={i} className="flex items-baseline gap-3 py-2.5">
                      <span className="w-24 shrink-0 text-muted-foreground">{showDate(l.date)}</span>
                      <span className="min-w-0 flex-1 truncate">{l.description || 'No description'}</span>
                      <span className={cn('font-medium tabular-nums', l.amount_minor > 0 && 'text-money-in')}>{l.amount_minor > 0 ? '+' : '−'}{money(Math.abs(l.amount_minor), currency)}</span>
                    </li>
                  ))}
                </ul>
                {preview.misfits !== null && (preview.misfits === 0 ? (
                  <p className="flex items-start gap-2 text-sm"><CircleCheck className="mt-0.5 size-4 shrink-0 text-money-in" aria-hidden />Every line fits the running balance{preview.closing && `, which ends at ${money(preview.closing.balance_minor, currency)}`}.</p>
                ) : (
                  <p className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {preview.misfits === 1 ? 'In one place' : `In ${preview.misfits} places`} the lines don’t add up to the balance in the file. Compare them with your statement before you go on.</p>
                ))}
              </>
            ) : <p className="rounded-lg bg-muted px-4 py-3 text-sm">We couldn’t tell which columns hold the date and the amount. Choose them below.</p>}

            {now && !adjusting && understood && (
              <Button variant="link" size="link" className="justify-self-start" onClick={() => setAdjusting(true)}><SlidersHorizontal /> Something looks wrong</Button>
            )}
            {now && (adjusting || !understood) && (
              <fieldset className="grid items-start gap-4 sm:grid-cols-2">
                <legend className="sr-only">What the columns are</legend>
                {column('Date', now.date, (date) => change({ date }))}
                <Select label="Dates such as 03/04 mean" value={now.day_order} onChange={(v) => change({ day_order: v as BankColumns['day_order'] })}>
                  <option value="dmy">3 April (day first)</option>
                  <option value="mdy">March 4 (month first)</option>
                </Select>
                {column('Description', now.description, (description) => change({ description }), true)}
                <Select label="Money in and out" value={now.amount === null ? 'two' : now.by_balance ? 'balance' : now.reversed ? 'reversed' : 'one'} onChange={(v) => change(v === 'two'
                  ? { amount: null, direction: null, reversed: false, by_balance: false } : { amount: now.amount ?? now.money_out ?? now.money_in ?? 0, money_in: null, money_out: null, reversed: v === 'reversed',
                  ...(v === 'balance' ? { by_balance: true, direction: null, balance: now.balance ?? preview.names.length - 1 } : { by_balance: false }) })}>
                  <option value="one">One column, minus is out</option>
                  <option value="reversed">One column, minus is in</option>
                  <option value="balance">One column, the balance tells</option>
                  <option value="two">Two columns</option>
                </Select>
                {column('Balance after each line', now.balance, (balance) => change({ balance, by_balance: now.by_balance && balance !== null }), true)}
                {now.amount === null ? (
                  <>
                    {column('Money out', now.money_out, (money_out) => change({ money_out }))}
                    {column('Money in', now.money_in, (money_in) => change({ money_in }))}
                  </>
                ) : (
                  <>
                    {column('Amount', now.amount, (amount) => change({ amount: amount ?? now.amount }))}
                    {column('Says debit or credit', now.direction, (direction) => change({ direction }), true)}
                  </>
                )}
              </fieldset>
            )}

            {understood && preview.before_balance > 0 && preview.balance_date && (
              <div className="grid gap-3 rounded-2xl bg-accent/60 p-4 text-sm">
                <p>
                  {preview.before_balance === preview.new_lines ? 'All of these are' : preview.before_balance === 1 ? '1 of these is' : `${preview.before_balance} of these are`} from
                  up to {showDate(preview.balance_date)}, the day you set this account’s balance. That balance already includes them.
                </p>
                <Segments label="Lines from before" value={takeAll ? 'take' : 'leave'} onChange={(v) => { setAll(v === 'take'); setKey(newKey()); }} options={[{ value: 'leave', label: 'Leave out' }, { value: 'take', label: 'Bring in too' }]} />
                {takeAll && <p className="text-muted-foreground">Adding them changes the balance, so set it again when you’re done.</p>}
              </div>
            )}
          </div>
        )}
        <FormError error={save.error} />
        {preview && !problem && (
          <Button busy={save.isPending} disabled={!count || query.isFetching} onClick={() => save.mutate(undefined)}>
            {!understood ? 'Choose the columns first' : !count ? 'Nothing new in this file' : count === 1 ? 'Bring in 1 line' : `Bring in ${count} lines`}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
