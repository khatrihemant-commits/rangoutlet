// Inject one regression at a time into a THROWAWAY CLONE and confirm that the
// changed tests fail. Each file is restored afterwards.
// Usage: CHROMIUM_EXECUTABLE=/path/to/chromium node mutations.mjs <clone-dir>
// The clone needs node_modules and must not be the working checkout.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const dir = path.resolve(process.argv[2] || '');
assert.ok(process.argv[2] && !fileURLToPath(import.meta.url).startsWith(dir + path.sep), 'give a throwaway clone');
const PORT = '3100';
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(dir, f), s);
// The browser suites run against a demo in the clone, on their own port.
for (const f of ['tools/mobile-shopping.mjs', 'tools/zoom-check.mjs'])
  write(f, read(f).replaceAll('localhost:3000', 'localhost:' + PORT));

const unit = f => ['--test', f];
const PAGES = unit('test/product-pages.test.mjs');
const mutations = [
  // [what breaks, file, from, to, suite]
  ['approval is ignored: pages open without it', 'server/product-paths.js', 'const open = () => publication().published;', 'const open = () => true;', PAGES],
  ['a push writes production secrets again', '.github/workflows/deploy.yml', "        if: github.event_name == 'workflow_dispatch' && inputs.sync_secrets\n", '', unit('test/deploy-safety.test.mjs')],
  ['orders trigger ignores a file the service bundles', '.github/workflows/deploy-orders.yml', '"!server/sitemap.js",', '"!server/sitemap.js", "!server/payments.js",', unit('test/deploy-safety.test.mjs')],
  ['footer year follows the clock again', 'server/information.js', '© ${COPYRIGHT_YEAR}', '© ${new Date().getUTCFullYear()}', unit('test/free-worker-release.test.mjs')],
  ['any PRODUCT_PAGES value opens the pages', 'server/product-paths.js', 'process.env.PRODUCT_PAGES === "preview";', '!!process.env.PRODUCT_PAGES;', PAGES],
  ['publish: "yes" counts as approval', 'server/product-paths.js', 'approval.publish === true;', '!!approval.publish;', PAGES],
  ['production server accepts the preview switch', 'tools/preview.js', "throw Error('PRODUCT_PAGES=preview is for local review;", "console.warn('PRODUCT_PAGES=preview is for local review;", PAGES],
  ['live-mode build accepts the preview switch', 'worker/free/build.mjs', "process.env.RANGOUTLET_ORDERS_MODE==='live'))", 'false))', PAGES],
  ['proposed redirects apply without approval', 'server/product-paths.js', 'replacements.filter((r) => r.apply === true)', 'replacements', PAGES],
  ['archived pages offer Add to cart', 'server/products.js', "${archived ? '<p class=\"product-note\">This piece is archived and is not offered for purchase here.</p>' : purchase(p, variantNote)}", '${purchase(p, variantNote)}', PAGES],
  ['product page shows the wrong price', 'server/products.js', '${from}${money(low)}', '${from}${money(low + 1)}', PAGES],
  ['sitemap lists archived pieces', 'server/sitemap.js', '.filter((p) => p.status === "active")', '.filter(() => true)', PAGES],
  ['Worker serves archived pages as indexable', 'worker/free/handler.mjs', "kind==='doc',kind==='archive')", "kind==='doc'||kind==='archive',false)", PAGES],
  ['cards link to the catalogue, not the product page', 'server/discovery.js', 'href = path ? path + pick :', 'href = false ? path :', PAGES],
  ['bag line links back to the catalogue', 'assets/shop.js', 'return productPaths[i.id] ?', 'return false ?', 'mobile'],
  ['product page ignores the chosen option', 'assets/product.js', 'const chosen = () => (select ?', 'const chosen = () => (false ?', 'mobile'],
  ['Add to cart stays disabled', 'assets/product.js', 'add.disabled = false;', '', 'mobile'],
  ['zoom survives a photo change', 'assets/product-gallery.js', '    reset(img);\n    frame.classList.toggle', '    frame.classList.toggle', 'zoom'],
  ['small photos are upscaled', 'assets/product-gallery.js', 'const MIN = 1.25', 'const MIN = 0', 'zoom'],
  ['touch devices get hover zoom', 'assets/product-gallery.js', 'event.pointerType !== "mouse" || !finePointer.matches', 'false', 'zoom'],
];

// Keep the lines that say which assertion failed.
const why = out => (out.match(/^\s*not ok \d+ - .*$/m) || out.match(/(AssertionError|TimeoutError|Error)[^\n]*(\n[^\n]*)?/) || [out.trim().split('\n').pop()])[0]
  .replace(/\s+/g, ' ').trim().slice(0, 150);

async function run(suite) {
  if (Array.isArray(suite)) {
    const r = spawnSync(process.execPath, suite, {cwd: dir, encoding: 'utf8', timeout: 300000});
    return {status: r.status, out: r.stdout + r.stderr};
  }
  const server = spawn(process.execPath, ['tools/demo.js'], {cwd: dir, stdio: 'ignore',
    env: {...process.env, PRODUCT_PAGES: 'preview', PORT, ORDER_DATA_DIR: fs.mkdtempSync('/tmp/mutation-orders-')}});
  try {
    for (let i = 0; ; i++) {
      if (await fetch(`http://localhost:${PORT}/`).then(r => r.ok, () => false)) break;
      assert.ok(i < 100, 'demo did not start');
      await new Promise(done => setTimeout(done, 100));
    }
    const script = suite === 'mobile' ? 'tools/mobile-shopping.mjs' : 'tools/zoom-check.mjs';
    const r = spawnSync(process.execPath, [script], {cwd: dir, encoding: 'utf8', timeout: 300000});
    return {status: r.status, out: r.stdout + r.stderr};
  } finally {
    server.kill();
    await new Promise(done => server.on('exit', done));
  }
}
const name = suite => Array.isArray(suite) ? suite[1] : suite === 'mobile' ? 'test:mobile' : 'test:zoom';

// Every suite must pass before any fault is injected, or a failure proves nothing.
for (const suite of [unit('test/free-worker-release.test.mjs'), PAGES, unit('test/deploy-safety.test.mjs'), 'mobile', 'zoom']) {
  const {status, out} = await run(suite);
  assert.equal(status, 0, `${name(suite)} fails without a mutation: ${why(out)}`);
  console.log(`baseline ok  ${name(suite)}`);
}
let missed = 0;
for (const [label, file, from, to, suite] of mutations) {
  const original = read(file);
  assert.equal(original.split(from).length, 2, `${label}: expected exactly one match in ${file}`);
  write(file, original.replace(from, () => to));
  try {
    const {status, out} = await run(suite);
    if (status === 0) missed++;
    console.log(`${status === 0 ? 'MISSED      ' : 'caught      '} ${label} [${file}] by ${name(suite)}${status === 0 ? '' : ': ' + why(out)}`);
  } finally {
    write(file, original);
  }
}
console.log(`${mutations.length - missed} of ${mutations.length} injected regressions caught.`);
process.exitCode = missed ? 1 : 0;
