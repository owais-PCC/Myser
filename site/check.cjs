// Opens the finished site in a browser: every page, on a phone and on a computer, and that addresses lead to the right place.
const { chromium } = require('playwright');
const B = (process.argv[2] ?? 'http://localhost:8790').replace(/\/$/, ''), out = process.argv[3];
(async () => {
  const b = await chromium.launch(); let bad = 0; const say = (x) => { bad++; console.log('PROBLEM', x); };
  const open = async (o) => { const p = await (await b.newContext(o)).newPage(); p.on('pageerror', (e) => say(e.message)); p.on('console', (m) => m.type() === 'error' && !/401|404/.test(m.text()) && say(m.text())); return p; };
  const full = async (p, name) => { if (!out) return; await p.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } scrollTo(0, 0); }); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
  await Promise.all([
    (async () => { const p = await open({ viewport: { width: 1440, height: 900 } }); await p.goto(`${B}/`); await full(p, 'front'); await p.locator('.top').getByRole('link', { name: 'Plans' }).click(); await p.waitForURL('**/plans');
      await p.getByText('Yearly, 2 months free').click(); await p.getByText('Rupees').click(); if (!(await p.locator('.plan').nth(1).innerText()).includes('Rs 12,000')) say('the prices do not change'); await full(p, 'plans');
      await p.evaluate(() => localStorage.setItem('myser.last-entity', 'x')); await p.goto(`${B}/`); await p.locator('.top').getByText('Open my books').waitFor(); })(),
    (async () => { const p = await open({ viewport: { width: 360, height: 780 }, timezoneId: 'Asia/Karachi' }); for (const u of ['/', '/plans', '/nothing-here']) { await p.goto(B + u); const w = await p.evaluate(() => document.documentElement.scrollWidth); if (w > 360) say(`${u} is ${w} wide on a phone`); await full(p, `phone${u.replace('/', '-')}`); } await p.goto(`${B}/plans`); if (!(await p.locator('.plan').first().innerText()).includes('Rs 450')) say('no rupees in Pakistan'); })(),
    (async () => { const p = await open({}); for (const [u, text] of [['/signin', 'Sign in or create an account'], ['/my-plan', 'Sign in or create'], ['/e/x/invoices', 'Sign in or create'], ['/learn', 'one step at a time'], ['/learn/05-expenses.html', 'I did this']]) { await p.goto(B + u); await p.getByText(text).first().waitFor({ timeout: 8000 }).catch(() => say(`${u} does not show “${text}”`)); }
      for (const [u, status, type] of [['/nothing', 404, 'html'], ['/v1/me', 401, 'json'], ['/v1/nothing', 401, 'json'], ['/health', 200, 'json'], ['/llms.txt', 200, 'text/plain'], ['/learn/llms-full.txt', 200, 'text/plain'], ['/learn/myserly-workbook.pdf', 200, 'pdf'], ['/sitemap.xml', 200, 'xml'], ['/robots.txt', 200, 'text'], ['/site/shots/web-hero.webp', 200, 'webp']]) { const r = await p.request.get(B + u); if (r.status() !== status || !r.headers()['content-type']?.includes(type)) say(`${u}: ${r.status()} ${r.headers()['content-type']}`); } })(),
  ]);
  await b.close(); console.log(bad ? `${bad} problems` : 'The site is fine'); process.exitCode = bad ? 1 : 0;
})();
