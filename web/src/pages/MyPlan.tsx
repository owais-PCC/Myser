import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PLANS, PLAN_IDS, type Period, type PlanCurrency, type PlanId } from '@api/plans';
import { api, newKey, type Me, type PlanPage } from '@/api/client';
import { Plain } from '@/components/Plain';
import { Button } from '@/components/ui/button';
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
  const withdraw = useMutation({ mutationFn: (id: string) => api.withdrawPayment(id), onSuccess: () => { toast.success('Taken back'); }, onSettled: refresh });
  const p = page.data;
  const waiting = p?.payments.find((x) => x.status === 'waiting');

  return (
    <Plain title="Your plan">
      {!p ? <Card>{page.error ? <LoadError error={page.error} retry={() => void page.refetch()} /> : <div className="p-5"><Skeleton className="h-32" /></div>}</Card> : (
        <>
          <Card className="p-6">
            <p className="text-lg font-medium">{planLine(p)}</p>
            {(p.status === 'ended' || p.status === 'late') && <p className="mt-1 text-sm text-muted-foreground">Nothing is deleted. You can always see and download everything.</p>}
          </Card>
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
          <div className="flex flex-wrap justify-between gap-3">
            <Segments label="Pay" value={period} onChange={setPeriod} options={[{ value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly, 2 months free' }]} />
            <Segments label="Currency" value={currency} onChange={setCurrency} options={[{ value: 'PKR', label: 'Rupees' }, { value: 'USD', label: 'US dollars' }]} />
          </div>
          <ul className="grid gap-4 md:grid-cols-3">
            {PLAN_IDS.map((id) => {
              const plan = PLANS[id];
              const mine = p.plan === id && p.status !== 'ended';
              return (
                <li key={id} className="contents">
                  <Card className={cn('flex flex-col gap-5 p-6', mine && 'outline-2 outline-accent-foreground')}>
                    <div><h2 className="text-xl font-semibold tracking-tight">{plan.name}</h2><p className="text-sm text-muted-foreground">{plan.text}</p></div>
                    <p><span className="text-3xl font-semibold tracking-tight">{money(plan.price[currency][period], currency)}</span> <span className="text-sm text-muted-foreground">a {period}</span></p>
                    <ul className="grid flex-1 content-start gap-2 text-sm">{plan.includes.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-money-in" aria-hidden />{x}</li>)}</ul>
                    <Button variant={mine ? 'outline' : 'default'} disabled={Boolean(waiting)} onClick={() => setChosen(id)}>{mine ? `Add a ${period}` : `Choose ${plan.name}`}</Button>
                  </Card>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground">Nothing renews by itself: you pay when you want to go on. Time you already paid for, and what is left of your free month, are added. After a change of plan, what is left is turned into time of the new plan.</p>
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
          {chosen && <Pay me={me} page={p} order={{ plan: chosen, period, currency }} onClose={() => setChosen(undefined)} onDone={async () => { await refresh(); setChosen(undefined); }} />}
        </>
      )}
    </Plain>
  );
}

function Pay({ me, page, order, onClose, onDone }:
  { me: Me; page: PlanPage; order: { plan: PlanId; period: Period; currency: PlanCurrency }; onClose: () => void; onDone: () => Promise<void> }) {
  const methods = page.methods.filter((m) => m.currency === order.currency);
  const [methodId, setMethodId] = useState(methods[0]?.id ?? '');
  const [reference, setReference] = useState('');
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
      <form noValidate className="grid gap-4 text-sm" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (!missing) send.mutate(); }}>
        {method ? (
          <>
            <p>Send <strong className="text-base">{amount}</strong> with your bank or wallet app, then tell us here.</p>
            {methods.length > 1 && <Select label="Pay with" value={methodId} onChange={setMethodId}>{methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>}
            <div className="rounded-lg bg-accent p-4 text-accent-foreground"><p className="font-semibold">{method.name}</p><p className="whitespace-pre-wrap wrap-anywhere">{method.details}</p></div>
            <Input label="Transaction number" value={reference} maxLength={200} autoComplete="off" onChange={(e) => setReference(e.target.value)}
              error={checked && missing ? 'Enter the number, so that we can find your payment' : null} hint="Your bank or wallet shows it after you pay." />
            <p className="text-muted-foreground">We check every payment ourselves. Your plan starts once we see the money.</p>
          </>
        ) : (
          <p>Paying in {order.currency === 'PKR' ? 'rupees' : 'US dollars'} isn’t set up yet. Ask for the plan, and we’ll write to <strong className="wrap-anywhere">{me.email}</strong> about how to pay <strong>{amount}</strong>.</p>
        )}
        <FormError error={send.error} />
        <Button type="submit" busy={send.isPending} className="justify-self-end">{method ? 'I’ve paid' : 'Ask for this plan'}</Button>
      </form>
    </Dialog>
  );
}
