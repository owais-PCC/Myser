import { and, asc, eq, inArray, isNull, lte, sum as sqlSum } from 'drizzle-orm';
import { audit, commit, MAX_IDS, once, type Operation, type Scope } from '../db/client.ts';
import { accounts, journalLines } from '../db/schema.ts';
import { post } from '../ledger/posting.ts';
import { ApiError, invalid, notFound } from '../lib/errors.ts';
import { chunk, newId, nowIso, todayIn } from '../lib/util.ts';

export type AccountRow = typeof accounts.$inferSelect;
export type AccountType = AccountRow['type'];

/** Liabilities, equity and income grow on the credit (negative) side; users see them as positive. */
export const everydaySign = (type: AccountType) => (type === 'asset' || type === 'expense' ? 1 : -1);
const flip = (amount: number, sign: number) => (amount === 0 ? 0 : amount * sign);

export async function balances({ db, entity }: Scope, through: string, accountId?: string) {
  const rows = await db.select({
    id: journalLines.accountId,
    amount: sqlSum(journalLines.amountMinor).mapWith(Number),
    base: sqlSum(journalLines.baseMinor).mapWith(Number),
  }).from(journalLines)
    .where(and(
      eq(journalLines.entityId, entity.id),
      lte(journalLines.entryDate, through),
      accountId ? eq(journalLines.accountId, accountId) : undefined,
    ))
    .groupBy(journalLines.accountId);
  return new Map(rows.map((r) => [r.id, { amount: r.amount ?? 0, base: r.base ?? 0 }]));
}

/** Someone who only sees their own entries gets no balances. */
const visibleBalances = (scope: Scope, id?: string): ReturnType<typeof balances> =>
  (scope.sees === 'own' ? Promise.resolve(new Map()) : balances(scope, todayIn(scope.entity.timezone), id));

const toAccount = (a: AccountRow, amount: number) => ({
  id: a.id,
  type: a.type,
  subtype: a.subtype,
  name: a.name,
  currency: a.currency,
  parent_id: a.parentId,
  code: a.code,
  color: a.color,
  icon: a.icon,
  sort_order: a.sortOrder,
  system: a.systemKey !== null,
  deductible: a.deductible,
  archived: a.archivedAt !== null,
  balance_minor: flip(amount, everydaySign(a.type)),
  balance_confirmed_at: a.balanceConfirmedAt,
});

export async function listAccounts(scope: Scope, filter: { types?: AccountType[]; includeArchived: boolean }) {
  const [rows, totals] = await Promise.all([
    scope.db.select().from(accounts)
      .where(and(
        eq(accounts.entityId, scope.entity.id),
        filter.types?.length ? inArray(accounts.type, filter.types) : undefined,
        filter.includeArchived ? undefined : isNull(accounts.archivedAt),
      ))
      .orderBy(asc(accounts.type), asc(accounts.sortOrder), asc(accounts.name)),
    visibleBalances(scope),
  ]);
  return rows.map((a) => toAccount(a, totals.get(a.id)?.amount ?? 0));
}

async function getRow({ db, entity }: Scope, id: string): Promise<AccountRow> {
  const [row] = await db.select().from(accounts).where(and(eq(accounts.entityId, entity.id), eq(accounts.id, id)));
  if (!row) throw notFound('Account');
  return row;
}

export async function getAccount(scope: Scope, id: string) {
  const [row, totals] = await Promise.all([getRow(scope, id), visibleBalances(scope, id)]);
  return toAccount(row, totals.get(id)?.amount ?? 0);
}

/** Always equal to what is still due on invoices and bills, so nothing else may post to them. */
export const CONTROL: readonly string[] = ['receivable', 'payable'];

/**
 * Loads accounts a request refers to and checks each can be posted to.
 * `uses` pairs an id with its place in the request, for the error message.
 */
export async function usable({ db, entity }: Scope, uses: { id: string; path: string; types?: AccountType[]; subtypes?: string[] }[]): Promise<Map<string, AccountRow>> {
  const ids = [...new Set(uses.map((u) => u.id))];
  const found = new Map<string, AccountRow>();
  for (const part of chunk(ids, MAX_IDS)) {
    for (const row of await db.select().from(accounts).where(and(eq(accounts.entityId, entity.id), inArray(accounts.id, part)))) {
      found.set(row.id, row);
    }
  }
  for (const { id, path, types, subtypes } of uses) {
    const account = found.get(id);
    if (!account) throw invalid(path, 'No such account');
    if (types && !types.includes(account.type)) throw invalid(path, `Must be an account of type ${types.join(' or ')}`);
    if (subtypes && !subtypes.includes(account.subtype)) throw invalid(path, `Cannot be used here: ${account.name}`);
    if (CONTROL.includes(account.systemKey ?? '')) {
      throw new ApiError('system_account', `${account.name} changes only through invoices, bills and their payments`);
    }
    if (account.archivedAt) throw new ApiError('account_archived', `${account.name} is archived`);
  }
  return found;
}

const SUBTYPES: Record<AccountType, readonly string[]> = {
  asset: ['cash', 'bank', 'wallet', 'loan_given', 'other'],
  liability: ['credit_card', 'loan_taken', 'other'],
  equity: ['other'],
  income: ['category'],
  expense: ['category'],
};

export type AccountCreate = {
  type: AccountType; subtype: string; name: string; currency?: string; parent_id?: string; code?: string;
  color?: string; icon?: string; sort_order?: number; deductible?: boolean;
};

