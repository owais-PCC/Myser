import { ArrowLeftRight, Check, CheckCheck, Ellipsis, EyeOff, FileUp, Landmark, Scale, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type Account, type BankCheck, type BankImport, type BankLine, type BankSettleLine } from '@/api/client';
import { useBankChecks, useBankImports, useBankLines, useBooks, useWrite } from '@/api/queries';
import { accountOptions } from '@/components/accountOptions';
import { BankCheckDialog } from '@/components/BankCheckDialog';
import { StatementDialog } from '@/components/StatementDialog';
import { TransactionDialog } from '@/components/TransactionDialog';
import { Button } from '@/components/ui/button';
import { Confirm, Dialog } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/form';
import { Card, CategoryIcon, Empty, LoadError, Segments, Skeleton, Title } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { showDate } from '@/lib/dates';
import { money } from '@/lib/money';

/** The server takes this many lines at a time. */
const AT_ONCE = 8;
/** What someone chose on this page, instead of what was suggested. */
type Choice = { category?: string; /** What was suggested is wrong. */ refused?: boolean };
type Form = { line: BankLine; kind: 'expense' | 'income' | 'transfer' };

const KIND = { expense: 'Expense', income: 'Income', transfer: 'Transfer', payment: 'Payment' };
const signed = (l: BankLine) => `${l.amount_minor > 0 ? '+' : '−'}${money(Math.abs(l.amount_minor), l.currency)}`;

