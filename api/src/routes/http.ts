import type { Context } from 'hono';
import * as z from 'zod';
import type { Db, Operation, Role, Scope } from '../db/client.ts';
import type { Env } from '../env.ts';
import { MAX_MINOR } from '../ledger/money.ts';
import { ApiError } from '../lib/errors.ts';
import { sha256 } from '../lib/util.ts';

export type User = { id: string; email: string; emailVerified: boolean; name: string };
export type AppEnv = { Bindings: Env; Variables: { db: Db; user: User; scope: Scope } };
export type Ctx = Context<AppEnv>;

// ---------------------------------------------------------------- shared field types

const id = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Not a valid id');
const signedMinor = z.int().min(-MAX_MINOR).max(MAX_MINOR);
export const field = {
  id,
  date: z.iso.date(),
  signedMinor,
  minor: signedMinor.min(1),
  name: z.string().trim().min(1).max(100),
  text: (max: number) => z.string().trim().max(max),
};

// ---------------------------------------------------------------- reading requests

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new ApiError('invalid', 'The request is invalid', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
}

async function readJson(c: Ctx): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiError('invalid', 'The body must be JSON');
  }
}

export const readBody = async <T extends z.ZodType>(c: Ctx, schema: T) => parse(schema, await readJson(c));

/** `lists` names the parameters that may repeat. */
export function readQuery<T extends z.ZodType>(c: Ctx, schema: T, lists: string[] = []): z.output<T> {
  const query: Record<string, unknown> = { ...c.req.query() };
  for (const name of lists) if (name in query) query[name] = c.req.queries(name);
  return parse(schema, query);
}

const uuid = z.uuid();

/** Identifies a write, so that a retry of it is recognised. `content` is whatever the client sent. */
export async function readOperation(c: Ctx, content: unknown = null): Promise<Operation> {
  const key = uuid.safeParse(c.req.header('idempotency-key'));
  if (!key.success) {
    throw new ApiError('invalid', 'The request is invalid', [{ path: 'Idempotency-Key', message: 'This header is required and must be a UUID' }]);
  }
  return { key: key.data.toLowerCase(), hash: await sha256(JSON.stringify([c.req.method, c.req.path, content])) };
}

/** Body and operation together, for JSON writes. */
export async function readWrite<T extends z.ZodType>(c: Ctx, schema: T): Promise<[z.output<T>, Operation]> {
  const json = await readJson(c);
  return [parse(schema, json), await readOperation(c, json)];
}

// ---------------------------------------------------------------- permissions

const RANK: Record<Role, number> = { viewer: 0, bookkeeper: 1, admin: 2, owner: 3 };

/**
 * `withoutPlan` marks the few changes that stay possible when no plan covers the books.
 * `own` marks what someone who only sees their own entries may use. The function called must then leave out everyone
 * else's. Everything without it is closed to them, so that something new never shows too much by accident.
 */
export function scopeFor(c: Ctx, least: Role, { withoutPlan = false, own = false } = {}): Scope {
  const scope = c.get('scope');
  if (scope.sees === 'own' && !own) throw new ApiError('forbidden', 'You only see what you add to these books yourself');
  if (RANK[scope.role] < RANK[least]) throw new ApiError('forbidden', 'Your role does not allow this');
  if (least !== 'viewer' && !withoutPlan && scope.viewOnly) {
    throw new ApiError('plan_needed', scope.viewOnly === 'people'
      ? 'The plan has no room for this many people, so you can only view these books'
      : 'These books can only be viewed until an owner has a plan that covers them');
  }
  return scope;
}

export const pageFields = {
  from: field.date.optional(),
  to: field.date.optional(),
  account_id: id.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};
