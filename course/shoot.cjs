// Takes every screenshot of the course. Run `node seed.mjs` first. `node shoot.cjs web-home` runs one part.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const { email, home, shop } = JSON.parse(fs.readFileSync(path.join(__dirname, '.demo.json')));
const WEB = process.env.WEB ?? 'http://localhost:5173', PHONE = process.env.PHONE ?? 'http://localhost:9000', OUT = process.env.OUT ?? path.join(__dirname, 'shots');
/** Without the numbers, for the website. */
const CLEAN = process.env.CLEAN === '1';
const only = process.argv[2];
// Every picture is taken on the same day, so that they tell one story.
const NOW = Date.parse('2026-12-20T09:41:00+05:00');
const clock = (now) => { const Real = Date, shift = now - Real.now(); window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } }; };

async function tools(p, prefix, settle) {
  const wait = (ms) => p.waitForTimeout(ms);
  /** marks: [[locator, where]], numbered in order. where: which corner the number sits on. */
  const shot = async (name, marks = [], { around, pad = 24, height } = {}) => {
    if (prefix === 'phone') await p.mouse.move(195, 330);
    await wait(settle);
    // Messages that come and go, and the unique address this login has, are not part of the lesson.
    if (prefix === 'web') await p.evaluate(() => { document.querySelector('[data-sonner-toaster]')?.style.setProperty('display', 'none'); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) w.currentNode.data = w.currentNode.data.replace(/sara\.\d+@/, 'sara@'); });
    const at = [];
    for (const [l, where = 'left'] of (CLEAN ? [] : marks).map((m) => (Array.isArray(m) ? m : [m]))) {
      const b = await l.first().boundingBox();
      if (!b) throw new Error(`${name}: nothing to mark at ${l}`);
      const x = { left: b.x - 12, right: b.x + b.width + 18, top: b.x + b.width / 2, inside: b.x + b.width - 22 }[where];
      at.push([x, where === 'top' ? b.y - 9 : b.y + b.height / 2]);
    }
    await p.evaluate((list) => { for (const [i, [x, y]] of list.entries()) { const d = document.createElement('div'); d.className = 'mark-n'; d.textContent = i + 1; d.style.cssText = `position:fixed;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border-radius:50%;background:#d8502a;color:#fff;font:600 15px/24px Inter,sans-serif;text-align:center;border:2px solid #fff;box-shadow:0 2px 8px #0006;z-index:2147483647;pointer-events:none;box-sizing:border-box`; document.documentElement.append(d); } }, at);
    let clip;
    if (around) { const b = await around.first().boundingBox(); const v = p.viewportSize(); const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad); clip = { x, y, width: Math.min(v.width, b.x + b.width + pad) - x, height: Math.min(v.height, b.y + b.height + pad) - y }; }
    if (height) clip = { x: 0, y: 0, width: p.viewportSize().width, height };
    await require('sharp')(await p.screenshot({ clip })).webp({ quality: 86 }).toFile(path.join(OUT, `${prefix}-${name}.webp`));
    await p.evaluate(() => document.querySelectorAll('.mark-n').forEach((d) => d.remove()));
    console.log('ok', `${prefix}-${name}`);
  };
  return { p, wait, shot };
}

