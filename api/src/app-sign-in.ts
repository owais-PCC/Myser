// Sign-in for the phone app (ADR-029). The app opens /auth/app/sign-in in the phone's browser, the person
// signs in with Google or Apple as on the web, and the browser hands the app a code that works once.
// The app proves with a secret only it knows (PKCE) that the code was meant for it.
import { Hono } from 'hono';
import { deleteCookie, getCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import { z } from 'zod';
import { authFor } from './auth.ts';
import type { Env } from './env.ts';

const APP = 'com.tezztechnologies.myserly:/signed-in';
const COOKIE = 'myser.app';
const MINUTES = 10;

const base64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encode = (text: string) => new TextEncoder().encode(text);
const hash = async (text: string) => base64url(await crypto.subtle.digest('SHA-256', encode(text)));

const key = (env: Env) => crypto.subtle.importKey('raw', encode(`app-sign-in ${env.BETTER_AUTH_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
/** Ties a code to the app that asked for it. */
const seal = async (env: Env, code: string, challenge: string) => base64url(await crypto.subtle.sign('HMAC', await key(env), encode(`${code}.${challenge}`)));

const start = z.object({ provider: z.enum(['google', 'apple']), challenge: z.string().regex(/^[\w-]{43}$/) });
const exchange = z.object({ code: z.string().regex(/^[\w-]{32}\.[\w-]{43}$/), verifier: z.string().regex(/^[\w.~-]{43,128}$/) });

export const appSignIn = new Hono<{ Bindings: Env }>()
  .use(async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
  })

  .get('/sign-in', async (c) => {
    const input = start.safeParse(c.req.query());
    if (!input.success) return c.redirect(`${APP}?error=request`);
    const { provider, challenge } = input.data;
    const { headers, response } = await authFor(c.env).api.signInSocial({
      body: { provider, callbackURL: `${c.env.API_ORIGIN}/auth/app/done`, errorCallbackURL: `${c.env.API_ORIGIN}/auth/app/done` },
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    if (!response.url) return c.redirect(`${APP}?error=provider`);
    for (const cookie of headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
    await setSignedCookie(c, COOKIE, `${challenge}.${Date.now()}`, c.env.BETTER_AUTH_SECRET!, { path: '/auth/app', httpOnly: true, secure: c.env.API_ORIGIN.startsWith('https'), sameSite: 'Lax', maxAge: MINUTES * 60 });
    return c.redirect(response.url);
  })

  // Where a sign-in ends that can't be finished. Mostly someone went back to Google's page, which sends a code that was
  // used before. They are often signed in already, so they go on to the app or website they came from, which knows.
  .get('/trouble', (c) => c.redirect(`${c.env.WEB_ORIGIN}${getCookie(c, 'myserly.from') === 'app' ? '/app/' : '/open'}?error=${encodeURIComponent(c.req.query('error') ?? 'unknown')}`))

  .get('/done', async (c) => {
    const [challenge, started] = ((await getSignedCookie(c, c.env.BETTER_AUTH_SECRET!, COOKIE)) || '').split('.');
    deleteCookie(c, COOKIE, { path: '/auth/app' });
    const { api } = authFor(c.env);
    const session = await api.getSession({ headers: c.req.raw.headers });
    // Only a sign-in the person did just now counts. Otherwise another app could quietly use the browser's session.
    if (!challenge || !session || session.session.createdAt.getTime() < Number(started) || Date.now() - Number(started) > MINUTES * 60_000) {
      return c.redirect(`${APP}?error=cancelled`);
    }
    const { token } = await api.generateOneTimeToken({ headers: c.req.raw.headers });
    // The session now belongs to the app, so the browser forgets it.
    const { sessionToken } = (await authFor(c.env).$context).authCookies;
    deleteCookie(c, sessionToken.name, { path: '/', secure: sessionToken.attributes.secure });
    return c.redirect(`${APP}?code=${token}.${await seal(c.env, token, challenge)}`);
  })

  .post('/token', async (c) => {
    const refused = () => c.json({ title: 'This sign-in is no longer valid. Try again.', status: 400, code: 'invalid' }, 400);
    const input = exchange.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return refused();
    const [code, sealed] = input.data.code.split('.') as [string, string];
    if (sealed !== await seal(c.env, code, await hash(input.data.verifier))) return refused();
    try {
      const { headers } = await authFor(c.env).api.verifyOneTimeToken({ body: { token: code }, returnHeaders: true });
      return c.json({ token: headers.get('set-auth-token') });
    } catch {
      return refused();
    }
  });
