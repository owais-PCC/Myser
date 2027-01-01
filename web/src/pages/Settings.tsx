import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { api } from '@/api/client';
import { useBooks } from '@/api/queries';
import { BusinessSettings } from '@/components/BusinessSettings';
import { Members } from '@/components/Members';
import { PlanCard } from '@/components/PlanNotice';
import { Button } from '@/components/ui/button';
import { Confirm } from '@/components/ui/dialog';
import { DateInput } from '@/components/ui/date-input';
import { FormError, Input } from '@/components/ui/form';
import { Card, Title } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { signOut } from '@/lib/session';

const zones = Intl.supportedValuesOf('timeZone');

export function Settings() {
  const { me, entity, canManage } = useBooks();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(entity.name);
  const [timezone, setTimezone] = useState(entity.timezone);
  const [locked, setLocked] = useState(entity.locked_through ?? '');
  const [deleting, setDeleting] = useState<'entity' | 'me'>();
  const save = useMutation({
    mutationFn: () => api.updateEntity(entity.id, { name: name.trim(), timezone, locked_through: locked || null }),
    onSuccess: async () => {
      await client.invalidateQueries();
      toast.success('Settings saved');
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      if (deleting === 'me') return api.deleteMe();
      await api.deleteEntity(entity.id);
    },
    onSuccess: async () => {
      if (deleting === 'me') {
        client.clear();
        location.assign('/signin');
        return;
      }
      await client.invalidateQueries({ queryKey: ['me'] });
      toast.success(`${entity.name} was deleted`);
      navigate('/open', { replace: true });
    },
  });

  return (
    <div className="grid max-w-2xl gap-4">
      <Title>Settings</Title>
      <Card className="p-5">
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(); }}>
          <fieldset disabled={!canManage || save.isPending} className="grid gap-4">
            <Input label="Name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} error={name.trim() ? null : 'Enter a name'} />
            <Input label="Currency" value={entity.base_currency} disabled hint="All totals are in this currency." />
            <Select label="Timezone" value={timezone} onChange={setTimezone} hint="Decides when a new day starts.">
              {(zones.includes(timezone) ? zones : [timezone, ...zones]).map((z) => <option key={z}>{z}</option>)}
            </Select>
            <DateInput label="Lock the books through" value={locked} onChange={setLocked}
              hint="Nothing on or before this date can be added or changed. Clear it to unlock." />
            <FormError error={save.error} />
            {canManage && <Button type="submit" busy={save.isPending} className="justify-self-start">Save</Button>}
          </fieldset>
        </form>
      </Card>
      {entity.kind === 'business' && <BusinessSettings />}
      <Members />
      <PlanCard me={me} />
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
        <div><p className="font-medium">{me.name}</p><p className="text-muted-foreground wrap-anywhere">{me.email}</p></div>
        <Button variant="outline" onClick={() => void signOut(client)}>Sign out</Button>
      </Card>
      {/* Closed, so that nobody ends up here by accident. */}
      <details className="mt-6 text-sm">
        <summary className="w-fit cursor-pointer rounded-md px-5 py-2 text-muted-foreground">Delete books or login</summary>
        <p className="px-5 pt-3 text-muted-foreground">Deleting is permanent and can’t be undone.</p>
        <div className="flex flex-wrap gap-2 px-5 pt-3">
          {entity.role === 'owner' && <Button variant="destructive" onClick={() => { remove.reset(); setDeleting('entity'); }}>Delete {entity.name}</Button>}
          <Button variant="destructive" onClick={() => { remove.reset(); setDeleting('me'); }}>Delete my login</Button>
        </div>
      </details>
      {deleting && (
        <Confirm title={deleting === 'me' ? 'Delete your login?' : `Delete ${entity.name}?`} action="Delete permanently" busy={remove.isPending} error={remove.error} word={deleting === 'me' ? 'delete' : entity.name}
          onConfirm={() => remove.mutate()} onClose={() => setDeleting(undefined)}>
          {deleting === 'me' ? 'This also deletes every set of books that only you can open, with all transactions and receipts.' : 'This deletes all its accounts, transactions and receipts for everyone who can open it.'}
        </Confirm>
      )}
    </div>
  );
}
