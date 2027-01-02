// Accounts, summary, budgets, reports, recurring, transactions, transfers, receipts and the journal of one entity.
import { Hono } from 'hono';
import * as z from 'zod';
import { ApiError, invalid } from '../lib/errors.ts';
import { isCurrency, sha256 } from '../lib/util.ts';
import * as accounts from '../repo/accounts.ts';
import * as bank from '../repo/bank.ts';
import * as checks from '../repo/bank-checks.ts';
import { getBudgets, setBudget, suggestBudget } from '../repo/budgets.ts';
import * as journal from '../repo/journal.ts';
import * as receipts from '../repo/receipts.ts';
import * as recurring from '../repo/recurring.ts';
import { incomeAndSpending, netWorth } from '../repo/reports.ts';
import { getSummary } from '../repo/summary.ts';
import * as transactions from '../repo/transactions.ts';
import { field, pageFields, readBody, readOperation, readQuery, readWrite, scopeFor, type AppEnv } from './http.ts';

const accountType = z.enum(['asset', 'liability', 'equity', 'income', 'expense']);
const notEmpty = (value: object) => Object.keys(value).length > 0;
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

const accountCreate = z.strictObject({
  type: accountType,
  subtype: z.enum(['cash', 'bank', 'wallet', 'credit_card', 'loan_given', 'loan_taken', 'category', 'other']),
  name: field.name,
  currency: z.string().refine(isCurrency, 'Not an ISO 4217 currency code').optional(),
  parent_id: field.id.optional(),
  code: field.text(20).min(1).optional(),
  color: color.optional(),
  icon: field.text(50).optional(),
  sort_order: z.int().optional(),
  deductible: z.boolean().optional(),
});

const accountUpdate = z.strictObject({
  name: field.name.optional(),
  code: field.text(20).min(1).nullable().optional(),
  color: color.nullable().optional(),
  icon: field.text(50).nullable().optional(),
  sort_order: z.int().optional(),
  archived: z.boolean().optional(),
  deductible: z.boolean().optional(),
}).refine(notEmpty, 'Nothing to change');

const balance = z.strictObject({
  date: field.date,
  balance_minor: field.signedMinor,
  base_balance_minor: field.signedMinor.optional(),
});

const decimal = z.string().regex(/^[0-9]{1,12}(\.[0-9]{1,6})?$/, 'Must be a decimal number as text');
const receiptIds = z.array(field.id).max(20);
/** Only on something new: a correction keeps the line of what it corrects. */
const fromBank = { bank_line_id: field.id.optional() };
const texts = {
  description: field.text(500).optional(),
  notes: field.text(2000).optional(),
  receipt_ids: receiptIds.optional(),
};

const transactionInput = z.strictObject({
  kind: z.enum(['expense', 'income']),
  date: field.date,
  account_id: field.id,
  splits: z.array(z.strictObject({
    category_id: field.id,
    amount_minor: field.minor,
    description: field.text(200).nullable().optional(),
  })).min(1).max(50),
  base_total_minor: field.minor.optional(),
  payee: field.text(200).optional(),
  private: z.boolean().optional(),
  receipt_tax_minor: field.signedMinor.min(0).optional(),
  items: z.array(z.strictObject({
    name: z.string().trim().min(1).max(200),
    category_id: field.id,
    quantity: decimal.default('1'),
    unit_price: decimal.nullable().optional(),
    total_minor: field.signedMinor,
  })).max(200).optional(),
  ...texts,
});

const transferInput = z.strictObject({
  date: field.date,
  from_account_id: field.id,
  to_account_id: field.id,
  amount_minor: field.minor,
  received_minor: field.minor.optional(),
  base_total_minor: field.minor.optional(),
  ...texts,
});

