import { lineAmounts } from '@api/amounts';
import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type Contact, type Doc, type DocumentInput, type DocumentType, type TaxRates } from '@/api/client';
import { useBooks, useContacts, useDocument, useDocuments, useTaxRates, useWrite } from '@/api/queries';
import { AccountOptions } from '@/components/AccountOptions';
import { ContactDialog } from '@/components/ContactDialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { FormError, Input, Select, Textarea } from '@/components/ui/form';
import { Card, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { addDays, showDate, today } from '@/lib/dates';
import { decimal, percent, WORDS } from '@/lib/documents';
import { money } from '@/lib/money';

/** A new invoice, bill or credit, a copy of one (`?from=`), a credit for one (`?for=`), an invoice made from an estimate (`?estimate=`), or a draft to change. */
export function DocumentEdit({ type }: { type: DocumentType }) {
  const { entity, canPost } = useBooks();
  const { documentId } = useParams();
  const [params] = useSearchParams();
  const about = params.get('for');
  const estimate = type === 'invoice' ? params.get('estimate') : null;
  const from = params.get('from') ?? about ?? estimate;
  const [contacts, rates, source] = [useContacts(entity.id), useTaxRates(entity.id), useDocument(entity.id, documentId ?? from)];
  if (!canPost) return <Navigate to={`/e/${entity.id}/${WORDS[type].path}`} replace />;
  const error = contacts.error ?? rates.error ?? source.error;
  const waiting = !contacts.data || !rates.data || ((documentId || from) && !source.data);
  if (waiting) {
    return <Card>{error ? <LoadError error={error} retry={() => { void contacts.refetch(); void rates.refetch(); void source.refetch(); }} /> : <div className="p-5"><Skeleton className="h-96" /></div>}</Card>;
  }
  if (documentId && source.data!.state !== 'draft' && (type !== 'estimate' || source.data!.state === 'invoiced')) return <Navigate to={`/e/${entity.id}/${WORDS[type].path}/${documentId}`} replace />;
  return <Form key={documentId ?? from ?? 'new'} type={type} source={source.data} editing={Boolean(documentId)} about={about} estimate={estimate} contacts={contacts.data!} rates={rates.data!.data} />;
}

type Line = { key: number; description: string; quantity: string; price: string; account: string; rate: string };
const TERMS = 14;
/** How many days an estimate is valid. */
const VALID = 30;

function Form({ type, source, editing, about, estimate, contacts, rates }: { type: DocumentType; source?: Doc; editing: boolean; about: string | null; estimate: string | null; contacts: Contact[]; rates: TaxRates['data'] }) {
  const { entity, accounts } = useBooks();
  const navigate = useNavigate();
  const words = WORDS[type];
  const currency = entity.base_currency;
  const list = `/e/${entity.id}/${words.path}`;
  // Someone else may save this draft meanwhile. The server then refuses this version instead of losing theirs.
  const [draft] = useState(editing ? source : undefined);
  const taxed = entity.tax_registered;
  const usableRates = (id: string) => rates.filter((r) => !r.archived || r.id === id);
  const fits = accounts.filter((a) => (words.sale ? a.type === 'income' : a.type === 'expense') && !a.archived);
  const assets = !words.sale ? accounts.filter((a) => a.type === 'asset' && a.subtype === 'other' && a.currency === currency) : [];

  const credits = words.credits;
  const nextKey = useRef(1);
  const blank = (like?: Line): Line => ({
    key: nextKey.current++, description: '', quantity: '1', price: '', account: like?.account ?? (words.sale ? (fits[0]?.id ?? '') : ''),
    rate: like ? like.rate : taxed ? (rates.find((r) => !r.archived)?.id ?? '') : '',
  });
  const [lines, setLines] = useState<Line[]>(() => source?.lines.map((l) => ({
    key: nextKey.current++, description: l.description, quantity: l.quantity, price: l.unit_price, account: l.account_id, rate: taxed ? (l.tax_rate_id ?? '') : '',
  })) ?? [blank()]);
  const now = today(entity.timezone);
  const [added, setAdded] = useState<Contact>();
  const everyone = added && !contacts.some((c) => c.id === added.id) ? [...contacts, added] : contacts;
  const [contact, setContact] = useState(source && (editing || !contacts.find((c) => c.id === source.contact_id)?.archived) ? source.contact_id : '');
  const [corrects, setCorrects] = useState(about ?? draft?.corrects_id ?? '');
  const [adding, setAdding] = useState(false);
  const [number, setNumber] = useState(draft?.number ?? '');
  const [issued, setIssued] = useState(draft?.issue_date ?? now);
  const offer = type === 'estimate';
  const termsOf = (id: string, all = everyone) => offer ? VALID : all.find((c) => c.id === id)?.payment_terms_days ?? TERMS;
  const [due, setDue] = useState(draft?.due_date ?? addDays(now, termsOf(contact)));
  const [ownDue, setOwnDue] = useState(editing);
  const [inclusive, setInclusive] = useState(source?.tax_inclusive ?? false);
  const [notes, setNotes] = useState((!about && source?.notes) || '');
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [idempotencyKey] = useState(newKey);

  const suggestDue = (date: string, terms: number) => { if (!ownDue && date) setDue(addDays(date, terms)); };
  const choose = (c: string, all = everyone) => {
    setContact(c);
    if (c !== contact) setCorrects('');
    fixed('contact', 'due');
    suggestDue(issued, termsOf(c, all));
  };
  /** Takes away the red note once the field it is about was changed. */
  const fixed = (...names: string[]) => setProblems((old) => Object.fromEntries(Object.entries(old).filter(([name]) => !names.includes(name))));
  const change = (key: number, patch: Partial<Line>) => {
    fixed(...Object.keys(patch).map((name) => `${name}${key}`));
    setLines((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  // The same calculation as the server's, so what is shown here is what will be saved.
  const read = lines.map((l) => {
    const quantity = decimal(l.quantity || '1', { wholeDigits: 9 });
    const price = decimal(l.price, { wholeDigits: 12, negative: true });
    const ppm = rates.find((r) => r.id === l.rate)?.rate_ppm ?? 0;
    return { quantity, price, ...(quantity !== null && price !== null ? lineAmounts({ quantity, unit_price: price }, currency, ppm, taxed && inclusive) : { net: 0, tax: 0 }) };
  });
  const [subtotal, tax] = [read.reduce((n, l) => n + l.net, 0), read.reduce((n, l) => n + l.tax, 0)];

  const save = useWrite(entity.id, (body: DocumentInput) =>
    (draft ? api.updateDocument(entity.id, draft.id, { ...body, revision: draft.revision }) : api.createDocument(entity.id, body, idempotencyKey)), (saved) => {
    toast.success(offer ? 'Estimate saved' : 'Draft saved');
    navigate(`${list}/${saved.id}`, { replace: true });
  });

  function submit() {
    const found: Record<string, string> = {};
    if (!contact) found.contact = `Choose a ${words.contact.toLowerCase()}`;
    if (!issued) found.issued = 'Choose a date';
    if (credits) { /* has no due date */ } else if (!due) found.due = 'Choose a date';
    else if (due < issued) found.due = `Must not be before the ${words.lower} date`;
    lines.forEach((l, i) => {
      if (!l.description.trim()) found[`description${l.key}`] = 'Describe it';
      if (read[i]!.quantity === null) found[`quantity${l.key}`] = 'Not a number';
      if (read[i]!.price === null) found[`price${l.key}`] = 'Enter a price';
      if (!l.account) found[`account${l.key}`] = 'Choose a category';
    });
    setProblems(found);
    if (Object.keys(found).length) return;
    save.mutate({
      type, contact_id: contact, number: number.trim() || null, issue_date: issued, ...(credits ? { corrects_id: corrects || null } : { due_date: due }), ...(estimate && !draft ? { estimate_id: estimate } : {}), tax_inclusive: taxed && inclusive, notes: notes.trim() || null,
      lines: lines.map((l, i) => ({ description: l.description.trim(), quantity: read[i]!.quantity!, unit_price: read[i]!.price!, account_id: l.account, tax_rate_id: l.rate || null })),
    });
  }

  return (
    <div className="grid gap-4">
      <Title>{editing ? `Edit ${words.lower}` : `New ${words.lower}`}</Title>
      {estimate && source && <p className="rounded-lg bg-accent px-5 py-3 text-sm text-accent-foreground">Filled in from estimate {source.number}. Change what turned out differently, then save.</p>}
      {offer && (draft?.state === 'accepted' || draft?.state === 'declined') && <p className="rounded-lg bg-accent px-5 py-3 text-sm text-accent-foreground">{draft.contact_name} already {draft.state} this. If you change it, it waits for a new answer.</p>}
      <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-4">
          <Card className="grid items-start gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <Select label={words.contact} value={contact} error={problems.contact} onChange={(e) => (e.target.value === 'new' ? setAdding(true) : choose(e.target.value))}>
              <option value="">Choose</option>
              {everyone.filter((c) => !c.archived || c.id === contact).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="new">Add someone new…</option>
            </Select>
            <Input label={`${words.one} number`} value={number} maxLength={50} onChange={(e) => setNumber(e.target.value)} placeholder={words.sale ? 'Next number' : 'From the vendor'} />
            <Input label={`${words.one} date`} type="date" value={issued} error={problems.issued} onChange={(e) => { fixed('issued', 'due'); setIssued(e.target.value); suggestDue(e.target.value, termsOf(contact)); }} />
{credits ? <About type={credits} contact={contact} value={corrects} onChange={setCorrects} />
              : <Input label={offer ? 'Valid until' : 'Due date'} type="date" value={due} min={issued || undefined} error={problems.due} onChange={(e) => { fixed('due'); setDue(e.target.value); setOwnDue(true); }} />}
          </Card>

          <Card className="min-w-0 p-5">
            <ol className="grid gap-5 lg:gap-3">
              {lines.map((l, i) => {
                const heading = (text: string) => <><span className={i ? 'lg:sr-only' : ''}>{text}</span><span className="sr-only"> of line {i + 1}</span></>;
                return (
                  <li key={l.key} className="grid grid-cols-6 items-start gap-3 max-lg:border-b max-lg:pb-5 lg:grid-cols-[minmax(0,2.6fr)_4.5rem_6.5rem_minmax(0,1.6fr)_minmax(0,1.6fr)_6.5rem_2.5rem]">
                    <Input label={heading('Description')} className="max-lg:col-span-6" value={l.description} maxLength={500} error={problems[`description${l.key}`]} onChange={(e) => change(l.key, { description: e.target.value })} />
                    <Input label={heading('Quantity')} className="max-lg:col-span-2" value={l.quantity} inputMode="decimal" autoComplete="off" error={problems[`quantity${l.key}`]} onChange={(e) => change(l.key, { quantity: e.target.value })} />
                    <Input label={heading('Unit price')} className="max-lg:col-span-4" value={l.price} inputMode="text" autoComplete="off" placeholder="0" error={problems[`price${l.key}`]} onChange={(e) => change(l.key, { price: e.target.value })} />
                    <Select label={heading('Category')} className={taxed ? 'max-lg:col-span-3' : 'max-lg:col-span-6 lg:col-span-2'} value={l.account} error={problems[`account${l.key}`]} onChange={(e) => change(l.key, { account: e.target.value })}>
                      <option value="">Choose</option>
                      <AccountOptions accounts={accounts} type={words.sale ? 'income' : 'expense'} selected={l.account} />
                      {assets.length > 0 && <optgroup label="Things you own">{assets.map((a) => (!a.archived || a.id === l.account) && <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>}
                    </Select>
                    {taxed && (
                      <Select label={heading('Tax')} className="max-lg:col-span-3" value={l.rate} onChange={(e) => change(l.key, { rate: e.target.value })}>
                        <option value="">No tax</option>
                        {usableRates(l.rate).map((r) => <option key={r.id} value={r.id}>{r.name}{r.rate_ppm && !r.name.includes('%') ? ` (${percent(r.rate_ppm)})` : ''}</option>)}
                      </Select>
                    )}
                    <p className={cn('text-right text-sm max-lg:col-span-5 max-lg:text-left', i > 0 && 'lg:mt-1.5')}>
                      <span className={i ? 'text-muted-foreground lg:sr-only' : 'text-muted-foreground lg:mb-1.5 lg:block'}>Amount </span>
                      <span className="font-medium tabular-nums lg:leading-10">{money(read[i]!.net + (taxed && inclusive ? read[i]!.tax : 0), currency)}</span>
                    </p>
                    <Button variant="ghost" size="icon" className={cn('justify-self-end max-lg:-mt-2.5', i ? 'lg:mt-1.5' : 'lg:mt-6.5')} disabled={lines.length === 1} aria-label={`Remove line ${i + 1}`}
                      onClick={() => setLines((rows) => rows.filter((r) => r.key !== l.key))}><X /></Button>
                  </li>
                );
              })}
            </ol>
            <div className="mt-4 flex flex-wrap items-start justify-between gap-4 border-t pt-4 text-sm max-lg:border-0 max-lg:pt-0">
              <div className="grid gap-3">
                <Button variant="link" size="link" className="justify-self-start" disabled={lines.length >= 50} onClick={() => setLines((rows) => [...rows, blank(rows.at(-1))])}><Plus /> Add a line</Button>
                {taxed && (
                  <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={inclusive} onChange={(e) => setInclusive(e.target.checked)} /> Prices include tax</label>
                )}
                {taxed && !rates.length && <p className="max-w-sm text-muted-foreground">Add your tax rates in <Link to={`/e/${entity.id}/settings`} className="text-accent-foreground underline underline-offset-4">Settings</Link> first.</p>}
              </div>
              <dl className="ml-auto grid min-w-48 grid-cols-2 gap-x-8 gap-y-1.5 text-right tabular-nums" aria-live="polite">
                {taxed && <><dt className="text-muted-foreground">Subtotal</dt><dd>{money(subtotal, currency)}</dd><dt className="text-muted-foreground">Tax</dt><dd>{money(tax, currency)}</dd></>}
                <dt className="font-semibold">Total</dt><dd className="text-base font-semibold">{money(subtotal + tax, currency)}</dd>
              </dl>
            </div>
          </Card>

          <Card className="p-5">
            <Textarea label={words.sale ? `Message on the ${words.lower}` : 'Notes'} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </Card>
          <FormError error={save.error} />
          {Object.keys(problems).length > 0 && <FormError error="Check the fields marked in red." />}
          <div className="flex justify-end gap-2">
            <Link to={draft ? `${list}/${draft.id}` : list} className={buttonVariants({ variant: 'outline' })}>Cancel</Link>
            <Button type="submit" busy={save.isPending}>{offer ? 'Save estimate' : 'Save draft'}</Button>
          </div>
        </fieldset>
      </form>
      {adding && <ContactDialog onClose={() => setAdding(false)} onSaved={(c) => { setAdded(c); choose(c.id, [...everyone, c]); }} />}
    </div>
  );
}

/** Which invoice or bill a credit is about. */
function About({ type, contact, value, onChange }: { type: 'invoice' | 'bill'; contact: string; value: string; onChange: (id: string) => void }) {
  const { entity } = useBooks();
  const known = useDocument(entity.id, value || null).data;
  const recent = useDocuments(entity.id, { type, contact_id: contact || undefined, limit: 50 }).data?.pages[0]?.data ?? [];
  const list = contact ? recent.filter((d) => d.state !== 'draft' && d.state !== 'void' && d.contact_id === contact) : [];
  const all = known && !list.some((d) => d.id === known.id) ? [known, ...list] : list;
  return (
    <Select label={`For ${WORDS[type].lower}`} value={value} disabled={!contact} onChange={(e) => onChange(e.target.value)}>
      <option value="">None in particular</option>
      {all.map((d) => <option key={d.id} value={d.id}>{d.number ?? showDate(d.issue_date)} · {money(d.total_minor, d.currency)}</option>)}
    </Select>
  );
}
