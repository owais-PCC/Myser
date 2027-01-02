import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, Search } from 'lucide-react';
import { useDeferredValue, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { PLANS, PLAN_IDS, type PlanCurrency, type PlanId } from '@api/plans';
import { api, type AdminPayment, type AdminUser, type AdminUserDetails, type Me, type PayMethod } from '@/api/client';
import { Plain } from '@/components/Plain';
import { Button } from '@/components/ui/button';
import { DateInput } from '@/components/ui/date-input';
import { Confirm, Dialog } from '@/components/ui/dialog';
import { FormError, Input, Textarea } from '@/components/ui/form';
import { Card, Empty, LoadError, Segments, Skeleton } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { money } from '@/lib/money';
import { dayOf } from '@/lib/plans';

const STATUS: Record<AdminUser['status'], string> = { super: 'Super user', paid: 'Paid', trial: 'Free month', late: 'Payment late', ended: 'Ended', none: 'Not started' };
/** What someone has now: in the free month, the plan they chose to try. */
const planOf = (u: AdminUser) => (u.status === 'super' ? null : u.status === 'trial' ? u.trial_plan : u.plan);
const PAYMENT: Record<AdminPayment['status'], string> = { waiting: 'Waiting', received: 'Received', declined: 'Declined', refunded: 'Paid back', withdrawn: 'Taken back' };
const planName = (plan: string | null) => (plan ? PLANS[plan as PlanId].name : '');
const length = (p: { period: 'month' | 'year' }) => (p.period === 'year' ? '1 year' : '1 month');
const row = 'flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3.5 text-left text-sm';

/** What only super users see: who uses Myserly, what they paid, and giving plans. Never what is in anyone's books. */
export function Admin({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'people' ? 'people' : params.get('view') === 'methods' ? 'methods' : 'payments';
  const [userId, setUserId] = useState<string>();
  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: ({ signal }) => api.adminOverview(signal) });
  const o = overview.data;
  const total = o ? Object.values(o.users).reduce((a, b) => a + b, 0) : 0;
  const figures = o && [
    { label: 'People', value: String(total), note: `${o.users.trial} in their free month` },
    { label: 'Paying', value: String(o.users.paid + o.users.late), note: `${o.users.late} late` },
    { label: 'Ended', value: String(o.users.ended), note: 'Can only view their books' },
    { label: 'Received this month', value: o.received.map((r) => money(r.this_month_minor, r.currency)).join(' + ') || '0', note: o.received.length ? `${o.received.map((r) => money(r.total_minor, r.currency)).join(' + ')} in all` : 'Nothing yet' },
  ];
  return (
    <Plain title="Super admin">
      {overview.error && !o ? <Card><LoadError error={overview.error} retry={() => void overview.refetch()} /></Card> : (
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(figures ?? Array.from({ length: 4 }, () => null)).map((f, i) => (
            <li key={f?.label ?? i} className="contents"><Card className="p-5">{f ? <><p className="text-sm text-muted-foreground">{f.label}</p><p className="text-2xl font-semibold tracking-tight wrap-anywhere">{f.value}</p><p className="text-sm text-muted-foreground">{f.note}</p></> : <Skeleton className="h-16" />}</Card></li>
          ))}
        </ul>
      )}
      <Segments label="Show" className="justify-self-start max-sm:w-full" value={view} onChange={(v) => setParams(v === 'payments' ? {} : { view: v }, { replace: true })}
        options={[{ value: 'payments', label: o?.waiting_payments ? `Payments (${o.waiting_payments})` : 'Payments' }, { value: 'people', label: 'People' }, { value: 'methods', label: 'Ways to pay' }]} />
      {view === 'payments' && <Payments open={setUserId} />}
      {view === 'people' && <People open={setUserId} />}
      {view === 'methods' && <CardSetup />}
      {view === 'methods' && <Methods methods={o?.methods} />}
      {userId && <UserDialog key={userId} id={userId} me={me} onClose={() => setUserId(undefined)} />}
    </Plain>
  );
}

/** Everything super users see can change with everything they do. */
const useRefresh = () => {
  const client = useQueryClient();
  return () => Promise.all(['admin', 'me', 'plan'].map((key) => client.invalidateQueries({ queryKey: [key] })));
};

