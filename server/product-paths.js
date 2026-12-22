"use strict";
// One canonical URL per catalogue product: /products/<historical Shopify handle>,
// so product URLs the store published before stay valid. Titles are not unique,
// so handles are never derived from them. A catalogue product without a handle
// here has no page; `npm run check:products` and the Worker build reject that.
//
// The ownership record only reserves these URLs. Nothing is published unless
// release/product-pages/approval.json approves it. PRODUCT_PAGES=preview opens
// them for local review only: hosted or live-mode Worker builds and
// production-configured servers refuse that setting.
const catalog = require("../assets/catalog.json");
const { clothingHandles } = require("../rangoutlet-historical-clothing-ownership.json");
const approval = require("../release/product-pages/approval.json");
const replacements = require("../release/product-pages/replacements.json");

// The same identity test as tools/review-products.js: title, status, and every
// variant's position, SKU and options. Catalogue ids are positional, so a drifted
// record must stop the build rather than point a URL at another piece.
function register(products, handles) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const pathById = new Map();
  const idByPath = new Map();
  for (const h of handles) {
    const p = byId.get(h.catalogId);
    const path = h.shopifyPath;
    if (!p || !/^[a-z0-9-]+$/.test(h.handle) || path !== "/products/" + h.handle ||
        idByPath.has(path) || pathById.has(p.id) || p.title !== h.title || p.status !== h.statusField ||
        !["active", "archived"].includes(p.status) || p.variants.length !== h.variants.length ||
        !h.variants.every((v, i) => v.catalogVariantIndex === i && v.sku === p.variants[i].sku &&
          JSON.stringify(v.options) === JSON.stringify(p.variants[i].options)))
      throw Error("Product identity drift: " + path);
    pathById.set(p.id, path);
    idByPath.set(path, p.id);
  }
  return { pathById, idByPath };
}

// Archived duplicates that hand over to the current listing of the same piece.
// Both listings must still agree on title, SKUs, options and prices. A listed pair
// is only a proposal: it redirects once its row says "apply": true, which needs
// knowledge the catalogue does not hold (same stock item, same condition).
function replacementMap(products, rows) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const offer = (p) => JSON.stringify([p.title.toLowerCase(), p.variants.map((v) => [v.sku, v.options, v.price])]);
  const map = new Map();
  for (const { archived, replacement } of rows) {
    const from = byId.get(archived);
    const to = byId.get(replacement);
    if (!from || !to || map.has(archived) || from.status !== "archived" || to.status !== "active" || offer(from) !== offer(to))
      throw Error(`Product replacement no longer matches: ${archived} → ${replacement}`);
    map.set(archived, replacement);
  }
  return map;
}

const { pathById, idByPath } = register(catalog, clothingHandles);
const replacedBy = replacementMap(catalog, replacements.filter((r) => r.apply === true));

function publication() {
  const preview = process.env.PRODUCT_PAGES === "preview";
  const approved = approval.publish === true;
  if (approved && !(approval.approvedBy && approval.approvedOn))
    throw Error("Product page approval needs approvedBy and approvedOn");
  return { preview, approved, published: approved || preview };
}

// While unpublished, every lookup is empty and callers keep their earlier links.
const open = () => publication().published;
const productPath = (id) => (open() ? pathById.get(id) ?? null : null);
const productId = (path) => (open() ? idByPath.get(path) ?? null : null);
// Where internal links should point: a replaced piece links to its current listing.
const linkPath = (id) => productPath(replacedBy.get(id) ?? id);
const redirectFor = (path) => {
  const to = replacedBy.get(productId(path));
  return to ? productPath(to) : null;
};
const linkPaths = () =>
  open() ? Object.fromEntries([...pathById.keys()].map((id) => [id, linkPath(id)])) : {};
const replacementOf = (id) => replacedBy.get(id) ?? null;

module.exports = {
  publication, productPath, productId, linkPath, linkPaths, redirectFor, replacementOf,
  register, replacementMap,
};
