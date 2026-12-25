// Read-only reconciliation of the catalogue, the product URL registry, the
// redirects, every sitemap the site advertises and every product page. GET only.
// Expectations come from a checkout; answers come from the live site (or, in
// tests, from the Worker compiled from the checkout).
//
//   node tools/reconcile.mjs [--build <checkout>] [--origins a,b] [--out <dir>] [--strict]
//
// --strict exits 1 when anything does not reconcile.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const CANONICAL = 'https://rangoutlet.com';
const UA = 'rangoutlet-reconcile (+https://github.com/khatrihemant-commits/rangoutlet)';

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const first = (s, re) => { const m = s.match(re); return m ? decode(m[1].replace(/<[^>]*>/g, '')).trim() : null; };
const locs = xml => [...xml.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map(m => decode(m[1]));

// What a page says about itself.
export function readPage(html, headers) {
  const robots = [first(html, /<meta\b[^>]*name="robots"[^>]*content="([^"]*)"/i), headers.get('x-robots-tag')]
    .filter(Boolean).join(', ');
  return {
    canonical: first(html, /<link\b[^>]*rel="canonical"[^>]*href="([^"]*)"/i),
    noindex: /\bnoindex\b/i.test(robots),
    catalogId: first(html, /<article\b[^>]*data-catalog-id="([^"]*)"/i),
    h1: first(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i),
    skus: [...html.matchAll(/<li data-variant-index="(\d+)">([\s\S]*?)<\/li>/g)]
      .map(m => decode(m[2]).replace(/^[\s\S]*?SKU\s+/, '').trim()),
    buyable: /<button[^>]*\bdata-add\b/.test(html),
  };
}

// The checkout's own view of what should exist.
export async function expectations(build) {
  const load = createRequire(path.join(build, 'package.json'));
  const catalog = load('./assets/catalog.json');
  const registry = load('./server/product-paths.js');
  const sitemap = locs(load('./server/sitemap.js').sitemap(CANONICAL));
  const {compile} = await import(pathToFileURL(path.join(build, 'worker/free/build.mjs')));
  const rows = Object.assign({}, ...compile().seed.map(r => JSON.parse(r.value)));
  // Redirects that end on a product page.
  const redirects = Object.entries(rows).filter(([, row]) => row[0] === 'nested')
    .map(([source, row]) => ({source, target: row[1]})).sort((a, b) => a.source.localeCompare(b.source));
  const products = catalog.map(p => {
    const to = registry.replacementOf(p.id);
    return {
      id: p.id, title: p.title, status: p.status, path: registry.productPath(p.id),
      redirectTo: to ? registry.productPath(to) : null, skus: p.variants.map(v => v.sku), variants: p.variants.length,
    };
  });
  const eligible = products.filter(p => p.status === 'active' && p.path && !p.redirectTo);
  return {catalog, products, eligible, redirects, sitemap, published: registry.publication().published};
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length: size}, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

