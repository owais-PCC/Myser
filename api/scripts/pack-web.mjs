// Packs the built web app into the Worker, for places that can't use Cloudflare's separate file upload (ADR-026).
// Writes a config that deploys the same Worker with the files inside, and returns its path.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** Reads web/public/_headers. Supports exact paths and a "*" at the end. */
function headerRules(text) {
  const rules = [];
  for (const line of text.split('\n').filter((l) => l.trim())) {
    if (/^\s/.test(line)) {
      const i = line.indexOf(':');
      rules.at(-1).headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    } else rules.push({ path: line.trim(), headers: {} });
  }
  return rules;
}

export function packWeb(api, config, env) {
  const settings = config.env[env];
  const dist = join(api, settings.assets.directory);
  const out = join(api, '.wrangler', 'packed');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const rules = headerRules(readFileSync(join(dist, '_headers'), 'utf8'));
  const imports = [];
  const files = [];
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || file.name === '_headers') continue;
    const full = join(file.parentPath, file.name);
    const path = '/' + relative(dist, full).split(sep).join('/');
    const type = TYPES[extname(path)];
    if (!type) throw new Error(`Add the content type of ${path} to scripts/pack-web.mjs`);
    const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=0, must-revalidate' };
    for (const r of rules) if (r.path.endsWith('*') ? path.startsWith(r.path.slice(0, -1)) : path === r.path) Object.assign(headers, r.headers);
    const n = files.length;
    copyFileSync(full, join(out, `${n}.bin`));
    imports.push(`import f${n} from './${n}.bin';`);
    files.push(`  [${JSON.stringify(path)}, { body: f${n}, headers: ${JSON.stringify(headers)} }],`);
  }

  writeFileSync(
    join(out, 'index.ts'),
    `import worker from '../../src/index';
${imports.join('\n')}
const files = new Map<string, { body: ArrayBuffer; headers: Record<string, string> }>([
${files.join('\n')}
]);
const api = ${JSON.stringify(settings.assets.run_worker_first)};
export default {
  ...worker,
  fetch(request: Request, env: never, ctx: never) {
    const path = new URL(request.url).pathname;
    if (api.some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p))) return worker.fetch(request as never, env, ctx);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    const file = files.get(path) ?? files.get('/index.html')!;
    return new Response(request.method === 'HEAD' ? null : file.body, { headers: file.headers });
  },
};
`,
  );
  const { assets, ...rest } = settings;
  const packed = { ...config, env: { [env]: { ...rest, main: '.wrangler/packed/index.ts', rules: [{ type: 'Data', globs: ['**/*.bin'], fallthrough: true }] } } };
  delete packed.$schema;
  const path = join(api, 'wrangler.packed.json');
  writeFileSync(path, JSON.stringify(packed, null, 2));
  return path;
}
