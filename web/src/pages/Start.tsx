import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { PLANS, PLAN_IDS, type PlanId } from '@api/plans';
import { api, type Me } from '@/api/client';
import { Brand } from '@/components/Brand';
import { Light } from '@/components/Light';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { money } from '@/lib/money';
import { guessCountry } from '@/lib/places';
import { signOut } from '@/lib/session';

/** Chooses the plan for the free month, or another one while it runs. Nobody pays here (ADR-048). */
export function Start({ me }: { me: Me }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [first] = useState(me.plan.status === 'none');
  const currency = guessCountry() === 'PK' ? 'PKR' : 'USD';
  const begin = useMutation({
    mutationFn: (plan: PlanId) => api.tryPlan(plan),
    onSuccess: async (_, plan) => {
      await client.invalidateQueries();
      if (!first) toast.success(`You’re now trying ${PLANS[plan].name}`);
      navigate(first || !me.entities.length ? '/new' : '/my-plan', { replace: true });
    },
  });
  if (me.plan.status !== 'none' && me.plan.status !== 'trial') return <Navigate to="/my-plan" replace />;
  const now = me.plan.status === 'trial' ? me.plan.plan : null;
  return (
    <main className="relative isolate min-h-dvh text-white">
      <Light className="fixed" />
      <div className="enter mx-auto max-w-6xl p-5 pb-12 md:p-10">
        <div className="grid gap-6 md:gap-8">
          <div className="flex items-center justify-between gap-3">
            <Brand />
            {first ? <button type="button" className="rounded-md text-sm text-white/85 underline-offset-4 hover:underline" onClick={() => void signOut(client)}>Sign out</button>
              : <Link to={me.entities.length ? '/my-plan' : '/new'} className="flex items-center gap-1.5 rounded-md text-sm text-white/85 underline-offset-4 hover:underline"><ArrowLeft className="size-4" aria-hidden />Back</Link>}
          </div>
          <div className="max-w-2xl pt-4 md:pt-10">
            <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance md:text-6xl">{first ? 'Choose a plan to try' : 'Change your plan'}</h1>
            <p className="mt-4 text-lg text-white/85">{first ? 'Your first month is free. No card, nothing to pay, and nothing is charged when it ends.' : 'You can change as often as you like during your free month. It doesn’t end later or sooner.'}</p>
          </div>
          <ul className="grid gap-4 md:grid-cols-3">
            {PLAN_IDS.map((id) => {
              const plan = PLANS[id];
              return (
                <li key={id} className={cn('flex flex-col gap-5 rounded-[1.75rem] border bg-[#07261e]/75 p-6 backdrop-blur-md', id === now ? 'border-white/70' : 'border-white/15')}>
                  <div><h2 className="text-2xl font-semibold tracking-tight">{plan.name}</h2><p className="text-sm text-white/80">{plan.text}</p></div>
                  <p><span className="text-3xl font-semibold tracking-tight">Free</span> <span className="text-sm text-white/80">for a month, then {money(plan.price[currency].month, currency)} a month if you go on</span></p>
                  <ul className="grid flex-1 content-start gap-2 text-sm">{plan.includes.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-[#a9ecd0]" aria-hidden />{x}</li>)}</ul>
                  {begin.variables === id && <FormError error={begin.error} />}
                  {id === now ? <p className="grid h-11 place-items-center text-sm font-medium">Your plan now</p>
                    : <Button className="bg-white text-[#0b5a41] outline-white hover:bg-[#e3f5ec]" aria-label={first ? `Start free month with ${plan.name}` : `Change to ${plan.name}`} busy={begin.isPending && begin.variables === id} disabled={begin.isPending} onClick={() => begin.mutate(id)}>{first ? 'Start free month' : `Change to ${plan.name}`}</Button>}
                </li>
              );
            })}
          </ul>
          {first && <p className="max-w-2xl text-sm text-white/80">You can change your plan at any time during the month. Were you invited to someone’s books? Then you don’t need a plan: open the link in your invitation.</p>}
        </div>
      </div>
    </main>
  );
}
