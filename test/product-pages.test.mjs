// Product page and sitemap coverage. Published (PRODUCT_PAGES=preview, or an
// approval record), the real Worker and Node storefront must pass the audit, and
// the audit must catch each fault it exists to catch. Without approval, the
// product URLs stay unreachable and unlisted whatever approval.json now says.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {audit, localSite, ORIGIN} from '../tools/product-coverage.mjs';
import {compile, protectedDigest, PINS} from '../worker/free/build.mjs';
import {makeWorker} from '../worker/free/handler.mjs';

const require = createRequire(import.meta.url);
const catalog = require('../assets/catalog.json');
const active = catalog.filter(p => p.status === 'active');
const site = localSite(); // sets PRODUCT_PAGES=preview for this process
const urls = require('../server/product-paths');
const root = fileURLToPath(new URL('../', import.meta.url));
// Proposed duplicate redirects. They stay off until replacements.json says so.
const PROPOSED = {p472: 'p11', p510: 'p8', p516: 'p1'};
// Preload for a child process: every proposal switched on, as an approval would.
const APPLY_ALL = 'data:text/javascript,' + encodeURIComponent(`import {createRequire} from 'node:module';
createRequire(${JSON.stringify(pathToFileURL(root + 'x').href)})('./release/product-pages/replacements.json').forEach(r => { r.apply = true; });`);
// Preload for a child process: approval withheld.
const WITHHELD = 'data:text/javascript,' + encodeURIComponent(`import {createRequire} from 'node:module';
createRequire(${JSON.stringify(pathToFileURL(root + 'x').href)})('./release/product-pages/approval.json').publish = false;`);

test('every active product has one indexable page, listed once, with no broken links', async () => {
  const {counts, problems} = await audit(site);
  assert.deepEqual(problems, []);
  // Expectations come from the catalogue itself, not from the router.
  assert.equal(counts.catalogue, catalog.length);
  assert.equal(counts.productPages, active.length);
  assert.equal(counts.sitemapProductUrls, active.length);
  assert.equal(counts.archivedPages, catalog.length - active.length);
  assert.equal(counts.archivedRedirected, 0);
  assert.deepEqual(site.replaced, {});
  assert.equal(protectedDigest(compile().seed), PINS.published, 'published routes differ from the reviewed fingerprint');
});

