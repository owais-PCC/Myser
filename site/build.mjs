// Adds the public website to the built web app: front page, plans and the course (ADR-043).
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { PLANS, PLAN_IDS } from '../api/src/ledger/plans.ts';
import { COMPANY } from './company.mjs';
import { LEGAL } from './legal.mjs';

const ORIGIN = (process.env.SITE_ORIGIN ?? 'http://localhost:8787').replace(/\/$/, '');
const PUBLIC = process.env.SITE_PUBLIC === 'yes';
const here = (p) => new URL(p, import.meta.url), OUT = (p) => here(`../web/dist/${p}`);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

if (!existsSync(OUT('app.html'))) await rename(OUT('index.html'), OUT('app.html'));
await mkdir(OUT('site'), { recursive: true });
for (const f of ['style.css', 'site.js']) await cp(here(f), OUT(`site/${f}`));
await cp(here('./shots'), OUT('site/shots'), { recursive: true });
await cp(here('../web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'), OUT('site/geist.woff2'));
await writeFile(OUT('site/light.js'), stripTypeScriptTypes(await readFile(here('../web/src/lib/light.ts'), 'utf8')));
await rm(OUT('learn'), { recursive: true, force: true });
await cp(here('../course/dist/myserly-course'), OUT('learn'), { recursive: true });
await cp(OUT('learn/llms.txt'), OUT('llms.txt'));

const money = (minor, currency) => (currency === 'PKR' ? `Rs ${(minor / 100).toLocaleString('en')}` : `$${minor / 100}`);
const shot = (name, alt, { w = 1080, h = 760, lazy = true, cls = '' } = {}) => `<img class="${cls}" src="/site/shots/${name}.webp" alt="${esc(alt)}" width="${w}" height="${h}"${lazy ? ' loading="lazy"' : ' fetchpriority="high"'}>`;
const phone = (name, alt, lazy = true) => `<div class="phone">${shot(name, alt, { w: 390, h: 844, lazy })}</div>`;

