import { Hono } from 'hono';
import * as z from 'zod';
import { connect } from '../db/client.ts';
import { isCurrency, isTimezone } from '../lib/util.ts';
import * as repo from '../repo/entities.ts';
import { planOf } from '../repo/plans.ts';
import { closeSetup, getSetup } from '../repo/setup.ts';
import { field, readBody, readWrite, scopeFor, type AppEnv, type Ctx } from './http.ts';

const currency = z.string().refine(isCurrency, 'Not an ISO 4217 currency code');
const timezone = z.string().refine(isTimezone, 'Not an IANA timezone');
const month = z.int().min(1).max(12);

const entityCreate = z.strictObject({
  kind: z.enum(['personal', 'business']),
  name: field.name,
  country: z.string().regex(/^[A-Z]{2}$/),
  base_currency: currency,
  timezone,
  fiscal_year_start_month: month.default(7),
  starter_categories: z.boolean().default(true),
});

const notEmpty = (value: object) => Object.keys(value).length > 0;

const entityUpdate = z.strictObject({
  name: field.name.optional(),
  base_currency: currency.optional(),
  timezone: timezone.optional(),
  fiscal_year_start_month: month.optional(),
  tax_registered: z.boolean().optional(),
  tax_number: field.text(50).nullable().optional(),
  invoice_details: field.text(1000).nullable().optional(),
  locked_through: field.date.nullable().optional(),
}).refine(notEmpty, 'Nothing to change');

const role = z.enum(['owner', 'admin', 'bookkeeper', 'viewer']);
const sees = z.enum(['all', 'own']);
const invite = z.strictObject({ email: z.email().max(254), role: z.enum(['admin', 'bookkeeper', 'viewer']), sees: sees.default('all') });
const memberChange = z.strictObject({ role: role.optional(), sees: sees.optional() }).refine(notEmpty, 'Nothing to change');

const inviteToken = z.strictObject({ token: z.string().max(200) });

/** Removes the data after the response is sent. The hourly job repeats it if this is cut short. */
function purgeLater(c: Ctx, ids: string[]) {
  const db = connect(c.env.DB);
  c.executionCtx.waitUntil(Promise.all(ids.map((id) => repo.purge(c.env, db, id))));
}

export const account = new Hono<AppEnv>()
  .get('/me', async (c) => {
    const { id, email, name } = c.get('user');
    const db = c.get('db');
    const [plan, entities] = await Promise.all([planOf(db, id), repo.listEntities(db, id)]);
    return c.json({ id, email, name, plan, entities });
  })
  .delete('/me', async (c) => {
    purgeLater(c, await repo.deleteUser(c.env, c.get('db'), c.get('user').id));
    return c.body(null, 204);
  })
  .post('/entities', async (c) => {
    const [input, op] = await readWrite(c, entityCreate);
    return c.json(await repo.createEntity(c.get('db'), c.get('user').id, input, op), 201);
  })
  .post('/invites/preview', async (c) => c.json(await repo.previewInvite(c.get('db'), c.get('user'), (await readBody(c, inviteToken)).token)))
  .post('/invites/accept', async (c) => {
    const { token } = await readBody(c, inviteToken);
    return c.json(await repo.acceptInvite(c.get('db'), c.get('user'), token));
  });

export const entity = new Hono<AppEnv>()
  .get('/', async (c) => {
    const s = scopeFor(c, 'viewer', { own: true });
    return c.json(await repo.getEntity(s.db, s.userId, s.entity.id));
  })
  .patch('/', async (c) => c.json(await repo.updateEntity(scopeFor(c, 'admin'), await readBody(c, entityUpdate))))
  .delete('/', async (c) => {
    const s = scopeFor(c, 'owner', { withoutPlan: true });
    await repo.deleteEntity(s);
    purgeLater(c, [s.entity.id]);
    return c.body(null, 202);
  })
  .get('/setup', async (c) => c.json(await getSetup(scopeFor(c, 'admin'))))
  .post('/setup/close', async (c) => {
    await closeSetup(scopeFor(c, 'admin', { withoutPlan: true }));
    return c.body(null, 204);
  })
  .get('/members', async (c) => c.json({ data: await repo.listMembers(scopeFor(c, 'viewer', { own: true })) }))
  .patch('/members/:userId', async (c) => {
    // Without a plan, the books can still be handed to someone who has one.
    const s = scopeFor(c, 'admin', { withoutPlan: true });
    return c.json(await repo.updateMember(s, c.req.param('userId'), await readBody(c, memberChange)));
  })
  .delete('/members/:userId', async (c) => {
    await repo.removeMember(scopeFor(c, 'viewer', { own: true }), c.req.param('userId'));
    return c.body(null, 204);
  })
  .get('/invites', async (c) => c.json({ data: await repo.listInvites(scopeFor(c, 'admin', { withoutPlan: true })) }))
  .post('/invites', async (c) => {
    const s = scopeFor(c, 'admin');
    return c.json(await repo.createInvite(s, await readBody(c, invite), c.env), 201);
  })
  .delete('/invites/:inviteId', async (c) => {
    await repo.revokeInvite(scopeFor(c, 'admin', { withoutPlan: true }), c.req.param('inviteId'));
    return c.body(null, 204);
  });
