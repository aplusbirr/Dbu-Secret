// Deploys the last commit to Vercel production.
//
//   npm run deploy              check, deploy, then confirm /health
//   npm run deploy -- --check   check only; nothing is deployed
//
// The committed code (HEAD) is copied into a clean temporary folder, so
// uncommitted work and local files such as .env are never uploaded. The
// typecheck, the tests and both builds run on that copy, and the built API is
// started once, before anything is deployed.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checkOnly = process.argv.includes('--check');
const productionUrl = (process.env.PRODUCTION_URL ?? 'https://dbu-secret-bot.vercel.app').replace(/\/+$/, '');
const placeholderDb = 'postgresql://placeholder:placeholder@localhost:5432/placeholder';

// npm, npx and vercel are .cmd files on Windows and need a shell there. Their
// arguments below are fixed words; folders are always passed through `cwd`.
// A shell takes one command line: handing it a list of arguments is deprecated
// (DEP0190), so the words are joined, and any word a shell could misread is refused.
function run(command, args, { cwd = root, env = {}, capture = false } = {}) {
  const shell = process.platform === 'win32' && ['npm', 'npx', 'vercel'].includes(command);
  if (shell && args.some((arg) => !/^[\w:./=@-]+$/.test(arg))) {
    throw new Error(`Refusing to pass ${JSON.stringify(args)} through a shell.`);
  }
  const options = {
    cwd,
    env: { ...process.env, ...env },
    shell,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
    maxBuffer: 64 * 1024 * 1024,
  };
  const result = shell ? spawnSync([command, ...args].join(' '), options) : spawnSync(command, args, options);
  if (result.error) throw new Error(`${command} could not start: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = capture ? `\n${(result.stderr || result.stdout || '').trim().slice(-2000)}` : '';
    throw new Error(`\`${[path.basename(command), ...args.filter((a) => !a.includes('\n'))].join(' ')}\` failed (exit ${result.status}).${detail}`);
  }
  return capture ? result.stdout.trim() : '';
}