/** Lines of bank statements: what is still to go through, and what was decided. */
export function Bank() {
  const { entity, accounts, canPost } = useBooks();
  const [params, setParams] = useSearchParams();
  const imports = useBankImports(entity.id);
  const state = params.get('show') === 'done' ? 'done' : 'open';
  const used = accounts.filter((a) => imports.data?.data.some((i) => i.account_id === a.id));
  const account = accounts.find((a) => a.id === params.get('account')) ?? (used.length === 1 ? used[0] : undefined);
  const [removing, setRemoving] = useState<BankImport>();
  const checks = useBankChecks(entity.id);
  const [checking, setChecking] = useState<Account>();
  const importing = params.has('import') && canPost;
  const set = (name: string, value?: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(name, value); else next.delete(name);
    return next;
  }, { replace: true });
  const waiting = imports.data?.open.filter((o) => !account || o.account_id === account.id).reduce((n, o) => n + o.lines, 0) ?? 0;

  return (
    <div className="grid gap-4">
      <Title actions={canPost && <Button onClick={() => set('import', '1')}><FileUp /> Import statement</Button>}>Bank</Title>
      {imports.error && !imports.data ? <Card><LoadError error={imports.error} retry={() => void imports.refetch()} /></Card>
        : !imports.data ? <Skeleton className="h-64" />
        : !imports.data.data.length ? (
          <Card className="grid justify-items-center gap-4 px-6 py-14 text-center">
            <span className="grid size-16 place-items-center rounded-2xl bg-accent text-accent-foreground"><Landmark className="size-7" aria-hidden /></span>
            <h2 className="text-xl font-semibold tracking-tight">Let your bank do the typing</h2>
            <p className="max-w-md text-sm text-muted-foreground">Download a statement from your bank as Excel, CSV, PDF or OFX and bring it in here. Myserly finds what you already entered, suggests a category for the rest, and you confirm. Nothing is added to your books until you do.</p>
            {canPost && <Button onClick={() => set('import', '1')}><FileUp /> Choose a file</Button>}
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Segments label="Show" value={state} onChange={(v) => set('show', v === 'done' ? v : undefined)}
                options={[{ value: 'open', label: waiting ? `To review (${waiting})` : 'To review' }, { value: 'done', label: 'Done' }]} />
              {used.length > 1 && (
                <Select label={<span className="sr-only">Account</span>} className="w-full sm:w-56" value={account?.id ?? ''} onChange={(v) => set('account', v || undefined)}>
                  <option value="">All accounts</option>
                  {used.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              )}
            </div>
            <Lines key={`${entity.id} ${account?.id} ${state}`} account={account} state={state} named={used.length > 1 && !account} onCheck={setChecking} />
            <Card>
              <h2 className="px-5 pt-4 text-sm font-semibold">Do your books match the bank?</h2>
              <ul className="divide-y">
                {(account ? [account] : used).map((a) => <Checked key={a.id} account={a} check={checks.data?.data.find((c) => c.account_id === a.id)} onCheck={canPost && !a.archived ? () => setChecking(a) : undefined} />)}
              </ul>
            </Card>
            <Card>
              <details>
                <summary className="px-5 py-4 text-sm font-semibold">Imported files</summary>
                <ul className="divide-y border-t">
                  {imports.data.data.filter((i) => !account || i.account_id === account.id).map((i) => (
                    <li key={i.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{i.file_name}</p>
                        <p className="text-muted-foreground">{accounts.find((a) => a.id === i.account_id)?.name} · {showDate(i.created_at.slice(0, 10))} · {i.lines === 1 ? '1 line' : `${i.lines} lines`}{i.open > 0 && `, ${i.open} to review`}</p>
                      </div>
                      {canPost && i.open > 0 && <Button variant="ghost" size="sm" aria-label={`Take back ${i.file_name}`} onClick={() => setRemoving(i)}>Take back</Button>}
                    </li>
                  ))}
                </ul>
              </details>
            </Card>
          </>
        )}
      {importing && (
        <StatementDialog account={account?.id} onClose={() => set('import')} onDone={(id) => setParams({ account: id }, { replace: true })} />
      )}
      {checking && imports.data && (
        <BankCheckDialog account={checking} imports={imports.data.data} onClose={() => setChecking(undefined)}
          onReview={() => { setChecking(undefined); setParams({ account: checking.id }, { replace: true }); }} />
      )}
      {removing && <TakeBack item={removing} onClose={() => setRemoving(undefined)} />}
    </div>
  );
}

/** The last day on which an account agreed with the bank, and whether it still does. */
function Checked({ account, check, onCheck }: { account: Account; check?: BankCheck; onCheck?: () => void }) {
  const off = check?.difference_minor ?? 0;
  const Icon = !check ? Scale : off ? TriangleAlert : Check;
  return (
    <li className="flex items-center gap-3 px-5 py-3.5 text-sm">
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-[0.875rem]', check && !off ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground')}><Icon className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{account.name}</p>
        <p className="text-muted-foreground">{!check ? 'Not checked yet' : off ? `Matched on ${showDate(check.date)}, but something up to that day changed by ${money(Math.abs(off), account.currency)} since` : `Matches up to ${showDate(check.date)}`}</p>
      </div>
      {onCheck && <Button size="sm" variant="outline" aria-label={`Check ${account.name}`} onClick={onCheck}>Check</Button>}
    </li>
  );
}

function TakeBack({ item, onClose }: { item: BankImport; onClose: () => void }) {
  const { entity } = useBooks();
  const remove = useWrite(entity.id, () => api.removeBankImport(entity.id, item.id), () => { toast.success('File taken back'); onClose(); });
  return (
    <Confirm title="Take back this file?" action="Take back" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={onClose}>
      Its lines that aren’t in your books disappear from here. What you already added or matched stays. You can import the file again.
    </Confirm>
  );
}

