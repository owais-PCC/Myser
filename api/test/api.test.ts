import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { authFor } from '../src/auth.ts';
import worker, { app } from '../src/index.ts';
import { runJobs } from '../src/repo/jobs.ts';
import { exercised, isBank, isBusiness, isCard, isPlan, openBooks, operations, start, type World } from './harness.ts';

let w: World;
beforeAll(async () => {
  w = await start();
});
afterAll(() => w.stop());

const png = (tag = '') => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), tag], 'رسید 1.png', { type: 'text/html' });
const upload = (file: File) => {
  const form = new FormData();
  form.set('file', file);
  return { form };
};
const spend = (b: { cash: string; food: string }, over = {}) => ({
  kind: 'expense', date: '2026-12-10', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: 100 }], ...over,
});

describe('sign-in', () => {
  test('sessions are required and forged tokens fail', async () => {
    const me = await w.signUp();
    expect((await w.request(null, 'GET', '/me')).status).toBe(401);
    expect((await w.request('nonsense', 'GET', '/me')).status).toBe(401);
    const [{ token }] = await w.sql('SELECT token FROM auth_session WHERE user_id = ?', me.id) as any;
    expect((await w.request(token, 'GET', '/me')).status).toBe(401); // the unsigned value from the database
    expect(await me.ok('GET', '/me')).toEqual({ id: me.id, email: me.email, name: me.name, plan: { status: 'super', plan: null, ends_at: null, card: null }, entities: [] });
    await w.sql('UPDATE auth_session SET expires_at = 1000 WHERE user_id = ?', me.id);
    expect((await me.call('GET', '/me')).status).toBe(401);
  });

  test('a cookie works from the web app and not from another site', async () => {
    const me = await w.signUp();
    const cookie = `myser.session_token=${encodeURIComponent(me.token)}`;
    const body = { kind: 'personal', name: 'X', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi' };
    const post = (headers: Record<string, string>) => w.request(null, 'POST', '/invites/accept', { body: { token: 'x' }, headers: { cookie, ...headers } });
    expect((await w.request(null, 'GET', '/me', { headers: { cookie } })).status).toBe(200);
    const from = async (headers: Record<string, string>) => (await app.fetch(new Request('http://localhost:8787/v1/entities', {
      method: 'POST', body: JSON.stringify(body), headers: { cookie, 'idempotency-key': crypto.randomUUID(), ...headers },
    }), w.env)).status;
    expect(await from({ origin: 'http://localhost:5173' })).toBe(201);
    expect(await from({ origin: 'https://evil.example' })).toBe(403);
    expect(await from({})).toBe(403);
    expect((await post({ origin: 'http://localhost:5173' })).status).toBe(404);
  });

  test('Better Auth is mounted, with only configured providers', async () => {
    const get = (path: string) => app.fetch(new Request(`http://localhost:8787${path}`), w.env);
    expect((await get('/auth/ok')).status).toBe(200);
    const social = (env: object) => app.fetch(new Request('http://localhost:8787/auth/sign-in/social', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: JSON.stringify({ provider: 'google', callbackURL: 'http://localhost:5173/' }),
    }), { ...w.env, ...env });
    expect((await social({})).status).toBe(404);
    const reply = await social({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
    expect(((await reply.json()) as any).url).toContain('accounts.google.com');
  });
});

test('email sign-in exists only on localhost', async () => {
  const signUp = (env: object, origin: string) => app.fetch(new Request(`${origin}/auth/sign-up/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
    body: JSON.stringify({ name: 'L', email: `${crypto.randomUUID()}@example.com`, password: 'password123' }),
  }), { ...w.env, ...env });
  const local = await signUp({}, 'http://localhost:8787');
  expect(local.status).toBe(200);
  expect(local.headers.get('set-auth-token')).toBeTruthy();
  expect((await signUp({ API_ORIGIN: 'https://api.example.com' }, 'https://api.example.com')).status).toBe(400);
});

test('Better Auth can store a Google user and open a session', async () => {
  const { internalAdapter } = await authFor(w.env).$context;
  const { user } = await internalAdapter.createOAuthUser(
    { name: 'G', email: 'g@example.com', emailVerified: true },
    { providerId: 'google', accountId: 'g-1', accessToken: 'a', scope: 'email' },
  );
  const session = await internalAdapter.createSession(user.id);
  expect((await internalAdapter.findSession(session.token))?.user.email).toBe('g@example.com');
  await internalAdapter.createVerificationValue({ identifier: 'state', value: 'v', expiresAt: new Date(Date.now() + 1000) });
  expect((await internalAdapter.findVerificationValue('state'))?.value).toBe('v');
});

describe('entities', () => {
  test('creating, updating and the fixed currency', async () => {
    const me = await w.signUp();
    const b = await openBooks(me, { base_currency: 'AUD', country: 'AU', timezone: 'Australia/Sydney' });
    expect(b.entity).toMatchObject({ role: 'owner', base_currency: 'AUD', fiscal_year_start_month: 7, locked_through: null });
    expect(await me.ok('PATCH', b.at, { base_currency: 'PKR', name: 'New' })).toMatchObject({ base_currency: 'PKR', name: 'New' });
    expect((await me.ok('GET', `${b.at}/accounts/${b.cash}`)).currency).toBe('PKR');
    await me.ok('POST', `${b.at}/transactions`, spend(b));
    expect((await me.call('PATCH', b.at, { body: { base_currency: 'AUD' } })).body.code).toBe('currency_fixed');
    await me.ok('PATCH', b.at, { base_currency: 'PKR', tax_registered: true });
    for (const bad of [{ base_currency: 'XXQ' }, { timezone: 'Mars/Base' }, { name: ' ' }, {}]) {
      expect((await me.call('PATCH', b.at, { body: bad })).status).toBe(422);
    }
    const plain = await openBooks(me, { starter_categories: true, name: 'Two' });
    expect(plain.entity.name).toBe('Two');
    expect((await me.ok('GET', '/me')).entities).toHaveLength(2);
  });

  test('strangers see 404 everywhere', async () => {
    const [me, stranger] = [await w.signUp(), await w.signUp()];
    const b = await openBooks(me);
    for (const { method, path } of operations.filter((o) => o.path.startsWith('/entities/'))) {
      const url = path.replace('{entityId}', b.entity.id).replace(/\{\w+\}/g, b.cash);
      const reply = await stranger.call(method.toUpperCase(), url, ['post', 'patch', 'put'].includes(method) ? { body: {} } : {});
      expect([method, path, reply.status]).toEqual([method, path, 404]);
    }
  });

  test('roles', async () => {
    const owner = await w.signUp();
    const b = await openBooks(owner);
    const join = async (role: string) => {
      const user = await w.signUp();
      const { url } = await owner.ok('POST', `${b.at}/invites`, { email: user.email.toUpperCase(), role });
      expect((await user.ok('POST', '/invites/accept', { token: url.split('#')[1] })).role).toBe(role);
      return user;
    };
    const [admin, keeper, viewer] = [await join('admin'), await join('bookkeeper'), await join('viewer')];
    const status = async (u: typeof owner, method: string, path: string, body?: unknown) => (await u.call(method, b.at + path, { body })).status;

    expect(await status(viewer, 'GET', '/transactions')).toBe(200);
    expect(await status(viewer, 'POST', '/transactions', spend(b))).toBe(403);
    expect(await status(keeper, 'POST', '/transactions', spend(b))).toBe(201);
    const { date, ...repeat } = spend(b);
    const rule = { transaction: repeat, frequency: 'monthly', start_date: '2999-01-01', auto_post: true };
    expect(await status(viewer, 'POST', '/recurring', rule)).toBe(403);
    expect(await status(keeper, 'POST', '/recurring', rule)).toBe(201);
    const budget = { month: '2026-12', account_id: null, amount_minor: 5 };
    expect(await status(viewer, 'PUT', '/budgets', budget)).toBe(403);
    expect(await status(keeper, 'PUT', '/budgets', budget)).toBe(200);
    expect(await status(keeper, 'POST', '/accounts', { type: 'expense', subtype: 'category', name: 'X' })).toBe(403);
    expect(await status(admin, 'POST', '/accounts', { type: 'expense', subtype: 'category', name: 'X' })).toBe(201);
    expect(await status(keeper, 'PATCH', '', { locked_through: '2026-01-01' })).toBe(403);
    expect(await status(keeper, 'GET', '/invites')).toBe(403);
    expect(await status(admin, 'DELETE', '')).toBe(403);
    expect(await status(admin, 'PATCH', `/members/${admin.id}`, { role: 'owner' })).toBe(403);
    expect(await status(admin, 'PATCH', `/members/${owner.id}`, { role: 'viewer' })).toBe(403);
    expect(await status(admin, 'DELETE', `/members/${owner.id}`)).toBe(403);
    expect(await status(keeper, 'DELETE', `/members/${viewer.id}`)).toBe(403);
    expect((await owner.ok('GET', `${b.at}/members`)).data).toHaveLength(4);

    expect((await owner.call('PATCH', `${b.at}/members/${owner.id}`, { body: { role: 'admin' } })).body.code).toBe('sole_owner');
    expect((await owner.call('DELETE', `${b.at}/members/${owner.id}`)).body.code).toBe('sole_owner');
    expect((await owner.call('DELETE', '/me')).body.code).toBe('sole_owner');
    await owner.ok('PATCH', `${b.at}/members/${admin.id}`, { role: 'owner' });
    // Two owners stepping down at once must leave one.
    const leaving = await Promise.all([owner, admin].map((u) => u.call('DELETE', `${b.at}/members/${u.id}`)));
    expect(leaving.map((r) => r.status).sort()).toEqual([204, 409]);
    expect(await status(viewer, 'DELETE', `/members/${viewer.id}`)).toBe(204);
    expect(await status(viewer, 'GET', '')).toBe(404);
  });

  test('invites are for one person, once, for a limited time', async () => {
    const [owner, guest, other, unverified] = [await w.signUp(), await w.signUp(), await w.signUp(), await w.signUp('unverified', false)];
    const b = await openBooks(owner);
    const make = async (email: string) => {
      const r = await owner.ok('POST', `${b.at}/invites`, { email, role: 'viewer' });
      return { id: r.invite.id, token: r.url.split('#')[1] as string };
    };
    const accept = async (u: typeof guest, token: string) => {
      const r = await u.call('POST', '/invites/accept', { body: { token } });
      return r.body.code ?? r.status;
    };
    const first = await make(guest.email);
    const preview = (u: typeof guest, token: string) => u.call('POST', '/invites/preview', { body: { token } });
    expect((await preview(other, first.token)).body.code).toBe('email_mismatch');
    expect((await preview(guest, first.token)).body).toMatchObject({ entity_name: b.entity.name, role: 'viewer' });
    expect(await accept(other, first.token)).toBe('email_mismatch');
    expect(await accept(unverified, (await make(unverified.email)).token)).toBe('email_mismatch');
    expect(await accept(guest, first.token)).toBe(200);
    expect(await accept(guest, first.token)).toBe('not_found');
    expect((await preview(guest, first.token)).status).toBe(404);
    expect((await owner.call('POST', `${b.at}/invites`, { body: { email: guest.email, role: 'admin' } })).body.code).toBe('already_member');
    const late = await make(other.email);
    await w.sql(`UPDATE entity_invites SET expires_at = '2020-01-01' WHERE id = ?`, late.id);
    expect(await accept(other, late.token)).toBe('invite_expired');
    const replaced = await make(other.email);
    const revoked = await make(other.email.toUpperCase());
    expect(await accept(other, replaced.token)).toBe('not_found');
    expect((await owner.ok('GET', `${b.at}/invites`)).data.map((i: any) => i.id)).toContain(revoked.id);
    await owner.ok('DELETE', `${b.at}/invites/${revoked.id}`);
    expect(await accept(other, revoked.token)).toBe('not_found');
    expect(await w.sql('SELECT id FROM entity_invites WHERE token_hash = ?', revoked.token)).toEqual([]);
  });

  test('an invite ends with the right to invite of who made it', async () => {
    const [owner, admin, friend] = [await w.signUp(), await w.signUp(), await w.signUp()];
    const b = await openBooks(owner);
    const invite = async (by: typeof owner, email: string, role: string) => (await by.ok('POST', `${b.at}/invites`, { email, role })).url.split('#')[1];
    await admin.ok('POST', '/invites/accept', { token: await invite(owner, admin.email, 'admin') });
    const token = await invite(admin, friend.email, 'admin');
    expect((await owner.ok('GET', `${b.at}/invites`)).data).toHaveLength(1);
    await owner.ok('PATCH', `${b.at}/members/${admin.id}`, { role: 'viewer' });
    expect((await friend.call('POST', '/invites/accept', { body: { token } })).status).toBe(404);
    await owner.ok('DELETE', `${b.at}/members/${admin.id}`);
    expect((await friend.call('POST', '/invites/accept', { body: { token } })).status).toBe(404);
    expect((await owner.ok('GET', `${b.at}/invites`)).data).toEqual([]);
  });
});

describe('accounts', () => {
  test('creating, updating, archiving', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const create = (body: object) => me.call('POST', `${b.at}/accounts`, { body });
    expect((await create({ type: 'expense', subtype: 'category', name: 'Lunch', parent_id: b.food, code: '610' })).body).toMatchObject({ parent_id: b.food, currency: 'PKR' });
    expect((await create({ type: 'expense', subtype: 'category', name: 'B', code: '610' })).body.code).toBe('code_taken');
    expect((await create({ type: 'expense', subtype: 'bank', name: 'B' })).body.errors[0].path).toBe('subtype');
    expect((await create({ type: 'expense', subtype: 'category', name: 'B', currency: 'AUD' })).body.errors[0].path).toBe('currency');
    expect((await create({ type: 'income', subtype: 'category', name: 'B', parent_id: b.food })).body.errors[0].path).toBe('parent_id');
    const path = `${b.at}/accounts/${b.food}`;
    expect(await me.ok('PATCH', path, { name: 'Khana', archived: true })).toMatchObject({ name: 'Khana', archived: true, icon: '🍔' });
    expect((await me.call('POST', `${b.at}/transactions`, { body: spend(b) })).body.code).toBe('account_archived');
    const names = async (q = '') => (await me.ok('GET', `${b.at}/accounts${q}`)).data.map((a: any) => a.name);
    expect(await names('?type=expense')).not.toContain('Khana');
    expect(await names('?type=expense&include_archived=true')).toContain('Khana');
    expect(new Set((await me.ok('GET', `${b.at}/accounts?type=income&type=asset`)).data.map((a: any) => a.type))).toEqual(new Set(['asset', 'income']));
    await me.ok('PATCH', path, { archived: false });
    expect((await me.call('PATCH', `${b.at}/accounts/${b.id('Opening balances')}`, { body: { archived: true } })).body.code).toBe('system_account');
  });
});

describe('receipts', () => {
  test('upload, download, duplicates and limits', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const receipt = await me.ok('POST', `${b.at}/receipts`, undefined, upload(png('a')));
    expect(receipt).toMatchObject({ file_name: 'رسید 1.png', mime_type: 'image/png', size_bytes: 9, duplicate_of_id: null });
    const file = await me.call('GET', `${b.at}/receipts/${receipt.id}/content`);
    expect([file.headers.get('content-type'), file.raw.byteLength]).toEqual(['image/png', 9]);
    expect(file.headers.get('content-security-policy')).toContain('sandbox');
    // Only once the first one is saved with an entry.
    expect((await me.ok('POST', `${b.at}/receipts`, undefined, upload(png('a')))).duplicate_of_id).toBeNull();
    await me.ok('POST', `${b.at}/transactions`, { kind: 'expense', date: '2026-10-01', account_id: b.cash, splits: [{ category_id: b.food, amount_minor: 100 }], receipt_ids: [receipt.id] });
    expect((await me.ok('POST', `${b.at}/receipts`, undefined, upload(png('a')))).duplicate_of_id).toBe(receipt.id);
    expect((await me.call('POST', `${b.at}/receipts`, upload(new File(['<html>'], 'x.png', { type: 'image/png' })))).status).toBe(422);
    expect((await me.call('POST', `${b.at}/receipts`, { body: {} })).status).toBe(422);
    expect((await me.call('POST', `${b.at}/receipts`, upload(png('x'.repeat(10 * 1024 * 1024))))).status).toBe(413);
    const key = crypto.randomUUID();
    const twice = await Promise.all([1, 2].map(() => me.ok('POST', `${b.at}/receipts`, undefined, { ...upload(png('b')), key })));
    expect(twice[0].id).toBe(twice[1].id);
    expect((await w.env.FILES.list({ prefix: b.entity.id })).objects).toHaveLength(4);
  });

  test('receipts follow a correction', async () => {
    const me = await w.signUp();
    const [b, other] = [await openBooks(me), await openBooks(me, { name: 'Other' })];
    const [r1, r2] = [await me.ok('POST', `${b.at}/receipts`, undefined, upload(png('1'))), await me.ok('POST', `${b.at}/receipts`, undefined, upload(png('2')))];
    const ids = (t: any) => t.receipts.map((r: any) => r.id);
    const tx = await me.ok('POST', `${b.at}/transactions`, spend(b, { receipt_ids: [r1.id, r1.id] }));
    expect(ids(tx)).toEqual([r1.id]);
    const kept = await me.ok('POST', `${b.at}/transactions/${tx.id}/replace`, spend(b));
    expect(ids(kept)).toEqual([r1.id]);
    expect(ids(await me.ok('GET', `${b.at}/transactions/${tx.id}`))).toEqual([]);
    const changed = await me.ok('POST', `${b.at}/transactions/${kept.id}/replace`, spend(b, { receipt_ids: [r2.id] }));
    expect(ids(changed)).toEqual([r2.id]);
    expect(ids(await me.ok('PATCH', `${b.at}/transactions/${changed.id}`, { receipt_ids: [r1.id, r2.id] }))).toEqual([r1.id, r2.id]);
    const foreign = await me.ok('POST', `${other.at}/receipts`, undefined, upload(png('3')));
    expect((await me.call('POST', `${b.at}/transactions`, { body: spend(b, { receipt_ids: [foreign.id] }) })).body.errors[0].path).toBe('receipt_ids.0');
    expect((await me.call('GET', `${b.at}/receipts/${foreign.id}`)).status).toBe(404);
  });

  test('only old, unattached uploads are cleaned up', async () => {
    const me = await w.signUp();
    const b = await openBooks(me);
    const make = async (tag: string) => (await me.ok('POST', `${b.at}/receipts`, undefined, upload(png(tag)))).id as string;
    const [a, c, d] = [await make('old'), await make('attached'), await make('recent')];
    await me.ok('POST', `${b.at}/transactions`, spend(b, { receipt_ids: [c] }));
    await w.sql(`UPDATE files SET created_at = '2020-01-01' WHERE id IN (?, ?)`, a, c);
    await runJobs(w.env);
    const status = async (id: string) => (await me.call('GET', `${b.at}/receipts/${id}/content`)).status;
    expect([await status(a), await status(c), await status(d)]).toEqual([404, 200, 200]);
  });
});

describe('deletion', () => {
  const TABLES = ['bank_checks', 'bank_imports', 'bank_lines', 'recurring_rules', 'recurring_occurrences', 'budgets', 'attachments', 'entry_items', 'journal_lines', 'journal_entries', 'files', 'accounts', 'entity_members', 'entity_invites', 'operations', 'audit_log'];
  const fill = async (me: Awaited<ReturnType<World['signUp']>>, name: string) => {
    const b = await openBooks(me, { name });
    const r = await me.ok('POST', `${b.at}/receipts`, undefined, upload(png(name)));
    const tx = await me.ok('POST', `${b.at}/transactions`, spend(b, { receipt_ids: [r.id], items: [{ name: 'i', category_id: b.food, total_minor: 100 }] }));
    await me.ok('POST', `${b.at}/transactions/${tx.id}/replace`, spend(b));
    await me.ok('POST', `${b.at}/invites`, { email: 'a@example.com', role: 'viewer' });
    const { date, ...rent } = spend(b);
    await me.ok('POST', `${b.at}/recurring`, { transaction: rent, frequency: 'yearly', start_date: date, auto_post: true });
    await me.ok('PUT', `${b.at}/budgets`, { month: '2026-12', account_id: b.food, amount_minor: 1 });
    const file = { account_id: b.cash, file_name: 'a.csv', content: btoa(`2026-12-01,Shop,-1.00\n2026-12-02,Shop,-2.00`) };
    await me.ok('POST', `${b.at}/bank-imports`, file);
    const { data: [line] } = await me.ok('GET', `${b.at}/bank-lines`);
    await me.ok('POST', `${b.at}/bank-lines/settle`, { lines: [{ id: line.id, category_id: b.food }] });
    await me.ok('POST', `${b.at}/bank-checks`, { account_id: await b.add('liability', 'credit_card', 'Card'), date: '2026-12-02', balance_minor: 0, waiting: [] });
    return b;
  };
  const left = async (entityId: string) => {
    const counts = await Promise.all(TABLES.map((t) => w.sql(`SELECT COUNT(*) n FROM ${t} WHERE entity_id = ?`, entityId)));
    return counts.reduce((a, c) => a + c[0].n, 0) + (await w.env.FILES.list({ prefix: entityId })).objects.length;
  };

  test('deleting an entity removes everything of it and nothing else', async () => {
    const me = await w.signUp();
    const [b, keep] = [await fill(me, 'gone'), await fill(me, 'keep')];
    const before = await left(keep.entity.id);
    expect((await me.call('DELETE', b.at)).status).toBe(202);
    expect((await me.call('GET', b.at)).status).toBe(404);
    await w.settle();
    expect([await left(b.entity.id), await left(keep.entity.id)]).toEqual([0, before]);
  });

  test('the hourly job finishes an interrupted deletion', async () => {
    const me = await w.signUp();
    const b = await fill(me, 'half');
    await w.sql(`UPDATE entities SET status = 'purging' WHERE id = ?`, b.entity.id);
    await runJobs(w.env);
    expect(await left(b.entity.id)).toBe(0);
  });

  test('deleting a login', async () => {
    const [me, partner] = [await w.signUp(), await w.signUp()];
    const [own, shared] = [await fill(me, 'own'), await fill(partner, 'shared')];
    const { url } = await partner.ok('POST', `${shared.at}/invites`, { email: me.email, role: 'bookkeeper' });
    await me.ok('POST', '/invites/accept', { token: url.split('#')[1] });
    await me.ok('POST', `${shared.at}/transactions`, spend(shared));
    expect((await me.call('DELETE', '/me')).status).toBe(204);
    await w.settle();
    expect((await me.call('GET', '/me')).status).toBe(401);
    expect(await left(own.entity.id)).toBe(0);
    // The one from fill(), those its recurring rule and its bank statement added, and the one just made by the person who left.
    expect((await partner.ok('GET', `${shared.at}/transactions`)).data).toHaveLength(4);
  });
});

test('unexpected errors stay private', async () => {
  const me = await w.signUp();
  const broken = { ...w.env, DB: { prepare() { throw new Error('secret detail'); } } } as any;
  const reply = await worker.fetch!(new Request('http://localhost:8787/v1/me', { headers: { authorization: `Bearer ${me.token}` } }) as any, broken, {} as any);
  expect(reply.status).toBe(500);
  expect(await reply.text()).not.toContain('secret');
});

test('browsers may use every method in the contract', async () => {
  const reply = await app.fetch(new Request('http://localhost:8787/v1/me', {
    method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'PUT' },
  }), w.env);
  const allowed = reply.headers.get('access-control-allow-methods')!.split(',').map((m) => m.trim().toLowerCase());
  expect([...new Set(operations.map((o) => o.method))].filter((m) => !allowed.includes(m))).toEqual([]);
});

test('every other operation in the contract was exercised', () => {
  const mine = operations.filter((o) => !isBusiness(o) && !isBank(o) && !isPlan(o) && !isCard(o)).map((o) => o.id).filter((id) => !exercised.has(id));
  expect(mine).toEqual([]);
});
