import { and, asc, desc, eq, gt, isNotNull, isNull, lte } from 'drizzle-orm';
import { audit, commit, once, type Db, type Operation, type Scope, type Statement } from '../db/client.ts';
import { entities, recurringOccurrences as occurrences, recurringRules as rules } from '../db/schema.ts';
import { ApiError, invalid, notFound } from '../lib/errors.ts';
import { dayAfter, dueAfter, dueFrom, type Schedule } from '../lib/schedule.ts';
import { newId, nowIso, todayIn } from '../lib/util.ts';
import { seatsSql } from './plans.ts';
import { checkReceipts } from './receipts.ts';
import { draftEntry, getTransaction, postDraft, type TransactionInput, type TransferInput } from './transactions.ts';

type Rule = typeof rules.$inferSelect;
/** The entry to repeat: a transaction or a transfer without its date. */
export type Template =
  | { transaction: Omit<TransactionInput, 'date' | 'receipt_ids' | 'items' | 'receipt_tax_minor'>; transfer?: undefined }
  | { transfer: Omit<TransferInput, 'date' | 'receipt_ids'>; transaction?: undefined };
export type RecurringInput = {
  transaction?: Template['transaction']; transfer?: Template['transfer'];
  frequency: Schedule['frequency']; interval: number; start_date: string; end_date: string | null; auto_post: boolean; paused: boolean;
};

/** Past dates one rule may fill in at once. Keeps a mistyped year from flooding the books. */
const MAX_PAST = 31;
/** Rules handled by one hourly run, because D1 limits the queries of one run. The rest wait for the next. */
const MAX_RULES = 60;

const scheduleOf = (r: Pick<Rule, 'frequency' | 'intervalCount' | 'startDate' | 'endDate'>): Schedule =>
  ({ frequency: r.frequency, interval: r.intervalCount, startDate: r.startDate, endDate: r.endDate });

const dated = (t: Template, date: string) => (t.transaction ? { transaction: { ...t.transaction, date } } : { transfer: { ...t.transfer!, date } });

const toRule = (r: Rule, waiting: { dueDate: string; problem: string | null }[]) => ({
  id: r.id,
  ...(r.template as Template),
  frequency: r.frequency,
  interval: r.intervalCount,
  start_date: r.startDate,
  end_date: r.endDate,
  auto_post: r.autoPost,
  paused: r.pausedAt !== null,
  next_date: r.nextDate,
  waiting: waiting.map((w) => ({ due_date: w.dueDate, problem: w.problem })),
});

export async function listRecurring({ db, entity }: Scope, id?: string) {
  const [found, waiting] = await Promise.all([
    db.select().from(rules).where(and(eq(rules.entityId, entity.id), id ? eq(rules.id, id) : undefined)).orderBy(asc(rules.id)),
    db.select().from(occurrences)
      .where(and(eq(occurrences.entityId, entity.id), eq(occurrences.status, 'waiting'), id ? eq(occurrences.ruleId, id) : undefined))
      .orderBy(asc(occurrences.dueDate)),
  ]);
  return found.map((r) => toRule(r, waiting.filter((w) => w.ruleId === r.id)));
}

export async function getRecurring(scope: Scope, id: string) {
  const [rule] = await listRecurring(scope, id);
  if (!rule) throw notFound('Recurring entry');
  return rule;
}

async function findRule({ db, entity }: Scope, id: string): Promise<Rule> {
  const [row] = await db.select().from(rules).where(and(eq(rules.entityId, entity.id), eq(rules.id, id)));
  if (!row) throw notFound('Recurring entry');
  return row;
}

/** Checks the request by preparing its first entry. Returns the columns it sets. */
async function check(scope: Scope, input: RecurringInput) {
  if (input.end_date && input.end_date < input.start_date) throw invalid('end_date', 'Must not be before start_date');
  const template = (input.transaction ? { transaction: input.transaction } : { transfer: input.transfer! }) as Template;
  const { foreign } = await draftEntry(scope, dated(template, input.start_date));
  if (foreign && input.auto_post) {
    throw invalid('auto_post', `Must be off when an account isn't in ${scope.entity.baseCurrency}, because the exchange rate differs each time`);
  }
  return {
    template, frequency: input.frequency, intervalCount: input.interval, startDate: input.start_date, endDate: input.end_date, autoPost: input.auto_post,
  };
}

