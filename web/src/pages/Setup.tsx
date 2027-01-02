import { useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Banknote, BriefcaseBusiness, Calculator, CreditCard, Eye, FileText, GraduationCap, House, Landmark, LockKeyhole, Pencil, Plus, Repeat, Sparkles, Store, User, Users, WalletCards, Wifi, X } from 'lucide-react';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type Account, type AccountCreate, type Me, type RecurringRule, type SetupStep } from '@/api/client';
import { BooksContext, rightsIn, useAccounts, useBooks, useInvites, useMembers, useRecurring, useSetup, useWrite } from '@/api/queries';
import { AccountDialog, kindLabel } from '@/components/AccountDialogs';
import { isCategory, isWallet } from '@/components/accountOptions';
import { InviteDialog } from '@/components/Members';
import { STEPS } from '@/components/SetupList';
import { Stage } from '@/components/Stage';
import { TransactionDialog } from '@/components/TransactionDialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError, Input, Textarea } from '@/components/ui/form';
import { Card, CategoryIcon, LoadError, Skeleton } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { today } from '@/lib/dates';
import { money, toMinor, toText } from '@/lib/money';
import { every, planned } from '@/lib/recurring';

/** Leads through setting up the books, one thing at a time (ADR-048). Everything can be skipped: the overview keeps what is left. */
export function Setup({ me }: { me: Me }) {
  const { entityId = '' } = useParams();
  const entity = me.entities.find((e) => e.id === entityId);
  const rights = entity && rightsIn(entity);
  const accounts = useAccounts(entityId);
  const setup = useSetup(entityId, rights?.canManage);
  if (!entity) return <Navigate to="/open" replace />;
  if (!rights!.canManage) return <Navigate to={`/e/${entity.id}`} replace />;
  const error = accounts.error ?? setup.error;
  if (!accounts.data || !setup.data) {
    return <main className="grid min-h-dvh place-content-center" aria-busy={!error}>{error ? <LoadError error={error} retry={() => { void accounts.refetch(); void setup.refetch(); }} /> : <Skeleton className="size-12" />}</main>;
  }
  return <BooksContext value={{ me, entity, accounts: accounts.data, ...rights! }}><Wizard steps={setup.data.steps.filter((s) => s.id in STEPS)} /></BooksContext>;
}

type StepProps = { top: ReactNode; done: boolean; next: () => void };
const PAGES: Record<SetupStep, (props: StepProps) => ReactNode> = {
  accounts: Places, balances: Balances, invoice_details: BusinessDetails, budget: Budget, people: People, recurring: Regular, first_entry: FirstEntry,
};

/** The step is in the address, so the browser's Back button goes to the one before. */
function Wizard({ steps }: { steps: { id: SetupStep; done: boolean }[] }) {
  const { entity } = useBooks();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const asked = params.get('step');
  const at = steps.findIndex((s) => s.id === asked);
  useEffect(() => { scrollTo(0, 0); }, [asked]);
  if (asked === 'done') return <Done left={steps.filter((s) => !s.done).length} />;
  if (at < 0) return <Navigate to={`?step=${(steps.find((s) => !s.done) ?? steps[0])?.id ?? 'done'}`} replace />;
  const Page = PAGES[steps[at]!.id];
  const icon = 'grid size-10 place-items-center rounded-full hover:bg-muted';
  const top = (
    <div className="-mx-2 flex items-center gap-2">
      {at > 0 ? <Link to={`?step=${steps[at - 1]!.id}`} className={icon} aria-label="Back"><ArrowLeft className="size-5" /></Link> : <span className="size-10" />}
      <div role="img" aria-label={`Step ${at + 1} of ${steps.length}`} className="flex flex-1 gap-1.5">
        {steps.map((s, i) => <span key={s.id} className={cn('h-1.5 flex-1 rounded-full transition-colors', i <= at ? 'bg-accent-foreground' : 'bg-foreground/12')} />)}
      </div>
      <Link to={`/e/${entity.id}`} className={icon} aria-label="Do this later"><X className="size-5" /></Link>
    </div>
  );
  return <Page key={asked} top={top} done={steps[at]!.done} next={() => navigate(`?step=${steps[at + 1]?.id ?? 'done'}`)} />;
}

