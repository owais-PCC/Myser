// Makes someone a super user, or takes it back: node scripts/super-user.mjs test someone@example.com [--remove]
// Needed once, for the first one. After that, super users make others on the page "Super admin".
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const [env, email, remove] = process.argv.slice(2);
if (!['test', 'live'].includes(env) || !/^[^\s'"@]+@[^\s'"@]+$/.test(email ?? '')) {
  console.error('Say where and who: node scripts/super-user.mjs test someone@example.com');
  process.exit(1);
}
const now = new Date().toISOString(), on = remove === '--remove' ? 0 : 1;
const sql = `INSERT INTO user_plans (user_id, super_user, updated_at) SELECT id, ${on}, '${now}' FROM auth_user WHERE lower(email) = '${email.toLowerCase()}' ON CONFLICT (user_id) DO UPDATE SET super_user = ${on}, updated_at = '${now}' RETURNING super_user`;
const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--env', env, '--remote', '--json', '--command', sql], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
const done = JSON.parse(out.slice(out.indexOf('[')))[0].results.length;
console.log(done ? `Done: ${on ? 'is now a super user' : 'is no longer a super user'}` : 'Nobody has signed in with this email yet');
process.exitCode = done ? 0 : 1;
