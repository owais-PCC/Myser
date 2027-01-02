// Builds the web app, the course and the website, updates the database, and puts all online as one Worker.
// Usage: node scripts/deploy.mjs <environment in wrangler.jsonc> [--pack]
// --pack puts the web app's files inside the Worker. Only needed where Cloudflare's file upload is not possible.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMPANY } from '../../site/company.mjs';
import { packWeb } from './pack-web.mjs';

/** The sign-in buttons to show. Each needs its keys set as secrets. */
const SIGN_IN = { test: 'google', live: 'google' };
/** Search engines may only find the website at its own address, or they would keep sending people to the old one. And only once its terms count. */
const PUBLIC = { test: false, live: Boolean(COMPANY.inForceFrom) };

const api = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.argv[2];
const stop = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};
if (!(env in SIGN_IN)) stop(`Name an environment: ${Object.keys(SIGN_IN).join(', ')}`);

const lines = readFileSync(join(api, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const all = JSON.parse(lines);
const config = all.env[env];
if (JSON.stringify(config).includes('SET-ME')) stop(`Replace every SET-ME under env.${env} in api/wrangler.jsonc first. See docs/DEPLOY.md.`);
const origin = config.vars.WEB_ORIGIN;
if (origin !== config.vars.API_ORIGIN || !origin.startsWith('https://')) stop('WEB_ORIGIN and API_ORIGIN must be the same https address.');

const run = (command, cwd = api, extra = {}) => {
  console.log(`\n> ${command}`);
  try {
    execSync(command, { cwd, stdio: 'inherit', env: { ...process.env, ...extra } });
  } catch {
    stop(`Stopped: "${command}" failed. Nothing after it was done.`);
  }
};

/** Puts the pictures that aren't in the bucket yet there. */
async function upload(bucket, files) {
  const at = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${bucket}/objects`;
  const headers = { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` };
  const have = new Set();
  for (let cursor = ''; ;) {
    const page = await (await fetch(`${at}?per_page=1000${cursor && `&cursor=${encodeURIComponent(cursor)}`}`, { headers })).json();
    if (!page.success) stop(`Can't read the bucket ${bucket}: ${JSON.stringify(page.errors)}`);
    for (const o of page.result) have.add(o.key);
    cursor = page.result_info?.is_truncated ? page.result_info.cursor : '';
    if (!cursor) break;
  }
  const missing = files.filter((f) => !have.has(f.key));
  console.log(`\n> ${missing.length} of ${files.length} pictures are new`);
  while (missing.length) {
    await Promise.all(missing.splice(0, 4).map(async ({ key, full, type }) => {
      const send = () => fetch(`${at}/${key}`, { method: 'PUT', headers: { ...headers, 'content-type': type }, body: readFileSync(full) });
      let put = await send();
      // Cloudflare asks to slow down when many files come at once.
      for (let wait = 5; put.status === 429 && wait <= 40; wait *= 2) {
        await new Promise((r) => setTimeout(r, wait * 1000));
        put = await send();
      }
      if (!put.ok) stop(`Could not upload ${full}: ${put.status} ${await put.text()}`);
    }));
  }
}

run('npm run build', join(api, '..', 'web'), { VITE_API_ORIGIN: '', VITE_SIGN_IN: SIGN_IN[env] });
run('npm run build', join(api, '..', 'course'), { SITE: `${origin}/learn/` });
run('npm run build', join(api, '..', 'site'), { SITE_ORIGIN: origin, SITE_PUBLIC: PUBLIC[env] ? 'yes' : 'no' });
run('sh tool/web.sh', join(api, '..', 'mobile'));
run('npm run check');
let packed = '';
if (process.argv.includes('--pack')) {
  const { path, stored, bucket } = packWeb(api, all, env);
  await upload(bucket, stored);
  packed = ` --config ${path}`;
}
// Before the code, so new code never meets an old database. Migrations must therefore also suit the code already running.
run(`npx wrangler d1 migrations apply DB --env ${env} --remote`);
run(`npx wrangler deploy --env ${env}${packed}`);

console.log(`\nChecking ${origin}`);
const post = { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ provider: 'google', callbackURL: `${origin}/open` }) };
const checks = [
  ['The API answers', '/health', {}, async (r) => (await r.json()).ok],
  ['The website opens', '/', {}, async (r) => (await r.text()).includes('data-start')],
  ['The course opens', '/learn/', {}, async (r) => (await r.text()).includes('Learn Myserly')],
  ['Its pictures are there', '/learn/images/web-hero.webp', {}, async (r) => r.ok && r.headers.get('content-type') === 'image/webp'],
  ['The privacy policy opens', '/privacy', {}, async (r) => (await r.text()).includes('What we store')],
  ['The web app opens', '/signin', {}, async (r) => (await r.text()).includes('<div id="root">')],
  ['The phone app opens', '/app/', {}, async (r) => { const at = (await r.text()).match(/\/app\/[0-9a-f]{10}\//)?.[0]; return at && (await fetch(`${origin}${at}main.dart.js`, { method: 'HEAD' })).ok; }],
  ['Sign-in is set up (BETTER_AUTH_SECRET)', '/auth/get-session', {}, async (r) => r.ok],
  ['Google keys are set', '/auth/sign-in/social', post, async (r) => (await r.json()).url?.startsWith('https://accounts.google.com/')],
];
let failed = 0;
for (const [name, path, options, passes] of checks) {
  let ok = false;
  // A new address can take a moment to work.
  for (let i = 0; i < 6 && !ok; i++) {
    if (i) await new Promise((done) => setTimeout(done, 3000));
    ok = Boolean(await fetch(origin + path, options).then(passes).catch(() => false));
  }
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}`);
}
if (failed) stop('It is online, but not everything works yet. See docs/DEPLOY.md.');
console.log(`\nDone: ${origin}`);