function List<T extends { id: string }>({ name, filter, load, empty, children }:
  { name: string; filter: object; load: (cursor: string | undefined, signal: AbortSignal) => Promise<{ data: T[]; next_cursor: string | null }>; empty: string; children: (item: T) => ReactNode }) {
  const list = useInfiniteQuery({
    queryKey: ['admin', name, filter], queryFn: ({ pageParam, signal }) => load(pageParam, signal), initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined, placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.data);
  if (!items) return list.error ? <LoadError error={list.error} retry={() => void list.refetch()} /> : <div className="p-6"><Skeleton className="h-32" /></div>;
  if (!items.length) return <Empty title={empty} />;
  return (
    <>
      <ul className="divide-y">{items.map((x) => <li key={x.id}>{children(x)}</li>)}</ul>
      {list.hasNextPage && <div className="p-4 text-center"><Button variant="outline" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show more</Button></div>}
    </>
  );
}

function Payments({ open }: { open: (id: string) => void }) {
  const [status, setStatus] = useState('waiting');
  const [deciding, setDeciding] = useState<{ payment: AdminPayment; decision: 'received' | 'declined' }>();
  return (
    <Card>
      <div className="p-5 pb-2"><Select label="Payments" className="max-w-60" value={status} onChange={setStatus}>
        <option value="waiting">Waiting for you</option><option value="received">Received</option><option value="declined">Declined</option><option value="refunded">Paid back</option><option value="all">All</option>
      </Select></div>
      <List<AdminPayment> name="payments" filter={{ status }} load={(cursor, signal) => api.adminPayments({ status: status === 'all' ? undefined : status }, cursor, signal)} empty={status === 'waiting' ? 'No payment is waiting' : 'Nothing here'}>
        {(p) => (
          <div className={row}>
            <div className="min-w-0 flex-1 basis-56">
              {p.email ? <button type="button" className="block max-w-full truncate font-medium underline-offset-4 hover:underline" onClick={() => open(p.user_id)}>{p.name}</button> : <p className="font-medium">Deleted login</p>}
              <p className="truncate text-muted-foreground">{p.email}</p>
            </div>
            <div className="min-w-0 flex-1 basis-56">
              <p>{planName(p.plan)}, {length(p)} · <span className="font-medium tabular-nums">{money(p.amount_minor, p.currency)}</span></p>
              <p className="text-muted-foreground wrap-anywhere">{dayOf(p.created_at)} · {p.method ? `${p.method}, number ${p.reference}` : 'Asks how to pay'}</p>
            </div>
            {p.status === 'waiting' ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setDeciding({ payment: p, decision: 'received' })}>Received</Button>
                <Button size="sm" variant="outline" onClick={() => setDeciding({ payment: p, decision: 'declined' })}>Decline</Button>
              </div>
            ) : <span className="text-muted-foreground">{PAYMENT[p.status]}</span>}
          </div>
        )}
      </List>
      {deciding && <Decide {...deciding} onClose={() => setDeciding(undefined)} />}
    </Card>
  );
}

function Decide({ payment: p, decision, onClose }: { payment: Pick<AdminPayment, 'id' | 'plan' | 'period' | 'amount_minor' | 'currency' | 'method' | 'reference'>; decision: 'received' | 'declined' | 'refunded'; onClose: () => void }) {
  const refresh = useRefresh();
  const decide = useMutation({ mutationFn: () => api.decidePayment(p.id, decision), onSuccess: async () => { await refresh(); toast.success(decision === 'received' ? 'The plan is on' : 'Saved'); onClose(); } });
  const amount = money(p.amount_minor, p.currency);
  return (
    <Confirm primary={decision === 'received'} busy={decide.isPending} error={decide.error} onConfirm={() => decide.mutate()} onClose={onClose}
      title={{ received: `Did ${amount} arrive?`, declined: 'Decline this payment?', refunded: `Did you pay ${amount} back?` }[decision]}
      action={{ received: 'Yes, start the plan', declined: 'Decline', refunded: 'Yes, paid back' }[decision]}>
      {decision === 'received' ? <>Look in your {p.method ?? 'bank'} account first{p.reference && <>, for number <strong className="wrap-anywhere">{p.reference}</strong></>}. {planName(p.plan)} then starts for {length(p)}, added to time already paid for.</>
        : decision === 'declined' ? 'Their plan doesn’t change. They see that the payment wasn’t found, and can send it again.'
          : 'This only records it. It doesn’t send money and doesn’t end the plan: set the date in “Paid until” for that.'}
    </Confirm>
  );
}

