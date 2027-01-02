// What is still to be set up in a set of books (ADR-048). Worked out from the books, so nothing has to be kept in step.
import { and, count, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Scope } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { nowIso } from '../lib/util.ts';

export const SETUP_STEPS = ['accounts', 'balances', 'invoice_details', 'budget', 'people', 'recurring', 'first_entry'] as const;

const MONEY = ['cash', 'bank', 'wallet', 'credit_card'];

export async function getSetup({ db, entity }: Scope) {
  const any = (table: typeof t.budgets | typeof t.recurringRules | typeof t.entityInvites) =>
    exists(db.select({ one: sql`1` }).from(table).where(eq(table.entityId, entity.id)));
  const [[money], [people], [rest]] = await Promise.all([
    db.select({ places: count(), unknown: sql<number>`SUM(${t.accounts.balanceConfirmedAt} IS NULL)` }).from(t.accounts)
      .where(and(eq(t.accounts.entityId, entity.id), inArray(t.accounts.subtype, MONEY), isNull(t.accounts.archivedAt))),
    db.select({ members: count() }).from(t.entityMembers).where(eq(t.entityMembers.entityId, entity.id)),
    db.select({
      budget: sql<number>`${any(t.budgets)}`, invited: sql<number>`${any(t.entityInvites)}`, recurring: sql<number>`${any(t.recurringRules)}`,
      entry: sql<number>`${or(
        exists(db.select({ one: sql`1` }).from(t.journalEntries).where(and(eq(t.journalEntries.entityId, entity.id), inArray(t.journalEntries.kind, ['expense', 'income', 'transfer', 'payment'])))),
        exists(db.select({ one: sql`1` }).from(t.documents).where(eq(t.documents.entityId, entity.id))),
      )}`,
    }).from(t.entities).where(eq(t.entities.id, entity.id)),
  ]);
  const done: Record<(typeof SETUP_STEPS)[number], boolean> = {
    // Every set of books starts with "Cash".
    accounts: money!.places > 1 || money!.unknown === 0,
    balances: money!.unknown === 0,
    invoice_details: Boolean(entity.invoiceDetails),
    budget: Boolean(rest!.budget),
    people: people!.members > 1 || Boolean(rest!.invited),
    recurring: Boolean(rest!.recurring),
    first_entry: Boolean(rest!.entry),
  };
  return {
    closed: entity.setupClosed,
    steps: SETUP_STEPS.filter((s) => s !== 'invoice_details' || entity.kind === 'business').map((id) => ({ id, done: done[id] })),
  };
}

export const closeSetup = ({ db, entity }: Scope) =>
  db.update(t.entities).set({ setupClosed: true, updatedAt: nowIso() }).where(eq(t.entities.id, entity.id));