const head = (title, text, path, data) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(text)}">
<meta name="theme-color" content="#0b211b">
<link rel="canonical" href="${ORIGIN}${path}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(text)}"><meta property="og:url" content="${ORIGIN}${path}"><meta property="og:image" content="${ORIGIN}/site/shots/web-hero.webp">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preload" href="/site/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site/style.css">
<script type="module" src="/site/site.js"></script>${data ? `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>` : ''}
</head>`;
const top = `<a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="/"><img src="/icon.svg" alt="" width="34" height="34">Myserly</a>
<nav aria-label="Main"><a href="/#home">For home</a><a href="/#business">For business</a><a href="/plans">Plans</a><a href="/learn/">Learn</a></nav>
<a class="button small" href="/signin" data-enter>Sign in</a></header>`;
const legalNav = () => `<nav aria-label="Legal">${LEGAL.map((p) => `<a href="${p.path}">${p.path === '/delete-account' ? 'Delete your data' : p.title}</a>`).join('')}</nav>`;
const foot = `<footer class="foot"><div><a class="brand" href="/"><img src="/icon.svg" alt="" width="30" height="30">Myserly</a><p>Accounting for your home and your business, by <a href="https://tezztechgroup.com">Tezz Technologies</a>.</p></div>
<nav aria-label="More"><a href="/plans">Plans</a><a href="/learn/">Course</a><a href="/learn/23-questions.html">Questions</a><a href="/signin" data-enter>Sign in</a></nav>${legalNav()}</footer>`;
const start = '<a class="button" href="/signin" data-start>Start your free month</a>';

const toggle = (name, label, options) => `<fieldset class="toggle"><legend>${label}</legend>${options.map(([value, text], i) => `<label><input type="radio" name="${name}" value="${value}"${i ? '' : ' checked'}>${text}</label>`).join('')}</fieldset>`;
const plans = `<div class="toggles">${toggle('period', 'Pay', [['month', 'Monthly'], ['year', 'Yearly, 2 months free']])}${toggle('currency', 'Currency', [['USD', 'US dollars'], ['PKR', 'Rupees']])}</div>
<div class="plans">${PLAN_IDS.map((id) => {
  const p = PLANS[id];
  const all = Object.entries(p.price).flatMap(([c, by]) => Object.entries(by).map(([period, minor]) => `data-${c.toLowerCase()}-${period}="${money(minor, c)}"`)).join(' ');
  return `<section class="plan${id === 'solo' ? ' dark' : ''}"><h3>${p.name}</h3><p>${p.text}</p><p class="price"><strong ${all}>${money(p.price.USD.month, 'USD')}</strong> <span data-period>a month</span></p><ul>${p.includes.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
}).join('')}</div>
<p class="under">Try any plan free for a month. No card, and nothing is charged when it ends. ${start}</p>`;

const QUESTIONS = [
  ['Do I need a card for the free month?', 'No. Sign in with Google, choose the plan you want to try, and start. You can change the plan at any time during the month. Nothing is charged when it ends.'],
  ['What happens after the free month?', 'You pay for the plan you want to keep. If you don’t, your books stay as they are: you can still see and download everything, but you can’t add anything new until you have a plan. Nothing is deleted.'],
  ['Does a plan renew by itself?', 'If you pay by card, yes, until you cancel. You can cancel at any time and keep what you paid for. If you send the money by bank or wallet, no: you pay when you want to go on. Either way, everything keeps working for a week if a payment is late.'],
  ['Can it connect to my bank?', 'Not directly yet. You download the statement from your bank as Excel, PDF or CSV, and Myserly reads it, suggests categories and finds what you already recorded.'],
  ['Is there a phone app?', 'Yes, for iPhone and Android. Open <a href="/app/">the app’s page</a> on your phone and add it to your home screen. The apps for Google Play and the App Store come later.'],
  ['Who can see my books?', 'You, and the people you invite. You choose for each of them: everything, only looking, or only what they add themselves. In a family’s books, you can also mark a single expense as private.'],
  ['I made a mistake. Can I fix it?', 'Yes. Change it or void it. Myserly keeps the old entry in the background and records the opposite, the way accountants do, so your history always adds up.'],
];
const questions = `<section class="questions" id="questions"><h2>Good to know</h2><div>${QUESTIONS.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>`;
const faq = { '@type': 'FAQPage', mainEntity: QUESTIONS.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) };

const row = (title, text, picture, link) => `<section class="row"><div><h3>${title}</h3><p>${text}</p>${link ? `<a href="/learn/${link[0]}.html">${link[1]}</a>` : ''}</div>${picture}</section>`;

await writeFile(OUT('index.html'), `${head('Myserly: accounting for your home and your business', 'Spending, budgets, invoices, bills and tax in one place, on the web and on your phone. The first month is free, without a card.', '/', {
  '@type': 'SoftwareApplication', name: 'Myserly', applicationCategory: 'FinanceApplication', operatingSystem: 'Web, Android', url: `${ORIGIN}/`, publisher: { '@type': 'Organization', name: 'Tezz Technologies', url: 'https://tezztechgroup.com' },
  offers: PLAN_IDS.map((id) => ({ '@type': 'Offer', name: PLANS[id].name, price: String(PLANS[id].price.USD.month / 100), priceCurrency: 'USD' })),
})}
<body>
${top}
<main id="main">
<section class="hero"><canvas aria-hidden="true" data-light></canvas>
<div class="words"><h1>Know where your money goes</h1><p>Your spending, your family’s budget, your shop’s invoices and your taxes. One calm place for all of it.</p><p>${start}<a class="button clear" href="/learn/">See how it works</a></p><p class="small-print">Free for a month. No card.</p></div>
<div class="stage">${shot('web-hero', 'The overview of a family’s books in Myserly: what was spent this month, and what is left of the limit', { lazy: false })}${phone('phone-hero', 'The same overview on a phone', false)}</div></section>

<section class="half" id="home"><div class="title"><h2>At home, see the month before it ends</h2><p>Record an expense in a few seconds. Share the books with your partner, so that both of you see the same numbers.</p></div>
${row('An expense in three taps', 'Amount, category, save. Add a photo of the receipt, and split one bill over several categories.', phone('phone-expense', 'Adding an expense of 2,350 rupees for groceries on the phone'), ['05-expenses', 'How to record an expense'])}
${row('Budgets that speak early', 'Give the month a limit, and each category one of its own. You see what is left, not only what is gone.', shot('web-budgets', 'Monthly budgets with what is left in each category'), ['08-repeat-budget', 'How to set a budget'])}
${row('Your bank statement, sorted', 'Bring in the file from your bank. Myserly finds what you already recorded, suggests a category for the rest, and checks the balance at the end.', shot('web-bank-review', 'Lines of a bank statement, each with a suggested category or the matching entry'), ['09-bank-statements', 'How to import a statement'])}
</section>

<section class="half night" id="business"><div class="title"><h2>At work, know who owes you</h2><p>Estimates, invoices, bills and credit notes, with proper double-entry books behind them. You never have to see a debit or a credit.</p></div>
${row('Invoices that look like yours', 'Write an invoice, send it as a PDF, record the payment. What is late stands out by itself.', shot('web-invoice', 'A tax invoice made in Myserly'), ['13-invoices', 'How to send an invoice'])}
${row('The whole business on one screen', 'Profit, what customers owe you, what you owe, and the last six months.', shot('web-shop', 'The overview of a small business, with what customers owe and what it owes vendors'), ['11-business-setup', 'How to set up a business'])}
${row('Tax time without the shoebox', 'See the tax you charged, the tax you paid and the difference, for any period. Download it for your accountant, who gets a free seat.', shot('web-report-tax', 'The tax report of a quarter: tax charged, tax paid and the amount to pay'), ['17-taxes', 'How the tax report works'])}
</section>

<section class="prices" id="plans"><div class="title"><h2>Simple plans, small prices</h2><p>One price for the whole set of books, not for every person in it.</p></div>${plans}</section>
<section class="learn"><div><h2>Learn it at your own pace</h2><p>A free course with a picture of every step, practice for each lesson, and a workbook to print. Your AI assistant can read it too.</p><a class="button light" href="/learn/">Open the course</a></div>${phone('phone-shop', 'A business on the phone')}</section>
${questions}
</main>
${foot}
</body>
</html>
`);

await writeFile(OUT('plans.html'), `${head('Plans and prices | Myserly', 'Home, Solo and Business. Every plan can be tried free for a month, without a card.', '/plans', faq)}
<body>
${top}
<main id="main">
<section class="prices alone"><div class="title"><h1>Simple plans, small prices</h1><p>One price for the whole set of books, not for every person in it. Try any of them free for a month.</p></div>${plans}</section>
${questions}
</main>
${foot}
</body>
</html>
`);

// The phone app opens these. Google lets it link to them only if nothing here leads to buying a plan, so they have no menu.
for (const p of LEGAL) {
  await writeFile(OUT(`${p.path.slice(1)}.html`), `${head(`${p.title} | Myserly`, p.text, p.path)}
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top bare"><span class="brand"><img src="/icon.svg" alt="" width="34" height="34">Myserly</span></header>
<main id="main" class="legal"><h1>${p.title}</h1>
<p class="since">${COMPANY.inForceFrom ? `In force from ${new Date(`${COMPANY.inForceFrom}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}` : '<strong>Draft.</strong> This page is being prepared and isn’t in force yet.'}</p>
${p.body}
</main>
<footer class="foot"><p>Myserly, by ${esc(COMPANY.name)}</p>${legalNav()}</footer>
</body>
</html>
`);
}

await writeFile(OUT('404.html'), `${head('Page not found | Myserly', 'This page doesn’t exist.', '/404')}
<body>
${top}
<main id="main"><section class="prices alone"><div class="title"><h1>This page doesn’t exist</h1><p>The address may have changed. <a href="/">Go to the front page</a> or <a href="/learn/">search the course</a>.</p></div></section></main>
${foot}
</body>
</html>
`);

await writeFile(OUT('robots.txt'), `User-agent: *\nDisallow: /v1/\nDisallow: /auth/\n${PUBLIC ? `Sitemap: ${ORIGIN}/sitemap.xml\n` : ''}`);
const course = [...(await readFile(OUT('learn/sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
if (!course.every((u) => u.startsWith(`${ORIGIN}/learn/`))) throw new Error(`The course was built for another address. Build it with SITE=${ORIGIN}/learn/`);
await writeFile(OUT('sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[`${ORIGIN}/`, `${ORIGIN}/plans`, ...LEGAL.map((p) => ORIGIN + p.path), ...course].map((u) => `<url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`);

// The app itself is never for search engines. The website is, once it has its own address.
let headers = await readFile(here('../web/public/_headers'), 'utf8');
if (PUBLIC) headers = headers.replace(/^ {2}X-Robots-Tag: noindex\n/m, '') + '\n/app.html\n  X-Robots-Tag: noindex\n';
await writeFile(OUT('_headers'), `${headers}\n/site/*\n  Cache-Control: public, max-age=3600\n\n/learn/images/*\n  Cache-Control: public, max-age=3600\n`);
console.log(`Website for ${ORIGIN}${PUBLIC ? '' : ', hidden from search engines'}`);