const target = site.paths[active[0].id];
const productLoc = `<url><loc>${ORIGIN}${target}</loc></url>`;
const tamper = (url, change) => ({...site, get: async (path, method) => {
  const r = await site.get(path, method);
  return path === url ? change(r) : r;
}});
const rewrite = (url, edit) => tamper(url, async r => new Response(edit(await r.text()), r));
const [legacy] = Object.entries(site.rows).find(([, row]) => row[0] === 'nested');
const archivedPath = site.paths[catalog.find(p => p.status === 'archived').id];
const faults = {
  'missing product page': () => ({...site, catalog: [...catalog, {...active[0], id: 'p9999', title: 'Unrouted piece'}]}),
  'slug collision': () => ({...site, paths: {...site.paths, [active[1].id]: target}}),
  'duplicate sitemap URL': () => rewrite('/sitemap.xml', xml => xml.replace(productLoc, productLoc + productLoc)),
  'product missing from sitemap': () => rewrite('/sitemap.xml', xml => xml.replace(productLoc, '')),
  'ineligible product in sitemap': () => rewrite('/sitemap.xml', xml => xml.replace('</urlset>',
    `<url><loc>${ORIGIN}${archivedPath}</loc></url></urlset>`)),
  'broken sitemap destination': () => tamper(target, () => new Response(null, {status: 404})),
  'canonical mismatch': () => rewrite(target, html => html.replace(`href="${ORIGIN}${target}"`, `href="${ORIGIN}/"`)),
  'accidental noindex': () => tamper(target, r => {
    const headers = new Headers(r.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(r.body, {status: r.status, headers});
  }),
  'broken destination': () => tamper(`/images/${active[0].photos[0].local.slice(7)}`, () => new Response(null, {status: 404})),
  'incomplete product page': () => rewrite(target, html => html.replace(' data-add', '')),
  'duplicate title': () => rewrite(target, html => html.replace(/<title>[^<]*<\/title>/, `<title>${active[1].title} · RangOutlet</title>`)),
  'broken redirect': () => tamper(legacy, () => new Response(null, {status: 404})),
  'link goes through a redirect': () => rewrite(target, html => html.replace('</main>', `<a href="${legacy}">old</a></main>`)),
  'archived product is indexable (no header)': () => tamper(archivedPath, r => {
    const headers = new Headers(r.headers);
    headers.delete('X-Robots-Tag');
    return new Response(r.body, {status: r.status, headers});
  }),
  'archived product is indexable (no meta tag)': () => rewrite(archivedPath, html => html.replace('<meta name="robots" content="noindex, follow">', '')),
  'wrong price': () => rewrite(target, html => html.replace(/(id="product-price">)[^<]*/, '$1$0.01')),
  'archived product can be bought': () => rewrite(archivedPath, html => html.replace('</article>', '<button data-buy>Buy now</button></article>')),
  'wrong product in link': () => rewrite(target, html => html.replace('</main>',
    `<a href="${site.paths[active[1].id]}?pick=${active[0].id}%3A0">mismatch</a></main>`)),
};

test('the audit reports each fault it is meant to catch', async () => {
  for (const [label, inject] of Object.entries(faults)) {
    const check = label.replace(/ \(.*\)$/, '');
    const {problems} = await audit(inject());
    assert.ok(problems.some(p => p.check === check), `${check} was not detected: ${JSON.stringify(problems.slice(0, 3))}`);
  }
});

test('Node storefront serves the same product URLs on direct visits and refreshes', {timeout: 60000}, async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'product-pages-'));
  const {get} = await preview(t, data, {PRODUCT_PAGES: 'preview'});

  const xml = await (await get('/sitemap.xml')).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(u => u.includes('/products/'));
  assert.equal(new Set(locs).size, active.length);
  assert.equal(locs.length, active.length);
  for (const loc of locs) {
    for (let visit = 0; visit < 2; visit++) { // direct visit, then refresh
      const r = await get(new URL(loc).pathname), html = await r.text();
      assert.equal(r.status, 200, loc);
      assert.equal(r.headers.get('x-robots-tag'), null, loc);
      assert.ok(html.includes(`<link rel="canonical" href="${loc}">`), loc);
    }
  }
  const old = await get(archivedPath);
  assert.equal(old.status, 200);
  assert.equal(old.headers.get('x-robots-tag'), 'noindex, follow');
  const oldHtml = await old.text();
  assert.match(oldHtml, /not offered for purchase here/);
  assert.doesNotMatch(oldHtml, /data-add|data-buy|product-price/);
  const multi = active.find(p => p.variants.length > 1);
  const variant = await (await get(site.paths[multi.id] + '?variant=123')).text();
  assert.match(variant, /cannot be verified\. No variant has been selected\./);
  assert.match(variant, /<option value="" selected disabled>Choose an option<\/option>/);
  assert.deepEqual(await (await get('/assets/product-paths.json')).json(), site.paths);
  assert.equal((await get('/products/not-a-product')).status, 404);
  assert.equal((await get('/assets/product.js')).status, 200);
  // Unapplied proposals: the old listing keeps its own page, which sells nothing.
  for (const [from, to] of Object.entries(PROPOSED)) {
    const source = await get(site.paths[from]), html = await source.text();
    assert.equal(source.status, 200, from);
    assert.equal(source.headers.get('x-robots-tag'), 'noindex, follow', from);
    assert.doesNotMatch(html, /data-add|data-buy|product-price|product-data/, from);
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${site.paths[from]}">`), from);
    const current = await get(site.paths[to]);
    assert.equal(current.headers.get('x-robots-tag'), null, to);
    assert.ok((await current.text()).includes(`<link rel="canonical" href="${ORIGIN}${site.paths[to]}">`), to);
  }
});

