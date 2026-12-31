import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Contact } from '@/api/client';
import { useBooks, useContacts } from '@/api/queries';
import { ContactDialog } from '@/components/ContactDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Card, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { money } from '@/lib/money';

export function Contacts() {
  const { entity, canPost } = useBooks();
  const { data, error, refetch } = useContacts(entity.id);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Contact | 'new'>();
  const text = search.trim().toLowerCase();
  const shown = data?.filter((c) => (showArchived || !c.archived) && [c.name, c.email, c.phone].some((v) => v?.toLowerCase().includes(text)));
  const owes = (minor: number) => money(minor, entity.base_currency);

  return (
    <div className="grid gap-4">
      <Title actions={canPost && <Button size="sm" onClick={() => setEditing('new')}><Plus /> Add contact</Button>}>Contacts</Title>
      {data && data.length > 5 && <Input label="Search" type="search" className="sm:max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or phone" />}
      <Card className="overflow-hidden">
        {error && !data ? <LoadError error={error} retry={() => void refetch()} />
          : !shown ? <div className="p-5"><Skeleton className="h-40" /></div>
            : !shown.length ? <Empty title={text ? 'Nobody matches' : 'No contacts yet'}>{!text && canPost && 'Add the customers you invoice and the vendors who bill you.'}</Empty> : (
              <ul className="divide-y">
                {shown.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
                    <div className="min-w-40 flex-1">
                      <button type="button" onClick={() => setEditing(c)} disabled={!canPost} className="text-left font-medium wrap-anywhere underline-offset-4 enabled:hover:underline">{c.name}</button>
                      {c.archived && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Archived</span>}
                      <p className="text-muted-foreground wrap-anywhere">
                        {[c.is_customer && 'Customer', c.is_vendor && 'Vendor', c.email ?? c.phone].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="grid gap-1 text-right tabular-nums">
                      {c.receivable_minor > 0 && <Link className="underline-offset-4 hover:underline" to={`../invoices?state=unpaid&contact=${c.id}`}>Owes you <strong className="font-medium">{owes(c.receivable_minor)}</strong></Link>}
                      {c.receivable_minor < 0 && <Link className="underline-offset-4 hover:underline" to={`../invoices/credits?state=unpaid&contact=${c.id}`}>In credit <strong className="font-medium">{owes(-c.receivable_minor)}</strong></Link>}
                      {c.payable_minor < 0 && <Link className="underline-offset-4 hover:underline" to={`../bills/credits?state=unpaid&contact=${c.id}`}>Owes you a credit of <strong className="font-medium">{owes(-c.payable_minor)}</strong></Link>}
                      {c.payable_minor > 0 && <Link className="underline-offset-4 hover:underline" to={`../bills?state=unpaid&contact=${c.id}`}>You owe <strong className="font-medium">{owes(c.payable_minor)}</strong></Link>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
      </Card>
      {data?.some((c) => c.archived) && <Button variant="link" size="link" className="justify-self-start" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Hide archived' : 'Show archived'}</Button>}
      {editing && <ContactDialog contact={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}
