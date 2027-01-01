// Ties lines of a bank statement to the entries that stand for them. Every statement here goes into the batch of the entry itself.
import { and, eq } from 'drizzle-orm';
import type { Scope, Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import type { NewLine } from '../ledger/posting.ts';
import { bankLineHandled, invalid } from '../lib/errors.ts';

type Lines = Pick<NewLine, 'accountId' | 'amountMinor'>[];
export type BankLineRow = typeof t.bankLines.$inferSelect;

export const linkLine = ({ db }: Scope, id: string, entryId: string, added: boolean): Statement =>
  db.update(t.bankLines).set({ entryId, added }).where(eq(t.bankLines.id, id));

/** Checks that a new entry says the same as the bank, and returns the statement that ties them. */
export async function claimLine(scope: Scope, id: string | undefined, entryId: string, lines: Lines): Promise<Statement[]> {
  if (!id) return [];
  const [line] = await scope.db.select().from(t.bankLines).where(and(eq(t.bankLines.entityId, scope.entity.id), eq(t.bankLines.id, id)));
  if (!line) throw invalid('bank_line_id', 'No such line');
  if (line.entryId || line.ignored) throw bankLineHandled();
  if (!lines.some((l) => l.accountId === line.accountId && l.amountMinor === line.amountMinor)) {
    throw invalid('bank_line_id', 'The account and amount must be those of the bank’s line');
  }
  return [linkLine(scope, id, entryId, true)];
}

/** A corrected entry keeps its line while the money is the same. Otherwise the line is open again. */
export async function moveLines(scope: Scope, oldId: string, newId: string, lines: Lines): Promise<Statement[]> {
  const rows = await scope.db.select().from(t.bankLines).where(eq(t.bankLines.entryId, oldId));
  return rows.map((row) => (lines.some((l) => l.accountId === row.accountId && l.amountMinor === row.amountMinor)
    ? linkLine(scope, row.id, newId, row.added)
    : scope.db.update(t.bankLines).set({ entryId: null, added: false }).where(eq(t.bankLines.id, row.id))));
}

export const freeLines = ({ db }: Scope, entryId: string): Statement =>
  db.update(t.bankLines).set({ entryId: null, added: false }).where(eq(t.bankLines.entryId, entryId));
