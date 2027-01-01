import { Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import type { DocumentType } from '@/api/client';
import { useBooks, useContacts, useDocuments } from '@/api/queries';
import { DocumentState } from '@/components/DocumentState';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Card, Empty, LoadError, Segments, Skeleton, Title } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/cn';
import { showDate } from '@/lib/dates';
import { WORDS } from '@/lib/documents';
import { useFilters } from '@/lib/filters';
import { money } from '@/lib/money';

const HELP: Record<DocumentType, string> = {
  invoice: 'Invoice a customer, print or save it as a PDF, and see who still owes you.',
  bill: 'Enter what vendors bill you to see what you owe and when.',
  credit_note: 'Give a customer a credit when they return something or were charged too much. Start from the invoice it is about.',
  vendor_credit: 'Enter a credit a vendor gives you, and use it on their bills. Start from the bill it is about.',
  estimate: 'Offer a customer a price before you start. When they accept it, you turn it into an invoice with one click.',
};
/** What is shown together: everything for customers, or everything from vendors. */
const SALES = ['invoice', 'estimate', 'credit_note'] as const;
const PURCHASES = ['bill', 'vendor_credit'] as const;
const FILTERS = ['q', 'state', 'contact'] as const;

/** The list of invoices, of bills, or of one kind of credit. */
export function Documents({ type }: { type: DocumentType }) {
  const { entity, canPost } = useBooks();
  const words = WORDS[type];
  const credit = Boolean(words.credits);
  const estimate = type === 'estimate';
  const states: [string, string][] = estimate ? [['open', 'Waiting'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['expired', 'Expired'], ['invoiced', 'Invoiced']]
    : [['draft', 'Drafts'], ['unpaid', credit ? 'Available' : 'Unpaid'], ...(credit ? [] : [['overdue', 'Overdue'] as [string, string]]), ['paid', credit ? 'Used up' : 'Paid'], ['void', 'Void']];
  const navigate = useNavigate();
  const { value, set, typed, setTyped, filtered, clear } = useFilters(FILTERS);
  const list = useDocuments(entity.id, { type, q: value('q'), state: value('state'), contact_id: value('contact'), limit: 50 });
  const contacts = useContacts(entity.id).data?.filter((c) => (words.sale ? c.is_customer : c.is_vendor) || c.id === value('contact')) ?? [];
  const rows = list.data?.pages.flatMap((p) => p.data);
  const add = canPost && <Link to="new" className={buttonVariants({ size: 'sm' })}><Plus /> New {words.lower}</Link>;

  return (
    <div className="grid gap-4">
      <Title actions={add}>{words.many}</Title>
      <Segments label="Show" value={type} className="sm:justify-self-start" onChange={(t) => navigate(`/e/${entity.id}/${WORDS[t].path}`)}
        options={[...(words.sale ? SALES : PURCHASES)].map((t) => ({ value: t, label: WORDS[t].many }))} />
      <Card className="grid grid-cols-2 gap-3 p-4 md:grid-cols-3">
        <Input label="Search" type="search" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder={`Number or ${words.contact.toLowerCase()}`} className="max-md:col-span-2" />
        <Select label="Status" value={value('state')} onChange={(v) => set('state', v)}>
          <option value="">All</option>{states.map(([state, label]) => <option key={state} value={state}>{label}</option>)}
        </Select>
        <Select label={words.contact} value={value('contact')} onChange={(v) => set('contact', v)}>
          <option value="">All</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Card>
      <Card className="overflow-hidden" aria-busy={list.isFetching}>
        {list.error && !rows ? <LoadError error={list.error} retry={() => void list.refetch()} />
          : !rows ? <div className="p-5"><Skeleton className="h-40" /></div>
            : !rows.length ? (filtered ? <Empty title="Nothing matches these filters"><Button variant="outline" onClick={clear}>Clear filters</Button></Empty>
              : <Empty title={`No ${words.many.toLowerCase()} yet`}>{HELP[type]}</Empty>) : (
              <table className="w-full table-fixed text-sm">
                <thead className="border-b text-left text-muted-foreground max-md:hidden">
                  <tr>
                    <th scope="col" className="w-36 py-2.5 pl-5 font-medium">Number</th>
                    <th scope="col" className="py-2.5 font-medium">{words.contact}</th>
                    <th scope="col" className="w-32 py-2.5 font-medium">Date</th>
                    {!credit && <th scope="col" className="w-32 py-2.5 font-medium">{estimate ? 'Valid until' : 'Due'}</th>}
                    <th scope="col" className="w-24 py-2.5 font-medium">Status</th>
                    <th scope="col" className="w-36 py-2.5 pr-5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((d) => (
                    <tr key={d.id} className="relative hover:bg-muted/60">
                      <td className="truncate py-3 pr-3 pl-5 text-muted-foreground max-md:hidden">{d.number ?? '—'}</td>
                      <td className="py-3 pr-3 max-md:pl-4">
                        <Link to={d.id} className="block truncate font-medium after:absolute after:inset-0">{d.contact_name}</Link>
                        <p className="truncate text-muted-foreground md:hidden">{[d.number, !credit && (d.state === 'open' || d.state === 'overdue') ? `${estimate ? 'until' : 'due'} ${showDate(d.due_date)}` : showDate(d.issue_date)].filter(Boolean).join(' · ')}</p>
                      </td>
                      <td className="py-3 text-muted-foreground max-md:hidden">{showDate(d.issue_date)}</td>
                      {!credit && <td className={cn('py-3 max-md:hidden', d.state === 'overdue' || d.state === 'expired' ? 'text-destructive' : 'text-muted-foreground')}>{showDate(d.due_date)}</td>}
                      <td className="py-3 max-md:hidden"><DocumentState doc={d} /></td>
                      <td className="w-32 py-3 pr-4 text-right md:pr-5">
                        <span className="font-medium tabular-nums">{money(d.total_minor, d.currency)}</span>
                        {d.due_minor > 0 && d.paid_minor > 0 && <span className="block text-muted-foreground tabular-nums">{money(d.due_minor, d.currency)} {credit ? 'left' : 'due'}</span>}
                        <span className="mt-1 block md:hidden"><DocumentState doc={d} /></span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        {list.hasNextPage && (
          <div className="border-t p-3 text-center"><Button variant="ghost" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show more</Button></div>
        )}
      </Card>
    </div>
  );
}