const NOT_DEDUCTIBLE = 'Only expense categories can be tax-deductible';

export async function createAccount(scope: Scope, input: AccountCreate, op: Operation) {
  const { db, entity } = scope;
  const id = await once(scope, op, async () => {
    const currency = input.currency ?? entity.baseCurrency;
    if (!SUBTYPES[input.type].includes(input.subtype)) {
      throw invalid('subtype', `For type ${input.type}, use ${SUBTYPES[input.type].join(', ')}`);
    }
    if (currency !== entity.baseCurrency && input.type !== 'asset' && input.type !== 'liability') {
      throw invalid('currency', `Must be ${entity.baseCurrency} for this type`);
    }
    if (input.parent_id) await usable(scope, [{ id: input.parent_id, path: 'parent_id', types: [input.type] }]);
    if (input.deductible && input.type !== 'expense') throw invalid('deductible', NOT_DEDUCTIBLE);
    const id = newId();
    const now = nowIso();
    return {
      id,
      entityId: entity.id,
      statements: [
        db.insert(accounts).values({
          id, entityId: entity.id, type: input.type, subtype: input.subtype, name: input.name, currency,
          parentId: input.parent_id, code: input.code, color: input.color, icon: input.icon,
          sortOrder: input.sort_order, deductible: input.deductible, createdAt: now, updatedAt: now,
        }),
        audit(scope, 'account.create', id, { after: input }),
      ],
    };
  });
  return getAccount(scope, id);
}

export type AccountUpdate = {
  name?: string; code?: string | null; color?: string | null; icon?: string | null; sort_order?: number; archived?: boolean; deductible?: boolean;
};

export async function updateAccount(scope: Scope, id: string, input: AccountUpdate) {
  const row = await getRow(scope, id);
  if (input.archived && row.systemKey) throw new ApiError('system_account', 'Myser needs this account, so it cannot be archived');
  if (input.deductible && row.type !== 'expense') throw invalid('deductible', NOT_DEDUCTIBLE);
  const now = nowIso();
  await commit(scope.db, [
    scope.db.update(accounts).set({
      name: input.name, code: input.code, color: input.color, icon: input.icon, sortOrder: input.sort_order, deductible: input.deductible,
      archivedAt: input.archived === undefined ? undefined : input.archived ? (row.archivedAt ?? now) : null,
      updatedAt: now,
    }).where(eq(accounts.id, id)),
    audit(scope, 'account.update', id, {
      before: { name: row.name, code: row.code, color: row.color, icon: row.icon, sort_order: row.sortOrder, archived: row.archivedAt !== null, deductible: row.deductible },
      after: input,
    }),
  ]);
  return getAccount(scope, id);
}

/** Makes the books agree with the balance the user states, by posting the difference. */
export async function setBalance(
  scope: Scope, id: string, input: { date: string; balance_minor: number; base_balance_minor?: number }, op: Operation,
) {
  const { db, entity } = scope;
  await getRow(scope, id);
  await once(scope, op, async () => {
    const account = (await usable(scope, [{ id, path: 'accountId' }])).get(id)!;
    if (account.type !== 'asset' && account.type !== 'liability') {
      throw new ApiError('wrong_kind', 'Only asset and liability accounts have a balance to set');
    }
    const foreign = account.currency !== entity.baseCurrency;
    if (foreign && input.base_balance_minor === undefined) {
      throw invalid('base_balance_minor', `Required: the balance in ${entity.baseCurrency}`);
    }
    if (!foreign && input.base_balance_minor !== undefined && input.base_balance_minor !== input.balance_minor) {
      throw invalid('base_balance_minor', `Must equal balance_minor for an account in ${entity.baseCurrency}`);
    }
    const sign = everydaySign(account.type);
    const current = (await balances(scope, input.date, id)).get(id) ?? { amount: 0, base: 0 };
    const amount = input.balance_minor * sign - current.amount;
    const base = (foreign ? input.base_balance_minor! : input.balance_minor) * sign - current.base;
    if (base === 0 && amount !== 0) {
      throw invalid('base_balance_minor', `The balance changes, so its value in ${entity.baseCurrency} must change too`);
    }
    const first = account.balanceConfirmedAt === null;
    const [contra] = await db.select().from(accounts).where(and(
      eq(accounts.entityId, entity.id),
      eq(accounts.systemKey, first ? 'opening_balances' : 'balance_adjustments'),
      eq(accounts.currency, entity.baseCurrency),
    ));
    if (!contra) throw new Error(`entity ${entity.id} has no contra account`);
    const now = nowIso();
    const entryId = newId();
    return {
      id: entryId,
      entityId: entity.id,
      statements: [
        ...(base === 0 ? [] : post(scope, {
          id: entryId,
          kind: first ? 'opening' : 'adjustment',
          entryDate: input.date,
          description: `${first ? 'Opening balance' : 'Balance adjustment'}: ${account.name}`,
          lines: [
            { accountId: id, amountMinor: amount, baseMinor: base },
            { accountId: contra.id, amountMinor: -base, baseMinor: -base },
          ],
        })),
        db.update(accounts).set({ balanceConfirmedAt: now, updatedAt: now }).where(eq(accounts.id, id)),
        audit(scope, 'account.set_balance', id, { after: input }),
      ],
    };
  });
  return getAccount(scope, id);
}
