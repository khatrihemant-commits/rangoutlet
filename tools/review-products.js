// Private preview allowlist. No product type, SKU, title or prefix-based fallback.
const { clothingHandles } = require('../rangoutlet-historical-clothing-ownership.json');
const catalog = new Map(require('../assets/catalog.json').map(p => [p.id, p]));
const { escape: e } = require('../server/information');
const { photo, shell } = require('../server/discovery');
const pages = new Map();
for (const h of clothingHandles) {
  const p = catalog.get(h.catalogId), path = h.shopifyPath;
  if (!p || path !== '/products/' + h.handle || pages.has(path) || p.title !== h.title || p.status !== h.statusField ||
      !['active','archived'].includes(p.status) || p.variants.length !== h.variants.length ||
      !h.variants.every((v,i) => v.catalogVariantIndex === i && v.sku === p.variants[i].sku &&
        JSON.stringify(v.options) === JSON.stringify(p.variants[i].options))) throw Error('Product identity drift: ' + path);
  const archived = p.status === 'archived';
  const rows = p.variants.map((v,i) => `<li data-variant-index="${i}">${e(v.options.filter(Boolean).join(' / '))} · SKU ${e(v.sku)}</li>`).join('');
  const html = shell(p.title, archived ? 'Archived catalogue piece' : 'Clothing catalogue',
    archived ? 'This piece is archived and is not offered for purchase here.' : 'Historical catalogue details. Current stock is not verified.',
    `<article data-catalog-id="${e(p.id)}">${photo(p)}<p>${e(p.vendor)} · ${e(p.type)}</p><p>${e(p.description)}</p><h2>Recorded variants</h2><ul>${rows}</ul>${archived ? '' : `<p><a href="/#${e(p.id)}">View catalogue details</a></p>`}</article>`);
  pages.set(path, html.replace('</head>', `<link rel="canonical" href="${e(path)}"></head>`));
}
module.exports = path => pages.get(path) ?? null;
