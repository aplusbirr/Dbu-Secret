// Runs every workspace's typecheck.
//
// `prisma validate` (packages/database) refuses to run unless DATABASE_URL and
// DIRECT_URL are set, although it never connects. Placeholders stand in for
// any that are missing, so the check works without a .env (for example in the
// clean copy that `npm run deploy` checks).
import { spawnSync } from 'node:child_process';

const placeholder = 'postgresql://placeholder:placeholder@localhost:5432/placeholder';
const env = { ...process.env };
for (const name of ['DATABASE_URL', 'DIRECT_URL']) env[name] ||= placeholder;

const args = ['run', 'typecheck', '--workspaces', '--if-present'];
// npm is a .cmd file on Windows and needs a shell there. A shell takes one command
// line; handing it a list of arguments is deprecated (DEP0190).
const result = process.platform === 'win32'
  ? spawnSync(['npm', ...args].join(' '), { stdio: 'inherit', env, shell: true })
  : spawnSync('npm', args, { stdio: 'inherit', env });
process.exit(result.status ?? 1);
