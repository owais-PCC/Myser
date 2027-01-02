import { eq } from 'drizzle-orm';
import { audit, once, type Operation, type Scope } from '../db/client.ts';
import { accounts } from '../db/schema.ts';
import { post, reverse } from '../ledger/posting.ts';
import { alreadyReplaced, ApiError, invalid, notFound } from '../lib/errors.ts';
import { newId } from '../lib/util.ts';
import { usable } from './accounts.ts';
import { findEntry, hiddenFrom, pageOfEntries, type Entry, type PageQuery } from './entries.ts';

const toJournalEntry = (scope: Scope, e: Entry) => ({
  id: e.id,
  entry_no: e.entryNo,
  date: e.entryDate,
  kind: e.kind,
  payee: hiddenFrom(scope, e) ? null : e.payee,
  description: hiddenFrom(scope, e) ? 'Private expense' : e.description,
  notes: hiddenFrom(scope, e) ? null : e.notes,
  lines: e.lines.map((l) => ({
    account_id: l.accountId, amount_minor: l.amountMinor, base_minor: l.baseMinor, description: hiddenFrom(scope, e) ? null : l.description,
  })),
  reverses_id: e.reversesEntryId,
  reversed_by_id: e.reversedById,
  replaces_id: e.replacesEntryId,
  created_by: e.createdBy,
  created_at: e.createdAt,
});

async function getEntry(scope: Scope, id: string): Promise<Entry> {
  const entry = await findEntry(scope, id);
  if (!entry) throw notFound('Journal entry');
  return entry;
}

export const getJournalEntry = async (scope: Scope, id: string) => toJournalEntry(scope, await getEntry(scope, id));

export async function listJournalEntries(scope: Scope, q: PageQuery) {
  const { entries, next_cursor } = await pageOfEntries(scope, q);
  return { data: entries.map((e) => toJournalEntry(scope, e)), next_cursor };
}

export type JournalEntryInput = {
  date: string; description: string; notes?: string;
  lines: { account_id: string; amount_minor: number; base_minor?: number; description?: string }[];
};

export async function createJournalEntry(scope: Scope, input: JournalEntryInput, op: Operation) {
  const base = scope.entity.baseCurrency;
  const id = await once(scope, op, async () => {
    const found = await usable(scope, input.lines.map((l, i) => ({ id: l.account_id, path: `lines.${i}.account_id` })));
    const lines = input.lines.map((l, i) => {
      const foreign = found.get(l.account_id)!.currency !== base;
      if (foreign && l.base_minor === undefined) throw invalid(`lines.${i}.base_minor`, `Required: the amount in ${base}`);
      if (!foreign && l.base_minor !== undefined && l.base_minor !== l.amount_minor) {
        throw invalid(`lines.${i}.base_minor`, `Must equal amount_minor for an account in ${base}`);
      }
      const baseMinor = l.base_minor ?? l.amount_minor;
      if (l.amount_minor === 0 && baseMinor === 0) throw invalid(`lines.${i}.amount_minor`, 'Must not be zero');
      return { accountId: l.account_id, amountMinor: l.amount_minor, baseMinor, description: l.description };
    });
    const id = newId();
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        ...post(scope, { id, kind: 'adjustment', entryDate: input.date, description: input.description, notes: input.notes, lines }),
        audit(scope, 'entry.post', id),
      ],
    };
  });
  return getJournalEntry(scope, id);
}

export async function reverseJournalEntry(scope: Scope, originalId: string, op: Operation) {
  const id = await once(scope, op, async () => {
    const original = await getEntry(scope, originalId);
    if (original.kind !== 'opening' && original.kind !== 'adjustment') {
      throw new ApiError('wrong_kind', 'Only opening balances and adjustments can be reversed here');
    }
    if (original.reversedById) throw alreadyReplaced();
    const id = newId();
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        ...reverse(scope, id, original, original.lines),
        // Without its opening entry the account's real balance is unknown again (line 0 is that account).
        ...(original.kind === 'opening'
          ? [scope.db.update(accounts).set({ balanceConfirmedAt: null }).where(eq(accounts.id, original.lines[0]!.accountId))]
          : []),
        audit(scope, 'entry.void', originalId),
      ],
    };
  });
  return getJournalEntry(scope, id);
}