export async function createRecurring(scope: Scope, input: RecurringInput, op: Operation) {
  const { db, entity, userId } = scope;
  const id = await once(scope, op, async () => {
    const columns = await check(scope, input);
    const schedule = scheduleOf(columns);
    const today = todayIn(entity.timezone);
    let past = 0;
    for (let due = dueFrom(schedule, input.start_date); due && due <= today; due = dueAfter(schedule, due)) {
      if (++past > MAX_PAST) throw invalid('start_date', `This would add more than ${MAX_PAST} past entries. Choose a later date.`);
    }
    const id = newId();
    const now = nowIso();
    return {
      id,
      entityId: entity.id,
      statements: [
        db.insert(rules).values({
          id, entityId: entity.id, ...columns, nextDate: input.start_date, pausedAt: input.paused ? now : null, createdBy: userId, createdAt: now, updatedAt: now,
        }),
        audit(scope, 'recurring.create', id, { after: input }),
      ],
    };
  });
  await catchUp(scope, id);
  return getRecurring(scope, id);
}

/** Changes what comes next. Entries already made stay as they are. */
export async function updateRecurring(scope: Scope, id: string, input: RecurringInput) {
  const { db, entity } = scope;
  const [old, columns, [last]] = await Promise.all([
    findRule(scope, id),
    check(scope, input),
    db.select({ date: occurrences.dueDate }).from(occurrences).where(eq(occurrences.ruleId, id)).orderBy(desc(occurrences.dueDate)).limit(1),
  ]);
  const schedule = scheduleOf(columns);
  const moved = JSON.stringify(schedule) !== JSON.stringify(scheduleOf(old));
  const resumed = old.pausedAt !== null && !input.paused;
  let nextDate = old.nextDate;
  if (moved || resumed) {
    // Continue from today, so a new schedule or a long pause doesn't fill in dates that went by.
    const today = todayIn(entity.timezone);
    nextDate = dueFrom(schedule, last && last.date >= today ? dayAfter(last.date) : today);
  }
  const now = nowIso();
  await commit(db, [
    db.update(rules).set({ ...columns, nextDate, pausedAt: input.paused ? (old.pausedAt ?? now) : null, updatedAt: now }).where(eq(rules.id, id)),
    audit(scope, 'recurring.update', id, { before: toRule(old, []), after: input }),
  ]);
  await catchUp(scope, id);
  return getRecurring(scope, id);
}

/** Removes the rule and anything still waiting. Entries it made stay. */
export async function deleteRecurring(scope: Scope, id: string): Promise<void> {
  const rule = await findRule(scope, id);
  await commit(scope.db, [
    scope.db.delete(occurrences).where(eq(occurrences.ruleId, id)),
    scope.db.delete(rules).where(eq(rules.id, id)),
    audit(scope, 'recurring.delete', id, { before: toRule(rule, []) }),
  ]);
}

/**
 * Handles every date of a rule that has come. The occurrence's primary key makes sure that
 * two runs at the same time can't both record the same date.
 */
async function catchUp(scope: Scope, id: string): Promise<void> {
  const { db, entity } = scope;
  const today = todayIn(entity.timezone);
  let rule = await findRule(scope, id);
  for (let i = 0; i <= MAX_PAST && rule.nextDate && rule.nextDate <= today && !rule.pausedAt; i++) {
    const due = rule.nextDate;
    const nextDate = dueAfter(scheduleOf(rule), due);
    const advance = db.update(rules).set({ nextDate }).where(and(eq(rules.id, id), eq(rules.nextDate, due)));
    const wait = (problem: string | null) =>
      commit(db, [db.insert(occurrences).values({ ruleId: id, dueDate: due, entityId: entity.id, status: 'waiting', problem }), advance]);
    try {
      if (!rule.autoPost) await wait(null);
      else {
        try {
          const { draft } = await draftEntry(scope, dated(rule.template as Template, due));
          const entryId = newId();
          await commit(db, [
            ...postDraft(scope, entryId, draft, []),
            db.insert(occurrences).values({ ruleId: id, dueDate: due, entityId: entity.id, status: 'created', entryId }),
            advance,
            audit(scope, 'entry.post', entryId, { after: { recurring_id: id } }),
          ]);
        } catch (error) {
          if (!(error instanceof ApiError) || error.code === 'already_handled') throw error;
          // For example an archived account or locked books: leave it to the user, with the reason.
          await wait(error.errors?.[0]?.message ?? error.message);
        }
      }
      rule = { ...rule, nextDate };
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'already_handled') throw error;
      // Another run got here first, or the date was handled under an earlier schedule.
      await advance;
      rule = await findRule(scope, id);
    }
  }
}