/** A step: what it is about on the light, and what to do next to it. The buttons always stay in sight. */
function Step({ title, text, top, next, save, busy, skip, error, children }:
  { title: string; text: string; top: ReactNode; next: () => void; /** What the main button does first. Without it, the button only goes on. */ save?: () => void; busy?: boolean; /** Nothing was entered yet, so going on is skipping. */ skip: boolean; error?: unknown; children: ReactNode }) {
  return (
    <Stage title={title} text={text} step={title}>
      <form noValidate className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (save) save(); else if (!skip) next(); }}>
        {top}
        {children}
        <div className="sticky bottom-0 -mx-1 grid gap-2 bg-background px-1 pt-3 pb-4">
          <FormError error={error} />
          {save ? <Button type="submit" busy={busy}>Save and continue</Button> : !skip && <Button type="submit">Continue</Button>}
          {skip && <Button variant="outline" disabled={busy} onClick={next}>Skip for now</Button>}
        </div>
      </form>
    </Stage>
  );
}

/** A large button with what it adds. */
function Tile({ icon: Icon, title, about, ...props }: { icon: typeof Store; title: string; about: string } & Omit<ComponentProps<'button'>, 'title' | 'children' | 'className'>) {
  return (
    <button type="button" className="springy flex w-full items-center gap-4 rounded-2xl bg-card p-3.5 text-left shadow-lift hover:bg-muted" {...props}>
      <span className="grid size-12 shrink-0 place-items-center rounded-[1.0625rem] bg-accent text-accent-foreground"><Icon className="size-5" aria-hidden /></span>
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{about}</span></span>
      <Plus className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}
const List = ({ children }: { children: ReactNode }) => <Card className="p-2"><ul>{children}</ul></Card>;
const Quiet = ({ icon: Icon, children }: { icon?: typeof Store; children: ReactNode }) => <p className="flex gap-2.5 text-sm text-muted-foreground">{Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}{children}</p>;

/** What people call the money they have, without loans and the like. */
const useMoney = () => useBooks().accounts.filter((a) => isWallet(a) && !a.archived && ['bank', 'cash', 'wallet', 'credit_card'].includes(a.subtype));
const ICONS: Record<string, typeof Store> = { bank: Landmark, wallet: WalletCards, credit_card: CreditCard, cash: Banknote };
const PlaceIcon = ({ account }: { account: Account }) => {
  const Icon = ICONS[account.subtype] ?? Landmark;
  return account.icon ? <CategoryIcon icon={account.icon} color={account.color} /> : <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-accent text-accent-foreground"><Icon className="size-4.5" /></span>;
};

type Place = 'bank' | 'wallet' | 'credit_card' | 'cash';

function Places({ done, ...step }: StepProps) {
  const { entity } = useBooks();
  const places = useMoney();
  const [adding, setAdding] = useState<Place>();
  const [editing, setEditing] = useState<Account>();
  return (
    <Step {...step} title="Where do you keep your money?" text="Add every place. With each expense you choose where the money came from, so you always know how much is where." skip={!done && places.length < 2}>
      <List>
        {places.map((a) => (
          <li key={a.id}>
            <button type="button" aria-label={`Edit ${a.name}`} className="springy flex w-full items-center gap-3 rounded-lg p-2.5 text-left text-sm hover:bg-muted" onClick={() => setEditing(a)}>
              <PlaceIcon account={a} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.name}</span>{kindLabel(a) !== a.name && <span className="block text-muted-foreground">{kindLabel(a)}</span>}</span>
              <Pencil className="mr-1 size-4 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </List>
      <div className="grid gap-2.5">
        <Tile icon={Landmark} title="Bank account" about="Choose your bank or type its name" onClick={() => setAdding('bank')} />
        <Tile icon={WalletCards} title="Mobile wallet" about={entity.country === 'PK' ? 'Easypaisa, JazzCash, NayaPay, …' : 'PayPal, Wise, …'} onClick={() => setAdding('wallet')} />
        <Tile icon={CreditCard} title="Credit card" about="Counts as money you owe" onClick={() => setAdding('credit_card')} />
        <Tile icon={Banknote} title="More cash" about="Savings at home or a shop till, for example" onClick={() => setAdding('cash')} />
      </div>
      {adding && <PlaceDialog kind={adding} taken={places.map((a) => a.name)} onClose={() => setAdding(undefined)} />}
      {editing && <AccountDialog account={editing} onClose={() => setEditing(undefined)} />}
    </Step>
  );
}

/** Names to choose instead of typing them, in the countries we know best. Same as in the phone app. */
const BANKS: Record<string, string[]> = {
  PK: ['Meezan Bank', 'HBL', 'UBL', 'MCB Bank', 'Bank Alfalah', 'Allied Bank', 'Bank Al Habib', 'Faysal Bank', 'Askari Bank', 'Standard Chartered'],
  AU: ['CommBank', 'Westpac', 'ANZ', 'NAB', 'ING', 'Macquarie', 'Bendigo Bank'],
};
const WALLETS: Record<string, string[]> = { PK: ['Easypaisa', 'JazzCash', 'NayaPay', 'SadaPay'], AU: ['PayPal', 'Wise'] };
const WORDS: Record<Place, [title: string, hint: string]> = {
  bank: ['Which bank?', 'The name of your bank'], wallet: ['Which wallet?', 'The name of the wallet'], credit_card: ['Which credit card?', 'The bank or the card’s name'], cash: ['Where is this cash?', 'Savings at home'],
};

function PlaceDialog({ kind, taken, onClose }: { kind: Place; taken: string[]; onClose: () => void }) {
  const { entity } = useBooks();
  const [name, setName] = useState('');
  const [checked, setChecked] = useState(false);
  const [key] = useState(newKey);
  const known = ((kind === 'wallet' ? WALLETS : kind === 'cash' ? {} : BANKS)[entity.country] ?? []).filter((n) => !taken.includes(n));
  const add = useWrite(entity.id, (name: string) => api.createAccount(entity.id, { type: kind === 'credit_card' ? 'liability' : 'asset', subtype: kind as AccountCreate['subtype'], name, currency: entity.base_currency }, key), (a) => {
    toast.success(`${a.name} added`);
    onClose();
  });
  const [title, hint] = WORDS[kind];
  return (
    <Dialog title={title} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (name.trim()) add.mutate(name.trim()); }}>
        {known.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {known.map((n) => <Button key={n} size="sm" variant="outline" disabled={add.isPending} onClick={() => { const full = kind === 'credit_card' ? `${n} card` : n; setName(full); add.mutate(full); }}>{n}</Button>)}
          </div>
        )}
        <Input label={known.length ? 'Or type a name' : 'Name'} value={name} maxLength={100} autoFocus={!known.length} placeholder={hint} onChange={(e) => setName(e.target.value)} error={checked && !name.trim() ? 'Enter a name' : null} />
        <p className="text-sm text-muted-foreground">The name is enough. Myserly isn’t connected to your bank and never asks for its password.</p>
        <FormError error={add.error} />
        <Button type="submit" busy={add.isPending} className="justify-self-end">Add</Button>
      </form>
    </Dialog>
  );
}

