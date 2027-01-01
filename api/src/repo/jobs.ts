import { count, eq } from 'drizzle-orm';
import { connect } from '../db/client.ts';
import { journalEntries } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { syncDue } from './cards.ts';
import { listPurging, purge } from './entities.ts';
import { deleteAbandoned } from './receipts.ts';
import { runRecurring } from './recurring.ts';

/** Hourly: add recurring entries that are due, finish deletions, drop abandoned receipts, catch up with card renewals, and check that no entry is half posted. */
export async function runJobs(env: Env): Promise<void> {
  const db = connect(env.DB);
  const results = await Promise.allSettled([
    (async () => {
      for (const id of await listPurging(db)) await purge(env, db, id);
    })(),
    runRecurring(db),
    syncDue(env, db),
    deleteAbandoned(db, env.FILES),
    (async () => {
      const [row] = await db.select({ n: count() }).from(journalEntries).where(eq(journalEntries.status, 'pending'));
      if (row!.n > 0) throw new Error(`${row!.n} journal entries are stuck as pending`);
    })(),
  ]);
  const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (errors.length) throw new AggregateError(errors, `${errors.length} hourly job(s) failed: ${errors.join('; ')}`);
}
