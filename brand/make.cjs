// Draws Myserly's sign, the ring, for the website, Android and iPhone (ADR-046). Run: NODE_PATH=$(npm root -g) node brand/make.cjs
// Then mobile/store/make.cjs. The app draws the same ring itself: class Mark in mobile/lib/motion.dart.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const at = (p) => path.join(__dirname, '..', p);
// Three quarters of a ring, and a dot where the rest would be: what is spent, and what is left.
const ring = (a, rest, dot) => `<circle cx="50" cy="50" r="26" fill="none" stroke="${rest}" stroke-width="14"/><path d="M50 24A26 26 0 1 1 24 50" fill="none" stroke="${a}" stroke-width="14" stroke-linecap="round"/><circle cx="31.6" cy="31.6" r="7" fill="${dot}"/>`;
const COLOUR = ring('#a9ecd0', '#ffffff2e', '#d8f59a');
const light = '<defs><radialGradient id="a" cx=".85" cy=".1" r="1.15"><stop stop-color="#1f8f67"/><stop offset=".55" stop-color="#0b5a41"/><stop offset="1" stop-color="#052a22"/></radialGradient></defs>';
const svg = (rx, inner = COLOUR, box = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${rx === null ? '' : `${light}<rect width="100" height="100" rx="${rx}" fill="url(#a)"/>`}${inner}</svg>\n`;
fs.writeFileSync(at('web/public/icon.svg'), svg(30));

const res = (d, f) => `mobile/android/app/src/main/res/mipmap-${d}/${f}.png`;
const jobs = [];
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  jobs.push([res(d, 'ic_launcher'), 48 * k, svg(30), true]);
  // Android cuts this to any shape, and only the middle 66 of 108 is always seen.
  jobs.push([res(d, 'ic_launcher_foreground'), 108 * k, svg(null, COLOUR, '-10 -10 120 120'), true]);
  // Themed icons use only the shape, so the rest of the ring is left out.
  jobs.push([res(d, 'ic_launcher_shape'), 108 * k, svg(null, ring('#fff', 'none', '#fff'), '-10 -10 120 120'), true]);
}
const ios = 'mobile/ios/Runner/Assets.xcassets/AppIcon.appiconset/';
for (const f of fs.readdirSync(at(ios)).filter((x) => x.endsWith('.png'))) { const [, size, k] = f.match(/-([\d.]+)x[\d.]+@(\d)x/); jobs.push([ios + f, Math.round(size * k), svg(0), false]); }
jobs.push(['mobile/assets/icon.png', 224, svg(30), true], ['mobile/store/pictures/icon.png', 512, svg(0), false]);
(async () => {
  const b = await chromium.launch();
  for (const [file, size, picture, clear] of jobs) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${picture}`);
    await p.screenshot({ path: at(file), omitBackground: clear }); await p.close();
  }
  await b.close(); console.log(`${jobs.length} icons`);
})();
