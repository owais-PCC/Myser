// Bank statements: reading a file, suggesting what each line is, and recording it. See ADR-037.
import { and, count, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, lte, max, notExists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { payeeIn, readStatement, sameness, type Columns, type StatementLine } from '../bank/statement.ts';
import { audit, commit, once, type Operation, type Scope, type Statement } from '../db/client.ts';
import * as t from '../db/schema.ts';
import { bankLineHandled, invalid, notFound } from '../lib/errors.ts';
import { chunk, newId, nowIso, todayIn } from '../lib/util.ts';
import { usable } from './accounts.ts';
import { linkLine, type BankLineRow } from './bank-links.ts';
import { paid } from './documents.ts';
import { forIds, labelFor } from './entries.ts';
import { KINDS, postDraft, voidTransaction } from './transactions.ts';

export type StatementFile = { account_id: string; file_name: string; content: string; columns?: Columns };

/** How far a transaction may lie before and after the bank's date, in days. */
const [EARLIER, LATER] = [7, 3];
const DAY = 86_400_000;
const moved = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

// ---------------------------------------------------------------- reading a file

const isKnown = (scope: Scope, accountId: string, ...more: (SQL | undefined)[]) =>
  and(eq(t.bankLines.entityId, scope.entity.id), eq(t.bankLines.accountId, accountId), ...more);

/** Equal lines on one day are told apart by counting them, so two coffees stay two. */
function fingerprints(lines: StatementLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const key = `${l.date}|${l.amount}|${l.description.toLowerCase()}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return `${key}|${n}`;
  });
}

async function examine(scope: Scope, input: StatementFile) {
  const { db, entity } = scope;
  const account = (await usable(scope, [{ id: input.account_id, path: 'account_id', types: ['asset', 'liability'] }])).get(input.account_id)!;
  const [before] = input.columns ? [] : await db.select({ layout: t.bankImports.layout }).from(t.bankImports)
    .where(and(eq(t.bankImports.entityId, entity.id), eq(t.bankImports.accountId, account.id), isNotNull(t.bankImports.layout))).orderBy(desc(t.bankImports.id)).limit(1);
  let data: Uint8Array;
  try {
    data = Uint8Array.from(atob(input.content), (c) => c.charCodeAt(0));
  } catch {
    throw invalid('content', 'Must be the file in Base64');
  }
  const statement = await readStatement(data, {
    currency: account.currency, country: entity.country, card: account.type === 'liability', today: todayIn(entity.timezone), columns: input.columns,
    remembered: (names) => (before?.layout && before.layout.names.join('\n') === names.join('\n') ? before.layout.columns : undefined),
  });
  const marks = fingerprints(statement.lines);
  const dates = statement.lines.map((l) => l.date).sort();
  const [from, to] = [dates[0] ?? null, dates.at(-1) ?? null];
  const known = new Set(!from ? [] : (await db.select({ mark: t.bankLines.fingerprint }).from(t.bankLines)
    .where(isKnown(scope, account.id, gte(t.bankLines.date, from), lte(t.bankLines.date, to!)))).map((r) => r.mark));
  const fresh = statement.lines.map((line, i) => ({ ...line, fingerprint: marks[i]! })).filter((l) => !known.has(l.fingerprint));
  return { account, statement, fresh, from, to };
}

/** What a file holds, and how it was understood. Saves nothing. */
export async function previewStatement(scope: Scope, input: StatementFile) {
  const { account, statement, fresh, from, to } = await examine(scope, input);
  const e = t.journalEntries;
  const [stated] = await scope.db.select({ date: max(e.entryDate) }).from(e).innerJoin(t.journalLines, eq(t.journalLines.entryId, e.id))
    .where(and(eq(e.entityId, scope.entity.id), inArray(e.kind, ['opening', 'adjustment']), eq(t.journalLines.accountId, account.id)));
  const balanceDate = stated?.date ?? null;
  const total = (sign: number) => fresh.reduce((n, l) => n + Math.max(0, l.amount * sign), 0);
  return {
    format: statement.format,
    columns: statement.columns ?? undefined,
    names: statement.names,
    examples: statement.examples,
    lines: statement.lines.length,
    new_lines: fresh.length,
    skipped: statement.skipped,
    from,
    to,
    in_minor: total(1),
    out_minor: total(-1),
    balance_date: balanceDate,
    before_balance: balanceDate ? fresh.filter((l) => l.date <= balanceDate).length : 0,
    closing: statement.closing ? { date: statement.closing.date, balance_minor: statement.closing.amount } : undefined,
    misfits: statement.misfits,
    sample: statement.lines.slice(0, 5).map((l) => ({ date: l.date, description: l.description, amount_minor: l.amount })),
  };
}

/** Saves the lines that are new. Nothing reaches the ledger yet. */
export async function importStatement(scope: Scope, input: StatementFile & { after?: string }, op: Operation) {
  const { db, entity } = scope;
  const id = await once(scope, op, async () => {
    const { account, statement, fresh } = await examine(scope, input);
    if (!statement.lines.length) throw invalid('columns', 'No line has a date and an amount with these columns');
    const wanted = fresh.filter((l) => !input.after || l.date > input.after);
    if (!wanted.length) throw invalid('content', 'Every line of this file is already here');
    const [id, now] = [newId(), Date.now()];
    // Ids in the order of the dates, newest last, so that equal dates keep the order of the file.
    const rows = (wanted[0]!.date > wanted.at(-1)!.date ? [...wanted].reverse() : wanted).map((l, i) => ({
      id: newId(now + i), date: l.date, amount: l.amount, description: l.description || 'No description', key: sameness(l.description), mark: l.fingerprint,
    }));
    return {
      id,
      entityId: entity.id,
      statements: [
        db.insert(t.bankImports).values({
          id, entityId: entity.id, accountId: account.id, fileName: input.file_name, createdBy: scope.userId, createdAt: nowIso(),
          closingDate: statement.closing?.date, closingMinor: statement.closing?.amount,
          layout: statement.columns && { names: statement.names, columns: statement.columns },
        }),
        // One value for many rows, because D1 limits both the values of a statement and the statements of a request.
        // The values stand in the order of the columns in the schema.
        ...chunk(rows, 400).map((part): Statement => db.insert(t.bankLines).select(sql`
          SELECT value ->> 'id', ${entity.id}, ${id}, ${account.id}, value ->> 'date', value ->> 'amount', value ->> 'description', value ->> 'key', value ->> 'mark', 0, NULL, 0
            FROM json_each(${JSON.stringify(part)}) WHERE true`).onConflictDoNothing()),
        audit(scope, 'bank.import', id, { after: { account_id: account.id, lines: rows.length } }),
      ],
    };
  });
  const row = (await imports(scope, eq(t.bankImports.id, id)))[0];
  if (!row) throw notFound('Import');
  return row;
}

// ---------------------------------------------------------------- imports

const isOpen = and(isNull(t.bankLines.entryId), eq(t.bankLines.ignored, false))!;

const imports = ({ db, entity }: Scope, filter?: SQL) => db.select({
  id: t.bankImports.id,
  account_id: t.bankImports.accountId,
  file_name: t.bankImports.fileName,
  lines: count(t.bankLines.id),
  open: sql<number>`COALESCE(SUM(${isOpen}), 0)`.mapWith(Number),
  closing_date: t.bankImports.closingDate,
  created_at: t.bankImports.createdAt,
}).from(t.bankImports).leftJoin(t.bankLines, eq(t.bankLines.importId, t.bankImports.id))
  .where(and(eq(t.bankImports.entityId, entity.id), filter)).groupBy(t.bankImports.id).orderBy(desc(t.bankImports.id)).limit(100);

export async function listImports(scope: Scope) {
  const [data, open] = await Promise.all([
    imports(scope),
    scope.db.select({ account_id: t.bankLines.accountId, lines: count() }).from(t.bankLines)
      .where(and(eq(t.bankLines.entityId, scope.entity.id), isOpen)).groupBy(t.bankLines.accountId),
  ]);
  return { data, open };
}

/** Takes back a file. Lines already recorded or matched stay, and so does the import while it has any. */
export async function removeImport(scope: Scope, id: string) {
  const { db, entity } = scope;
  const mine = and(eq(t.bankImports.entityId, entity.id), eq(t.bankImports.id, id));
  const [found] = await db.select({ id: t.bankImports.id }).from(t.bankImports).where(mine);
  if (!found) throw notFound('Import');
  await commit(db, [
    db.delete(t.bankLines).where(and(eq(t.bankLines.importId, id), isNull(t.bankLines.entryId))),
    db.delete(t.bankImports).where(and(mine, notExists(db.select({ id: t.bankLines.id }).from(t.bankLines).where(eq(t.bankLines.importId, id))))),
    audit(scope, 'bank.remove_import', id),
  ]);
}

// ---------------------------------------------------------------- lines

const e = t.journalEntries;
const reversal = alias(e, 'reversal');
const standing = ({ db }: Scope) => notExists(db.select({ id: reversal.id }).from(reversal).where(eq(reversal.reversesEntryId, e.id)));
/** The first category of an expense or income. Written out, because Drizzle drops table names in a single-table select. */
const category = sql<string | null>`CASE WHEN journal_entries.kind IN ('expense', 'income') THEN (SELECT c.account_id FROM journal_lines c WHERE c.entry_id = journal_entries.id AND c.line_no = 1) END`;
const entryColumns = (scope: Scope) => ({ id: e.id, kind: e.kind, date: e.entryDate, label: labelFor(scope), category_id: category });
type EntryBrief = { id: string; kind: string; date: string; label: string | null; category_id: string | null };

export type BankLineQuery = { account_id?: string; state: 'open' | 'done'; cursor?: string; limit: number };

export async function listBankLines(scope: Scope, q: BankLineQuery) {
  const { db, entity } = scope;
  const l = t.bankLines;
  let after: SQL | undefined;
  if (q.cursor !== undefined) {
    const match = /^(\d{4}-\d{2}-\d{2})\.([0-9A-Z]{26})$/.exec(q.cursor);
    if (!match) throw invalid('cursor', 'Not a cursor from this list');
    after = or(lt(l.date, match[1]!), and(eq(l.date, match[1]!), lt(l.id, match[2]!)));
  }
  const rows = await db.select({ line: l, currency: t.accounts.currency }).from(l).innerJoin(t.accounts, eq(t.accounts.id, l.accountId))
    .where(and(eq(l.entityId, entity.id), q.account_id ? eq(l.accountId, q.account_id) : undefined, q.state === 'open' ? isOpen : or(isNotNull(l.entryId), eq(l.ignored, true)), after))
    .orderBy(desc(l.date), desc(l.id)).limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1)?.line;
  const lines = page.map((r) => r.line);
  const [linked, suggestions] = await Promise.all([
    forIds(lines.flatMap((x) => x.entryId ?? []), (part) => db.select(entryColumns(scope)).from(e).where(inArray(e.id, part))),
    q.state === 'open' ? suggest(scope, page) : new Map<string, Suggestion>(),
  ]);
  const entryOf = new Map(linked.map((x) => [x.id, x as EntryBrief]));
  return {
    data: page.map(({ line, currency }) => ({
      id: line.id,
      account_id: line.accountId,
      currency,
      date: line.date,
      amount_minor: line.amountMinor,
      description: line.description,
      payee: suggestions.get(line.id)?.payee ?? payeeIn(line.description),
      state: line.ignored ? 'ignored' : !line.entryId ? 'open' : line.added ? 'added' : 'matched',
      transaction: line.entryId ? entryOf.get(line.entryId) : undefined,
      suggestion: {
        transaction: suggestions.get(line.id)?.transaction,
        sure: suggestions.get(line.id)?.sure ?? false,
        document: suggestions.get(line.id)?.document,
        category_id: suggestions.get(line.id)?.category ?? null,
      },
    })),
    next_cursor: rows.length > q.limit && last ? `${last.date}.${last.id}` : null,
  };
}

type Suggestion = {
  transaction?: EntryBrief; sure?: boolean; document?: { id: string; type: string; number: string | null; contact_name: string };
  category?: string; payee?: string;
};

/** What each line probably is: something already in the books, an unpaid invoice or bill, or the category used for that shop before. */
async function suggest(scope: Scope, page: { line: BankLineRow; currency: string }[]): Promise<Map<string, Suggestion>> {
  const out = new Map<string, Suggestion>(page.map(({ line }) => [line.id, {}]));
  if (!page.length) return out;
  const { db, entity } = scope;
  const lines = page.map((p) => p.line);
  const ids = (values: string[]) => [...new Set(values)];
  const amounts = [...new Set(lines.map((l) => l.amountMinor))];
  const dates = lines.map((l) => l.date).sort();
  const keys = ids(lines.map((l) => l.payeeKey).filter(Boolean));
  const jl = t.journalLines;
  const first = alias(jl, 'first_split');
  const usableCategory = and(eq(e.private, false), eq(first.lineNo, 1), isNull(t.accounts.archivedAt));
  const base = page.some((p) => p.currency === entity.baseCurrency);

  const [entries, documents, learned, earlier] = await Promise.all([
    db.select({ ...entryColumns(scope), accountId: jl.accountId, amount: jl.amountMinor }).from(e).innerJoin(jl, eq(jl.entryId, e.id)).where(and(
      eq(e.entityId, entity.id), eq(e.status, 'posted'), inArray(e.kind, KINDS), standing(scope),
      inArray(jl.amountMinor, amounts), exists(db.select({ id: t.bankLines.id }).from(t.bankLines).where(and(eq(t.bankLines.accountId, jl.accountId), eq(t.bankLines.entityId, entity.id)))),
      gte(e.entryDate, moved(dates[0]!, -EARLIER)), lte(e.entryDate, moved(dates.at(-1)!, LATER)),
      notExists(db.select({ id: t.bankLines.id }).from(t.bankLines).where(and(eq(t.bankLines.entryId, e.id), eq(t.bankLines.accountId, jl.accountId)))),
    )).orderBy(desc(e.entryDate)).limit(500),
    entity.kind !== 'business' || !base ? [] : db.select({ id: t.documents.id, type: t.documents.type, number: t.documents.number, contact_name: t.contacts.name, date: t.documents.issueDate, due: sql<number>`${t.documents.totalMinor} - ${paid}`.mapWith(Number) })
      .from(t.documents).innerJoin(t.contacts, eq(t.contacts.id, t.documents.contactId)).where(and(
        eq(t.documents.entityId, entity.id), eq(t.documents.status, 'issued'), inArray(t.documents.type, ['invoice', 'bill']),
        inArray(sql`${t.documents.totalMinor} - ${paid}`, amounts.map(Math.abs)),
      )).orderBy(t.documents.issueDate, t.documents.id).limit(200),
    !keys.length ? [] : db.select({ key: t.bankLines.payeeKey, kind: e.kind, payee: e.payee, category: first.accountId, latest: max(e.id) }).from(t.bankLines)
      .innerJoin(e, eq(e.id, t.bankLines.entryId)).innerJoin(first, eq(first.entryId, e.id)).innerJoin(t.accounts, eq(t.accounts.id, first.accountId))
      .where(and(eq(t.bankLines.entityId, entity.id), inArray(t.bankLines.payeeKey, keys), inArray(e.kind, ['expense', 'income']), usableCategory))
      .groupBy(t.bankLines.payeeKey, e.kind),
    db.select({ kind: e.kind, payee: e.payee, category: first.accountId, latest: max(e.id) }).from(e)
      .innerJoin(first, eq(first.entryId, e.id)).innerJoin(t.accounts, eq(t.accounts.id, first.accountId))
      .where(and(eq(e.entityId, entity.id), inArray(e.kind, ['expense', 'income']), isNotNull(e.payee), standing(scope), usableCategory))
      .groupBy(e.payee, e.kind).orderBy(desc(max(e.id))).limit(300),
  ]);

  const words = (key: string) => key.split(' ').filter((w) => w.length > 2);
  // Those with the same name first, then the closest dates, and each transaction for one line only.
  const taken = new Set<string>();
  const distance = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY;
  const pairs = lines.flatMap((line) => entries.filter((x) => x.accountId === line.accountId && x.amount === line.amountMinor)
    .map((entry) => {
      const name = words(sameness(entry.label ?? ''));
      return { line, entry, days: distance(line.date, entry.date), named: name.some((w) => words(line.payeeKey).includes(w)), nameless: !name.length || entry.kind === 'transfer' };
    }))
    .filter((p) => p.days <= EARLIER && p.days >= -LATER).sort((a, b) => Number(b.named) - Number(a.named) || Math.abs(a.days) - Math.abs(b.days));
  for (const { line, entry, days, named, nameless } of pairs) {
    const key = `${entry.id} ${entry.accountId}`;
    if (out.get(line.id)!.transaction || taken.has(key)) continue;
    taken.add(key);
    // Equal amounts alone are common, so a different name has to be looked at.
    out.get(line.id)!.sure = named || (nameless && Math.abs(days) <= 3);
    out.get(line.id)!.transaction = { id: entry.id, kind: entry.kind, date: entry.date, label: entry.label, category_id: entry.category_id };
  }

  const payees = earlier.map((x) => ({ ...x, key: sameness(x.payee!) })).filter((x) => x.key.length > 2).sort((a, b) => b.key.length - a.key.length);
  for (const { line, currency } of page) {
    const found = out.get(line.id)!;
    const kind = line.amountMinor < 0 ? 'expense' : 'income';
    const before = learned.find((x) => x.key === line.payeeKey && x.kind === kind) ?? payees.find((x) => x.kind === kind && ` ${line.payeeKey} `.includes(` ${x.key} `));
    if (before) [found.category, found.payee] = [before.category, before.payee ?? undefined];
    if (found.transaction || currency !== entity.baseCurrency) continue;
    const document = documents.find((d) => !taken.has(d.id) && d.due === Math.abs(line.amountMinor) && d.type === (line.amountMinor > 0 ? 'invoice' : 'bill') && d.date <= line.date);
    if (!document) continue;
    taken.add(document.id);
    found.document = { id: document.id, type: document.type, number: document.number, contact_name: document.contact_name };
  }
  return out;
}

// ---------------------------------------------------------------- deciding what a line is

/** Eight are about 45 queries. The free plan allows 50 in one request. */
export const MAX_SETTLE = 8;
export type Settle = { id: string; transaction_id?: string; category_id?: string; payee?: string };

/** For each line: it is this transaction, or it is a new expense or income of this category. All or none. */
export async function settleLines(scope: Scope, lines: Settle[], op: Operation) {
  const { db, entity } = scope;
  await once(scope, op, async () => {
    const wanted = lines.flatMap((l) => l.transaction_id ?? []);
    const [rows, entries] = await Promise.all([
      db.select().from(t.bankLines).where(and(eq(t.bankLines.entityId, entity.id), inArray(t.bankLines.id, lines.map((l) => l.id)))),
      wanted.length ? db.select({ id: e.id, accountId: t.journalLines.accountId, amount: t.journalLines.amountMinor }).from(e).innerJoin(t.journalLines, eq(t.journalLines.entryId, e.id))
        .where(and(eq(e.entityId, entity.id), inArray(e.id, wanted), inArray(e.kind, KINDS), standing(scope))) : [],
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    lines.forEach((l, i) => {
      const row = byId.get(l.id);
      if (!row) throw invalid(`lines.${i}.id`, 'No such line');
      if (lines.findIndex((x) => x.id === l.id) !== i) throw invalid(`lines.${i}.id`, 'Listed twice');
      if (row.entryId || row.ignored) throw bankLineHandled();
      if (l.transaction_id && !entries.some((x) => x.id === l.transaction_id && x.accountId === row.accountId && x.amount === row.amountMinor)) {
        throw invalid(`lines.${i}.transaction_id`, 'Must be a transaction of the same amount on this account');
      }
    });
    const found = await usable(scope, lines.flatMap((l, i) => {
      if (!l.category_id) return [];
      const row = byId.get(l.id)!;
      return [{ id: row.accountId, path: `lines.${i}.id` }, { id: l.category_id, path: `lines.${i}.category_id`, types: [row.amountMinor < 0 ? 'expense' as const : 'income' as const] }];
    }));
    const statements = lines.flatMap((l, i): Statement[] => {
      const row = byId.get(l.id)!;
      if (l.transaction_id) return [linkLine(scope, l.id, l.transaction_id, false)];
      if (found.get(row.accountId)!.currency !== entity.baseCurrency) throw invalid(`lines.${i}.id`, `Its account isn’t in ${entity.baseCurrency}. Add a transaction with its bank_line_id instead`);
      const id = newId();
      return [
        ...postDraft(scope, id, {
          kind: row.amountMinor < 0 ? 'expense' : 'income', entryDate: row.date, payee: l.payee || payeeIn(row.description), description: row.description,
          lines: [
            { accountId: row.accountId, amountMinor: row.amountMinor, baseMinor: row.amountMinor },
            { accountId: l.category_id!, amountMinor: -row.amountMinor, baseMinor: -row.amountMinor },
          ],
        }, []),
        linkLine(scope, l.id, id, true),
      ];
    });
    const id = newId();
    return { id, entityId: entity.id, statements: [...statements, audit(scope, 'bank.settle', id, { after: { lines: lines.map((l) => l.id) } })] };
  });
}

async function getLine({ db, entity }: Scope, id: string) {
  const [line] = await db.select().from(t.bankLines).where(and(eq(t.bankLines.entityId, entity.id), eq(t.bankLines.id, id)));
  if (!line) throw notFound('Line');
  return line;
}

/** Sets a line aside, for what shouldn't be in the books. */
export async function ignoreLine(scope: Scope, id: string) {
  if ((await getLine(scope, id)).entryId) throw bankLineHandled();
  await commit(scope.db, [scope.db.update(t.bankLines).set({ ignored: true }).where(eq(t.bankLines.id, id)), audit(scope, 'bank.ignore', id)]);
}

/** Opens a line again. What was recorded from it is deleted; what it was only matched with stays. */
export async function reopenLine(scope: Scope, id: string) {
  const line = await getLine(scope, id);
  if (line.added && line.entryId) return voidTransaction(scope, line.entryId);
  await commit(scope.db, [
    scope.db.update(t.bankLines).set({ entryId: null, ignored: false }).where(and(eq(t.bankLines.id, id), eq(t.bankLines.added, false))),
    audit(scope, 'bank.reopen', id),
  ]);
}
