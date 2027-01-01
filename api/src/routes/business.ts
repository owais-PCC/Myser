// Contacts, tax rates, invoices, bills, payments and the business reports of one entity.
import { Hono } from 'hono';
import * as z from 'zod';
import { agedReport, balanceSheet, taxReport, trialBalance } from '../repo/business-reports.ts';
import * as contacts from '../repo/contacts.ts';
import * as documents from '../repo/documents.ts';
import * as estimates from '../repo/estimates.ts';
import { invalid } from '../lib/errors.ts';
import * as tax from '../repo/tax.ts';
import { field, pageFields, readBody, readQuery, readWrite, scopeFor, type AppEnv } from './http.ts';

const notEmpty = (value: object) => Object.keys(value).length > 0;

const contactFields = {
  is_customer: z.boolean().optional(),
  is_vendor: z.boolean().optional(),
  email: z.email().max(254).nullable().optional(),
  phone: field.text(50).nullable().optional(),
  address: field.text(500).nullable().optional(),
  tax_number: field.text(50).nullable().optional(),
  payment_terms_days: z.int().min(0).max(365).nullable().optional(),
  notes: field.text(2000).nullable().optional(),
};
const contactInput = z.strictObject({ name: field.name, ...contactFields });
const contactUpdate = z.strictObject({ name: field.name.optional(), ...contactFields, archived: z.boolean().optional() }).refine(notEmpty, 'Nothing to change');

const taxRateInput = z.strictObject({
  name: field.text(50).min(1),
  rate_ppm: z.int().min(0).max(1_000_000),
  treatment: z.enum(['taxable', 'zero_rated', 'exempt']),
});
const taxRateUpdate = z.strictObject({ name: field.text(50).min(1).optional(), archived: z.boolean().optional() }).refine(notEmpty, 'Nothing to change');

const documentType = z.enum(['invoice', 'bill', 'credit_note', 'vendor_credit', 'estimate']);
const documentFields = {
  type: documentType,
  contact_id: field.id,
  number: field.text(50).nullable().optional(),
  issue_date: field.date,
  due_date: field.date.optional(),
  corrects_id: field.id.nullable().optional(),
  tax_inclusive: z.boolean().default(false),
  notes: field.text(2000).nullable().optional(),
  lines: z.array(z.strictObject({
    description: field.text(500).min(1),
    quantity: z.string().regex(/^[0-9]{1,9}(\.[0-9]{1,6})?$/, 'Must be a decimal number as text').default('1'),
    unit_price: z.string().regex(/^-?[0-9]{1,12}(\.[0-9]{1,6})?$/, 'Must be a decimal number as text'),
    account_id: field.id,
    tax_rate_id: field.id.nullable().optional(),
  })).min(1).max(50),
};
const revision = z.int().min(1);
const documentInput = z.strictObject({ ...documentFields, estimate_id: field.id.nullable().optional() });
const documentUpdate = z.strictObject({ ...documentFields, revision });
const documentQuery = z.object({
  type: documentType,
  state: z.enum([...documents.DOCUMENT_FILTERS, ...estimates.ESTIMATE_FILTERS]).optional(),
  contact_id: field.id.optional(),
  q: field.text(100).optional(),
  cursor: pageFields.cursor,
  limit: pageFields.limit,
});

const settled = z.array(z.strictObject({ document_id: field.id, amount_minor: field.minor })).min(1).max(50);
const paymentInput = z.strictObject({
  bank_line_id: field.id.optional(),
  date: field.date,
  account_id: field.id,
  documents: settled,
  notes: field.text(2000).optional(),
});

const onDate = z.object({ date: field.date });

const among = <S extends string>(states: readonly S[], state: string | undefined): S | undefined => {
  if (state !== undefined && !states.includes(state as S)) throw invalid('state', `Must be one of ${states.join(', ')}`);
  return state as S | undefined;
};

