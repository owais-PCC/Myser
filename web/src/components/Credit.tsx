import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { api, newKey, type Doc, type DocumentSummary } from '@/api/client';
import { useBooks, useDocuments, useWrite } from '@/api/queries';
import { showDate } from '@/lib/dates';
import { WORDS } from '@/lib/documents';
import { money, toMinor, toText } from '@/lib/money';
import { Button } from './ui/button';
import { Confirm, Dialog } from './ui/dialog';
import { FormError, Input } from './ui/form';
import { Empty, LoadError, Skeleton } from './ui/misc';

/** Uses a credit on unpaid invoices or bills of the same contact. */
export function UseCreditDialog({ credit, onClose }: { credit: Doc; onClose: () => void }) {
  const { entity } = useBooks();
  const words = WORDS[WORDS[credit.type].credits!];
  const { data, error, refetch } = useDocuments(entity.id, { type: WORDS[credit.type].credits!, state: 'unpaid', contact_id: credit.contact_id, limit: 50 });
  // One credit goes on an invoice once. The invoice it is about comes first, then the oldest.
  const open = data?.pages[0]!.data.filter((d) => !credit.credits.some((c) => c.document_id === d.id)).reverse()
    .sort((a, b) => Number(b.id === credit.corrects_id) - Number(a.id === credit.corrects_id));
  return (
    <Dialog title={`Use ${credit.number ?? 'credit'} on ${words.many.toLowerCase()}`} onClose={onClose} className="sm:max-w-md">
      {open?.length ? <Amounts credit={credit} open={open} onClose={onClose} />
        : open ? <Empty title={`${credit.contact_name} has no other unpaid ${words.many.toLowerCase()}`}>The credit stays available for later, or you can record a refund.</Empty>
          : error ? <LoadError error={error} retry={() => void refetch()} /> : <Skeleton className="h-32" />}
    </Dialog>
  );
}

function Amounts({ credit, open, onClose }: { credit: Doc; open: DocumentSummary[]; onClose: () => void }) {
  const { entity } = useBooks();
  const { currency } = credit;
  // Kept as it was when opened, so that loading again doesn't change what is being typed.
  const [docs] = useState(open);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    let left = credit.due_minor;
    return Object.fromEntries(docs.map((d) => {
      const part = Math.min(left, d.due_minor);
      left -= part;
      return [d.id, part ? toText(part, currency) : ''];
    }));
  });
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [key] = useState(newKey);
  const left = credit.due_minor - docs.reduce((n, d) => n + (toMinor(amounts[d.id]!, currency) ?? 0), 0);
  const save = useWrite(entity.id, (documents: { document_id: string; amount_minor: number }[]) => api.applyCredit(entity.id, credit.id, documents, key), () => {
    toast.success('Credit used');
    onClose();
  });
  return (
    <form noValidate className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      const found: Record<string, string> = {};
      const uses = docs.filter((d) => amounts[d.id]!.trim()).map((d) => {
        const amount_minor = toMinor(amounts[d.id]!, currency) ?? 0;
        if (amount_minor <= 0) found[d.id] = 'Enter an amount above zero';
        else if (amount_minor > d.due_minor) found[d.id] = `Only ${money(d.due_minor, currency)} is due`;
        return { document_id: d.id, amount_minor };
      });
      if (!uses.length) found[docs[0]!.id] = 'Enter an amount above zero';
      setProblems(found);
      if (!Object.keys(found).length && left >= 0) save.mutate(uses);
    }}>
      {docs.map((d, i) => (
        <Input key={d.id} label={`${d.number ?? `${WORDS[d.type].one} of ${showDate(d.issue_date)}`} (${money(d.due_minor, currency)} due)`} value={amounts[d.id]} inputMode="decimal" autoComplete="off" placeholder="0"
          autoFocus={i === 0} error={problems[d.id]} onChange={(e) => { setProblems({}); setAmounts((old) => ({ ...old, [d.id]: e.target.value })); }} />
      ))}
      <FormError error={save.error} />
      <div className="flex items-center justify-between gap-3 text-sm">
        <span role="status" className={left < 0 ? 'text-destructive' : 'text-muted-foreground'}>{left < 0 ? `${money(-left, currency)} more than is left` : `${money(left, currency)} of the credit stays`}</span>
        <Button type="submit" busy={save.isPending} disabled={left < 0}>Use credit</Button>
      </div>
    </form>
  );
}

export function RemoveCredit({ credit, from, onClose }: { credit: string; from: string; onClose: () => void }) {
  const { entity } = useBooks();
  const remove = useWrite(entity.id, () => api.removeCredit(entity.id, credit, from), () => {
    toast.success('Credit removed');
    onClose();
  });
  return (
    <Confirm title="Remove this credit?" action="Remove" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)} onClose={onClose}>
      The amount is due again, and the credit can be used on something else.
    </Confirm>
  );
}

/** Tells someone looking at an unpaid invoice or bill that the contact has credit to use. */
export function UnusedCredit({ doc }: { doc: Doc }) {
  const { entity } = useBooks();
  const type = WORDS[doc.type].credit!;
  const credits = useDocuments(entity.id, { type, state: 'unpaid', contact_id: doc.contact_id, limit: 5 }).data?.pages[0]?.data.filter((c) => !doc.credits.some((d) => d.document_id === c.id)) ?? [];
  if (!credits.length) return null;
  return (
    <p className="rounded-2xl bg-accent px-5 py-3 text-sm text-accent-foreground print:hidden">
      {doc.contact_name} has credit you can use on this {WORDS[doc.type].lower}: {credits.map((c, i) => (
        <span key={c.id}>{i > 0 && ', '}<Link to={`/e/${entity.id}/${WORDS[type].path}/${c.id}`} className="font-medium underline underline-offset-4">{c.number ?? WORDS[type].one} ({money(c.due_minor, c.currency)})</Link></span>
      ))}.
    </p>
  );
}
