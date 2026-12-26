import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compile} from '../worker/free/build.mjs';
import {makeWorker} from '../worker/free/handler.mjs';
import {reconcile, csv} from '../tools/reconcile.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const origins = ['https://rangoutlet.com', 'https://www.rangoutlet.com'];

// The compiled production Worker, answering in place of the live site.
const {seed, docs, home, discoveryMeta} = compile();
const kv = new Map(seed.map(r => [r.key, r.value]));
const vars = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.json'), 'utf8')).vars;
const env = {
  ...vars, ORDERS_API: {fetch: async () => new Response('{}', {status: 503})}, ROUTES: {get: key => kv.get(key) ?? null},
  ASSETS: {fetch: async req => {
    const p = new URL(req.url).pathname;
    const body = docs.get(p);
    if (body === undefined) return new Response(null, {status: 404});
    const type = p.endsWith('.xml') ? 'application/xml' : 'text/html; charset=utf-8';
    return new Response(req.method === 'HEAD' ? null : body, {headers: {'Content-Type': type}});
  }},
};
const worker = makeWorker(seed.map(r => r.key), home, discoveryMeta);
const local = url => worker.fetch(new Request(url), env);

// Change one kind of answer and see that the reconciliation notices.
const tamper = (match, change) => async url => {
  const r = await local(url);
  if (!match(new URL(url))) return r;
  const {body = await r.text(), status = r.status, headers = {}} = change(await r.clone().text(), r);
  return new Response(status >= 300 && status < 400 ? null : body, {status, headers: {...Object.fromEntries(r.headers), ...headers}});
};
const run = get => reconcile({build: root, origins, get});
const has = (result, pattern) => assert.ok(result.problems.some(p => pattern.test(p)), `no problem matched ${pattern}: ${result.problems.slice(0, 5)}`);

test('catalogue, registry, redirects, sitemap and product pages reconcile', async () => {
  const {summary, problems, rows, redirects} = await run(local);
  assert.deepEqual(problems, []);
  assert.equal(summary.redirects.total, 62);
  assert.equal(summary.redirects.ok, 62);
  assert.equal(summary.sitemap.eligibleListedOnce, summary.catalogue.eligible);
  assert.equal(summary.sitemap.productEntries, summary.catalogue.eligible);
  assert.equal(summary.productPages.identityOk, summary.catalogue.withUrl);
  assert.equal(summary.productPages.activeIndexable + summary.productPages.archivedNoindex, summary.catalogue.withUrl - summary.catalogue.redirectedDuplicates);
  assert.deepEqual(summary.sitemaps.map(s => s.url), ['https://rangoutlet.com/sitemap.xml', 'https://www.rangoutlet.com/sitemap.xml']);
  assert.equal(summary.sitemap.entries, summary.sitemap.unique);
  const files = csv(rows, redirects);
  assert.equal(files.products.trim().split('\n').length, summary.catalogue.products + 1);
  assert.equal(files.redirects.trim().split('\n').length, 63);
});

const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/catalog.json'), 'utf8'));
const active = createRequire(import.meta.url)('../server/product-paths.js').productPath('p1');
const archivedProduct = catalog.find(p => p.status === 'archived');

test('sitemap errors are reported', async () => {
  const sitemap = u => u.pathname === '/sitemap.xml';
  const entry = `<url><loc>https://rangoutlet.com${active}</loc></url>`;
  has(await run(tamper(sitemap, body => ({body: body.replace(entry, '')}))), /eligible product missing from the sitemap: p1 /);
  has(await run(tamper(sitemap, body => ({body: body.replace(entry, entry + entry)}))), /listed 2 times in https:\/\/rangoutlet\.com\/sitemap\.xml/);
  has(await run(tamper(sitemap, body => ({body: body.replace(entry, entry + '<url><loc>https://rangoutlet.com/products/not-a-product</loc></url>')}))),
    /ineligible product listed/);
  assert.ok(archivedProduct, 'the catalogue has archived products');
});

test('product page errors are reported', async () => {
  const page = u => u.pathname === active;
  has(await run(tamper(page, () => ({status: 404, body: ''}))), /404 for p1/);
  has(await run(tamper(page, () => ({headers: {'X-Robots-Tag': 'noindex'}}))), /active product served with noindex/);
  has(await run(tamper(page, body => ({body: body.replace('data-catalog-id="p1"', 'data-catalog-id="p2"')}))), /expected p1/);
  has(await run(tamper(page, body => ({body: body.replace(/rel="canonical" href="[^"]*"/, 'rel="canonical" href="https://rangoutlet.com/"')}))), /canonical https:\/\/rangoutlet\.com\/$/);
});

test('redirect errors are reported', async () => {
  const nested = u => u.pathname.endsWith('/products/beige-green-handwoven-pochampally-silk-saree') && u.pathname.startsWith('/collections/');
  has(await run(tamper(nested, () => ({status: 302}))), /redirect .*: 302 /);
  has(await run(tamper(nested, () => ({headers: {Location: active}}))), /redirect /);
});