async function web(part, run, { signedIn = true, au = false, height = 760 } = {}) {
  const b = await chromium.launch({ args: ['--lang=en-GB'] });
  const c = await b.newContext({ viewport: { width: 1080, height }, deviceScaleFactor: 2, locale: au ? 'en-AU' : 'en-PK', timezoneId: au ? 'Australia/Sydney' : 'Asia/Karachi' });
  await c.addInitScript(clock, NOW);
  const p = await c.newPage(); p.setDefaultTimeout(7000); p.on('pageerror', (e) => console.log(part, 'ERR', e.message));
  const t = await tools(p, 'web', 700);
  // While a dialog is open, only what is in it counts.
  const top = p.locator('body:not(:has([role=dialog],[role=alertdialog])),[role=dialog],[role=alertdialog]');
  const row = (x) => p.getByRole('row', { name: x }).getByRole('link').first();
  const btn = (name, o) => top.getByRole('button', { name, ...o }).first(), label = (x) => top.getByLabel(x).first(), dialog = p.locator('[role=dialog],[role=alertdialog]').last();
  const go = async (e, u = '') => { await p.goto(`${WEB}/e/${e}/${u}`); await p.locator('main').waitFor(); await t.wait(900); };
  const pick = async (l, name) => { await l.click(); await p.getByRole('option', { name }).first().click(); await t.wait(250); };
  const esc = async () => { await p.keyboard.press('Escape'); await t.wait(350); };
  try {
    if (signedIn) { await p.goto(`${WEB}/signin`); await label('Email').fill(email); await label('Password').fill('password1'); await btn(/^Sign in$/).click(); await p.waitForURL(/\/e\//); }
    await run({ ...t, btn, label, row, dialog, go, pick, esc });
  } catch (e) { console.log('FAIL', part, e.message.slice(0, 700)); await p.screenshot({ path: `/tmp/fail-${part}.png` }); }
  await b.close();
}

async function phone(part, run, { au = false } = {}) {
  const b = await chromium.launch({ args: ['--lang=en-GB'] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: au ? 'en-AU' : 'en-PK', timezoneId: au ? 'Australia/Sydney' : 'Asia/Karachi' });
  await c.addInitScript(clock, NOW);
  const p = await c.newPage(); p.setDefaultTimeout(9000);
  const t = await tools(p, 'phone', 1300);
  const btn = (name, o = {}) => p.getByRole('button', { name, ...o }).or(p.getByRole('checkbox', { name, ...o })).first();
  const tap = async (x, o) => { await btn(x, o).click(); await t.wait(800); };
  const put = async (l, v) => { await p.getByLabel(l).first().click(); await t.wait(300); await p.keyboard.type(v, { delay: 12 }); await t.wait(200); };
  const tab = async (x) => { await p.getByRole('tab', { name: x }).or(btn(x, { exact: true })).first().click(); await t.wait(1000); };
  const down = async (y = 600) => { await p.mouse.move(195, 500); await p.mouse.wheel(0, y); await t.wait(900); };
  const esc = async () => { await p.keyboard.press('Escape'); await t.wait(600); };
  const keys = async (s) => { for (const k of s) await btn(k, { exact: true }).click(); await t.wait(300); };
  const start = async () => {
    await p.goto(PHONE); await p.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 40000 }); await t.wait(1500);
    await p.evaluate(() => document.querySelector('flt-semantics-placeholder').click()); await btn('Continue with Google').waitFor();
  };
  try {
    await start();
    if (part !== 'phone-signin') { await put('Email', email); await put('Password', 'password1'); await tap('Sign in'); await t.wait(1800); if (au) { await tab('More'); await tap(/Harbour/); await tab('Overview'); await t.wait(800); } }
    await run({ ...t, btn, tap, put, tab, down, esc, keys, back: () => tap('Back') });
  } catch (e) { console.log('FAIL', part, e.message.slice(0, 500)); await p.screenshot({ path: `/tmp/fail-${part}.png` }); }
  await b.close();
}

