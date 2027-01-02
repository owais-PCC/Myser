import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { signOut } from '@/lib/session';
import { api, newKey, type Me } from '@/api/client';
import { Stage } from '@/components/Stage';
import { Button } from '@/components/ui/button';
import { FormError, Input } from '@/components/ui/form';
import { Card, Segments } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { COUNTRIES, CURRENCIES, guessCountry, localTimezone } from '@/lib/places';

/** Creates a set of books: the first one after signing up, or another later. */
export function Welcome({ me }: { me: Me }) {
  const first = me.entities.length === 0;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [kind, setKind] = useState<'personal' | 'business'>(first && (me.plan.plan === 'solo' || me.plan.plan === 'business') ? 'business' : 'personal');
  // The Home plan has no business books. Someone who wants them changes the plan first.
  const trial = me.plan.status === 'trial';
  const onlyPersonal = first && trial && me.plan.plan === 'home';
  const [name, setName] = useState('');
  const [country, setCountry] = useState(guessCountry);
  const [currency, setCurrency] = useState(() => COUNTRIES.find((c) => c.code === country)!.currency);
  const [key] = useState(newKey);
  const [missing, setMissing] = useState(false);
  const create = useMutation({
    mutationFn: () => api.createEntity({
      kind, name: name.trim() || 'Personal', country, base_currency: currency, timezone: localTimezone(), fiscal_year_start_month: COUNTRIES.find((c) => c.code === country)!.yearStart, starter_categories: true,
    }, key),
    onSuccess: async (entity) => {
      await client.invalidateQueries({ queryKey: ['me'] });
      navigate(`/e/${entity.id}/setup`, { replace: true });
    },
  });
  if (me.plan.status === 'none') return <Navigate to="/start" replace />;
  return (
    <Stage title={first ? `Welcome, ${me.name.split(' ')[0]}` : 'New set of books'}
      text={first ? 'First, a few words about you. Then we set up your books together.' : 'Kept separate from your others.'}>
      <Card className="p-6">
        <form noValidate className="grid gap-4" onSubmit={(e) => {
          e.preventDefault();
          const bad = kind === 'business' && !name.trim();
          setMissing(bad);
          if (!bad) create.mutate();
        }}>
          {!onlyPersonal && <Segments label="Kind of books" value={kind} onChange={setKind} options={[{ value: 'personal', label: 'Personal' }, { value: 'business', label: 'Business' }]} />}
          <Input label="Name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={kind === 'personal' ? 'Personal' : 'Your business name'}
            error={missing && !name.trim() ? 'Enter a name' : null} />
          <Select label="Country" value={country} onChange={(v) => {
            setCountry(v);
            setCurrency(COUNTRIES.find((c) => c.code === v)!.currency);
          }}>
            {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
          <Select label="Currency" value={currency} onChange={setCurrency} hint="Used for all totals. You can still add accounts in other currencies.">
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
          <FormError error={create.error} />
          <Button type="submit" busy={create.isPending}>{first ? 'Continue' : 'Create'}</Button>
        </form>
      </Card>
      {first && (
        <div className="flex justify-center gap-6 text-sm text-accent-foreground">
          {trial && <Link to="/start" className="underline-offset-4 hover:underline">Change plan</Link>}
          <Button variant="link" size="link" onClick={() => void signOut(client)}>Sign out</Button>
        </div>
      )}
      {!first && <Link to="/open" className="justify-self-center text-sm text-accent-foreground underline-offset-4 hover:underline">Cancel</Link>}
    </Stage>
  );
}
