import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer, oneTimeToken } from 'better-auth/plugins';
import { connect } from './db/client.ts';
import { authAccount, authSession, authUser, authVerification } from './db/schema.ts';
import type { Env } from './env.ts';

const provider = (clientId?: string, clientSecret?: string) => (clientId && clientSecret ? { clientId, clientSecret } : undefined);

function createAuth(env: Env) {
  const db = connect(env.DB);
  if (!env.BETTER_AUTH_SECRET) throw new Error('BETTER_AUTH_SECRET is not set');
  const google = provider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  const apple = provider(env.APPLE_CLIENT_ID, env.APPLE_CLIENT_SECRET);
  // A deployed API has an https origin.
  const local = env.API_ORIGIN.startsWith('http://localhost:');
  return betterAuth({
    appName: 'Myser',
    baseURL: env.API_ORIGIN,
    basePath: '/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.WEB_ORIGIN, ...(apple ? ['https://appleid.apple.com'] : [])],
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: { user: authUser, session: authSession, account: authAccount, verification: authVerification },
    }),
    // For trying the app locally without provider keys. Those logins count as verified, so invites work too.
    emailAndPassword: { enabled: local },
    ...(local && { databaseHooks: { user: { create: { before: async (user) => ({ data: { ...user, emailVerified: true } }) } } } }),
    // Always asks which Google account. Otherwise "Use another account" would return with the same one.
    socialProviders: { ...(google && { google: { ...google, prompt: 'select_account' as const } }), ...(apple && { apple }) },
    plugins: [bearer({ requireSignature: true }), oneTimeToken({ storeToken: 'hashed', expiresIn: 2 })],
    // Codes for the phone app only go through app-sign-in.ts, which checks who they are for.
    disabledPaths: ['/one-time-token/generate', '/one-time-token/verify'],
    advanced: { cookiePrefix: 'myser', ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    telemetry: { enabled: false },
    onAPIError: { errorURL: `${env.API_ORIGIN}/auth/app/trouble` },
  });
}

const instances = new WeakMap<Env, ReturnType<typeof createAuth>>();

/** Setting up Better Auth is slow, so each running Worker does it once. */
export function authFor(env: Env) {
  let auth = instances.get(env);
  if (!auth) instances.set(env, (auth = createAuth(env)));
  return auth;
}
