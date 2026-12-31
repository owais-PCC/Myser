# Put the test version online

One Cloudflare Worker serves the web app and the API at `https://myser-test.<your name>.workers.dev` ([ADR-026](./ADR.md#adr-026)). You don't need a domain. Use made-up data here, not your real books.

Never put a token or secret in the repository or in a chat.

## Once: Cloudflare

1. Create an account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. Open **Workers & Pages** and choose your `workers.dev` name if asked. It becomes part of the address and is public.
3. Open **R2** under storage and subscribe. It asks for a payment method, but the first 10 GB are free. Receipts are kept there.

The free Workers plan is enough to start. If pages fail with "exceeded CPU time limit", switch to the paid plan (from $5 a month).

## Once: create the database and storage

In `api/`:

```bash
npm install
```
```bash
npx wrangler login
```
```bash
npx wrangler d1 create myser-test --location apac
```
```bash
npx wrangler r2 bucket create myser-test-files --location apac
```

If a command offers to change `wrangler.jsonc`, say no. Then replace the three `SET-ME` under `env.test` in `api/wrangler.jsonc`: your `workers.dev` name twice, and the database id that the first `create` command printed. These are not secret, so commit them.

## Once: Google sign-in

1. In [console.cloud.google.com](https://console.cloud.google.com), create a project, for example "Myserly test".
2. Open **Google Auth Platform** and set it up: app name, your email, audience **External**. Leave it in **Testing**.
3. Under **Clients**, create one of type **Web application**. Add this authorized redirect URI, with your name filled in:
   `https://myser-test.<your name>.workers.dev/auth/callback/google`
4. Keep the client ID and client secret open for the next step.

## Once: secrets

Run each in `api/`. It asks for the value without showing it. If it says that no Worker with this name exists, let it create one.

The first is a random value that protects sign-ins. Make one with this command and paste what it prints:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
```bash
npx wrangler secret put BETTER_AUTH_SECRET --env test
```
```bash
npx wrangler secret put GOOGLE_CLIENT_ID --env test
```
```bash
npx wrangler secret put GOOGLE_CLIENT_SECRET --env test
```

## Every time: deploy

In `web/`, only if packages changed:

```bash
npm install
```

Then in `api/`:

```bash
npm run deploy:test
```

It builds the app, updates the database, puts both online, and then checks the API, the app, sign-in and the Google keys.

## Try it

- Sign in with Google, then sign out and in again.
- Upload a receipt from a phone and open it.
- Invite a second Google account. Open the link while signed out, and check that you come back to the invite after signing in.
- Add a recurring entry that starts tomorrow. It should appear by itself within an hour after midnight in your timezone.

## If something goes wrong

This shows errors as they happen (in `api/`):

```bash
npx wrangler tail --env test
```

This puts the previous version back. It doesn't undo database changes:

```bash
npx wrangler rollback --env test
```

## Not included yet

Apple sign-in needs a paid Apple developer account. The real, public version needs its own environment, a domain and a backup plan.
