// Opt-in UI tests. Exercise the local demo only, never a hosted storefront.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright-core';

const origin = 'http://localhost:3000';
// Optional local review gate; never send the preview password to another host.
const password = process.env.PREVIEW_PASSWORD;
const headers = password ? { Authorization: `Basic ${Buffer.from(`review:${password}`).toString("base64")}` } : {};
const read = url => fetch(origin + url, { headers, redirect: "error" }).then(r => r.json());
const cfg = await read("/api/shop");
assert.deepEqual(cfg.providers, { stripe: false, paypal: false, demo: true }, 'Start the demo with live providers disabled');
const products = await read("/assets/catalog.json");
const paths = await read("/assets/product-paths.json");
assert.ok(paths.p409, 'Start the demo with PRODUCT_PAGES=preview: product pages are not published');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const scenarios = [
  // Internal navigation from a guide card to the product page.
  { device: 'iPhone SE', guide: 'choosing-a-saree', id: 'p14', detail: /unstitched blouse piece/i },
  { device: 'Pixel 7', guide: 'fit-and-stitching', id: 'p3', detail: /unstitched dress material/i, buy: true },
  // Direct visit to a product URL, choosing the second option.
  { device: 'iPhone SE', id: 'p409', variant: 1 },
];

async function fits(locator) {
  const [visible, actual] = await locator.evaluate(el => [el.clientWidth, el.scrollWidth]);
  assert.ok(actual <= visible + 1, `Horizontal overflow: ${actual}px in ${visible}px`);
}

