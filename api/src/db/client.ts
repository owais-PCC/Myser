import { and, eq, getTableColumns } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { ApiError, databaseMessage, fromDatabase } from '../lib/errors.ts';
import { chunk, newId, nowIso } from '../lib/util.ts';
import * as schema from './schema.ts';

export type Db = DrizzleD1Database<typeof schema>;
export type Statement = BatchItem<'sqlite'>;
export type Entity = typeof schema.entities.$inferSelect;
export type Role = (typeof schema.entityMembers.$inferSelect)['role'];

export const connect = (d1: D1Database): Db => drizzle(d1, { schema });

/** Who is acting, on which books. Every repository function takes one. */
export type Scope = {
  db: Db; userId: string; entity: Entity; role: Role;
  /** How many people the owners' plans allow in these books; 0 if none covers them. */
  seats: number;
  /** Why this user can only look: no plan covers the books, or the plan has room for fewer people. */
  viewOnly: 'plan' | 'people' | null;
  /** `own`: this user may only see what they added. */
  sees: 'all' | 'own';
};

export type Operation = { key: string; hash: string };

/** D1 allows 100 bound values per statement. */
export const MAX_IDS = 90;

export function insertMany<T extends SQLiteTable>(db: Db, table: T, rows: T['$inferInsert'][]): Statement[] {
  const perStatement = Math.floor(100 / Object.keys(getTableColumns(table)).length);
  return chunk(rows, perStatement).map((part) => db.insert(table).values(part) as Statement);
}

export function audit(scope: Pick<Scope, 'db' | 'userId'> & { entity: { id: string } }, action: string, targetId: string, change: { before?: unknown; after?: unknown } = {}): Statement {
  return scope.db.insert(schema.auditLog).values({
    id: newId(), entityId: scope.entity.id, userId: scope.userId, action, targetId, ...change, createdAt: nowIso(),
  });
}

/** Runs the statements as one atomic batch. */
export async function commit(db: Db, statements: Statement[]): Promise<void> {
  try {
    await db.batch(statements as [Statement, ...Statement[]]);
  } catch (error) {
    throw fromDatabase(error);
  }
}

/**
 * Runs a write at most once per Idempotency-Key and returns the id of what it created.
 * The key is stored in the same batch, so the write and its record succeed or fail together.
 */
export async function once(
  who: { db: Db; userId: string },
  op: Operation,
  build: () => Promise<{ id: string; entityId: string; statements: Statement[] }>,
): Promise<string> {
  const { db, userId } = who;
  const previous = async () => {
    const [row] = await db.select().from(schema.operations)
      .where(and(eq(schema.operations.userId, userId), eq(schema.operations.opId, op.key)));
    if (row && row.requestHash !== op.hash) {
      throw new ApiError('idempotency_mismatch', 'This Idempotency-Key was already used for a different request');
    }
    return row?.resultId;
  };

  const done = await previous();
  if (done) return done;
  try {
    const { id, entityId, statements } = await build();
    const record: Statement = db.insert(schema.operations)
      .values({ userId, opId: op.key, entityId, requestHash: op.hash, resultId: id, createdAt: nowIso() });
    // Last, because a new entity must exist before the record can refer to it.
    await db.batch([...statements, record] as unknown as [Statement, ...Statement[]]);
    return id;
  } catch (error) {
    // The same request may have finished in parallel, whatever error that caused here.
    if (error instanceof ApiError || /UNIQUE constraint failed/.test(databaseMessage(error))) {
      const parallel = await previous();
      if (parallel) return parallel;
    }
    throw fromDatabase(error);
  }
}
