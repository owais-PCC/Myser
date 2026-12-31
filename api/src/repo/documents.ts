// Invoices, bills and their payments. Rules: ADR-027.
import { and, asc, desc, eq, inArray, like, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { audit, commit, insertMany, once, type Operation, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { lineAmounts } from '../ledger/amounts.ts';
import { sum } from '../ledger/money.ts';
import { post, reverse, type NewLine } from '../ledger/posting.ts';
import { ApiError, changedMeanwhile, hasPayments, invalid, notFound, numberTaken } from '../lib/errors.ts';
import { newId, nowIso, todayIn } from '../lib/util.ts';
import { usable } from './accounts.ts';
import { findContact } from './contacts.ts';
import { findEntry } from './entries.ts';
import { usableRates } from './tax.ts';
import { getTransaction } from './transactions.ts';

export type DocumentType = 'invoice' | 'bill';
type DocumentRow = typeof t.documents.$inferSelect;

export type DocumentInput = {
  type: DocumentType; contact_id: string; number?: string | null; issue_date: string; due_date: string; tax_inclusive: boolean; notes?: string | null;
  lines: { description: string; quantity: string; unit_price: string; account_id: string; tax_rate_id?: string | null }[];
};

/** `sign`: which way the main line posts. A customer's debt is a debit, ours a credit. */
const KIND = {
  invoice: { sign: 1, key: 'receivable', label: 'Invoice' },
  bill: { sign: -1, key: 'payable', label: 'Bill' },
} as const;
const kindOf = (type: DocumentRow['type']) => KIND[type as DocumentType];

// ---------------------------------------------------------------- reading

const paid = sql<number>`(SELECT COALESCE(SUM(a.amount_minor), 0) FROM allocations a WHERE a.document_id = documents.id)`.mapWith(Number);

const stateOf = (d: DocumentRow, paidMinor: number, today: string) => {
  if (d.status !== 'issued') return d.status;
  if (paidMinor >= d.totalMinor) return 'paid';
  return d.dueDate < today ? 'overdue' : 'open';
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
    overdue: and(unpaid, lt(d.dueDate, today)),
    paid: and(issued, sql`${paid} >= ${d.totalMinor}`),
  };
  let after: SQL | undefined;
  if (q.cursor !== undefined) {
    const match = /^(\d{4}-\d{2}-\d{2})\.([0-9A-Z]{26})$/.exec(q.cursor);
    if (!match) throw invalid('cursor', 'Not a cursor from this list');
    after = or(lt(d.issueDate, match[1]!), and(eq(d.issueDate, match[1]!), lt(d.id, match[2]!)));
  }
  const pattern = q.q && `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db.select({ d, contact: t.contacts.name, paid }).from(d)
    .innerJoin(t.contacts, eq(t.contacts.id, d.contactId))
    .where(and(
      eq(d.entityId, entity.id), eq(d.type, q.type),
      q.state && states[q.state],
      q.contact_id ? eq(d.contactId, q.contact_id) : undefined,
      pattern ? or(sql`${like(d.number, pattern)} ESCAPE '\\'`, sql`${like(t.contacts.name, pattern)} ESCAPE '\\'`) : undefined,
      after,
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

export async function getDocument(scope: Scope, id: string) {
  const { db, entity } = scope;
  const [{ d, contact, paid: paidMinor }, lines, payments] = await Promise.all([
    find(scope, id),
    linesOf(scope, id),
    db.select({ id: t.journalEntries.id, date: t.journalEntries.entryDate, account_id: t.journalLines.accountId, amount_minor: t.allocations.amountMinor })
      .from(t.allocations)
      .innerJoin(t.journalEntries, eq(t.journalEntries.id, t.allocations.sourceEntryId))
      // Line 0 of a payment is the account the money moved through.
      .innerJoin(t.journalLines, and(eq(t.journalLines.entryId, t.journalEntries.id), eq(t.journalLines.lineNo, 0)))
      .where(eq(t.allocations.documentId, id)).orderBy(asc(t.journalEntries.entryDate), asc(t.journalEntries.id)),
  ]);
  return {
    ...toSummary(d, contact.name, paidMinor, todayIn(entity.timezone)),
    revision: d.revision,
    tax_inclusive: d.taxInclusive,
    subtotal_minor: d.subtotalMinor,
    tax_minor: d.taxMinor,
    notes: d.notes,
    lines: lines.map((l) => ({
      description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: l.taxRateId,
      net_minor: l.netMinor, tax_minor: l.taxMinor,
    })),
    payments,
    entry_id: d.entryId,
    created_by: d.createdBy,
    created_at: d.createdAt,
  };
}

// ---------------------------------------------------------------- drafts

/** Checks everything a document refers to and calculates its amounts. */
async function calculate(scope: Scope, input: DocumentInput) {
  const { entity } = scope;
  if (input.due_date < input.issue_date) throw invalid('due_date', 'Must not be before the issue date');
  const sale = input.type === 'invoice';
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
  return { contact, lines, subtotal, tax, total: sum([subtotal, tax], 'lines') };
}

type Calculated = Awaited<ReturnType<typeof calculate>>;

const columns = (input: DocumentInput, c: Calculated) => ({
  number: input.number || null, contactId: input.contact_id, issueDate: input.issue_date, dueDate: input.due_date,
  taxInclusive: input.tax_inclusive, notes: input.notes || null, subtotalMinor: c.subtotal, taxMinor: c.tax, totalMinor: c.total,
});

const insertLines = ({ db, entity }: Scope, documentId: string, c: Calculated): Statement[] =>
  insertMany(db, t.documentLines, c.lines.map((l, position) => ({
    id: newId(), entityId: entity.id, documentId, position, description: l.description, quantity: l.quantity, unitPrice: l.unit_price,
    accountId: l.account_id, taxRateId: l.tax_rate_id, netMinor: l.net, taxMinor: l.tax,
  })));

/** Someone we invoice is a customer, and someone who bills us is a vendor. */
const markContact = ({ db }: Scope, type: DocumentType, { contact }: Calculated): Statement[] => {
  if (type === 'invoice' ? contact.isCustomer : contact.isVendor) return [];
  return [db.update(t.contacts).set(type === 'invoice' ? { isCustomer: true } : { isVendor: true }).where(eq(t.contacts.id, contact.id))];
};

export async function createDocument(scope: Scope, input: DocumentInput, op: Operation) {
  const id = await once(scope, op, async () => {
    const c = await calculate(scope, input);
    const [id, now] = [newId(), nowIso()];
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(t.documents).values({
          id, entityId: scope.entity.id, type: input.type, currency: scope.entity.baseCurrency, ...columns(input, c),
          createdBy: scope.userId, createdAt: now, updatedAt: now,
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

export async function updateDocument(scope: Scope, id: string, { revision, ...input }: DocumentInput & { revision: number }) {
  const { db } = scope;
  const old = await draft(scope, id, revision);
  if (old.type !== input.type) throw invalid('type', 'Cannot change');
  const c = await calculate(scope, input);
  await commit(db, [
    // First, because it stops the batch if someone changed or issued it meanwhile.
    db.update(t.documents).set({ ...columns(input, c), revision: revision + 1, updatedAt: nowIso() }).where(eq(t.documents.id, id)),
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

/** Counts on from the invoice issued last, so "2027-041" is followed by "2027-042". */
async function nextNumber(scope: Scope, id: string): Promise<string> {
  const [last] = await scope.db.select({ number: t.documents.number }).from(t.documents)
    .where(and(eq(t.documents.entityId, scope.entity.id), eq(t.documents.type, 'invoice'), ne(t.documents.status, 'draft')))
    .orderBy(desc(t.documents.entryId)).limit(1);
  let number = last?.number ?? 'INV-0000';
  for (let i = 0; i < 20; i++) {
    const [, start, digits] = /^(.*?)(\d*)$/.exec(number)!;
    number = digits ? start + String(BigInt(digits) + 1n).padStart(digits.length, '0') : `${number}-1`;
    if (!(await taken(scope, 'invoice', number, id))) return number;
  }
  throw numberTaken();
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
    const type = d.type as DocumentType;
    const saved = await linesOf(scope, id);
    // Everything is checked again: an account or rate may have been archived since the draft was saved.
    const c = await calculate(scope, {
      type, contact_id: d.contactId, issue_date: d.issueDate, due_date: d.dueDate, tax_inclusive: d.taxInclusive,
      lines: saved.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unitPrice, account_id: l.accountId, tax_rate_id: l.taxRateId })),
    });
    if (c.total !== d.totalMinor) throw changedMeanwhile();
    if (c.total <= 0) throw invalid('lines', 'The total must be more than zero');
    if (type === 'invoice' && d.number && (await taken(scope, type, d.number, id))) throw numberTaken();
    const [number, control, taxAccount] = await Promise.all([
      d.number ?? (type === 'invoice' ? nextNumber(scope, id) : null),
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
    if (paidMinor > 0) throw hasPayments();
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

export type PaymentInput = {
  date: string; account_id: string; notes?: string; documents: { document_id: string; amount_minor: number }[];
};

/** Money received for invoices or paid for bills, all with the same contact. */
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
      if (!row) throw invalid(`${at}.document_id`, 'No such invoice or bill');
      if (ids.indexOf(p.document_id) !== i) throw invalid(`${at}.document_id`, 'Listed twice');
      if (row.d.status !== 'issued') throw invalid(`${at}.document_id`, 'Must be issued and not voided');
      if (row.d.type !== first!.type || row.d.contactId !== first!.contactId) throw invalid(`${at}.document_id`, 'All must be of one kind and from one contact');
      if (input.date < row.d.issueDate) throw invalid('date', `Must not be before ${row.d.issueDate}, the date of the ${row.d.type}`);
      if (p.amount_minor > row.d.totalMinor - row.paid) throw invalid(`${at}.amount_minor`, 'More than is still due');
    });
    const type = first!.type;
    const total = sum(input.documents.map((p) => p.amount_minor), 'documents') * kindOf(type).sign;
    const control = await systemAccount(scope, kindOf(type).key);
    const id = newId();
    const numbers = rows.map((r) => r.d.number).filter(Boolean).join(', ');
    return {
      id,
      entityId: entity.id,
      statements: [
        // Line 0 is the account the money moved through; getDocument() and transactions rely on it.
        ...post(scope, {
          id, kind: 'payment', entryDate: input.date, payee: rows[0]!.contact, contactId: first!.contactId, notes: input.notes,
          description: `Payment for ${rows.length > 1 ? `${type}s` : type}${numbers && ` ${numbers}`}`.slice(0, 500),
          lines: [
            { accountId: input.account_id, amountMinor: total, baseMinor: total },
            { accountId: control, amountMinor: -total, baseMinor: -total, contactId: first!.contactId },
          ],
        }),
        ...insertMany(db, t.allocations, input.documents.map((p) => ({ sourceEntryId: id, documentId: p.document_id, entityId: entity.id, amountMinor: p.amount_minor }))),
        audit(scope, 'payment.create', id),
      ],
    };
  });
  return getTransaction(scope, id);
}