export const business = new Hono<AppEnv>()
  .get('/contacts', async (c) => c.json({ data: await contacts.listContacts(scopeFor(c, 'viewer')) }))
  .post('/contacts', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await contacts.createContact(s, ...(await readWrite(c, contactInput))), 201);
  })
  .patch('/contacts/:id', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await contacts.updateContact(s, c.req.param('id'), await readBody(c, contactUpdate)));
  })

  .get('/tax-rates', async (c) => c.json(await tax.listTaxRates(scopeFor(c, 'viewer'))))
  .post('/tax-rates', async (c) => {
    const s = scopeFor(c, 'admin');
    return c.json(await tax.createTaxRate(s, ...(await readWrite(c, taxRateInput))), 201);
  })
  .patch('/tax-rates/:id', async (c) => {
    const s = scopeFor(c, 'admin');
    return c.json(await tax.updateTaxRate(s, c.req.param('id'), await readBody(c, taxRateUpdate)));
  })

  // Estimates are kept apart from what is in the ledger, but the apps see them as one more kind of document.
  .get('/documents', async (c) => {
    const s = scopeFor(c, 'viewer');
    const { type, state, ...q } = readQuery(c, documentQuery);
    return c.json(type === 'estimate' ? await estimates.listEstimates(s, { ...q, state: among(estimates.ESTIMATE_FILTERS, state) })
      : await documents.listDocuments(s, { ...q, type, state: among(documents.DOCUMENT_FILTERS, state) }));
  })
  .post('/documents', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const [{ type, ...body }, op] = await readWrite(c, documentInput);
    return c.json(type === 'estimate' ? await estimates.createEstimate(s, { ...body, type }, op) : await documents.createDocument(s, { ...body, type }, op), 201);
  })
  .get('/documents/:id', async (c) => {
    const s = scopeFor(c, 'viewer');
    return c.json((await estimates.getEstimate(s, c.req.param('id'))) ?? (await documents.getDocument(s, c.req.param('id'))));
  })
  .put('/documents/:id', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const { type, ...body } = await readBody(c, documentUpdate);
    return c.json(type === 'estimate' ? await estimates.updateEstimate(s, c.req.param('id'), { ...body, type }) : await documents.updateDocument(s, c.req.param('id'), { ...body, type }));
  })
  .delete('/documents/:id', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    if (!(await estimates.deleteEstimate(s, c.req.param('id')))) await documents.deleteDraft(s, c.req.param('id'));
    return c.body(null, 204);
  })
  .put('/documents/:id/answer', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const { answer } = await readBody(c, z.strictObject({ answer: z.enum(['accepted', 'declined']).nullable() }));
    return c.json(await estimates.answerEstimate(s, c.req.param('id'), answer));
  })
  .post('/documents/:id/issue', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const [body, op] = await readWrite(c, z.strictObject({ revision }));
    return c.json(await documents.issueDocument(s, c.req.param('id'), body.revision, op));
  })
  .post('/documents/:id/void', async (c) => c.json(await documents.voidDocument(scopeFor(c, 'bookkeeper'), c.req.param('id'))))

  .post('/documents/:id/applications', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    const [body, op] = await readWrite(c, z.strictObject({ documents: settled }));
    return c.json(await documents.applyCredit(s, c.req.param('id'), body.documents, op));
  })
  .delete('/documents/:id/applications/:documentId', async (c) => {
    await documents.removeCredit(scopeFor(c, 'bookkeeper'), c.req.param('id'), c.req.param('documentId'));
    return c.body(null, 204);
  })

  .post('/payments', async (c) => {
    const s = scopeFor(c, 'bookkeeper');
    return c.json(await documents.createPayment(s, ...(await readWrite(c, paymentInput))), 201);
  })

  .get('/reports/balance-sheet', async (c) => c.json(await balanceSheet(scopeFor(c, 'viewer'), readQuery(c, onDate).date)))
  .get('/reports/trial-balance', async (c) => c.json(await trialBalance(scopeFor(c, 'viewer'), readQuery(c, onDate).date)))
  .get('/reports/tax', async (c) => c.json(await taxReport(scopeFor(c, 'viewer'), readQuery(c, z.object({ from: field.date, to: field.date })))))
  .get('/reports/aged', async (c) => c.json(await agedReport(scopeFor(c, 'viewer'), readQuery(c, z.object({ type: z.enum(['invoice', 'bill']), date: field.date })))));
