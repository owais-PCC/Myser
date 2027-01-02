import { and, count, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { audit, commit, insertMany, once, type Db, type Entity, type Operation, type Role, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import type { Env } from '../env.ts';
import { BUSINESS_CATEGORIES, STARTER_CATEGORIES } from '../ledger/starter.ts';
import { ApiError, invalid, notFound } from '../lib/errors.ts';
import { canMail, sendMail } from '../lib/mail.ts';
import { newId, nowIso, sha256 } from '../lib/util.ts';
import { forgetCard } from './cards.ts';
import { checkRoom, forgetPlan, placeSql, seatsSql, startTrial } from './plans.ts';

const INVITE_DAYS = 7;
const MAX_INVITE_MAILS = 15;

type ViewOnly = Scope['viewOnly'];
type Sees = Scope['sees'];

const toEntity = (e: Entity, role: Role, viewOnly: ViewOnly, sees: Sees) => ({
  id: e.id,
  kind: e.kind,
  name: e.name,
  country: e.country,
  base_currency: e.baseCurrency,
  timezone: e.timezone,
  fiscal_year_start_month: e.fiscalYearStartMonth,
  tax_registered: e.taxRegistered,
  tax_number: e.taxNumber,
  invoice_details: e.invoiceDetails,
  locked_through: e.lockedThrough,
  role,
  view_only: viewOnly,
  sees,
  created_at: e.createdAt,
});

const withRights = () => ({ entity: t.entities, role: t.entityMembers.role, sees: t.entityMembers.sees, seats: seatsSql(), place: placeSql() });
const viewOnly = (r: { seats: number; place: number }): ViewOnly => (r.seats === 0 ? 'plan' : r.place >= r.seats ? 'people' : null);

/** The books this user may open; undefined covers both "no such entity" and "not a member". */
export async function openEntity(db: Db, userId: string, entityId: string): Promise<Scope | undefined> {
  const [row] = await db.select(withRights()).from(t.entities)
    .innerJoin(t.entityMembers, eq(t.entityMembers.entityId, t.entities.id))
    .where(and(eq(t.entities.id, entityId), eq(t.entityMembers.userId, userId), eq(t.entities.status, 'active')));
  return row && { db, userId, entity: row.entity, role: row.role, seats: row.seats, viewOnly: viewOnly(row), sees: row.sees };
}

export async function getEntity(db: Db, userId: string, entityId: string) {
  const scope = await openEntity(db, userId, entityId);
  if (!scope) throw notFound('Entity');
  return toEntity(scope.entity, scope.role, scope.viewOnly, scope.sees);
}

export async function listEntities(db: Db, userId: string) {
  const rows = await db.select(withRights()).from(t.entityMembers)
    .innerJoin(t.entities, eq(t.entityMembers.entityId, t.entities.id))
    .where(and(eq(t.entityMembers.userId, userId), eq(t.entities.status, 'active')))
    .orderBy(t.entities.createdAt, t.entities.id);
  return rows.map((r) => toEntity(r.entity, r.role, viewOnly(r), r.sees));
}

export type EntityCreate = {
  kind: 'personal' | 'business'; name: string; country: string; base_currency: string; timezone: string;
  fiscal_year_start_month: number; starter_categories: boolean;
};

export async function createEntity(db: Db, userId: string, input: EntityCreate, op: Operation) {
  const id = await once({ db, userId }, op, async () => {
    await checkRoom(db, userId, input.kind);
    const id = newId();
    const now = nowIso();
    const common = { entityId: id, currency: input.base_currency, createdAt: now, updatedAt: now };
    const accounts: (typeof t.accounts.$inferInsert)[] = [
      { ...common, id: newId(), type: 'asset', subtype: 'cash', name: 'Cash' },
      { ...common, id: newId(), type: 'equity', subtype: 'other', systemKey: 'opening_balances', name: 'Opening balances' },
      { ...common, id: newId(), type: 'equity', subtype: 'other', systemKey: 'balance_adjustments', name: 'Balance adjustments' },
      ...(input.starter_categories
        ? (input.kind === 'business' ? BUSINESS_CATEGORIES : STARTER_CATEGORIES).map((c, i) => ({ ...common, ...c, id: newId(), subtype: 'category', sortOrder: i }))
        : []),
    ];
    return {
      id,
      entityId: id,
      statements: [
        db.insert(t.entities).values({
          id, kind: input.kind, name: input.name, country: input.country, baseCurrency: input.base_currency,
          timezone: input.timezone, fiscalYearStartMonth: input.fiscal_year_start_month, createdAt: now, updatedAt: now,
        }),
        db.insert(t.entityMembers).values({ entityId: id, userId, role: 'owner', createdAt: now, updatedAt: now }),
        ...insertMany(db, t.accounts, accounts),
        startTrial(db, userId),
        audit({ db, userId, entity: { id } }, 'entity.create', id, { after: input }),
      ],
    };
  });
  return getEntity(db, userId, id);
}

export type EntityUpdate = {
  name?: string; base_currency?: string; timezone?: string; fiscal_year_start_month?: number;
  tax_registered?: boolean; tax_number?: string | null; invoice_details?: string | null; locked_through?: string | null;
};

export async function updateEntity(scope: Scope, input: EntityUpdate) {
  const { db, entity, userId, role } = scope;
  const currency = input.base_currency !== entity.baseCurrency ? input.base_currency : undefined;
  const unused = sql`NOT EXISTS (SELECT 1 FROM ${t.journalEntries} WHERE ${t.journalEntries.entityId} = ${entity.id})
    AND NOT EXISTS (SELECT 1 FROM ${t.documents} WHERE ${t.documents.entityId} = ${entity.id})`;
  const set = {
    name: input.name,
    baseCurrency: currency,
    timezone: input.timezone,
    fiscalYearStartMonth: input.fiscal_year_start_month,
    taxRegistered: input.tax_registered,
    taxNumber: input.tax_number,
    invoiceDetails: input.invoice_details,
    lockedThrough: input.locked_through,
    updatedAt: nowIso(),
  };
  if (currency) {
    const [posted] = await db.select({ id: t.journalEntries.id }).from(t.journalEntries)
      .where(eq(t.journalEntries.entityId, entity.id)).limit(1);
    const [written] = await db.select({ id: t.documents.id }).from(t.documents).where(eq(t.documents.entityId, entity.id)).limit(1);
    if (posted || written) throw new ApiError('currency_fixed', 'The currency cannot change once something has been recorded');
  }
  const statements: Statement[] = [
    db.update(t.entities).set(set).where(and(eq(t.entities.id, entity.id), currency ? unused : undefined)),
    audit(scope, 'entity.update', entity.id, { before: toEntity(entity, role, null, 'all'), after: input }),
  ];
  if (currency) {
    statements.push(db.update(t.accounts).set({ currency })
      .where(and(eq(t.accounts.entityId, entity.id), eq(t.accounts.currency, entity.baseCurrency), unused)));
  }
  await commit(db, statements);
  return getEntity(db, userId, entity.id);
}

// ---------------------------------------------------------------- members

const memberColumns = {
  user_id: t.entityMembers.userId,
  name: t.authUser.name,
  email: t.authUser.email,
  role: t.entityMembers.role,
  sees: t.entityMembers.sees,
  created_at: t.entityMembers.createdAt,
};

const selectMembers = ({ db, entity }: Scope, userId?: string) =>
  db.select(memberColumns).from(t.entityMembers)
    .innerJoin(t.authUser, eq(t.authUser.id, t.entityMembers.userId))
    .where(and(eq(t.entityMembers.entityId, entity.id), userId ? eq(t.entityMembers.userId, userId) : undefined))
    .orderBy(t.entityMembers.createdAt);

export const listMembers = (scope: Scope) => selectMembers(scope);

async function getMember(scope: Scope, userId: string) {
  const [member] = await selectMembers(scope, userId);
  if (!member) throw notFound('Member');
  return member;
}

const isMember = (scope: Scope, userId: string) =>
  and(eq(t.entityMembers.entityId, scope.entity.id), eq(t.entityMembers.userId, userId));

/** Part of the write itself, so two owners leaving at once cannot both succeed. */
const notLastOwner = (scope: Scope) =>
  sql`(${t.entityMembers.role} <> 'owner' OR (SELECT COUNT(*) FROM entity_members m WHERE m.entity_id = ${scope.entity.id} AND m.role = 'owner') > 1)`;

const soleOwner = () => new ApiError('sole_owner', 'There must be at least one owner. Make someone else an owner first.');

const ONLY_EDITORS = 'Only an editor can be limited to their own entries';

export async function updateMember(scope: Scope, userId: string, change: { role?: Role; sees?: Sees }) {
  const member = await getMember(scope, userId);
  const role = change.role ?? member.role;
  const sees = change.sees ?? (role === 'bookkeeper' ? member.sees : 'all');
  if (sees === 'own' && role !== 'bookkeeper') throw invalid('sees', ONLY_EDITORS);
  if ((member.role === 'owner' || role === 'owner') && scope.role !== 'owner') {
    throw new ApiError('forbidden', 'Only an owner can grant or remove the owner role');
  }
  if (member.role === role && member.sees === sees) return member;
  const changed = await scope.db.update(t.entityMembers).set({ role, sees, updatedAt: nowIso() })
    .where(and(isMember(scope, userId), notLastOwner(scope))).returning();
  if (!changed.length) throw soleOwner();
  await audit(scope, 'member.update', userId, { before: { role: member.role, sees: member.sees }, after: { role, sees } });
  return { ...member, role, sees };
}

export async function removeMember(scope: Scope, userId: string): Promise<void> {
  if (userId !== scope.userId && scope.role !== 'owner' && scope.role !== 'admin') {
    throw new ApiError('forbidden', 'Your role does not allow this');
  }
  const member = await getMember(scope, userId);
  if (member.role === 'owner' && scope.role !== 'owner') throw new ApiError('forbidden', 'Only an owner can remove an owner');
  const removed = await scope.db.delete(t.entityMembers).where(and(isMember(scope, userId), notLastOwner(scope))).returning();
  if (!removed.length) throw soleOwner();
  await audit(scope, 'member.remove', userId, { before: { role: member.role } });
}

// ---------------------------------------------------------------- invites

const inviteColumns = {
  id: t.entityInvites.id,
  email: t.entityInvites.email,
  role: t.entityInvites.role,
  sees: t.entityInvites.sees,
  expires_at: t.entityInvites.expiresAt,
  created_at: t.entityInvites.createdAt,
};

/** Not used yet, and whoever made it may still invite. Otherwise a removed admin could come back with a link made earlier. */
const isOpen = () => and(
  isNull(t.entityInvites.acceptedAt),
  sql`EXISTS (SELECT 1 FROM entity_members m WHERE m.entity_id = ${t.entityInvites.entityId} AND m.user_id = ${t.entityInvites.invitedBy} AND m.role IN ('owner', 'admin'))`,
);

export const listInvites = ({ db, entity }: Scope) =>
  db.select(inviteColumns).from(t.entityInvites)
    .where(and(eq(t.entityInvites.entityId, entity.id), isOpen(), gt(t.entityInvites.expiresAt, nowIso())))
    .orderBy(t.entityInvites.createdAt);

export async function createInvite(scope: Scope, input: { email: string; role: 'admin' | 'bookkeeper' | 'viewer'; sees: Sees }, env: Env) {
  if (input.sees === 'own' && input.role !== 'bookkeeper') throw invalid('sees', ONLY_EDITORS);
  const email = input.email.toLowerCase();
  const members = await listMembers(scope);
  if (members.some((m) => m.email.toLowerCase() === email)) throw new ApiError('already_member', `${email} is already a member`);
  const invited = (await listInvites(scope)).filter((i) => i.email !== email).length;
  if (members.length + invited >= scope.seats) throw new ApiError('plan_limit', `Your plan has room for ${scope.seats} people in one set of books, invites included`);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const now = new Date();
  const invite = {
    id: newId(),
    email,
    role: input.role,
    sees: input.sees,
    expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString(),
    createdAt: now.toISOString(),
  };
  await commit(scope.db, [
    // Only the newest link for an address works.
    scope.db.delete(t.entityInvites)
      .where(and(eq(t.entityInvites.entityId, scope.entity.id), eq(t.entityInvites.email, email), isNull(t.entityInvites.acceptedAt))),
    scope.db.insert(t.entityInvites).values({ ...invite, entityId: scope.entity.id, tokenHash: await sha256(token), invitedBy: scope.userId }),
    audit(scope, 'invite.create', invite.id, { after: { email: invite.email, role: invite.role, sees: invite.sees } }),
  ]);
  // In the fragment, so the token never reaches a server log.
  const url = `${env.WEB_ORIGIN}/invite#${token}`;
  return {
    invite: { id: invite.id, email: invite.email, role: invite.role, sees: invite.sees, expires_at: invite.expiresAt, created_at: invite.createdAt },
    url,
    emailed: await mailInvite(scope, env, invite, url),
  };
}

/** Whether the email is on its way. If not, the person inviting sends the link themselves. */
async function mailInvite({ db, entity, userId }: Scope, env: Env, invite: { id: string; email: string; sees: Sees }, url: string): Promise<boolean> {
  if (!canMail(env)) return false;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [[me], [today]] = await Promise.all([
    db.select({ name: t.authUser.name }).from(t.authUser).where(eq(t.authUser.id, userId)),
    db.select({ invites: count() }).from(t.auditLog).where(and(eq(t.auditLog.userId, userId), eq(t.auditLog.action, 'invite.create'), gt(t.auditLog.createdAt, since))),
  ]);
  // Nobody invites this many people in a day, except to send strangers email in our name.
  if (!me || today!.invites > MAX_INVITE_MAILS) return false;
  return sendMail(env, db, {
    key: `invite-${invite.id}`, to: invite.email, askedBy: userId, subject: `${me.name} invited you to ${entity.name} on Myserly`,
    lines: [
      `${me.name} shares the books “${entity.name}” with you on Myserly, an app for keeping track of money.`,
      invite.sees === 'own' ? 'You can add expenses and see the ones you added.' : 'You can see these books together.',
    ],
    button: { text: 'Join', url },
    after: `The link works once, for ${INVITE_DAYS} days, when you sign in as ${invite.email}. If you don’t know ${me.name}, ignore this email.`,
  });
}

export async function revokeInvite(scope: Scope, inviteId: string): Promise<void> {
  const removed = await scope.db.delete(t.entityInvites)
    .where(and(eq(t.entityInvites.entityId, scope.entity.id), eq(t.entityInvites.id, inviteId), isNull(t.entityInvites.acceptedAt)))
    .returning({ email: t.entityInvites.email });
  if (!removed.length) throw notFound('Invite');
  await audit(scope, 'invite.revoke', inviteId, { before: removed[0] });
}

type Guest = { id: string; email: string; emailVerified: boolean };

/** The invite behind a link, if this user may accept it. */
async function findInvite(db: Db, user: Guest, token: string) {
  const [invite] = await db.select().from(t.entityInvites)
    .where(and(eq(t.entityInvites.tokenHash, await sha256(token)), isOpen()));
  if (!invite) throw notFound('Invite');
  if (invite.expiresAt <= nowIso()) throw new ApiError('invite_expired', 'This invite has expired. Ask for a new one.');
  if (!user.emailVerified || user.email.toLowerCase() !== invite.email) {
    throw new ApiError('email_mismatch', 'This invite is for a different email address');
  }
  if (await openEntity(db, user.id, invite.entityId)) throw new ApiError('already_member', 'You are already a member');
  return invite;
}

/** What the user is about to join. */
export async function previewInvite(db: Db, user: Guest, token: string) {
  const invite = await findInvite(db, user, token);
  const [found] = await db.select({ entity_name: t.entities.name, invited_by: t.authUser.name }).from(t.entities)
    .innerJoin(t.authUser, eq(t.authUser.id, invite.invitedBy))
    .where(and(eq(t.entities.id, invite.entityId), eq(t.entities.status, 'active')));
  if (!found) throw notFound('Invite');
  return { ...found, role: invite.role, sees: invite.sees, expires_at: invite.expiresAt };
}

export async function acceptInvite(db: Db, user: Guest, token: string) {
  const invite = await findInvite(db, user, token);
  const [room] = await db.select({ seats: seatsSql(), people: sql<number>`(SELECT COUNT(*) FROM entity_members m WHERE m.entity_id = "entities"."id")` })
    .from(t.entities).innerJoin(t.authUser, eq(t.authUser.id, user.id)).where(eq(t.entities.id, invite.entityId));
  if (!room || room.people >= room.seats) throw new ApiError('plan_limit', 'The plan of these books has no room for another person. Ask the person who invited you.');
  const now = nowIso();
  await commit(db, [
    // Copies the role from the invite only if it is still open, in case it was revoked meanwhile.
    db.insert(t.entityMembers).select(
      db.select({
        entityId: t.entityInvites.entityId, userId: sql<string>`${user.id}`.as('user_id'), role: t.entityInvites.role, sees: t.entityInvites.sees,
        createdAt: sql<string>`${now}`.as('created_at'), updatedAt: sql<string>`${now}`.as('updated_at'),
      }).from(t.entityInvites).where(and(eq(t.entityInvites.id, invite.id), isOpen())),
    ),
    db.update(t.entityInvites).set({ acceptedAt: now }).where(eq(t.entityInvites.id, invite.id)),
    audit({ db, userId: user.id, entity: { id: invite.entityId } }, 'invite.accept', invite.id),
  ]);
  return getEntity(db, user.id, invite.entityId);
}

// ---------------------------------------------------------------- deletion

const markForPurge = (db: Db, entityId: string): Statement =>
  db.update(t.entities).set({ status: 'purging' }).where(eq(t.entities.id, entityId));

/** Hides the entity at once. `purge` then removes the data. */
export const deleteEntity = (scope: Scope) => commit(scope.db, [markForPurge(scope.db, scope.entity.id)]);

/** Deletes the login and returns the entities that now need purging. */
export async function deleteUser(env: Env, db: Db, userId: string): Promise<string[]> {
  const others = sql<number>`(SELECT COUNT(*) FROM entity_members m WHERE m.entity_id = ${t.entities.id} AND m.user_id <> ${userId})`;
  const otherOwners = sql<number>`(SELECT COUNT(*) FROM entity_members m WHERE m.entity_id = ${t.entities.id} AND m.user_id <> ${userId} AND m.role = 'owner')`;
  const mine = await db.select({ id: t.entities.id, name: t.entities.name, role: t.entityMembers.role, others, otherOwners })
    .from(t.entityMembers).innerJoin(t.entities, eq(t.entities.id, t.entityMembers.entityId))
    .where(and(eq(t.entityMembers.userId, userId), ne(t.entities.status, 'purging')));
  const stuck = mine.find((e) => e.others > 0 && e.role === 'owner' && e.otherOwners === 0);
  if (stuck) throw new ApiError('sole_owner', `Make someone else an owner of ${stuck.name}, or delete it, first`);
  const alone = mine.filter((e) => e.others === 0).map((e) => e.id);
  const forget = await forgetPlan(db, userId);
  await forgetCard(env, db, userId);
  await commit(db, [
    ...forget,
    ...alone.map((id) => markForPurge(db, id)),
    db.delete(t.entityMembers).where(eq(t.entityMembers.userId, userId)),
    db.delete(t.authSession).where(eq(t.authSession.userId, userId)),
    db.delete(t.authAccount).where(eq(t.authAccount.userId, userId)),
    db.delete(t.authUser).where(eq(t.authUser.id, userId)),
  ]);
  return alone;
}

/** Permanently removes an entity already marked for deletion. Safe to repeat. */
export async function purge(env: Pick<Env, 'FILES'>, db: Db, entityId: string): Promise<void> {
  for (;;) {
    const { objects } = await env.FILES.list({ prefix: `${entityId}/` });
    if (!objects.length) break;
    await env.FILES.delete(objects.map((o) => o.key));
  }
  const tables = [
    t.bankChecks, t.bankLines, t.bankImports,
    t.allocations, t.documentLines, t.documents, t.estimateLines, t.estimates, t.recurringOccurrences, t.recurringRules, t.attachments, t.entryItems, t.journalLines, t.journalEntries, t.files, t.budgets, t.accounts, t.contacts,
    t.taxRates, t.entityInvites, t.entityMembers, t.operations, t.auditLog,
  ];
  await commit(db, [
    ...tables.map((table): Statement => db.delete(table).where(eq(table.entityId, entityId))),
    db.delete(t.entities).where(and(eq(t.entities.id, entityId), eq(t.entities.status, 'purging'))),
  ]);
}

export async function listPurging(db: Db): Promise<string[]> {
  const rows = await db.select({ id: t.entities.id }).from(t.entities).where(eq(t.entities.status, 'purging')).limit(20);
  return rows.map((r) => r.id);
}
