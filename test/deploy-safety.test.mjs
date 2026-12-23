// What may publish to production, what a publish covers, and that only the
// current main reaches it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {triggerPaths, refusal} from '../tools/publish-guard.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const workflow = name => fs.readFileSync(root + '.github/workflows/' + name, 'utf8');
const publishers = ['publish-orders.yml', 'publish-storefront.yml'];

// GitHub's path filter: the last pattern that matches decides.
const covered = (paths, file) => paths.reduce((hit, p) => {
  const negate = p.startsWith('!');
  const re = new RegExp('^' + (negate ? p.slice(1) : p).split('**')
    .map(s => s.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*') + '$');
  return re.test(file) ? !negate : hit;
}, false);

test('only the two publish workflows can change production, only from main, behind the guard', () => {
  const files = fs.readdirSync(root + '.github/workflows');
  // The file names every old branch and old run uses. Stubs keep them on main so
  // they can stay disabled in GitHub; a stub must be unable to do anything.
  for (const retired of ['deploy.yml', 'deploy-orders.yml']) {
    if (!files.includes(retired)) continue;
    const text = workflow(retired);
    assert.match(text, /\non: workflow_dispatch\npermissions: \{\}\njobs:\n/, retired);
    assert.doesNotMatch(text, /secrets\.|uses:|environment:|wrangler|curl|\n  push:/, retired);
    assert.equal(text.match(/^\s*- run: .*$/gm).length, 1, retired);
    assert.match(text, /- run: echo "Retired\. Publishing runs from publish-\w+\.yml on main\." && exit 1\n$/, retired);
  }
  for (const file of files) {
    const text = workflow(file);
    const writes = /wrangler(@\S+)? (deploy(?!ments)|versions (upload|deploy)|secret (put|bulk|delete)|kv (bulk|key) put|d1 execute[^\n]*--remote)/.test(text);
    assert.equal(writes, publishers.includes(file), file);
    if (!writes) continue;
    assert.match(text, /\n  push:\n    branches: \[main\]\n/, file);
    assert.match(text, new RegExp(`\\n    steps:\\n      - uses: actions/checkout@v4\\n      - name: Refuse anything but the current main\\n        run: node tools/publish-guard\\.mjs \\.github/workflows/${file.replace('.', '\\.')}\\n`), file);
    assert.match(text, /\nconcurrency:\n  group: publish-\w+\n  cancel-in-progress: false\n/, file);
    assert.match(text, /\n      - run: npm test\n/, file);
  }
});

test('a publish writes secrets only when a manual run asks for it', () => {
  for (const file of publishers) {
    const text = workflow(file);
    const writing = text.split(/\n      - /).filter(step => /wrangler(@\S+)? secret (put|bulk|delete)/.test(step));
    assert.ok(writing.length, file);
    for (const step of writing) {
      assert.match(step, /\n        if: github\.event_name == 'workflow_dispatch' && inputs\.sync_secrets\n/, file);
      assert.match(text, /\n      sync_secrets:\n        description: .+\n        type: boolean\n        default: false\n/, file);
    }
  }
});

test('every input of the orders service, catalogue included, publishes it; storefront-only files do not', async () => {
  const paths = triggerPaths(workflow('publish-orders.yml'));
  const excluded = paths.filter(p => p.startsWith('!')).map(p => p.slice(1));
  const {metafile} = await build({
    stdin: {contents: "export {handle} from './handle.mjs';", resolveDir: root + 'worker/orders-api'},
    absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', conditions: ['workerd'],
    external: ['cloudflare:workers'], metafile: true, write: false, logLevel: 'silent',
  });
  const bundled = Object.keys(metafile.inputs).filter(f => !f.startsWith('<') && !f.startsWith('node_modules/'));
  assert.ok(bundled.includes('server/order-pricing.js'), 'the bundle listing must be real');
  for (const file of excluded) {
    assert.ok(fs.existsSync(root + file), file);
    assert.ok(!bundled.includes(file), file + ' is bundled into the orders service');
  }
  // Also read by worker/orders-api/build.mjs, by wrangler and by the workflow.
  for (const file of [...bundled, 'assets/catalog.json', 'worker/orders-api/build.mjs', 'worker/orders-api/service-main.mjs',
    'wrangler.orders.json', 'worker/free/orders.sql', 'package-lock.json'])
    assert.ok(covered(paths, file), file + ' does not publish the orders service');
});

test('every file the storefront build reads publishes the storefront', () => {
  const trace = `
    import fs from 'node:fs'; import {createRequire, registerHooks} from 'node:module';
    const root = process.cwd() + '/', read = new Set(), note = p => { if (String(p).startsWith(root)) read.add(String(p).slice(root.length)); };
    registerHooks({load(url, context, next) { if (url.startsWith('file://')) note(new URL(url).pathname); return next(url, context); }});
    const readFileSync = fs.readFileSync; fs.readFileSync = function (p, ...rest) { note(p); return readFileSync.call(this, p, ...rest); };
    const {compile} = await import(root + 'worker/free/build.mjs'); compile();
    Object.keys(createRequire(root + 'package.json').cache).forEach(note);
    console.log(JSON.stringify([...read].filter(f => !f.startsWith('node_modules/'))));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', trace], {cwd: root, encoding: 'utf8', timeout: 60000});
  assert.equal(run.status, 0, run.stderr);
  const inputs = JSON.parse(run.stdout);
  assert.ok(inputs.includes('server/products.js') && inputs.includes('content/guides/index.json'), 'the trace must be real');
  const copied = execFileSync('git', ['ls-files', '-z', '--', 'assets', 'images'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
  const paths = triggerPaths(workflow('publish-storefront.yml'));
  for (const file of [...inputs, ...copied, 'admin.html', 'llms.txt', 'wrangler.json', 'package-lock.json'])
    assert.ok(covered(paths, file), file + ' does not publish the storefront');
});

test('the guard lets only the current main publish', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  const origin = path.join(dir, 'origin'), runner = path.join(dir, 'runner');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'config', 'user.email', 'test@example.invalid');
  git(origin, 'config', 'user.name', 'Test');
  const commit = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(origin, file)), {recursive: true});
    fs.writeFileSync(path.join(origin, file), text);
    git(origin, 'add', '-A');
    git(origin, 'commit', '-qm', file);
    return git(origin, 'rev-parse', 'HEAD');
  };
  const first = commit('worker/a.js', '1');
  git(dir, 'clone', '-q', '--depth=1', 'file://' + origin, runner);
  const check = (sha, ref = 'refs/heads/main') => refusal({ref, sha, paths: ['worker/**', 'server/**', '!server/pages.js'],
    git: (...args) => execFileSync('git', args, {cwd: runner, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})});

  assert.equal(check(first), null);
  assert.match(check(first, 'refs/heads/arena/old-branch'), /only from main/);
  commit('README.md', 'docs');
  commit('server/pages.js', 'excluded from the publish');
  assert.equal(check(first), null, 'later changes that do not publish are fine');
  const second = commit('worker/a.js', '2');
  assert.match(check(first), /main has moved on .*worker\/a\.js/, 're-running an older run would roll back');
  git(runner, 'fetch', '-q', 'origin', 'main');
  assert.equal(check(second), null);
  git(origin, 'checkout', '-q', '-b', 'side', first);
  const side = commit('worker/b.js', 'side');
  git(origin, 'checkout', '-q', 'main');
  git(runner, 'fetch', '-q', 'origin', 'side');
  assert.match(check(side), /not in the recent history of main/);
});
