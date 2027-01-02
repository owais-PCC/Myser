// Puts the browser build of the app into web/dist/app, in a folder named after its content.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const built = fileURLToPath(new URL('../build/web', import.meta.url)), out = fileURLToPath(new URL('../../web/dist/app', import.meta.url));
/** Kept at a fixed address, because browsers look there again. */
const FIXED = ['index.html', 'sw.js', 'start.css', 'manifest.webmanifest', 'icons'];
/** Other ways of drawing that we don't use, and files for finding faults in Flutter itself. */
const UNUSED = /^(flutter_service_worker\.js|flutter\.js|version\.json|manifest\.json|favicon\.png|\.last_build_id)$|\.(symbols|map)$|^canvaskit\/(skwasm|wimp|webparagraph|experimental_webparagraph)/;

const files = readdirSync(built, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).slice(built.length + 1)).sort();
const own = files.filter((f) => !FIXED.includes(f.split('/')[0]) && !UNUSED.test(f));
const hash = createHash('sha256');
for (const f of own) hash.update(f).update(readFileSync(join(built, f)));
const version = hash.digest('hex').slice(0, 10);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of own) cpSync(join(built, f), join(out, version, f));
for (const f of FIXED) cpSync(join(built, f), join(out, f), { recursive: true });
const page = readFileSync(join(out, 'index.html'), 'utf8');
if (!page.includes('/app/VERSION/')) throw new Error('web/index.html has no place for the version');
writeFileSync(join(out, 'index.html'), page.replaceAll('/app/VERSION/', `/app/${version}/`));
// Files of one version never change, so they are asked for once.
const list = join(out, '..', '_headers');
const rest = readFileSync(list, 'utf8').replace(/\n# The phone app[^]*$/, '');
writeFileSync(list, `${rest}\n# The phone app\n/app/${version}/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
console.log(`The app for browsers: version ${version}, ${own.length} files`);
