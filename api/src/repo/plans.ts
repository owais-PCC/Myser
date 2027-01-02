// Plans, the free month, payments for plans, and what super users see and change (ADR-042).
import { and, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import { commit, type Db, type Operation, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { GRACE_DAYS, PLANS, PLAN_IDS, TRIAL, TRIAL_DAYS, paidUntil, type Limits, type Period, type PlanCurrency, type PlanId } from '../ledger/plans.ts';
import type { CardMode } from '../lib/stripe.ts';
import { ApiError, fromDatabase, invalid, notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { withoutCard } from './cards.ts';

const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
/** More than anyone has. */
const UNLIMITED = 1_000_000;

// ---------------------------------------------------------------- what a plan allows

/** One of the limits of the plan in row `p` of user_plans. The values are our own constants, never input. */
const limitSql = (of: (limits: Limits) => string | number): SQL => sql`CASE
  WHEN p.super_user = 1 THEN ${sql.raw(String(UNLIMITED))}
  WHEN p.trial_ends_at > ${nowIso()} THEN CASE p.trial_plan ${sql.raw(PLAN_IDS.map((id) => `WHEN '${id}' THEN ${of(PLANS[id])}`).join(' '))} ELSE ${sql.raw(String(of(TRIAL)))} END
  WHEN p.paid_until > ${inDays(-GRACE_DAYS)} THEN CASE p.plan ${sql.raw(PLAN_IDS.map((id) => `WHEN '${id}' THEN ${of(PLANS[id])}`).join(' '))} END
  ELSE 0 END`;
const byKind = (what: keyof Limits, kind: string) => (l: Limits) => `CASE ${kind} WHEN 'business' THEN ${l[what].business} ELSE ${l[what].personal} END`;

/**
 * For a query that joins `entities`: how many people its owners' plans allow, or 0 if no plan covers it.
 * A plan covers the oldest books of each kind first. So nothing has to be chosen when a plan allows fewer.
 */
export const seatsSql = () => sql<number>`COALESCE((
  SELECT MAX(${limitSql(byKind('people', '"entities"."kind"'))}) FROM entity_members o JOIN user_plans p ON p.user_id = o.user_id
  WHERE o.entity_id = "entities"."id" AND o.role = 'owner' AND ${limitSql(byKind('books', '"entities"."kind"'))} > (
    SELECT COUNT(*) FROM entity_members m JOIN entities e ON e.id = m.entity_id
    WHERE m.user_id = o.user_id AND m.role = 'owner' AND e.status = 'active' AND e.kind = "entities"."kind"
      AND (e.created_at, e.id) < ("entities"."created_at", "entities"."id"))), 0)`;

/** For a query that also joins `entity_members`: how many people come before this one. Owners first, then by when they joined. */
export const placeSql = () => sql<number>`(SELECT COUNT(*) FROM entity_members m WHERE m.entity_id = "entity_members"."entity_id"
  AND (m.role <> 'owner', m.created_at, m.user_id) < ("entity_members"."role" <> 'owner', "entity_members"."created_at", "entity_members"."user_id"))`;

const statusSql = () => sql<'super' | 'paid' | 'trial' | 'late' | 'ended' | 'none'>`CASE
  WHEN p.super_user = 1 THEN 'super'
  WHEN p.paid_until > ${nowIso()} THEN 'paid'
  WHEN p.trial_ends_at > ${nowIso()} THEN 'trial'
  WHEN p.paid_until > ${inDays(-GRACE_DAYS)} THEN 'late'
  WHEN p.paid_until IS NOT NULL OR p.trial_ends_at IS NOT NULL THEN 'ended'
  ELSE 'none' END`;

type Row = { status: 'super' | 'paid' | 'trial' | 'late' | 'ended' | 'none'; plan: PlanId | null; paid_until: string | null; trial_ends_at: string | null; trial_plan: PlanId | null } & CardRow;
type CardRow = { card_status: 'active' | 'unpaid' | null; card_period: Period; card_currency: PlanCurrency; card_renews: number; card_next: string };
const cardSql = sql`c.status AS card_status, c.period AS card_period, c.currency AS card_currency, c.renews AS card_renews, c.next_at AS card_next`;

/** The plan as its owner sees it. `ends_at` is when adding stops, or stopped. */
function toPlan(r: Row) {
  const late = r.paid_until && new Date(Date.parse(r.paid_until) + GRACE_DAYS * DAY).toISOString();
  const ends = { super: null, none: null, paid: r.paid_until, trial: r.trial_ends_at, late, ended: late ?? r.trial_ends_at }[r.status];
  return {
    status: r.status, plan: r.status === 'super' || r.status === 'none' ? null : r.status === 'trial' ? r.trial_plan : r.plan, ends_at: ends,
    card: r.card_status && { status: r.card_status, period: r.card_period, currency: r.card_currency, renews: Boolean(r.card_renews), next_at: r.card_next },
  };
}

export async function planOf(db: Db, userId: string) {
  const row = await db.get<Row>(sql`SELECT ${statusSql()} AS status, p.plan, p.paid_until, p.trial_ends_at, p.trial_plan, ${cardSql}
    FROM (SELECT 1) LEFT JOIN user_plans p ON p.user_id = ${userId} LEFT JOIN card_plans c ON c.user_id = ${userId}`);
  return toPlan(row);
}

/** Refuses another set of books when the plan doesn't allow it. Someone without a plan yet starts their free month. */
export async function checkRoom(db: Db, userId: string, kind: 'personal' | 'business'): Promise<void> {
  const row = await db.get<{ room: number; started: number | null; books: number }>(sql`SELECT ${limitSql(byKind('books', `'${kind}'`))} AS room, (p.super_user = 1 OR p.trial_ends_at IS NOT NULL OR p.paid_until IS NOT NULL) AS started,
    (SELECT COUNT(*) FROM entity_members m JOIN entities e ON e.id = m.entity_id WHERE m.user_id = ${userId} AND m.role = 'owner' AND e.status = 'active' AND e.kind = ${kind}) AS books
    FROM (SELECT 1) LEFT JOIN user_plans p ON p.user_id = ${userId}`);
  const room = row.started ? row.room : TRIAL.books[kind];
  if (row.books < room) return;
  if (row.started && (await planOf(db, userId)).status === 'ended') throw new ApiError('plan_needed', 'Your plan has ended. Choose a plan to add another set of books.');
  throw new ApiError('plan_limit', room ? `Your plan has room for ${room} ${kind} set${room === 1 ? '' : 's'} of books` : `Your plan doesn’t include ${kind} books`);
}

export const startTrial = (db: Db, userId: string): Statement =>
  db.insert(t.userPlans).values({ userId, trialEndsAt: inDays(TRIAL_DAYS), updatedAt: nowIso() })
    .onConflictDoUpdate({ target: t.userPlans.userId, set: { trialEndsAt: inDays(TRIAL_DAYS) }, setWhere: sql`${t.userPlans.trialEndsAt} IS NULL AND ${t.userPlans.paidUntil} IS NULL` });

/** Starts the free month with a plan, or tries another one in the time that is left. Nothing is paid. */
export async function chooseTrial(db: Db, userId: string, plan: PlanId) {
  const now = await planOf(db, userId);
  if (now.status === 'super' || now.status === 'paid' || now.status === 'late') return now;
  if (now.status === 'ended') throw new ApiError('plan_needed', 'Your free month is over');
  const rows = await db.all<{ kind: 'personal' | 'business'; books: number }>(sql`SELECT e.kind, COUNT(*) AS books FROM entity_members m JOIN entities e ON e.id = m.entity_id
    WHERE m.user_id = ${userId} AND m.role = 'owner' AND e.status = 'active' GROUP BY e.kind`);
  const over = rows.find((r) => r.books > PLANS[plan].books[r.kind]);
  if (over) throw new ApiError('plan_limit', `You have ${over.books} ${over.kind} set${over.books === 1 ? '' : 's'} of books, and ${PLANS[plan].name} has room for ${PLANS[plan].books[over.kind] || 'none'}`);
  await db.insert(t.userPlans).values({ userId, trialPlan: plan, trialEndsAt: inDays(TRIAL_DAYS), updatedAt: nowIso() })
    .onConflictDoUpdate({ target: t.userPlans.userId, set: { trialPlan: plan, trialEndsAt: sql`COALESCE(${t.userPlans.trialEndsAt}, ${inDays(TRIAL_DAYS)})`, updatedAt: nowIso() } });
  return planOf(db, userId);
}

/** Part of deleting a login. Payments stay, without a name. */
export async function forgetPlan(db: Db, userId: string): Promise<Statement[]> {
  const supers = await db.select({ userId: t.userPlans.userId }).from(t.userPlans).where(eq(t.userPlans.superUser, true)).limit(2);
  if (supers.length === 1 && supers[0]!.userId === userId) throw lastSuper();
  return [
    db.update(t.planPayments).set({ status: 'withdrawn', handledAt: nowIso() }).where(and(eq(t.planPayments.userId, userId), eq(t.planPayments.status, 'waiting'))),
    db.delete(t.userPlans).where(eq(t.userPlans.userId, userId)),
    db.delete(t.cardPlans).where(eq(t.cardPlans.userId, userId)),
  ];
}

const lastSuper = () => new ApiError('sole_owner', 'There must be at least one super user. Make someone else one first.');

// ---------------------------------------------------------------- paying

const paymentColumns = {
  id: t.planPayments.id,
  plan: t.planPayments.plan,
  period: t.planPayments.period,
  amount_minor: t.planPayments.amountMinor,
  currency: t.planPayments.currency,
  method: t.planPayments.method,
  reference: t.planPayments.reference,
  status: t.planPayments.status,
  paid_until: t.planPayments.paidUntil,
  created_at: t.planPayments.createdAt,
  handled_at: t.planPayments.handledAt,
};
const methodColumns = { id: t.payMethods.id, name: t.payMethods.name, details: t.payMethods.details, currency: t.payMethods.currency };

const paymentsOf = (db: Db, userId: string) =>
  db.select(paymentColumns).from(t.planPayments).where(eq(t.planPayments.userId, userId)).orderBy(desc(t.planPayments.createdAt), desc(t.planPayments.id)).limit(50);
export const listMethods = (db: Db) => db.select(methodColumns).from(t.payMethods).orderBy(t.payMethods.createdAt);

export async function planPage(db: Db, userId: string, cards: CardMode) {
  const [plan, methods, payments] = await Promise.all([planOf(db, userId), listMethods(db), paymentsOf(db, userId)]);
  return { ...plan, methods, payments, card_payments: cards };
}

export type PaymentInput = { plan: PlanId; period: Period; currency: PlanCurrency; method_id?: string | null; reference?: string | null };

/** Someone says that they paid, or asks for a plan while there is no way to pay yet. A super user confirms it. */
export async function askForPlan(db: Db, userId: string, input: PaymentInput, op: Operation) {
  const key = `${op.key} ${op.hash}`;
  const same = async () => (await db.select(paymentColumns).from(t.planPayments).where(and(eq(t.planPayments.userId, userId), eq(t.planPayments.requestKey, key))))[0];
  const before = await same();
  if (before) return before;
  await withoutCard(db, userId);
  const method = input.method_id ? (await listMethods(db)).find((m) => m.id === input.method_id) : undefined;
  if (input.method_id && (!method || method.currency !== input.currency)) throw invalid('method_id', 'Choose one of the ways to pay');
  if (method && !input.reference) throw invalid('reference', 'Enter the transaction number, so that we can find your payment');
  try {
    const [made] = await db.insert(t.planPayments).values({
      id: newId(), userId, plan: input.plan, period: input.period, currency: input.currency, amountMinor: PLANS[input.plan].price[input.currency][input.period],
      method: method?.name ?? null, reference: input.reference || null, requestKey: key, createdAt: nowIso(),
    }).returning(paymentColumns);
    return made!;
  } catch (error) {
    const parallel = await same();
    if (parallel) return parallel;
    throw fromDatabase(error);
  }
}

export async function withdrawPayment(db: Db, userId: string, id: string): Promise<void> {
  const done = await db.update(t.planPayments).set({ status: 'withdrawn', handledAt: nowIso() })
    .where(and(eq(t.planPayments.id, id), eq(t.planPayments.userId, userId), eq(t.planPayments.status, 'waiting'))).returning({ id: t.planPayments.id });
  if (!done.length) throw notFound('Payment');
}

// ---------------------------------------------------------------- super users

export async function requireSuper(db: Db, userId: string): Promise<void> {
  if ((await planOf(db, userId)).status !== 'super') throw new ApiError('forbidden', 'Only a super user can open this');
}

const log = (db: Db, adminId: string, userId: string | null, action: string, details: unknown): Statement =>
  db.insert(t.adminLog).values({ id: newId(), adminId, userId, action, details, createdAt: nowIso() });

export const STATUSES = ['super', 'paid', 'trial', 'late', 'ended', 'none'] as const;
const PAGE = 50;

/** Numbers about a login, never what is in its books. */
const userSql = (where: SQL, page: SQL) => sql`SELECT u.id, u.name, u.email, u.created_at AS joined, ${statusSql()} AS status, p.plan, p.paid_until, p.trial_ends_at, p.trial_plan, ${cardSql},
    (SELECT MAX(s.updated_at) FROM auth_session s WHERE s.user_id = u.id) AS seen,
    (SELECT COUNT(*) FROM entity_members m JOIN entities e ON e.id = m.entity_id WHERE m.user_id = u.id AND m.role = 'owner' AND e.status = 'active' AND e.kind = 'personal') AS personal,
    (SELECT COUNT(*) FROM entity_members m JOIN entities e ON e.id = m.entity_id WHERE m.user_id = u.id AND m.role = 'owner' AND e.status = 'active' AND e.kind = 'business') AS business
  FROM auth_user u LEFT JOIN user_plans p ON p.user_id = u.id LEFT JOIN card_plans c ON c.user_id = u.id WHERE ${where} ORDER BY u.created_at DESC, u.id ${page}`;
type UserRow = Row & { id: string; name: string; email: string; joined: number; seen: number | null; personal: number; business: number };
const toUser = (r: UserRow) => ({
  id: r.id, name: r.name, email: r.email, ...toPlan(r), plan: r.plan, paid_until: r.paid_until, trial_ends_at: r.trial_ends_at, trial_plan: r.trial_plan,
  personal_books: r.personal, business_books: r.business, joined_at: new Date(r.joined).toISOString(), seen_at: r.seen ? new Date(r.seen).toISOString() : null,
});

export async function listUsers(db: Db, { q, status, cursor }: { q?: string; status?: (typeof STATUSES)[number]; cursor: number }) {
  const where = sql`${q ? sql`instr(lower(u.name || ' ' || u.email), ${q.toLowerCase()}) > 0` : sql`1`} AND ${status ? sql`${statusSql()} = ${status}` : sql`1`}`;
  const rows = await db.all<UserRow>(userSql(where, sql`LIMIT ${PAGE + 1} OFFSET ${cursor}`));
  return { data: rows.slice(0, PAGE).map(toUser), next_cursor: rows.length > PAGE ? String(cursor + PAGE) : null };
}

export async function getUser(db: Db, id: string) {
  const [[row], payments, changes] = await Promise.all([
    db.all<UserRow>(userSql(sql`u.id = ${id}`, sql``)),
    paymentsOf(db, id),
    db.select({ action: t.adminLog.action, details: t.adminLog.details, by: t.authUser.name, at: t.adminLog.createdAt }).from(t.adminLog)
      .leftJoin(t.authUser, eq(t.authUser.id, t.adminLog.adminId)).where(eq(t.adminLog.userId, id)).orderBy(desc(t.adminLog.createdAt), desc(t.adminLog.id)).limit(50),
  ]);
  if (!row) throw notFound('User');
  return { ...toUser(row), payments, changes };
}

export type UserChange = { super_user?: boolean; plan?: PlanId; paid_until?: string | null; trial_ends_at?: string };

export async function changeUser(db: Db, adminId: string, id: string, change: UserChange) {
  const user = await getUser(db, id);
  if (change.plan || change.paid_until !== undefined) await withoutCard(db, id);
  if (change.paid_until && !(change.plan ?? user.plan)) throw invalid('plan', 'Choose a plan');
  const iso = (x: string | null | undefined) => (x ? new Date(x).toISOString() : x);
  const set = { superUser: change.super_user, plan: change.plan, paidUntil: iso(change.paid_until), trialEndsAt: iso(change.trial_ends_at), updatedAt: nowIso() };
  // Checked in the write itself, so that two super users can't remove each other at the same moment.
  const keepsOne = change.super_user === false ? sql`${t.userPlans.superUser} = 0 OR (SELECT COUNT(*) FROM user_plans WHERE super_user = 1) > 1` : undefined;
  const [changed] = await db.insert(t.userPlans).values({ userId: id, ...set })
    .onConflictDoUpdate({ target: t.userPlans.userId, set, setWhere: keepsOne }).returning({ id: t.userPlans.userId });
  if (!changed) throw lastSuper();
  await log(db, adminId, id, 'user.change', change);
  return getUser(db, id);
}

const withUser = { ...paymentColumns, user_id: t.planPayments.userId, name: t.authUser.name, email: t.authUser.email };
const selectPayments = (db: Db) => db.select(withUser).from(t.planPayments).leftJoin(t.authUser, eq(t.authUser.id, t.planPayments.userId));

export async function listPayments(db: Db, { status, cursor }: { status?: (typeof t.planPayments.$inferSelect)['status']; cursor: number }) {
  const rows = await selectPayments(db).where(status && eq(t.planPayments.status, status)).orderBy(desc(t.planPayments.createdAt), desc(t.planPayments.id)).limit(PAGE + 1).offset(cursor);
  return { data: rows.slice(0, PAGE), next_cursor: rows.length > PAGE ? String(cursor + PAGE) : null };
}

/** Confirms, declines or refunds a payment. Only confirming changes the plan; after a refund the super user sets its end. */
export async function decide(db: Db, adminId: string, id: string, decision: 'received' | 'declined' | 'refunded') {
  const [payment] = await db.select().from(t.planPayments).where(eq(t.planPayments.id, id));
  if (!payment) throw notFound('Payment');
  const from = decision === 'refunded' ? 'received' : 'waiting';
  const now = nowIso();
  const statements: Statement[] = [];
  let until: string | undefined;
  if (decision === 'received') {
    const [current] = await db.select().from(t.userPlans).where(eq(t.userPlans.userId, payment.userId));
    until = paidUntil(Date.now(), current ?? { plan: null, paidUntil: null, trialEndsAt: null }, payment.plan, payment.period);
    // Does nothing if someone else confirmed it first, and runs together with the change of the payment below.
    statements.push(db.insert(t.userPlans).select(
      db.select({
        userId: t.planPayments.userId, superUser: sql<boolean>`0`.as('super_user'), trialEndsAt: sql<string | null>`NULL`.as('trial_ends_at'),
        trialPlan: sql<PlanId | null>`NULL`.as('trial_plan'),
        plan: t.planPayments.plan, paidUntil: sql<string>`${until}`.as('paid_until'), updatedAt: sql<string>`${now}`.as('updated_at'),
      }).from(t.planPayments).where(and(eq(t.planPayments.id, id), eq(t.planPayments.status, 'waiting'))),
    ).onConflictDoUpdate({ target: t.userPlans.userId, set: { plan: payment.plan, paidUntil: until, updatedAt: now } }));
  }
  const change = db.update(t.planPayments).set({ status: decision, handledBy: adminId, handledAt: now, ...(until && { paidUntil: until }) })
    .where(and(eq(t.planPayments.id, id), eq(t.planPayments.status, from))).returning({ id: t.planPayments.id });
  const results = await db.batch([...statements, change] as unknown as [typeof change]);
  if (!(results.at(-1) as unknown[]).length) throw new ApiError('already_handled', 'This payment was already handled. Reload to see it.');
  await log(db, adminId, payment.userId, `payment.${decision}`, { id, plan: payment.plan, period: payment.period, amount_minor: payment.amountMinor, currency: payment.currency });
  return (await selectPayments(db).where(eq(t.planPayments.id, id)))[0]!;
}

export async function overview(db: Db) {
  const month = `${nowIso().slice(0, 7)}-01`;
  const [users, [waiting], money, methods] = await Promise.all([
    db.all<{ status: Row['status']; n: number }>(sql`SELECT ${statusSql()} AS status, COUNT(*) AS n FROM auth_user u LEFT JOIN user_plans p ON p.user_id = u.id GROUP BY 1`),
    db.select({ n: count() }).from(t.planPayments).where(eq(t.planPayments.status, 'waiting')),
    db.select({ currency: t.planPayments.currency, total: sql<number>`SUM(${t.planPayments.amountMinor})`, month: sql<number>`SUM(CASE WHEN ${t.planPayments.handledAt} >= ${month} THEN ${t.planPayments.amountMinor} ELSE 0 END)` })
      .from(t.planPayments).where(eq(t.planPayments.status, 'received')).groupBy(t.planPayments.currency),
    listMethods(db),
  ]);
  return {
    users: Object.fromEntries(STATUSES.map((s) => [s, users.find((u) => u.status === s)?.n ?? 0])),
    waiting_payments: waiting!.n,
    received: money.map((m) => ({ currency: m.currency, total_minor: m.total, this_month_minor: m.month })),
    methods,
  };
}

export type MethodInput = { name: string; details: string; currency: PlanCurrency };

export async function saveMethod(db: Db, adminId: string, input: MethodInput, id?: string) {
  const [saved] = id
    ? await db.update(t.payMethods).set(input).where(eq(t.payMethods.id, id)).returning(methodColumns)
    : await db.insert(t.payMethods).values({ id: newId(), ...input, createdAt: nowIso() }).returning(methodColumns);
  if (!saved) throw notFound('Way to pay');
  await log(db, adminId, null, 'method.save', saved);
  return saved;
}

export async function removeMethod(db: Db, adminId: string, id: string): Promise<void> {
  const [gone] = await db.delete(t.payMethods).where(eq(t.payMethods.id, id)).returning(methodColumns);
  if (!gone) throw notFound('Way to pay');
  await commit(db, [log(db, adminId, null, 'method.remove', gone)]);
}
