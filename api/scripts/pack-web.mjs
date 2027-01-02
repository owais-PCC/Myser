// Packs the built web app into the Worker, for places that can't use Cloudflare's separate file upload (ADR-026).
// Writes a config that deploys the same Worker with the files inside. Returns its path, and the files for the bucket.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  // Parts of the phone app in the browser: how its light is drawn, lists of its files, and the licences.
  '.frag': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '': 'text/plain; charset=utf-8',
};
/** A Worker may only be 3 MB, so these and the phone app go to the bucket SITE. Each is named after its content: a changed picture is a new file. */
const inBucket = (path) => ['.webp', '.pdf'].includes(extname(path)) || /^\/app\/[0-9a-f]{10}\//.test(path);

/** Reads web/public/_headers. Supports exact paths, a "*" at the end, and "! Name" to leave out a header of an earlier rule. */
function headerRules(text) {
  const rules = [];
  for (const line of text.split('\n').filter((l) => l.trim())) {
    if (/^\s+! /.test(line)) rules.at(-1).without.push(line.trim().slice(2));
    else if (/^\s/.test(line)) {
      const i = line.indexOf(':');
      rules.at(-1).headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    } else rules.push({ path: line.trim(), headers: {}, without: [] });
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
  const stored = [];
  for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || file.name === '_headers') continue;
    const full = join(file.parentPath, file.name);
    const path = '/' + relative(dist, full).split(sep).join('/');
    const type = TYPES[extname(path)];
    if (!type) throw new Error(`Add the content type of ${path} to scripts/pack-web.mjs`);
    const headers = {
      'Content-Type': type,
      // For pages, see UNCHANGED in src/site.ts.
      'Cache-Control': `public, max-age=0, must-revalidate${type.startsWith('text/html') ? ', no-transform' : ''}` };
    for (const r of rules) if (r.path.endsWith('*') ? path.startsWith(r.path.slice(0, -1)) : path === r.path) {
      for (const name of r.without) delete headers[name];
      Object.assign(headers, r.headers);
    }
    if (inBucket(path)) {
      const key = createHash('sha256').update(readFileSync(full)).digest('hex').slice(0, 32) + extname(path);
      stored.push({ key, full, type });
      files.push(`  [${JSON.stringify(path)}, { key: ${JSON.stringify(key)}, headers: ${JSON.stringify(headers)} }],`);
      continue;
    }
    const n = files.length;
    copyFileSync(full, join(out, `${n}.bin`));
    imports.push(`import f${n} from './${n}.bin';`);
    files.push(`  [${JSON.stringify(path)}, { body: f${n}, headers: ${JSON.stringify(headers)} }],`);
  }

  writeFileSync(
    join(out, 'index.ts'),
    `import worker from '../../src/index';
${imports.join('\n')}
type Stored = { headers: Record<string, string>; body?: ArrayBuffer; key?: string };
type Env = { SITE: R2Bucket };
const files = new Map<string, Stored>([
${files.join('\n')}
]);
const api = ${JSON.stringify(settings.assets.run_worker_first)};
/** Does what Cloudflare's own file server does in a normal deploy. */
async function serve(request: Request, env: Env): Promise<Response> {
  const file = files.get(new URL(request.url).pathname);
  const body = file?.key ? (await env.SITE.get(file.key))?.body : file?.body;
  if (!file || !body) return new Response('Not found', { status: 404 });
  return new Response(request.method === 'HEAD' ? null : body, { headers: file.headers });
}
// Made once, because sign-in is set up once for each environment object.
let whole: (Env & { ASSETS: { fetch(request: Request): Promise<Response> } }) | undefined;
export default {
  ...worker,
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    whole ??= { ...env, ASSETS: { fetch: (r) => serve(r, env) } };
    const path = new URL(request.url).pathname;
    const forApi = api.some((p) => (p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : path === p));
    if (!forApi && files.has(path) && (request.method === 'GET' || request.method === 'HEAD')) return serve(request, env);
    return worker.fetch(request as never, whole as never, ctx);
  },
};
`,
  );
  const { assets, ...rest } = settings;
  const packed = { ...config, env: { [env]: { ...rest, main: '.wrangler/packed/index.ts', rules: [{ type: 'Data', globs: ['**/*.bin'], fallthrough: true }] } } };
  delete packed.$schema;
  const path = join(api, 'wrangler.packed.json');
  writeFileSync(path, JSON.stringify(packed, null, 2));
  return { path, stored, bucket: settings.r2_buckets.find((b) => b.binding === 'SITE').bucket_name };
}
