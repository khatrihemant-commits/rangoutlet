// Reconciles the catalogue with product pages, the sitemap, redirects and every
// internal link by crawling the production Worker in memory. No network, no deploy.
// It audits the pages approval would publish (PRODUCT_PAGES=preview).
// Usage: npm run check:products [-- --csv <file>]
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compile} from '../worker/free/build.mjs';
import {makeWorker} from '../worker/free/handler.mjs';
import {pieces,palettes,budgets} from '../worker/free/shared.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
export const ORIGIN = 'https://rangoutlet.com';
const types = {html: 'text/html; charset=utf-8', xml: 'application/xml', json: 'application/json', js: 'text/javascript', css: 'text/css', txt: 'text/plain'};

export function localSite() {
  process.env.PRODUCT_PAGES = 'preview';
  const {seed, docs, home, discoveryMeta} = compile();
  const kv = new Map(seed.map(r => [r.key, r.value]));
  // The deploy build uploads only git-tracked assets and images.
  const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', 'assets', 'images'], {cwd: root, maxBuffer: 8e6}).toString().split('\0').filter(Boolean));
  const ASSETS = {fetch: async req => {
    const path = new URL(req.url).pathname;
    const headers = {'Content-Type': types[path.split('.').pop()] || 'application/octet-stream'};
    let body = docs.get(path);
    if (body === undefined) {
      const file = decodeURIComponent(path).slice(1);
      if (file !== 'llms.txt' && !tracked.has(file)) return new Response(null, {status: 404});
      body = req.method === 'HEAD' ? null : fs.readFileSync(root + file);
    }
    return new Response(req.method === 'HEAD' ? null : body, {status: 200, headers});
  }};
  const api = makeWorker(seed.map(r => r.key), home, discoveryMeta);
  const env = {ROUTING_MODE: 'production', ROUTES: {get: key => kv.get(key) ?? null}, ASSETS};
  const catalog = require('../assets/catalog.json');
  const urls = require('../server/product-paths');
  return {
    catalog,
    paths: Object.fromEntries(catalog.map(p => [p.id, urls.productPath(p.id)]).filter(([, path]) => path)),
    replaced: Object.fromEntries(catalog.map(p => [p.id, urls.replacementOf(p.id)]).filter(([, id]) => id)),
    rows: Object.assign({}, ...seed.map(r => JSON.parse(r.value))),
    get: (path, method = 'GET') => api.fetch(new Request(ORIGIN + path, {method}), env),
  };
}