const step = (text) => console.log(`\n> ${text}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Writes the files of HEAD into `copy`, using a throwaway index so the real one is untouched. */
function exportHead(copy, indexFile) {
  const env = { GIT_INDEX_FILE: indexFile };
  run('git', ['read-tree', 'HEAD'], { env, capture: true });
  run('git', ['checkout-index', '--all', '--force', `--prefix=${copy.split(path.sep).join('/')}/`], { env, capture: true });
}

/**
 * Gives the copy a node_modules made of links into this repository's
 * node_modules, except the workspace packages (@dbu/*), which link to the
 * copy's own folders. That way the checks test the commit, not uncommitted
 * edits in this folder.
 */
function linkDependencies(copy) {
  const source = path.join(root, 'node_modules');
  if (!existsSync(source)) throw new Error('node_modules is missing. Run `npm install` first.');
  const target = path.join(copy, 'node_modules');
  mkdirSync(path.join(target, '@dbu'), { recursive: true });
  for (const name of readdirSync(source)) {
    if (name === '@dbu') continue;
    const entry = path.join(source, name);
    // Folders and links to folders only; skips files such as .package-lock.json.
    if (!statSync(entry, { throwIfNoEntry: false })?.isDirectory()) continue;
    symlinkSync(entry, path.join(target, name), 'junction');
  }
  for (const name of readdirSync(path.join(source, '@dbu'))) {
    const own = path.join(copy, path.relative(root, realpathSync(path.join(source, '@dbu', name))));
    if (existsSync(own)) symlinkSync(own, path.join(target, '@dbu', name), 'junction');
  }
}

/** Removes the links made above without following them, then what the checks left there. */
function unlinkDependencies(copy) {
  const target = path.join(copy, 'node_modules');
  if (!existsSync(target)) return;
  for (const dir of [path.join(target, '@dbu'), target]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const entry = path.join(dir, name);
      if (lstatSync(entry).isSymbolicLink()) unlinkSync(entry);
    }
  }
  // Only real folders made inside the copy remain (tool caches such as .vite-temp).
  rmSync(target, { recursive: true, force: true });
}

/** Starts the built API in a child process and expects the upload route to ask for sign-in. */
function startBuiltApi(copy) {
  const script = `
    import http from 'node:http';
    import { pathToFileURL } from 'node:url';
    const { default: handler } = await import(pathToFileURL(process.argv[1]).href);
    const server = http.createServer((req, res) => void handler(req, res));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/confessions/uploads', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000),
    });
    server.close();
    if (res.status !== 401) { console.error('The upload route answered ' + res.status + ' instead of 401.'); process.exit(1); }
    process.exit(0);`;
  run(process.execPath, ['--input-type=module', '-e', script, path.join(copy, 'api', 'index.mjs')], {
    cwd: copy,
    capture: true,
    env: {
      VERCEL: '1',
      DATABASE_URL: placeholderDb,
      JWT_SECRET: 'placeholder-secret-for-the-deploy-check',
      MEDIA_STORAGE: 'disk',
      MEDIA_DIR: path.join(copy, 'var', 'deploy-check'),
    },
  });
}

async function confirmProduction() {
  let last = 'no answer';
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const res = await fetch(`${productionUrl}/health`, { signal: AbortSignal.timeout(20000) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok === true) {
        console.log(`${productionUrl}/health is ok (attachments: ${body.media ?? 'unknown'}, background work: ${body.background ?? 'unknown'}).`);
        if (body.media && body.media !== 'object-storage') {
          console.warn('Attachments are not using the bucket. Check the MEDIA_S3_* settings in Vercel.');
        }
        if (body.background && body.background !== 'wait-until') {
          console.warn('Vercel did not offer waitUntil, so Telegram messages sent after a response may be cut off.');
        }
        return;
      }
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = error.message;
    }
    await sleep(5000);
  }
  throw new Error(`Production did not report healthy after the deploy (${last}).`);
}

async function main() {
  const head = run('git', ['rev-parse', '--short', 'HEAD'], { capture: true });
  const subject = run('git', ['log', '-1', '--format=%s'], { capture: true });
  console.log(`${checkOnly ? 'Checking' : 'Deploying'} ${head} "${subject}"${checkOnly ? '' : ` to ${productionUrl}`}`);

  const uncommitted = run('git', ['status', '--porcelain'], { capture: true });
  if (uncommitted) {
    console.log('Not included, because not committed:');
    for (const line of uncommitted.split('\n')) console.log(`  ${line.slice(3)}`);
  }
  const upstream = spawnSync('git', ['rev-parse', '--abbrev-ref', '@{u}'], { cwd: root, encoding: 'utf8' });
  if (upstream.status === 0) {
    const ahead = run('git', ['rev-list', '--count', '@{u}..HEAD'], { capture: true });
    if (ahead !== '0') console.log(`Note: ${ahead} commit(s) are not pushed to ${upstream.stdout.trim()} yet.`);
  }

  if (!checkOnly) {
    if (!existsSync(path.join(root, '.vercel', 'project.json'))) {
      throw new Error('This folder is not linked to the Vercel project. Run `vercel link` first.');
    }
    run('vercel', ['whoami'], { capture: true });
  }

  const copy = mkdtempSync(path.join(tmpdir(), `dbu-deploy-${head}-`));
  const indexFile = `${copy}.index`;
  try {
    step(`Copy commit ${head} into a clean folder`);
    exportHead(copy, indexFile);
    linkDependencies(copy);

    step('Typecheck');
    run('npm', ['run', 'typecheck'], { cwd: copy });
    step('Tests');
    run('npm', ['test'], { cwd: copy });
    step('Build the API and start it once');
    run('npm', ['run', 'build:api'], { cwd: copy });
    startBuiltApi(copy);
    const committed = run('git', ['show', 'HEAD:api/index.mjs'], { capture: true }).replace(/\r\n/g, '\n');
    const rebuilt = readFileSync(path.join(copy, 'api', 'index.mjs'), 'utf8').replace(/\r\n/g, '\n').trim();
    if (committed !== rebuilt) {
      console.warn('Note: the committed api/index.mjs is out of date. Vercel rebuilds it, but run `npm run build:api` and commit it so the repository matches production.');
    }
    step('Build the mini app and the staff console');
    run('npm', ['run', 'build'], { cwd: copy });

    if (checkOnly) {
      console.log(`\nAll checks passed for ${head}. Nothing was deployed.`);
      return;
    }

    // Upload source only: Vercel installs and builds it again.
    unlinkDependencies(copy);
    for (const output of ['dist', 'var']) rmSync(path.join(copy, output), { recursive: true, force: true });
    mkdirSync(path.join(copy, '.vercel'), { recursive: true });
    copyFileSync(path.join(root, '.vercel', 'project.json'), path.join(copy, '.vercel', 'project.json'));

    step('Deploy to production');
    run('vercel', ['deploy', '--prod', '--yes'], { cwd: copy });
    step('Check production');
    await confirmProduction();
    console.log(`\nDeployed ${head} to ${productionUrl}`);
  } finally {
    rmSync(indexFile, { force: true });
    try {
      unlinkDependencies(copy);
      // Windows can hold a file for a moment after the last check exits, so removal retries before giving up.
      rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch (error) {
      console.warn(`Could not remove the temporary folder ${copy}: ${error.message}`);
    }
  }
}

main().catch((error) => {
  console.error(`\nStopped: ${error.message}`);
  process.exit(1);
});
