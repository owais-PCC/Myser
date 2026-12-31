import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, newKey, type Me } from '@/api/client';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/ui/button';
import { FormError, Input, Select } from '@/components/ui/form';
import { Card, Segments } from '@/components/ui/misc';
import { COUNTRIES, CURRENCIES, guessCountry, localTimezone } from '@/lib/places';

/** Creates a set of books: the first one after signing up, or another later. */
export function Welcome({ me }: { me: Me }) {
  const first = me.entities.length === 0;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [kind, setKind] = useState<'personal' | 'business'>('personal');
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
      navigate(`/e/${entity.id}`, { replace: true });
    },
  });
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 p-4">
      <Brand />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{first ? `Welcome, ${me.name.split(' ')[0]}` : 'New set of books'}</h1>
        <p className="mt-1 text-muted-foreground">{first ? 'Set up your books. You can add more later.' : 'Kept separate from your others.'}</p>
      </div>
      <Card className="p-5">
        <form noValidate className="grid gap-4" onSubmit={(e) => {
          e.preventDefault();
          const bad = kind === 'business' && !name.trim();
          setMissing(bad);
          if (!bad) create.mutate();
        }}>
          <Segments label="Kind of books" value={kind} onChange={setKind} options={[{ value: 'personal', label: 'Personal' }, { value: 'business', label: 'Business' }]} />
          <Input label="Name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={kind === 'personal' ? 'Personal' : 'Your business name'}
            error={missing && !name.trim() ? 'Enter a name' : null} />
          <Select label="Country" value={country} onChange={(e) => {
            setCountry(e.target.value);
            setCurrency(COUNTRIES.find((c) => c.code === e.target.value)!.currency);
          }}>
            {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
          <Select label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} hint="Used for all totals. You can still add accounts in other currencies.">
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
          <FormError error={create.error} />
          <Button type="submit" busy={create.isPending}>{first ? 'Start' : 'Create'}</Button>
        </form>
      </Card>
      {!first && <Link to="/" className="justify-self-center text-sm text-accent-foreground underline-offset-4 hover:underline">Cancel</Link>}
    </main>
  );
}
