import { and, asc, eq, inArray, like, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { audit, commit, insertMany, once, type Operation, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { allocate, sum } from '../ledger/money.ts';
import { post, reverse, type NewEntry } from '../ledger/posting.ts';
import { alreadyReplaced, ApiError, invalid, notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { usable } from './accounts.ts';
import { claimLine, freeLines, moveLines } from './bank-links.ts';
import { findEntry, forIds, hiddenFrom, pageOfEntries, voidEntry, type Entry, type PageQuery } from './entries.ts';
import { attach, checkReceipts, receiptsOf } from './receipts.ts';

export type TransactionKind = 'expense' | 'income' | 'transfer' | 'payment';
export const KINDS: TransactionKind[] = ['expense', 'income', 'transfer', 'payment'];
const isTransaction = (e: Entry): e is Entry & { kind: TransactionKind } => (KINDS as string[]).includes(e.kind);

type Item = { name: string; category_id: string; quantity: string; unit_price?: string | null; total_minor: number };
type Texts = { description?: string; notes?: string; receipt_ids?: string[]; /** The line of a bank statement this records. */ bank_line_id?: string };

export type TransactionInput = Texts & {
  kind: 'expense' | 'income'; date: string; account_id: string; payee?: string; base_total_minor?: number;
  splits: { category_id: string; amount_minor: number; description?: string | null }[];
  receipt_tax_minor?: number; items?: Item[]; private?: boolean;
};
export type TransferInput = Texts & {
  date: string; from_account_id: string; to_account_id: string; amount_minor: number;
  received_minor?: number; base_total_minor?: number;
};

// Line order is fixed. Expense and income: line 0 is the wallet, the rest are the splits.
// Transfer: line 0 is the sender, line 1 the receiver. Payment (made in documents.ts): line 0 is the wallet.
// toTransactions() relies on this.

type Draft = Omit<NewEntry, 'id'> & { items?: Item[] };

/** `foreign`: an account in it isn't in the entity's currency. */
type Drafted = { draft: Draft; foreign: boolean; /** Run before the entry is posted. */ first?: Statement[] };

const PRIVATE = 'private';

/** The category all private expenses go to, so that totals never show what they were for (ADR-049). */
async function privateCategory({ db, entity }: Scope): Promise<{ id: string; statements: Statement[] }> {
  const [found] = await db.select({ id: t.accounts.id }).from(t.accounts).where(and(eq(t.accounts.entityId, entity.id), eq(t.accounts.systemKey, PRIVATE)));
  if (found) return { id: found.id, statements: [] };
  const [id, now] = [newId(), nowIso()];
  return { id, statements: [db.insert(t.accounts).values({
    id, entityId: entity.id, type: 'expense', subtype: 'category', systemKey: PRIVATE, name: 'Private', currency: entity.baseCurrency,
    color: '#8795A1', icon: '🔒', sortOrder: 1000, createdAt: now, updatedAt: now,
  })] };
}

async function draftTransaction(scope: Scope, sent: TransactionInput): Promise<Drafted> {
  const base = scope.entity.baseCurrency;
  let input = sent;
  let first: Statement[] = [];
  if (sent.private) {
    if (sent.kind !== 'expense') throw invalid('private', 'Only an expense can be private');
    if (scope.entity.kind !== 'personal') throw invalid('private', 'Only for personal books');
    const category = await privateCategory(scope);
    first = category.statements;
    input = {
      ...sent,
      splits: [{ category_id: category.id, amount_minor: sum(sent.splits.map((s) => s.amount_minor), 'splits') }],
      items: sent.items?.map((i) => ({ ...i, category_id: category.id })),
    };
  }
  const found = await usable(scope, [
    { id: input.account_id, path: 'account_id', types: ['asset', 'liability'] },
    // A category made in this very write can't be found yet.
    ...(first.length ? [] : [
      ...input.splits.map((s, i) => ({ id: s.category_id, path: `splits.${i}.category_id`, types: [input.kind] })),
      ...(input.items ?? []).map((s, i) => ({ id: s.category_id, path: `items.${i}.category_id`, types: [input.kind] })),
    ]),
  ]);
  const wrong = input.private ? -1 : input.splits.findIndex((s) => found.get(s.category_id)!.systemKey === PRIVATE);
  if (wrong >= 0) throw invalid(`splits.${wrong}.category_id`, 'Choose a category');
  const amounts = input.splits.map((s) => s.amount_minor);
  const total = sum(amounts, 'splits');
  const foreign = found.get(input.account_id)!.currency !== base;
  if (foreign && input.base_total_minor === undefined) throw invalid('base_total_minor', `Required: the total in ${base}`);
  if (!foreign && input.base_total_minor !== undefined && input.base_total_minor !== total) {
    throw invalid('base_total_minor', `Must equal the total for an account in ${base}`);
  }
  const baseTotal = input.base_total_minor ?? total;
  const baseAmounts = foreign ? allocate(baseTotal, amounts) : amounts;
  const zero = baseAmounts.indexOf(0);
  if (zero >= 0) throw invalid(`splits.${zero}.amount_minor`, `Worth less than the smallest unit of ${base}`);

  const direction = input.kind === 'expense' ? 1 : -1;
  return {
    foreign,
    first,
    draft: {
      kind: input.kind,
      private: input.private ?? false,
      entryDate: input.date,
      payee: input.payee,
      description: input.description,
      notes: input.notes,
      notedTaxMinor: input.receipt_tax_minor,
      items: input.items,
      lines: [
        { accountId: input.account_id, amountMinor: -direction * total, baseMinor: -direction * baseTotal },
        ...input.splits.map((s, i) => ({
          accountId: s.category_id,
          amountMinor: direction * baseAmounts[i]!,
          baseMinor: direction * baseAmounts[i]!,
          enteredMinor: foreign ? s.amount_minor : null,
          description: s.description,
        })),
      ],
    },
  };
}

async function draftTransfer(scope: Scope, input: TransferInput): Promise<Drafted> {
  if (input.from_account_id === input.to_account_id) throw invalid('to_account_id', 'Must be a different account');
  const base = scope.entity.baseCurrency;
  const found = await usable(scope, [
    { id: input.from_account_id, path: 'from_account_id', types: ['asset', 'liability'] },
    { id: input.to_account_id, path: 'to_account_id', types: ['asset', 'liability'] },
  ]);
  const from = found.get(input.from_account_id)!.currency;
  const to = found.get(input.to_account_id)!.currency;
  if (from !== to && input.received_minor === undefined) throw invalid('received_minor', `Required: the amount received in ${to}`);
  if (from === to && input.received_minor !== undefined && input.received_minor !== input.amount_minor) {
    throw invalid('received_minor', 'Must equal amount_minor when both accounts use the same currency. Record a fee as an expense.');
  }
  const received = input.received_minor ?? input.amount_minor;
  const known = from === base ? input.amount_minor : to === base ? received : undefined;
  const value = known ?? input.base_total_minor;
  if (value === undefined) throw invalid('base_total_minor', `Required: the value in ${base}`);
  if (input.base_total_minor !== undefined && input.base_total_minor !== value) {
    throw invalid('base_total_minor', `Must equal the ${base} amount of this transfer`);
  }
  return {
    foreign: from !== base || to !== base,
    draft: {
      kind: 'transfer',
      entryDate: input.date,
      description: input.description,
      notes: input.notes,
      lines: [
        { accountId: input.from_account_id, amountMinor: -input.amount_minor, baseMinor: -value },
        { accountId: input.to_account_id, amountMinor: received, baseMinor: value },
      ],
    },
  };
}

export const draftEntry = (scope: Scope, input: { transaction?: TransactionInput; transfer?: TransferInput }) =>
  (input.transaction ? draftTransaction(scope, input.transaction) : draftTransfer(scope, input.transfer!));

export function postDraft(scope: Scope, id: string, { items, ...entry }: Draft, receiptIds: string[]): Statement[] {
  const { db, entity } = scope;
  return [
    ...post(scope, { ...entry, id }),
    ...insertMany(db, t.entryItems, (items ?? []).map((item, position) => ({
      id: newId(), entityId: entity.id, entryId: id, position, accountId: item.category_id,
      name: item.name, quantity: item.quantity, unitPrice: item.unit_price, totalMinor: item.total_minor,
    }))),
    ...attach(scope, id, receiptIds),
  ];
}

async function create(scope: Scope, op: Operation, { receipt_ids: receiptIds, bank_line_id: lineId }: Texts, draft: () => Promise<Drafted>) {
  const id = await once(scope, op, async () => {
    const [{ draft: entry, first = [] }] = await Promise.all([draft(), checkReceipts(scope, receiptIds ?? [])]);
    const id = newId();
    return {
      id,
      entityId: scope.entity.id,
      statements: [...first, ...postDraft(scope, id, entry, receiptIds ?? []), ...(await claimLine(scope, lineId, id, entry.lines)), audit(scope, 'entry.post', id)],
    };
  });
  return getTransaction(scope, id);
}

async function replace(scope: Scope, oldId: string, kinds: TransactionKind[], op: Operation, receiptIds: string[] | undefined, draft: () => Promise<Drafted>) {
  const id = await once(scope, op, async () => {
    const old = await getMine(scope, oldId);
    if (!kinds.includes(old.kind)) throw new ApiError('wrong_kind', `This record is a ${old.kind}`);
    if (old.reversedById) throw alreadyReplaced();
    const [{ draft: entry, first = [] }] = await Promise.all([draft(), checkReceipts(scope, receiptIds ?? [])]);
    // It stays the expense of who added it, whoever corrects it. Nobody else can hide it, or find it gone.
    if (entry.private && old.createdBy !== scope.userId) throw invalid('private', 'Only who added it can make it private');
    const receipts = receiptIds ?? (await receiptsOf(scope, [oldId])).map((r) => r.receipt.id);
    const id = newId();
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        ...first,
        // What it said before is then private too.
        ...(entry.private && !old.private ? [scope.db.update(t.journalEntries).set({ private: true }).where(eq(t.journalEntries.id, oldId))] : []),
        ...reverse(scope, newId(), { ...old, private: old.private || (entry.private ?? false) }, old.lines),
        // Receipts follow the correction.
        scope.db.delete(t.attachments).where(eq(t.attachments.entryId, oldId)),
        ...postDraft(scope, id, { ...entry, replacesEntryId: oldId, createdBy: old.createdBy }, receipts),
        scope.db.update(t.recurringOccurrences).set({ entryId: id }).where(eq(t.recurringOccurrences.entryId, oldId)),
        ...(await moveLines(scope, oldId, id, entry.lines)),
        audit(scope, 'entry.replace', oldId, { after: { replaced_by_id: id } }),
      ],
    };
  });
  return getTransaction(scope, id);
}

export const createTransaction = (scope: Scope, input: TransactionInput, op: Operation) =>
  create(scope, op, input, () => draftTransaction(scope, input));
export const createTransfer = (scope: Scope, input: TransferInput, op: Operation) =>
  create(scope, op, input, () => draftTransfer(scope, input));
export const replaceTransaction = (scope: Scope, id: string, input: TransactionInput, op: Operation) =>
  replace(scope, id, ['expense', 'income'], op, input.receipt_ids, () => draftTransaction(scope, input));
export const replaceTransfer = (scope: Scope, id: string, input: TransferInput, op: Operation) =>
  replace(scope, id, ['transfer'], op, input.receipt_ids, () => draftTransfer(scope, input));

async function getEntry(scope: Scope, id: string) {
  const entry = await findEntry(scope, id);
  if (!entry || !isTransaction(entry) || (scope.sees === 'own' && entry.createdBy !== scope.userId)) throw notFound('Transaction');
  return entry;
}

/** For a change. What is private changes only by who added it. */
async function getMine(scope: Scope, id: string) {
  const entry = await getEntry(scope, id);
  if (hiddenFrom(scope, entry)) throw new ApiError('forbidden', 'Only who added a private expense can change it');
  return entry;
}

async function toTransactions(scope: Scope, entries: Entry[]) {
  const { db } = scope;
  const ids = entries.map((e) => e.id);
  const currencyIds = [...new Set(entries.map((e) => e.lines[0]!.accountId))];
  const [items, receipts, currencies, repeats, settled] = await Promise.all([
    forIds(ids, (part) => db.select().from(t.entryItems).where(inArray(t.entryItems.entryId, part)).orderBy(asc(t.entryItems.position))),
    receiptsOf(scope, entries.filter((e) => !hiddenFrom(scope, e)).map((e) => e.id)),
    forIds(currencyIds, (part) => db.select({ id: t.accounts.id, currency: t.accounts.currency }).from(t.accounts).where(inArray(t.accounts.id, part))),
    forIds(ids, (part) => db.select({ entryId: t.recurringOccurrences.entryId, ruleId: t.recurringOccurrences.ruleId }).from(t.recurringOccurrences)
      .where(inArray(t.recurringOccurrences.entryId, part))),
    forIds(entries.filter((e) => e.kind === 'payment').map((e) => e.id), (part) =>
      db.select({ entryId: t.allocations.sourceEntryId, id: t.documents.id, type: t.documents.type, number: t.documents.number, amount: t.allocations.amountMinor })
        .from(t.allocations).innerJoin(t.documents, eq(t.documents.id, t.allocations.documentId))
        .where(inArray(t.allocations.sourceEntryId, part)).orderBy(asc(t.documents.issueDate), asc(t.documents.id))),
  ]);
  const ruleOf = new Map(repeats.map((r) => [r.entryId, r.ruleId]));
  const currencyOf = new Map(currencies.map((a) => [a.id, a.currency]));
  return entries.filter(isTransaction).map((e) => {
    const [first, ...rest] = e.lines as [Entry['lines'][number], ...Entry['lines']];
    const transfer = e.kind === 'transfer';
    const split = e.kind === 'income' || e.kind === 'expense';
    const hidden = hiddenFrom(scope, e);
    return {
      id: e.id,
      kind: e.kind,
      state: e.replacedById ? 'replaced' : e.reversedById ? 'voided' : 'active',
      direction: transfer ? 'between' : first.amountMinor > 0 ? 'in' : 'out',
      date: e.entryDate,
      account_id: first.accountId,
      currency: currencyOf.get(first.accountId)!,
      total_minor: Math.abs(first.amountMinor),
      base_total_minor: Math.abs(first.baseMinor),
      to_account_id: transfer ? rest[0]!.accountId : null,
      received_minor: transfer ? rest[0]!.amountMinor : null,
      splits: !split ? [] : rest.map((l) => ({
        category_id: l.accountId, amount_minor: l.enteredMinor ?? Math.abs(l.amountMinor), description: hidden ? null : l.description,
      })),
      private: e.private,
      hidden,
      payee: hidden ? null : e.payee,
      description: hidden ? null : e.description,
      notes: hidden ? null : e.notes,
      receipt_tax_minor: hidden ? null : e.notedTaxMinor,
      items: items.filter((i) => i.entryId === e.id && !hidden).map((i) => ({
        name: i.name, category_id: i.accountId, quantity: i.quantity, unit_price: i.unitPrice, total_minor: i.totalMinor,
      })),
      receipts: receipts.filter((r) => r.entryId === e.id).map((r) => r.receipt),
      contact_id: e.contactId,
      documents: settled.filter((s) => s.entryId === e.id).map((s) => ({ document_id: s.id, type: s.type, number: s.number, amount_minor: s.amount })),
      recurring_id: ruleOf.get(e.id) ?? null,
      replaces_id: e.replacesEntryId,
      replaced_by_id: e.replacedById,
      created_by: e.createdBy,
      created_at: e.createdAt,
    };
  });
}

export async function getTransaction(scope: Scope, id: string) {
  return (await toTransactions(scope, [await getEntry(scope, id)]))[0]!;
}

export async function listTransactions(scope: Scope, q: PageQuery & { kind?: TransactionKind[]; q?: string }) {
  const { db } = scope;
  const e = t.journalEntries;
  const reversal = alias(e, 'reversal');
  const pattern = q.q && `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
  const matches = (column: typeof e.payee | typeof e.description | typeof e.notes) => sql`${like(column, pattern!)} ESCAPE '\\'`;
  const { entries, next_cursor } = await pageOfEntries(
    scope, q,
    inArray(e.kind, q.kind?.length ? q.kind : KINDS),
    notExists(db.select({ id: reversal.id }).from(reversal).where(eq(reversal.reversesEntryId, e.id))),
    scope.sees === 'own' ? eq(e.createdBy, scope.userId) : undefined,
    pattern ? and(or(eq(e.private, false), eq(e.createdBy, scope.userId)), or(matches(e.payee), matches(e.description), matches(e.notes))) : undefined,
  );
  return { data: await toTransactions(scope, entries), next_cursor };
}

export type DetailsInput = { payee?: string | null; description?: string | null; notes?: string | null; receipt_ids?: string[] };

export async function updateDetails(scope: Scope, id: string, input: DetailsInput) {
  const { db } = scope;
  const [entry] = await Promise.all([getMine(scope, id), checkReceipts(scope, input.receipt_ids ?? [])]);
  if (entry.reversedById) throw alreadyReplaced();
  const { receipt_ids: receiptIds, ...texts } = input;
  const statements: Statement[] = [audit(scope, 'entry.update_details', id, {
    before: { payee: entry.payee, description: entry.description, notes: entry.notes }, after: input,
  })];
  if (Object.values(texts).some((v) => v !== undefined)) {
    statements.push(db.update(t.journalEntries).set(texts).where(eq(t.journalEntries.id, id)));
  }
  if (receiptIds) {
    statements.push(db.delete(t.attachments).where(eq(t.attachments.entryId, id)), ...attach(scope, id, receiptIds));
  }
  await commit(db, statements);
  return getTransaction(scope, id);
}

export async function voidTransaction(scope: Scope, id: string) {
  const entry = await getEntry(scope, id);
  if (hiddenFrom(scope, entry)) {
    // Without this, nobody could take back the private expenses of someone who left.
    const [still] = await scope.db.select({ id: t.entityMembers.userId }).from(t.entityMembers)
      .where(and(eq(t.entityMembers.entityId, scope.entity.id), eq(t.entityMembers.userId, entry.createdBy)));
    if (still) throw new ApiError('forbidden', 'Only who added a private expense can void it');
  }
  await voidEntry(scope, entry, [
    freeLines(scope, id),
    // Without the payment, what it settled is due again.
    ...(entry.kind === 'payment' ? [scope.db.delete(t.allocations).where(eq(t.allocations.sourceEntryId, id))] : []),
  ]);
}