export async function reconcile({build, origins, get, concurrency = 8}) {
  const want = await expectations(build);
  const problems = [];
  const problem = text => problems.push(text);
  const seen = new Map();
  // One GET per URL; a redirect is reported, not followed.
  const page = url => {
    if (!seen.has(url)) seen.set(url, (async () => {
      try {
        const r = await get(url);
        const location = r.headers.get('location');
        const body = r.status === 200 ? await r.text() : '';
        return {status: r.status, location, body, headers: r.headers};
      } catch (e) {
        return {status: 0, location: null, body: '', headers: new Headers(), error: e.cause?.code ?? e.message};
      }
    })());
    return seen.get(url);
  };
  const at = (origin, pathname) => new URL(pathname, origin).href;

  // Sitemaps: every one robots.txt advertises, plus /sitemap.xml on each host,
  // following sitemap indexes. They must all list the same URLs, each once.
  const roots = new Set();
  for (const origin of origins) {
    const robots = await page(at(origin, '/robots.txt'));
    const advertised = [...robots.body.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => new URL(m[1], origin).href);
    if (!advertised.length) problem(`${origin}/robots.txt (${robots.status}) advertises no sitemap`);
    advertised.forEach(u => roots.add(u));
  }
  origins.forEach(origin => roots.add(at(origin, '/sitemap.xml')));
  const sitemaps = [];
  for (const root of roots) {
    const entries = [];
    const queue = [root], visited = new Set();
    while (queue.length) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      const doc = await page(url);
      const index = /<sitemapindex\b/.test(doc.body);
      if (doc.status !== 200) problem(`sitemap ${url} answered ${doc.status || doc.error}`);
      else (index ? queue : entries).push(...locs(doc.body));
      if (url === root) sitemaps.push({url, status: doc.status, index, entries});
    }
    const times = new Map();
    for (const loc of entries) times.set(loc, (times.get(loc) ?? 0) + 1);
    for (const [loc, n] of times) if (n > 1) problem(`listed ${n} times in ${root}: ${loc}`);
  }
  // The first advertised sitemap is the canonical one; the others must match it.
  const main = sitemaps[0];
  const times = new Map();
  for (const loc of main.entries) times.set(loc, (times.get(loc) ?? 0) + 1);
  for (const other of sitemaps.slice(1)) {
    const theirs = new Set(other.entries);
    const extra = [...theirs].filter(u => !times.has(u)), absent = [...times.keys()].filter(u => !theirs.has(u));
    if (extra.length || absent.length) problem(`${other.url} differs from ${main.url}: ${extra.length} extra, ${absent.length} absent`);
  }
  for (const loc of times.keys()) if (!loc.startsWith(CANONICAL + '/') && loc !== CANONICAL) problem(`sitemap entry off the canonical host: ${loc}`);
  const byPath = new Map(want.products.filter(p => p.path).map(p => [p.path, p]));
  const listedPaths = new Set([...times.keys()].map(u => new URL(u).pathname));
  const productEntries = [...times.keys()].filter(u => new URL(u).pathname.startsWith('/products/'));
  const missing = want.eligible.filter(p => !listedPaths.has(p.path));
  for (const p of missing) problem(`eligible product missing from the sitemap: ${p.id} ${p.path}`);
  const ineligible = productEntries.filter(u => {
    const p = byPath.get(new URL(u).pathname);
    return !p || p.status !== 'active' || p.redirectTo;
  });
  for (const u of ineligible) problem(`ineligible product listed in the sitemap: ${u}`);
  const other = list => new Set(list.filter(u => !new URL(u).pathname.startsWith('/products/')));
  const expectedOther = other(want.sitemap), liveOther = other([...times.keys()]);
  for (const u of expectedOther) if (!liveOther.has(u)) problem(`expected sitemap page missing: ${u}`);
  for (const u of liveOther) if (!expectedOther.has(u)) problem(`unexpected sitemap page: ${u}`);

  // Every listed URL answers 200, names itself as canonical and may be indexed.
  const listed = [...times.keys()];
  const listedResults = await pool(listed.flatMap(u => origins.map(o => ({loc: u, url: at(o, new URL(u).pathname)}))), concurrency,
    async ({loc, url}) => {
      const r = await page(url);
      const info = r.status === 200 ? readPage(r.body, r.headers) : {};
      const ok = r.status === 200 && info.canonical === loc && !info.noindex;
      if (!ok) problem(`listed ${url}: ${r.status || r.error} canonical=${info.canonical ?? '-'} noindex=${info.noindex ?? '-'}`);
      return ok;
    });

  // Every product URL: right piece, right index state, on both hosts.
  const rows = await pool(want.products, concurrency, async p => {
    const row = {id: p.id, status: p.status, path: p.path, sitemap: p.path ? (times.get(CANONICAL + p.path) ?? 0) : 0,
      http: [], canonical: true, noindex: null, identity: true, buyable: null};
    if (!p.path) return row;
    for (const origin of origins) {
      const url = at(origin, p.path);
      const r = await page(url);
      row.http.push(r.status);
      if (p.redirectTo) {
        if (r.status !== 301 || new URL(r.location ?? '/', url).pathname !== p.redirectTo) problem(`${url}: expected 301 to ${p.redirectTo}, got ${r.status} ${r.location}`);
        continue;
      }
      if (r.status !== 200) { row.identity = row.canonical = false; problem(`${url}: ${r.status || r.error} for ${p.id}`); continue; }
      const info = readPage(r.body, r.headers);
      const identity = info.catalogId === p.id && info.h1 === p.title.trim() && info.skus.length === p.variants && p.skus.every((s, i) => info.skus[i] === s);
      if (!identity) { row.identity = false; problem(`${url}: expected ${p.id} "${p.title}", page says ${info.catalogId} "${info.h1}" skus ${info.skus}`); }
      if (info.canonical !== CANONICAL + p.path) { row.canonical = false; problem(`${url}: canonical ${info.canonical}`); }
      row.noindex = info.noindex;
      row.buyable = info.buyable;
      if (info.noindex !== (p.status !== 'active')) problem(`${url}: ${p.status} product served ${info.noindex ? 'with' : 'without'} noindex`);
      if (info.buyable !== (p.status === 'active')) problem(`${url}: ${p.status} product ${info.buyable ? 'offers' : 'does not offer'} purchase controls`);
    }
    return row;
  });

  // Redirects onto product pages: one hop, the same piece, the query kept.
  // Merged guides use the same hop but land on an editorial page, so the
  // destination is checked for its own canonical instead of a catalogue piece.
  const byHandle = new Map(want.products.filter(p => p.path).map(p => [p.path, p]));
  const redirects = await pool(want.redirects, concurrency, async ({source, target}) => {
    const p = byHandle.get(target);
    const guide = target.startsWith('/guides/');
    const row = {source, target, id: p?.id ?? null, status: p?.status ?? (guide ? 'guide' : 'unknown'), ok: true};
    const fail = text => { row.ok = false; problem(`redirect ${text}`); };
    if (guide) {
      if (!want.sitemap.includes(CANONICAL + target)) fail(`${source}: target ${target} is not a published guide`);
    } else if (!p) fail(`${source}: target ${target} is not a catalogue product`);
    else if (source.split('/').filter(Boolean).at(-1) !== target.split('/').at(-1)) fail(`${source}: target ${target} is a different handle`);
    for (const origin of origins) for (const query of ['', '?utm_source=reconcile']) {
      const url = at(origin, source) + query;
      const hop = await page(url);
      const to = hop.location ? new URL(hop.location, url) : null;
      if (hop.status !== 301 || !to || to.pathname !== target || to.search !== query) { fail(`${url}: ${hop.status} -> ${hop.location}`); continue; }
      const dest = await page(to.href);
      const info = dest.status === 200 ? readPage(dest.body, dest.headers) : {};
      if (guide) {
        if (dest.status !== 200 || info.canonical !== CANONICAL + target)
          fail(`${url}: destination ${dest.status} shows canonical ${info.canonical}`);
      } else if (dest.status !== 200 || info.catalogId !== p?.id || info.h1 !== p?.title.trim() || info.canonical !== CANONICAL + target)
        fail(`${url}: destination ${dest.status} shows ${info.catalogId} "${info.h1}" canonical ${info.canonical}`);
      else if (info.noindex !== (p.status !== 'active')) fail(`${url}: destination index state does not match ${p.status}`);
    }
    return row;
  });

  const count = (list, fn) => list.filter(fn).length;
  const summary = {
    published: want.published,
    catalogue: {products: want.products.length, active: count(want.products, p => p.status === 'active'),
      archived: count(want.products, p => p.status === 'archived'), variants: want.products.reduce((n, p) => n + p.variants, 0),
      withUrl: count(want.products, p => p.path), eligible: want.eligible.length,
      redirectedDuplicates: count(want.products, p => p.redirectTo)},
    sitemaps: sitemaps.map(m => ({url: m.url, status: m.status, index: m.index, entries: m.entries.length, unique: new Set(m.entries).size})),
    sitemap: {entries: main.entries.length, unique: times.size, productEntries: productEntries.length,
      eligibleListedOnce: count(want.eligible, p => times.get(CANONICAL + p.path) === 1),
      missing: missing.length, ineligible: ineligible.length, otherPages: liveOther.size,
      listedUrlsChecked: listedResults.length, listedUrlsFailing: count(listedResults, ok => !ok)},
    productPages: {checked: count(rows, r => r.path), identityOk: count(rows, r => r.path && r.identity),
      activeIndexable: count(rows, r => r.status === 'active' && r.noindex === false),
      archivedNoindex: count(rows, r => r.status === 'archived' && r.noindex === true),
      withoutUrl: count(rows, r => !r.path)},
    redirects: {total: redirects.length, ok: count(redirects, r => r.ok), toActive: count(redirects, r => r.status === 'active'),
      toArchived: count(redirects, r => r.status === 'archived')},
    requests: seen.size,
  };
  return {summary, problems, rows, redirects};
}

