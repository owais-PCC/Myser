// Runs everything on this computer the way it runs online: website, web app, phone app and API at one address.
// Usage: npm run whole, after building web/dist (see docs/DEPLOY.md). Uses the same local database as `npm run dev`.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const api = join(dirname(fileURLToPath(import.meta.url)), '..');
const { env, $schema, ...config } = JSON.parse(readFileSync(join(api, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const port = process.env.PORT ?? '8790', origin = `http://localhost:${port}`;
const path = join(api, 'wrangler.whole.json');
writeFileSync(path, JSON.stringify({ ...config, vars: { API_ORIGIN: origin, WEB_ORIGIN: origin }, assets: env.test.assets }, null, 2));
spawn('npx', ['wrangler', 'dev', '--config', path, '--port', port], { cwd: api, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1));
