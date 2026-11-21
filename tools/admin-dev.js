"use strict";
// Local-only admin server. Production access is through worker/free/admin.mjs in the Cloudflare Worker
// (see docs/admin-video-studio.md). This file emulates the Worker gate so the
// owner can open the exact same admin.html dashboard locally / in preview
// without deploying. It never hard-codes a password: set ADMIN_PASSWORD.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.join(__dirname, "..");
const COOKIE = "__Host-rangoutlet_admin";
const ADMIN_HEADERS = {
  "Cache-Control": "no-store, private",
  "CDN-Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const attempts = new Map();
const videoDir = path.join(root, ".cache/admin-videos");
fs.mkdirSync(videoDir, { recursive: true });
const indexFile = path.join(videoDir, "index.json");
function loadIndex() { try { return JSON.parse(fs.readFileSync(indexFile, "utf8")); } catch { return { videos: {}, queue: [], latest: {}, meta: {}, youtube: {} }; } }
let store = loadIndex();
function saveIndex() { fs.writeFileSync(indexFile, JSON.stringify(store, null, 2)); }
const hmac = (secret, payload) => crypto.createHmac("sha256", secret).update(payload).digest("hex");
function constantTime(a, b) {
  const ha = crypto.createHash("sha256").update(String(a ?? "")).digest();
  const hb = crypto.createHash("sha256").update(String(b ?? "")).digest();
  let m = 0; for (let i = 0; i < ha.length; i++) m |= ha[i] ^ hb[i]; return m === 0;
}
function isSecure(req) { return req.headers["x-forwarded-proto"] === "https" || process.env.COOKIE_SECURE === "1"; }
function sessionCookie(req, password) {
  const payload = `${Date.now() + 4 * 60 * 60 * 1000}.${crypto.randomUUID()}`;
  return `${COOKIE}=${payload}.${hmac(password, payload)}; Path=/; ${isSecure(req) ? "Secure; " : ""}HttpOnly; SameSite=Strict; Max-Age=14400`;
}
function validSession(req, password) {
  if (!password) return false;
  const raw = req.headers.cookie || "";
  const token = raw.split(";").map(s => s.trim()).find(s => s.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) || "";
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const expiry = Number(parts[0]);
  if (!Number.isFinite(expiry) || expiry < Date.now() || expiry > Date.now() + 4 * 60 * 60 * 1000) return false;
  if (!/^[0-9a-f]{64}$/.test(parts[2])) return false;
  return constantTime(hmac(password, `${parts[0]}.${parts[1]}`), parts[2]);
}
function authorized(req, password) {
  const supplied = req.headers["x-admin-password"];
  if (password && supplied && constantTime(supplied, password)) return true;
  if (!["GET", "HEAD"].includes(req.method)) {
    const origin = req.headers.origin;
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const proto = req.headers["x-forwarded-proto"] || "http";
    if (!origin || origin !== `${proto}://${host}`) return false;
  }
  return validSession(req, password);
}
function sendAdmin(res, status, body, type = "text/html; charset=utf-8") {
  res.writeHead(status, { ...ADMIN_HEADERS, "Content-Type": type }); res.end(body);
}
const sendJson = (res, status, data) => sendAdmin(res, status, JSON.stringify(data), "application/json; charset=utf-8");
function loginPage(res, message = "", status = 200) {
  sendAdmin(res, status, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RangOutlet Admin</title><style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:#f5f5f7;color:#1d1d1f;display:grid;place-items:center;min-height:100vh}.card{background:#fff;border:1px solid #e8e8ed;border-radius:14px;box-shadow:0 4px 18px rgba(0,0,0,.05);padding:28px;width:min(360px,90vw)}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #e8e8ed;border-radius:8px;margin:10px 0}button{width:100%;padding:11px;border:0;border-radius:8px;background:#b8935a;color:#fff;font-weight:700}.err{color:#b00020;margin-top:10px}</style></head><body><form class="card" method="POST" action="/admin/login"><h1>RangOutlet Admin</h1><label>Password <input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Unlock Dashboard</button>${message ? `<div class="err">${message}</div>` : ""}</form></body></html>`);
}
function bodyBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let total = 0;
    req.on("data", c => { total += c.length; if (total > limit) { reject(Object.assign(new Error("Body too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
function localOrders() {
  try {
    const file = path.join(process.env.ORDER_DATA_DIR || path.join(root, "order-data"), "orders.sqlite");
    if (!fs.existsSync(file)) return [];
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare("SELECT id,provider,status,created,paid_at,data FROM orders ORDER BY created DESC").all();
    db.close();
    return rows.map(r => {
      let d = {}; try { d = JSON.parse(r.data); } catch {}
      const c = d.customer || {};
      return {
        orderId: r.id, id: r.id, status: r.status === "test" ? "paid" : r.status, date: r.created, orderDate: r.created,
        customerName: c.name || "", customerEmail: c.email || "", email: c.email || "", customerPhone: c.phone || "",
        customer: { name: c.name || "", email: c.email || "", phone: c.phone || "" },
        shippingAddress: { name: c.name || "", line1: c.address || "", line2: c.apartment || "", city: c.city || "", state: c.state || "", postal_code: c.zip || "", country: c.country || "US" },
        items: (d.items || []).map(i => ({ id: i.id, name: i.name, brand: "", size: i.options || "", quantity: i.qty, unitPrice: (i.cents || 0) / 100 })),
        total: (d.total || 0) / 100, shipping: (d.shipping || 0) / 100, discount: 0, provider: r.provider,
      };
    });
  } catch { return []; }
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };
function normalizedProducts() {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, "assets/catalog.json"), "utf8"));
  return catalog.map(p => { const v = p.variants[0] || {}; return { id: p.id, slug: p.id, name: p.title, brand: p.vendor, type: p.type, category: p.type, size: (v.options || []).filter(Boolean).join(" / "), price: v.price || 0, image: p.photos[0]?.local || p.photos[0]?.src || "", status: p.status }; });
}
const sanitizeId = v => String(v || "").replace(/[^a-zA-Z0-9_-]/g, "");

function createAdminServer(env = process.env) {
  const password = env.ADMIN_PASSWORD || "";
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://admin-dev");
      const pathname = decodeURIComponent(url.pathname).replace(/\\/g, "/").replace(/\/{2,}/g, "/");
      if (/^\/_private(?:\/|$)/i.test(pathname) || pathname.includes("..") || pathname.startsWith("/.git") || pathname.startsWith("/node_modules") || pathname.startsWith("/order-data") || pathname === "/admin.html" && false) { /* fallthrough handled below */ }
      if (/^\/_private(?:\/|$)/i.test(pathname) || pathname.startsWith("/.git/") || pathname.startsWith("/node_modules/") || pathname.startsWith("/order-data/") || pathname === "/tools/admin-dev.js" || pathname === "/worker/free/admin.mjs") { res.writeHead(404, ADMIN_HEADERS); return res.end("Not found"); }

      if (pathname === "/admin/login" && req.method === "POST") {
        if (!password) return loginPage(res, "Admin access is not configured. The site owner must set the ADMIN_PASSWORD Worker secret.", 503);
        const proto = req.headers["x-forwarded-proto"] || "http", host = req.headers["x-forwarded-host"] || req.headers.host;
        if (!req.headers.origin || req.headers.origin !== `${proto}://${host}`) return sendJson(res, 403, { error: "Invalid origin" });
        const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown";
        const now = Date.now(); for (const [k, v] of attempts) if (v.reset <= now) attempts.delete(k);
        while (attempts.size > 1000) attempts.delete(attempts.keys().next().value);
        if (attempts.get(ip)?.count >= 5) return sendJson(res, 429, { error: "Too many attempts. Try again later." });
        const buf = await bodyBuffer(req, 4096).catch(e => null); if (!buf) return sendJson(res, 413, { error: "Body too large" });
        const supplied = new URLSearchParams(buf.toString()).get("password") || "";
        if (!constantTime(supplied, password)) { const e = attempts.get(ip); if (!e || e.reset <= now) attempts.set(ip, { count: 1, reset: now + 15 * 60 * 1000 }); else e.count++; return loginPage(res, "Incorrect password.", 401); }
        attempts.delete(ip);
        res.writeHead(303, { ...ADMIN_HEADERS, Location: "/admin.html", "Set-Cookie": sessionCookie(req, password) }); return res.end();
      }
      if (pathname === "/admin/logout" && req.method === "POST") {
        res.writeHead(303, { ...ADMIN_HEADERS, Location: "/admin.html", "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` }); return res.end();
      }
      if (["/admin", "/admin/", "/admin.html"].includes(pathname)) {
        if (!["GET", "HEAD"].includes(req.method)) return sendJson(res, 405, { error: "Method not allowed" });
        if (!password) return loginPage(res, "Admin access is not configured. The site owner must set the ADMIN_PASSWORD Worker secret.", 503);
        if (!validSession(req, password) && !(req.headers["x-admin-password"] && constantTime(req.headers["x-admin-password"], password))) return loginPage(res);
        let html = fs.readFileSync(path.join(root, "admin.html"), "utf8");
        if (!html.includes('id="genVideoBtn"')) return sendAdmin(res, 503, "Admin asset failed verification.", "text/plain");
        html = html.replace(/<script(?=[\s>])[^>]*>/i, m => `${m}\nwindow.__MEDIA_ADMIN_SESSION=true;`);
        return sendAdmin(res, 200, req.method === "HEAD" ? null : html);
      }
      if (pathname.startsWith("/admin/api/")) {
        if (!authorized(req, password)) return sendJson(res, 401, { error: "Unauthorized" });
        if (pathname === "/admin/api/orders") {
          if (req.method === "GET") return sendJson(res, 200, { orders: localOrders() });
          if (req.method === "POST" || req.method === "DELETE") return sendJson(res, 501, { error: "Order updates are handled by the upstream orders service, which is not configured for local preview. See docs/admin-video-studio.md." });
          return sendJson(res, 405, { error: "Method not allowed" });
        }
        if (pathname === "/admin/api/newsletter" && req.method === "GET") return sendJson(res, 200, { subscribers: [], count: 0 });
        if (pathname === "/admin/api/prospect-creators" && req.method === "GET") return sendJson(res, 200, { creators: [] });
        return sendJson(res, 404, { error: "Not found" });
      }
      if (pathname === "/products.json") return sendJson(res, 200, normalizedProducts());
      if (pathname === "/api/video") {
        const id = sanitizeId(url.searchParams.get("id")); if (!id) return sendJson(res, 400, { error: "Missing id" });
        if (["GET", "HEAD"].includes(req.method)) {
          const entry = store.videos[`video:${id}`] || store.videos[`short_blob:${id}`] || store.videos[`short_blob:${store.latest[id]}`];
          if (!entry?.priceFree || !fs.existsSync(path.join(videoDir, entry.file))) { res.writeHead(404, { "Cache-Control": "no-store" }); return res.end(); }
          res.writeHead(200, { "Content-Type": "video/webm", "Cache-Control": "no-store" });
          if (req.method === "HEAD") return res.end();
          return fs.createReadStream(path.join(videoDir, entry.file)).pipe(res);
        }
        if (req.method === "POST") {
          if (!authorized(req, password)) return sendJson(res, 401, { error: "Unauthorized" });
          if (req.headers["x-video-price-free"] !== "true") return sendJson(res, 422, { error: "Price-free attestation required" });
          if (!(req.headers["content-type"] || "").includes("video/webm")) return sendJson(res, 415, { error: "video/webm required" });
          const buf = await bodyBuffer(req, 20 * 1024 * 1024).catch(e => null); if (!buf) return sendJson(res, 413, { error: "Body too large" });
          if (!buf.length) return sendJson(res, 400, { error: "Empty body" });
          const file = `video-${id}.webm`; fs.writeFileSync(path.join(videoDir, file), buf);
          store.videos[`video:${id}`] = { file, priceFree: true }; saveIndex();
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 405, { error: "Method not allowed" });
      }
      if (pathname === "/api/shorts-queue") {
        if (!authorized(req, password)) return sendJson(res, 401, { error: "Unauthorized" });
        if (req.method === "GET") return sendJson(res, 200, { queue: store.queue, queueCount: store.queue.length });
        if (req.method === "DELETE") { const n = store.queue.length; store.queue = []; saveIndex(); return sendJson(res, 200, { success: true, deletedCount: n }); }
        return sendJson(res, 405, { error: "Method not allowed" });
      }
      if (pathname === "/api/enqueue-short" && req.method === "POST") {
        if (!authorized(req, password)) return sendJson(res, 401, { error: "Unauthorized" });
        if (req.headers["x-video-price-free"] !== "true") return sendJson(res, 422, { error: "Price-free attestation required" });
        const id = sanitizeId(url.searchParams.get("id")); if (!id) return sendJson(res, 400, { error: "Missing id" });
        if (!(req.headers["content-type"] || "").includes("video/webm")) return sendJson(res, 415, { error: "video/webm required" });
        const buf = await bodyBuffer(req, 20 * 1024 * 1024).catch(e => null); if (!buf?.length) return sendJson(res, 400, { error: "Empty body" });
        const clipId = `${id}_${crypto.randomUUID()}`; const file = `${clipId}.webm`;
        fs.writeFileSync(path.join(videoDir, file), buf);
        store.videos[`short_blob:${clipId}`] = { file, priceFree: true }; store.latest[id] = clipId;
        store.meta[clipId] = { id: clipId, productId: id, title: url.searchParams.get("title") || "", brand: url.searchParams.get("brand") || "", slug: url.searchParams.get("slug") || id, queuedAt: Date.now() };
        store.queue.push(clipId); saveIndex();
        return sendJson(res, 200, { ok: true, videoId: clipId, productId: id });
      }
      if (pathname === "/api/publish-next-short" && req.method === "POST") {
        if (!authorized(req, password)) return sendJson(res, 401, { error: "Unauthorized" });
        return sendJson(res, 503, { error: "Configure YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN. Queue unchanged." });
      }
      if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Not found" });
      if (pathname.startsWith("/admin")) { res.writeHead(404, ADMIN_HEADERS); return res.end("Not found"); }
      // Public storefront statics (never admin.html at root — it is only served via the gate above)
      let rel = pathname === "/" ? "index.html" : pathname.slice(1);
      if (rel === "admin.html") { res.writeHead(404, ADMIN_HEADERS); return res.end("Not found"); }
      const file = path.join(root, rel);
      if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream" });
      return fs.createReadStream(file).pipe(res);
    } catch (e) { if (!res.headersSent) sendJson(res, 500, { error: "Server error" }); }
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  if (!process.env.ADMIN_PASSWORD) console.warn("ADMIN_PASSWORD is not set — /admin will show the not-configured message. Set ADMIN_PASSWORD to log in.");
  createAdminServer().listen(port, "0.0.0.0", () => console.log(`RangOutlet admin (local) at http://0.0.0.0:${port}/admin`));
}
module.exports = { createAdminServer };