function People({ open }: { open: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const filter = { q: useDeferredValue(q.trim()), status: status === 'all' ? undefined : status };
  return (
    <Card>
      <div className="grid gap-3 p-5 pb-2 sm:grid-cols-[1fr_14rem]">
        <Input label={<span className="flex items-center gap-1.5"><Search className="size-3.5" aria-hidden />Name or email</span>} type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        <Select label="Plan" value={status} onChange={setStatus}><option value="all">Everyone</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      <List<AdminUser> name="users" filter={filter} load={(cursor, signal) => api.adminUsers(filter, cursor, signal)} empty="Nobody found">
        {(u) => (
          <button type="button" className={cn(row, 'hover:bg-muted')} onClick={() => open(u.id)}>
            <span className="min-w-0 flex-1 basis-56"><span className="block truncate font-medium">{u.name}</span><span className="block truncate text-muted-foreground">{u.email}</span></span>
            <span className="min-w-0 flex-1 basis-40">{STATUS[u.status]}{planOf(u) && `: ${planName(planOf(u)!)}`}<span className="block text-muted-foreground">{u.ends_at && `${u.status === 'ended' ? 'Since' : 'Until'} ${dayOf(u.ends_at)}`}</span></span>
            <span className="text-muted-foreground">Joined {dayOf(u.joined_at)}</span>
          </button>
        )}
      </List>
    </Card>
  );
}

const asDay = (at: string | null) => (at ? new Intl.DateTimeFormat('en-CA').format(new Date(at)) : '');
/** The end of that day, where the super user is. */
const endOf = (day: string) => new Date(`${day}T23:59:59`).toISOString();

function UserDialog({ id, me, onClose }: { id: string; me: Me; onClose: () => void }) {
  const user = useQuery({ queryKey: ['admin', 'user', id], queryFn: ({ signal }) => api.adminUser(id, signal) });
  return (
    <Dialog title={user.data?.name ?? 'Person'} onClose={onClose}>
      {user.data ? <UserForm key={user.data.changes[0]?.at ?? ''} user={user.data} self={id === me.id} /> : user.error ? <LoadError error={user.error} retry={() => void user.refetch()} /> : <Skeleton className="h-64" />}
    </Dialog>
  );
}

const CHANGES: Record<string, string> = { 'user.change': 'Changed', 'payment.received': 'Payment received', 'payment.declined': 'Payment declined', 'payment.refunded': 'Payment paid back' };
function changeText(d: Record<string, unknown> | null) {
  if (!d) return '';
  const parts = [
    d.super_user === true && 'made a super user', d.super_user === false && 'no longer a super user', d.plan && planName(String(d.plan)),
    d.paid_until && `paid until ${dayOf(String(d.paid_until))}`, d.paid_until === null && 'no paid time', d.trial_ends_at && `free until ${dayOf(String(d.trial_ends_at))}`,
    d.amount_minor && money(Number(d.amount_minor), String(d.currency)),
  ];
  return parts.filter(Boolean).join(', ');
}

function UserForm({ user: u, self }: { user: AdminUserDetails; self: boolean }) {
  const refresh = useRefresh();
  const [plan, setPlan] = useState<string>(u.plan ?? '');
  const [paid, setPaid] = useState(asDay(u.paid_until));
  const [free, setFree] = useState(asDay(u.trial_ends_at));
  const [asking, setAsking] = useState(false);
  const [refund, setRefund] = useState<AdminUserDetails['payments'][number]>();
  const change = useMutation({
    mutationFn: (body: Parameters<typeof api.changeUser>[1]) => api.changeUser(u.id, body),
    onSuccess: async () => { await refresh(); toast.success('Saved'); setAsking(false); },
  });
  const body = {
    ...(plan && plan !== u.plan && { plan: plan as PlanId }),
    ...(paid !== asDay(u.paid_until) && { paid_until: paid ? endOf(paid) : null }),
    ...(free && free !== asDay(u.trial_ends_at) && { trial_ends_at: endOf(free) }),
  };
  const isSuper = u.status === 'super';
  const list = 'grid gap-1.5 text-muted-foreground';
  return (
    <div className="grid gap-5 text-sm">
      <div>
        <p className="wrap-anywhere">{u.email}</p>
        <p className="text-muted-foreground">{STATUS[u.status]}{u.status === 'trial' && u.trial_plan && ` of ${planName(u.trial_plan)}`}{u.ends_at && `, ${u.status === 'ended' ? 'since' : 'until'} ${dayOf(u.ends_at)}`}. Joined {dayOf(u.joined_at)}{u.seen_at && `, last seen ${dayOf(u.seen_at)}`}. Owns {u.personal_books} personal and {u.business_books} business books.</p>
      </div>
      {u.card && <p className="rounded-lg bg-accent p-4 text-accent-foreground">{u.card.status === 'unpaid' ? 'The last card payment failed. Stripe tries again.' : u.card.renews ? `Pays by card. Next charge on ${dayOf(u.card.next_at)}.` : `Paid by card and cancelled. Ends on ${dayOf(u.card.next_at)}.`} To change the plan or pay money back, open this customer in Stripe.</p>}
      <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (Object.keys(body).length) change.mutate(body); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Plan" value={plan} onChange={setPlan}><option value="">None</option>{PLAN_IDS.map((p) => <option key={p} value={p}>{PLANS[p].name}</option>)}</Select>
          <DateInput label="Paid until" value={paid} onChange={setPaid} />
          <DateInput label="Free month until" value={free} onChange={setFree} />
        </div>
        <FormError error={asking ? null : change.error} />
        <Button type="submit" busy={change.isPending && !asking} disabled={!Object.keys(body).length} className="justify-self-start">Save</Button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-4">
        <p className="min-w-0 flex-1 basis-48"><span className="font-medium">{isSuper ? 'Super user' : 'Not a super user'}</span><span className="block text-muted-foreground">Needs no plan, and sees this page.</span></p>
        <Button size="sm" variant="outline" onClick={() => { change.reset(); setAsking(true); }}>{isSuper ? 'Remove' : 'Make super user'}</Button>
      </div>
      {u.payments.length > 0 && (
        <div><h3 className="mb-2 font-semibold">Payments</h3><ul className={list}>{u.payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2"><span>{dayOf(p.created_at)} · {planName(p.plan)}, {length(p)} · {money(p.amount_minor, p.currency)} · {PAYMENT[p.status]}</span>
            {p.status === 'received' && <Button size="link" variant="link" onClick={() => setRefund(p)}>Paid back</Button>}</li>
        ))}</ul></div>
      )}
      {u.changes.length > 0 && <div><h3 className="mb-2 font-semibold">History</h3><ul className={list}>{u.changes.map((c, i) => <li key={i}>{dayOf(c.at)} · {CHANGES[c.action] ?? c.action}: {changeText(c.details as Record<string, unknown> | null)}{c.by && `, by ${c.by}`}</li>)}</ul></div>}
      {asking && (
        <Confirm title={isSuper ? `Remove ${self ? 'yourself' : u.name} as super user?` : `Make ${u.name} a super user?`} action={isSuper ? 'Remove' : 'Make super user'} primary={!isSuper} busy={change.isPending} error={change.error}
          onConfirm={() => change.mutate({ super_user: !isSuper })} onClose={() => setAsking(false)}>
          {isSuper ? (self ? 'You’ll need a plan again, and can no longer open this page.' : 'They’ll need a plan again, and can no longer open this page.') : 'They’ll need no plan. They can also see everyone here, confirm payments, and make or remove super users, you too.'}
        </Confirm>
      )}
      {refund && <Decide payment={refund} decision="refunded" onClose={() => setRefund(undefined)} />}
    </div>
  );
}

