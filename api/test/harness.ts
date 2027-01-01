// Runs the real app against local D1 and R2, and checks every successful request and every
// response against docs/openapi.yaml, so the code and the contract cannot drift apart.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { serializeSignedCookie } from 'better-call';
import { getPlatformProxy } from 'wrangler';
import { parse } from 'yaml';
import { app } from '../src/index.ts';
import type { Env } from '../src/env.ts';

type Json = any;

const SECRET = 'test-secret-test-secret-test-secret';
const spec: Json = parse(readFileSync(join(import.meta.dirname, '../../docs/openapi.yaml'), 'utf8'));

// Make undocumented fields an error.
(function close(node: Json) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'object' && node.properties) node.additionalProperties = false;
  Object.values(node).forEach(close);
})(spec);

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema(spec, 'spec');

const validators = new Map<string, ValidateFunction>();
function check(pointer: string[], value: unknown, what: string) {
  const ref = `spec#/${pointer.map((p) => encodeURIComponent(p.replace(/~/g, '~0').replace(/\//g, '~1'))).join('/')}`;
  if (!validators.has(ref)) validators.set(ref, ajv.compile({ $ref: ref }));
  const validate = validators.get(ref)!;
  if (!validate(value)) throw new Error(`${what} breaks the contract: ${ajv.errorsText(validate.errors)}\n${JSON.stringify(value)}`);
}

export const operations: { method: string; path: string; id: string }[] = Object.entries<Json>(spec.paths).flatMap(([path, item]) =>
  Object.keys(item).filter((k) => k !== 'parameters').map((method) => ({ method, path, id: item[method].operationId })));
/** Covered by bank.test.ts. */
export const isBank = (o: { path: string }) => /\/bank-/.test(o.path);
/** Covered by cards.test.ts. */
export const isCard = (o: { path: string }) => /^\/(plan|admin)\/card(\/|$)/.test(o.path);
/** Covered by plans.test.ts. */
export const isPlan = (o: { path: string }) => !isCard(o) && /^\/(plan|admin)(\/|$)/.test(o.path);
/** Covered by business.test.ts; api.test.ts covers the rest. */
export const isBusiness = (o: { path: string }) => !isPlan(o) && !isCard(o) && /\/(contacts|tax|tax-rates|documents|payments|balance-sheet|trial-balance|aged)(\/|$)/.test(o.path);
export const exercised = new Set<string>();

export type Reply = { status: number; body: Json; headers: Headers; raw: ArrayBuffer };
export type Options = { body?: Json; form?: FormData; key?: string; headers?: Record<string, string> };

/** Everyone is a super user unless a test is about plans, so that tests can open as many books as they like. */
export async function start({ plans = false } = {}) {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  const env: Env = { ...proxy.env, BETTER_AUTH_SECRET: SECRET };
  const dir = join(import.meta.dirname, '../migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const statements = readFileSync(join(dir, file), 'utf8').split('--> statement-breakpoint');
    await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  }

  let pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  const settle = async () => {
    await Promise.all(pending);
    pending = [];
  };

  async function request(token: string | null, method: string, path: string, { body, form, key, headers }: Options = {}): Promise<Reply> {
    const pathname = path.split('?')[0]!;
    const op = operations.find((o) => o.method === method.toLowerCase() &&
      new RegExp(`^${o.path.replace(/\{\w+\}/g, '[^/]+')}$`).test(pathname));
    if (!op) throw new Error(`${method} ${path} is not in the contract`);
    const res = await app.fetch(new Request(`http://localhost:8787/v1${path}`, {
      method,
      body: form ?? (body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)),
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        ...(!form && body !== undefined && { 'content-type': 'application/json' }),
        ...(method === 'POST' && { 'idempotency-key': key ?? crypto.randomUUID() }),
        ...headers,
      },
    }), env, ctx);
    const raw = await res.arrayBuffer();
    const type = res.headers.get('content-type') ?? '';
    const reply: Reply = { status: res.status, headers: res.headers, raw, body: type.includes('json') ? JSON.parse(new TextDecoder().decode(raw)) : null };

    exercised.add(op.id);
    const at = ['paths', op.path, op.method];
    const documented = spec.paths[op.path][op.method].responses[res.status];
    if (!documented) throw new Error(`${op.id} returned undocumented status ${res.status}: ${JSON.stringify(reply.body)}`);
    if (reply.body) {
      const pointer = documented.$ref ? documented.$ref.slice(2).split('/') : [...at, 'responses', String(res.status)];
      check([...pointer, 'content', res.ok ? 'application/json' : 'application/problem+json', 'schema'], reply.body, `${op.id} response`);
    }
    if (res.ok && body !== undefined) check([...at, 'requestBody', 'content', 'application/json', 'schema'], body, `${op.id} request`);
    return reply;
  }

  let users = 0;
  /** A signed-in user, using a real Better Auth session. */
  async function signUp(name = `user${++users}`, verified = true) {
    const [id, session, now] = [crypto.randomUUID(), crypto.randomUUID().replaceAll('-', ''), Date.now()];
    await env.DB.batch([
      env.DB.prepare('INSERT INTO auth_user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, name, `${name}@example.com`, verified ? 1 : 0, now, now),
      env.DB.prepare('INSERT INTO auth_session (id, user_id, token, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), id, session, now + 3_600_000, now, now),
    ]);
    if (!plans) await env.DB.prepare("INSERT INTO user_plans (user_id, super_user, updated_at) VALUES (?, 1, '')").bind(id).run();
    const token = decodeURIComponent((await serializeSignedCookie('', session, SECRET)).replace('=', ''));
    const call = (method: string, path: string, options?: Options) => request(token, method, path, options);
    /** Like `call`, but fails the test unless the request succeeds, and returns the body. */
    const ok = async (method: string, path: string, body?: Json, options?: Options): Promise<Json> => {
      const reply = await call(method, path, { body, ...options });
      if (reply.status >= 300) throw new Error(`${method} ${path}: ${reply.status} ${JSON.stringify(reply.body)}`);
      return reply.body;
    };
    return { id, name, email: `${name}@example.com`, token, call, ok };
  }

  const sql = async (query: string, ...values: unknown[]): Promise<Json[]> => (await env.DB.prepare(query).bind(...values).all()).results;
  return { env, request, signUp, sql, settle, stop: () => proxy.dispose() };
}

export type World = Awaited<ReturnType<typeof start>>;
export type Person = Awaited<ReturnType<World['signUp']>>;

/** A personal entity in PKR with handy account ids. */
export async function openBooks(user: Person, overrides: Json = {}) {
  const entity = await user.ok('POST', '/entities', {
    kind: 'personal', name: 'Home', country: 'PK', base_currency: 'PKR', timezone: 'Asia/Karachi', ...overrides,
  });
  const at = `/entities/${entity.id}`;
  const { data } = await user.ok('GET', `${at}/accounts`);
  const id = (name: string): string => data.find((a: Json) => a.name === name).id;
  const add = async (type: string, subtype: string, name: string, currency?: string): Promise<string> =>
    (await user.ok('POST', `${at}/accounts`, { type, subtype, name, ...(currency && { currency }) })).id;
  const balance = async (accountId: string): Promise<number> => (await user.ok('GET', `${at}/accounts/${accountId}`)).balance_minor;
  return { entity, at, cash: id('Cash'), food: id('Food'), household: id('Household'), salary: id('Salary'), id, add, balance };
}
