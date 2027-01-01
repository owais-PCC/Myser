import { Copy, FileText, Pencil, Printer, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { api, ApiError, newKey, type Contact, type Doc, type DocumentType } from '@/api/client';
import { useBooks, useContacts, useDocument, useTaxRates, useWrite } from '@/api/queries';
import { RemoveCredit, UnusedCredit, UseCreditDialog } from '@/components/Credit';
import { DocumentState } from '@/components/DocumentState';
import { DeletePayment, PaymentDialog } from '@/components/Payment';
import { Button, buttonVariants } from '@/components/ui/button';
import { Confirm } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/form';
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

const NEXT: Record<DocumentType, string> = {
  invoice: 'Check this draft, then issue it. It gets its number then, and counts as income from its date.',
  bill: 'Check this draft, then record it. It counts as an expense from its date.',
  credit_note: 'Check this draft, then issue it. It lowers your income from its date. After that you can use it on invoices or pay it back.',
  vendor_credit: 'Check this draft, then record it. It lowers your expenses from its date. After that you can use it on bills or record a refund.',
  estimate: '',
};

type Asking = 'issue' | 'void' | 'delete' | 'pay' | 'use' | { payment: string } | { credit: string; from: string };

function View({ doc }: { doc: Doc }) {
  const { entity, accounts, canPost } = useBooks();
  const navigate = useNavigate();
  const contact = useContacts(entity.id).data?.find((c) => c.id === doc.contact_id);
  const words = WORDS[doc.type];
  const list = `/e/${entity.id}/${words.path}`;
  const name = `${words.one}${doc.number ? ` ${doc.number}` : ''}`;
  const estimate = doc.type === 'estimate';
  const offered = estimate && doc.state !== 'invoiced';
  const unpaid = !estimate && (doc.state === 'open' || doc.state === 'overdue');
  const credit = Boolean(words.credits);
  const live = doc.state !== 'draft' && doc.state !== 'void';
  const [asking, setAsking] = useState<Asking>();
  const [key] = useState(newKey);
  const close = () => setAsking(undefined);
  const done = (message: string) => () => { toast.success(message); close(); };
  const issue = useWrite(entity.id, () => api.issueDocument(entity.id, doc.id, doc.revision, key), done(`${words.one} ${words.sale ? 'issued' : 'recorded'}`));
  const cancel = useWrite(entity.id, () => api.voidDocument(entity.id, doc.id), done('Voided'));
  const remove = useWrite(entity.id, () => api.deleteDraft(entity.id, doc.id), () => {
    toast.success(estimate ? 'Estimate deleted' : 'Draft deleted');
    navigate(list, { replace: true });
  });

  const answer = useWrite(entity.id, (said: 'accepted' | 'declined' | null) => api.answerEstimate(entity.id, doc.id, said), () => undefined);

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
            {canPost && (doc.state === 'draft' || offered) && <><Button size="sm" variant="outline" onClick={() => setAsking('delete')}>Delete</Button>
              <Link to="edit" className={buttonVariants({ size: 'sm', variant: 'outline' })}><Pencil /> Edit</Link></>}
            {canPost && doc.state !== 'draft' && <Link to={`${list}/new?from=${doc.id}`} className={buttonVariants({ size: 'sm', variant: 'outline' })}><Copy /> Duplicate</Link>}
            {canPost && live && words.credit && <Link to={`/e/${entity.id}/${WORDS[words.credit].path}/new?for=${doc.id}`} className={buttonVariants({ size: 'sm', variant: 'outline' })}><Undo2 /> Credit</Link>}
            {canPost && unpaid && doc.paid_minor === 0 && <Button size="sm" variant="outline" onClick={() => setAsking('void')}>Void</Button>}
            {words.sale && <Button size="sm" variant="outline" onClick={() => window.print()}><Printer /> Print or PDF</Button>}
            {canPost && doc.state === 'draft' && <Button size="sm" onClick={() => setAsking('issue')}>{words.issue}</Button>}
            {canPost && offered && <Link to={`/e/${entity.id}/invoices/new?estimate=${doc.id}`} className={buttonVariants({ size: 'sm' })}><FileText /> Make invoice</Link>}
            {canPost && unpaid && !credit && <Button size="sm" onClick={() => setAsking('pay')}>Record payment</Button>}
            {canPost && unpaid && credit && <><Button size="sm" variant="outline" onClick={() => setAsking('pay')}>Record refund</Button>
              <Button size="sm" onClick={() => setAsking('use')}>Use on {WORDS[words.credits!].many.toLowerCase()}</Button></>}
          </>
        )}>
          <span className="flex flex-wrap items-center gap-3">{name} <DocumentState doc={doc} /></span>
        </Title>
      </div>
      {doc.state === 'draft' && canPost && (
        <p className="rounded-lg bg-accent px-5 py-3 text-sm text-accent-foreground print:hidden">
          {NEXT[doc.type]}
        </p>
      )}
      {estimate && doc.invoice_id && (
        <p className="rounded-lg bg-accent px-5 py-3 text-sm text-accent-foreground print:hidden">This became <Link to={`/e/${entity.id}/invoices/${doc.invoice_id}`} className="font-medium underline underline-offset-4">invoice {doc.invoice_number ?? '(draft)'}</Link>.</p>
      )}
      {canPost && offered && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-accent px-5 py-3 text-sm text-accent-foreground print:hidden">
          <p className="min-w-48 flex-1">{doc.state === 'accepted' ? `${doc.contact_name} accepted this. You can make the invoice.` : doc.state === 'declined' ? `${doc.contact_name} declined this.` : `Print it or save it as a PDF for ${doc.contact_name}. What did they say?`}</p>
          {doc.state === 'accepted' || doc.state === 'declined' ? <Button size="sm" variant="outline" busy={answer.isPending} onClick={() => answer.mutate(null)}>Undo</Button> : (
            <span className="flex gap-2">
              <Button size="sm" variant="outline" disabled={answer.isPending} onClick={() => answer.mutate('declined')}>Declined</Button>
              <Button size="sm" variant="outline" disabled={answer.isPending} onClick={() => answer.mutate('accepted')}>Accepted</Button>
            </span>
          )}
          <FormError error={answer.error} />
        </div>
      )}
      {canPost && unpaid && !credit && <UnusedCredit doc={doc} />}
      {canPost && words.credit && doc.paid_minor > 0 && (
        <p className="text-sm text-muted-foreground print:hidden">
          Something was already paid or credited here, so this {words.lower} can’t be voided. To correct it, <Link to={`/e/${entity.id}/${WORDS[words.credit].path}/new?for=${doc.id}`} className="text-accent-foreground underline underline-offset-4">add a {WORDS[words.credit].lower}</Link>{!words.sale && ' (also called a debit note)'}.
        </p>
      )}
      <Paper doc={doc} contact={contact} accountName={(id) => accounts.find((a) => a.id === id)?.name ?? ''} />
      {doc.payments.length > 0 && (
        <Card className="p-5 text-sm print:hidden">
          <h2 className="font-semibold">{credit ? 'Refunds' : 'Payments'}</h2>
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

      {doc.credits.length > 0 && (
        <Card className="p-5 text-sm print:hidden">
          <h2 className="font-semibold">{credit ? 'Used on' : 'Credits'}</h2>
          <ul className="mt-2 divide-y">
            {doc.credits.map((c) => (
              <li key={c.document_id} className="flex min-h-11 items-center gap-3">
                <span className="min-w-0 flex-1"><Link to={`/e/${entity.id}/${WORDS[c.type].path}/${c.document_id}`} className="text-accent-foreground underline underline-offset-4">{c.number ?? WORDS[c.type].one}</Link> <span className="text-muted-foreground">· {showDate(c.date)}</span></span>
                <span className="font-medium tabular-nums">{money(c.amount_minor, doc.currency)}</span>
                {canPost && <Button size="icon" variant="ghost" aria-label={`Remove ${c.number ?? 'this credit'}`} onClick={() => setAsking(credit ? { credit: doc.id, from: c.document_id } : { credit: c.document_id, from: doc.id })}><X /></Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {asking === 'use' && <UseCreditDialog credit={doc} onClose={close} />}
      {typeof asking === 'object' && 'credit' in asking && <RemoveCredit {...asking} onClose={close} />}
      {asking === 'pay' && <PaymentDialog doc={doc} onClose={close} />}
      {typeof asking === 'object' && 'payment' in asking && <DeletePayment id={asking.payment} onDone={close} onClose={close} />}
      {asking === 'issue' && (
        <Confirm title={`${words.sale ? 'Issue' : 'Record'} this ${words.lower}?`} action={words.issue} primary busy={issue.isPending} error={issue.error} onConfirm={() => issue.mutate(undefined)} onClose={close}>
          It can’t be changed afterwards. To correct it, you void it and make a new one from a copy.
        </Confirm>
      )}
      {asking === 'void' && (
        <Confirm title={`Void ${name}?`} action="Void" busy={cancel.isPending} error={cancel.error} onConfirm={() => cancel.mutate(undefined)} onClose={close}>
          It stays in the list, marked void, and an opposite entry cancels it in your books. {words.sale && 'Its number isn’t used again.'}
        </Confirm>
      )}
      {asking === 'delete' && (
        <Confirm title={`Delete this ${estimate ? 'estimate' : 'draft'}?`} action="Delete" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={close}>{estimate ? 'Estimates never count in your books, so nothing else changes.' : 'It hasn’t been counted anywhere yet.'}</Confirm>
      )}
    </div>
  );
}

/** The invoice, bill or credit itself: the same on screen, on paper and in a PDF. */
function Paper({ doc, contact, accountName }: { doc: Doc; contact?: Contact; accountName: (id: string) => string }) {
  const { entity } = useBooks();
  const rates = useTaxRates(entity.id).data?.data ?? [];
  const { currency } = doc;
  const { sale, credits, one } = WORDS[doc.type];
  const total = (list: { amount_minor: number }[]) => list.reduce((n, x) => n + x.amount_minor, 0);
  const [paid, credited] = [total(doc.payments), total(doc.credits)];
  // In Australia the official name of a credit note with GST is an adjustment note.
  const estimate = doc.type === 'estimate';
  const title = estimate || !sale || !entity.tax_registered ? one : !credits ? 'Tax invoice' : entity.country === 'AU' ? 'Adjustment note (credit)' : one;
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
      <p className="text-muted-foreground">{!sale ? 'From' : credits || estimate ? 'To' : 'Bill to'}</p>
      <p className="font-medium wrap-anywhere">{doc.contact_name}</p>
      {contact?.address && <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">{contact.address}</p>}
      {contact?.tax_number && <p className="text-muted-foreground">{taxNumber}: {contact.tax_number}</p>}
    </div>
  );
  return (
    <Card className="grid gap-8 p-5 text-sm sm:p-10 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-6">
        {sale ? us : them}
        <p className="text-2xl font-semibold tracking-tight">
          {title}
          {(doc.state === 'draft' || doc.state === 'void') && <span className="hidden text-destructive print:inline"> ({doc.state})</span>}
        </p>
      </div>
      <div className="flex flex-wrap justify-between gap-6">
        {sale ? them : <span />}
        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 [&_dd]:text-right [&_dt]:text-muted-foreground">
          <dt>Number</dt><dd>{doc.number ?? (sale ? 'On issuing' : 'None')}</dd>
          <dt>Date</dt><dd>{showDate(doc.issue_date)}</dd>
          {!credits && <><dt>{estimate ? 'Valid until' : 'Due'}</dt><dd>{showDate(doc.due_date)}</dd></>}
          {doc.estimate_id && <><dt>Estimate</dt><dd><Link to={`/e/${entity.id}/invoices/estimates/${doc.estimate_id}`} className="underline underline-offset-4 print:no-underline">{doc.estimate_number}</Link></dd></>}
          {credits && doc.corrects_id && <><dt>For {WORDS[credits].lower}</dt><dd><Link to={`/e/${entity.id}/${WORDS[credits].path}/${doc.corrects_id}`} className="underline underline-offset-4 print:no-underline">{doc.corrects_number ?? 'Open'}</Link></dd></>}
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
          {credited > 0 && <><dt className="text-muted-foreground">{credits ? `Used on ${WORDS[credits].many.toLowerCase()}` : 'Credited'}</dt><dd>{exact(-credited)}</dd></>}
          {paid > 0 && <><dt className="text-muted-foreground">{credits ? 'Paid back' : 'Paid'}</dt><dd>{exact(-paid)}</dd></>}
          {!estimate && (doc.state === 'open' || doc.state === 'overdue' || doc.state === 'paid') && <><dt className="border-t pt-2 text-base font-semibold">{credits ? 'Credit left' : 'Amount due'}</dt><dd className="border-t pt-2 text-base font-semibold">{exact(doc.due_minor)}</dd></>}
        </dl>
      </div>
    </Card>
  );
}
