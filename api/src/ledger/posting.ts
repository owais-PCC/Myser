// The only code that writes journal entries.
import { eq } from 'drizzle-orm';
import { insertMany, type Scope, type Statement } from '../db/client.ts';
import { journalEntries, journalLines } from '../db/schema.ts';
import { sql } from 'drizzle-orm';
import { ApiError } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { sum } from './money.ts';

type EntryRow = typeof journalEntries.$inferSelect;
type LineRow = typeof journalLines.$inferSelect;

export type NewLine = Pick<LineRow, 'accountId' | 'amountMinor' | 'baseMinor'> &
  Partial<Pick<LineRow, 'enteredMinor' | 'contactId' | 'taxRateId' | 'taxRole' | 'description'>>;

export type NewEntry = Pick<EntryRow, 'kind' | 'entryDate'> &
  Partial<Pick<EntryRow, 'payee' | 'contactId' | 'description' | 'notes' | 'notedTaxMinor' | 'private' | 'createdBy' | 'reversesEntryId' | 'replacesEntryId'>> & {
    id: string;
    lines: NewLine[];
  };

/** Checks an entry and returns the statements that post it. Run them all in one batch. */
export function post(scope: Scope, { lines, ...entry }: NewEntry): Statement[] {
  const { db, entity, userId } = scope;
  if (entity.lockedThrough && entry.entryDate <= entity.lockedThrough) {
    throw new ApiError('period_locked', `The books are locked through ${entity.lockedThrough}`);
  }
  if (lines.length < 2 || sum(lines.map((l) => l.baseMinor), 'lines') !== 0) {
    throw new ApiError('unbalanced', 'The lines must add up to zero');
  }
  const now = nowIso();
  return [
    db.insert(journalEntries).values({
      createdBy: userId,
      ...entry,
      entityId: entity.id,
      entryNo: sql`(SELECT COALESCE(MAX(entry_no), 0) + 1 FROM journal_entries WHERE entity_id = ${entity.id})`,
      status: 'pending',
      createdAt: now,
    }),
    ...insertMany(db, journalLines, lines.map((line, lineNo) => ({
      ...line, id: newId(), entityId: entity.id, entryId: entry.id, lineNo, entryDate: entry.entryDate,
    }))),
    // Fires the entries_post guard, which checks the finished entry again.
    db.update(journalEntries).set({ status: 'posted', postedAt: now }).where(eq(journalEntries.id, entry.id)),
  ];
}

/** Posts the exact opposite of an entry, on the same date. */
export function reverse(scope: Scope, id: string, original: EntryRow, lines: LineRow[]): Statement[] {
  return post(scope, {
    id,
    kind: 'reversal',
    entryDate: original.entryDate,
    reversesEntryId: original.id,
    private: original.private,
    lines: lines.map((l) => ({
      accountId: l.accountId,
      amountMinor: -l.amountMinor,
      baseMinor: -l.baseMinor,
      contactId: l.contactId,
      taxRateId: l.taxRateId,
      taxRole: l.taxRole,
      description: l.description,
    })),
  });
}