const recurringInput = z.strictObject({
  transaction: transactionInput.omit({ date: true, receipt_ids: true, items: true, receipt_tax_minor: true, private: true }).optional(),
  transfer: transferInput.omit({ date: true, receipt_ids: true }).optional(),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.int().min(1).max(99).default(1),
  start_date: field.date,
  end_date: field.date.nullable().default(null),
  auto_post: z.boolean(),
  paused: z.boolean().default(false),
}).refine((v) => (v.transaction === undefined) !== (v.transfer === undefined), 'Send either transaction or transfer');
const confirmInput = z.strictObject({ transaction: transactionInput.optional(), transfer: transferInput.optional() })
  .refine((v) => !(v.transaction && v.transfer), 'Send either transaction or transfer');

const details = z.strictObject({
  payee: field.text(200).nullable().optional(),
  description: field.text(500).nullable().optional(),
  notes: field.text(2000).nullable().optional(),
  receipt_ids: receiptIds.optional(),
}).refine(notEmpty, 'Nothing to change');

const journalInput = z.strictObject({
  date: field.date,
  description: field.text(500).min(1),
  notes: field.text(2000).optional(),
  lines: z.array(z.strictObject({
    account_id: field.id,
    amount_minor: field.signedMinor,
    base_minor: field.signedMinor.optional(),
    description: field.text(200).optional(),
  })).min(2).max(100),
});

const column = z.int().min(0).max(39).nullable();
const statementFile = z.strictObject({
  account_id: field.id,
  file_name: z.string().trim().min(1).max(200),
  content: z.string().min(1).max(1_500_000),
  columns: z.strictObject({
    date: column, description: column, amount: column, money_in: column, money_out: column, direction: column,
    day_order: z.enum(['dmy', 'mdy']), reversed: z.boolean(), balance: column, by_balance: z.boolean(),
  }).optional(),
});
const compare = { account_id: field.id, date: field.date };
const bankCheck = z.strictObject({ ...compare, balance_minor: field.signedMinor, waiting: z.array(field.id).max(50) });
const settle = z.strictObject({
  lines: z.array(z.strictObject({
    id: field.id, transaction_id: field.id.optional(), category_id: field.id.optional(), payee: field.text(200).optional(),
  }).refine((v) => (v.transaction_id === undefined) !== (v.category_id === undefined), 'Send either transaction_id or category_id')).min(1).max(bank.MAX_SETTLE),
});
const bankLineQuery = z.object({
  account_id: field.id.optional(), state: z.enum(['open', 'done']).default('open'), cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(50).default(50),
});

const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'Must be a month as YYYY-MM');
const period = z.object({ from: field.date, to: field.date });
const budget = z.strictObject({ month, account_id: field.id.nullable(), amount_minor: field.signedMinor.min(0).nullable() });

const accountQuery = z.object({ type: z.array(accountType).optional(), include_archived: z.enum(['true', 'false']).default('false') });
const transactionQuery = z.object({
  ...pageFields,
  kind: z.array(z.enum(['expense', 'income', 'transfer', 'payment'])).optional(),
  q: field.text(100).optional(),
});

