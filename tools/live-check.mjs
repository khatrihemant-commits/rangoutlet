// Read-only check of the live store: GET and HEAD only, both hosts, redirects
// followed by hand so every hop is recorded. Each answer is compared with what
// the Worker built from a checkout gives, so a difference means something stands
// between the visitor and that build (another deployment, a zone rule, a cache).
// Usage: node tools/live-check.mjs [--build <checkout>] [--origins a,b] [--all] [--browser] [--strict]
// --all also checks every product URL in the ownership record, every guide page
// and every photo (about 6,600 requests).
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const flag = name => process.argv.includes(name);
const build = path.resolve(arg('--build') ?? fileURLToPath(new URL('../', import.meta.url)));
const origins = (arg('--origins') ?? 'https://rangoutlet.com,https://www.rangoutlet.com').split(',');
const canonicalOrigin = 'https://rangoutlet.com';
const UA = 'rangoutlet-live-check (+https://github.com/khatrihemant-commits/rangoutlet)';
const load = createRequire(path.join(build, 'package.json'));
// Logs are not reachable from every client, so a crash is reported as an annotation too.
process.on('uncaughtException', e => {
  console.log(`::error title=live-check crashed::${String(e.stack ?? e).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  process.exit(1);
});
const sha = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// The Worker exactly as this checkout builds it, with production settings.
const {compile} = await import(pathToFileURL(path.join(build, 'worker/free/build.mjs')));
const {makeWorker} = await import(pathToFileURL(path.join(build, 'worker/free/handler.mjs')));
const {seed, docs, home, discoveryMeta} = compile();
const kv = new Map(seed.map(r => [r.key, r.value]));
const rows = Object.assign({}, ...seed.map(r => JSON.parse(r.value)));
const vars = JSON.parse(fs.readFileSync(path.join(build, 'wrangler.json'), 'utf8')).vars;
const env = {
  ...vars, ORDERS_API: {fetch: async () => new Response('{}', {status: 503})}, ROUTES: {get: key => kv.get(key) ?? null},
  ASSETS: {fetch: async req => {
    const p = new URL(req.url).pathname;
    let body = docs.get(p);
    if (body === undefined) {
      const file = path.join(build, decodeURIComponent(p));
      if (!/^\/(assets|images)\/|^\/llms\.txt$/.test(p) || !fs.existsSync(file)) return new Response(null, {status: 404});
      body = fs.readFileSync(file);
    }
    const types = {html: 'text/html; charset=utf-8', xml: 'application/xml', json: 'application/json', js: 'text/javascript', css: 'text/css', txt: 'text/plain'};
    return new Response(req.method === 'HEAD' ? null : body, {headers: {'Content-Type': types[p.split('.').pop()] ?? 'application/octet-stream'}});
  }},
};
const worker = makeWorker(seed.map(r => r.key), home, discoveryMeta);
const local = (url, method) => worker.fetch(new Request(url, {method}), env);
const remote = (url, method) => fetch(url, {method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: {'User-Agent': UA, Accept: 'text/html,*/*'}});

const entity = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
const pick = (html, re) => { const m = html.match(re); return m ? entity(m[1].replace(/<[^>]*>/g, '')) : null; };

// One request, then each redirect by hand.
async function visit(send, url, method) {
  const hops = [];
  let r;
  for (let i = 0; i < 6; i++) {
    r = await send(url, method);
    const location = r.headers.get('location');
    hops.push({url, status: r.status, location});
    if (r.status < 300 || r.status > 399 || !location) break;
    url = new URL(location, url).href;
    // The local Worker only answers for this store; do not ask it about other sites.
    if (send === local && !/^https:\/\/(www\.)?rangoutlet\.com\//.test(url)) break;
  }
  const type = (r.headers.get('content-type') ?? '').split(';')[0];
  const out = {
    status: hops[0].status, location: hops[0].location, hops: hops.map(h => `${h.status}${h.location ? ` -> ${h.location}` : ''}`),
    final: url, finalStatus: r.status, type, robots: r.headers.get('x-robots-tag'),
    server: r.headers.get('server'), cache: r.headers.get('cf-cache-status'),
  };
  if (method === 'HEAD') return out;
  if (r.status >= 300 && r.status < 400) return out;
  const bytes = Buffer.from(await r.arrayBuffer());
  if (type === 'text/html') {
    const html = bytes.toString('utf8');
    out.canonical = pick(html, /<link\b[^>]*rel="canonical"[^>]*href="([^"]*)"/i);
    out.title = pick(html, /<title>([^<]*)<\/title>/i);
    out.h1 = pick(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    out.id = pick(html, /data-catalog-id="([^"]*)"/i);
  } else if (r.status === 200) {
    out.hash = sha(bytes);
    if (url.endsWith('.xml')) out.urls = (bytes.toString('utf8').match(/<loc>/g) ?? []).length;
    if (url.endsWith('/api/shop')) out.shop = bytes.toString('utf8').replace(/"[A-Za-z0-9_-]{40,}"/g, '"…"').slice(0, 300);
  }
  return out;
}

// A build from before product pages existed has no registry, so nothing is published.
const published = fs.existsSync(path.join(build, 'server/product-paths.js')) && load('./server/product-paths.js').publication().published;
const handles = load('./rangoutlet-historical-clothing-ownership.json').clothingHandles;
const byId = new Map(handles.map(h => [h.catalogId, h.shopifyPath]));
const perfume = JSON.parse(fs.readFileSync(path.join(build, 'migration-review/batch1/candidate-routes.jsonl'), 'utf8').split('\n', 1)[0]).sourcePath;
const redirects = Object.entries(rows).filter(([, row]) => row[0] === 'nested').map(([p]) => p).sort();
const groups = {
  pages: ['/', '/guides', '/guides/choosing-a-saree', '/brands', '/brands/rangoutlet-com', '/about', '/cart', '/checkout'],
  files: ['/sitemap.xml', '/robots.txt', '/llms.txt', '/assets/site.css', '/assets/site.js', '/assets/shop.js',
    '/assets/product-gallery.js', '/assets/product.js', '/assets/product.css', '/assets/product-paths.json', '/assets/catalog.json'],
  products: [...['p1', 'p6', 'p514', 'p411', 'p412', 'p401', 'p442', 'p472', 'p516', 'p543'].map(id => byId.get(id)),
    '/products/black-embroidered-voile-kurti', '/products/not-a-product', '/collections/all', perfume],
  redirects,
};

// Only what the checkout itself decides is compared; headers such as cf-ray are not.
const compared = ['status', 'location', 'finalStatus', 'final', 'type', 'robots', 'canonical', 'title', 'h1', 'id', 'hash', 'urls'];
async function check(p) {
  const results = [];
  for (const origin of origins) for (const method of ['GET', 'HEAD']) {
    const url = origin + p;
    const at = new Date().toISOString();
    let live;
    try { live = await visit(remote, url, method); } catch (e) { live = {error: e.cause?.code ?? e.message}; }
    const want = await visit(local, /^https:\/\/(www\.)?rangoutlet\.com$/.test(origin) ? url : canonicalOrigin + p, method);
    // For a redirect to another site only the first hop is this store's answer.
    const away = /^https?:\/\/(?!(www\.)?rangoutlet\.com\/)/.test(want.location ?? '');
    const differs = live.error ? ['error'] : compared.filter(k => k in want && !(away && !['status', 'location'].includes(k)) &&
      String(want[k] ?? '') !== String(live[k] ?? ''));
    results.push({p, origin, method, at, live, want, differs});
  }
  return results;
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length: size}, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

const host = origin => new URL(origin).host;
const describe = x => x.error ? `ERROR ${x.error}` : [x.hops.join(' | '), x.finalStatus !== x.status && `final ${x.finalStatus} ${x.final}`,
  x.type, x.robots && `robots=${x.robots}`, x.canonical && `canonical=${x.canonical}`, x.h1 && `h1=${JSON.stringify(x.h1.slice(0, 60))}`,
  x.id && `id=${x.id}`, x.hash && `sha=${x.hash}`, x.urls !== undefined && `urls=${x.urls}`, x.shop && `shop=${x.shop}`,
  x.server && `server=${x.server}`, x.cache && `cache=${x.cache}`].filter(Boolean).join(' ; ');

const report = [];
let mismatches = 0;
const started = new Date().toISOString();
for (const [name, list] of Object.entries(groups)) {
  const all = await pool(list, 4, check);
  const lines = [`## ${name} (${list.length})`];
  for (const results of all) {
    const bad = results.filter(r => r.differs.length);
    mismatches += bad.length;
    const [first] = results;
    lines.push(`${bad.length ? 'DIFF' : 'same'} ${first.p} :: ${describe(first.live)}${bad.length ? '' : ` [${results.length} requests match]`}`);
    for (const r of bad) lines.push(`   ${host(r.origin)} ${r.method} differs in ${r.differs.join(',')}; live: ${describe(r.live)}; build: ${describe(r.want)}`);
  }
  report.push(lines.join('\n'));
}

if (flag('--all')) {
  const every = await pool(handles.map(h => h.shopifyPath), 6, check);
  const bad = every.flat().filter(r => r.differs.length);
  mismatches += bad.length;
  const tally = {};
  for (const [first] of every) {
    const key = first.live.error ? 'error' : `${first.live.finalStatus}${first.live.robots ? ` with robots "${first.live.robots}"` : ''}`;
    tally[key] = (tally[key] ?? 0) + 1;
  }
  const lines = [`## every product URL (${every.length}; GET and HEAD on each origin, ${every.flat().length} requests)`,
    `first origin, GET: ${Object.entries(tally).map(([k, n]) => `${n} answered ${k}`).join(', ')}`,
    `requests that differ from the build: ${bad.length}`,
    ...bad.slice(0, 20).map(r => `   ${host(r.origin)} ${r.method} ${r.p} differs in ${r.differs.join(',')}; live: ${describe(r.live)}`)];
  // The photos are the same files the catalogue uses, published or not.
  const photos = [...new Set(load('./assets/catalog.json').flatMap(p => p.photos.filter(x => x.local)
    .map(x => '/' + x.local.split('/').map(encodeURIComponent).join('/'))))];
  const broken = (await pool(photos, 8, async p => {
    try {
      const r = await remote(origins[0] + p, 'HEAD');
      return r.status === 200 && r.headers.get('content-type')?.startsWith('image/') ? null : `${p} -> ${r.status} ${r.headers.get('content-type')}`;
    } catch (e) { return `${p} -> ${e.cause?.code ?? e.message}`; }
  })).filter(Boolean);
  mismatches += broken.length;
  lines.push(`photos on ${host(origins[0])}: ${photos.length} checked, ${broken.length} not served as an image`, ...broken.slice(0, 10).map(x => '   ' + x));
  report.push(lines.join('\n'));

  const guides = load('./server/guides.js').map(g => '/guides/' + g.slug);
  const everyGuide = await pool(guides, 6, check);
  const wrong = everyGuide.flat().filter(r => r.differs.length);
  mismatches += wrong.length;
  report.push([`## every guide page (${guides.length}; GET and HEAD on each origin, ${everyGuide.flat().length} requests)`,
    `first origin, GET: ${everyGuide.filter(([first]) => first.live.finalStatus === 200).length} answered 200`,
    `requests that differ from the build: ${wrong.length}`,
    ...wrong.slice(0, 20).map(r => `   ${host(r.origin)} ${r.method} ${r.p} differs in ${r.differs.join(',')}; live: ${describe(r.live)}`)].join('\n'));
}

if (flag('--browser')) {
  const {chromium} = load('playwright-core');
  const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? {executablePath: process.env.CHROMIUM_EXECUTABLE} : {channel: 'chrome'});
  const lines = ['## browser (headless Chromium, desktop 1280x900, mouse; no purchase controls are clicked)'];
  try {
    for (const origin of origins) {
      const page = await browser.newPage({viewport: {width: 1280, height: 900}});
      const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 100)} (${m.location().url})`); });
      for (const p of ['/', '/guides', '/guides/choosing-a-saree']) {
        const r = await page.goto(origin + p, {waitUntil: 'load', timeout: 45000});
        lines.push(`${host(origin)} ${p} -> ${r.status()} ${page.url()} title=${JSON.stringify(await page.title())}`);
      }
      // What a shopper is offered once the script has read /api/shop.
      const controls = async () => {
        await page.waitForLoadState('networkidle');
        const visible = selector => page.locator(selector).isVisible();
        const state = {add: await page.locator('[data-add]:not([disabled])').count(), buy: await visible('[data-buy]'), note: await visible('[data-checkout-note]')};
        if (state.note) mismatches++;
        return `Add to cart=${state.add} Buy now visible=${state.buy} "Checkout currently unavailable" visible=${state.note}`;
      };
      if (published) {
        // Catalogue card, quick view, then the product page it links to, then a refresh.
        await page.goto(origin + '/', {waitUntil: 'load'});
        const card = page.locator('#grid a[data-open]').first();
        await card.waitFor({timeout: 30000});
        const href = await card.getAttribute('href');
        await card.click();
        await page.locator('#detail-body a[href^="/products/"]').click({timeout: 30000});
        await page.waitForURL(u => u.pathname.startsWith('/products/'), {timeout: 30000});
        lines.push(`${host(origin)} catalogue card ${href} -> ${page.url()} h1=${JSON.stringify(await page.locator('h1').first().textContent())}`);
        const reloaded = await page.reload({waitUntil: 'load'});
        lines.push(`${host(origin)} refresh -> ${reloaded.status()} ${await controls()} price=${await page.locator('#product-price').textContent().catch(() => null)}`);
        for (const id of ['p411', 'p412', 'p6', 'p472']) {
          const r = await page.goto(origin + byId.get(id), {waitUntil: 'load'});
          await page.waitForTimeout(500);
          const info = await page.evaluate(() => {
            const img = document.querySelector('.zoom-frame img');
            return {zoom: document.querySelector('.zoom-frame')?.classList.contains('can-zoom') ?? false, shown: img?.clientWidth, natural: img?.naturalWidth, loaded: img?.complete && img.naturalWidth > 0};
          });
          let hover = null;
          if (info.zoom) {
            await page.locator('.zoom-frame').first().hover({position: {x: 40, y: 40}});
            await page.waitForTimeout(300);
            hover = await page.locator('.zoom-frame img').first().evaluate(img => img.style.transform);
            await page.mouse.move(0, 0);
            await page.locator('.zoom-open').first().click();
            info.viewer = await page.locator('dialog.zoom-dialog[open]').count();
            await page.keyboard.press('Escape');
          }
          lines.push(`${host(origin)} ${id} -> ${r.status()} ${await controls()} image=${info.loaded} ${info.shown}px shown of ${info.natural}px; zoom offered=${info.zoom}${info.zoom ? ` hover=${hover} viewer opened=${info.viewer}` : ''}`);
        }
      }
      lines.push(`${host(origin)} script errors: ${errors.length ? errors.slice(0, 8).join(' | ') : 'none'}`);
      await page.close();
    }
  } catch (e) {
    lines.push('BROWSER CHECK FAILED: ' + e.message.split('\n')[0]);
    mismatches++;
  } finally {
    await browser.close();
  }
  report.push(lines.join('\n'));
}

// Live only: the checkout settings the cart page reads. Nothing is submitted.
const shop = ['## checkout settings (read only)'];
for (const origin of origins) {
  try { shop.push(`${host(origin)} /api/shop :: ${describe(await visit(remote, origin + '/api/shop', 'GET'))}`); }
  catch (e) { shop.push(`${host(origin)} /api/shop :: ERROR ${e.cause?.code ?? e.message}`); }
}
report.push(shop.join('\n'));

const summary = `live check ${started} to ${new Date().toISOString()} against build ${build}; product pages ${published ? 'published' : 'unpublished'} in that build; ${mismatches} differences`;
const text = [summary, ...report].join('\n\n');
console.log(text);
if (process.env.GITHUB_ACTIONS) {
  // Job logs are not reachable from every client, so the report is also attached
  // to the run as notices (at most 10 per step).
  const escape = s => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  const chunks = [];
  for (const line of text.split('\n')) {
    if (!chunks.length || (chunks.at(-1) + line).length > 3500) chunks.push(line);
    else chunks[chunks.length - 1] += '\n' + line;
  }
  const size = Math.ceil(chunks.length / 10);
  for (let i = 0; i < chunks.length; i += size) console.log(`::notice title=live-check ${i / size + 1}::${escape(chunks.slice(i, i + size).join('\n'))}`);
}
if (flag('--strict') && mismatches) process.exitCode = 1;
