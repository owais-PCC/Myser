// The few calls to Stripe we need, without its library: that is large, and this is only forms and JSON.
import type { Env } from '../env.ts';
import { ApiError } from './errors.ts';

/** Fixed, so that a newer version of Stripe can't change the answers we read. */
export const STRIPE_VERSION = '2025-03-31.basil';

export type Form = { [key: string]: string | number | boolean | undefined | Form | (string | Form)[] };

function encode(form: Form, out = new URLSearchParams(), prefix = ''): URLSearchParams {
  for (const [key, value] of Object.entries(form)) {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined) continue;
    if (typeof value === 'object') encode(Array.isArray(value) ? Object.fromEntries(value.entries()) : value, out, name);
    else out.append(name, String(value));
  }
  return out;
}

export class StripeError extends ApiError {
  constructor(message: string, readonly stripeCode?: string, readonly param?: string) {
    super('card_failed', message);
  }
  get missing() { return this.stripeCode === 'resource_missing'; }
}

export type CardMode = 'off' | 'test' | 'live';
export const cardMode = (env: Env): CardMode => (!env.STRIPE_SECRET_KEY ? 'off' : /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY) ? 'live' : 'test');

export async function stripe<T>(env: Env, method: 'GET' | 'POST' | 'DELETE', path: string, form: Form = {}): Promise<T> {
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new StripeError('Paying by card isn’t set up yet');
  const body = encode(form);
  let res: Response;
  try {
    res = await fetch(`https://api.stripe.com/v1/${path}${method === 'GET' && body.size ? `?${body}` : ''}`, {
      method, headers: { authorization: `Bearer ${key}`, 'stripe-version': STRIPE_VERSION }, signal: AbortSignal.timeout(20_000), ...(method === 'POST' && { body }),
    });
  } catch (error) {
    console.error('Stripe', method, path, error);
    throw new StripeError('We can’t reach the card payments right now. Try again in a few minutes.');
  }
  const answer = await res.json<T & { error?: { type: string; message?: string; code?: string; param?: string } }>().catch(() => null);
  if (res.ok && answer) return answer;
  const e = answer?.error;
  console.error('Stripe', method, path, res.status, e?.type, e?.code, e?.param);
  // Only these are written for the customer to read.
  if (e?.type === 'card_error') throw new StripeError(e.message ?? 'The card was declined', e.code);
  if (res.status === 401) throw new StripeError('Stripe doesn’t accept our key');
  throw new StripeError('Something went wrong with the card payments. Nothing was charged. Try again in a few minutes.', e?.code, e?.param);
}