export const books = new Hono<AppEnv>()
  // accounts
  .get('/accounts', async (c) => {
    const q = readQuery(c, accountQuery, ['type']);
    return c.json({ data: await accounts.listAccounts(scopeFor(c, 'viewer', { own: true }), { types: q.type, includeArchived: q.include_archived === 'true' }) });
  })
  .post('/accounts', async (c) => {
    const s = scopeFor(c, 'admin');
    return c.json(await accounts.createAccount(s, ...(await readWrite(c, accountCreate))), 201);
  })
  .get('/accounts/:id', async (c) => c.json(await accounts.getAccount(scopeFor(c, 'viewer', { own: true }), c.req.param('id'))))
  .patch('/accounts/:id', async (c) => {
    const s = scopeFor(c, 'admin');
    return c.json(await accounts.updateAccount(s, c.req.param('id'), await readBody(c, accountUpdate)));
  })
  .post('/accounts/:id/balance', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await accounts.setBalance(s, c.req.param('id'), ...(await readWrite(c, balance))));
  })

  .get('/summary', async (c) =>
    c.json(await getSummary(scopeFor(c, 'viewer', { own: true }), readQuery(c, period))))
  .get('/reports/income-and-spending', async (c) => c.json(await incomeAndSpending(scopeFor(c, 'viewer'), readQuery(c, period))))
  .get('/reports/net-worth', async (c) => c.json(await netWorth(scopeFor(c, 'viewer'), readQuery(c, period))))

  // budgets
  .get('/budgets', async (c) => c.json(await getBudgets(scopeFor(c, 'viewer', { own: true }), readQuery(c, z.object({ month })).month)))
  .put('/budgets', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await setBudget(s, await readBody(c, budget)));
  })
  .get('/budgets/suggestion', async (c) => {
    const s = scopeFor(c, 'viewer');
    const q = readQuery(c, z.object({ amount_minor: z.coerce.number().pipe(field.minor).optional(), income_minor: z.coerce.number().pipe(field.minor).optional(), without: z.string().max(10_000).optional() })
      .refine((q) => (q.amount_minor === undefined) !== (q.income_minor === undefined), { path: ['amount_minor'], message: 'Enter an amount' }));
    // The first phone apps send an income. Four fifths of it, so that some is left.
    return c.json(await suggestBudget(s, { amount: q.amount_minor ?? Math.floor(q.income_minor! * 0.8), without: q.without?.split(',') ?? [] }));
  })

  // recurring
  .get('/recurring', async (c) => c.json({ data: await recurring.listRecurring(scopeFor(c, 'viewer')) }))
  .post('/recurring', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await recurring.createRecurring(s, ...(await readWrite(c, recurringInput))), 201);
  })
  .get('/recurring/:id', async (c) => c.json(await recurring.getRecurring(scopeFor(c, 'viewer'), c.req.param('id'))))
  .put('/recurring/:id', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await recurring.updateRecurring(s, c.req.param('id'), await readBody(c, recurringInput)));
  })
  .delete('/recurring/:id', async (c) => {
    await recurring.deleteRecurring(scopeFor(c, 'bookkeeper'), c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/recurring/:id/dates/:date/confirm', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const [body, op] = await readWrite(c, confirmInput);
    return c.json(await recurring.confirmOccurrence(s, c.req.param('id'), c.req.param('date'), body, op), 201);
  })
  .post('/recurring/:id/dates/:date/skip', async (c) => {
    await recurring.skipOccurrence(scopeFor(c, 'bookkeeper'), c.req.param('id'), c.req.param('date'));
    return c.body(null, 204);
  })

  // transactions and transfers
  .get('/transactions', async (c) =>
    c.json(await transactions.listTransactions(scopeFor(c, 'viewer', { own: true }), readQuery(c, transactionQuery, ['kind']))))
  .post('/transactions', async (c) => {
    const s = scopeFor(c, 'bookkeeper', { own: true });
    return c.json(await transactions.createTransaction(s, ...(await readWrite(c, transactionInput.extend(fromBank)))), 201);
  })
  .get('/transactions/:id', async (c) => c.json(await transactions.getTransaction(scopeFor(c, 'viewer', { own: true }), c.req.param('id'))))
  .patch('/transactions/:id', async (c) => {
    const s = scopeFor(c, 'bookkeeper', { own: true });
    return c.json(await transactions.updateDetails(s, c.req.param('id'), await readBody(c, details)));
  })
  .delete('/transactions/:id', async (c) => {
    await transactions.voidTransaction(scopeFor(c, 'bookkeeper', { own: true }), c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/transactions/:id/replace', async (c) => {
    const s = scopeFor(c, 'bookkeeper', { own: true });
    return c.json(await transactions.replaceTransaction(s, c.req.param('id'), ...(await readWrite(c, transactionInput))), 201);
  })
  .post('/transfers', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await transactions.createTransfer(s, ...(await readWrite(c, transferInput.extend(fromBank)))), 201);
  })
  .post('/transfers/:id/replace', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await transactions.replaceTransfer(s, c.req.param('id'), ...(await readWrite(c, transferInput))), 201);
  })

  // bank statements
  .post('/bank-imports/preview', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await bank.previewStatement(s, await readBody(c, statementFile)));
  })
  .get('/bank-imports', async (c) => c.json(await bank.listImports(scopeFor(c, 'viewer'))))
  .post('/bank-imports', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await bank.importStatement(s, ...(await readWrite(c, statementFile.extend({ after: field.date.optional() })))), 201);
  })
  .delete('/bank-imports/:id', async (c) => {
    await bank.removeImport(scopeFor(c, 'bookkeeper'), c.req.param('id'));
    return c.body(null, 204);
  })
  .get('/bank-checks', async (c) => c.json({ data: await checks.listChecks(scopeFor(c, 'viewer')) }))
  .get('/bank-checks/compare', async (c) => c.json(await checks.compare(scopeFor(c, 'viewer'), readQuery(c, z.object(compare)))))
  .post('/bank-checks', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await checks.saveCheck(s, ...(await readWrite(c, bankCheck))), 201);
  })
  .get('/bank-lines', async (c) => c.json(await bank.listBankLines(scopeFor(c, 'viewer'), readQuery(c, bankLineQuery))))
  .post('/bank-lines/settle', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const [body, op] = await readWrite(c, settle);
    await bank.settleLines(s, body.lines, op);
    return c.body(null, 204);
  })
  .post('/bank-lines/:id/ignore', async (c) => {
    await bank.ignoreLine(scopeFor(c, 'bookkeeper'), c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/bank-lines/:id/reopen', async (c) => {
    await bank.reopenLine(scopeFor(c, 'bookkeeper'), c.req.param('id'));
    return c.body(null, 204);
  })

  // receipts
  .post('/receipts', async (c) => {
    const s = scopeFor(c, 'bookkeeper', { own: true });
    // Refuse early what is clearly too big; the exact limit is checked on the file itself.
    if (Number(c.req.header('content-length') ?? 0) > receipts.MAX_FILE_BYTES + 100_000) {
      throw new ApiError('too_large', 'The file is over 10 MB');
    }
    const form = await c.req.formData().catch(() => undefined);
    const file = form?.get('file');
    if (!file || typeof file === 'string') throw invalid('file', 'Send the file as multipart/form-data in the field "file"');
    const data = await file.arrayBuffer();
    const name = file.name.slice(0, 200) || 'receipt';
    const digest = await sha256(data);
    const op = await readOperation(c, [name, digest]);
    return c.json(await receipts.uploadReceipt(s, c.env.FILES, { name, data, sha256: digest }, op), 201);
  })
  .get('/receipts/:id', async (c) => c.json(await receipts.getReceipt(scopeFor(c, 'viewer', { own: true }), c.req.param('id'))))
  .get('/receipts/:id/content', async (c) => {
    const file = await receipts.openReceipt(scopeFor(c, 'viewer', { own: true }), c.env.FILES, c.req.param('id'));
    return new Response(file.body, {
      headers: {
        'content-type': file.mimeType,
        'content-length': String(file.sizeBytes),
        'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        'cache-control': 'private, max-age=3600',
        'content-security-policy': "default-src 'none'; sandbox",
      },
    });
  })

  // journal
  .get('/journal-entries', async (c) =>
    c.json(await journal.listJournalEntries(scopeFor(c, 'viewer'), readQuery(c, z.object(pageFields)))))
  .post('/journal-entries', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await journal.createJournalEntry(s, ...(await readWrite(c, journalInput))), 201);
  })
  .get('/journal-entries/:id', async (c) => c.json(await journal.getJournalEntry(scopeFor(c, 'viewer'), c.req.param('id'))))
  .post('/journal-entries/:id/reverse', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await journal.reverseJournalEntry(s, c.req.param('id'), await readOperation(c)), 201);
  });