/** Whether customers can pay by card, and the one step that is done here. */
function CardSetup() {
  const client = useQueryClient();
  const setup = useQuery({ queryKey: ['admin', 'card'], queryFn: ({ signal }) => api.cardSetup(signal), retry: false });
  const connect = useMutation({ mutationFn: () => api.connectCards(), onSuccess: (done) => { client.setQueryData(['admin', 'card'], done); toast.success('Connected'); } });
  const s = setup.data;
  const text = !s ? '' : s.mode === 'off' ? 'Off. To turn it on, save your secret key from Stripe in Cloudflare, with the name STRIPE_SECRET_KEY. Never write it here or send it to anyone.'
    : !s.connected ? 'The key works. Connect once, so that Stripe tells Myserly when someone pays.'
      : s.mode === 'test' ? 'On, in test mode. Customers can try it with a test card, and no real money moves.' : 'On. Plans start and renew by themselves, and the money goes to your Stripe account.';
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
      <div className="flex min-w-0 flex-1 basis-60 gap-3"><CreditCard className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden /><div className="min-w-0 flex-1"><p className="font-medium">Cards, with Stripe</p>
        {s ? <p className="text-muted-foreground wrap-anywhere">{text}</p> : setup.error ? <LoadError error={setup.error} retry={() => void setup.refetch()} /> : <Skeleton className="h-10" />}</div></div>
      {s && s.mode !== 'off' && !s.connected && <Button busy={connect.isPending} onClick={() => connect.mutate()}>Connect</Button>}
      <FormError error={connect.error} />
    </Card>
  );
}

