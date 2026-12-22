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
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
const scenarios = [
  { device: 'iPhone SE', guide: 'choosing-a-saree', id: 'p14', detail: /unstitched blouse piece/i },
  { device: 'Pixel 7', guide: 'fit-and-stitching', id: 'p3', detail: /unstitched dress material/i, buy: true },
  { device: 'iPhone SE', id: 'p409', variant: 1 },
];

async function fits(locator) {
  const [visible, actual] = await locator.evaluate(el => [el.clientWidth, el.scrollWidth]);
  assert.ok(actual <= visible + 1, `Horizontal overflow: ${actual}px in ${visible}px`);
}

async function journey({ device, guide, id, detail, buy, variant = 0 }) {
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
  const p = products.find(item => item.id === id);
  const v = p.variants[variant];
  const options = v.options.filter(Boolean).join(' / ');
  if (guide) {
    await page.goto(`/guides/${guide}`);
    await fits(page.locator('html'));
    await page.locator(`.piece-grid a[href="/#${id}"]`).tap();
  } else {
    await page.goto(`/#${id}`);
  }
  await page.locator('dialog[open]').waitFor();
  assert.equal(await page.locator('#product-title').innerText(), p.title);
  if (detail) assert.match(await page.locator('.desc').innerText(), detail);
  for (const [i, photo] of p.photos.entries()) {
    if (i) await page.locator(`[data-photo="${i}"]`).tap();
    await page.waitForFunction(path => {
      const img = document.querySelector('.gallery img.large');
      return img?.complete && img.naturalWidth > 0 && decodeURIComponent(new URL(img.currentSrc).pathname) === '/' + path;
    }, photo.local);
  }
  await fits(page.locator('dialog'));
  await fits(page.locator('html'));
  if (variant) await page.locator('.variant').selectOption(String(variant));
  if (buy) {
    await page.locator('[data-buy]').tap();
  } else {
    await page.locator('[data-add]').tap();
    await page.locator('.bag-notice a').tap();
    await page.locator('.shop-row').waitFor();
    await fits(page.locator('html'));
    assert.equal(await page.locator('.shop-row small').innerText(), options);
    if (variant) {
      await page.locator('.shop-row h3 a').tap();
      assert.equal(await page.locator('.variant').inputValue(), String(variant));
      await page.goBack();
    }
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

try {
  for (const scenario of scenarios) await journey(scenario);
} finally {
  await browser.close();
}
