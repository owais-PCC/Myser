// Builds the web app, updates the database, and puts both online as one Worker.
// Usage: node scripts/deploy.mjs <environment in wrangler.jsonc> [--pack]
// --pack puts the web app's files inside the Worker. Only needed where Cloudflare's file upload is not possible.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packWeb } from './pack-web.mjs';

/** The sign-in buttons to show. Each needs its keys set as secrets. */
const SIGN_IN = { test: 'google' };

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
run('npm run build', join(api, '..', 'web'), { VITE_API_ORIGIN: '', VITE_SIGN_IN: SIGN_IN[env] });
run('npm run check');
// Before the code, so new code never meets an old database. Migrations must therefore also suit the code already running.
run(`npx wrangler d1 migrations apply DB --env ${env} --remote`);
const packed = process.argv.includes('--pack') ? ` --config ${packWeb(api, all, env)}` : '';
run(`npx wrangler deploy --env ${env}${packed}`);

console.log(`\nChecking ${origin}`);
const post = { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ provider: 'google', callbackURL: `${origin}/` }) };
const checks = [
  ['The API answers', '/health', {}, async (r) => (await r.json()).ok],
  ['The web app opens', '/signin', {}, async (r) => (await r.text()).includes('<div id="root">')],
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