function Methods({ methods }: { methods?: PayMethod[] }) {
  const [editing, setEditing] = useState<Partial<PayMethod>>();
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">Where customers send the money, such as a bank account, Easypaisa or JazzCash. Anyone who chooses a plan sees this. Never write a password or PIN here.</p>
        <Button size="sm" onClick={() => setEditing({})}><Plus /> Add</Button>
      </div>
      {!methods ? <div className="p-6"><Skeleton className="h-16" /></div> : !methods.length ? <Empty title="No way to pay yet">Until you add one, people can only ask for a plan, and you write to them yourself.</Empty> : (
        <ul className="divide-y">{methods.map((m) => (
          <li key={m.id} className={row}>
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium">{m.name} <span className="font-normal text-muted-foreground">· {m.currency === 'PKR' ? 'Rupees' : 'US dollars'}</span></p><p className="whitespace-pre-wrap text-muted-foreground wrap-anywhere">{m.details}</p></div>
            <Button size="sm" variant="outline" onClick={() => setEditing(m)}>Change</Button>
          </li>
        ))}</ul>
      )}
      {editing && <MethodDialog method={editing} onClose={() => setEditing(undefined)} />}
    </Card>
  );
}

function MethodDialog({ method: m, onClose }: { method: Partial<PayMethod>; onClose: () => void }) {
  const refresh = useRefresh();
  const [name, setName] = useState(m.name ?? '');
  const [details, setDetails] = useState(m.details ?? '');
  const [currency, setCurrency] = useState<PlanCurrency>(m.currency ?? 'PKR');
  const [checked, setChecked] = useState(false);
  const done = async () => { await refresh(); toast.success('Saved'); onClose(); };
  const save = useMutation({ mutationFn: () => api.savePayMethod({ name: name.trim(), details: details.trim(), currency }, m.id), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.removePayMethod(m.id!), onSuccess: done });
  const bad = !name.trim() || !details.trim();
  return (
    <Dialog title={m.id ? 'Way to pay' : 'New way to pay'} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (!bad) save.mutate(); }}>
        <Input label="Name" value={name} maxLength={100} placeholder="Easypaisa" onChange={(e) => setName(e.target.value)} error={checked && !name.trim() ? 'Enter a name' : null} />
        <Textarea label="What the customer needs" rows={4} value={details} maxLength={1000} placeholder={'Account name\nAccount number'} onChange={(e) => setDetails(e.target.value)} error={checked && !details.trim() ? 'Enter where to send the money' : null} />
        <Select label="Currency" value={currency} onChange={(v) => setCurrency(v as PlanCurrency)}><option value="PKR">Rupees</option><option value="USD">US dollars</option></Select>
        <FormError error={save.error ?? remove.error} />
        <div className="flex justify-between gap-2">{m.id ? <Button variant="destructive" busy={remove.isPending} onClick={() => remove.mutate()}>Remove</Button> : <span />}<Button type="submit" busy={save.isPending}>Save</Button></div>
      </form>
    </Dialog>
  );
}
