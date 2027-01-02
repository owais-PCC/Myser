# Put the test version online

One Cloudflare Worker serves the website, the course, the web app and the API at `https://myser-test.tezztechnologies-pvtltd.workers.dev` ([ADR-026](./ADR.md#adr-026), [ADR-043](./ADR.md#adr-043)). You don't need a domain. Use made-up data here, not your real books.

Never put a token or secret in the repository or in a chat.

**Status, 2027-01-01:** online. The Cloudflare account, database, storage and `BETTER_AUTH_SECRET` are done. The Google keys are set too. Google sign-in works.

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
```bash
npx wrangler r2 bucket create myser-test-site --location apac
```

The second bucket holds the pictures of the website and the course.

If a command offers to change `wrangler.jsonc`, say no. The database id and the `workers.dev` name are already in `api/wrangler.jsonc` under `env.test`. Neither is secret. Change them only for a different account.

## Once: Google sign-in

1. In [console.cloud.google.com](https://console.cloud.google.com), create a project, for example "Myserly test".
2. Open **Google Auth Platform** and set it up: app name, your email, audience **External**. Leave it in **Testing**.
3. Under **Clients**, create one of type **Web application**. Add this authorized redirect URI:
   `https://myser-test.tezztechnologies-pvtltd.workers.dev/auth/callback/google`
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

Or add them in the Cloudflare dashboard: **Workers & Pages**, `myser-test`, **Settings**, **Variables and Secrets**, with type **Secret**, not Text: the next deploy deletes anything added as Text. Never replace `BETTER_AUTH_SECRET`: everyone would be signed out.

## Every time: deploy

In `web/` and `course/`, only if packages changed:

```bash
npm install
```

Then in `api/`:

```bash
npm run deploy:test
```

It builds the app, the course and the website, updates the database, puts everything online, and then checks it. The course's PDF needs Playwright with Chromium.

This also builds the phone app for browsers, `/app/` ([ADR-051](./ADR.md#adr-051)), so `flutter` must be installed.

To see everything on your own computer first, the way it runs online: build as the deploy does (`npm run build` in `web/`, `SITE=http://localhost:8790/learn/ npm run build` in `course/`, `SITE_ORIGIN=http://localhost:8790 npm run build` in `site/`, `sh tool/web.sh` in `mobile/`), then `npm run whole` in `api/`.

### From a Claude Code cloud session

Save a Cloudflare token as a network secret for `api.cloudflare.com` (header `Authorization`, prefix `Bearer`). It needs Edit on Workers Scripts, D1 and Workers R2 Storage, and Read on Account Settings. Then run this in `api/`, with a made-up `CLOUDFLARE_API_TOKEN`, your `CLOUDFLARE_ACCOUNT_ID` and `NODE_USE_ENV_PROXY=1` set:

```bash
node scripts/deploy.mjs test --pack
```

`--pack` is needed because such a session puts that token on every request, and Cloudflare's file upload needs a temporary key of its own.

## Once: the first super user

Sign in once with Google. Then run this in `api/`, with the email you signed in with:

```bash
node scripts/super-user.mjs test someone@example.com
```

**Super admin** then appears in **Settings**, under **Your plan**. Add at least one way to pay there. Until then customers can only ask for a plan.

## Once: card payments

For the partner who owns the Stripe account there is a guide of its own: [STRIPE_SETUP.md](./STRIPE_SETUP.md).

1. In [dashboard.stripe.com](https://dashboard.stripe.com), switch to **test mode** (also called a sandbox).
2. Open **Developers**, then **API keys**, and copy the **secret key**. It starts with `sk_test_`.
3. In the Cloudflare dashboard, open **Workers & Pages**, `myser-test`, **Settings**, **Variables and Secrets**. Add one of type **Secret** with the name `STRIPE_SECRET_KEY`, paste the key, and choose **Deploy**. Never put it in a chat, a file or a screenshot.
4. In Myserly, open **Super admin**, **Ways to pay**, and choose **Connect**.

To try it, use an account that is not a super user. Card `4242 4242 4242 4242` with any later date and any three digits pays, and `4000 0000 0000 0341` is accepted but fails when it is charged. To see a renewal without waiting a month, use a test clock in Stripe.

For real money, do the same in the real version with the key that starts with `sk_live_`. In Stripe, first finish the business details, the bank account, and the name on card statements. Under **Billing** settings, choose what happens when all tries to charge a card fail: **cancel the subscription**.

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

## The real version

`https://myserly.tezztechgroup.com` is the version for customers ([ADR-045](./ADR.md#adr-045)). It has its own Worker `myserly`, database `myserly`, and storage `myserly-files` and `myserly-site`, under `env.live` in `api/wrangler.jsonc`. The test version stays, for trying changes. Put every change there first.

Deploy it in `api/` like the test version, but with `deploy:live`, or `node scripts/deploy.mjs live --pack` from a cloud session:

```bash
npm run deploy:live
```

Everything above works the same with `live` in place of `test`, and `myserly` in place of `myser-test`. Never reuse keys of the test version.

**Before the first customer:**

- [x] Domain, database, storage and `BETTER_AUTH_SECRET`
- [x] **Google sign-in** (in production; the logo and name still need Google's check). In the Google project Myserly, add a new client of type **Web application** with the redirect address `https://myserly.tezztechgroup.com/auth/callback/google`. Save its ID and secret in Cloudflare as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` of `myserly`. Under **Branding**, add the front page, `/privacy`, `/terms` and the domain `tezztechgroup.com`. Under **Audience**, choose **Publish app**. Until then only listed test users can sign in.
- [x] **The first super user:** `node scripts/super-user.mjs live someone@example.com`
- [x] **Contact address and the legal pages** (in force from 2027-01-02; still to be checked by someone who knows the law). Read [the pages](../site/legal.mjs), let someone who knows the law check them, and fill in `site/company.mjs`. With `inForceFrom` set, they are no longer drafts and search engines may find the website.
- [ ] **The Workers Paid plan** (from $5 a month). The free one allows about 10 ms of processor time per request. A quarter of the requests to the test version need more ([ADR-026](./ADR.md#adr-026)).
- [ ] **Ways to pay** under **Super admin**, and the live key of Stripe ([STRIPE_SETUP.md](./STRIPE_SETUP.md))
- [ ] **Backups:** a daily copy of the database outside Cloudflare, restored once to prove that it works
- [ ] **The phone app** on Google Play ([PLAY_STORE.md](./PLAY_STORE.md))

Test books are not copied. Start with clean ones.

## Not included yet

Apple sign-in needs a paid Apple developer account. Emails that remind people of the end of their plan aren't built. Stripe can send its own receipts and warnings about failed cards: switch them on in its settings.
