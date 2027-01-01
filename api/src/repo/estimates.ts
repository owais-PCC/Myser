// Estimates: offers that can become an invoice. They never touch the ledger. Rules: ADR-036.
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, ne, type SQL } from 'drizzle-orm';
import { audit, commit, insertMany, once, type Operation, type Scope } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { ApiError, changedMeanwhile, invalid, notFound, numberTaken } from '../lib/errors.ts';
import { newId, nowIso, todayIn } from '../lib/util.ts';
import { calculate, columns, countOn, markContact, newLines, pageOf, toLines, type DocumentInput } from './documents.ts';

type EstimateRow = typeof t.estimates.$inferSelect;
export const ESTIMATE_FILTERS = ['open', 'accepted', 'declined', 'expired', 'invoiced'] as const;
type State = (typeof ESTIMATE_FILTERS)[number];

/** The invoice made from it, unless that was voided. */
const invoiceOf = and(eq(t.documents.estimateId, t.estimates.id), ne(t.documents.status, 'void'));

const stateOf = (e: EstimateRow, invoiced: boolean, today: string): State =>
  invoiced ? 'invoiced' : e.status === 'open' && e.dueDate < today ? 'expired' : e.status;

const toSummary = (e: EstimateRow, contact: string, invoiced: boolean, today: string) => ({
  id: e.id, type: 'estimate' as const, state: stateOf(e, invoiced, today), number: e.number, contact_id: e.contactId, contact_name: contact,
  issue_date: e.issueDate, due_date: e.dueDate, currency: e.currency, total_minor: e.totalMinor, paid_minor: 0, due_minor: 0,
});

export async function listEstimates({ db, entity }: Scope, q: { state?: State; contact_id?: string; q?: string; cursor?: string; limit: number }) {
  const e = t.estimates;
  const today = todayIn(entity.timezone);
  const free = isNull(t.documents.id);
  const states: Record<State, SQL | undefined> = {
    open: and(free, eq(e.status, 'open'), gte(e.dueDate, today)),
    expired: and(free, eq(e.status, 'open'), lt(e.dueDate, today)),
    accepted: and(free, eq(e.status, 'accepted')),
    declined: and(free, eq(e.status, 'declined')),
    invoiced: isNotNull(t.documents.id),
  };
  const rows = await db.select({ e, contact: t.contacts.name, invoice: t.documents.id }).from(e)
    .innerJoin(t.contacts, eq(t.contacts.id, e.contactId)).leftJoin(t.documents, invoiceOf)
    .where(and(eq(e.entityId, entity.id), q.state && states[q.state], q.contact_id ? eq(e.contactId, q.contact_id) : undefined, pageOf(e, q)))
    .orderBy(desc(e.issueDate), desc(e.id)).limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1)?.e;
  return {
    data: page.map((r) => toSummary(r.e, r.contact, r.invoice !== null, today)),
    next_cursor: rows.length > q.limit && last ? `${last.issueDate}.${last.id}` : null,
  };
}

async function find({ db, entity }: Scope, id: string) {
  const [row] = await db.select({ e: t.estimates, contact: t.contacts.name, invoice: { id: t.documents.id, number: t.documents.number } }).from(t.estimates)
    .innerJoin(t.contacts, eq(t.contacts.id, t.estimates.contactId)).leftJoin(t.documents, invoiceOf)
    .where(and(eq(t.estimates.entityId, entity.id), eq(t.estimates.id, id)));
  return row;
}

/** In the shape of an invoice, so that the apps show both in the same way. Undefined if `id` isn't an estimate. */
export async function getEstimate(scope: Scope, id: string) {
  const [row, lines] = await Promise.all([
    find(scope, id),
    scope.db.select().from(t.estimateLines).where(and(eq(t.estimateLines.entityId, scope.entity.id), eq(t.estimateLines.estimateId, id))).orderBy(asc(t.estimateLines.position)),
  ]);
  if (!row) return undefined;
  const { e, invoice } = row;
  return {
    ...toSummary(e, row.contact, invoice !== null, todayIn(scope.entity.timezone)),
    revision: e.revision, tax_inclusive: e.taxInclusive, subtotal_minor: e.subtotalMinor, tax_minor: e.taxMinor, notes: e.notes, lines: toLines(lines),
    payments: [], credits: [], corrects_id: null, corrects_number: null, estimate_id: null, estimate_number: null,
    invoice_id: invoice?.id ?? null, invoice_number: invoice?.number ?? null, entry_id: null, created_by: e.createdBy, created_at: e.createdAt,
  };
}

