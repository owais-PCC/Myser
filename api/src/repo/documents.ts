// Invoices, bills, credits and their payments. Rules: ADR-027 and ADR-028. Estimates are in estimates.ts.
import { and, asc, desc, eq, inArray, like, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias, type SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { audit, commit, insertMany, once, type Operation, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { lineAmounts } from '../ledger/amounts.ts';
import { sum } from '../ledger/money.ts';
import { post, reverse, type NewLine } from '../ledger/posting.ts';
import { ApiError, alreadyInvoiced, changedMeanwhile, hasPayments, invalid, notFound, numberTaken } from '../lib/errors.ts';
import { newId, nowIso, todayIn } from '../lib/util.ts';
import { claimLine } from './bank-links.ts';
import { usable } from './accounts.ts';
import { findContact } from './contacts.ts';
import { findEntry } from './entries.ts';
import { usableRates } from './tax.ts';
import { getTransaction } from './transactions.ts';

type DocumentRow = typeof t.documents.$inferSelect;
export type DocumentType = DocumentRow['type'];

export type DocumentInput = {
  type: DocumentType | 'estimate'; contact_id: string; number?: string | null; issue_date: string; due_date?: string; corrects_id?: string | null; estimate_id?: string | null; tax_inclusive: boolean; notes?: string | null;
  lines: { description: string; quantity: string; unit_price: string; account_id: string; tax_rate_id?: string | null }[];
};

/** `sign`: which way the main line posts. A customer's debt is a debit, ours a credit. */
const KIND = {
  invoice: { sign: 1, key: 'receivable', label: 'Invoice', sale: true, numbers: 'INV-0000' },
  bill: { sign: -1, key: 'payable', label: 'Bill', sale: false },
  // Credits post the other way round, and lower what they are used on.
  credit_note: { sign: -1, key: 'receivable', label: 'Credit note', sale: true, numbers: 'CN-0000', settles: 'invoice' },
  vendor_credit: { sign: 1, key: 'payable', label: 'Vendor credit', sale: false, settles: 'bill' },
} as const satisfies Record<DocumentType, { sign: 1 | -1; key: string; label: string; sale: boolean; numbers?: string; settles?: DocumentType }>;
const settles = (type: DocumentType | 'estimate'): DocumentType | undefined => type === 'estimate' ? undefined : (KIND[type] as { settles?: DocumentType }).settles;

// ---------------------------------------------------------------- reading

/** Paid or credited on an invoice or bill. For a credit, what was refunded or used on others. */
export const paid = sql<number>`(SELECT COALESCE(SUM(a.amount_minor), 0) FROM allocations a
  WHERE a.document_id = documents.id OR a.source_entry_id = documents.entry_id)`.mapWith(Number);

const stateOf = (d: DocumentRow, paidMinor: number, today: string) => {
  if (d.status !== 'issued') return d.status;
  if (paidMinor >= d.totalMinor) return 'paid';
  return d.dueDate < today && !settles(d.type) ? 'overdue' : 'open';
};

const toSummary = (d: DocumentRow, contact: string, paidMinor: number, today: string) => ({
  id: d.id,
  type: d.type,
  state: stateOf(d, paidMinor, today),
  number: d.number,
  contact_id: d.contactId,
  contact_name: contact,
  issue_date: d.issueDate,
  due_date: d.dueDate,
  currency: d.currency,
  total_minor: d.totalMinor,
  paid_minor: paidMinor,
  due_minor: d.status === 'issued' ? d.totalMinor - paidMinor : 0,
});

/** The part of a list that comes after `cursor`, and matches the text someone is looking for. */
export function pageOf(d: { id: SQLiteColumn; issueDate: SQLiteColumn; number: SQLiteColumn }, q: { cursor?: string; q?: string }): SQL | undefined {
  let after: SQL | undefined;
  if (q.cursor !== undefined) {
    const match = /^(\d{4}-\d{2}-\d{2})\.([0-9A-Z]{26})$/.exec(q.cursor);
    if (!match) throw invalid('cursor', 'Not a cursor from this list');
    after = or(lt(d.issueDate, match[1]!), and(eq(d.issueDate, match[1]!), lt(d.id, match[2]!)));
  }
  const pattern = q.q && `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
  return and(after, pattern ? or(sql`${like(d.number, pattern)} ESCAPE '\\'`, sql`${like(t.contacts.name, pattern)} ESCAPE '\\'`) : undefined);
}

export const DOCUMENT_FILTERS = ['draft', 'unpaid', 'overdue', 'paid', 'void'] as const;
export type DocumentQuery = {
  type: DocumentType; state?: (typeof DOCUMENT_FILTERS)[number]; contact_id?: string; q?: string; cursor?: string; limit: number;
};

export async function listDocuments({ db, entity }: Scope, q: DocumentQuery) {
  const d = t.documents;
  const today = todayIn(entity.timezone);
  const issued = eq(d.status, 'issued');
  const unpaid = and(issued, sql`${paid} < ${d.totalMinor}`);
  const states: Record<(typeof DOCUMENT_FILTERS)[number], SQL | undefined> = {
    draft: eq(d.status, 'draft'),
    void: eq(d.status, 'void'),
    unpaid,
    overdue: settles(q.type) ? sql`0` : and(unpaid, lt(d.dueDate, today)),
    paid: and(issued, sql`${paid} >= ${d.totalMinor}`),
  };
  const rows = await db.select({ d, contact: t.contacts.name, paid }).from(d)
    .innerJoin(t.contacts, eq(t.contacts.id, d.contactId))
    .where(and(
      eq(d.entityId, entity.id), eq(d.type, q.type),
      q.state && states[q.state],
      q.contact_id ? eq(d.contactId, q.contact_id) : undefined,
      pageOf(d, q),
    ))
    .orderBy(desc(d.issueDate), desc(d.id))
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1)?.d;
  return {
    data: page.map((r) => toSummary(r.d, r.contact, r.paid, today)),
    next_cursor: rows.length > q.limit && last ? `${last.issueDate}.${last.id}` : null,
  };
}

async function find({ db, entity }: Scope, id: string) {
  const [row] = await db.select({ d: t.documents, contact: t.contacts, paid }).from(t.documents)
    .innerJoin(t.contacts, eq(t.contacts.id, t.documents.contactId))
    .where(and(eq(t.documents.entityId, entity.id), eq(t.documents.id, id)));
  if (!row) throw notFound('Document');
  return row;
}

const linesOf = ({ db }: Scope, id: string) =>
  db.select().from(t.documentLines).where(eq(t.documentLines.documentId, id)).orderBy(asc(t.documentLines.position));

export const toLines = (lines: (typeof t.documentLines.$inferSelect | typeof t.estimateLines.$inferSelect)[]) => lines.map((l) => ({
  description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: l.taxRateId,
  net_minor: l.netMinor, tax_minor: l.taxMinor,
}));

const original = alias(t.documents, 'original');

/** The other side of every use of a credit: the credits on an invoice or bill, or what a credit was used on. */
async function creditsOf({ db }: Scope, id: string) {
  const [credit, settled] = [alias(t.documents, 'credit'), alias(t.documents, 'settled')];
  const rows = await db.select({ credit, settled, amount: t.allocations.amountMinor }).from(t.allocations)
    .innerJoin(credit, eq(credit.entryId, t.allocations.sourceEntryId))
    .innerJoin(settled, eq(settled.id, t.allocations.documentId))
    .where(or(eq(credit.id, id), eq(settled.id, id)))
    .orderBy(asc(credit.issueDate), asc(credit.id), asc(settled.issueDate), asc(settled.id));
  return rows.map((r) => {
    const other = r.credit.id === id ? r.settled : r.credit;
    return { document_id: other.id, type: other.type, number: other.number, date: other.issueDate, amount_minor: r.amount };
  });
}

export async function getDocument(scope: Scope, id: string) {
  const { db, entity } = scope;
  const [{ d, contact, paid: paidMinor }, lines, payments, credits, corrects, estimate] = await Promise.all([
    find(scope, id),
    linesOf(scope, id),
    db.select({ id: t.journalEntries.id, date: t.journalEntries.entryDate, account_id: t.journalLines.accountId, amount_minor: t.allocations.amountMinor })
      .from(t.allocations)
      .innerJoin(t.journalEntries, eq(t.journalEntries.id, t.allocations.sourceEntryId))
      // Line 0 of a payment is the account the money moved through.
      .innerJoin(t.journalLines, and(eq(t.journalLines.entryId, t.journalEntries.id), eq(t.journalLines.lineNo, 0)))
      .where(and(eq(t.allocations.documentId, id), eq(t.journalEntries.kind, 'payment'))).orderBy(asc(t.journalEntries.entryDate), asc(t.journalEntries.id)),
    creditsOf(scope, id),
    db.select({ number: original.number }).from(t.documents).innerJoin(original, eq(original.id, t.documents.correctsId)).where(eq(t.documents.id, id)),
    db.select({ number: t.estimates.number }).from(t.documents).innerJoin(t.estimates, eq(t.estimates.id, t.documents.estimateId)).where(eq(t.documents.id, id)),
  ]);
  return {
    ...toSummary(d, contact.name, paidMinor, todayIn(entity.timezone)),
    revision: d.revision,
    tax_inclusive: d.taxInclusive,
    subtotal_minor: d.subtotalMinor,
    tax_minor: d.taxMinor,
    notes: d.notes,
    lines: toLines(lines),
    payments,
    credits,
    corrects_id: d.correctsId,
    corrects_number: corrects[0]?.number ?? null,
    estimate_id: d.estimateId,
    estimate_number: estimate[0]?.number ?? null,
    invoice_id: null as string | null,
    invoice_number: null as string | null,
    entry_id: d.entryId,
    created_by: d.createdBy,
    created_at: d.createdAt,
  };
}

// ---------------------------------------------------------------- drafts

/** Checks everything a document refers to and calculates its amounts. */
export async function calculate(scope: Scope, input: DocumentInput) {
  const { entity } = scope;
  const credits = settles(input.type);
  // A credit isn't due on a date: it can be used at once.
  const dueDate = credits ? input.issue_date : input.due_date;
  if (!dueDate) throw invalid('due_date', 'Required');
  if (dueDate < input.issue_date) throw invalid('due_date', 'Must not be before the issue date');
  const sale = input.type === 'estimate' || KIND[input.type].sale;
  if (input.corrects_id) await checkCorrected(scope, input, credits);
  const [contact, rates, found] = await Promise.all([
    findContact(scope, input.contact_id),
    usableRates(scope, input.lines.map((l, i) => ({ id: l.tax_rate_id, path: `lines.${i}.tax_rate_id` }))),
    // A bill can also buy something the business keeps, such as equipment.
    usable(scope, input.lines.map((l, i) => ({
      id: l.account_id, path: `lines.${i}.account_id`, types: sale ? ['income'] : ['expense', 'asset'], subtypes: ['category', 'other'],
    }))),
  ]);
  if (!contact) throw invalid('contact_id', 'No such contact');
  if (contact.archivedAt) throw invalid('contact_id', `${contact.name} is archived`);
  const foreign = input.lines.findIndex((l) => found.get(l.account_id)!.currency !== entity.baseCurrency);
  if (foreign >= 0) throw invalid(`lines.${foreign}.account_id`, `Must be an account in ${entity.baseCurrency}`);
  const lines = input.lines.map((l, i) => {
    const { net, tax } = lineAmounts(l, entity.baseCurrency, rates.get(l.tax_rate_id ?? '')?.ratePpm ?? 0, input.tax_inclusive);
    if (!Number.isSafeInteger(net) || !Number.isSafeInteger(tax)) throw invalid(`lines.${i}.unit_price`, 'The amount is too large');
    return { ...l, net, tax };
  });
  const [subtotal, tax] = [sum(lines.map((l) => l.net), 'lines'), sum(lines.map((l) => l.tax), 'lines')];
  return { contact, lines, dueDate, subtotal, tax, total: sum([subtotal, tax], 'lines') };
}

/** A credit can say which invoice or bill it is about. */
async function checkCorrected({ db, entity }: Scope, input: DocumentInput, type: DocumentType | undefined) {
  if (!type) throw invalid('corrects_id', 'Only for credits');
  const [row] = await db.select().from(t.documents).where(and(eq(t.documents.entityId, entity.id), eq(t.documents.id, input.corrects_id!)));
  if (!row || row.type !== type || row.contactId !== input.contact_id) throw invalid('corrects_id', `No such ${type} of this contact`);
  if (row.status !== 'issued') throw invalid('corrects_id', `The ${type} must be issued and not voided`);
  if (input.issue_date < row.issueDate) throw invalid('issue_date', `Must not be before ${row.issueDate}, the date of the ${type}`);
}

type Calculated = Awaited<ReturnType<typeof calculate>>;

export const columns = (input: DocumentInput, c: Calculated) => ({
  number: input.number || null, contactId: input.contact_id, issueDate: input.issue_date, dueDate: c.dueDate,
  taxInclusive: input.tax_inclusive, notes: input.notes || null, subtotalMinor: c.subtotal, taxMinor: c.tax, totalMinor: c.total,
});

export const newLines = ({ entity }: Scope, c: Calculated) => c.lines.map((l, position) => ({
    id: newId(), entityId: entity.id, position, description: l.description, quantity: l.quantity, unitPrice: l.unit_price,
    accountId: l.account_id, taxRateId: l.tax_rate_id, netMinor: l.net, taxMinor: l.tax,
  }));
const insertLines = (scope: Scope, documentId: string, c: Calculated): Statement[] =>
  insertMany(scope.db, t.documentLines, newLines(scope, c).map((l) => ({ ...l, documentId })));

/** Someone we sell to is a customer, and someone we buy from is a vendor. */
export const markContact = ({ db }: Scope, type: DocumentInput['type'], { contact }: Calculated): Statement[] => {
  const sale = type === 'estimate' || KIND[type].sale;
  if (sale ? contact.isCustomer : contact.isVendor) return [];
  return [db.update(t.contacts).set(sale ? { isCustomer: true } : { isVendor: true }).where(eq(t.contacts.id, contact.id))];
};

/** An invoice made from an estimate. The unique index stops two people doing it at the same moment. */
async function checkEstimate({ db, entity }: Scope, input: DocumentInput) {
  if (input.type !== 'invoice') throw invalid('estimate_id', 'Only for invoices');
  const [row] = await db.select({ invoice: t.documents.id }).from(t.estimates)
    .leftJoin(t.documents, and(eq(t.documents.estimateId, t.estimates.id), ne(t.documents.status, 'void')))
    .where(and(eq(t.estimates.entityId, entity.id), eq(t.estimates.id, input.estimate_id!)));
  if (!row) throw invalid('estimate_id', 'No such estimate');
  if (row.invoice) throw alreadyInvoiced();
}

type OwnInput = DocumentInput & { type: DocumentType };

export async function createDocument(scope: Scope, input: OwnInput, op: Operation) {
  const id = await once(scope, op, async () => {
    if (input.estimate_id) await checkEstimate(scope, input);
    const c = await calculate(scope, input);
    const [id, now] = [newId(), nowIso()];
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(t.documents).values({
          id, entityId: scope.entity.id, type: input.type, currency: scope.entity.baseCurrency, ...columns(input, c),
          correctsId: input.corrects_id || null, estimateId: input.estimate_id || null, createdBy: scope.userId, createdAt: now, updatedAt: now,
        }),
        ...insertLines(scope, id, c),
        ...markContact(scope, input.type, c),
        audit(scope, 'document.create', id),
      ],
    };
  });
  return getDocument(scope, id);
}

async function draft(scope: Scope, id: string, revision?: number) {
  const { d } = await find(scope, id);
  if (d.status !== 'draft') throw new ApiError('wrong_kind', 'Only a draft can be changed. Void this one and make a new one instead.');
  if (revision !== undefined && d.revision !== revision) throw changedMeanwhile();
  return d;
}

export async function updateDocument(scope: Scope, id: string, { revision, ...input }: OwnInput & { revision: number }) {
  const { db } = scope;
  const old = await draft(scope, id, revision);
  if (old.type !== input.type) throw invalid('type', 'Cannot change');
  const c = await calculate(scope, input);
  await commit(db, [
    // First, because it stops the batch if someone changed or issued it meanwhile.
    db.update(t.documents).set({ ...columns(input, c), correctsId: input.corrects_id || null, revision: revision + 1, updatedAt: nowIso() }).where(eq(t.documents.id, id)),
    db.delete(t.documentLines).where(eq(t.documentLines.documentId, id)),
    ...insertLines(scope, id, c),
    ...markContact(scope, input.type, c),
    audit(scope, 'document.update', id),
  ]);
  return getDocument(scope, id);
}

export async function deleteDraft(scope: Scope, id: string): Promise<void> {
  await draft(scope, id);
  await commit(scope.db, [
    scope.db.delete(t.documentLines).where(eq(t.documentLines.documentId, id)),
    scope.db.delete(t.documents).where(eq(t.documents.id, id)),
    audit(scope, 'document.delete', id),
  ]);
}

// ---------------------------------------------------------------- issuing

const SYSTEM = {
  receivable: { type: 'asset', name: () => 'Accounts receivable' },
  payable: { type: 'liability', name: () => 'Accounts payable' },
  tax_payable: { type: 'liability', name: (country: string) => (country === 'AU' ? 'GST' : 'Sales tax') },
} as const;

/** Accounts the server posts to itself, made the first time each is needed. */
async function systemAccount({ db, entity }: Scope, key: keyof typeof SYSTEM): Promise<string> {
  const now = nowIso();
  const { type, name } = SYSTEM[key];
  await db.insert(t.accounts).values({
    id: newId(), entityId: entity.id, type, subtype: key, systemKey: key, name: name(entity.country), currency: entity.baseCurrency,
    sortOrder: 100, balanceConfirmedAt: now, createdAt: now, updatedAt: now,
  }).onConflictDoNothing();
  const [row] = await db.select({ id: t.accounts.id }).from(t.accounts)
    .where(and(eq(t.accounts.entityId, entity.id), eq(t.accounts.systemKey, key), eq(t.accounts.currency, entity.baseCurrency)));
  return row!.id;
}

const taken = async ({ db, entity }: Scope, type: DocumentType, number: string, except: string) =>
  (await db.select({ id: t.documents.id }).from(t.documents)
    .where(and(eq(t.documents.entityId, entity.id), eq(t.documents.type, type), eq(t.documents.number, number), ne(t.documents.id, except)))).length > 0;

/** The number after `last`, so "2027-041" is followed by "2027-042". Skips those already used. */
export async function countOn(last: string, used: (number: string) => Promise<boolean>): Promise<string> {
  let number = last;
  for (let i = 0; i < 20; i++) {
    const [, start, digits] = /^(.*?)(\d*)$/.exec(number)!;
    number = digits ? start + String(BigInt(digits) + 1n).padStart(digits.length, '0') : `${number}-1`;
    if (!(await used(number))) return number;
  }
  throw numberTaken();
}

/** Counts on from the one issued last. */
async function nextNumber(scope: Scope, type: 'invoice' | 'credit_note', id: string): Promise<string> {
  const [last] = await scope.db.select({ number: t.documents.number }).from(t.documents)
    .where(and(eq(t.documents.entityId, scope.entity.id), eq(t.documents.type, type), ne(t.documents.status, 'draft')))
    .orderBy(desc(t.documents.entryId)).limit(1);
  return countOn(last?.number ?? KIND[type].numbers, (number) => taken(scope, type, number, id));
}

/** The posting of a document: the contact's debt, each category, and the tax. */
function postingLines(type: DocumentType, c: Calculated, controlId: string, taxId: string | undefined): NewLine[] {
  const { sign } = KIND[type];
  const [net, tax] = [new Map<string, NewLine>(), new Map<string, NewLine>()];
  const add = (map: Map<string, NewLine>, key: string, line: Omit<NewLine, 'amountMinor' | 'baseMinor'>, amount: number) => {
    const total = sum([map.get(key)?.amountMinor ?? 0, -sign * amount], 'lines');
    map.set(key, { ...line, amountMinor: total, baseMinor: total });
  };
  for (const l of c.lines) {
    const rate = l.tax_rate_id ?? null;
    add(net, `${l.account_id} ${rate}`, { accountId: l.account_id, taxRateId: rate, taxRole: rate ? 'base' : null }, l.net);
    if (l.tax) add(tax, rate!, { accountId: taxId!, taxRateId: rate, taxRole: 'tax' }, l.tax);
  }
  return [
    { accountId: controlId, amountMinor: sign * c.total, baseMinor: sign * c.total, contactId: c.contact.id },
    ...[...net.values(), ...tax.values()].filter((l) => l.amountMinor !== 0),
  ];
}

export async function issueDocument(scope: Scope, id: string, revision: number, op: Operation) {
  const { db } = scope;
  await once(scope, op, async () => {
    const d = await draft(scope, id, revision);
    const { type } = d;
    const saved = await linesOf(scope, id);
    // Everything is checked again: an account or rate may have been archived since the draft was saved.
    const c = await calculate(scope, {
      type, contact_id: d.contactId, issue_date: d.issueDate, due_date: d.dueDate, corrects_id: d.correctsId, tax_inclusive: d.taxInclusive,
      lines: saved.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: l.taxRateId })),
    });
    if (c.total !== d.totalMinor) throw changedMeanwhile();
    if (c.total <= 0) throw invalid('lines', 'The total must be more than zero');
    if (KIND[type].sale && d.number && (await taken(scope, type, d.number, id))) throw numberTaken();
    const [number, control, taxAccount] = await Promise.all([
      d.number ?? (type === 'invoice' || type === 'credit_note' ? nextNumber(scope, type, id) : null),
      systemAccount(scope, KIND[type].key),
      c.lines.some((l) => l.tax) ? systemAccount(scope, 'tax_payable') : undefined,
    ]);
    const entryId = newId();
    return {
      id: entryId,
      entityId: scope.entity.id,
      statements: [
        ...post(scope, {
          id: entryId, kind: type, entryDate: d.issueDate, payee: c.contact.name, contactId: c.contact.id,
          description: number ? `${KIND[type].label} ${number}` : KIND[type].label,
          lines: postingLines(type, c, control, taxAccount),
        }),
        db.update(t.documents).set({ status: 'issued', number, entryId, revision: revision + 1, updatedAt: nowIso() }).where(eq(t.documents.id, id)),
        audit(scope, 'document.issue', id),
      ],
    };
  });
  return getDocument(scope, id);
}

/** Cancels an issued document. Succeeds without doing anything if it is already void. */
export async function voidDocument(scope: Scope, id: string) {
  const { d, paid: paidMinor } = await find(scope, id);
  if (d.status === 'draft') throw new ApiError('wrong_kind', 'A draft is deleted, not voided');
  if (d.status === 'issued') {
    if (paidMinor > 0) throw settles(d.type) ? new ApiError('has_payments', 'This credit was already used or paid back. Undo that first') : hasPayments();
    const corrected = await scope.db.select({ id: t.documents.id }).from(t.documents).where(and(eq(t.documents.correctsId, id), eq(t.documents.status, 'issued'))).limit(1);
    if (corrected.length) throw new ApiError('has_payments', 'Void the credit made for it first');
    const entry = (await findEntry(scope, d.entryId!))!;
    await commit(scope.db, [
      ...reverse(scope, newId(), entry, entry.lines),
      scope.db.update(t.documents).set({ status: 'void', revision: d.revision + 1, updatedAt: nowIso() }).where(eq(t.documents.id, id)),
      audit(scope, 'document.void', id),
    ]);
  }
  return getDocument(scope, id);
}

// ---------------------------------------------------------------- payments

const labelOf = (type: DocumentType) => KIND[type].label.toLowerCase();

export type PaymentInput = {
  date: string; account_id: string; notes?: string; bank_line_id?: string; documents: { document_id: string; amount_minor: number }[];
};

/** Money received for invoices or paid for bills, or a credit paid back. All with the same contact. */
export async function createPayment(scope: Scope, input: PaymentInput, op: Operation) {
  const { db, entity } = scope;
  const id = await once(scope, op, async () => {
    const ids = input.documents.map((p) => p.document_id);
    const [rows, found] = await Promise.all([
      db.select({ d: t.documents, contact: t.contacts.name, paid }).from(t.documents)
        .innerJoin(t.contacts, eq(t.contacts.id, t.documents.contactId))
        .where(and(eq(t.documents.entityId, entity.id), inArray(t.documents.id, ids))),
      usable(scope, [{ id: input.account_id, path: 'account_id', types: ['asset', 'liability'] }]),
    ]);
    if (found.get(input.account_id)!.currency !== entity.baseCurrency) throw invalid('account_id', `Must be an account in ${entity.baseCurrency}`);
    const byId = new Map(rows.map((r) => [r.d.id, r]));
    const first = byId.get(ids[0]!)?.d;
    input.documents.forEach((p, i) => {
      const [row, at] = [byId.get(p.document_id), `documents.${i}`];
      if (!row) throw invalid(`${at}.document_id`, 'No such document');
      if (ids.indexOf(p.document_id) !== i) throw invalid(`${at}.document_id`, 'Listed twice');
      if (row.d.status !== 'issued') throw invalid(`${at}.document_id`, 'Must be issued and not voided');
      if (row.d.type !== first!.type || row.d.contactId !== first!.contactId) throw invalid(`${at}.document_id`, 'All must be of one kind and from one contact');
      if (input.date < row.d.issueDate) throw invalid('date', `Must not be before ${row.d.issueDate}, the date of the ${labelOf(row.d.type)}`);
      if (p.amount_minor > row.d.totalMinor - row.paid) throw invalid(`${at}.amount_minor`, 'More than is still due');
    });
    const type = first!.type;
    const total = sum(input.documents.map((p) => p.amount_minor), 'documents') * KIND[type].sign;
    const control = await systemAccount(scope, KIND[type].key);
    const id = newId();
    const numbers = rows.map((r) => r.d.number).filter(Boolean).join(', ');
    const bankLine = await claimLine(scope, input.bank_line_id, id, [{ accountId: input.account_id, amountMinor: total }]);
    return {
      id,
      entityId: entity.id,
      statements: [
        // Line 0 is the account the money moved through; getDocument() and transactions rely on it.
        ...post(scope, {
          id, kind: 'payment', entryDate: input.date, payee: rows[0]!.contact, contactId: first!.contactId, notes: input.notes,
          description: `${settles(type) ? 'Refund' : 'Payment'} for ${labelOf(type)}${rows.length > 1 ? 's' : ''}${numbers && ` ${numbers}`}`.slice(0, 500),
          lines: [
            { accountId: input.account_id, amountMinor: total, baseMinor: total },
            { accountId: control, amountMinor: -total, baseMinor: -total, contactId: first!.contactId },
          ],
        }),
        ...insertMany(db, t.allocations, input.documents.map((p) => ({ sourceEntryId: id, documentId: p.document_id, entityId: entity.id, amountMinor: p.amount_minor }))),
        ...bankLine,
        audit(scope, 'payment.create', id),
      ],
    };
  });
  return getTransaction(scope, id);
}

// ---------------------------------------------------------------- using credits

/** Uses a credit note on invoices, or a vendor credit on bills. The ledger stays as it is: both are already in it. */
export async function applyCredit(scope: Scope, id: string, uses: { document_id: string; amount_minor: number }[], op: Operation) {
  const { db, entity } = scope;
  await once(scope, op, async () => {
    const ids = uses.map((u) => u.document_id);
    const [credit, rows, existing] = await Promise.all([
      find(scope, id),
      db.select({ d: t.documents, paid }).from(t.documents).where(and(eq(t.documents.entityId, entity.id), inArray(t.documents.id, ids))),
      creditsOf(scope, id),
    ]);
    const type = settles(credit.d.type);
    if (!type) throw new ApiError('wrong_kind', 'Only a credit can be used on something else');
    if (credit.d.status !== 'issued') throw new ApiError('wrong_kind', 'The credit must be issued and not voided');
    const byId = new Map(rows.map((r) => [r.d.id, r]));
    uses.forEach((u, i) => {
      const [row, at] = [byId.get(u.document_id), `documents.${i}`];
      if (!row || row.d.type !== type || row.d.contactId !== credit.d.contactId) throw invalid(`${at}.document_id`, `No such ${type} of this contact`);
      if (ids.indexOf(u.document_id) !== i) throw invalid(`${at}.document_id`, 'Listed twice');
      if (row.d.status !== 'issued') throw invalid(`${at}.document_id`, 'Must be issued and not voided');
      if (existing.some((e) => e.document_id === u.document_id)) throw invalid(`${at}.document_id`, 'This credit is already used on it. Remove that first to use a different amount.');
      if (u.amount_minor > row.d.totalMinor - row.paid) throw invalid(`${at}.amount_minor`, 'More than is still due');
    });
    if (sum(uses.map((u) => u.amount_minor), 'documents') > credit.d.totalMinor - credit.paid) throw invalid('documents', 'More than is left of the credit');
    return {
      id,
      entityId: entity.id,
      statements: [
        ...insertMany(db, t.allocations, uses.map((u) => ({ sourceEntryId: credit.d.entryId!, documentId: u.document_id, entityId: entity.id, amountMinor: u.amount_minor }))),
        audit(scope, 'credit.apply', id, { after: uses }),
      ],
    };
  });
  return getDocument(scope, id);
}

/** Takes a credit off an invoice or bill. Succeeds without doing anything if it isn't used there. */
export async function removeCredit(scope: Scope, id: string, documentId: string): Promise<void> {
  const { d } = await find(scope, id);
  const used = (await creditsOf(scope, id)).find((c) => c.document_id === documentId);
  if (!settles(d.type) || !used) return;
  await commit(scope.db, [
    scope.db.delete(t.allocations).where(and(eq(t.allocations.sourceEntryId, d.entryId!), eq(t.allocations.documentId, documentId))),
    audit(scope, 'credit.remove', id, { before: used }),
  ]);
}
