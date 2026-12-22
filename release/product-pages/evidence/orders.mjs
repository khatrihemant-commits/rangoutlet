// Place demo (no-charge) orders from product pages, place the same purchases from
// main's quick view, and compare what each server stored.
// Usage: CHROMIUM_EXECUTABLE=/path/to/chromium node orders.mjs <candidate-dir> <main-dir>
// Starts its own demo servers with empty order stores; no live provider is used.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';

const [candidate, main] = process.argv.slice(2).map(d => path.resolve(d));
assert.ok(candidate && main, 'usage: node orders.mjs <candidate-dir> <main-dir>');
const require = createRequire(path.join(candidate, 'package.json'));
const {chromium, devices} = require('playwright-core');
const catalog = require('./assets/catalog.json');

const sites = {
  candidate: {dir: candidate, port: 3101, env: {PRODUCT_PAGES: 'preview'}},
  main: {dir: main, port: 3102, env: {}},
};
for (const [name, site] of Object.entries(sites)) {
  site.data = fs.mkdtempSync(`/tmp/orders-${name}-`);
  site.origin = `http://localhost:${site.port}`;
  site.server = spawn(process.execPath, ['tools/demo.js'], {cwd: site.dir, stdio: 'ignore',
    env: {...process.env, ...site.env, PORT: String(site.port), ORDER_DATA_DIR: site.data}});
}
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_EXECUTABLE});

async function order(site, {device, id, variant, buy}) {
  const context = await browser.newContext({...devices[device], baseURL: site.origin});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (site === sites.candidate) {
    await page.goto(site.paths[id]);
    await page.locator('#product-variant').selectOption(String(variant));
  } else {
    await page.goto(`/#${id}`);
    await page.locator('dialog[open] .variant').selectOption(String(variant));
  }
  if (buy) await page.locator('[data-buy]').click();
  else {
    await page.locator('[data-add]').click();
    await page.locator('.bag-notice a').click();
    await page.locator('a[href="/checkout"]').click();
  }
  await page.locator('#checkout').waitFor();
  const from = new URL(page.url()).pathname;
  const fields = {name: 'Demo Shopper', email: 'demo@example.invalid', address: '100 Example Street', city: 'Sample City', zip: '08830'};
  for (const [field, value] of Object.entries(fields)) await page.locator(`input[name=${field}]`).fill(value);
  await page.locator('select[name=state]').selectOption('NJ');
  const shown = await page.locator('.sum-total strong').innerText();
  await page.getByRole('button', {name: 'Place test order'}).click();
  await page.getByRole('heading', {name: 'Test order complete'}).waitFor();
  const receipt = new URL(page.url()).searchParams.get('id');
  assert.deepEqual(errors, []);
  await context.close();
  const db = new DatabaseSync(path.join(site.data, 'orders.sqlite'), {readOnly: true});
  const row = db.prepare('SELECT provider,status,data FROM orders WHERE id=?').get(receipt);
  db.close();
  assert.ok(row, 'receipt has no stored order');
  return {provider: row.provider, status: row.status, data: JSON.parse(row.data), shown, from};
}

try {
  for (const site of Object.values(sites))
    for (let i = 0; !(await fetch(site.origin + '/').then(r => r.ok, () => false)); i++) {
      assert.ok(i < 100, 'demo did not start: ' + site.dir);
      await new Promise(done => setTimeout(done, 100));
    }
  sites.candidate.paths = await (await fetch(sites.candidate.origin + '/assets/product-paths.json')).json();
  assert.equal((await fetch(sites.main.origin + '/assets/product-paths.json')).status, 404, 'main should have no product pages');
  for (const purchase of [
    {device: 'Desktop Chrome', id: 'p412', variant: 2, buy: false},
    {device: 'Pixel 7', id: 'p411', variant: 2, buy: true},
  ]) {
    const a = await order(sites.candidate, purchase), b = await order(sites.main, purchase);
    const v = catalog.find(p => p.id === purchase.id).variants[purchase.variant];
    const [item] = a.data.items;
    assert.equal(item.sku, v.sku);
    assert.equal(item.cents, Math.round(v.price * 100));
    assert.equal(a.data.items.length, 1);
    assert.deepEqual([a.provider, a.status], ['demo', 'test']);
    assert.deepEqual(a.data, b.data, 'stored order differs from main');
    const {subtotal, shipping, tax, total} = a.data;
    console.log(`${purchase.id} option ${purchase.variant}, ${purchase.buy ? 'Buy now' : 'Add to cart'}, ${purchase.device}: ${sites.candidate.paths[purchase.id]} -> ${a.from}`);
    console.log(`  stored: status=${a.status} sku=${item.sku} options=${item.options} qty=${item.qty} cents=${item.cents} subtotal=${subtotal} shipping=${shipping} tax=${tax} total=${total} (screen ${a.shown})`);
    console.log('  stored order data is identical to the same purchase from main\'s quick view: yes');
  }
} finally {
  await browser.close();
  for (const site of Object.values(sites)) site.server.kill();
}
