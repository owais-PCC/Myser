// Draws the pictures of the Google Play page from the screenshots of the course and the website. Run: NODE_PATH=$(npm root -g) node store/make.cjs
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const at = (p) => path.join(__dirname, p), data = (p, type) => `data:${type};base64,${fs.readFileSync(at(p)).toString('base64')}`;
const shot = (p) => data(`../../${p}.webp`, 'image/webp');
const font = data('../../site/../web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', 'font/woff2');
const icon = fs.readFileSync(at('../../web/public/icon.svg'), 'utf8');
const PHONES = [
  ['1-overview', 'Know where your money goes', 'site/shots/phone-hero', 'forest'],
  ['2-expense', 'An expense in three taps', 'site/shots/phone-expense', 'mint'],
  ['3-budgets', 'See the limit before you reach it', 'course/shots/phone-budgets', 'forest'],
  ['4-business', 'Your whole shop on one screen', 'site/shots/phone-shop', 'mint'],
  ['5-invoices', 'Know who still owes you', 'course/shots/phone-invoices', 'forest'],
  ['6-reports', 'Ready for your accountant', 'course/shots/phone-reports', 'mint'],
];
const css = `@font-face{font-family:G;src:url(${font});font-weight:100 900}*{margin:0;box-sizing:border-box}body{font-family:G;overflow:hidden;position:relative}
h1{font-weight:640;letter-spacing:-.04em;line-height:1.02;text-wrap:balance}.forest{background:radial-gradient(110% 60% at 90% 0,#35c088 0,transparent 100%),radial-gradient(80% 50% at 0 40%,#0c6b4d 0,transparent 100%),#052a22;color:#fff}.mint{background:radial-gradient(100% 60% at 100% 0,#a9ecd0 0,transparent 100%),#e3f5ec;color:#0f1f1a}
.phone{border:18px solid #071611;border-radius:92px;overflow:hidden;background:#071611;box-shadow:0 70px 130px -40px #021712cc}.phone img{display:block;width:100%;border-radius:74px}`;
(async () => {
  const b = await chromium.launch();
  const draw = async (name, width, height, cls, body) => { const p = await b.newPage({ viewport: { width, height } }); await p.setContent(`<style>${css}body{width:${width}px;height:${height}px}</style><body class="${cls}">${body}`); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: at(`pictures/${name}.png`) }); await p.close(); };
  await Promise.all([
    ...PHONES.map(([name, title, file, cls]) => draw(name, 1080, 1920, cls, `<h1 style="font-size:106px;padding:104px 80px 0;width:1040px">${title}</h1><div class="phone" style="position:absolute;top:440px;left:150px;width:780px"><img src="${shot(file)}"></div>`)),
    // Google rounds the corners itself.
    draw('icon', 512, 512, '', icon.replace('rx="10"', '').replace('<svg', '<svg width="512" height="512" style="display:block"')),
    draw('feature', 1024, 500, 'forest', `<h1 style="font-size:78px;padding:110px 0 0 64px;width:610px">Know where your money goes</h1><p style="padding:26px 0 0 64px;font-size:28px;color:#d5e8de">For your home and your business</p><div class="phone" style="position:absolute;top:64px;right:72px;width:290px;border-width:9px;border-radius:44px"><img style="border-radius:35px" src="${shot('site/shots/phone-hero')}"></div>`),
  ]);
  await b.close();
})();