test('switching a proposed redirect on sends one hop to the current listing', {timeout: 60000}, async t => {
  const audited = spawnSync(process.execPath, ['--import', APPLY_ALL, 'tools/product-coverage.mjs'],
    {cwd: root, encoding: 'utf8', timeout: 60000});
  assert.equal(audited.status, 0, audited.stdout + audited.stderr);
  assert.match(audited.stdout, /"archivedRedirected": 3,/);
  const {get} = await preview(t, fs.mkdtempSync(path.join(os.tmpdir(), 'product-pages-')), {PRODUCT_PAGES: 'preview'}, ['--import', APPLY_ALL]);
  for (const [from, to] of Object.entries(PROPOSED)) {
    const moved = await get(site.paths[from] + '?variant=9');
    assert.equal(moved.status, 301, from);
    assert.equal(moved.headers.get('location'), site.paths[to] + '?variant=9', from);
    const end = await get(site.paths[to]);
    assert.equal(end.status, 200, to);
    assert.equal(end.headers.get('x-robots-tag'), null, to);
    assert.ok((await end.text()).includes(`<link rel="canonical" href="${ORIGIN}${site.paths[to]}">`), to);
  }
  const listed = await (await get('/sitemap.xml')).text();
  for (const from of Object.keys(PROPOSED)) assert.ok(!listed.includes(`<loc>${ORIGIN}${site.paths[from]}</loc>`), from);
});

async function preview(t, data, env, flags = []) {
  const child = spawn(process.execPath, [...flags, 'tools/preview.js'], {
    cwd: root,
    env: {PATH: process.env.PATH, PORT: '0', ORDER_DATA_DIR: data, ...env},
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    child.kill();
    await once(child, 'exit');
    fs.rmSync(data, {recursive: true, force: true});
  });
  const [log] = await once(child.stdout, 'data');
  const base = 'http://127.0.0.1:' + String(log).match(/:(\d+)\s*$/)[1];
  return {get: url => fetch(base + url, {redirect: 'manual'})};
}

// Runs fn as a build with no approval and no preview switch would.
async function unpublished(fn) {
  const approval = require('../release/product-pages/approval.json');
  const publish = approval.publish, value = process.env.PRODUCT_PAGES;
  delete process.env.PRODUCT_PAGES;
  approval.publish = false;
  try { return await fn(); } finally {
    approval.publish = publish;
    if (value === undefined) delete process.env.PRODUCT_PAGES; else process.env.PRODUCT_PAGES = value;
  }
}

