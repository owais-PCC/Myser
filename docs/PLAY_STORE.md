# Put Myserly on Google Play

The Android app for customers uses the real version at `https://myserly.tezztechgroup.com` ([ADR-045](./ADR.md#adr-045)). Never put the key or its password in the repository or in a chat.

## Before you upload

- [ ] The real version is online and Google sign-in works there ([DEPLOY.md](./DEPLOY.md#the-real-version))
- [ ] `site/company.mjs` has the contact address, and the privacy policy, terms and refunds are approved
- [ ] A Google Play developer account. A **personal** account made after 13 November 2023 first needs [12 testers for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465).

## The key

The app is signed with an **upload key**: `myserly-upload.jks`, and its password in `key.properties`. Keep both in a password manager, and a copy elsewhere. Every update needs them. With Play App Signing, which is on for new apps, Google keeps the final key, so a lost upload key can be replaced by asking Google.

## Build

Raise the number after `+` in `mobile/pubspec.yaml` for every upload. Then, in `mobile/`:

```bash
MYSERLY_KEY=/path/to/key.properties tool/store.sh
```

The result is `build/app/outputs/bundle/release/app-release.aab`. With `tool/store.sh apk` you get the same app as a file to install by hand.

A test version on the phone must be uninstalled first, because it is signed differently.

## The page in the store

Pictures are in `mobile/store/pictures`. `brand/make.cjs` draws the icon, and `mobile/store/make.cjs` draws the others again after the app changed.

| Field | Text |
|---|---|
| App name | Myserly: budget and invoices |
| Short description | Your spending, budgets, invoices and bills in one calm place. |
| Category | Finance |
| Icon, feature graphic, phone screenshots | `icon.png`, `feature.png`, `1-…` to `6-…` |

Full description:

```text
Myserly keeps the money of your home and your business in one place.

AT HOME
• Record an expense in three taps, and attach the receipt
• Give the month a limit, and see what is left before it ends
• Share the books with your family, so everyone sees the same numbers
• Bring in the file from your bank, and let Myserly suggest the categories

AT WORK
• Write estimates and invoices, and send them as PDF
• See who owes you, what is overdue, and what you owe
• Record bills, part payments and credit notes
• See your profit and the sales tax you charged and paid

MADE WITH CARE
• Proper double-entry books behind every screen, without the jargon
• Several currencies, and many sets of books in one login
• Your receipts are read on your phone
• No advertising, and we don’t sell your data
• Delete your login and everything in it at any time

Your books are the same on the web and on your phone.

Myserly records money. It is not a bank, doesn’t move money, and doesn’t give tax advice.
```

Don't mention prices, plans or where to buy them in the app or here. Google allows an app whose plans are bought elsewhere, as long as [it doesn't lead there](https://support.google.com/googleplay/android-developer/answer/10281818).

## Google's questions

Google changes these forms. Check every answer against what it asks.

| Question | Answer |
|---|---|
| Privacy policy | `https://myserly.tezztechgroup.com/privacy` |
| Delete account address | `https://myserly.tezztechgroup.com/delete-account` |
| Ads | No |
| App access | All of it needs a login. Give the login of a Google account made only for the reviewers, with example books in it, and give it a plan under **Super admin** so that it doesn't run out. |
| Audience | 18 and over |
| News, health, government app | No |
| Financial features | It records money only: no loans, no payments, no investments, no crypto. Choose what fits that, or "no financial features" |

**Data safety.** Data is encrypted on the way, and people can ask for it to be deleted. Nothing is sold, and nothing is used for advertising.

| Kind | Collected | Shared | Needed | Why |
|---|---|---|---|---|
| Name, email address, user ID | Yes | No | Required | Account, app works |
| Financial info: other | Yes | No | Required | App works |
| Photos, files | Yes | No | Optional | Receipts |
| Contacts: customers typed in | Not from the phone's address book. If asked about other personal info: yes | No | Optional | Invoices |
| App activity, location, advertising ID | No | – | – | – |
| Diagnostics, device IDs | Google's reader of receipts collects some for its own working. See [its list](https://developers.google.com/ml-kit/android-data-disclosure). | No | Required | Analytics, as that list says |

Companies that only store data for us, such as Cloudflare, don't count as "shared".

## Upload

1. In [Play Console](https://play.google.com/console), choose **Create app**: name as above, English, app, free.
2. Under **Testing**, start an **Internal test**. Upload the `.aab`, and add yourself and your partner as testers. This is available within minutes.
3. Check on a real phone: sign-in, an expense with a receipt, an invoice as PDF, bank import, sign-out, deleting a login.
4. Fill in the forms above.
5. Personal account: start a **Closed test** with at least 12 people who stay for 14 days, then ask for production. Otherwise go straight to **Production**.
