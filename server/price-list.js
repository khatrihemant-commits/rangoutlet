"use strict";
// Everything checkout checks or charges from the catalogue: active product ids,
// variant SKUs and prices. The storefront and the orders service each embed
// their own copy of the catalogue; while the two differ, checkout rejects carts.
async function priceListHash(entries) {
  const rows = [...entries]
    .filter(([, p]) => p.status === "active")
    .map(([id, p]) => [id, p.variants.map((v) => [v.sku, v.price])])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rows)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
module.exports = { priceListHash };
