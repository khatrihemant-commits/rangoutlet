import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../worker/orders-api/handle.mjs";

// Minimal in-memory D1 stub for the RangOutlet orders table.
function fakeDb(rows) {
  return {
    rows,
    prepare(sql) {
      const stmt = { sql, args: [] };
      stmt.bind = (...a) => { stmt.args = a; return stmt; };
      stmt.all = async () => ({ results: rows.filter(r => r.environment === stmt.args[0]) });
      stmt.first = async () => rows.find(r => r.id === stmt.args[0] && r.environment === stmt.args[1]) || null;
      stmt.run = async () => {
        if (sql.startsWith("DELETE")) { const i = rows.findIndex(r => r.id === stmt.args[0]); if (i >= 0) rows.splice(i, 1); }
        if (sql.startsWith("UPDATE")) { const r = rows.find(x => x.id === stmt.args[2]); if (r) { r.status = stmt.args[0]; r.data = stmt.args[1]; } }
        return { success: true };
      };
      return stmt;
    },
  };
}
const sample = () => ([{
  id: "ord-1", attempt: "a", digest: "d", environment: "live", provider: "stripe", status: "paid",
  remote: "cs_1", payment: "pi_1", created: "2026-11-20 00:00:00", paid_at: "2026-11-20 00:01:00",
  data: JSON.stringify({ customer: { name: "Rang Customer", email: "rang@example.com", phone: "", address: "1 Rang St", apartment: "", city: "New York", state: "NY", zip: "10001", country: "US" }, items: [{ id: "p1", variant: 0, sku: "SKU1", name: "Maroon Saree", options: "maroon / Free Size", qty: 2, cents: 1800 }], subtotal: 3600, shipping: 0, tax: 0, total: 3600 }),
}]);
const bindings = (db) => ({ RANG_ORDERS: db, RANG_ORDERS_ADMIN_PASSWORD: "rang-secret", RANG_CHECKOUT_MODE: "live" });
const req = (path, opts = {}) => { const { headers, ...rest } = opts; return new Request("https://www.rangoutlet.com" + path, { ...rest, headers: { "X-Admin-Password": "rang-secret", ...(headers || {}) } }); };

test("RangOutlet admin orders: auth required, lists only RangOutlet D1 orders in dollars", async () => {
  const db = fakeDb(sample());
  let r = await handle(new Request("https://www.rangoutlet.com/api/orders"), bindings(db), new Map());
  assert.equal(r.status, 401);
  r = await handle(req("/api/orders", { headers: { "X-Admin-Password": "perfume-secret" } }), bindings(db), new Map());
  assert.equal(r.status, 401);
  r = await handle(req("/api/orders"), bindings(db), new Map());
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.source, "rangoutlet"); assert.equal(d.orders.length, 1);
  assert.equal(d.orders[0].total, 36); assert.equal(d.orders[0].items[0].unitPrice, 18);
  assert.equal(d.orders[0].customerEmail, "rang@example.com");
  assert.equal(d.orders[0].shippingAddress.city, "New York");
});

test("RangOutlet admin orders: status/tracking update and delete write to RangOutlet D1 only", async () => {
  const db = fakeDb(sample());
  let r = await handle(req("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: "ord-1", status: "shipped", trackingNumber: "1Z999", carrier: "UPS" }) }), bindings(db), new Map());
  assert.equal(r.status, 200); assert.equal(db.rows[0].status, "shipped");
  assert.equal(JSON.parse(db.rows[0].data).trackingNumber, "1Z999");
  r = await handle(req("/api/orders?id=ord-1", { method: "DELETE" }), bindings(db), new Map());
  assert.equal(r.status, 200); assert.equal(db.rows.length, 0);
});

test("RangOutlet newsletter + prospectors are RangOutlet-specific (never perfume data)", async () => {
  const db = fakeDb(sample());
  let r = await handle(req("/api/newsletter"), bindings(db), new Map());
  assert.deepEqual(await r.json(), { subscribers: [], count: 0, source: "rangoutlet" });
  r = await handle(req("/api/prospect-creators"), bindings(db), new Map());
  assert.deepEqual(await r.json(), { creators: [], source: "rangoutlet" });
  // Not configured on the service -> explicit 503, never a fallback to another site's data
  r = await handle(req("/api/orders"), { RANG_ORDERS: db }, new Map());
  assert.equal(r.status, 503);
});