/** Hourly. Each entity's day starts in its own timezone. */
export async function runRecurring(db: Db): Promise<void> {
  const latest = new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10); // the date furthest ahead on Earth
  const candidates = await db.select({ id: rules.id, date: rules.nextDate, createdBy: rules.createdBy, entity: entities }).from(rules)
    .innerJoin(entities, eq(entities.id, rules.entityId))
    .where(and(isNotNull(rules.nextDate), lte(rules.nextDate, latest), isNull(rules.pausedAt), eq(entities.status, 'active'),
      // Books without a plan wait. What they missed is added once they have one.
      gt(seatsSql(), 0)))
    .orderBy(asc(rules.nextDate)).limit(5000);
  const due = candidates.filter((c) => c.date! <= todayIn(c.entity.timezone)).slice(0, MAX_RULES);
  const errors: unknown[] = [];
  for (const { id, createdBy, entity } of due) {
    // One broken rule must not hold up the others.
    await catchUp({ db, entity, userId: createdBy, role: 'bookkeeper', seats: 1, viewOnly: null, sees: 'all' }, id).catch((error) => errors.push(error));
  }
  if (errors.length) throw new AggregateError(errors, `${errors.length} recurring rule(s) failed: ${errors.join('; ')}`);
}

async function waitingAt({ db, entity }: Scope, id: string, dueDate: string) {
  const [row] = await db.select().from(occurrences)
    .where(and(eq(occurrences.entityId, entity.id), eq(occurrences.ruleId, id), eq(occurrences.dueDate, dueDate)));
  if (!row) throw notFound('Date');
  return row;
}

/** Records a waiting date, as planned or with the changes the user made. */
export async function confirmOccurrence(
  scope: Scope, id: string, dueDate: string, changed: { transaction?: TransactionInput; transfer?: TransferInput }, op: Operation,
) {
  const { db, entity } = scope;
  const entryId = await once(scope, op, async () => {
    const [rule, row] = await Promise.all([findRule(scope, id), waitingAt(scope, id, dueDate)]);
    if (row.status !== 'waiting') throw alreadyHandled();
    const receiptIds = (changed.transaction ?? changed.transfer)?.receipt_ids ?? [];
    const [{ draft }] = await Promise.all([
      draftEntry(scope, changed.transaction || changed.transfer ? changed : dated(rule.template as Template, dueDate)),
      checkReceipts(scope, receiptIds),
    ]);
    const entryId = newId();
    const statements: Statement[] = [
      ...postDraft(scope, entryId, draft, receiptIds),
      // Deleted and inserted instead of updated: if someone else was first, the insert fails and so does everything.
      db.delete(occurrences).where(and(eq(occurrences.ruleId, id), eq(occurrences.dueDate, dueDate), eq(occurrences.status, 'waiting'))),
      db.insert(occurrences).values({ ruleId: id, dueDate, entityId: entity.id, status: 'created', entryId }),
      audit(scope, 'entry.post', entryId, { after: { recurring_id: id } }),
    ];
    return { id: entryId, entityId: entity.id, statements };
  });
  return getTransaction(scope, entryId);
}

const alreadyHandled = () => new ApiError('already_handled', 'This date was already added or skipped');

export async function skipOccurrence(scope: Scope, id: string, dueDate: string): Promise<void> {
  const { db } = scope;
  const row = await waitingAt(scope, id, dueDate);
  if (row.status === 'skipped') return;
  const skipped = await db.update(occurrences).set({ status: 'skipped', problem: null })
    .where(and(eq(occurrences.ruleId, id), eq(occurrences.dueDate, dueDate), eq(occurrences.status, 'waiting'))).returning();
  if (!skipped.length) throw alreadyHandled();
  await audit(scope, 'recurring.skip', id, { after: { due_date: dueDate } });
}