const amountProps = { inputMode: 'decimal', autoComplete: 'off', placeholder: '0', maxLength: 20 } as const;

function Balances({ done, next, top }: StepProps) {
  const { entity } = useBooks();
  const base = entity.base_currency;
  const places = useMoney();
  const startOf = (a: Account) => (a.balance_confirmed_at ? toText(a.balance_minor, a.currency) : '');
  /** Both by account: what is in it, and for another currency, what that is worth. */
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [worth, setWorth] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  // The same key for every attempt to save the same amount.
  const [keys] = useState(() => new Map<string, string>());
  const textOf = (a: Account) => amounts[a.id] ?? startOf(a);
  const changed = places.filter((a) => textOf(a).trim() && textOf(a) !== startOf(a));
  const save = useWrite(entity.id, async () => {
    // One after the other, so that after a failure only the rest is sent again.
    for (const a of changed) {
      const what = `${a.id} ${textOf(a)} ${worth[a.id] ?? ''}`;
      if (!keys.has(what)) keys.set(what, newKey());
      await api.setBalance(entity.id, a.id, { date: today(entity.timezone), balance_minor: toMinor(textOf(a), a.currency)!, base_balance_minor: a.currency === base ? undefined : toMinor(worth[a.id] ?? '', base)! }, keys.get(what)!);
    }
  }, next);
  const bad = changed.some((a) => toMinor(textOf(a), a.currency) === null || (a.currency !== base && toMinor(worth[a.id] ?? '', base) === null));
  const wrong = (text: string, currency: string) => (checked && toMinor(text, currency) === null ? 'Enter an amount. Zero is fine.' : null);
  const total = places.reduce((sum, a) => (a.currency === base ? sum + (a.type === 'liability' ? -1 : 1) * (toMinor(textOf(a), base) ?? 0) : sum), 0);
  return (
    <Step top={top} next={next} title="How much is in each right now?" text="This is the amount you currently have in each place. You can skip this, but your balances and reports are only accurate once Myserly knows where you start."
      skip={!done && !changed.length} busy={save.isPending} error={save.error} save={changed.length ? () => { setChecked(true); if (!bad) save.mutate(undefined); } : undefined}>
      {places.map((a) => (
        <div key={a.id} className="flex items-start gap-3">
          <span className="mt-7"><PlaceIcon account={a} /></span>
          <div className="grid flex-1 gap-3">
            <Input label={`${a.name}${a.type === 'liability' ? ': what you owe' : ''} (${a.currency})`} value={textOf(a)} {...amountProps} inputMode="text" onChange={(e) => setAmounts({ ...amounts, [a.id]: e.target.value })} error={changed.includes(a) ? wrong(textOf(a), a.currency) : null} />
            {a.currency !== base && changed.includes(a) && <Input label={`Worth in ${base}`} value={worth[a.id] ?? ''} {...amountProps} onChange={(e) => setWorth({ ...worth, [a.id]: e.target.value })} error={wrong(worth[a.id] ?? '', base)} />}
          </div>
        </div>
      ))}
      {places.length > 1 && <p className="flex justify-between gap-3 border-t pt-4 font-medium"><span>Together</span><span className="tabular-nums">{money(total, base)}</span></p>}
      <Quiet>This isn’t counted as income. Any amount can be corrected later under Accounts.</Quiet>
    </Step>
  );
}