export function csv(rows, redirects) {
  const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return {
    products: ['id,status,path,timesInSitemap,http,canonicalOk,noindex,identityOk,buyable',
      ...rows.map(r => [r.id, r.status, r.path ?? '', r.sitemap, r.http.join(' '), r.canonical, r.noindex, r.identity, r.buyable].map(cell).join(','))].join('\n') + '\n',
    redirects: ['source,target,catalogId,destinationStatus,ok',
      ...redirects.map(r => [r.source, r.target, r.id, r.status, r.ok].map(cell).join(','))].join('\n') + '\n',
  };
}

async function main() {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
  const build = path.resolve(arg('--build') ?? fileURLToPath(new URL('../', import.meta.url)));
  const origins = (arg('--origins') ?? 'https://rangoutlet.com,https://www.rangoutlet.com').split(',');
  const get = async url => {
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(30000), headers: {'User-Agent': UA, Accept: 'text/html,application/xml,*/*'}});
        if (r.status < 500 || attempt === 3) return r;
      } catch (e) { if (attempt === 3) throw e; }
      await new Promise(done => setTimeout(done, 1000 * attempt));
    }
  };
  const started = new Date().toISOString();
  const result = await reconcile({build, origins, get});
  const report = {started, finished: new Date().toISOString(), build, origins, summary: result.summary, problems: result.problems};
  const text = [`reconcile ${report.started} to ${report.finished}: ${result.problems.length} problems`,
    JSON.stringify(result.summary), ...result.problems.slice(0, 60)].join('\n');
  console.log(text);
  const files = csv(result.rows, result.redirects);
  const out = arg('--out');
  if (out) {
    fs.mkdirSync(out, {recursive: true});
    fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(report, null, 1) + '\n');
    fs.writeFileSync(path.join(out, 'products.csv'), files.products);
    fs.writeFileSync(path.join(out, 'redirects.csv'), files.redirects);
  }
  if (process.env.GITHUB_ACTIONS) {
    // Logs and artifacts are not reachable from every client, so the report also
    // goes out as notices (at most 10 per step): text first, then the CSVs gzipped.
    const escape = s => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    const split = (s, n) => Array.from({length: Math.ceil(s.length / n)}, (_, i) => s.slice(i * n, (i + 1) * n));
    const data = zlib.gzipSync(JSON.stringify({report, files}), {level: 9}).toString('base64');
    const parts = [...split(text, 3900).slice(0, 2).map(s => ['reconcile', s]), ...split(data, 3900).map(s => ['reconcile-data', s])];
    if (parts.length > 10) console.log('::warning::reconcile report truncated; see the uploaded artifact');
    parts.slice(0, 10).forEach(([title, s], i) => console.log(`::notice title=${title} ${i + 1}::${escape(s)}`));
  }
  if (process.argv.includes('--strict') && result.problems.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