test('without approval the reservations stay unreachable and unlisted', async t => unpublished(async () => {
  const {seed, docs, home, discoveryMeta} = compile();
  assert.equal(protectedDigest(seed), PINS.unpublished);
  assert.equal(docs.get('/assets/product-paths.json'), '{}');
  assert.doesNotMatch(docs.get('/_documents/sitemap.xml'), /\/products\//);
  const kv = new Map(seed.map(r => [r.key, r.value]));
  const api = makeWorker(seed.map(r => r.key), home, discoveryMeta);
  const env = {ROUTING_MODE: 'production', ROUTES: {get: k => kv.get(k)}, ASSETS: {fetch: async r => new Response(docs.get(new URL(r.url).pathname) ?? null, {status: docs.has(new URL(r.url).pathname) ? 200 : 404})}};
  const worker = url => api.fetch(new Request(ORIGIN + url), env);
  assert.equal(Object.keys(site.paths).length, catalog.length);
  for (const url of Object.values(site.paths)) assert.equal((await worker(url)).status, 404, url);
  for (const [from, row] of Object.entries(Object.assign({}, ...seed.map(r => JSON.parse(r.value))))) {
    if (row[0] !== 'nested') continue;
    const first = await worker(from);
    assert.equal(first.status, 301, from);
    const dest = await worker(first.headers.get('location'));
    // Guide merges land on editorial pages, which publish in every mode;
    // product redirects stay unreachable until approval.
    if (String(row[1]).startsWith('/guides/')) assert.equal(dest.status, 200, from);
    else assert.equal(dest.status, 404, from);
  }
  for (const url of ['/brands/rangoutlet-com', '/guides/choosing-a-saree']) {
    const html = await (await worker(url)).text();
    assert.match(html, /href="\/#p\d+"/, url);
    assert.doesNotMatch(html, /href="\/products\//, url);
  }

  const {get} = await preview(t, fs.mkdtempSync(path.join(os.tmpdir(), 'product-pages-')), {}, ['--import', WITHHELD]);
  assert.equal((await get(site.paths[active[0].id])).status, 404);
  assert.equal((await get(site.paths.p472)).status, 404);
  assert.deepEqual(await (await get('/assets/product-paths.json')).json(), {});
  assert.doesNotMatch(await (await get('/sitemap.xml')).text(), /\/products\//);
}));

// Holds in both states, so that withdrawing approval never blocks a deploy.
test('the committed approval publishes exactly the reviewed pages, or none', () => {
  const approval = require('../release/product-pages/approval.json');
  assert.equal(typeof approval.publish, 'boolean');
  if (approval.publish) assert.ok(approval.approvedBy && approval.approvedOn);
  const value = process.env.PRODUCT_PAGES;
  delete process.env.PRODUCT_PAGES;
  try {
    assert.equal(protectedDigest(compile().seed), approval.publish ? PINS.published : PINS.unpublished);
    assert.equal(urls.productPath(active[0].id), approval.publish ? site.paths[active[0].id] : null);
  } finally { if (value !== undefined) process.env.PRODUCT_PAGES = value; }
});

test('only the exact preview switch or a complete approval opens the pages', () => {
  const approval = require('../release/product-pages/approval.json');
  const saved = {...approval}, setting = process.env.PRODUCT_PAGES;
  const closed = () => { assert.equal(urls.publication().published, false); assert.equal(urls.productPath(active[0].id), null); };
  try {
    delete process.env.PRODUCT_PAGES;
    approval.publish = false;
    closed();
    for (const value of ['', '1', 'true', 'yes', 'on', 'PREVIEW', 'preview ', 'published']) {
      process.env.PRODUCT_PAGES = value;
      closed();
    }
    delete process.env.PRODUCT_PAGES;
    for (const publish of ['true', 1, 'yes', {}]) { approval.publish = publish; closed(); }
    for (const missing of ['approvedBy', 'approvedOn']) {
      Object.assign(approval, {publish: true, approvedBy: 'owner', approvedOn: '2026-01-01', [missing]: null});
      assert.throws(() => urls.publication(), /approvedBy and approvedOn/, missing);
    }
  } finally {
    Object.assign(approval, saved);
    process.env.PRODUCT_PAGES = setting;
  }
});

test('production-configured servers and hosted or live-mode builds refuse the preview switch', t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'product-pages-'));
  t.after(() => fs.rmSync(data, {recursive: true, force: true}));
  const refused = (args, env) => {
    const result = spawnSync(process.execPath, args, {cwd: root, encoding: 'utf8', timeout: 30000,
      env: {PATH: process.env.PATH, PORT: '0', ORDER_DATA_DIR: data, PRODUCT_PAGES: 'preview', ...env}});
    const label = args.join(' ') + ' ' + JSON.stringify(env);
    assert.equal(result.status, 1, label);
    assert.match(result.stderr, /PRODUCT_PAGES=preview is for local review/, label);
  };
  const live = {NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://rangoutlet.com', DEMO_CHECKOUT: '0', SHIPPING_CENTS: '0', STATE_TAX_BPS: '{}'};
  refused(['tools/preview.js'], {NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://shop.example.org', SHIPPING_CENTS: '0', STATE_TAX_BPS: '{}'});
  refused(['tools/preview.js'], {PUBLIC_ORIGIN: 'https://rangoutlet.com'});
  refused(['tools/preview.js'], {PUBLIC_ORIGIN: 'https://www.rangoutlet.com'});
  refused(['tools/preview.js', '--release-batch1'], {...live, BATCH1_LOOPBACK: '1'});
  refused(['worker/free/build.mjs', '--hosted', '--check-only'], {});
  refused(['worker/free/build.mjs', '--check-only'], {RANGOUTLET_ORDERS_MODE: 'live'});
});

test('drifted identities or replacements stop the build', () => {
  const {clothingHandles} = require('../rangoutlet-historical-clothing-ownership.json');
  const p = active[0], handle = clothingHandles.find(h => h.catalogId === p.id);
  for (const change of [{title: p.title + ' x'}, {status: 'archived'}, {variants: [{...p.variants[0], options: ['red', 'Free Size', '']}]},
    {variants: [{...p.variants[0], sku: 'other'}]}])
    assert.throws(() => urls.register([{...p, ...change}], [handle]), /identity drift/, JSON.stringify(change));
  const byId = id => catalog.find(o => o.id === id);
  const pair = [byId('p472'), byId('p11')], row = [{archived: 'p472', replacement: 'p11'}];
  assert.equal(urls.replacementMap(pair, row).get('p472'), 'p11');
  for (const changed of [[pair[0], {...pair[1], status: 'archived'}], [pair[0], {...pair[1], variants: [{...pair[1].variants[0], price: 99}]}]])
    assert.throws(() => urls.replacementMap(changed, row), /no longer matches/);
});
