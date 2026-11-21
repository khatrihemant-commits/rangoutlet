"use strict";
const { DatabaseSync } = require("node:sqlite");
const { randomUUID, createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const catalog = new Map(
  require("../assets/catalog.json").map((p) => [p.id, p]),
);
const pricing = require('./order-pricing');
const {config, states, fail} = pricing;
const priceOrder = (input, cfg) => pricing.priceOrder(input, cfg, catalog);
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
    findRemote: (provider, id) => db.prepare("SELECT * FROM orders WHERE provider=? AND remote=?").get(provider,id),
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
