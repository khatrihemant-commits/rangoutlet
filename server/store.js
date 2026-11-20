"use strict";
const { DatabaseSync } = require("node:sqlite");
const { randomUUID, createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const catalog = new Map(
  require("../assets/catalog.json").map((p) => [p.id, p]),
);
const states = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  ),
);
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
function config(env) {
  const shipping = Number(env.SHIPPING_CENTS || 0),
    taxes = JSON.parse(env.STATE_TAX_BPS || "{}");
  if (
    !Number.isSafeInteger(shipping) ||
    shipping < 0 ||
    shipping > 100000 ||
    !taxes ||
    Array.isArray(taxes) ||
    typeof taxes !== "object" ||
    Object.entries(taxes).some(
      ([k, v]) => !states.has(k) || !Number.isInteger(v) || v < 0 || v > 10000,
    )
  )
    throw Error("Invalid shipping/tax configuration");
  const origin = env.PUBLIC_ORIGIN && new URL(env.PUBLIC_ORIGIN).origin;
  if (
    env.NODE_ENV === "production" &&
    (!origin?.startsWith("https://") ||
      env.SHIPPING_CENTS === undefined ||
      !env.STATE_TAX_BPS)
  )
    throw Error(
      "Set HTTPS PUBLIC_ORIGIN, SHIPPING_CENTS and STATE_TAX_BPS in production",
    );
  if (env.PAYPAL_MODE && !["live", "sandbox"].includes(env.PAYPAL_MODE))
    throw Error("Invalid PAYPAL_MODE");
  return {
    shipping,
    taxes,
    origin,
    providers: {
      stripe: !!(origin && env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
      paypal: !!(
        origin &&
        env.PAYPAL_CLIENT_ID &&
        env.PAYPAL_CLIENT_SECRET &&
        env.PAYPAL_WEBHOOK_ID
      ),
      demo: env.NODE_ENV !== "production" && env.DEMO_CHECKOUT === "1",
    },
  };
}
function customer(raw = {}) {
  const text = (key, max, optional = false) => {
    const value = typeof raw?.[key] === "string" ? raw[key].trim() : "";
    if (
      (!optional && !value) ||
      value.length > max ||
      /[\x00-\x1f]/.test(value)
    )
      fail(`Check your ${key}.`);
    return value;
  };
  const c = {
    name: text("name", 100),
    email: text("email", 254),
    phone: text("phone", 30, true),
    address: text("address", 200),
    apartment: text("apartment", 100, true),
    city: text("city", 100),
    state: text("state", 2).toUpperCase(),
    zip: text("zip", 10),
    country: text("country", 2),
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))
    fail("Enter a valid email address.");
  if (
    !states.has(c.state) ||
    c.country !== "US" ||
    !/^\d{5}(-\d{4})?$/.test(c.zip)
  )
    fail("Enter a valid US shipping address.");
  return c;
}
function priceOrder(input, cfg) {
  if (
    !Array.isArray(input.items) ||
    !input.items.length ||
    input.items.length > 50
  )
    fail("Your cart must contain 1–50 different items.");
  const seen = new Set();
  const items = input.items.map((line) => {
    if (!line || typeof line !== "object") fail("Invalid cart item.");
    const { id, variant, qty, sku } = line;
    const p = catalog.get(id),
      v = Number.isInteger(variant) && variant >= 0 && p?.variants[variant];
    if (!v || sku !== v.sku || p.status !== "active" || !(v.price > 0))
      fail("An item is unavailable. Please update your cart.");
    if (
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > 99 ||
      seen.has(`${id}:${variant}`)
    )
      fail("Invalid cart quantity.");
    seen.add(`${id}:${variant}`);
    return {
      id,
      variant,
      sku: v.sku,
      name: p.title,
      options: v.options.filter(Boolean).join(" / "),
      qty,
      cents: Math.round(v.price * 100),
    };
  });
  const c = customer(input.customer),
    subtotal = items.reduce((n, i) => n + i.cents * i.qty, 0),
    tax = Math.round((subtotal * (cfg.taxes[c.state] || 0)) / 10000);
  const total = subtotal + cfg.shipping + tax;
  if (total > 99999999) fail("Cart total exceeds the payment limit.");
  return {
    customer: c,
    items,
    subtotal,
    shipping: cfg.shipping,
    tax,
    total,
    currency: "USD",
  };
}
function database(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, "orders.sqlite"));
  db.exec(
    `PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, attempt TEXT UNIQUE NOT NULL, digest TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', data TEXT NOT NULL, remote TEXT, redirect TEXT, payment TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, paid_at TEXT); CREATE INDEX IF NOT EXISTS orders_remote ON orders(provider,remote);`,
  );
  const read = (id) => db.prepare("SELECT * FROM orders WHERE id=?").get(id);
  return {
    db,
    read,
    begin(attempt, provider, order) {
      if (typeof attempt !== "string" || !/^[-a-f\d]{36}$/i.test(attempt))
        fail("Invalid checkout attempt.");
      const data = JSON.stringify(order),
        digest = createHash("sha256")
          .update(provider + data)
          .digest("hex");
      db.prepare(
        "INSERT OR IGNORE INTO orders(id,attempt,digest,provider,data) VALUES(?,?,?,?,?)",
      ).run(randomUUID(), attempt, digest, provider, data);
      const row = db
        .prepare("SELECT * FROM orders WHERE attempt=?")
        .get(attempt);
      if (row.digest !== digest)
        fail("Checkout changed. Start a new checkout.", 409);
      return row;
    },
    attach(id, remote, url) {
      db.prepare("UPDATE orders SET remote=?, redirect=? WHERE id=?").run(
        remote,
        url,
        id,
      );
    },
    paid(id, payment, live) {
      db.prepare(
        "UPDATE orders SET status=?,payment=?,paid_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",
      ).run(live ? "paid" : "test", payment, id);
    },
    demo(id) {
      db.prepare(
        "UPDATE orders SET status='test',paid_at=CURRENT_TIMESTAMP WHERE id=? AND provider='demo'",
      ).run(id);
    },
  };
}
module.exports = { config, priceOrder, database, states, fail };
