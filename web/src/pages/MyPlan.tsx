import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { PLANS, PLAN_IDS, freeUntil, type Period, type PlanCurrency, type PlanId } from '@api/plans';
import { api, newKey, type Me, type PlanPage } from '@/api/client';
import { Plain } from '@/components/Plain';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError, Input } from '@/components/ui/form';
import { Card, LoadError, Segments, Skeleton } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { money } from '@/lib/money';
import { guessCountry } from '@/lib/places';
import { dayOf, planLine } from '@/lib/plans';

const STATUS: Record<PlanPage['payments'][number]['status'], string> = {
  waiting: 'We’re checking it', received: 'Received', declined: 'Not found', refunded: 'Paid back', withdrawn: 'Taken back',
};

/** The user's plan, what the others cost, and paying for one. */
export function MyPlan({ me }: { me: Me }) {
  const client = useQueryClient();
  const page = useQuery({ queryKey: ['plan'], queryFn: ({ signal }) => api.plan(signal) });
  const [period, setPeriod] = useState<Period>('month');
  const [currency, setCurrency] = useState<PlanCurrency>(() => (guessCountry() === 'PK' ? 'PKR' : 'USD'));
  const [chosen, setChosen] = useState<PlanId>();
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ['plan'] }), client.invalidateQueries({ queryKey: ['me'] })]);
  const [params, setParams] = useSearchParams();
  const back = params.get('card');
  // Back from the card company's page. What was done there counts, not the address we came back to.
  useEffect(() => {
    if (!back) return;
    setParams({}, { replace: true });
    api.refreshCard().then(async () => { await refresh(); if (back === 'done') toast.success('Your card is set up', { id: 'card' }); }, () => toast.error('We couldn’t check your card yet. Reload the page in a minute.', { id: 'card' }));
  }, [back]);
  const withdraw = useMutation({ mutationFn: (id: string) => api.withdrawPayment(id), onSuccess: () => { toast.success('Taken back'); }, onSettled: refresh });
  const p = page.data;
  const card = p?.card;
  const waiting = p?.payments.find((x) => x.status === 'waiting');

  return (
    <Plain title="Your plan">
      {!p ? <Card>{page.error ? <LoadError error={page.error} retry={() => void page.refetch()} /> : <div className="p-5"><Skeleton className="h-32" /></div>}</Card> : (
        <>
          <Card className="grid justify-items-start gap-3 p-6">
            <p className="text-lg font-medium">{planLine(p)}</p>
            {p.status === 'trial' && <p className="text-sm text-muted-foreground">Nothing is charged when it ends. You can try another plan at any time during the month, or pay below to go on after it.</p>}
            {(p.status === 'trial' || p.status === 'none') && <Link to="/start" className={buttonVariants({ variant: p.status === 'none' ? 'default' : 'outline' })}>{p.status === 'none' ? 'Start free month' : 'Try another plan'}</Link>}
            {(p.status === 'ended' || p.status === 'late') && !card && <p className="text-sm text-muted-foreground">Nothing is deleted. You can always see and download everything.</p>}
          </Card>
          {card && <CardPlan card={card} plan={p} />}
          {waiting && (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-medium">{waiting.method ? 'We’re checking your payment' : 'We got your request'}</p>
                <p className="text-muted-foreground wrap-anywhere">
                  {PLANS[waiting.plan].name}, {waiting.period === 'year' ? '1 year' : '1 month'}, {money(waiting.amount_minor, waiting.currency)}{waiting.method && ` by ${waiting.method}, number ${waiting.reference}`}.{' '}
                  {waiting.method ? 'Your plan starts as soon as we see the money.' : `We’ll write to ${me.email} about how to pay.`}
                </p>
              </div>
              <Button variant="outline" busy={withdraw.isPending} onClick={() => withdraw.mutate(waiting.id)}>Take back</Button>
              <FormError error={withdraw.error} />
            </Card>
          )}
          {p.card_payments === 'test' && <p className="rounded-2xl bg-accent px-6 py-3 text-sm text-accent-foreground">Card payments are in test mode, and no real money moves. Use card 4242 4242 4242 4242, any later date and any three digits.</p>}
          <div className="flex flex-wrap justify-between gap-3">
            <Segments label="Pay" value={period} onChange={setPeriod} options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly, 2 months free' }]} />
            {!card && <Segments label="Currency" value={currency} onChange={setCurrency} options={[{ value: 'PKR', label: 'Rupees' }, { value: 'USD', label: 'US dollars' }]} />}
          </div>
          <ul className="grid gap-4 md:grid-cols-3">
            {PLAN_IDS.map((id) => {
              const plan = PLANS[id];
              const mine = (p.plan === id && p.status !== 'ended');
              const same = card && mine && card.period === period && card.renews;
              return (
                <li key={id} className="contents">
                  <Card className={cn('flex flex-col gap-5 p-6', mine && 'outline-2 outline-accent-foreground')}>
                    <div><h2 className="text-xl font-semibold tracking-tight">{plan.name}</h2><p className="text-sm text-muted-foreground">{plan.text}</p></div>
                    <p><span className="text-3xl font-semibold tracking-tight">{money(plan.price[card?.currency ?? currency][period], card?.currency ?? currency)}</span> <span className="text-sm text-muted-foreground">a {period}</span></p>
                    <ul className="grid flex-1 content-start gap-2 text-sm">{plan.includes.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-money-in" aria-hidden />{x}</li>)}</ul>
                    <Button variant={mine ? 'outline' : 'default'} disabled={Boolean(waiting || same || card?.status === 'unpaid')} onClick={() => setChosen(id)}>{same ? 'Your plan' : p.status === 'trial' || p.status === 'none' ? `Pay for ${plan.name}` : mine ? (card ? `Pay by the ${period}` : `Add a ${period}`) : `Choose ${plan.name}`}</Button>
                  </Card>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground">{p.card_payments === 'off' ? 'Nothing renews by itself: you pay when you want to go on.' : 'A card renews the plan by itself until you cancel, which you can do here at any time. What you send by bank or wallet never renews.'} Time you already paid for, and what is left of your free month, are added. After a change of plan, what is left is turned into time of the new plan.</p>
          {p.payments.some((x) => x.status !== 'waiting') && (
            <Card className="text-sm">
              <h2 className="px-6 pt-5 font-semibold">Payments</h2>
              <ul className="divide-y pb-2">
                {p.payments.filter((x) => x.status !== 'waiting').map((x) => (
                  <li key={x.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-6 py-3">
                    <span>{dayOf(x.created_at)} · {PLANS[x.plan].name}, {x.period === 'year' ? '1 year' : '1 month'}</span>
                    <span className="text-muted-foreground"><span className="tabular-nums">{money(x.amount_minor, x.currency)}</span> · {STATUS[x.status]}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {chosen && card && <ChangeCard order={{ plan: chosen, period }} onClose={() => setChosen(undefined)} onDone={async () => { await refresh(); setChosen(undefined); }} />}
          {chosen && !card && <Pay me={me} page={p} order={{ plan: chosen, period, currency }} onClose={() => setChosen(undefined)} onDone={async () => { await refresh(); setChosen(undefined); }} />}
        </>
      )}
    </Plain>
  );
}

type Order = { plan: PlanId; period: Period };

/** What the card pays, and the way to another card, receipts and cancelling. */
function CardPlan({ card, plan }: { card: NonNullable<PlanPage['card']>; plan: PlanPage }) {
  const open = useMutation({ mutationFn: () => api.cardPortal(), onSuccess: ({ url }) => location.assign(url) });
  const name = plan.plan && PLANS[plan.plan as PlanId];
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
      <div className="flex min-w-0 flex-1 basis-60 gap-3">
        <CreditCard className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div>
          <p className="font-medium">{card.status === 'unpaid' ? 'Your last card payment failed' : card.renews ? 'Your card pays for this plan' : 'Your card won’t be charged again'}</p>
          <p className="text-muted-foreground">{card.status === 'unpaid' ? 'Check the card, or use another one. Your books are safe.'
            : card.renews ? `${name ? `${money(name.price[card.currency][card.period], card.currency)} a ${card.period}. ` : ''}Next charge on ${dayOf(card.next_at)}.` : `The plan stays until ${dayOf(card.next_at)}, and then ends.`}</p>
        </div>
      </div>
      <Button variant={card.status === 'unpaid' ? 'default' : 'outline'} busy={open.isPending || open.isSuccess} onClick={() => open.mutate()}>{card.status === 'unpaid' ? 'Update card' : 'Card, receipts, cancel'}</Button>
      <FormError error={open.error} />
    </Card>
  );
}

/** Another plan on the same card. The price is shown before anything is charged. */
function ChangeCard({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: () => Promise<void> }) {
  const price = useQuery({ queryKey: ['plan', 'change', order], queryFn: () => api.changeCardPlan({ ...order, preview: true }), staleTime: 0, gcTime: 0, retry: false });
  const change = useMutation({ mutationFn: () => api.changeCardPlan(order), onSuccess: async () => { toast.success('Your plan is changed'); await onDone(); } });
  const d = price.data;
  const name = PLANS[order.plan].name;
  return (
    <Dialog title={`Change to ${name}`} onClose={onClose} className="sm:max-w-md">
      <div className="grid gap-4 text-sm">
        {d ? (
          <p>{d.due_minor > 0 ? <>Your card is charged <strong className="text-base">{money(d.due_minor, d.currency)}</strong> now. What is left of your old plan is already taken off. </> : 'Nothing is charged now. '}
            {name} then costs {money(PLANS[order.plan].price[d.currency as PlanCurrency][order.period], d.currency)} a {order.period}{d.due_minor > 0 ? '.' : `, from ${dayOf(d.next_at)}.`}</p>
        ) : !price.error && <Skeleton className="h-10" />}
        <FormError error={price.error ?? change.error} />
        <Button busy={change.isPending} disabled={!d} className="justify-self-end" onClick={() => change.mutate()}>{d && d.due_minor > 0 ? `Pay ${money(d.due_minor, d.currency)}` : 'Change plan'}</Button>
      </div>
    </Dialog>
  );
}

function ByCard({ page, order }: { page: PlanPage; order: Order & { currency: PlanCurrency } }) {
  const pay = useMutation({ mutationFn: () => api.payByCard(order), onSuccess: ({ url }) => location.assign(url) });
  const now = Date.now();
  const free = freeUntil(now, { plan: page.plan as PlanId | null, paidUntil: page.status === 'paid' ? page.ends_at : null, trialEndsAt: page.status === 'trial' ? page.ends_at : null }, order.plan);
  const amount = money(PLANS[order.plan].price[order.currency][order.period], order.currency);
  return (
    <div className="grid gap-4">
      <p>{free > now ? <>Your card is charged <strong className="text-base">{amount}</strong> around {dayOf(new Date(free).toISOString())}, when the time you already have is over, and then</> : <>Your card is charged <strong className="text-base">{amount}</strong> now, and then</>} every {order.period}. Cancel here at any time.</p>
      <p className="text-muted-foreground">You enter the card on the page of Stripe, a payment company. We never see its number. Your plan starts by itself.</p>
      <FormError error={pay.error} />
      <Button busy={pay.isPending || pay.isSuccess} className="justify-self-end" onClick={() => pay.mutate()}>Go to card page</Button>
    </div>
  );
}

function Pay({ me, page, order, onClose, onDone }:
  { me: Me; page: PlanPage; order: { plan: PlanId; period: Period; currency: PlanCurrency }; onClose: () => void; onDone: () => Promise<void> }) {
  const methods = page.methods.filter((m) => m.currency === order.currency);
  const [methodId, setMethodId] = useState(methods[0]?.id ?? '');
  const [reference, setReference] = useState('');
  const cards = page.card_payments !== 'off';
  const [by, setBy] = useState<'card' | 'transfer'>(cards ? 'card' : 'transfer');
  const [checked, setChecked] = useState(false);
  const [key] = useState(newKey);
  const method = methods.find((m) => m.id === methodId);
  const missing = Boolean(method) && !reference.trim();
  const send = useMutation({
    mutationFn: () => api.askForPlan({ ...order, ...(method && { method_id: method.id, reference: reference.trim() }) }, key),
    onSuccess: onDone,
  });
  const amount = money(PLANS[order.plan].price[order.currency][order.period], order.currency);
  return (
    <Dialog title={`${PLANS[order.plan].name}, 1 ${order.period}`} onClose={onClose} className="sm:max-w-md">
      {cards && methods.length > 0 && <Segments label="Pay with" className="mb-4 w-full" value={by} onChange={setBy} options={[{ value: 'card', label: 'Card' }, { value: 'transfer', label: 'Bank or wallet' }]} />}
      {by === 'card' ? <div className="text-sm"><ByCard page={page} order={order} /></div> : <form noValidate className="grid gap-4 text-sm" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (!missing) send.mutate(); }}>
        {method ? (
          <>
            <p>Send <strong className="text-base">{amount}</strong> with your bank or wallet app, then tell us here.</p>
            {methods.length > 1 && <Select label="Pay with" value={methodId} onChange={setMethodId}>{methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}
            <div className="rounded-lg bg-accent p-4 text-accent-foreground"><p className="font-semibold">{method.name}</p><p className="whitespace-pre-wrap wrap-anywhere">{method.details}</p></div>
            <Input label="Transaction number" value={reference} maxLength={200} autoComplete="off" onChange={(e) => setReference(e.target.value)}
              error={checked && missing ? 'Enter the number, so that we can find your payment' : null} hint="Your bank or wallet shows it after you pay." />
            <p className="text-muted-foreground">We check these payments ourselves. Your plan starts once we see the money, and doesn’t renew by itself.</p>
          </>
        ) : (
          <p>Paying in {order.currency === 'PKR' ? 'rupees' : 'US dollars'} isn’t set up yet. Ask for the plan, and we’ll write to <strong className="wrap-anywhere">{me.email}</strong> about how to pay <strong>{amount}</strong>.</p>
        )}
        <FormError error={send.error} />
        <Button type="submit" busy={send.isPending} className="justify-self-end">{method ? 'I’ve paid' : 'Ask for this plan'}</Button>
      </form>}
    </Dialog>
  );
}
