// Serve the public catalogue only; the supplied spreadsheet and .git are never public.
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const root = path.join(__dirname, "..");
const review = process.argv.includes("--isolated-preview")
  ? require("./review-config")(process.env)
  : null;
const release = process.argv.includes('--release-batch1');
if (release && (review || process.argv.includes('--combined-batch1') || process.env.NODE_ENV !== 'production' ||
    process.env.PUBLIC_ORIGIN !== 'https://rangoutlet.com' || !path.isAbsolute(process.env.ORDER_DATA_DIR || '') ||
    process.env.DEMO_CHECKOUT !== '0')) throw Error('Batch 1 requires separate production-mode origin, private storage and demo off');
const policy = release ? require('../release/batch1/policy') : null;
const reviewCollection = review || release ? require("./review-collections") : null;
// Product pages are public only once approved (or with PRODUCT_PAGES=preview);
// until then only the private review modes render the reservation pages.
const productUrls = require("../server/product-paths");
const published = productUrls.publication().published;
const { productPage, productStatus } = published ? require("../server/products") : {};
const reviewProduct = !published && (review || release) ? require('./review-products') : null;
const productPathsJson = JSON.stringify(productUrls.linkPaths());
const env = review?.env || process.env;
// PRODUCT_PAGES=preview is for local review. A server configured for the live
// store must not turn it into publication; only approval.json does that.
if (productUrls.publication().preview && (release || env.NODE_ENV === 'production' ||
    /(^|\.)rangoutlet\.com$/i.test(env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN).hostname : '')))
  throw Error('PRODUCT_PAGES=preview is for local review; a production server publishes only what release/product-pages/approval.json approves');
const combined = process.argv.includes('--combined-batch1');
if (combined && !review) throw Error('Combined batch requires authenticated isolated preview');
const perfumeTarget = combined ? require('./review-perfume-batch')(env.PUBLIC_ORIGIN, process.env.PREVIEW_ARENA_ORIGIN) : null;
const commerce = require("../server/api").api(env);
const { information, footer, groups } = require("../server/information");
const { discovery } = require("../server/discovery");
const pages = new Map(
  Object.values(groups)
    .flat()
    .map(([route]) => [route, information(route, env)]),
);
for (const file of ["index.html", "shop.html"]) {
  const html = fs.readFileSync(path.join(root, file), "utf8");
  pages.set(
    "/" + file,
    html
      .replace("<!--STORE_FOOTER-->", footer())
      .replace(
        "<!--DISCOVER_LINKS-->",
        require("../server/information").discoverLinks,
      ),
  );
}
const publicOrigin = new URL(env.PUBLIC_ORIGIN || "https://rangoutlet.com")
  .origin;
const sitemapXml = require("../server/sitemap").sitemap(publicOrigin);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
};
const server = http.createServer((req, res) => {
  if (review && !review.allow(req, res)) return;
  if (policy && !policy.acceptHost(req.headers.host)) return res.writeHead(421).end();
  let pathname, url;
  try {
    url = new URL(req.url, "http://preview");
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (release && (!req.url.startsWith('/') || req.url.startsWith('//') || url.pathname !== req.url.split('?',1)[0] || /%2f|%5c/i.test(url.pathname))) return res.writeHead(404).end();
  res.setHeader("Referrer-Policy", "no-referrer");
  if (pathname === "/sitemap.xml" || pathname === "/robots.txt") {
    const xml = pathname === "/sitemap.xml";
    res.writeHead(200, {
      "Content-Type":
        (xml ? "application/xml" : "text/plain") + "; charset=utf-8",
    });
    res.end(
      xml
        ? sitemapXml
        : review
          ? "User-agent: *\nDisallow: /\n"
          : `User-agent: *\nAllow: /\nSitemap: ${publicOrigin}/sitemap.xml\n`,
    );
    return;
  }
  if (pathname.startsWith("/api/")) return commerce(req, res, pathname);
  // Generated, not stored: the catalogue page links each piece to its product page.
  if (pathname === "/assets/product-paths.json") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(productPathsJson);
    return;
  }
  if (["/cart", "/checkout", "/receipt"].includes(pathname))
    pathname = "/shop.html";
  if (pathname === "/favicon.ico") pathname = "/assets/favicon.ico";
  if (pathname === "/") pathname = "/index.html";
  // Match literal historical paths only; a query is not part of product identity.
  const exact = req.url.split('?', 1)[0];
  const perfume = policy?.destination(req.method, req.url) ?? perfumeTarget?.(req.method, req.headers.host, req.url);
  if (perfume) {
    res.writeHead(301, { Location: perfume, 'Cache-Control': 'no-store' }).end();
    return;
  }
  const target = reviewCollection?.redirect(exact) ?? productUrls.redirectFor(exact);
  if (target) {
    res.writeHead(301, { Location: target + req.url.slice(exact.length) }).end();
    return;
  }
  let product = reviewProduct?.(exact);
  if (release && product && url.searchParams.has('variant')) {
    product = product.replace('</h1>', '</h1><p role="note">The requested historical variant cannot be verified. No variant has been selected.</p>');
  }
  if (published) {
    product = productPage(exact, { origin: publicOrigin, variantNote: url.searchParams.has("variant") });
    // Same policy as the Worker: archived pieces stay reachable but unindexed.
    if (product && productStatus(exact) === "archived" && !res.hasHeader("X-Robots-Tag"))
      res.setHeader("X-Robots-Tag", "noindex, follow");
  }
  const page = pages.get(pathname) ?? discovery(pathname, url.searchParams) ??
    product ?? (!url.search && reviewCollection ? reviewCollection(exact) : null);
  if (page) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(page);
    return;
  }
  if (
    pathname.includes("..") ||
    pathname.includes("\\") ||
    pathname.includes("\0") ||
    !/^\/(?:llms\.txt$|(?:index|shop)\.html$|assets\/|images\/)/.test(pathname)
  ) {
    res.writeHead(404).end();
    return;
  }
  let file = path.join(root, pathname);
  if (!fs.existsSync(file) && pathname.startsWith("/images/"))
    file = path.join(root, ".cache/catalog-images", pathname);
  fs.stat(file, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        types[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": stats.size,
    });
    fs.createReadStream(file)
      .on("error", () => res.destroy())
      .pipe(res);
  });
});
const host =
  (release && process.env.BATCH1_LOOPBACK === "1") || (review && new URL(publicOrigin).protocol === "http:")
    ? "127.0.0.1"
    : "0.0.0.0";
server.listen(process.env.PORT || 3000, host, () => {
  console.log(`Storefront listening on ${host}:${server.address().port}`);
});