async function worthSomething(scope: Scope, input: DocumentInput) {
  if (input.estimate_id) throw invalid('estimate_id', 'Only for invoices');
  const c = await calculate(scope, input);
  if (c.total <= 0) throw invalid('lines', 'The total must be more than zero');
  return c;
}

const taken = async ({ db, entity }: Scope, number: string, except = '') =>
  (await db.select({ id: t.estimates.id }).from(t.estimates).where(and(eq(t.estimates.entityId, entity.id), eq(t.estimates.number, number), ne(t.estimates.id, except)))).length > 0;

async function nextNumber(scope: Scope): Promise<string> {
  const [last] = await scope.db.select({ number: t.estimates.number }).from(t.estimates)
    .where(eq(t.estimates.entityId, scope.entity.id)).orderBy(desc(t.estimates.id)).limit(1);
  return countOn(last?.number ?? 'EST-0000', (number) => taken(scope, number));
}

export async function createEstimate(scope: Scope, input: DocumentInput, op: Operation) {
  const id = await once(scope, op, async () => {
    const c = await worthSomething(scope, input);
    if (input.number && (await taken(scope, input.number))) throw numberTaken();
    const [id, now, number] = [newId(), nowIso(), input.number || (await nextNumber(scope))];
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(t.estimates).values({
          id, entityId: scope.entity.id, currency: scope.entity.baseCurrency, ...columns(input, c), number, createdBy: scope.userId, createdAt: now, updatedAt: now,
        }),
        ...insertMany(scope.db, t.estimateLines, newLines(scope, c).map((l) => ({ ...l, estimateId: id }))),
        ...markContact(scope, 'estimate', c),
        audit(scope, 'estimate.create', id),
      ],
    };
  });
  return (await getEstimate(scope, id))!;
}

/** One that may still change. */
async function changeable(scope: Scope, id: string): Promise<EstimateRow> {
  const row = await find(scope, id);
  if (!row) throw notFound('Estimate');
  if (row.invoice) throw new ApiError('wrong_kind', 'An invoice was made from this estimate, so it can’t change any more');
  return row.e;
}

/** What the customer said was about the old version, so a change asks for a new answer. */
export async function updateEstimate(scope: Scope, id: string, { revision, ...input }: DocumentInput & { revision: number }) {
  const { db } = scope;
  const old = await changeable(scope, id);
  if (old.revision !== revision) throw changedMeanwhile();
  const c = await worthSomething(scope, input);
  const number = input.number || old.number;
  if (await taken(scope, number, id)) throw numberTaken();
  await commit(db, [
    db.update(t.estimates).set({ ...columns(input, c), number, status: 'open', revision: revision + 1, updatedAt: nowIso() }).where(eq(t.estimates.id, id)),
    db.delete(t.estimateLines).where(eq(t.estimateLines.estimateId, id)),
    ...insertMany(db, t.estimateLines, newLines(scope, c).map((l) => ({ ...l, estimateId: id }))),
    ...markContact(scope, 'estimate', c),
    audit(scope, 'estimate.update', id),
  ]);
  return (await getEstimate(scope, id))!;
}

/** Records what the customer said, or takes it back with null. */
export async function answerEstimate(scope: Scope, id: string, answer: 'accepted' | 'declined' | null) {
  const old = await changeable(scope, id);
  await commit(scope.db, [
    scope.db.update(t.estimates).set({ status: answer ?? 'open', revision: old.revision + 1, updatedAt: nowIso() }).where(eq(t.estimates.id, id)),
    audit(scope, 'estimate.answer', id, { before: old.status, after: answer }),
  ]);
  return (await getEstimate(scope, id))!;
}

/** False if `id` isn't an estimate. */
export async function deleteEstimate(scope: Scope, id: string): Promise<boolean> {
  if (!(await find(scope, id))) return false;
  const [used] = await scope.db.select({ id: t.documents.id }).from(t.documents).where(eq(t.documents.estimateId, id)).limit(1);
  if (used) throw new ApiError('wrong_kind', 'An invoice was made from this estimate, so it stays');
  await commit(scope.db, [
    scope.db.delete(t.estimateLines).where(eq(t.estimateLines.estimateId, id)),
    scope.db.delete(t.estimates).where(eq(t.estimates.id, id)),
    audit(scope, 'estimate.delete', id),
  ]);
  return true;
}
