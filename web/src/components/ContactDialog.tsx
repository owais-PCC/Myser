import { useState } from 'react';
import { toast } from 'sonner';
import { api, newKey, type Contact } from '@/api/client';
import { useBooks, useWrite } from '@/api/queries';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { FormError, Input, Textarea } from './ui/form';

/** Adds or edits a customer or vendor. */
export function ContactDialog({ contact, onSaved, onClose }: { contact?: Contact; onSaved?: (contact: Contact) => void; onClose: () => void }) {
  const { entity } = useBooks();
  const [form, setForm] = useState({
    name: contact?.name ?? '', email: contact?.email ?? '', phone: contact?.phone ?? '', address: contact?.address ?? '',
    tax_number: contact?.tax_number ?? '', terms: contact?.payment_terms_days?.toString() ?? '', notes: contact?.notes ?? '',
  });
  const [checked, setChecked] = useState(false);
  const [key] = useState(newKey);
  const field = (name: keyof typeof form) => ({
    value: form[name], onChange: (e: { target: { value: string } }) => setForm((old) => ({ ...old, [name]: e.target.value })),
  });
  const badEmail = form.email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(form.email.trim());
  const badTerms = form.terms.trim() !== '' && !(/^\d+$/.test(form.terms.trim()) && Number(form.terms) <= 365);
  const done = (message: string) => (saved: Contact) => {
    toast.success(message);
    onSaved?.(saved);
    onClose();
  };
  const save = useWrite(entity.id, () => {
    const text = (value: string) => value.trim() || null;
    const body = {
      name: form.name.trim(), email: text(form.email), phone: text(form.phone), address: text(form.address), tax_number: text(form.tax_number),
      payment_terms_days: form.terms.trim() ? Number(form.terms) : null, notes: text(form.notes),
    };
    return contact ? api.updateContact(entity.id, contact.id, body) : api.createContact(entity.id, body, key);
  }, done('Saved'));
  const archive = useWrite(entity.id, () => api.updateContact(entity.id, contact!.id, { archived: !contact!.archived }), done(contact?.archived ? 'Restored' : 'Archived'));
  return (
    <Dialog title={contact ? 'Edit contact' : 'Add contact'} onClose={onClose}>
      <form noValidate className="grid gap-4" onSubmit={(e) => {
        e.preventDefault();
        // The dialog can be open from inside the form of an invoice, and React passes the event on to it.
        e.stopPropagation();
        setChecked(true);
        if (form.name.trim() && !badEmail && !badTerms) save.mutate(undefined);
      }}>
        <Input label="Name" {...field('name')} maxLength={100} autoFocus error={checked && !form.name.trim() ? 'Enter a name' : null} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Input label="Email" type="email" {...field('email')} maxLength={254} error={checked && badEmail ? 'Not an email address' : null} />
          <Input label="Phone" type="tel" {...field('phone')} maxLength={50} />
          <Input label="Tax number" {...field('tax_number')} maxLength={50} />
          <Input label="Days to pay" inputMode="numeric" {...field('terms')} placeholder="14" error={checked && badTerms ? 'Enter 0 to 365 days' : null} />
        </div>
        <Textarea label="Address" {...field('address')} maxLength={500} />
        <Textarea label="Notes" {...field('notes')} maxLength={2000} hint="Only for you. Never printed." />
        <FormError error={save.error ?? archive.error} />
        <div className="flex justify-between gap-2">
          {contact ? <Button variant="outline" busy={archive.isPending} disabled={save.isPending} onClick={() => archive.mutate(undefined)}>{contact.archived ? 'Restore' : 'Archive'}</Button> : <span />}
          <Button type="submit" busy={save.isPending} disabled={archive.isPending}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}
