"use strict";
const { groups, escape } = require("./information");
const { brands } = require("./discovery");
const guides = require("./guides");
const catalog = require("../assets/catalog.json");
const { productPath } = require("./product-paths");

// Only public, canonical, indexable documents. Never order receipts, cart state,
// quiz answers, redirects or archived (noindex) products.
function sitemap(origin) {
  const routes = [
    "/",
    ...Object.values(groups)
      .flat()
      .map(([route]) => route),
    "/quiz",
    "/brands",
    ...Array.from(brands.keys(), (slug) => "/brands/" + slug),
    "/guides",
    ...guides.map(({ slug }) => "/guides/" + slug),
    ...catalog
      .filter((p) => p.status === "active")
      .map((p) => productPath(p.id))
      .filter(Boolean),
  ];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...new Set(routes)]
      .map(
        (route) =>
          `  <url><loc>${escape(new URL(route, origin).href)}</loc></url>`,
      )
      .join("\n") +
    "\n</urlset>\n"
  );
}
module.exports = { sitemap };
