// Opt-in browser checks for the product photo magnifier and "View larger image".
// Local demo only, with product pages on:
//   PRODUCT_PAGES=preview npm run demo
//   CHROMIUM_EXECUTABLE=/path/to/chromium npm run test:zoom [-- --all]
// BROWSER=firefox or webkit uses Playwright's own build instead (install it with
// `npx playwright-core install --with-deps firefox webkit`); listener counts,
// swipe and pinch need Chromium's debugging protocol and are skipped there.
// --all also visits every product page (direct and from its brand page) and
// every catalogue quick view, then repeats both at 320px for sideways overflow.
// Device emulation, not real devices.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit, devices } from 'playwright-core';

const origin = 'http://localhost:3000';
const json = path => fetch(origin + path, { redirect: 'error' }).then(r => r.json());
const cfg = await json('/api/shop');
assert.deepEqual(cfg.providers, { stripe: false, paypal: false, demo: true }, 'Start the demo with live providers disabled');
const products = await json('/assets/catalog.json');
const paths = await json('/assets/product-paths.json');
assert.ok(paths.p6, 'Start the demo with PRODUCT_PAGES=preview');
const engine = process.env.BROWSER || 'chromium';
const isChromium = engine === 'chromium';
const browser = await { chromium, firefox, webkit }[engine].launch(isChromium ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const results = [];
const check = async (name, fn) => {
  await fn();
  results.push(name);
  console.log('ok -', name);
};

async function open({ isMobile, ...options }, { allow = [] } = {}) {
  // Firefox has no mobile-viewport emulation; it still gets the size and touch.
  const context = await browser.newContext({ baseURL: origin, ...options, ...(isMobile && engine !== 'firefox' && { isMobile }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    // The optional product-video probe answers 4xx when a piece has no video.
    // Firefox also reports a photo whose download a navigation cut off as "corrupt
    // or truncated"; real damage is what the "every catalogue photo decodes" check finds.
    if (engine === 'firefox' && /Image corrupt or truncated/.test(m.text())) return;
    if (m.type() === 'error' && !/\/api\/video/.test(m.location().url) && !allow.some(a => a.test(m.location().url)))
      errors.push(`${m.text()} ${m.location().url}`);
  });
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return { context, page, errors };
}

const ready = (page, frame = '.zoom-frame') => page.waitForFunction(sel => {
  const f = document.querySelector(sel), img = f?.querySelector('img');
  return f?.dataset.zoom === 'on' && img && img.complete;
}, frame);

const state = (page, frame = '.zoom-frame') => page.evaluate(sel => {
  const f = document.querySelector(sel), img = f.querySelector('img'), button = f.parentElement.querySelector(':scope > .zoom-open');
  const m = new DOMMatrix(getComputedStyle(img).transform === 'none' ? undefined : getComputedStyle(img).transform);
  return {
    src: img.getAttribute('src'), inline: img.style.transform, scale: m.a, can: f.classList.contains('can-zoom'),
    button: getComputedStyle(button).visibility, cursor: getComputedStyle(img).cursor,
    natural: img.naturalWidth, shown: Math.min(img.clientWidth, img.clientHeight * img.naturalWidth / img.naturalHeight),
  };
}, frame);
const expectedScale = s => (s.natural / s.shown >= 1.25 ? Math.min(2.5, s.natural / s.shown) : 1);

// Move the mouse to a fraction of the visible picture inside the frame.
async function hover(page, fx, fy, frame = '.zoom-frame') {
  const box = await page.evaluate(sel => {
    const f = document.querySelector(sel), img = f.querySelector('img');
    f.scrollIntoView({ block: 'center' });
    const r = f.getBoundingClientRect();
    const k = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight) || 0;
    const w = img.naturalWidth * k || r.width, h = img.naturalHeight * k || r.height;
    return { x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h };
  }, frame);
  await page.mouse.move(box.x + 1 + fx * (box.w - 2), box.y + 1 + fy * (box.h - 2), { steps: 4 });
}
const settle = page => page.waitForTimeout(300); // past the 0.2s transition
const listeners = async (context, page, frame) => {
  if (!isChromium) return ONCE; // not readable without Chromium's protocol
  const cdp = await context.newCDPSession(page);
  const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(frame)})` });
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
  await cdp.detach();
  return Object.fromEntries(['pointerenter', 'pointermove', 'pointerleave', 'load', 'error']
    .map(type => [type, listeners.filter(l => l.type === type).length]));
};
const ONCE = { pointerenter: 1, pointermove: 1, pointerleave: 1, load: 1, error: 1 };
const layout = page => page.evaluate(() => ({
  boxes: ['.product-gallery', '.product-thumbs', '.product-copy', '.zoom-open'].map(s => JSON.stringify(document.querySelector(s)?.getBoundingClientRect())),
  scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
}));

await check('desktop: hover magnifies inside the frame, follows the pointer, restores, never shifts layout', async () => {
  const { context, page, errors } = await open(DESKTOP);
  await page.goto(paths.p6);
  await ready(page);
  const idle = await state(page);
  assert.equal(idle.inline, '');
  assert.ok(idle.can && idle.button === 'visible' && idle.cursor === 'zoom-in', JSON.stringify(idle));
  await hover(page, 0.5, 0.5);
  await settle(page);
  const before = await layout(page);
  await page.evaluate(() => { window.__shift = 0; });
  for (const [fx, fy] of [[0, 0], [1, 1], [0, 1], [0.5, 0.5]]) {
    await hover(page, fx, fy);
    await settle(page);
    const s = await state(page);
    assert.ok(Math.abs(s.scale - expectedScale(idle)) < 0.01, `scale ${s.scale} expected ${expectedScale(idle)}`);
    // At the corners the magnified picture reaches exactly to the frame's corner.
    const gap = await page.evaluate(([fx, fy]) => {
      const f = document.querySelector('.zoom-frame'), img = f.querySelector('img'), r = f.getBoundingClientRect(), t = img.getBoundingClientRect();
      const k = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight), s = t.width / img.clientWidth;
      const left = t.left + (img.clientWidth - img.naturalWidth * k) / 2 * s, top = t.top + (img.clientHeight - img.naturalHeight * k) / 2 * s;
      const right = left + img.naturalWidth * k * s, bottom = top + img.naturalHeight * k * s;
      return [fx === 0 ? Math.abs(left - r.left) : fx === 1 ? Math.abs(right - r.right) : 0,
              fy === 0 ? Math.abs(top - r.top) : fy === 1 ? Math.abs(bottom - r.bottom) : 0];
    }, [fx, fy]);
    assert.ok(gap[0] <= 4 && gap[1] <= 4, `corner ${fx},${fy}: gap ${gap}`);
  }
  const zoomed = await layout(page);
  assert.deepEqual(zoomed, before);
  await page.locator('.product-copy h1').hover();
  await settle(page);
  const after = await state(page);
  assert.ok(after.inline === '' && after.scale === 1, JSON.stringify(after));
  assert.deepEqual(await layout(page), before);
  assert.equal(await page.evaluate(() => window.__shift), 0, 'layout shift while zooming');
  await hover(page, 0.5, 0.5);
  const scrolled = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(y => scrollY > y, scrolled);
  assert.deepEqual(await listeners(context, page, '.zoom-frame'), ONCE);
  assert.deepEqual(errors, []);
  await context.close();
});

await check('desktop: zoom resets on every image change and is offered only when the photo has the pixels', async () => {
  const { context, page, errors } = await open(DESKTOP);
  await page.goto(paths.p14); // first photo 494px, others 1125px and 318px
  await ready(page);
  let s = await state(page);
  assert.ok(!s.can && s.button === 'hidden' && s.cursor !== 'zoom-in', 'small first photo: ' + JSON.stringify(s));
  await hover(page, 0.5, 0.5);
  await settle(page);
  assert.equal((await state(page)).scale, 1);
  const show = async i => {
    await page.locator(`.product-thumbs [data-photo="${i}"]`).click();
    await page.waitForFunction(i => {
      const a = document.querySelector(`.product-thumbs [data-photo="${i}"]`), img = document.querySelector('#pdImage');
      return img.getAttribute('src') === a.getAttribute('href') && img.complete;
    }, i);
    await page.waitForTimeout(50);
  };
  await show(1); // 1125px
  s = await state(page);
  assert.ok(s.can && s.button === 'visible' && s.inline === '', JSON.stringify(s));
  await hover(page, 0.3, 0.3);
  await settle(page);
  assert.ok((await state(page)).scale > 1.25);
  await page.locator('.product-thumbs [data-photo="2"]').focus(); // keyboard switch while the pointer rests
  await hover(page, 0.3, 0.3);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#pdImage').complete && !document.querySelector('#pdImage').style.transform);
  await show(5); // 318px
  s = await state(page);
  assert.ok(!s.can && s.button === 'hidden', JSON.stringify(s));
  assert.deepEqual(errors, []);
  await context.close();
});

await check('desktop: choosing an option that changes the photo resets the zoom', async () => {
  const { context, page, errors } = await open(DESKTOP);
  // No current product has option-specific photos, so give option 2 its own here.
  await page.route('**' + paths.p409, async route => {
    const response = await route.fetch(), html = await response.text();
    const data = JSON.parse(html.match(/id="product-data">([^<]*)</)[1]);
    data.variants[1].photo = 2;
    await route.fulfill({ response, body: html.replace(/(id="product-data">)[^<]*</, `$1${JSON.stringify(data)}<`) });
  });
  await page.goto(paths.p409);
  await ready(page);
  const first = (await state(page)).src;
  await hover(page, 0.5, 0.5);
  await settle(page);
  assert.ok((await state(page)).scale > 1.25);
  await page.locator('#product-variant').selectOption('1');
  await page.waitForFunction(src => document.querySelector('#pdImage').getAttribute('src') !== src && document.querySelector('#pdImage').complete, first);
  await page.waitForTimeout(50);
  assert.equal((await state(page)).inline, '');
  assert.deepEqual(errors, []);
  await context.close();
});

await check('missing photo: no zoom, no larger view, no script errors', async () => {
  const { context, page, errors } = await open(DESKTOP, { allow: [/images\/|cdn\.shopify\.com/] });
  await page.route(/\/images\/|cdn\.shopify\.com/, route => route.fulfill({ status: 404 }));
  await page.goto(paths.p6);
  await page.waitForFunction(() => document.querySelector('.zoom-frame').dataset.zoom === 'on' && document.querySelector('#pdImage').complete);
  await page.waitForTimeout(300);
  await hover(page, 0.5, 0.5);
  await settle(page);
  const s = await state(page);
  assert.ok(!s.can && s.button === 'hidden' && s.scale === 1, JSON.stringify(s));
  assert.deepEqual(errors, []);
  await context.close();
});

await check('keyboard: "View larger image" opens, closes with Close, Escape or a backdrop click, and returns focus', async () => {
  const { context, page, errors } = await open(DESKTOP);
  await page.goto(paths.p6);
  await ready(page);
  for (let i = 0; i < 40 && !(await page.evaluate(() => document.activeElement.classList.contains('zoom-open'))); i++)
    await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('zoom-open')), 'button not reachable by Tab');
  const dialog = page.locator('dialog.zoom-dialog');
  const focused = () => page.evaluate(() => document.activeElement.className);
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await focused(), 'zoom-close');
  const big = await page.evaluate(() => {
    const img = document.querySelector('.zoom-dialog img'), src = document.querySelector('#pdImage');
    return { same: img.currentSrc === src.currentSrc, shown: img.clientWidth, natural: src.naturalWidth, label: img.closest('dialog').getAttribute('aria-label') };
  });
  assert.ok(big.same && big.shown === big.natural && /^Larger image: /.test(big.label), JSON.stringify(big));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.match(await focused(), /^zoom-open\b/);
  await page.keyboard.press('Space');
  await dialog.waitFor({ state: 'visible' });
  await page.keyboard.press('Enter'); // the focused Close button
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('.zoom-open').click();
  await dialog.waitFor({ state: 'visible' });
  await page.mouse.click(5, 400);
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('dialog.zoom-dialog').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

for (const device of ['Pixel 7', 'iPhone SE']) await check(`touch (${device} emulation): no hover zoom; ${isChromium ? 'swipe scrolls, pinch zooms, ' : ''}larger view works by tap`, async () => {
  const { context, page, errors } = await open(devices[device]);
  await page.goto(paths.p6);
  await ready(page);
  assert.equal(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), false);
  // A finger leaving the screen resets the zoom, so record any that was applied
  // while it was down.
  await page.evaluate(() => {
    const img = document.querySelector('#pdImage');
    window.__zoomed = false;
    new MutationObserver(() => { if (img.style.transform) window.__zoomed = true; })
      .observe(img, { attributes: true, attributeFilter: ['style'] });
  });
  await page.locator('#pdImage').tap();
  await settle(page);
  assert.equal((await state(page)).scale, 1);
  if (isChromium) {
    const cdp = await context.newCDPSession(page);
    const centre = () => page.locator('#pdImage').boundingBox().then(b => ({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }));
    // Real touch events: headless Chromium ignores synthesized touch gestures, even
    // on pages without this script.
    const fingers = (type, points = []) => cdp.send('Input.dispatchTouchEvent',
      { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const top = await page.evaluate(() => scrollY);
    let { x, y } = await centre();
    await fingers('touchStart', [[x, y]]);
    for (let step = 30; step <= 240; step += 30) await fingers('touchMove', [[x, y - step]]);
    await fingers('touchEnd');
    await page.waitForFunction(y => scrollY > y + 100, top);
    assert.equal((await state(page)).scale, 1);
    assert.equal(await page.evaluate(() => window.__zoomed), false, 'the photo was hover-zoomed under a finger');
    await page.locator('#pdImage').scrollIntoViewIfNeeded();
    ({ x, y } = await centre());
    // Two fingers spreading apart over the photo: the browser's pinch zoom.
    await fingers('touchStart', [[x - 30, y], [x + 30, y]]);
    for (let d = 40; d <= 120; d += 10) await fingers('touchMove', [[x - d, y], [x + d, y]]);
    await fingers('touchEnd');
    await page.waitForFunction(() => visualViewport.scale > 1.3);
  }
  const tapped = await open(devices[device]); // a fresh tab, not the pinched one
  await tapped.page.goto(paths.p6);
  await ready(tapped.page);
  const s = await state(tapped.page);
  assert.equal(s.button, 'visible', JSON.stringify(s));
  await tapped.page.locator('.zoom-open').tap();
  const scroller = tapped.page.locator('.zoom-scroll');
  await scroller.waitFor({ state: 'visible' });
  assert.ok(await scroller.evaluate(el => el.scrollWidth > el.clientWidth * 1.5), 'larger view should be bigger than the screen');
  await tapped.page.locator('.zoom-close').tap();
  await scroller.waitFor({ state: 'hidden' });
  assert.deepEqual([...errors, ...tapped.errors], []);
  await context.close();
  await tapped.context.close();
});

await check('reduced motion: zoom applies without animation', async () => {
  const { context, page, errors } = await open({ ...DESKTOP, reducedMotion: 'reduce' });
  await page.goto(paths.p6);
  await ready(page);
  assert.equal(await page.locator('#pdImage').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  await hover(page, 0.5, 0.5);
  assert.ok((await state(page)).scale > 1.25);
  assert.deepEqual(errors, []);
  await context.close();
});

const QUICK = '#detail-body .zoom-frame';
await check('catalogue quick view: same behaviour, one set of listeners per view, Escape and Back close in order', async () => {
  const { context, page, errors } = await open(DESKTOP);
  await page.goto('/#p6');
  await ready(page, QUICK);
  assert.ok((await state(page, QUICK)).can);
  await page.evaluate(() => { window.__shift = 0; }); // after the home page has loaded
  await hover(page, 0.2, 0.8, QUICK);
  await settle(page);
  assert.ok((await state(page, QUICK)).scale > 1.25);
  await page.locator('#detail-body [data-photo="1"]').click();
  await page.waitForTimeout(400);
  assert.equal((await state(page, QUICK)).inline, '');
  await hover(page, 0.5, 0.5, QUICK);
  await settle(page);
  assert.ok((await state(page, QUICK)).scale > 1.25);
  assert.deepEqual(await listeners(context, page, QUICK), ONCE);
  assert.equal(await page.evaluate(() => window.__shift), 0, 'layout shift while hovering and changing photo');
  // Swapping products redraws the whole view (main does too), so shift is not measured across it.
  for (const id of ['p409', 'p1', 'p14', 'p409', 'p6']) {
    await page.evaluate(id => { location.hash = id; }, id);
    await page.waitForFunction(id => document.querySelector('#detail-body h2')?.textContent && location.hash === '#' + id, id);
    await ready(page, QUICK);
    assert.deepEqual(await listeners(context, page, QUICK), ONCE, id);
  }
  await page.evaluate(() => { location.hash = 'p409'; });
  await ready(page, QUICK);
  await page.locator('#detail-body select.variant').selectOption('1'); // redraws the view
  await ready(page, QUICK);
  assert.deepEqual(await listeners(context, page, QUICK), ONCE);
  assert.equal(await page.locator(QUICK + ' img').getAttribute('class'), 'large');

  const viewer = page.locator('dialog.zoom-dialog'), detail = page.locator('#detail');
  await page.locator('#detail-body .zoom-open').click();
  await viewer.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'hidden' });
  assert.ok(await detail.evaluate(d => d.open), 'quick view must stay open');
  assert.match(await page.evaluate(() => document.activeElement.className), /^zoom-open\b/);
  await page.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  await page.goto('/');
  await page.evaluate(() => { location.hash = 'p6'; });
  await ready(page, QUICK);
  await page.locator('#detail-body .zoom-open').click();
  await viewer.waitFor({ state: 'visible' });
  await page.goBack();
  await detail.waitFor({ state: 'hidden' });
  await viewer.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('dialog.zoom-dialog').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

await check('product video tile (stubbed, none is stored locally): sits below the photos and leaves the zoom alone', async () => {
  const { context, page, errors } = await open(DESKTOP);
  await page.route('**/api/video?*', route => route.fulfill({ status: 200, contentType: 'video/webm', body: '' }));
  await page.goto(paths.p14);
  const tile = page.locator('#pdImageWrap > #productVideoSlot .pd-video-tile');
  await tile.waitFor({ state: 'visible' });
  assert.equal(await page.locator('#pdImageWrap > :last-child').getAttribute('id'), 'productVideoSlot');
  await page.locator('.product-thumbs [data-photo="1"]').click();
  await page.waitForFunction(() => document.querySelector('#pdImage').complete);
  await ready(page);
  await hover(page, 0.5, 0.5);
  await settle(page);
  assert.ok((await state(page)).scale > 1.25);
  assert.equal(await page.locator('#pdImage').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

await check('320px wide: product page, quick view and larger view have no sideways page scroll', async () => {
  const { context, page, errors } = await open({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } });
  const fits = async label => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320), label);
  const inside = async (selector, label) => {
    const b = await page.locator(selector).boundingBox();
    assert.ok(b && b.x >= 0 && b.x + b.width <= 320.5, `${label} ${JSON.stringify(b)}`);
  };
  for (const [url, frame, open_] of [[paths.p6, '.zoom-frame', '.zoom-open'], ['/#p6', QUICK, '#detail-body .zoom-open']]) {
    await page.goto(url);
    await ready(page, frame);
    await fits(url);
    await inside(frame, 'frame ' + url);
    await page.locator(open_).scrollIntoViewIfNeeded();
    await inside(open_, 'button ' + url);
    await page.locator(open_).tap();
    await page.locator('dialog.zoom-dialog').waitFor({ state: 'visible' });
    await inside('dialog.zoom-dialog', 'dialog ' + url);
    await inside('.zoom-close', 'close ' + url);
    await fits('open ' + url);
    await page.locator('.zoom-close').tap();
    await page.locator('dialog.zoom-dialog').waitFor({ state: 'hidden' });
  }
  assert.deepEqual(errors, []);
  await context.close();
});

if (process.argv.includes('--all')) {
  const visible = products.filter(p => p.photos.length);
  const moved = Object.fromEntries(products.filter(p => paths[p.id] && products.some(o => o !== p && paths[o.id] === paths[p.id] && o.status === 'active' && p.status === 'archived'))
    .map(p => [p.id, paths[p.id]]));
  const pages = [...new Set(visible.map(p => paths[p.id]))];
  const tally = { pages: 0, zoomOnFirstPhoto: 0, hovered: 0, viaBrandPage: 0, quickViews: 0, quickViewZoom: 0 };
  const grid = async page => {
    await page.goto('about:blank');
    await page.goto('/');
    await page.waitForSelector('#grid .card');
  };
  // Wait for this piece's own redraw, not the frame left from the one before.
  const quickView = async (page, id) => {
    await page.evaluate(id => {
      document.querySelector('#detail-body .zoom-frame')?.setAttribute('data-stale', '');
      location.hash = id;
    }, id);
    try {
      await page.waitForFunction(() => document.querySelector('#detail').open &&
        document.querySelector('#detail-body .zoom-frame:not([data-stale])'));
      await ready(page, QUICK);
    } catch (e) {
      const seen = await page.evaluate(() => ({ hash: location.hash, open: document.querySelector('#detail').open,
        stale: !!document.querySelector('#detail-body .zoom-frame[data-stale]'), zoom: document.querySelector('#detail-body .zoom-frame')?.dataset.zoom,
        complete: document.querySelector('#detail-body .zoom-frame img')?.complete }));
      throw Error(`quick view ${id} did not redraw: ${JSON.stringify(seen)}; ${e.message.split('\n')[0]}`);
    }
  };
  const attached = async (page, frame, label) => {
    await ready(page, frame);
    const s = await state(page, frame);
    assert.equal(s.can, expectedScale(s) > 1, `${label} ${JSON.stringify(s)}`);
    assert.equal(s.button, s.can ? 'visible' : 'hidden', label);
    return s;
  };

  await check(`every product page (${pages.length}), direct visit: zoom attached and offered exactly when the photo allows`, async () => {
    const { context, page, errors } = await open(DESKTOP);
    for (const path of pages) {
      const response = await page.goto(path);
      assert.equal(response.status(), 200, path);
      const s = await attached(page, '.zoom-frame', path);
      tally.pages++;
      if (!s.can) continue;
      tally.zoomOnFirstPhoto++;
      await hover(page, 0.5, 0.5);
      await page.waitForFunction(() => document.querySelector('#pdImage').style.transform.startsWith('scale('));
      tally.hovered++;
      await page.mouse.move(1, 1);
    }
    for (const [id, to] of Object.entries(moved)) {
      await page.goto(paths[id]);
      assert.equal(new URL(page.url()).pathname, to, id);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check('every product page reached from its brand page (internal navigation)', async () => {
    const { context, page, errors } = await open(DESKTOP);
    await page.goto('/brands');
    const brands = await page.locator('a[href^="/brands/"]').evaluateAll(as => [...new Set(as.map(a => a.getAttribute('href')))]);
    const seen = new Set();
    for (const brand of brands) {
      await page.goto(brand);
      const hrefs = await page.locator('a.piece-card').evaluateAll(as => as.map(a => a.getAttribute('href')));
      for (const href of hrefs) {
        if (seen.has(href)) continue;
        seen.add(href);
        await page.locator(`a.piece-card[href="${href}"]`).first().click();
        await page.waitForURL(origin + href);
        await attached(page, '.zoom-frame', href);
        tally.viaBrandPage++;
        await page.goBack();
      }
    }
    assert.equal(seen.size, pages.length, 'every product page is linked from a brand page');
    assert.deepEqual(errors, []);
    await context.close();
  });

  const photos = [...new Set(products.flatMap(p => p.photos.map(x => x.local).filter(Boolean)))];
  await check(`every catalogue photo (${photos.length}) decodes`, async () => {
    const { context, page } = await open(DESKTOP);
    await page.goto('/about');
    const broken = await page.evaluate(async files => {
      const broken = [];
      for (let i = 0; i < files.length; i += 24) await Promise.all(files.slice(i, i + 24).map(file => {
        const img = new Image();
        img.src = '/' + file.split('/').map(encodeURIComponent).join('/');
        return img.decode().then(() => { if (!img.naturalWidth) broken.push(file); }, () => broken.push(file));
      }));
      return broken.sort();
    }, photos);
    assert.deepEqual(broken, [], 'photos this browser cannot show');
    await context.close();
  });

  await check(`every catalogue quick view (${products.length}): zoom attached and offered exactly when the photo allows`, async () => {
    const { context, page, errors } = await open(DESKTOP);
    for (const [i, p] of products.entries()) {
      // WebKit ignores hash changes after about 200 in quick succession.
      if (i % 150 === 0) await grid(page);
      await quickView(page, p.id);
      const s = await attached(page, QUICK, p.id);
      tally.quickViews++;
      if (s.can) tally.quickViewZoom++;
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
  console.log(JSON.stringify(tally));

  await check(`320px wide: every product page (${pages.length}) and quick view (${products.length}) has no sideways scroll`, async () => {
    const { context, page, errors } = await open({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } });
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    const wide = [];
    for (const path of pages) {
      const response = await page.goto(path);
      assert.equal(response.status(), 200, path);
      if (await width() > 320) wide.push(path);
    }
    for (const [i, p] of products.entries()) {
      if (i % 150 === 0) await grid(page);
      await quickView(page, p.id);
      // The thumbnail strip scrolls sideways on purpose.
      const outside = await page.evaluate(() => [...document.querySelectorAll('#detail-body .gallery *')]
        .some(el => el.getBoundingClientRect().right > 320.5 && !el.closest('.thumbs')));
      if (outside || await width() > 320) wide.push(p.id);
    }
    assert.deepEqual(wide, []);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

await browser.close();
console.log(`${results.length} browser checks passed in ${engine} ${browser.version()}.`);