const parts = {
  'web-setup': () => web('web-setup', async ({ p, shot, btn, label }) => {
    await p.goto(`${WEB}/signin`); await label('Email').fill(`sara${Date.now()}@example.com`); await label('Password').fill('password1'); await btn('Create account').click(); await p.waitForURL(/start/);
    await shot('start-plan', ['Home', 'Solo', 'Business'].map((name) => [p.getByRole('heading', { name }), 'right']));
    await btn('Start free month with Home').click(); await p.waitForURL(/new/); await label('Name').fill('Our home'); await btn('Continue').click(); await p.waitForURL(/setup/);
    for (const [kind, name, amount] of [[/^Bank account/, 'Meezan Bank', '120,000'], [/^Mobile wallet/, 'JazzCash', '2,500']]) {
      if (name === 'JazzCash') await btn('Add another place').click();
      await btn(kind).click(); await btn(name).click(); await label(/How much/).fill(amount); await btn(/^Add$/).click(); await p.locator('li').getByText(name).waitFor();
    }
    await shot('setup-places');
    await btn('That’s all').click(); await p.getByRole('link', { name: 'Set up the rest now' }).click(); await p.waitForURL(/budget/);
    await label(/most you want/).fill('160,000'); await btn('Also set limits by category').click(); await label(/Rent/).fill('50,000'); await btn(/Share out/).click(); await p.getByText('rough guess').waitFor(); await shot('setup-budget');
  }, { signedIn: false, height: 860 }),
  'web-start': () => web('web-start', async ({ p, shot, btn, label, pick, go, esc, dialog }) => {
    await go(home); await p.goto(`${WEB}/new`); await p.getByText('Kind of books').waitFor();
    await label('Name').fill('Our home'); await pick(label('Country'), 'Pakistan');
    await shot('new-books', [p.getByText('Personal', { exact: true }), [label('Name'), 'inside'], [label('Country'), 'inside'], [label('Currency'), 'inside'], btn('Create')]);
    await go(home); await shot('hero'); await shot('overview', [[p.getByRole('combobox').first(), 'inside'], [p.getByRole('link', { name: 'Transactions' }), 'inside'], [btn(/^New/), 'left'], [p.getByText('Net worth', { exact: true }), 'left'], [p.getByText('Last six months'), 'left']]);
    await btn(/^New/).click(); await shot('new-menu', [], { around: dialog });
    await esc();
  }),
  'web-accounts': () => web('web-accounts', async ({ p, shot, btn, label, go, esc, dialog }) => {
    await go(home, 'accounts'); await shot('accounts', [btn('Add account'), btn('Set balance'), [p.getByText('Categories', { exact: true }), 'right']]);
    await btn('Add account').click(); await label('Name').fill('JazzCash'); await shot('add-account', [[label('Name'), 'inside'], [label('Kind'), 'inside'], btn('Save')], { around: dialog }); await esc();
    await btn('Set balance').click(); await shot('set-balance', [], { around: dialog }); await esc();
    await p.getByText('Categories', { exact: true }).first().click(); await p.waitForTimeout(500); await shot('categories', [btn(/^Add/)]);
    await btn(/^Add/).click(); await label('Name').fill('Donations'); await shot('add-category', [[label('Name'), 'inside'], p.getByText('Tax-deductible', { exact: true }), btn('Save')], { around: dialog });
  }),
  'web-money': () => web('web-money', async ({ p, shot, btn, label, go, pick, esc, dialog, wait }) => {
    await go(home, 'transactions'); await shot('transactions', [[label('Search'), 'inside'], [label('Type'), 'inside'], [label('From'), 'inside'], btn(/Download/)]);
    const add = async (what) => { await p.keyboard.press('n'); await dialog.getByText(what, { exact: true }).click(); await wait(500); };
    await add('Expense'); await label(/^Amount/).fill('2,350'); await pick(label('Category'), 'Groceries'); await label('Paid to').fill('Al-Fatah'); await wait(200);
    await shot('expense', [[label(/^Amount/), 'inside'], [label('Category'), 'inside'], [label('Paid to'), 'inside'], [label('Paid from'), 'inside'], [label('Date'), 'inside'], btn('Save')], { around: dialog });
    await btn('Split between categories').click(); await pick(label('Category 2'), 'Health'); await label('Amount 2').fill('650'); await label('Amount 1').fill('1,700'); await shot('split', [[label('Amount 1'), 'inside'], [label('Amount 2'), 'inside'], [p.getByText(/^Total/), 'left']], { around: dialog }); await esc(); await go(home, 'transactions');
    await add('Income'); await label(/^Amount/).fill('12,000'); await pick(label('Category'), 'Gift').catch(() => esc()); await label('From').fill('Ammi'); await shot('income', [], { around: dialog }); await esc(); await go(home, 'transactions');
    await add('Transfer'); await label(/^Amount/).fill('10,000'); await pick(label('From'), 'Main bank'); await pick(label('To'), 'Cash'); await shot('transfer', [[label(/^Amount/), 'inside'], [label('From'), 'inside'], [label('To'), 'inside'], btn('Save')], { around: dialog }); await go(home, 'transactions');
    await p.getByText('Dvago Pharmacy').first().click(); await wait(500); await shot('edit', [[label(/^Amount/), 'inside'], btn('Delete'), btn('Save')], { around: dialog });
    await btn('Delete').click(); await shot('delete', [], { around: dialog });
  }, { height: 900 }),
  'web-plan': () => web('web-plan', async ({ p, shot, btn, label, go, pick, dialog, wait }) => {
    await go(home, 'recurring'); await shot('recurring', [[btn('Add recurring'), 'left'], [btn(/^Skip/), 'top'], [btn(/^Add Storm/), 'top']]);
    await btn('Add recurring').click(); await wait(400); await label(/^Amount/).fill('65,000'); await pick(label('Category'), 'Rent'); await label('Paid to').fill('Landlord');
    await shot('repeat', [[label('First date'), 'inside'], [label('Repeat'), 'inside'], [label('On each date'), 'inside'], btn('Save')], { around: dialog });
    await go(home, 'budgets'); await shot('budgets', [[p.getByText('Monthly limit'), 'right'], [btn(/Add budget/), 'left']]);
    await btn('Add budget').click(); await wait(400); await shot('add-budget', [], { around: dialog });
    await go(home, 'reports'); await shot('report-income', [[label('Report'), 'inside'], [label('Period'), 'inside'], [btn('CSV'), 'top'], [btn(/Print/), 'top']]);
    await go(home, 'reports?view=worth'); await shot('report-worth');
    await go(home, 'reports?view=deductible'); await shot('report-deductible');
  }, { height: 860 }),
  'web-bank': () => web('web-bank', async ({ p, shot, btn, label, go, pick, dialog, wait }) => {
    await go(home, 'bank'); await shot('bank-empty', [btn('Choose a file')]);
    await btn('Choose a file').click(); await pick(label('Which account is it for?'), 'Main bank'); await p.locator('input[type=file]').setInputFiles(path.join(__dirname, 'files/demo-statement.csv')); await p.getByRole('button', { name: /^Bring in/ }).waitFor();
    await shot('bank-file', [[label('Which account is it for?'), 'inside'], [p.getByLabel('The first lines of the file'), 'top'], btn('Something looks wrong'), btn(/^Bring in/)], { around: dialog });
    await btn('Something looks wrong').click(); await wait(400); await shot('bank-columns', [], { around: dialog });
    await btn(/^Bring in/).click(); await p.getByText(/^To review \(/).waitFor(); await wait(5000); await shot('bank-review', [[btn(/^Confirm/), 'top'], [p.getByLabel(/^Category for/).first(), 'top'], [btn(/^More for/), 'top']]);
    await btn(/^More for/).click(); await shot('bank-more', [], { around: dialog }); await p.keyboard.press('Escape'); await wait(300);
    if (await p.getByRole('button', { name: /^Confirm/ }).count()) { await btn(/^Confirm/).click(); await wait(2500); }
    for (const [who, category] of [['Daraz', 'Clothes'], ['Sms', /^.{0,4}Other/]]) { await pick(p.getByLabel(new RegExp(`^Category for ${who}`)).first(), category); await btn(new RegExp(`^Add ${who}`)).click(); await wait(1500); }
    await wait(800); await shot('bank-done');
    await p.getByRole('button', { name: /^Check/ }).first().click(); await p.getByText('Your books say', { exact: true }).waitFor(); await wait(500); await shot('check', [[label('At the end of'), 'inside'], [label(/^Your bank says/), 'inside'], [p.getByRole('checkbox').first(), 'left']], { around: dialog });
    await p.getByRole('checkbox').first().click(); await p.getByText('They match').waitFor(); await shot('check-match', [[p.getByText('They match'), 'left'], btn('Mark as checked')], { around: dialog });
    await btn('Mark as checked').click(); await p.getByText(/Matches up to/).waitFor(); await shot('checked', [[p.getByText(/Matches up to/), 'left']]);
  }, { height: 880 }),
  'web-sell': () => web('web-sell', async ({ p, row, shot, btn, label, go, pick, dialog, wait, esc }) => {
    await go(shop); await shot('shop', [[p.getByText('Customers owe you'), 'left'], [p.getByText('You owe vendors'), 'left']]);
    await p.keyboard.press('n'); await shot('shop-new', [], { around: dialog }); await esc();
    await go(shop, 'settings'); await p.getByText('Invoices and tax').scrollIntoViewIfNeeded(); await p.getByText('Invoices and tax').evaluate((n) => n.scrollIntoView({ block: 'start' })); await shot('tax-setup', [[label(/^Your details/), 'inside'], [label('ABN'), 'inside'], p.getByText(/registered for GST/), [p.getByText('Tax rates', { exact: true }), 'right']]);
    await go(shop, 'contacts'); await shot('contacts', [btn('Add contact')]); await btn('Add contact').click(); await label('Name').fill('Harvest Bakery'); await label('Email').fill('orders@harvest.example'); await shot('add-contact', [[label('Name'), 'inside'], [label('Email'), 'inside'], [label('Days to pay'), 'inside'], btn('Save')], { around: dialog });
    await go(shop, 'invoices/estimates'); await shot('estimates'); await row(/EST-0001/).click(); await p.getByRole('button', { name: 'Accepted' }).waitFor(); await shot('estimate', [[btn('Accepted'), 'top'], [p.getByRole('link', { name: 'Make invoice' }), 'top'], [btn(/Print/), 'top']]);
    await go(shop, 'invoices'); await shot('invoices', [[label('Status'), 'inside'], [p.getByText('Overdue').first(), 'right'], [p.getByRole('link', { name: 'New invoice' }), 'left']]);
    await p.setViewportSize({ width: 1280, height: 760 }); await go(shop, 'invoices/new'); await pick(label('Customer'), 'Bayview Hotel'); await p.getByLabel(/^Description/).first().fill('House blend, 1 kg bags'); await p.getByLabel(/^Quantity/).first().fill('20'); await p.getByLabel(/^Unit price/).first().fill('28.50'); await p.getByLabel(/^Tax/).first().click(); await p.getByRole('option', { name: /GST/ }).first().click(); await wait(300);
    await shot('invoice-new', [[label('Customer'), 'inside'], [p.getByLabel(/^Description/).first(), 'inside'], [p.getByLabel(/^Tax/).first(), 'top'], [btn('Add a line'), 'left'], [btn('Save draft'), 'left']]);
    await btn('Save draft').click(); await p.setViewportSize({ width: 1080, height: 860 }); await btn('Issue invoice').waitFor(); await shot('invoice-draft', [[btn('Delete'), 'top'], [p.getByRole('link', { name: 'Edit' }), 'top'], [btn('Issue invoice'), 'top']]);
    await btn('Issue invoice').click(); await shot('invoice-issue', [], { around: dialog }); await dialog.getByRole('button', { name: 'Issue invoice' }).click(); await btn('Record payment').waitFor(); await wait(600);
    await shot('invoice', [[btn('Void'), 'top'], [p.getByRole('link', { name: 'Credit', exact: true }), 'top'], [btn(/Print/), 'top'], [btn('Record payment'), 'top']]);
    await btn('Void').click(); await shot('void', [], { around: dialog }); await esc();
    await btn('Record payment').click(); await wait(400); await shot('payment', [[dialog.getByRole('textbox').first(), 'inside'], [label('Date'), 'inside'], [label('Paid into'), 'inside'], dialog.getByRole('button', { name: 'Save' })], { around: dialog }); await esc();
    await go(shop, 'bills'); await shot('bills', [[p.getByRole('link', { name: 'New bill' }), 'left'], [p.getByText('Unpaid').first(), 'right']]);
  }, { au: true, height: 860 }),
  'web-tax': () => web('web-tax', async ({ p, row, shot, label, go, dialog, wait, btn }) => {
    await go(shop, 'invoices'); await row(/INV-0002/).click(); await p.getByRole('link', { name: 'Credit', exact: true }).waitFor(); await p.getByRole('link', { name: 'Credit', exact: true }).click(); await p.getByText('Save draft').waitFor(); await wait(600); await shot('credit-new', [[p.getByLabel(/^Quantity/).first(), 'inside'], [p.getByRole('button', { name: 'Save draft' }), 'left']]);
    await go(shop, 'reports'); await shot('report-profit'); await go(shop, 'reports?view=tax'); await shot('report-tax', [[p.getByText('Tax you charged'), 'left'], [p.getByText('Tax you paid'), 'left'], [p.getByText('To pay'), 'left']]);
    await go(shop, 'reports?view=invoice'); await shot('report-owed'); await go(shop, 'reports?view=sheet'); await shot('report-sheet');
    await go(home, 'settings'); await p.getByText('Members', { exact: true }).evaluate((n) => n.scrollIntoView({ block: 'center' })); await shot('members', [[btn('Invite'), 'left']]); await btn('Invite').click(); await label('Email').fill('bilal@example.com'); await shot('invite', [[label('Email'), 'inside'], [label('What they can do'), 'inside'], [btn('Invite', { exact: true }), 'left']], { around: dialog });
    await btn('Invite', { exact: true }).click(); await p.getByText('Send this link').waitFor(); await p.getByLabel('Invite link').evaluate((n) => { n.value = 'https://myserly.example/invite#sample'; }); await shot('invite-link', [], { around: dialog }); await p.keyboard.press('Escape');
    await p.evaluate(() => window.scrollTo(0, 0)); await wait(300); await shot('settings', [[label('Name'), 'inside'], [label(/Timezone|Time zone/), 'inside'], [label('Lock the books through'), 'inside']]);
  }, { au: true, height: 820 }),
  'web-your-plan': () => web('web-your-plan', async ({ p, shot, btn }) => {
    await p.goto(`${WEB}/my-plan`); await p.getByRole('heading', { name: 'Solo' }).waitFor(); await shot('your-plan', [[p.getByText(/^Business plan, free/), 'left'], [p.getByText('Yearly, 2 months free'), 'top'], [btn('Pay for Home'), 'top']]);
  }),
  // For the front page of the website.
  'web-front': () => web('web-front', async ({ shot, go }) => { await go(home); await shot('hero'); await go(shop); await shot('shop'); }),
  'phone-signin': () => phone('phone-signin', async ({ shot }) => { await shot('signin', [], { height: 610 }); }),
  'phone-home': () => phone('phone-home', async ({ p, shot, wait, tap, tab, put, keys, btn, back, down, esc }) => {
    await shot('hero'); await shot('overview', [[btn('Add', { exact: true }), 'top']]); await tap('Add', { exact: true }); await keys('2350'); await tap(/Groceries/); await put(/Paid to/, 'Al-Fatah'); await shot('expense', [[btn(/Groceries/), 'top'], [p.getByLabel(/Paid to/), 'inside'], [btn(/Add a receipt|Receipt/), 'left'], [btn('Save'), 'top']]); await tap('Close'); await esc();
    await tab('Transactions'); await shot('transactions'); await p.getByText('Khaadi').first().click().catch(async () => { console.log(await p.evaluate(() => [...document.querySelectorAll('flt-semantics')].map((x) => x.getAttribute('role') + ':' + (x.getAttribute('aria-label') || x.innerText || '').slice(0, 40)).join(' | ').slice(0, 1800))); throw new Error('no row'); }); await wait(800); await shot('details', [[btn('Edit', { exact: true }), 'top'], [btn('Delete'), 'top']]); await esc();
    await tab('Budgets'); await shot('budgets'); await tab('More'); await shot('more', [], { height: 610 }); await tap(/Accounts/); await shot('accounts'); await back(); await tap(/Reports/); await shot('reports');
  }),
  'phone-bank': () => phone('phone-bank', async ({ p, shot, tap, tab, btn, wait }) => {
    await tab('More'); await tap(/Bank statements/); await tap(/Import statement|Choose a file/); await tap(/Which account/); await tap(/Savings/); await shot('bank-choose', [[btn(/Which account/), 'top'], [btn(/Choose the file from/), 'top']]);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), btn(/Choose the file from/).click()]); await chooser.setFiles(path.join(__dirname, 'files/demo-statement.csv')); await wait(2000); await shot('bank-file');
    await tap(/^Bring in \d/); await wait(5000); await shot('bank', [[btn(/^Category for/), 'top'], [btn(/^Confirm/), 'top']]);
  }),
  'phone-shop': () => phone('phone-shop', async ({ shot, tap, tab, btn, esc, down }) => {
    await shot('shop'); await tap('Add something new'); await shot('shop-new'); await esc(); await tab('Invoices'); await shot('invoices'); await tap(/INV-0004|INV-0003/); await shot('invoice', [[btn('Send as PDF'), 'left']]); await tap(/^More/); await shot('invoice-more');
  }, { au: true }),
};
(async () => { const names = Object.keys(parts).filter((n) => !only || n.startsWith(only)); for (let i = 0; i < names.length; i += 4) await Promise.all(names.slice(i, i + 4).map((n) => parts[n]())); })();
