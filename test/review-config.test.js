const test = require("node:test");
const assert = require("node:assert/strict");
const settings = require("../tools/review-config");
const { config } = require("../server/store");
const valid = {
  PREVIEW_PASSWORD: "fixture-only-not-for-deployment",
  PREVIEW_ORIGIN: "https://clothing-preview.onrender.com",
  PREVIEW_DATA_ROOT: "/var/data",
};

test("review mode ignores inherited live credentials, DB and merchant settings", () => {
  const { env } = settings({
    ...valid,
    NODE_ENV: "production",
    ORDER_DATA_DIR: "/live",
    PUBLIC_ORIGIN: "https://rangoutlet.com",
    STRIPE_SECRET_KEY: "fixture",
    STRIPE_WEBHOOK_SECRET: "fixture",
    PAYPAL_MODE: "live",
    PAYPAL_CLIENT_ID: "fixture",
    PAYPAL_CLIENT_SECRET: "fixture",
    PAYPAL_WEBHOOK_ID: "fixture",
  });
  assert.equal(env.ORDER_DATA_DIR, "/var/data/isolated-review-orders");
  assert.equal(env.PUBLIC_ORIGIN, valid.PREVIEW_ORIGIN);
  assert.deepEqual(config(env).providers, {
    stripe: false,
    paypal: false,
    demo: true,
  });
});

test("review mode refuses public store origins, missing protection and in-repo storage", () => {
  for (const change of [
    { PREVIEW_PASSWORD: "" },
    { PREVIEW_ORIGIN: "https://rangoutlet.com" },
    { PREVIEW_ORIGIN: "https://www.perfumeregistry.com" },
    { PREVIEW_ORIGIN: "https://a.onrender.com.example.org" },
    { PREVIEW_DATA_ROOT: require("node:path").resolve(__dirname, "../images") },
  ])
    assert.throws(() => settings({ ...valid, ...change }));
});