/** What invoices show, and whether tax is added. */
function BusinessDetails({ done, next, top }: StepProps) {
  const { entity } = useBooks();
  const client = useQueryClient();
  const [details, setDetails] = useState(entity.invoice_details ?? '');
  const [number, setNumber] = useState(entity.tax_number ?? '');
  const [registered, setRegistered] = useState(entity.tax_registered);
  const tax = entity.country === 'AU' ? 'GST' : 'sales tax';
  const empty = !details.trim() && !number.trim() && !registered;
  const save = useWrite(entity.id, () => api.updateEntity(entity.id, { invoice_details: details.trim() || null, tax_number: number.trim() || null, tax_registered: registered }), () => {
    void client.invalidateQueries({ queryKey: ['me'] });
    next();
  });
  return (
    <Step top={top} next={next} title="What should your invoices say?" text={`Customers see this under “${entity.name}” on every invoice and estimate.`} skip={!done && empty} busy={save.isPending} error={save.error} save={empty ? undefined : () => save.mutate(undefined)}>
      <Textarea label="Your business details" rows={4} value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} hint="Address, phone, and the bank account to pay into, for example." />
      <Input label={entity.country === 'AU' ? 'ABN' : 'Tax number (optional)'} value={number} maxLength={50} onChange={(e) => setNumber(e.target.value)} />
      <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-foreground/6 px-4 py-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent-foreground">
        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={registered} onChange={(e) => setRegistered(e.target.checked)} />
        <span><span className="block font-medium">Registered for {tax}</span><span className="text-muted-foreground">Turn this on only if you charge your customers {tax}. You choose the rates in Settings.</span></span>
      </label>
    </Step>
  );
}

