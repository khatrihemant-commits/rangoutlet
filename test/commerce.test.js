const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const { config, priceOrder, database } = require("../server/store");
const { payments } = require("../server/payments");
const Stripe = require("stripe");
const catalog = require("../assets/catalog.json");
const p = catalog.find((p) => p.status === "active" && p.variants.length > 1),
  v = p.variants[1];
const items = [{ id: p.id, variant: 1, sku: v.sku, qty: 2 }],
  customer = {
    name: "Test Customer",
    email: "buyer@example.org",
    address: "1 Test Way",
    city: "Testville",
    state: "NJ",
    zip: "07001",
    country: "US",
  };
const env = {
  PUBLIC_ORIGIN: "https://shop.example.org",
  SHIPPING_CENTS: "500",
  STATE_TAX_BPS: '{"NJ":500}',
  PAYPAL_CLIENT_ID: "test",
  PAYPAL_CLIENT_SECRET: "test",
  PAYPAL_WEBHOOK_ID: "test",
  STRIPE_SECRET_KEY: "sk_test_placeholder",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
};
const cfg = config(env);
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rang-test-"));
  const store = database(dir);
  t.after(() => {
    store.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return store;
}
function order() {
  return priceOrder({ items, customer }, cfg);
}
test("server prices selected variant from catalogue, validates availability, quantities and address", () => {
  const o = priceOrder(
    { items: [{ ...items[0], price: 0 }], customer, total: 1 },
    cfg,
  );
  assert.equal(o.subtotal, 2 * Math.round(v.price * 100));
  assert.equal(o.total, o.subtotal + 500 + Math.round(o.subtotal * 0.05));
  for (const line of [
    { ...items[0], qty: 0 },
    { ...items[0], qty: 0.5 },
    { ...items[0], sku: "not the selected SKU" },
    { ...items[0], id: catalog.find((p) => p.status === "archived").id },
  ])
    assert.throws(() => priceOrder({ items: [line], customer }, cfg));
  assert.throws(() =>
    priceOrder({ items, customer: { ...customer, zip: "bad" } }, cfg),
  );
  assert.throws(() =>
    priceOrder({ items: items.concat(items), customer }, cfg),
  );
  assert.deepEqual(config({}).providers, {
    stripe: false,
    paypal: false,
    demo: false,
  });
  assert.equal(
    config({ ...env, NODE_ENV: "production", DEMO_CHECKOUT: "1" }).providers
      .demo,
    false,
  );
});
test("Stripe hosted checkout sends exact prices and only accepts matching verified payments", async (t) => {
  const store = fixture(t),
    key = randomUUID(),
    o = order(),
    row = store.begin(key, "stripe", o);
  assert.equal(store.begin(key, "stripe", o).id, row.id);
  assert.throws(() => store.begin(key, "paypal", o));
  let session = {
    id: "cs_test",
    url: "https://checkout.stripe.com/test",
    metadata: { order: row.id },
    client_reference_id: row.id,
    currency: "usd",
    amount_total: o.total,
    livemode: true, // mocked live-mode provider acknowledgement
    payment_status: "unpaid",
    status: "open",
    payment_intent: "pi_test",
  };
  const sdk = {
    checkout: {
      sessions: {
        async create(args, opts) {
          assert.equal(
            args.payment_intent_data.shipping.address.line1,
            customer.address,
          );
          assert.equal(
            args.line_items.reduce(
              (sum, i) => sum + i.price_data.unit_amount * i.quantity,
              0,
            ),
            o.total,
          );
          assert.equal(opts.idempotencyKey, row.id);
          return session;
        },
        async retrieve() {
          return session;
        },
      },
    },
    webhooks: new Stripe(env.STRIPE_SECRET_KEY).webhooks,
  };
  const g = payments(env, cfg, store, undefined, sdk);
  assert.equal(await g.start(row), session.url);
  await g.confirm(store.read(row.id));
  assert.equal(store.read(row.id).status, "pending");
  session.status = "complete";
  session.payment_status = "paid";
  session.amount_total++;
  await assert.rejects(g.confirm(store.read(row.id)));
  session.amount_total--;
  const payload = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: session },
    }),
    sig = sdk.webhooks.generateTestHeaderString({
      payload,
      secret: env.STRIPE_WEBHOOK_SECRET,
    });
  await assert.rejects(g.webhook(payload, "bad"));
  await g.webhook(payload, sig);
  await g.webhook(payload, sig);
  assert.equal(store.read(row.id).status, "paid");
  assert.equal(store.read(row.id).payment, "pi_test");
});
test("PayPal creates, approves and captures once, then verifies the captured amount", async (t) => {
  const store = fixture(t),
    o = order(),
    row = store.begin(randomUUID(), "paypal", o);
  let remote,
    captures = 0;
  const request = async (url, opts) => {
    let result = {};
    if (url.endsWith("/token")) result = { access_token: "t", expires_in: 600 };
    else if (url.endsWith("/orders")) {
      const data = JSON.parse(opts.body);
      assert.equal(
        data.purchase_units[0].shipping.address.postal_code,
        customer.zip,
      );
      remote = {
        ...data,
        id: "remote",
        status: "CREATED",
        links: [
          { rel: "payer-action", href: "https://www.sandbox.paypal.com/test" },
        ],
      };
      result = remote;
    } else if (url.endsWith("/capture")) {
      captures++;
      remote.status = "COMPLETED";
      remote.purchase_units[0].payments = {
        captures: [
          {
            id: "capture",
            status: "COMPLETED",
            amount: { currency_code: "USD", value: "0.01" },
          },
        ],
      };
      result = remote;
    } else if (url.endsWith("verify-webhook-signature"))
      result = { verification_status: "SUCCESS" };
    else result = remote;
    return Response.json(result);
  };
  const g = payments(env, cfg, store, request);
  assert.match(await g.start(row), /paypal/);
  await g.confirm(store.read(row.id));
  assert.equal(captures, 0);
  remote.status = "APPROVED";
  await g.confirm(store.read(row.id));
  assert.equal(store.read(row.id).status, "pending");
  remote.purchase_units[0].payments.captures[0].amount.value = (
    o.total / 100
  ).toFixed(2);
  const body = JSON.stringify({
    event_type: "CHECKOUT.ORDER.APPROVED",
    resource: { id: "remote" },
  });
  await g.paypalWebhook(body, {});
  await g.confirm(store.read(row.id));
  assert.equal(captures, 1);
  assert.equal(store.read(row.id).status, "test"); // sandbox payments never enter fulfillment
  assert.equal(store.read(row.id).payment, "capture");
});

test("HTTP checkout fails closed without providers, creates a durable test order, and omits customer data from receipt", async (t) => {
  const http = require("node:http"),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rang-api-"));
  const handler = require("../server/api").api({
    ORDER_DATA_DIR: dir,
    DEMO_CHECKOUT: "1",
  });
  const server = http.createServer((req, res) => handler(req, res, req.url));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (url, data) =>
    fetch(base + url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const total = priceOrder({ items, customer }, config({})).total,
    attempt = randomUUID(),
    data = { provider: "demo", attempt, items, customer, total };
  assert.equal(
    (await post("/api/checkout", { ...data, provider: "paypal" })).status,
    503,
  );
  assert.equal(
    (await post("/api/checkout", { ...data, total: 1 })).status,
    409,
  );
  const result = await (await post("/api/checkout", data)).json();
  assert.equal(result.url, "/receipt?id=" + result.id);
  assert.deepEqual(await (await post("/api/checkout", data)).json(), result);
  const receipt = await (await post("/api/order", { id: result.id })).json();
  assert.equal(receipt.status, "test");
  assert.equal(receipt.total, total);
  assert.ok(!JSON.stringify(receipt).includes(customer.email));
  assert.equal((await post("/api/order", { id: "missing" })).status, 404);
});
