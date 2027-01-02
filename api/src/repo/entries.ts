// Reading and replacing journal entries; shared by transactions and the raw journal.
import { and, asc, desc, eq, exists, gte, inArray, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import { audit, commit, MAX_IDS, type Db, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { reverse } from '../ledger/posting.ts';
import { alreadyReplaced, invalid } from '../lib/errors.ts';
import { chunk, newId } from '../lib/util.ts';

export type EntryRow = typeof t.journalEntries.$inferSelect;
export type LineRow = typeof t.journalLines.$inferSelect;
export type EntryKind = EntryRow['kind'];
export type Entry = EntryRow & { lines: LineRow[]; reversedById: string | null; replacedById: string | null };

const groupBy = <T, K>(rows: T[], key: (row: T) => K) => {
  const map = new Map<K, T[]>();
  for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
  return map;
};

/** Runs a query for any number of ids, within D1's limit on bound values. */
export async function forIds<T>(ids: string[], query: (part: string[]) => PromiseLike<T[]>): Promise<T[]> {
  return (await Promise.all(chunk(ids, MAX_IDS).map(query))).flat();
}

export async function withLines(db: Db, rows: EntryRow[]): Promise<Entry[]> {
  const ids = rows.map((r) => r.id);
  const e = t.journalEntries;
  const [lines, reversals, replacements] = await Promise.all([
    forIds(ids, (part) => db.select().from(t.journalLines).where(inArray(t.journalLines.entryId, part)).orderBy(asc(t.journalLines.lineNo))),
    forIds(ids, (part) => db.select({ id: e.id, of: e.reversesEntryId }).from(e).where(inArray(e.reversesEntryId, part))),
    forIds(ids, (part) => db.select({ id: e.id, of: e.replacesEntryId }).from(e).where(inArray(e.replacesEntryId, part))),
  ]);
  const linesOf = groupBy(lines, (l) => l.entryId);
  const reversalOf = new Map(reversals.map((r) => [r.of, r.id]));
  const replacementOf = new Map(replacements.map((r) => [r.of, r.id]));
  return rows.map((r) => ({
    ...r,
    lines: linesOf.get(r.id) ?? [],
    reversedById: reversalOf.get(r.id) ?? null,
    replacedById: replacementOf.get(r.id) ?? null,
  }));
}

export async function findEntry({ db, entity }: Scope, id: string): Promise<Entry | undefined> {
  const rows = await db.select().from(t.journalEntries)
    .where(and(eq(t.journalEntries.entityId, entity.id), eq(t.journalEntries.id, id)));
  return (await withLines(db, rows))[0];
}

/** Someone else's private expense: this user may know the amount and the account, nothing else. */
export const hiddenFrom = (scope: Scope, entry: Pick<EntryRow, 'private' | 'createdBy'>) => entry.private && entry.createdBy !== scope.userId;
/** The same in SQL, for a text about an entry. */
export const labelFor = (scope: Scope) => {
  const e = t.journalEntries;
  return sql<string | null>`CASE WHEN ${e.private} = 1 AND ${e.createdBy} <> ${scope.userId} THEN 'Private expense' ELSE COALESCE(${e.payee}, ${e.description}, ${e.notes}) END`;
};

export type PageQuery = { from?: string; to?: string; account_id?: string; cursor?: string; limit: number };

/** One page of entries, newest first. The cursor is the date and number of the last entry returned. */
export async function pageOfEntries({ db, entity }: Scope, q: PageQuery, ...filters: (SQL | undefined)[]) {
  const e = t.journalEntries;
  let after: SQL | undefined;
  if (q.cursor !== undefined) {
    const match = /^(\d{4}-\d{2}-\d{2})\.(\d{1,15})$/.exec(q.cursor);
    if (!match) throw invalid('cursor', 'Not a cursor from this list');
    after = or(lt(e.entryDate, match[1]!), and(eq(e.entryDate, match[1]!), lt(e.entryNo, Number(match[2]))));
  }
  const rows = await db.select().from(e)
    .where(and(
      eq(e.entityId, entity.id),
      eq(e.status, 'posted'),
      q.from ? gte(e.entryDate, q.from) : undefined,
      q.to ? lte(e.entryDate, q.to) : undefined,
      q.account_id
        ? exists(db.select({ id: t.journalLines.id }).from(t.journalLines)
          .where(and(eq(t.journalLines.entryId, e.id), eq(t.journalLines.accountId, q.account_id))))
        : undefined,
      after,
      ...filters,
    ))
    .orderBy(desc(e.entryDate), desc(e.entryNo))
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return { entries: await withLines(db, page), next_cursor: rows.length > q.limit && last ? `${last.entryDate}.${last.entryNo}` : null };
}

/** Voids an entry. Succeeds without doing anything if it is already voided. */
export async function voidEntry(scope: Scope, entry: Entry, also: Statement[] = []): Promise<void> {
  if (entry.replacedById) throw alreadyReplaced();
  if (entry.reversedById) return;
  try {
    await commit(scope.db, [...also, ...reverse(scope, newId(), entry, entry.lines), audit(scope, 'entry.void', entry.id)]);
  } catch (error) {
    // Someone voided or corrected it a moment ago: treat it as if we had seen that first.
    const now = await findEntry(scope, entry.id);
    if (now?.reversedById && !now.replacedById) return;
    throw error;
  }
}
