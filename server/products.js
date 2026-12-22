"use strict";
// Public product pages, rendered from assets/catalog.json only: no invented facts,
// stock or availability. Active products are indexable and in the sitemap; archived
// products keep their URL (existing links and redirects point there) but are
// noindex, unlisted and cannot be bought.
const catalog = require("../assets/catalog.json");
const { escape: e, brand, footer } = require("./information");
const { brands, card, photoUrl } = require("./discovery");
const { productPath, productId } = require("./product-paths");

const ORIGIN = "https://rangoutlet.com";
const byId = new Map(catalog.map((p) => [p.id, p]));
const brandSlugs = new Map([...brands].map(([slug, b]) => [b.name, slug]));
const titleGroups = new Map();
for (const p of catalog) {
  const key = p.title.toLowerCase();
  titleGroups.set(key, [...(titleGroups.get(key) || []), p]);
}
const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const json = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
const variantName = (v) => v.options.filter(Boolean).join(" / ") || v.sku;

// Some listings share a title. Add the label, or the SKU when the label matches too.
function productName(p) {
  const twins = titleGroups.get(p.title.toLowerCase()).filter((o) => o !== p);
  if (twins.some((o) => o.vendor === p.vendor)) return `${p.title} – SKU ${p.variants[0].sku}`;
  return twins.length && p.vendor !== "rangoutlet.com" ? `${p.title} – ${p.vendor}` : p.title;
}
const pageTitle = (p) => `${productName(p)} · RangOutlet`;

// Many products share one template description, so lead with the unique name.
function metaDescription(p) {
  const by = p.vendor === "rangoutlet.com" ? "from RangOutlet" : `by ${p.vendor}`;
  const text = `${productName(p)}. ${p.type} ${by}. ${p.description}`.replace(/\s+/g, " ").trim();
  return text.length <= 155 ? text : text.slice(0, 154).replace(/\s+\S*$/, "") + "…";
}

function gallery(p) {
  const [first] = p.photos;
  // Zoom and "View larger image" come from product-gallery.js (.zoom-frame).
  const main = `<div class="zoom-frame"><img id="pdImage" src="${e(photoUrl(first))}" data-original="${e(first.src)}" alt="${e(first.alt || p.title)}"></div><button type="button" class="zoom-open">View larger image</button>`;
  // product-gallery.js adds the optional product video inside #pdImageWrap.
  if (p.photos.length === 1) return `<div class="product-gallery" id="pdImageWrap">${main}</div>`;
  const thumbs = p.photos
    .map(
      (x, i) =>
        `<li><a href="${e(photoUrl(x))}" data-photo="${i}" data-original="${e(x.src)}"${i ? "" : ' aria-current="true"'}><img loading="lazy" src="${e(photoUrl(x))}" data-original="${e(x.src)}" alt="Photo ${i + 1} of ${p.photos.length}"></a></li>`,
    )
    .join("");
  return `<div class="product-gallery" id="pdImageWrap">${main}<ul class="product-thumbs" aria-label="Product photos">${thumbs}</ul></div>`;
}

function purchase(p, variantNote) {
  const prices = p.variants.map((v) => v.price);
  const low = Math.min(...prices);
  const from = prices.some((price) => price !== low) ? "From " : "";
  // A historical ?variant= link cannot be matched, so the shopper must choose,
  // even when only one option is recorded.
  const select =
    p.variants.length > 1 || variantNote
      ? `<label class="product-option"><b>Option</b><select class="variant" id="product-variant">${variantNote ? '<option value="" selected disabled>Choose an option</option>' : ""}${p.variants.map((v, i) => `<option value="${i}">${e(variantName(v))}</option>`).join("")}</select></label>`
      : "";
  const data = {
    id: p.id,
    variants: p.variants.map((v) => ({
      sku: v.sku,
      price: money(v.price),
      photo: p.photos.findIndex((x) => x.src === v.image),
    })),
  };
  return `<p class="price" id="product-price">${from}${money(low)}</p>${select}<div class="purchase"><button type="button" class="primary" data-add disabled>Add to cart</button><button type="button" class="secondary" data-buy hidden>Buy now</button><span data-checkout-note hidden>Checkout currently unavailable</span></div><div class="bag-notice" role="status"></div><noscript><p class="bag-notice">Turn on JavaScript to add this piece to your bag.</p></noscript><p class="product-help"><a href="/shipping">Shipping &amp; delivery</a> · <a href="/returns">Returns &amp; refunds</a> · <a href="/contact">Ask about this piece</a></p><script type="application/json" id="product-data">${json(data)}</script>`;
}