const money = n => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(n);
const unescapeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const canonicals = html => [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/gi)].map(m => unescapeXml(m[0].match(/\bhref="([^"]*)"/)?.[1] ?? ''));
const description = html => html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1];
const title = html => html.match(/<title>([^<]+)<\/title>/i)?.[1];
const noindexHeader = page => /noindex/i.test(page.headers.get('x-robots-tag') || '');
const noindexMeta = page => /<meta\s+name="robots"[^>]*noindex/i.test(page.body);
const noindex = page => noindexHeader(page) || noindexMeta(page);
// Every on-site URL named in a page's JSON-LD.
function schemaUrls(html) {
  const found = [];
  const walk = value => {
    if (typeof value === 'string') { if (value.startsWith(ORIGIN + '/')) found.push(value.slice(ORIGIN.length)); }
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for (const [, block] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) walk(JSON.parse(block));
  return found;
}

export async function audit(site = localSite()) {
  const {catalog, paths, replaced, rows, get} = site;
  // Where a link to each product should go: replaced listings hand over.
  const linkOf = id => paths[replaced[id] ?? id];
  const problems = [];
  const fail = (check, detail) => problems.push({check, detail});
  const read = async path => {
    const r = await get(path);
    return {status: r.status, headers: r.headers, body: r.status === 200 ? await r.text() : ''};
  };
  const links = new Map(); // internal URL -> first page that links to it
  const collect = (html, from) => {
    for (const [, value] of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      if (!value || value.startsWith('#') || value.startsWith('mailto:')) continue;
      const url = new URL(unescapeXml(value), ORIGIN + from);
      if (url.origin === ORIGIN && !links.has(url.pathname + url.search)) links.set(url.pathname + url.search, from);
    }
    for (const path of schemaUrls(html)) if (!links.has(path)) links.set(path, from);
  };
  const checkCanonical = (url, path, page) => {
    const declared = canonicals(page.body);
    if (declared.length !== 1 || declared[0] !== ORIGIN + path) fail('canonical mismatch', `${url} declares ${declared.join(', ') || 'none'}`);
    const header = page.headers.get('link')?.match(/<([^>]*)>;\s*rel="canonical"/)?.[1];
    if (header && header !== ORIGIN + path) fail('canonical mismatch', `${url} sends Link ${header}`);
  };

  // 1. Every catalogue product has exactly one URL of its own.
  if (new Set(catalog.map(p => p.id)).size !== catalog.length) fail('duplicate catalogue id', 'assets/catalog.json');
  const eligible = catalog.filter(p => p.status === 'active');
  const owners = new Map();
  for (const p of catalog) {
    if (!paths[p.id]) fail('missing product page', `${p.id} ${p.title}`);
    else owners.set(paths[p.id], [...(owners.get(paths[p.id]) || []), p.id]);
  }
  for (const [path, ids] of owners) {
    if (ids.length > 1) fail('slug collision', `${path} is used by ${ids.join(', ')}`);
    // Only a reviewed replacement may turn a product URL into a redirect.
    if (['perfume', 'nested'].includes(rows[path]?.[0]) && !ids.every(id => replaced[id])) fail('slug collision', `${path} is also a redirect source`);
  }

  // 2. The sitemap lists every eligible product once, and nothing it should not.
  const sitemap = await read('/sitemap.xml');
  const listed = [...sitemap.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => unescapeXml(m[1]));
  const seen = new Map();
  for (const loc of listed) seen.set(loc, (seen.get(loc) || 0) + 1);
  if (!seen.size) fail('empty sitemap', `/sitemap.xml → ${sitemap.status}`);
  for (const [loc, n] of seen) {
    if (n > 1) fail('duplicate sitemap URL', `${loc} ×${n}`);
    const url = new URL(loc);
    if (url.origin !== ORIGIN || url.href !== loc || url.search || url.hash) fail('non-canonical sitemap URL', loc);
    if (/^\/(cart|shop\.html|index\.html|checkout|receipt|api|admin|_)/.test(url.pathname)) fail('private or duplicate URL in sitemap', loc);
  }
  const eligiblePaths = new Set(eligible.map(p => paths[p.id]));
  for (const p of eligible) if (paths[p.id] && !seen.has(ORIGIN + paths[p.id])) fail('product missing from sitemap', paths[p.id]);
  const sitemapProducts = listed.filter(loc => new URL(loc).pathname.startsWith('/products/'));
  for (const loc of sitemapProducts) if (!eligiblePaths.has(new URL(loc).pathname)) fail('ineligible product in sitemap', loc);

  // 3. Every sitemap URL answers 200, is indexable and names itself canonical.
  for (const loc of seen.keys()) {
    const path = new URL(loc).pathname;
    const page = await read(path);
    if (page.status !== 200) { fail('broken sitemap destination', `${path} → ${page.status}`); continue; }
    if (noindex(page)) fail('accidental noindex', path);
    checkCanonical(path, path, page);
    if (!title(page.body) || !description(page.body) || !/<h1[\s>]/.test(page.body)) fail('incomplete page', path);
    collect(page.body, path);
  }

  // 4. Every product page, including archived ones and historical ?variant= links.
  const titles = new Map(), descriptions = new Map();
  let productPages = 0, archivedPages = 0, replacedProducts = 0;
  for (const p of catalog) {
    const path = paths[p.id];
    if (!path) continue;
    const active = p.status === 'active';
    if (replaced[p.id]) {
      const to = linkOf(p.id);
      if (active || catalog.find(o => o.id === replaced[p.id])?.status !== 'active') fail('wrong replacement', p.id);
      for (const query of ['', '?variant=1']) {
        const r = await get(path + query);
        if (r.status !== 301 || r.headers.get('location') !== to + query) fail('broken redirect', `${path + query} → ${r.status} ${r.headers.get('location')}`);
      }
      replacedProducts++;
      continue;
    }
    for (const url of [path, path + '?variant=1']) {
      const page = await read(url);
      if (page.status !== 200) { fail('broken product page', `${url} → ${page.status}`); continue; }
      if (!page.body.includes(`data-catalog-id="${p.id}"`)) fail('wrong product on page', url);
      checkCanonical(url, path, page);
      if (active && noindex(page)) fail('accidental noindex', url);
      // Archived pages carry both signals, so losing one does not index them.
      if (!active && !(noindexHeader(page) && noindexMeta(page)))
        fail('archived product is indexable', `${url} lacks the noindex ${noindexHeader(page) ? 'meta tag' : 'header'}`);
      if (url !== path) continue;
      collect(page.body, path);
      // Every photo and option is on the page; only active pieces can be added.
      const photos = p.photos.filter(x => !page.body.includes(x.local ? '/' + x.local.split('/').map(encodeURIComponent).join('/') : x.src));
      if (photos.length) fail('incomplete product page', `${path} lacks ${photos.length} photo(s)`);
      if (p.variants.some((v, i) => !page.body.includes(`data-variant-index="${i}"`))) fail('incomplete product page', `${path} lacks an option`);
      if (page.body.includes('data-add') !== active) fail('incomplete product page', `${path} ${active ? 'cannot be added to the bag' : 'offers an archived piece'}`);
      // Price and purchase data must be the catalogue's; archived pieces get none.
      const shown = page.body.match(/id="product-price">([^<]*)</)?.[1];
      const data = JSON.parse(page.body.match(/id="product-data">([^<]*)</)?.[1] ?? 'null');
      if (!active && (shown !== undefined || data || page.body.includes('data-buy')))
        fail('archived product can be bought', path);
      if (active) {
        const low = Math.min(...p.variants.map(v => v.price));
        const price = (p.variants.some(v => v.price !== low) ? 'From ' : '') + money(low);
        if (shown !== price) fail('wrong price', `${path} shows ${shown ?? 'no price'}, catalogue ${price}`);
        if (data?.id !== p.id || JSON.stringify(data?.variants.map(v => [v.sku, v.price])) !==
            JSON.stringify(p.variants.map(v => [v.sku, money(v.price)])))
          fail('wrong purchase data', path);
      }
      if (!active) { archivedPages++; continue; }
      productPages++;
      for (const [map, key] of [[titles, title(page.body)], [descriptions, description(page.body)]])
        map.set(key, [...(map.get(key) || []), path]);
    }
  }
  for (const [value, urls] of titles) if (urls.length > 1) fail('duplicate title', `${value}: ${urls.join(', ')}`);
  for (const [value, urls] of descriptions) if (urls.length > 1) fail('duplicate description', `${value}: ${urls.join(', ')}`);

  // 5. The quiz answer pages are reached by form, not by links.
  const quizPaths = pieces.flatMap(piece => palettes.flatMap(palette => budgets.map(budget =>
    '/quiz?' + new URLSearchParams({piece, palette, budget}))));
  for (const url of quizPaths) {
    const page = await read(url);
    if (page.status !== 200) fail('broken destination', `${url} → ${page.status}`);
    else collect(page.body, url);
  }

  // 6. Every on-site redirect lands directly on a page, never on another redirect.
  const redirects = Object.entries(rows).filter(([, row]) => row[0] === 'nested');
  for (const [from, [, to]] of redirects) {
    const r = await get(from);
    if (r.status !== 301 || r.headers.get('location') !== to) fail('broken redirect', `${from} → ${r.status}`);
    const end = await get(to, 'HEAD');
    if (end.status !== 200) fail('broken redirect', `${from} → ${to} → ${end.status}`);
  }

  // 7. Destinations: the catalogue page's product links and every link, image,
  // script and structured-data URL on the pages above, without redirect hops.
  const quickView = await read('/assets/product-paths.json');
  const map = quickView.status === 200 ? JSON.parse(quickView.body) : {};
  const expected = Object.fromEntries(Object.keys(paths).map(id => [id, linkOf(id)]));
  if (JSON.stringify(map) !== JSON.stringify(expected)) fail('broken destination', '/assets/product-paths.json does not match the product routes');
  for (const to of Object.values(map)) if (!links.has(to)) links.set(to, '/assets/product-paths.json');
  let pickLinks = 0;
  for (const [url, from] of links) {
    const r = await get(url, 'HEAD');
    if (r.status === 301) fail('link goes through a redirect', `${url} (linked from ${from})`);
    else if (r.status !== 200) fail('broken destination', `${url} → ${r.status} (linked from ${from})`);
    const pick = new URL(url, ORIGIN).searchParams.get('pick');
    if (pick) {
      pickLinks++;
      const [id, index] = pick.split(':');
      const p = catalog.find(o => o.id === id);
      if (!p?.variants[index] || new URL(url, ORIGIN).pathname !== linkOf(id))
        fail('wrong product in link', `${url} (linked from ${from})`);
    }
  }

  const inSitemap = new Set(listed);
  const ownership = new Map(require('../rangoutlet-historical-clothing-ownership.json').clothingHandles.map(h => [h.catalogId, h]));
  // Listings that share a SKU or a title, reported but never merged by that alone.
  const related = p => catalog.filter(o => o !== p && (o.title.toLowerCase() === p.title.toLowerCase() ||
    o.variants.some(v => p.variants.some(w => w.sku === v.sku))))
    .map(o => `${o.id} (${o.status}, ${o.variants.some(v => p.variants.some(w => w.sku === v.sku)) ? 'same SKU' : 'same title, other SKU'})`).join('; ');
  const disposition = p => p.status === 'active' ? 'published: indexable page'
    : replaced[p.id] ? `redirect: 301 to ${replaced[p.id]}, the current listing of the same piece`
    : p.status === 'archived' ? 'unavailable: noindex page, no purchase, not in sitemap'
    : 'unclassified';
  const products = catalog.map(p => ({
    id: p.id,
    status: p.status,
    disposition: disposition(p),
    url: paths[p.id] ? ORIGIN + paths[p.id] : '',
    canonical: paths[p.id] ? ORIGIN + linkOf(p.id) : '',
    inSitemap: inSitemap.has(ORIGIN + paths[p.id]),
    exportRecord: ownership.get(p.id)?.headerRecord ?? '',
    skus: p.variants.map(v => v.sku).join(' '),
    related: related(p),
    title: p.title,
  }));
  return {
    counts: {
      catalogue: catalog.length,
      eligible: eligible.length,
      productPages,
      archivedPages,
      archivedRedirected: replacedProducts,
      sitemapProductUrls: sitemapProducts.length,
      sitemapUrls: listed.length,
      excludedArchived: catalog.filter(p => p.status === 'archived').length,
      excludedOther: catalog.filter(p => !['active', 'archived'].includes(p.status)).length,
      internalDestinationsChecked: links.size,
      pickLinksChecked: pickLinks,
      quizAnswerPagesChecked: quizPaths.length,
      onSiteRedirectsChecked: redirects.length,
      offSiteRedirectsNotCrawled: Object.values(rows).filter(row => row[0] === 'perfume').length,
    },
    products,
    problems,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {counts, products, problems} = await audit();
  console.log(JSON.stringify(counts, null, 2));
  const csv = process.argv.indexOf('--csv');
  if (csv > 0 && process.argv[csv + 1]) {
    const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v);
    fs.writeFileSync(process.argv[csv + 1], ['catalog_id,status,disposition,product_url,canonical_url,in_sitemap,export_record,skus,related_listings,title',
      ...products.map(p => [p.id, p.status, p.disposition, p.url, p.canonical, p.inSitemap ? 'yes' : 'no', p.exportRecord, p.skus, p.related, p.title].map(cell).join(','))].join('\n') + '\n');
    console.log(`Wrote ${products.length} rows to ${process.argv[csv + 1]}`);
  }
  for (const p of problems.slice(0, 40)) console.error(`${p.check}: ${p.detail}`);
  console.log(problems.length ? `${problems.length} problem(s) found.` : 'No problems found.');
  process.exitCode = problems.length ? 1 : 0;
}
