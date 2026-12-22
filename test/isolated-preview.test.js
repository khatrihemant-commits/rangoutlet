const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

// Start the real entry point: disposable port and disk, no inherited payment
// configuration, no cloud account, no requests outside the loopback interface.
test(
  "isolated storefront protects routes and preserves only test orders across restart and restore",
  { timeout: 30000 },
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rang-review-"));
    const password = randomUUID();
    const auth = {
      Authorization:
        "Basic " + Buffer.from("review:" + password).toString("base64"),
    };
    const origin = "http://localhost";
    let child, base;
    async function start(dataRoot) {
      child = spawn(
        process.execPath,
        [path.resolve(__dirname, "../tools/preview.js"), "--isolated-preview"],
        {
          env: {
            PREVIEW_ARENA_ORIGIN: "https://sbx-fixture.arena.site",
            PORT: "0",
            PREVIEW_ORIGIN: origin,
            PREVIEW_PASSWORD: password,
            PREVIEW_DATA_ROOT: dataRoot,
          },
          stdio: ["ignore", "pipe", "inherit"],
        },
      );
      let output = "";
      for await (const chunk of child.stdout) {
        output += chunk;
        const match = /Storefront listening on 127\.0\.0\.1:(\d+)\n/.exec(
          output,
        );
        if (match) {
          base = "http://127.0.0.1:" + match[1];
          return;
        }
      }
      throw Error("Preview exited before listening");
    }
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode !== null)
        return;
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    const get = (route, headers = auth) =>
      fetch(base + route, { headers, redirect: "error" });
    const post = (route, data, requestOrigin = origin) =>
      fetch(base + route, {
        method: "POST",
        headers: {
          ...auth,
          Origin: requestOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
        redirect: "error",
      });
    const original = path.join(root, "original"),
      restored = path.join(root, "restored");
    try {
      await start(original);
      for (const route of [
        "/guides",
        "/assets/catalog.json",
        "/api/shop",
        "/checkout",
        "/robots.txt",
        "/sitemap.xml",
      ]) {
        const r = await get(route, {});
        assert.equal(r.status, 401, route);
        assert.equal(r.headers.get("www-authenticate"), null);
        assert.match(r.headers.get("x-robots-tag"), /noindex/);
      }
      const landing = await fetch(base, {redirect: 'manual'});
      assert.equal(landing.status, 303);
      assert.equal(landing.headers.get('location'), '/review-login');
      assert.match(await (await get('/review-login', {})).text(), /Preview password/);
      const submit = (pwd, origin) => fetch(base + '/review-login', {
        method:'POST', headers:{origin}, body:new URLSearchParams({password:pwd}), redirect:'manual'
      });
      assert.equal((await submit(password, 'https://sbx-other.arena.site')).status, 403);
      const rejected = await submit('incorrect', origin);
      assert.equal(rejected.status, 401);
      assert.equal(rejected.headers.get('www-authenticate'), null);
      const accepted = await submit(password, 'https://sbx-fixture.arena.site');
      assert.equal(accepted.status, 303);
      assert.equal(accepted.headers.get('location'), '/review-session-check');
      const noCookie = await get('/review-session-check', {});
      assert.match(await noCookie.text(), /session cookie did not reach/);
      const form = await (await get('/review-login', {})).text();
      const ticket = /name="ticket" value="([^"]+)"/.exec(form)[1];
      const browse = (pwd) => fetch(base + '/review-login', {method:'POST', headers:{origin:'null'},
        body:new URLSearchParams({password:pwd, ticket, mode:'catalogue'}), redirect:'error'});
      assert.equal((await browse('wrong')).status, 401);
      const catalogue = await browse(password);
      assert.equal(catalogue.status, 200);
      assert.equal(catalogue.headers.get('set-cookie'), null);
      assert.match(await catalogue.text(), /The Collection · RangOutlet/);
      const cookie = accepted.headers.get('set-cookie').split(';')[0];
      assert.equal((await get('/', {cookie})).status, 200);
      assert.deepEqual((await (await get("/api/shop")).json()).providers, {
        demo: true,
        stripe: false,
        paypal: false,
      });
      const guide = await get("/guides/choosing-a-saree");
      assert.equal(guide.status, 200);
      assert.match(guide.headers.get("cache-control"), /no-store/);
      assert.match(guide.headers.get("x-robots-tag"), /noindex/);
      assert.match(await (await get("/robots.txt")).text(), /Disallow: \/\n/);
      const sitemap = await (await get("/sitemap.xml")).text();
      const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
        (m) => new URL(m[1]),
      );
      assert.ok(urls.some((u) => u.pathname === "/guides/fit-and-stitching"));
      assert.ok(urls.every((u) => u.origin === origin));
      for (const route of [
        "/products/nonexistent",
        "/guides/nonexistent",
        "/manifest.json",
        "/isolated-review-orders/orders.sqlite",
      ])
        assert.equal((await get(route)).status, 404, route);

      const target = '/products/golden-silver-zari-clutch';
      const query = '?utm_source=review&variant=unverified%2Bvalue';
      const nested = await fetch(base + '/collections/clutch' + target + query, {headers:auth,redirect:'manual'});
      assert.equal(nested.status, 301);
      assert.equal(nested.headers.get('location'), target + query);
      const doc = await get(target + query);
      assert.equal(doc.status, 200);
      // The published page names the public origin; the review page, a relative URL.
      const { published } = require("../server/product-paths").publication();
      const canonical = (published ? "http://localhost" : "") + "/products/golden-silver-zari-clutch";
      assert.ok((await doc.text()).includes(`<link rel="canonical" href="${canonical}">`));
      assert.equal((await get('/collections/unknown' + target)).status, 404);

      const catalog = await (await get("/assets/catalog.json")).json();
      const product = catalog.find(
        (p) => p.status === "active" && p.variants.length > 1,
      );
      const variant = product.variants[1];
      const input = {
        provider: "demo",
        attempt: randomUUID(),
        total: Math.round(variant.price * 100),
        items: [{ id: product.id, variant: 1, sku: variant.sku, qty: 1 }],
        customer: {
          name: "Preview Fixture",
          email: "fixture@example.invalid",
          address: "1 Example Way",
          city: "Testville",
          state: "NJ",
          zip: "08830",
          country: "US",
        },
      };
      assert.equal(
        (await post("/api/checkout", input, "https://rangoutlet.com")).status,
        403,
      );
      for (const provider of ["stripe", "paypal"])
        assert.equal(
          (await post("/api/checkout", { ...input, provider })).status,
          503,
        );
      const response = await post("/api/checkout", input);
      assert.equal(response.status, 200);
      const { id } = await response.json();
      assert.equal((await (await post("/api/checkout", input)).json()).id, id);
      async function verifyReceipt() {
        const receipt = await (await post("/api/order", { id })).json();
        assert.equal(receipt.status, "test");
        assert.equal(receipt.total, input.total);
        assert.equal(receipt.items[0].variant, 1);
      }
      await verifyReceipt();
      await stop();
      await start(original);
      await verifyReceipt();
      const restoredDir = path.join(restored, "isolated-review-orders");
      fs.mkdirSync(restoredDir, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(
        path.join(original, "isolated-review-orders/orders.sqlite"),
      );
      try {
        db.prepare("VACUUM INTO ?").run(
          path.join(restoredDir, "orders.sqlite"),
        );
      } finally {
        db.close();
      }
      await stop();
      await start(restored);
      await verifyReceipt();
    } finally {
      await stop();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
