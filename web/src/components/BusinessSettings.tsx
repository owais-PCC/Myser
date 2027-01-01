import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type TaxRateInput } from '@/api/client';
import { useBooks, useTaxRates, useWrite } from '@/api/queries';
import { percent, toPpm } from '@/lib/documents';
import { Button } from './ui/button';
import { FormError, Input, Textarea } from './ui/form';
import { Card } from './ui/misc';
import { Select } from './ui/select';

/** What is printed on invoices, and tax. */
export function BusinessSettings() {
  const { entity, canManage } = useBooks();
  const client = useQueryClient();
  const [details, setDetails] = useState(entity.invoice_details ?? '');
  const [number, setNumber] = useState(entity.tax_number ?? '');
  const [registered, setRegistered] = useState(entity.tax_registered);
  const save = useMutation({
    mutationFn: () => api.updateEntity(entity.id, { invoice_details: details.trim() || null, tax_number: number.trim() || null, tax_registered: registered }),
    onSuccess: async () => {
      await client.invalidateQueries();
      toast.success('Settings saved');
    },
  });
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-semibold">Invoices and tax</h2>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <fieldset disabled={!canManage || save.isPending} className="grid gap-4">
          <Textarea label="Your details on invoices" rows={4} value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)}
            hint="Printed under your business name. For example your address, phone, and the bank account to pay into." />
          <Input label={entity.country === 'AU' ? 'ABN' : 'Tax number'} value={number} maxLength={50} onChange={(e) => setNumber(e.target.value)} />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-primary" checked={registered} onChange={(e) => setRegistered(e.target.checked)} />
            This business is registered for {entity.country === 'AU' ? 'GST' : 'sales tax'}
          </label>
          <FormError error={save.error} />
          {canManage && <Button type="submit" busy={save.isPending} className="justify-self-start">Save</Button>}
        </fieldset>
      </form>
      {entity.tax_registered && <Rates />}
    </Card>
  );
}

const TREATMENTS = { taxable: 'Taxed', zero_rated: 'Taxed at 0%', exempt: 'Exempt' };

function Rates() {
  const { entity, canManage } = useBooks();
  const { data } = useTaxRates(entity.id);
  const [form, setForm] = useState({ name: '', percent: '', treatment: 'taxable' as TaxRateInput['treatment'] });
  const [checked, setChecked] = useState(false);
  const add = useWrite(entity.id, (body: TaxRateInput) => api.createTaxRate(entity.id, body, newKey()), () => {
    setForm({ name: '', percent: '', treatment: 'taxable' });
    setChecked(false);
    toast.success('Tax rate added');
  });
  const archive = useWrite(entity.id, ({ id, archived }: { id: string; archived: boolean }) => api.updateTaxRate(entity.id, id, { archived }));
  const taxable = form.treatment === 'taxable';
  const ppm = taxable ? toPpm(form.percent) : 0;
  const badPercent = taxable && !ppm;
  return (
    <div className="mt-6 grid gap-4 border-t pt-5 text-sm">
      <div>
        <h3 className="font-semibold">Tax rates</h3>
        <p className="mt-1 text-muted-foreground">Ask your accountant which ones apply to you. A percentage can’t be edited, so that past invoices stay right: archive the rate and add a new one.</p>
      </div>
      {data && data.data.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {data.data.map((r) => (
            <li key={r.id} className="flex min-h-12 items-center justify-between gap-3 px-4">
              <span className={r.archived ? 'text-muted-foreground line-through' : ''}>{r.name} <span className="text-muted-foreground">· {r.treatment === 'taxable' ? percent(r.rate_ppm) : TREATMENTS[r.treatment]}</span></span>
              {canManage && <Button variant="ghost" size="sm" disabled={archive.isPending} aria-label={`${r.archived ? 'Restore' : 'Archive'} ${r.name}`} onClick={() => archive.mutate({ id: r.id, archived: !r.archived })}>{r.archived ? 'Restore' : 'Archive'}</Button>}
            </li>
          ))}
        </ul>
      )}
      {canManage && data && data.suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Common in your country:</span>
          {data.suggestions.map((s) => <Button key={s.name} size="sm" variant="outline" disabled={add.isPending} onClick={() => add.mutate(s)}>Add {s.name}</Button>)}
        </div>
      )}
      {canManage && (
        <form noValidate className="grid items-start gap-3 sm:grid-cols-[2fr_1.5fr_1fr_auto]" onSubmit={(e) => {
          e.preventDefault();
          setChecked(true);
          if (form.name.trim() && !badPercent) add.mutate({ name: form.name.trim(), rate_ppm: ppm!, treatment: form.treatment });
        }}>
          <Input label="Another rate" placeholder="Name" value={form.name} maxLength={50} onChange={(e) => setForm({ ...form, name: e.target.value })} error={checked && !form.name.trim() ? 'Enter a name' : null} />
          <Select label="Kind" value={form.treatment} onChange={(v) => setForm({ ...form, treatment: v as TaxRateInput['treatment'] })}>
            {Object.entries(TREATMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
          <Input label="Percent" inputMode="decimal" value={taxable ? form.percent : '0'} disabled={!taxable} onChange={(e) => setForm({ ...form, percent: e.target.value })} error={checked && badPercent ? 'Enter above 0, up to 100' : null} />
          <Button type="submit" variant="outline" busy={add.isPending} className="sm:mt-6.5">Add</Button>
        </form>
      )}
      <FormError error={add.error ?? archive.error} />
    </div>
  );
}
