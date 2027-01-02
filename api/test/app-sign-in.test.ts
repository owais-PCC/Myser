import { afterAll, beforeAll, expect, test } from 'vitest';
import { authFor } from '../src/auth.ts';
import { app } from '../src/index.ts';
import { start, type World } from './harness.ts';

let w: World;
let env: World['env'] & { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string };
beforeAll(async () => {
  w = await start();
  env = { ...w.env, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };
});
afterAll(() => w.stop());

const verifier = 'v'.repeat(43);
const challenge = async (text = verifier) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).toString('base64url');
const get = (path: string, cookie = '') => app.fetch(new Request(`http://localhost:8787/auth/app/${path}`, { headers: { cookie } }), env);
const exchange = (code: string, by = verifier) => app.fetch(new Request('http://localhost:8787/auth/app/token', { method: 'POST', body: JSON.stringify({ code, verifier: by }) }), env);
const cookies = (r: Response) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

/** What the browser holds after Google sent the person back. */
async function signedInAtGoogle() {
  const email = `${crypto.randomUUID()}@example.com`;
  const reply = await authFor(env).api.signUpEmail({ body: { name: 'P', email, password: 'password123' }, asResponse: true });
  return { email, cookie: cookies(reply) };
}
const begin = async () => get(`sign-in?provider=google&challenge=${await challenge()}`);

test('a sign-in that can’t be finished leads back to where it began', async () => {
  const late = await app.fetch(new Request('http://localhost:8787/auth/callback/google?code=x&state=used'), env);
  const to = new URL(late.headers.get('location')!);
  expect(to.pathname + to.search).toBe('/auth/app/trouble?error=state_mismatch');
  expect((await get('trouble?error=state_mismatch', 'myserly.from=app')).headers.get('location')).toBe('http://localhost:5173/app/?error=state_mismatch');
  expect((await get('trouble?error=state_mismatch')).headers.get('location')).toBe('http://localhost:5173/open?error=state_mismatch');
});

test('the app gets its own session for a sign-in made in the browser', async () => {
  const started = await begin();
  expect(started.status).toBe(302);
  expect(started.headers.get('location')).toContain('https://accounts.google.com/');
  expect(decodeURIComponent(started.headers.get('location')!)).toContain('http://localhost:8787/auth/callback/google');
  const { email, cookie } = await signedInAtGoogle();
  const done = await get('done', `${cookies(started)}; ${cookie}`);
  const to = done.headers.get('location')!;
  expect(to).toMatch(/^com\.tezztechnologies\.myserly:\/signed-in\?code=/);
  expect(done.headers.getSetCookie().filter((c) => c.includes('Max-Age=0'))).toHaveLength(2); // the browser is signed out
  const code = to.split('code=')[1]!;

  // Someone who only saw the code can't use it, not even directly at Better Auth.
  expect((await exchange(code, 'x'.repeat(43))).status).toBe(400);
  for (const token of [code, code.split('.')[0]]) {
    const direct = await app.fetch(new Request('http://localhost:8787/auth/one-time-token/verify', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' }, body: JSON.stringify({ token }) }), env);
    expect(direct.status).toBe(404);
  }

  const { token } = await (await exchange(code)).json() as { token: string };
  expect((await w.request(token, 'GET', '/me')).body).toMatchObject({ email });
  expect((await exchange(code)).status).toBe(400); // once only

  const out = await app.fetch(new Request('http://localhost:8787/auth/sign-out', { method: 'POST', headers: { authorization: `Bearer ${token}` } }), env);
  expect(out.status).toBe(200);
  expect((await w.request(token, 'GET', '/me')).status).toBe(401);
});

test('a session the browser already had is never handed to an app', async () => {
  const { cookie } = await signedInAtGoogle();
  await new Promise((r) => setTimeout(r, 5));
  const started = await begin();
  for (const held of [cookie, `${cookies(started)}; ${cookie}`, cookies(started), `${cookies(started).replace('myser.app=', 'myser.app=A')}; ${cookie}`]) {
    expect((await get('done', held)).headers.get('location')).toBe('com.tezztechnologies.myserly:/signed-in?error=cancelled');
  }
});

test('works for every code, whatever characters it has', async () => {
  for (let i = 0; i < 12; i++) {
    const [started, { cookie }] = [await begin(), await signedInAtGoogle()];
    const code = (await get('done', `${cookies(started)}; ${cookie}`)).headers.get('location')!.split('code=')[1]!;
    expect((await exchange(code)).status).toBe(200);
  }
});

test('bad requests go back to the app with an error', async () => {
  for (const query of ['', '?provider=google&challenge=short', `?provider=github&challenge=${await challenge()}`]) {
    expect((await get(`sign-in${query}`)).headers.get('location')).toContain('?error=request');
  }
  expect((await exchange('nonsense')).status).toBe(400);
});