function related(p) {
  const others = catalog
    .filter((o) => o !== p && o.vendor === p.vendor && o.status === "active")
    .sort((a, b) => Number(b.type === p.type) - Number(a.type === p.type))
    .slice(0, 4);
  if (!others.length) return "";
  const slug = brandSlugs.get(p.vendor.trim());
  return `<section class="related" aria-labelledby="related-heading"><h2 id="related-heading">More from ${e(p.vendor)}</h2><div class="piece-grid">${others.map((o) => card(o)).join("")}</div><p><a class="text-link" href="/brands/${slug}">All pieces from ${e(p.vendor)} →</a></p></section>`;
}

function productPage(path, { origin = ORIGIN, variantNote = false } = {}) {
  const p = byId.get(productId(path));
  if (!p) return null;
  const archived = p.status === "archived";
  const url = new URL(path, origin).href;
  const slug = brandSlugs.get(p.vendor.trim());
  const crumbs = [
    ["Home", "/"],
    ["Brands", "/brands"],
    [p.vendor, "/brands/" + slug],
    [p.title, path],
  ];
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(([name, to], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: new URL(to, origin).href,
    })),
  };
  const note = variantNote
    ? `<p class="product-note" role="note">The requested historical variant cannot be verified. No variant has been selected.</p>`
    : "";
  const rows = p.variants
    .map((v, i) => `<li data-variant-index="${i}">${e(v.options.filter(Boolean).join(" / "))} · SKU ${e(v.sku)}</li>`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(pageTitle(p))}</title><meta name="description" content="${e(metaDescription(p))}">${archived ? '<meta name="robots" content="noindex, follow">' : ""}<link rel="canonical" href="${e(url)}"><script type="application/ld+json">${json(breadcrumb)}</script><link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png"><link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/info.css"><link rel="stylesheet" href="/assets/discovery.css"><link rel="stylesheet" href="/assets/shop.css"><link rel="stylesheet" href="/assets/product.css"><script defer src="/assets/bag.js"></script><script defer src="/assets/product-gallery.js"></script><script defer src="/assets/product.js"></script></head><body id="page-start"><header><div class="head wrap">${brand}<nav aria-label="Store navigation"><a href="/">Shop the collection</a><a href="/brands">Brands</a></nav><a href="/cart">Bag (<b id="bag-count">0</b>)</a></div></header><main class="wrap product-page"><nav class="crumb" aria-label="Breadcrumb">${crumbs
    .map(([name, to], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${e(name)}</span>` : `<a href="${e(to)}">${e(name)}</a>`))
    .join(" / ")}</nav><article class="product" data-catalog-id="${e(p.id)}">${gallery(p)}<div class="product-copy"><div class="product-type">${e(p.type)}</div><h1>${e(p.title)}</h1>${note}<p class="spec"><a href="/brands/${slug}">${e(p.vendor)}</a></p>${archived ? '<p class="product-note">This piece is archived and is not offered for purchase here.</p>' : purchase(p, variantNote)}<h2>Product details</h2><p class="desc">${e(p.description)}</p><h2>Options and SKU</h2><ul class="variant-list">${rows}</ul></div></article>${related(p)}</main>${footer()}</body></html>`;
}

const productStatus = (path) => byId.get(productId(path))?.status ?? null;

module.exports = { productPage, productStatus, pageTitle, metaDescription };
