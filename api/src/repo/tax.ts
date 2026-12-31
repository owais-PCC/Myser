import { and, asc, eq, inArray } from 'drizzle-orm';
import { audit, commit, once, type Operation, type Scope } from '../db/client.ts';
import { taxRates } from '../db/schema.ts';
import { invalid, notFound } from '../lib/errors.ts';
import { newId, nowIso } from '../lib/util.ts';

export type TaxRateRow = typeof taxRates.$inferSelect;
export type TaxRateInput = { name: string; rate_ppm: number; treatment: TaxRateRow['treatment'] };

const toTaxRate = (r: TaxRateRow) => ({ id: r.id, name: r.name, rate_ppm: r.ratePpm, treatment: r.treatment, archived: r.archivedAt !== null });

/** Common rates, only offered to the user. An accountant should confirm which ones apply. */
const SUGGESTIONS: Record<string, TaxRateInput[]> = {
  AU: [
    { name: 'GST 10%', rate_ppm: 100_000, treatment: 'taxable' },
    { name: 'GST-free', rate_ppm: 0, treatment: 'zero_rated' },
    { name: 'Input taxed', rate_ppm: 0, treatment: 'exempt' },
  ],
  PK: [
    { name: 'Sales tax 18%', rate_ppm: 180_000, treatment: 'taxable' },
    { name: 'Zero-rated', rate_ppm: 0, treatment: 'zero_rated' },
    { name: 'Exempt', rate_ppm: 0, treatment: 'exempt' },
  ],
};

export async function listTaxRates({ db, entity }: Scope) {
  const rows = await db.select().from(taxRates).where(eq(taxRates.entityId, entity.id)).orderBy(asc(taxRates.createdAt), asc(taxRates.id));
  const names = new Set(rows.map((r) => r.name));
  return { data: rows.map(toTaxRate), suggestions: (SUGGESTIONS[entity.country] ?? []).filter((s) => !names.has(s.name)) };
}

async function getRow({ db, entity }: Scope, id: string) {
  const [row] = await db.select().from(taxRates).where(and(eq(taxRates.entityId, entity.id), eq(taxRates.id, id)));
  if (!row) throw notFound('Tax rate');
  return row;
}

export async function createTaxRate(scope: Scope, input: TaxRateInput, op: Operation) {
  if ((input.treatment === 'taxable') !== input.rate_ppm > 0) {
    throw invalid('rate_ppm', input.treatment === 'taxable' ? 'Must be above zero for a taxable rate' : 'Must be zero for this treatment');
  }
  const id = await once(scope, op, async () => {
    const id = newId();
    return {
      id,
      entityId: scope.entity.id,
      statements: [
        scope.db.insert(taxRates).values({ id, entityId: scope.entity.id, name: input.name, ratePpm: input.rate_ppm, treatment: input.treatment, createdAt: nowIso() }),
        audit(scope, 'tax_rate.create', id, { after: input }),
      ],
    };
  });
  return toTaxRate(await getRow(scope, id));
}

/** The percentage never changes, so past invoices stay right. A new percentage is a new rate. */
export async function updateTaxRate(scope: Scope, id: string, input: { name?: string; archived?: boolean }) {
  const row = await getRow(scope, id);
  await commit(scope.db, [
    scope.db.update(taxRates).set({
      name: input.name ?? row.name, archivedAt: input.archived === undefined ? undefined : input.archived ? (row.archivedAt ?? nowIso()) : null,
    }).where(eq(taxRates.id, id)),
    audit(scope, 'tax_rate.update', id, { before: toTaxRate(row), after: input }),
  ]);
  return toTaxRate(await getRow(scope, id));
}

/** Loads the rates a request refers to and checks that each can be used. */
export async function usableRates({ db, entity }: Scope, uses: { id: string | null | undefined; path: string }[]): Promise<Map<string, TaxRateRow>> {
  const wanted = uses.filter((u): u is { id: string; path: string } => Boolean(u.id));
  if (!wanted.length) return new Map();
  if (!entity.taxRegistered) throw invalid(wanted[0]!.path, 'Turn on tax in the settings first');
  const rows = await db.select().from(taxRates).where(and(eq(taxRates.entityId, entity.id), inArray(taxRates.id, [...new Set(wanted.map((w) => w.id))])));
  const found = new Map(rows.map((r) => [r.id, r]));
  for (const { id, path } of wanted) {
    const rate = found.get(id);
    if (!rate) throw invalid(path, 'No such tax rate');
    if (rate.archivedAt) throw invalid(path, `${rate.name} is archived. Choose another rate.`);
  }
  return found;
}
