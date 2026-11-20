// Serve the public catalogue only; the supplied spreadsheet and .git are never public.
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const root = path.join(__dirname, "..");
const commerce = require("../server/api").api(process.env);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
http
  .createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url, "http://preview").pathname,
      );
    } catch {
      res.writeHead(400).end();
      return;
    }
    res.setHeader("Referrer-Policy", "no-referrer");
    if (pathname.startsWith("/api/")) return commerce(req, res, pathname);
    if (["/cart", "/checkout", "/receipt"].includes(pathname))
      pathname = "/shop.html";
    if (pathname === "/") pathname = "/index.html";
    if (
      pathname.includes("..") ||
      pathname.includes("\\") ||
      pathname.includes("\0") ||
      !/^\/((?:index|shop)\.html$|assets\/|images\/)/.test(pathname)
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
  })
  .listen(process.env.PORT || 3000, "0.0.0.0");