function Budget({ done, next, top }: StepProps) {
  const { entity, accounts } = useBooks();
  const currency = entity.base_currency;
  const categories = accounts.filter((a) => isCategory(a, 'expense') && !a.archived);
  const [income, setIncome] = useState('');
  const [limit, setLimit] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const incomeMinor = toMinor(income, currency) ?? 0;
  // The server knows how a first budget is divided.
  const suggest = useWrite(entity.id, () => api.suggestBudget(entity.id, incomeMinor), (found) => {
    setLimit(toText(found.total_minor, currency));
    setAmounts(Object.fromEntries(found.categories.map((c) => [c.account_id, toText(c.amount_minor, currency)])));
    setOpen(true);
  });
  const texts: [string | null, string][] = [[null, limit], ...categories.map((a): [string, string] => [a.id, amounts[a.id] ?? ''])];
  const filled = texts.filter(([, text]) => text.trim());
  const bad = filled.some(([, text]) => (toMinor(text, currency) ?? -1) < 0);
  const wanted = filled.map(([id, text]) => ({ id, minor: toMinor(text, currency) ?? 0 })).filter((x) => x.minor > 0);
  const sum = wanted.reduce((n, x) => (x.id ? n + x.minor : n), 0);
  const total = wanted.find((x) => x.id === null)?.minor;
  const wrong = (text: string) => (checked && text.trim() && (toMinor(text, currency) ?? -1) < 0 ? 'Enter an amount' : null);
  const save = useWrite(entity.id, () => Promise.all(wanted.map((x) => api.setBudget(entity.id, { month: today(entity.timezone).slice(0, 7), account_id: x.id, amount_minor: x.minor }))), next);
  return (
    <Step top={top} next={next} title="Do you want to set a budget?" text="A limit for the month, and one for each category if you like. Myserly shows what is left as you spend." skip={!done && !wanted.length}
      busy={save.isPending} error={save.error ?? suggest.error} save={wanted.length || bad ? () => { setChecked(true); if (!bad) save.mutate(undefined); } : undefined}>
      {entity.kind === 'personal' && (
        <div className="grid gap-3">
          <Input label={`What comes in each month? (${currency})`} value={income} {...amountProps} onChange={(e) => setIncome(e.target.value)} hint="Only to suggest amounts. It isn’t saved." />
          <Button variant="outline" disabled={incomeMinor <= 0} busy={suggest.isPending} onClick={() => suggest.mutate(undefined)}><Sparkles /> Suggest a budget</Button>
        </div>
      )}
      <Input label={`Limit for the whole month (${currency})`} value={limit} {...amountProps} onChange={(e) => setLimit(e.target.value)} error={wrong(limit)} />
      {!open ? <Button variant="link" size="link" className="justify-self-start" onClick={() => setOpen(true)}><Plus /> Set amounts by category</Button> : (
        <section className="grid gap-4" aria-labelledby="by-category">
          <div><h2 id="by-category" className="font-semibold">By category</h2><p className="text-sm text-muted-foreground">Change any amount. Leave a category empty if it needs no limit.</p></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {categories.map((a) => <Input key={a.id} label={<span>{a.icon && <span aria-hidden>{a.icon} </span>}{a.name}</span>} value={amounts[a.id] ?? ''} {...amountProps} onChange={(e) => setAmounts({ ...amounts, [a.id]: e.target.value })} error={wrong(amounts[a.id] ?? '')} />)}
          </div>
          {sum > 0 && <p className="flex justify-between gap-3 border-t pt-4 font-medium"><span>Categories together</span><span className="tabular-nums">{money(sum, currency)}</span></p>}
          {total !== undefined && sum > total && <p className="text-sm text-destructive">That is more than your limit for the whole month.</p>}
        </section>
      )}
    </Step>
  );
}

function People({ done, ...step }: StepProps) {
  const { me, entity } = useBooks();
  const business = entity.kind === 'business';
  const joined = useMembers(entity.id).data?.filter((m) => m.user_id !== me.id) ?? [];
  const invited = useInvites(entity.id, true).data ?? [];
  const others = [...joined.map((m) => ({ id: m.user_id, name: m.name, state: 'Has joined' })), ...invited.map((i) => ({ id: i.id, name: i.email, state: 'Invited, not joined yet' }))];
  const [inviting, setInviting] = useState<'bookkeeper' | 'own' | 'viewer'>();
  return (
    <Step {...step} title="Does someone else add expenses too?" text={`${business ? 'A partner, an employee or your accountant, for example.' : 'Your husband, wife or anyone in the family, for example.'} They get an email to join.`} skip={!done && !others.length}>
      {others.length > 0 && (
        <List>{others.map((o) => (
          <li key={o.id} className="flex items-center gap-3 p-2.5 text-sm">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[0.875rem] bg-accent text-accent-foreground"><User className="size-4.5" /></span>
            <span className="min-w-0"><span className="block truncate font-medium">{o.name}</span><span className="block text-muted-foreground">{o.state}</span></span>
          </li>
        ))}</List>
      )}
      <div className="grid gap-2.5">
        <Tile icon={Eye} title="Someone who sees everything" about="All entries and balances, and they add their own" onClick={() => setInviting('bookkeeper')} />
        <Tile icon={User} title="Someone who sees only their own" about="What they added, and what is left of the budget" onClick={() => setInviting('own')} />
        {business && <Tile icon={Calculator} title="Your accountant" about="Sees and downloads everything, but can’t change it" onClick={() => setInviting('viewer')} />}
      </div>
      {!business && <Quiet icon={LockKeyhole}>A surprise gift? Mark an expense as private, and the others only see the amount.</Quiet>}
      {inviting && <InviteDialog choice={inviting} onClose={() => setInviting(undefined)} />}
    </Step>
  );
}

