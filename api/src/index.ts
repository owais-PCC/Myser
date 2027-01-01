import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { appSignIn } from './app-sign-in.ts';
import { authFor } from './auth.ts';
import { connect } from './db/client.ts';
import type { Env } from './env.ts';
import { ApiError, notFound } from './lib/errors.ts';
import { receive } from './repo/cards.ts';
import { openEntity } from './repo/entities.ts';
import { runJobs } from './repo/jobs.ts';
import { books } from './routes/books.ts';
import { business } from './routes/business.ts';
import { account, entity } from './routes/entities.ts';
import { admin, plan } from './routes/plans.ts';
import type { AppEnv } from './routes/http.ts';
import { page } from './site.ts';

export const app = new Hono<AppEnv>();

app.onError((error, c) => {
  if (error instanceof ApiError) return error.toResponse();
  console.error(c.req.method, c.req.path, error);
  return new ApiError('internal', 'Something went wrong on our side').toResponse();
});
app.notFound((c) => (c.env.ASSETS && ['GET', 'HEAD'].includes(c.req.method) && !/^\/(v1|auth|health)(\/|$)/.test(c.req.path)
  ? page(c.req.raw, c.env.ASSETS) : notFound('Page').toResponse()));

app.use('*', (c, next) =>
  cors({
    origin: c.env.WEB_ORIGIN,
    credentials: true,
    allowHeaders: ['Content-Type', 'Idempotency-Key'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    maxAge: 86_400,
  })(c, next));
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
});

app.get('/health', (c) => c.json({ ok: true }));
app.route('/auth/app', appSignIn);
app.on(['GET', 'POST'], '/auth/*', (c) => authFor(c.env).handler(c.req.raw));

// Stripe, telling us that something about a card plan changed.
app.post('/v1/stripe/:token', async (c) => {
  await receive(c.env, connect(c.env.DB), c.req.param('token'), await c.req.json().catch(() => null));
  return c.body(null, 204);
});

app.use('/v1/*', async (c, next) => {
  // The web app signs in with a cookie, which a browser would also attach to a request
  // forged by another site. Such a request carries that site's origin.
  if (!['GET', 'HEAD'].includes(c.req.method) && !c.req.header('authorization') && c.req.header('origin') !== c.env.WEB_ORIGIN) {
    throw new ApiError('forbidden', 'Request from an unknown origin');
  }
  const session = await authFor(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) throw new ApiError('unauthenticated', 'Sign in first');
  c.set('db', connect(c.env.DB));
  c.set('user', session.user);
  await next();
  c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store');
});

app.use('/v1/entities/:entityId/*', async (c, next) => {
  const scope = await openEntity(c.get('db'), c.get('user').id, c.req.param('entityId'));
  if (!scope) throw notFound('Entity');
  c.set('scope', scope);
  await next();
});

app.route('/v1', account);
app.route('/v1/plan', plan);
app.route('/v1/admin', admin);
app.route('/v1/entities/:entityId', entity);
app.route('/v1/entities/:entityId', books);
app.route('/v1/entities/:entityId', business);

export default {
  fetch: app.fetch,
  scheduled: (_event, env, ctx) => ctx.waitUntil(runJobs(env)),
} satisfies ExportedHandler<Env>;
