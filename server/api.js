"use strict";
const path = require("node:path");
const { config, database, priceOrder, states, fail } = require("./store");
const { payments } = require("./payments");
async function body(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 65536) fail("Request too large.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function api(env) {
  const cfg = config(env),
    store = database(
      env.ORDER_DATA_DIR || path.join(__dirname, "../order-data"),
    ),
    gateway = payments(env, cfg, store);
  const handle = async (req, res, pathname) => {
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
    };
    try {
      if (pathname === "/api/shop" && req.method === "GET")
        return send(200, {
          shipping: cfg.shipping,
          taxes: cfg.taxes,
          states: [...states],
          providers: cfg.providers,
        });
      if (req.method !== "POST") return send(405, { error: "Use POST." });
      if (pathname === "/api/webhooks/stripe") {
        await gateway.webhook(await body(req), req.headers["stripe-signature"]);
        return send(200, { received: true });
      }
      if (pathname === "/api/webhooks/paypal") {
        await gateway.paypalWebhook(await body(req), req.headers);
        return send(200, { received: true });
      }
      if (req.headers["content-type"]?.split(";")[0] !== "application/json")
        fail("JSON required.", 415);
      if (
        req.headers["sec-fetch-site"] === "cross-site" ||
        (cfg.origin && req.headers.origin && req.headers.origin !== cfg.origin)
      )
        fail("Invalid origin.", 403);
      let input;
      try {
        input = JSON.parse((await body(req)).toString());
      } catch (e) {
        if (e.status) throw e;
        fail("Invalid JSON.");
      }
      if (!input || typeof input !== "object") fail("Invalid request.");
      if (pathname === "/api/checkout") {
        if (
          !Object.hasOwn(cfg.providers, input.provider) ||
          !cfg.providers[input.provider]
        )
          fail("This payment method is not configured.", 503);
        const order = priceOrder(input, cfg);
        if (input.total !== order.total)
          fail(
            "Prices have changed. Reload checkout to review the total.",
            409,
          );
        const row = store.begin(input.attempt, input.provider, order);
        return send(200, { id: row.id, url: await gateway.start(row) });
      }
      if (pathname === "/api/order") {
        const row = typeof input.id === "string" && store.read(input.id);
        if (!row) fail("Order not found.", 404);
        await gateway.confirm(row);
        const o = JSON.parse(row.data);
        return send(200, {
          id: row.id,
          status: store.read(row.id).status,
          items: o.items,
          total: o.total,
          shipping: o.shipping,
          tax: o.tax,
          subtotal: o.subtotal,
          provider: row.provider,
        });
      }
      fail("Not found.", 404);
    } catch (e) {
      if (!e.status)
        console.error("Checkout operation failed:", e.type || e.name);
      send(e.status || 502, {
        error: e.status
          ? e.message
          : "The payment service is unavailable. Please try again.",
      });
    }
  };
  handle.close = () => store.db.close();
  return handle;
}
module.exports = { api };
