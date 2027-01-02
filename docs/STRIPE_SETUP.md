# Stripe setup, for the partner in Australia

Myserly can already take card payments. It only needs a key from your Stripe account. This takes about 15 minutes. You don't have to change any code.

**Never send a key** by chat, email or screenshot. Whoever has it can use the Stripe account.

## Before you start

Ask the owner for:

- [ ] Access to the **Cloudflare** account that Myserly runs on
- [ ] Super user rights in **Myserly**: first sign in once with Google at the [test site](https://myser-test.tezztechnologies-pvtltd.workers.dev/signin), then ask

## Part 1: test, without real money

1. In [Stripe](https://dashboard.stripe.com), switch to **test mode** (also called a sandbox).
2. Open **Developers**, then **API keys**, and copy the **secret key**. It must start with `sk_test_`.
3. In [Cloudflare](https://dash.cloudflare.com), open **Workers & Pages**, `myser-test`, **Settings**, **Variables and Secrets**. Add one:
   - Type: **Secret**, not Text
   - Name: `STRIPE_SECRET_KEY`
   - Value: the key

   Then choose **Deploy**.
4. In Myserly, open **Settings**, **Super admin**, **Ways to pay**, and choose **Connect**. It should say "On, in test mode".
5. Sign in to Myserly with a Google account that is **not** a super user. Create books, open **Settings**, **See plans**, and pay with card `4242 4242 4242 4242`, any later date and any three digits.

It worked if Myserly says "Your card is set up". During a free month the card is only charged when that month ends, so Stripe shows the subscription as a trial.

## Part 2: agree with the owner before real money

- **Whose account is it?** All card payments arrive in the bank account of this Stripe account, and the tax office sees them as income of whoever it belongs to. A personal account means: you, not the company. Ask an accountant in Australia whether to use a company account instead, and write down how the money is shared.
- **GST and sales tax.** Stripe doesn't take care of these for us.
- **Access.** Give the owner their own login to Stripe, under **Settings**, **Team**, so that both of you can see payments and make refunds. Don't share a password.

## Part 3: real money, once the domain is ready

1. In Stripe, finish the business details, the identity check and the bank account. Describe Myserly as accounting software sold by subscription.
2. Set the name on card statements to `MYSERLY`.
3. In the **Billing** settings for failed payments, choose to **cancel the subscription** when all tries fail.
4. Switch on Stripe's emails for receipts and failed cards.
5. Repeat part 1, steps 2 to 4, with the key that starts with `sk_live_`, in the Worker `myserly` and at `myserly.tezztechgroup.com`, **never** in `myser-test`.

How it works inside: [ADR-044](./ADR.md#adr-044).
