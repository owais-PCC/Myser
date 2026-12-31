import { and, asc, eq, inArray, sql, sum as sqlSum } from 'drizzle-orm';
import { audit, commit, once, type Operation, type Scope } from '../db/client.ts';
import { accounts, contacts, journalLines } from '../db/schema.ts';
import { notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';
import { CONTROL } from './accounts.ts';

export type ContactRow = typeof contacts.$inferSelect;
type Balance = { receivable: number; payable: number };

const toContact = (c: ContactRow, balance: Balance) => ({
  id: c.id,
  name: c.name,
  is_customer: c.isCustomer,
  is_vendor: c.isVendor,
  email: c.email,
  phone: c.phone,
  address: c.address,
  tax_number: c.taxNumber,
  payment_terms_days: c.paymentTermsDays,
  notes: c.notes,
  archived: c.archivedAt !== null,
  receivable_minor: balance.receivable,
  payable_minor: balance.payable,
  created_at: c.createdAt,
});

/** What each contact owes and is owed, from the ledger. */
async function balances({ db, entity }: Scope, contactId?: string): Promise<(id: string) => Balance> {
  const rows = await db.select({
    id: journalLines.contactId, key: accounts.systemKey, total: sqlSum(journalLines.amountMinor).mapWith(Number),
  }).from(journalLines).innerJoin(accounts, eq(accounts.id, journalLines.accountId))
    .where(and(
      eq(journalLines.entityId, entity.id), eq(accounts.entityId, entity.id), inArray(accounts.systemKey, [...CONTROL]),
      contactId ? eq(journalLines.contactId, contactId) : sql`${journalLines.contactId} IS NOT NULL`,
    ))
    .groupBy(journalLines.contactId, accounts.systemKey);
  const total = (id: string, key: string) => rows.find((r) => r.id === id && r.key === key)?.total ?? 0;
  const map = new Map<string, Balance>();
  for (const { id } of rows) map.set(id!, { receivable: total(id!, 'receivable'), payable: 0 - total(id!, 'payable') });
  return (id) => map.get(id) ?? { receivable: 0, payable: 0 };
}

export async function listContacts(scope: Scope) {
  const [rows, balance] = await Promise.all([
    scope.db.select().from(contacts).where(eq(contacts.entityId, scope.entity.id)).orderBy(asc(sql`${contacts.name} COLLATE NOCASE`), asc(contacts.id)),
    balances(scope),
  ]);
  return rows.map((c) => toContact(c, balance(c.id)));
}

export async function findContact({ db, entity }: Scope, id: string): Promise<ContactRow | undefined> {
  return (await db.select().from(contacts).where(and(eq(contacts.entityId, entity.id), eq(contacts.id, id))))[0];
}

export async function getContact(scope: Scope, id: string) {
  const [row, balance] = await Promise.all([findContact(scope, id), balances(scope, id)]);
  if (!row) throw notFound('Contact');
  return toContact(row, balance(id));
}

export type ContactInput = {
  name: string; is_customer?: boolean; is_vendor?: boolean; email?: string | null; phone?: string | null; address?: string | null;
  tax_number?: string | null; payment_terms_days?: number | null; notes?: string | null;
};

const columns = (input: Partial<ContactInput>) => ({
  isCustomer: input.is_customer, isVendor: input.is_vendor, email: input.email, phone: input.phone, address: input.address,
  taxNumber: input.tax_number, paymentTermsDays: input.payment_terms_days, notes: input.notes,
});

export async function createContact(scope: Scope, input: ContactInput, op: Operation) {
  const id = await once(scope, op, async () => {
    const [id, now] = [newId(), nowIso()];
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(contacts).values({ id, entityId: scope.entity.id, name: input.name, ...columns(input), createdAt: now, updatedAt: now }),
        audit(scope, 'contact.create', id, { after: input }),
      ],
    };
  });
  return getContact(scope, id);
}

export async function updateContact(scope: Scope, id: string, input: Partial<ContactInput> & { archived?: boolean }) {
  const row = await findContact(scope, id);
  if (!row) throw notFound('Contact');
  const now = nowIso();
  await commit(scope.db, [
    scope.db.update(contacts).set({
      name: input.name, ...columns(input), updatedAt: now,
      archivedAt: input.archived === undefined ? undefined : input.archived ? (row.archivedAt ?? now) : null,
    }).where(eq(contacts.id, id)),
    audit(scope, 'contact.update', id, { before: row, after: input }),
  ]);
  return getContact(scope, id);
}