type Regular = { icon: typeof Store; title: string; about: string; income?: boolean; /** One the books started with. Another name leaves it to be chosen. */ category?: string; payee?: string };
const REGULAR: Record<'personal' | 'business', Regular[]> = {
  business: [
    { icon: Store, title: 'Rent', about: 'For your shop or office', category: 'Rent', payee: 'Rent' }, { icon: Users, title: 'Salaries', about: 'What you pay your staff', category: 'Salaries & Wages', payee: 'Salaries' },
    { icon: Wifi, title: 'Phone and internet', about: 'The monthly bill', category: 'Phone & Internet' },
  ],
  personal: [
    { icon: BriefcaseBusiness, title: 'Salary', about: 'What you are paid', income: true, category: 'Salary', payee: 'Salary' }, { icon: House, title: 'Rent', about: 'Or a home loan', category: 'Rent', payee: 'Rent' },
    { icon: GraduationCap, title: 'School fees', about: 'School, tuition or a course', category: 'Education', payee: 'School fees' }, { icon: Wifi, title: 'Phone and internet', about: 'The monthly bill', category: 'Utilities', payee: 'Internet' },
  ],
};

function Regular({ done, ...step }: StepProps) {
  const { entity, accounts } = useBooks();
  const rules = useRecurring(entity.id).data ?? [];
  const [adding, setAdding] = useState<Regular>();
  const [editing, setEditing] = useState<RecurringRule>();
  const find = (id?: string) => accounts.find((a) => a.id === id);
  const type = adding?.income ? 'income' : 'expense';
  return (
    <Step {...step} title="What repeats every month?" text="Enter it once, and Myserly records it on its date from then on." skip={!done && !rules.length}>
      {rules.length > 0 && (
        <List>{rules.map((r) => {
          const p = planned(r, r.start_date, accounts);
          const category = find(p.splits[0]?.category_id);
          return (
            <li key={r.id}>
              <button type="button" className="springy flex w-full items-center gap-3 rounded-lg p-2.5 text-left text-sm hover:bg-muted" onClick={() => setEditing(r)}>
                <CategoryIcon icon={category?.icon ?? '⇄'} color={category?.color ?? null} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.payee || category?.name || 'Transfer'}</span><span className="block text-muted-foreground">{every(`${r.frequency}:${r.interval}`)}</span></span>
                <span className="font-medium whitespace-nowrap tabular-nums">{money(p.total_minor, p.currency)}</span>
              </button>
            </li>
          );
        })}</List>
      )}
      <div className="grid gap-2.5">
        {REGULAR[entity.kind].map((r) => <Tile key={r.title} icon={r.icon} title={r.title} about={r.about} onClick={() => setAdding(r)} />)}
        <Tile icon={Repeat} title="Something else" about="A subscription, a committee, savings, …" onClick={() => setAdding({ icon: Repeat, title: '', about: '' })} />
      </div>
      {adding && <TransactionDialog repeating kind={type} payee={adding.payee} category={accounts.find((a) => isCategory(a, type) && !a.archived && a.name === adding.category)?.id} onClose={() => setAdding(undefined)} />}
      {editing && <TransactionDialog rule={editing} onClose={() => setEditing(undefined)} />}
    </Step>
  );
}

function FirstEntry({ done, ...step }: StepProps) {
  const { entity } = useBooks();
  const navigate = useNavigate();
  const [adding, setAdding] = useState<'expense' | 'income'>();
  return (
    <Step {...step} title={done ? 'Your first entry is in' : 'Record your first expense'} skip={!done}
      text={done ? 'That is all there is to it. The New button does the same from any page.' : 'What did you last spend money on? Choose where it was paid from, and watch the balance change.'}>
      <div className="grid gap-2.5">
        <Tile icon={ArrowUpRight} title={done ? 'Add another expense' : 'Add an expense'} about="The amount, what it was for, and where it was paid from" onClick={() => setAdding('expense')} />
        <Tile icon={ArrowDownLeft} title="Add income" about="Money that came in" onClick={() => setAdding('income')} />
        {entity.kind === 'business' && <Tile icon={FileText} title="Write an invoice" about="Ask a customer to pay you" onClick={() => navigate(`/e/${entity.id}/invoices/new`)} />}
      </div>
      {adding && <TransactionDialog kind={adding} onClose={() => setAdding(undefined)} />}
    </Step>
  );
}

const Done = ({ left }: { left: number }) => (
  <Stage title="You’re ready" step="done" text={left ? 'What you skipped waits on your overview, whenever you want it.' : 'Everything is set up. From now on, just add what you spend.'}>
    <Link to={`/e/${useBooks().entity.id}`} replace className={buttonVariants()}>Open my books</Link>
  </Stage>
);
