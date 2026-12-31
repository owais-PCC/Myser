import { Copy, Pencil, Printer, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { api, ApiError, newKey, type Contact, type Doc, type DocumentType } from '@/api/client';
import { useBooks, useContacts, useDocument, useTaxRates, useWrite } from '@/api/queries';
import { DocumentState } from '@/components/DocumentState';
import { DeletePayment, PaymentDialog } from '@/components/Payment';
import { Button, buttonVariants } from '@/components/ui/button';
import { Confirm } from '@/components/ui/dialog';
import { Card, Empty, LoadError, Skeleton, Title } from '@/components/ui/misc';
import { showDate } from '@/lib/dates';
import { percent, showDecimal, WORDS } from '@/lib/documents';
import { money } from '@/lib/money';

export function DocumentView({ type }: { type: DocumentType }) {
  const { entity } = useBooks();
  const { documentId = '' } = useParams();
  const { data, error, refetch } = useDocument(entity.id, documentId);
  if (data && data.type === type) return <View key={documentId} doc={data} />;
  if (data || (error instanceof ApiError && error.status === 404)) {
    return <Card><Empty title={`There is no such ${WORDS[type].lower}`}><Link to=".." relative="path" className={buttonVariants({ variant: 'outline' })}>All {WORDS[type].many.toLowerCase()}</Link></Empty></Card>;
  }
  return <Card>{error ? <LoadError error={error} retry={() => void refetch()} /> : <div className="p-5"><Skeleton className="h-96" /></div>}</Card>;
}

type Asking = 'issue' | 'void' | 'delete' | 'pay' | { payment: string };

function View({ doc }: { doc: Doc }) {
  const { entity, accounts, canPost } = useBooks();
  const navigate = useNavigate();
  const contact = useContacts(entity.id).data?.find((c) => c.id === doc.contact_id);
  const words = WORDS[doc.type];
  const list = `/e/${entity.id}/${words.path}`;
  const name = `${words.one}${doc.number ? ` ${doc.number}` : ''}`;
  const unpaid = doc.state === 'open' || doc.state === 'overdue';
  const [asking, setAsking] = useState<Asking>();
  const [key] = useState(newKey);
  const close = () => setAsking(undefined);
  const done = (message: string) => () => { toast.success(message); close(); };
  const issue = useWrite(entity.id, () => api.issueDocument(entity.id, doc.id, doc.revision, key), done(doc.type === 'invoice' ? 'Invoice issued' : 'Bill recorded'));
  const cancel = useWrite(entity.id, () => api.voidDocument(entity.id, doc.id), done('Voided'));
  const remove = useWrite(entity.id, () => api.deleteDraft(entity.id, doc.id), () => {
    toast.success('Draft deleted');
    navigate(list, { replace: true });
  });

  // Browsers suggest the page's title as the name of a saved PDF.
  useEffect(() => {
    const old = document.title;
    document.title = `${entity.name} ${name}`;
    return () => { document.title = old; };
  }, [entity.name, name]);

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-4">
      {/* Everything else prints sideways. */}
      <style>{'@page { size: portrait; margin: 16mm; }'}</style>
      <div className="print:hidden">
        <Title actions={(
          <>
            {canPost && doc.state === 'draft' && <><Button size="sm" variant="outline" onClick={() => setAsking('delete')}>Delete</Button>
              <Link to="edit" className={buttonVariants({ size: 'sm', variant: 'outline' })}><Pencil /> Edit</Link></>}
            {canPost && doc.state !== 'draft' && <Link to={`${list}/new?from=${doc.id}`} className={buttonVariants({ size: 'sm', variant: 'outline' })}><Copy /> Duplicate</Link>}
            {canPost && unpaid && doc.paid_minor === 0 && <Button size="sm" variant="outline" onClick={() => setAsking('void')}>Void</Button>}
            {doc.type === 'invoice' && <Button size="sm" variant="outline" onClick={() => window.print()}><Printer /> Print or PDF</Button>}
            {canPost && doc.state === 'draft' && <Button size="sm" onClick={() => setAsking('issue')}>{words.issue}</Button>}
            {canPost && unpaid && <Button size="sm" onClick={() => setAsking('pay')}>Record payment</Button>}
          </>
        )}>
          <span className="flex flex-wrap items-center gap-3">{name} <DocumentState state={doc.state} /></span>
        </Title>
      </div>
      {doc.state === 'draft' && canPost && (
        <p className="rounded-2xl bg-accent px-5 py-3 text-sm text-accent-foreground print:hidden">
          {doc.type === 'invoice' ? 'Check this draft, then issue it. It gets its number then, and counts as income from its date.' : 'Check this draft, then record it. It counts as an expense from its date.'}
        </p>
      )}
      <Paper doc={doc} contact={contact} accountName={(id) => accounts.find((a) => a.id === id)?.name ?? ''} />
      {doc.payments.length > 0 && (
        <Card className="p-5 text-sm print:hidden">
          <h2 className="font-semibold">Payments</h2>
          <ul className="mt-2 divide-y">
            {doc.payments.map((p) => (
              <li key={p.id} className="flex min-h-11 items-center gap-3">
                <span className="min-w-0 flex-1">{showDate(p.date)} <span className="text-muted-foreground">· {accounts.find((a) => a.id === p.account_id)?.name}</span></span>
                <span className="font-medium tabular-nums">{money(p.amount_minor, doc.currency)}</span>
                {canPost && <Button size="icon" variant="ghost" aria-label={`Delete the payment of ${showDate(p.date)}`} onClick={() => setAsking({ payment: p.id })}><X /></Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {asking === 'pay' && <PaymentDialog doc={doc} onClose={close} />}
      {typeof asking === 'object' && <DeletePayment id={asking.payment} onDone={close} onClose={close} />}
      {asking === 'issue' && (
        <Confirm title={doc.type === 'invoice' ? 'Issue this invoice?' : 'Record this bill?'} action={words.issue} primary busy={issue.isPending} error={issue.error} onConfirm={() => issue.mutate(undefined)} onClose={close}>
          It can’t be changed afterwards. To correct it, you void it and make a new one from a copy.
        </Confirm>
      )}
      {asking === 'void' && (
        <Confirm title={`Void ${name}?`} action="Void" busy={cancel.isPending} error={cancel.error} onConfirm={() => cancel.mutate(undefined)} onClose={close}>
          It stays in the list but no longer counts. {doc.type === 'invoice' && 'Its number isn’t used again.'}
        </Confirm>
      )}
      {asking === 'delete' && (
        <Confirm title="Delete this draft?" action="Delete" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={close}>It hasn’t been counted anywhere yet.</Confirm>
      )}
    </div>
  );
}

/** The invoice itself: the same on screen, on paper and in a PDF. */
function Paper({ doc, contact, accountName }: { doc: Doc; contact?: Contact; accountName: (id: string) => string }) {
  const { entity } = useBooks();
  const rates = useTaxRates(entity.id).data?.data ?? [];
  const { currency } = doc;
  const sale = doc.type === 'invoice';
  const exact = (minor: number) => money(minor, currency, { exact: true });
  const taxed = doc.lines.some((l) => l.tax_rate_id);
  const rateName = (id: string) => rates.find((r) => r.id === id)?.name ?? 'Tax';
  const taxes = [...new Set(doc.lines.filter((l) => l.tax_minor).map((l) => l.tax_rate_id!))].map((id) => ({
    id, ppm: rates.find((r) => r.id === id)?.rate_ppm, tax: doc.lines.filter((l) => l.tax_rate_id === id).reduce((n, l) => n + l.tax_minor, 0),
  }));
  const taxNumber = entity.country === 'AU' ? 'ABN' : 'Tax number';
  const us = (
    <div>
      <p className="text-lg font-semibold wrap-anywhere">{entity.name}</p>
      {entity.invoice_details && <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">{entity.invoice_details}</p>}
      {entity.tax_number && <p className="text-muted-foreground">{taxNumber}: {entity.tax_number}</p>}
    </div>
  );
  const them = (
    <div>
      <p className="text-muted-foreground">{sale ? 'Bill to' : 'From'}</p>
      <p className="font-medium wrap-anywhere">{doc.contact_name}</p>
      {contact?.address && <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">{contact.address}</p>}
      {contact?.tax_number && <p className="text-muted-foreground">{taxNumber}: {contact.tax_number}</p>}
    </div>
  );
  return (
    <Card className="grid gap-8 p-5 text-sm sm:p-10 print:border-0 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-6">
        {sale ? us : them}
        <p className="text-2xl font-semibold tracking-tight">
          {sale && entity.tax_registered ? 'Tax invoice' : WORDS[doc.type].one}
          {(doc.state === 'draft' || doc.state === 'void') && <span className="hidden text-destructive print:inline"> ({doc.state})</span>}
        </p>
      </div>
      <div className="flex flex-wrap justify-between gap-6">
        {sale ? them : <span />}
        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 [&_dd]:text-right [&_dt]:text-muted-foreground">
          <dt>Number</dt><dd>{doc.number ?? (sale ? 'On issuing' : 'None')}</dd>
          <dt>Date</dt><dd>{showDate(doc.issue_date)}</dd>
          <dt>Due</dt><dd>{showDate(doc.due_date)}</dd>
        </dl>
      </div>
      <table className="w-full">
        <thead className="border-b text-left text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 font-medium">Description</th>
            <th scope="col" className="w-16 py-2 pl-3 text-right font-medium max-sm:hidden print:table-cell">Qty</th>
            <th scope="col" className="w-28 py-2 pl-3 text-right font-medium max-sm:hidden print:table-cell">Unit price</th>
            {taxed && <th scope="col" className="w-28 py-2 pl-3 text-right font-medium max-sm:hidden print:table-cell">Tax</th>}
            <th scope="col" className="w-32 py-2 pl-3 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y border-b">
          {doc.lines.map((l, i) => (
            <tr key={i} className="align-top [&>td]:py-3 [&>td+td]:pl-3">
              <td>
                <p className="whitespace-pre-line wrap-anywhere">{l.description}</p>
                <p className="text-muted-foreground sm:hidden print:hidden">{showDecimal(l.quantity)} × {showDecimal(l.unit_price, currency)}{l.tax_rate_id && ` · ${rateName(l.tax_rate_id)}`}</p>
                <p className="text-muted-foreground print:hidden">{accountName(l.account_id)}</p>
              </td>
              <td className="text-right tabular-nums max-sm:hidden print:table-cell">{showDecimal(l.quantity)}</td>
              <td className="text-right tabular-nums max-sm:hidden print:table-cell">{showDecimal(l.unit_price, currency)}</td>
              {taxed && <td className="text-right max-sm:hidden print:table-cell">{l.tax_rate_id ? rateName(l.tax_rate_id) : '—'}</td>}
              <td className="text-right tabular-nums">{exact(l.net_minor + (doc.tax_inclusive ? l.tax_minor : 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap justify-between gap-6 break-inside-avoid">
        <p className="max-w-sm whitespace-pre-line wrap-anywhere">{doc.notes}</p>
        <dl className="ml-auto grid min-w-56 grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 tabular-nums [&_dd]:text-right">
          {taxed && <><dt className="text-muted-foreground">Subtotal without tax</dt><dd>{exact(doc.subtotal_minor)}</dd></>}
          {taxes.map((t) => <div key={t.id} className="contents"><dt className="text-muted-foreground">{rateName(t.id)}{t.ppm && !rateName(t.id).includes('%') ? ` (${percent(t.ppm)})` : ''}</dt><dd>{exact(t.tax)}</dd></div>)}
          <dt className="font-semibold">Total ({currency})</dt><dd className="font-semibold">{exact(doc.total_minor)}</dd>
          {doc.paid_minor > 0 && <><dt className="text-muted-foreground">Paid</dt><dd>{exact(-doc.paid_minor)}</dd></>}
          {(doc.state === 'open' || doc.state === 'overdue' || doc.state === 'paid') && <><dt className="border-t pt-2 text-base font-semibold">Amount due</dt><dd className="border-t pt-2 text-base font-semibold">{exact(doc.due_minor)}</dd></>}
        </dl>
      </div>
    </Card>
  );
}