function Lines({ account, state, named, onCheck }: { account?: Account; state: 'open' | 'done'; named: boolean; onCheck: (account: Account) => void }) {
  const { entity, accounts, canPost } = useBooks();
  const query = useBankLines(entity.id, { account_id: account?.id, state });
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; of: number }>();
  const [form, setForm] = useState<Form>();
  const [asking, setAsking] = useState<BankLine>();
  const lines = query.data?.pages.flatMap((p) => p.data) ?? [];

  /** What a line becomes with one tap, if that is known. */
  const ready = (l: BankLine): BankSettleLine | undefined => {
    const choice = choices[l.id] ?? {};
    if (l.suggestion.transaction && !choice.refused) return { id: l.id, transaction_id: l.suggestion.transaction.id };
    if (l.suggestion.document && !choice.refused) return undefined;
    const category = choice.category ?? l.suggestion.category_id;
    return category && l.currency === entity.base_currency ? { id: l.id, category_id: category, payee: l.payee } : undefined;
  };
  const sure = lines.filter((l) => !gone.has(l.id) && (!l.suggestion.transaction || l.suggestion.sure || choices[l.id]?.refused)).flatMap((l) => ready(l) ?? []);

  /** A category also fills in the other lines of the same shop that have none yet. */
  const choose = (line: BankLine, patch: Choice) => setChoices((old) => {
    const next = { ...old, [line.id]: { ...old[line.id], ...patch } };
    for (const other of patch.category ? lines : []) {
      if (other.id !== line.id && other.payee === line.payee && other.amount_minor > 0 === line.amount_minor > 0 && !old[other.id]?.category && !other.suggestion.category_id) {
        next[other.id] = { ...old[other.id], category: patch.category };
      }
    }
    return next;
  });

  const hide = (ids: string[], hidden: boolean) => setGone((old) => {
    const next = new Set(old);
    for (const id of ids) if (hidden) next.add(id); else next.delete(id);
    return next;
  });
  const settle = useWrite(entity.id, async (chosen: BankSettleLine[]) => {
    for (let i = 0; i < chosen.length; i += AT_ONCE) {
      const part = chosen.slice(i, i + AT_ONCE);
      if (chosen.length > AT_ONCE) setProgress({ done: i, of: chosen.length });
      hide(part.map((l) => l.id), true);
      try {
        // A line can only be recorded once, whatever the key, so trying again is safe.
        await api.settleBankLines(entity.id, part, newKey());
      } catch (error) {
        hide(part.map((l) => l.id), false);
        throw error;
      } finally {
        setProgress(undefined);
      }
    }
    return chosen;
  }, (done) => {
    const added = done.filter((l) => l.category_id).length;
    toast.success([added && `${added} added`, done.length - added && `${done.length - added} matched`].filter(Boolean).join(', '));
  });
  const single = useWrite(entity.id, async ({ line, run }: { line: BankLine; run: () => Promise<unknown>; message: string }) => {
    hide([line.id], true);
    try {
      await run();
    } catch (error) {
      hide([line.id], false);
      throw error;
    }
  });
  const act = (line: BankLine, message: string, run: () => Promise<unknown>) => single.mutate({ line, message, run }, { onSuccess: () => { toast.success(message); } });
  const busy = settle.isPending || single.isPending;

  if (query.error && !query.data) return <Card><LoadError error={query.error} retry={() => void query.refetch()} /></Card>;
  if (!query.data) return <Skeleton className="h-96" />;
  if (!lines.length) {
    return (
      <Card>
        {state === 'done' ? <Empty title="Nothing here yet">Lines you add, match or ignore are listed here, and can be undone.</Empty> : (
          <div className="grid justify-items-center gap-3 px-6 py-12 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-accent text-accent-foreground"><CheckCheck className="size-6" aria-hidden /></span>
            <p className="font-medium">Everything is dealt with</p>
            {account && (
              <>
                <p className="max-w-sm text-sm text-muted-foreground">Your books say {account.name} {account.type === 'liability' ? 'owes' : 'has'} {money(account.balance_minor, account.currency)}. Does your bank say the same?</p>
                {canPost && !account.archived && <Button size="sm" onClick={() => onCheck(account)}><Scale /> Check the balance</Button>}
              </>
            )}
          </div>
        )}
      </Card>
    );
  }
  const working = settle.isPending && settle.variables.length > 1;
  return (
    <>
      {state === 'open' && canPost && (sure.length > 1 || working) && (
        <Card className="relative overflow-hidden bg-dock text-white">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="font-medium">{working ? 'Adding…' : `${sure.length} lines are ready`}</p>
              <p className="text-sm text-white/75">Already in your books, or a category is chosen. Check them, then confirm them together.</p>
            </div>
            <Button className="bg-white text-black hover:bg-white/85" busy={working} disabled={busy} onClick={() => settle.mutate(sure)}><CheckCheck /> {working ? 'Confirming' : `Confirm ${sure.length}`}</Button>
          </div>
          {progress && <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15"><div className="h-full bg-white transition-[width] duration-500" style={{ width: `${(progress.done / progress.of) * 100}%` }} /></div>}
        </Card>
      )}
      <FormError error={settle.error ?? single.error} />
      <Card aria-busy={query.isFetching}>
        <ul>
          {lines.map((line) => (
            <li key={line.id} className={cn('folds grid grid-rows-[1fr] border-t first:border-t-0', gone.has(line.id) && 'grid-rows-[0fr] border-transparent opacity-0')} inert={gone.has(line.id)}>
              <div className="overflow-hidden">
                <div className="grid items-center gap-x-5 gap-y-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                  <div className="flex min-w-0 items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{line.payee}</p>
                      <p className="text-sm text-muted-foreground wrap-anywhere">{showDate(line.date)}{named && ` · ${accounts.find((a) => a.id === line.account_id)?.name}`}{line.description.toLowerCase() !== line.payee.toLowerCase() && ` · ${line.description}`}</p>
                    </div>
                    <span className={cn('shrink-0 font-semibold tabular-nums', line.amount_minor > 0 && 'text-money-in')}>{signed(line)}</span>
                  </div>
                  {state === 'done' ? <Decided line={line} busy={busy} onUndo={() => act(line, line.state === 'added' ? 'Undone. It no longer counts in your books.' : 'Back to review', () => api.reopenBankLine(entity.id, line.id))} />
                    : canPost && <Decide line={line} choice={choices[line.id] ?? {}} busy={busy} onChoose={(patch) => choose(line, patch)}
                      onMore={() => setAsking(line)} onConfirm={() => {
                        const chosen = ready(line);
                        if (chosen) settle.mutate([chosen]);
                        else setForm({ line: { ...line, suggestion: { sure: false, category_id: choices[line.id]?.category ?? line.suggestion.category_id } }, kind: line.amount_minor < 0 ? 'expense' : 'income' });
                      }} onPay={(id) => act(line, 'Payment recorded', () => api.createPayment(entity.id, {
                        date: line.date, account_id: line.account_id, documents: [{ document_id: id, amount_minor: Math.abs(line.amount_minor) }], bank_line_id: line.id,
                      }, newKey()))} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {query.hasNextPage && <div className="border-t p-4 text-center"><Button variant="outline" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Show more</Button></div>}
      </Card>
      {asking && (
        <Dialog title={asking.payee} onClose={() => setAsking(undefined)} className="sm:max-w-md">
          <p className="mb-2 text-sm text-muted-foreground wrap-anywhere">{asking.description} · {signed(asking)}</p>
          <ul>
            {([
              ['Transfer', asking.amount_minor < 0 ? 'It went to another account of yours' : 'It came from another account of yours', ArrowLeftRight, () => setForm({ line: asking, kind: 'transfer' })],
              ['Add with details', 'Split it, attach a receipt, change the name or date', SlidersHorizontal, () => setForm({ line: asking, kind: asking.amount_minor < 0 ? 'expense' : 'income' })],
              ['Ignore', 'It doesn’t belong in these books', EyeOff, () => act(asking, 'Ignored', () => api.ignoreBankLine(entity.id, asking.id))],
            ] as const).map(([label, text, Icon, run]) => (
              <li key={label}>
                <button type="button" aria-label={`${label}: ${text}`} className="springy flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-muted" onClick={() => { setAsking(undefined); run(); }}>
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="size-5" aria-hidden /></span>
                  <span><span className="block font-medium">{label}</span><span className="block text-sm text-muted-foreground">{text}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {form && <TransactionDialog {...form} onClose={() => setForm(undefined)} />}
    </>
  );
}

/** What an open line probably is, and the button that says so. */
function Decide({ line, choice, busy, onChoose, onConfirm, onPay, onMore }: {
  line: BankLine; choice: Choice; busy: boolean; onChoose: (patch: Choice) => void; onConfirm: () => void; onPay: (document: string) => void; onMore: () => void;
}) {
  const { accounts } = useBooks();
  const { transaction, sure, document, category_id } = line.suggestion;
  const category = choice.category ?? category_id ?? '';
  const about = `${line.payee}, ${showDate(line.date)}, ${signed(line)}`;
  const known = !choice.refused && (transaction ? { title: sure ? 'In your books' : 'Is it this one?', text: `${transaction.label ?? KIND[transaction.kind]}, ${showDate(transaction.date)}`, action: 'Match', run: onConfirm }
    : document ? { title: `${document.type === 'invoice' ? 'Pays invoice' : 'Pays bill'} ${document.number ?? ''}`, text: document.contact_name, action: 'Record', run: () => onPay(document.id) } : undefined);
  return (
    <div className="flex min-w-0 items-center gap-2">
      {known ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-sm text-accent-foreground">
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{known.title}</p><p className="truncate">{known.text}</p></div>
          <button type="button" className="shrink-0 rounded-full px-2 py-1 text-xs underline-offset-4 hover:underline" aria-label={`Not this: ${about}`} onClick={() => onChoose({ refused: true })}>Not this</button>
        </div>
      ) : (
        <Select label={<span className="sr-only">Category for {about}</span>} className="flex-1 gap-0" value={category} onChange={(v) => onChoose({ category: v })}>
          <option value="">Choose a category</option>
          {accountOptions({ accounts, type: line.amount_minor < 0 ? 'expense' : 'income', selected: category })}
        </Select>
      )}
      <Button size="sm" variant={(known && (sure || document)) || (!known && category) ? 'default' : 'outline'} disabled={busy || (!known && !category)} aria-label={`${known ? known.action : 'Add'} ${about}`} onClick={known ? known.run : onConfirm}>{known ? known.action : 'Add'}</Button>
      <Button size="icon" variant="ghost" disabled={busy} aria-label={`More for ${about}`} onClick={onMore}><Ellipsis /></Button>
    </div>
  );
}

function Decided({ line, busy, onUndo }: { line: BankLine; busy: boolean; onUndo: () => void }) {
  const { accounts, canPost } = useBooks();
  const entry = line.transaction;
  const category = accounts.find((a) => a.id === entry?.category_id);
  return (
    <div className="flex min-w-0 items-center gap-3 text-sm">
      {line.state === 'ignored' ? <span className="grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-muted text-muted-foreground"><EyeOff className="size-4" aria-hidden /></span>
        : category ? <CategoryIcon icon={category.icon} color={category.color} /> : <span className="grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-accent text-accent-foreground"><Check className="size-4" aria-hidden /></span>}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{{ open: '', added: 'Added', matched: 'Matched', ignored: 'Ignored' }[line.state]}</p>
        <p className="truncate text-muted-foreground">{entry ? category?.name ?? KIND[entry.kind] : 'Not in your books'}{line.state === 'matched' && entry && `, ${showDate(entry.date)}`}</p>
      </div>
      {canPost && <Button size="sm" variant="ghost" disabled={busy} aria-label={`Undo ${line.payee}, ${showDate(line.date)}`} onClick={onUndo}>Undo</Button>}
    </div>
  );
}
