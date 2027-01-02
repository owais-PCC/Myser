import { Hono } from 'hono';
import * as z from 'zod';
import { PLAN_IDS } from '../ledger/plans.ts';
import { cardMode } from '../lib/stripe.ts';
import * as cards from '../repo/cards.ts';
import * as repo from '../repo/plans.ts';
import { field, readBody, readQuery, readWrite, type AppEnv } from './http.ts';

const planId = z.enum(PLAN_IDS);
const currency = z.enum(['USD', 'PKR']);
const time = z.iso.datetime();

const payment = z.strictObject({
  plan: planId,
  period: z.enum(['month', 'year']),
  currency,
  method_id: field.id.nullable().optional(),
  reference: field.text(200).nullable().optional(),
});
const cardOrder = z.strictObject({ plan: planId, period: z.enum(['month', 'year']) });
const userChange = z.strictObject({
  super_user: z.boolean().optional(),
  plan: planId.optional(),
  paid_until: time.nullable().optional(),
  trial_ends_at: time.optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const method = z.strictObject({ name: field.name, details: field.text(1000).min(1), currency });
const cursor = z.coerce.number().int().min(0).max(1_000_000).default(0);

/** The user's own plan. */
export const plan = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await repo.planPage(c.get('db'), c.get('user').id, cardMode(c.env))))
  .post('/trial', async (c) => c.json(await repo.chooseTrial(c.get('db'), c.get('user').id, (await readBody(c, z.strictObject({ plan: planId }))).plan)))
  .post('/payments', async (c) => {
    const [input, op] = await readWrite(c, payment);
    return c.json(await repo.askForPlan(c.get('db'), c.get('user').id, input, op), 201);
  })
  .post('/payments/:id/withdraw', async (c) => {
    await repo.withdrawPayment(c.get('db'), c.get('user').id, c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/card', async (c) => c.json(await cards.checkout(c.env, c.get('db'), c.get('user'), await readBody(c, cardOrder.extend({ currency })))))
  .post('/card/change', async (c) => {
    const { preview = false, ...order } = await readBody(c, cardOrder.extend({ preview: z.boolean().optional() }));
    return c.json(await cards.changeCardPlan(c.env, c.get('db'), c.get('user').id, order, preview));
  })
  .post('/card/refresh', async (c) => {
    await cards.refreshCard(c.env, c.get('db'), c.get('user').id);
    return c.body(null, 204);
  })
  .post('/card/portal', async (c) => c.json(await cards.portal(c.env, c.get('db'), c.get('user').id)));

/** Only for super users. Shows who uses Myserly and what they paid, never what is in their books. */
export const admin = new Hono<AppEnv>()
  .use(async (c, next) => {
    await repo.requireSuper(c.get('db'), c.get('user').id);
    await next();
  })
  .get('/overview', async (c) => c.json(await repo.overview(c.get('db'))))
  .get('/users', async (c) => c.json(await repo.listUsers(c.get('db'), readQuery(c, z.object({ q: field.text(100).optional(), status: z.enum(repo.STATUSES).optional(), cursor })))))
  .get('/users/:id', async (c) => c.json(await repo.getUser(c.get('db'), c.req.param('id'))))
  .patch('/users/:id', async (c) => c.json(await repo.changeUser(c.get('db'), c.get('user').id, c.req.param('id'), await readBody(c, userChange))))
  .get('/payments', async (c) => c.json(await repo.listPayments(c.get('db'), readQuery(c, z.object({ status: z.enum(['waiting', 'received', 'declined', 'refunded', 'withdrawn']).optional(), cursor })))))
  .post('/payments/:id/decide', async (c) => {
    const { decision } = await readBody(c, z.strictObject({ decision: z.enum(['received', 'declined', 'refunded']) }));
    return c.json(await repo.decide(c.get('db'), c.get('user').id, c.req.param('id'), decision));
  })
  .get('/card', async (c) => c.json(await cards.cardSetup(c.env)))
  .post('/card', async (c) => c.json(await cards.connectCards(c.env)))
  .post('/pay-methods', async (c) => c.json(await repo.saveMethod(c.get('db'), c.get('user').id, await readBody(c, method)), 201))
  .put('/pay-methods/:id', async (c) => c.json(await repo.saveMethod(c.get('db'), c.get('user').id, await readBody(c, method), c.req.param('id'))))
  .delete('/pay-methods/:id', async (c) => {
    await repo.removeMethod(c.get('db'), c.get('user').id, c.req.param('id'));
    return c.body(null, 204);
  });