async function open(device) {
  const context = await browser.newContext({ ...devices[device], baseURL: origin,
    ...(password ? { httpCredentials: { origin, username: "review", password } } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // The optional product-video probe answers 404 (Worker) or 405 (Node) when a
  // piece has no video.
  page.on('response', r => {
    const noVideo = new URL(r.url()).pathname === '/api/video' && [404, 405].includes(r.status());
    if (r.status() >= 400 && !noVideo) errors.push(`${r.status()} ${r.url()}`);
  });
  return { context, page, errors };
}

// The browser is on this piece's own URL and shows its full product page.
async function onProductPage(page, p) {
  await page.waitForURL(url => url.pathname === paths[p.id]);
  assert.equal(await page.locator('h1').innerText(), p.title);
  assert.equal(new URL(await page.locator('link[rel=canonical]').getAttribute('href')).pathname, paths[p.id]);
  assert.match(await page.title(), / · RangOutlet$/);
  assert.ok((await page.locator('meta[name=description]').getAttribute('content')).length > 40);
  await fits(page.locator('html'));
}

async function photosLoad(page, p) {
  for (const [i, photo] of p.photos.entries()) {
    if (p.photos.length > 1) await page.locator(`.product-thumbs [data-photo="${i}"]`).click();
    await page.waitForFunction(path => {
      const img = document.querySelector('#pdImage');
      return img?.complete && img.naturalWidth > 0 && decodeURIComponent(new URL(img.currentSrc).pathname) === '/' + path;
    }, photo.local);
  }
}

async function journey({ device, guide, id, detail, buy, variant = 0 }) {
  const { context, page, errors } = await open(device);
  const p = products.find(item => item.id === id);
  const v = p.variants[variant];
  const options = v.options.filter(Boolean).join(' / ');
  if (guide) {
    await page.goto(`/guides/${guide}`);
    await fits(page.locator('html'));
    await page.locator(`.piece-grid a[href="${paths[id]}"]`).tap();
  } else {
    await page.goto(paths[id]);
  }
  await onProductPage(page, p);
  await page.reload();
  await onProductPage(page, p);
  if (detail) assert.match(await page.locator('.desc').innerText(), detail);
  await photosLoad(page, p);
  if (variant) await page.locator('#product-variant').selectOption(String(variant));
  assert.equal(await page.locator('#product-price').innerText(), `$${v.price.toFixed(2)}`);
  if (buy) {
    await page.locator('[data-buy]').tap();
  } else {
    await page.locator('[data-add]').tap();
    await page.locator('.bag-notice a').tap();
    await page.locator('.shop-row').waitFor();
    await fits(page.locator('html'));
    assert.equal(await page.locator('.shop-row small').innerText(), options);
    await page.locator('.shop-row h3 a').tap();
    await onProductPage(page, p);
    if (variant) assert.equal(await page.locator('#product-variant').inputValue(), String(variant));
    await page.goBack();
    await page.getByRole('button', { name: 'Increase quantity' }).tap();
    assert.equal(await page.locator('.stepper span').innerText(), '2');
    await page.getByRole('button', { name: 'Decrease quantity' }).tap();
    await page.locator('a[href="/checkout"]').tap();
  }
  await page.locator('#checkout').waitFor();
  await fits(page.locator('html'));
  assert.ok((await page.locator('.order-box').innerText()).includes(options));
  await page.locator('#pay').tap();
  assert.ok(await page.locator('[name=name]').evaluate(el => el.validity.valueMissing));
  const fields = { name: 'Demo Shopper', email: 'demo@example.invalid', address: '100 Example Street', city: 'Sample City', zip: '08830' };
  for (const [name, value] of Object.entries(fields)) await page.locator(`input[name=${name}]`).fill(value);
  await page.locator('select[name=state]').selectOption('NJ');
  assert.equal(await page.locator('input[name=provider]:checked').inputValue(), 'demo');
  const total = await page.locator('.sum-total strong').innerText();
  await page.getByRole('button', { name: 'Place test order' }).tap();
  await page.getByRole('heading', { name: 'Test order complete' }).waitFor();
  await fits(page.locator('html'));
  assert.equal(await page.locator('.sum-total strong').innerText(), total);
  const receipt = await page.locator('.status-panel').innerText();
  assert.ok(receipt.includes(p.title) && receipt.includes(options));
  assert.equal(await page.locator('#bag-count').innerText(), '0');
  assert.deepEqual(errors, []);
  console.log(`PASS ${device} (${page.viewportSize().width}px): ${id}, ${options}, ${total}`);
  await context.close();
}

// Catalogue grid and search, the quick view, the full page and back again.
async function browse(device, id) {
  const { context, page, errors } = await open(device);
  const p = products.find(item => item.id === id);
  await page.goto('/');
  await page.locator('#search-open').click();
  await page.locator('#query').fill(p.variants[0].sku);
  const card = page.locator(`#grid a[data-open="${id}"]`).first();
  assert.equal(await card.getAttribute('href'), paths[id]);
  await card.click();
  await page.locator('dialog[open]').waitFor();
  assert.equal(new URL(page.url()).hash, '#' + id);
  assert.equal(await page.locator('#product-title').innerText(), p.title);
  await page.getByRole('link', { name: 'View full product page' }).click();
  await onProductPage(page, p);
  const related = page.locator('.related a.piece-card').first();
  const nextPath = await related.getAttribute('href');
  const next = products.find(item => paths[item.id] === nextPath);
  await related.click();
  await onProductPage(page, next);
  await page.goBack();
  await onProductPage(page, p);
  await page.locator('.crumb a[href^="/brands/"]').click();
  await page.locator(`.piece-grid a[href="${paths[id]}"]`).click();
  await onProductPage(page, p);
  assert.equal((await page.goto('/products/not-a-product')).status(), 404);
  errors.splice(errors.indexOf(`404 ${origin}/products/not-a-product`), 1);
  assert.deepEqual(errors, []);
  console.log(`PASS ${device} browsing: ${id} and ${next.id}`);
  await context.close();
}

try {
  for (const scenario of scenarios) await journey(scenario);
  await browse('Desktop Chrome', 'p409');
  await browse('Pixel 7', 'p59');
} finally {
  await browser.close();
}
