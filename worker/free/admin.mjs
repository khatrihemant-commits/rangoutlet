// RangOutlet admin + price-free video module, integrated into worker/free/handler.mjs.
// Secrets are set via `wrangler secret put`; never commit them.
const BRAND = "RangOutlet";
const SITE_URL = "https://www.rangoutlet.com";
const SITE_HASHTAG = "#RangOutlet";
// RangOutlet separation: admin data comes ONLY from RangOutlet's own ORDERS_API
// service binding (orders-api#RangOutletOrders). There is deliberately no public
// URL fallback — the old shared orders hostname served PerfumeRegistry data.
const ADMIN_COOKIE = "__Host-rangoutlet_admin";
const ADMIN_HEADERS = {
  "Cache-Control": "no-store, private",
  "CDN-Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const loginAttempts = new Map();
const shortPublishLocks = new Set();

function adminResponse(body, init = {}) {
  const headers = new Headers(init.headers || {});
  for (const [k, v] of Object.entries(ADMIN_HEADERS)) headers.set(k, v);
  return new Response(body, { ...init, headers });
}
function adminJson(data, status = 200) {
  return adminResponse(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
}
function normalizePath(pathname) {
  let p = pathname || "/";
  for (let i = 0; i < 4; i++) {
    try { const d = decodeURIComponent(p); if (d === p) break; p = d; } catch { break; }
  }
  return ("/" + p.replace(/\\/g, "/")).replace(/\/{2,}/g, "/");
}
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmacHex(secret, payload) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function constantTimeEqual(a, b) {
  const [ha, hb] = await Promise.all([sha256Hex(String(a ?? "")), sha256Hex(String(b ?? ""))]);
  let mismatch = 0;
  for (let i = 0; i < ha.length; i++) mismatch |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return mismatch === 0;
}
async function createSessionCookie(env) {
  const payload = `${Date.now() + 4 * 60 * 60 * 1000}.${crypto.randomUUID()}`;
  const sig = await hmacHex(env.ADMIN_PASSWORD, payload);
  return `${ADMIN_COOKIE}=${payload}.${sig}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=14400`;
}
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) { const [k, ...v] = part.trim().split("="); if (k === name) return v.join("="); }
  return "";
}
async function validSession(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const token = cookieValue(request, ADMIN_COOKIE);
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const expiry = Number(parts[0]);
  if (!Number.isFinite(expiry) || expiry < Date.now() || expiry > Date.now() + 4 * 60 * 60 * 1000) return false;
  if (!/^[0-9a-f]{64}$/.test(parts[2])) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = await hmacHex(env.ADMIN_PASSWORD, payload);
  let mismatch = 0;
  for (let i = 0; i < 64; i++) mismatch |= expected.charCodeAt(i) ^ parts[2].charCodeAt(i);
  return mismatch === 0;
}
async function authorizedAdmin(request, env) {
  if (env.ADMIN_PASSWORD) {
    const supplied = request.headers.get("X-Admin-Password");
    if (supplied && (await constantTimeEqual(supplied, env.ADMIN_PASSWORD))) return true;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    const origin = request.headers.get("Origin");
    if (!origin || origin !== new URL(request.url).origin) return false;
  }
  return validSession(request, env);
}
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}
async function readStreamLimited(request, maxBytes) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = []; let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { try { await reader.cancel(); } catch {} throw Object.assign(new Error("Body too large"), { status: 413 }); }
    chunks.push(value);
  }
  const out = new Uint8Array(total); let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}
function loginPage(message = "", status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RangOutlet Admin</title><style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:#f5f5f7;color:#1d1d1f;display:grid;place-items:center;min-height:100vh}.card{background:#fff;border:1px solid #e8e8ed;border-radius:14px;box-shadow:0 4px 18px rgba(0,0,0,.05);padding:28px;width:min(360px,90vw)}h1{font-size:20px}label{display:block;margin:14px 0 6px;color:#6e6e73}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #e8e8ed;border-radius:8px}button{margin-top:16px;width:100%;padding:11px;border:0;border-radius:8px;background:#b8935a;color:#fff;font-weight:700;cursor:pointer}.err{color:#b00020;margin-top:10px}</style></head><body><form class="card" method="POST" action="/admin/login"><h1>RangOutlet Admin</h1><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required><button type="submit">Unlock Dashboard</button>${message ? `<div class="err">${message}</div>` : ""}</form></body></html>`;
  return adminResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
function throttleCheck(ip) {
  const now = Date.now();
  for (const [k, v] of loginAttempts) if (v.reset <= now) loginAttempts.delete(k);
  while (loginAttempts.size > 1000) loginAttempts.delete(loginAttempts.keys().next().value);
  const entry = loginAttempts.get(ip);
  return entry && entry.reset > now && entry.count >= 5;
}
function throttleHit(ip) {
  const now = Date.now(); const entry = loginAttempts.get(ip);
  if (!entry || entry.reset <= now) loginAttempts.set(ip, { count: 1, reset: now + 15 * 60 * 1000 });
  else entry.count++;
}
async function handleLogin(request, env) {
  if (!env.ADMIN_PASSWORD) return loginPage("Admin access is not configured. The site owner must set the ADMIN_PASSWORD Worker secret.", 503);
  if (!sameOrigin(request)) return adminJson({ error: "Invalid origin" }, 403);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (throttleCheck(ip)) return adminJson({ error: "Too many attempts. Try again later." }, 429);
  let bytes;
  try { bytes = await readStreamLimited(request, 4096); } catch (e) { return adminJson({ error: e.message }, e.status || 413); }
  const password = new URLSearchParams(new TextDecoder().decode(bytes)).get("password") || "";
  if (!(await constantTimeEqual(password, env.ADMIN_PASSWORD))) { throttleHit(ip); return loginPage("Incorrect password.", 401); }
  loginAttempts.delete(ip);
  const headers = new Headers(ADMIN_HEADERS); headers.set("Location", "/admin.html"); headers.set("Set-Cookie", await createSessionCookie(env));
  return new Response(null, { status: 303, headers });
}
async function handleLogout(request, env) {
  if (!sameOrigin(request)) return adminJson({ error: "Invalid origin" }, 403);
  const headers = new Headers(ADMIN_HEADERS); headers.set("Location", "/admin.html");
  headers.set("Set-Cookie", `${ADMIN_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`);
  return new Response(null, { status: 303, headers });
}
async function serveAdminPage(request, env) {
  if (!env.ADMIN_PASSWORD) return loginPage("Admin access is not configured. The site owner must set the ADMIN_PASSWORD Worker secret.", 503);
  if (!(await validSession(request, env))) {
    const supplied = request.headers.get("X-Admin-Password");
    if (!(supplied && (await constantTimeEqual(supplied, env.ADMIN_PASSWORD)))) return loginPage("", 200);
  }
  if (!env.ASSETS) return adminResponse("Admin asset unavailable.", { status: 503, headers: { "Content-Type": "text/plain" } });
  const assetUrl = new URL("/_private/admin.html", request.url);
  const res = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
  if (!res.ok) return adminResponse("Admin asset unavailable.", { status: 503 });
  const html = await res.text();
  if (!html.includes('id="genVideoBtn"')) return adminResponse("Admin asset failed verification.", { status: 503 });
  const injected = html.replace(/<script(?=[\s>])[^>]*>/i, (m) => `${m}\nwindow.__MEDIA_ADMIN_SESSION=true;`);
  if (injected === html) return adminResponse("Admin asset failed verification.", { status: 503 });
  return adminResponse(request.method === "HEAD" ? null : injected, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// --- RangOutlet orders, read from RangOutlet's own D1 (RANG_ORDERS_DB) ------
// Bound by the deploy workflow to the SAME database the RangOutletOrders
// entrypoint writes (discovered from the orders-api service settings).
// This is RangOutlet data only; no other store's database is ever bound here.
function rangOrderRow(row) {
  let d = {}; try { d = JSON.parse(row.data); } catch {}
  const c = d.customer || {};
  return {
    orderId: row.id, id: row.id, status: row.status, provider: row.provider,
    paypalUnverified: !!d.paypalUnverified,
    date: row.created, orderDate: row.created, paidAt: row.paid_at || "",
    customerName: c.name || "", customerEmail: c.email || "", email: c.email || "", customerPhone: c.phone || "",
    customer: { name: c.name || "", email: c.email || "", phone: c.phone || "" },
    shippingAddress: { name: c.name || "", line1: c.address || "", line2: c.apartment || "", city: c.city || "", state: c.state || "", postal_code: c.zip || "", country: c.country || "US" },
    items: (d.items || []).map((i) => ({ id: i.id, sku: i.sku, name: i.name, size: i.options || "", quantity: i.qty, unitPrice: (i.cents || 0) / 100 })),
    itemsTotal: (d.subtotal || 0) / 100, subtotal: (d.subtotal || 0) / 100,
    shipping: (d.shipping || 0) / 100, tax: (d.tax || 0) / 100, discount: 0, total: (d.total || 0) / 100,
    trackingNumber: d.trackingNumber || "", tracking: d.trackingNumber || "", carrier: d.carrier || "", shippedAt: d.shippedAt || "",
    paypalOrderId: row.provider === "paypal" ? (row.remote || "") : "", paypalTransactionId: row.provider === "paypal" ? (row.payment || "") : "",
  };
}
async function handleRangOrdersDb(request, env, url, body) {
  const db = env.RANG_ORDERS_DB;
  try {
    if (request.method === "GET") {
      const { results } = await db.prepare("SELECT id,provider,status,remote,payment,created,paid_at,data FROM orders WHERE environment=? ORDER BY created DESC LIMIT 500").bind("live").all();
      return adminJson({ orders: (results || []).map(rangOrderRow), source: "rangoutlet" });
    }
    if (request.method === "DELETE") {
      await db.prepare("DELETE FROM orders WHERE id=? AND environment=?").bind(url.searchParams.get("id"), "live").run();
      return adminJson({ ok: true, source: "rangoutlet" });
    }
    const parsed = JSON.parse(new TextDecoder().decode(body));
    const id = parsed.orderId || parsed.id;
    if (!id) return adminJson({ error: "Missing order id" }, 400);
    const row = await db.prepare("SELECT * FROM orders WHERE id=? AND environment=?").bind(id, "live").first();
    if (!row) return adminJson({ error: "Order not found" }, 404);
    let d = {}; try { d = JSON.parse(row.data); } catch {}
    for (const key of ["trackingNumber", "tracking", "carrier", "shippingCarrier", "shippedAt"]) if (parsed[key] !== undefined) d[key] = parsed[key];
    if (parsed.tracking && !parsed.trackingNumber) d.trackingNumber = parsed.tracking;
    const status = ["pending", "review", "paid", "shipped", "completed", "refunded", "cancelled", "test"].includes(String(parsed.status || "").toLowerCase()) ? String(parsed.status).toLowerCase() : row.status;
    if (parsed.paypalVerified === true && d.paypalUnverified) { d.paypalUnverified = false; d.paypalVerifiedAt = new Date().toISOString(); }
    await db.prepare("UPDATE orders SET status=?, data=? WHERE id=? AND environment=?").bind(status, JSON.stringify(d), id, "live").run();
    return adminJson({ ok: true, source: "rangoutlet" });
  } catch { return adminJson({ error: "RangOutlet orders database unavailable." }, 502); }
}
const BRIDGE = { "/admin/api/pay-test/list": { upstream: "/api/pay-test/list", methods: ["GET"] }, "/admin/api/pay-test/order": { upstream: "/api/pay-test/order", methods: ["POST"] }, "/admin/api/pay-test/session": { upstream: "/api/pay-test/session", methods: ["POST"] }, "/admin/api/pay-test/refund": { upstream: "/api/pay-test/refund", methods: ["POST"] }, "/admin/api/orders": { upstream: "/api/orders", methods: ["GET", "POST", "DELETE"] }, "/admin/api/newsletter": { upstream: "/api/newsletter", methods: ["GET"] }, "/admin/api/prospect-creators": { upstream: "/api/prospect-creators", methods: ["GET"] } };
async function handleBridge(request, env, route, url) {
  if (!(await authorizedAdmin(request, env))) return adminJson({ error: "Unauthorized" }, 401);
  if (!route.methods.includes(request.method)) return adminJson({ error: "Method not allowed" }, 405);
  let body;
  if (request.method === "DELETE" && !url.searchParams.get("id")) return adminJson({ error: "Missing id" }, 400);
  if (request.method === "POST") {
    if (!(request.headers.get("Content-Type") || "").includes("application/json")) return adminJson({ error: "JSON required" }, 415);
    try { body = await readStreamLimited(request, 1024 * 1024); } catch (e) { return adminJson({ error: e.message }, e.status || 413); }
    try { const parsed = JSON.parse(new TextDecoder().decode(body)); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad"); } catch { return adminJson({ error: "Invalid JSON object" }, 400); }
  }
  // Newsletter + prospector have no RangOutlet store yet: answer locally with
  // RangOutlet-specific empty results. Another store's lists are never fetched.
  if (route.upstream === "/api/newsletter") return adminJson({ subscribers: [], count: 0, source: "rangoutlet" });
  if (route.upstream === "/api/prospect-creators") return adminJson({ creators: [], source: "rangoutlet" });
  // Preferred path: read RangOutlet orders straight from RangOutlet's own D1.
  if (route.upstream === "/api/orders" && env.RANG_ORDERS_DB && env.RANG_DIRECT_D1 === "1") return handleRangOrdersDb(request, env, url, body);
  // Upstream is RangOutlet's named entrypoint, addressed on a RangOutlet origin
  // (the entrypoint derives its live/test mode from the origin hostname).
  const upstream = new URL("https://www.rangoutlet.com" + route.upstream);
  if (url.searchParams.get("id")) upstream.searchParams.set("id", url.searchParams.get("id"));
  const headers = { "X-Admin-Password": env.ORDERS_ADMIN_PASSWORD || env.ADMIN_PASSWORD || "", Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  const init = { method: request.method, headers, redirect: "manual" };
  if (body) init.body = body;
  let up;
  if (!env.ORDERS_API) return adminJson({ error: "RangOutlet orders service is not configured (ORDERS_API binding missing). No fallback is configured." }, 502);
  try {
    up = await env.ORDERS_API.fetch(new Request(upstream, init));
  }
  catch { return adminJson({ error: "RangOutlet orders service unavailable." }, 502); }
  if (up.status >= 300 && up.status < 400) return adminJson({ error: "Orders service returned an unexpected redirect." }, 502);
  if (up.status === 401 || up.status === 403) return adminJson({ error: "Orders service rejected server credentials. Check the ORDERS_ADMIN_PASSWORD Worker secret." }, 502);
  if (up.status === 204) return adminResponse(null, { status: 204 });
  if (!(up.headers.get("Content-Type") || "").includes("application/json")) return adminJson({ error: "Orders service returned an unexpected response." }, 502);
  const text = await up.text();
  // Separation guard: only RangOutlet-marked payloads may reach the dashboard.
  // Anything else (older entrypoint, wrong service, another store's data) is
  // rejected here instead of being displayed.
  if (up.ok) {
    let parsed = null; try { parsed = JSON.parse(text); } catch {}
    if (!parsed || parsed.source !== "rangoutlet") return adminJson({ error: "RangOutlet orders entrypoint needs the RangOutlet admin update (no RangOutlet-marked data returned). Showing nothing rather than another store's data." }, 502);
  }
  return adminResponse(text, { status: up.status, headers: { "Content-Type": "application/json; charset=utf-8" } });
}
function sanitizeId(v) { return String(v || "").replace(/[^a-zA-Z0-9_-]/g, ""); }
async function getQueue(env) { try { const q = JSON.parse((await env.VIDEOS.get("short_queue")) || "[]"); return Array.isArray(q) ? q : []; } catch { return []; } }
async function handleVideo(request, env, url) {
  const id = sanitizeId(url.searchParams.get("id"));
  if (!id) return adminJson({ error: "Missing id" }, 400);
  if (request.method === "GET" || request.method === "HEAD") {
    if (!env.VIDEOS) return adminResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    const candidates = [`video:${id}`, `short_blob:${id}`];
    for (const key of candidates) {
      const obj = await env.VIDEOS.getWithMetadata(key, { type: "arrayBuffer" });
      if (obj.value && obj.metadata?.priceFree === true) return new Response(request.method === "HEAD" ? null : obj.value, { status: 200, headers: { "Content-Type": "video/webm", "Cache-Control": "no-store" } });
    }
    const latest = await env.VIDEOS.get(`short_latest:${id}`);
    if (latest) { const obj = await env.VIDEOS.getWithMetadata(`short_blob:${latest}`, { type: "arrayBuffer" }); if (obj.value && obj.metadata?.priceFree === true) return new Response(request.method === "HEAD" ? null : obj.value, { status: 200, headers: { "Content-Type": "video/webm", "Cache-Control": "no-store" } }); }
    return adminResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (request.method === "POST") {
    if (!(await authorizedAdmin(request, env))) return adminJson({ error: "Unauthorized" }, 401);
    if (request.headers.get("X-Video-Price-Free") !== "true") return adminJson({ error: "Price-free attestation required" }, 422);
    if (!(request.headers.get("Content-Type") || "").includes("video/webm")) return adminJson({ error: "video/webm required" }, 415);
    let body; try { body = await readStreamLimited(request, 20 * 1024 * 1024); } catch (e) { return adminJson({ error: e.message }, e.status || 413); }
    if (!body.byteLength) return adminJson({ error: "Empty body" }, 400);
    await env.VIDEOS.put(`video:${id}`, body, { metadata: { priceFree: true } });
    return adminJson({ ok: true });
  }
  return adminJson({ error: "Method not allowed" }, 405);
}
async function handleEnqueue(request, env, url) {
  if (!(await authorizedAdmin(request, env))) return adminJson({ error: "Unauthorized" }, 401);
  if (request.headers.get("X-Video-Price-Free") !== "true") return adminJson({ error: "Price-free attestation required" }, 422);
  const id = sanitizeId(url.searchParams.get("id")); if (!id) return adminJson({ error: "Missing id" }, 400);
  if (!(request.headers.get("Content-Type") || "").includes("video/webm")) return adminJson({ error: "video/webm required" }, 415);
  let body; try { body = await readStreamLimited(request, 20 * 1024 * 1024); } catch (e) { return adminJson({ error: e.message }, e.status || 413); }
  if (!body.byteLength) return adminJson({ error: "Empty body" }, 400);
  const clipId = `${id}_${crypto.randomUUID()}`;
  await env.VIDEOS.put(`short_blob:${clipId}`, body, { metadata: { priceFree: true } });
  await env.VIDEOS.put(`short_latest:${id}`, clipId);
  await env.VIDEOS.put(`short_meta:${clipId}`, JSON.stringify({ id: clipId, productId: id, title: url.searchParams.get("title") || "", brand: url.searchParams.get("brand") || "", slug: url.searchParams.get("slug") || id, size: url.searchParams.get("size") || "", type: url.searchParams.get("type") || "", gender: url.searchParams.get("gender") || "", queuedAt: Date.now() }));
  const queue = await getQueue(env); queue.push(clipId); await env.VIDEOS.put("short_queue", JSON.stringify(queue));
  return adminJson({ ok: true, videoId: clipId, productId: id });
}
function cleanText(v) { return String(v || "").replace(/#?rangoutlet/gi, BRAND).replace(/[<>]/g, "").trim(); }
// Link the piece's own product page once it is published; otherwise the catalogue.
async function shopLink(env, productId, fallback) {
  try {
    const res = await env.ASSETS?.fetch(new Request(`${SITE_URL}/assets/product-paths.json`));
    const paths = res?.ok ? await res.json() : {};
    if (Object.hasOwn(paths, productId)) return `https://rangoutlet.com${paths[productId]}`;
  } catch {}
  return `${SITE_URL}/#${encodeURIComponent(fallback)}`;
}
async function publishYouTubeShort(env, id, clip, meta = {}) {
  if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET || !env.YOUTUBE_REFRESH_TOKEN) return { status: 503, error: "Configure YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN. Queue unchanged." };
  const privacy = env.YOUTUBE_PRIVACY_STATUS || "private";
  if (!["private", "unlisted", "public"].includes(privacy)) return { status: 503, error: "Invalid YOUTUBE_PRIVACY_STATUS. Queue unchanged." };
  const tokenRes = env.YOUTUBE_SERVICE ? await env.YOUTUBE_SERVICE.fetch(new Request("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, refresh_token: env.YOUTUBE_REFRESH_TOKEN, grant_type: "refresh_token" }) })) : await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: env.YOUTUBE_CLIENT_ID, client_secret: env.YOUTUBE_CLIENT_SECRET, refresh_token: env.YOUTUBE_REFRESH_TOKEN, grant_type: "refresh_token" }) });
  let tokenData = {}; try { tokenData = await tokenRes.json(); } catch {}
  if (!tokenRes.ok || !tokenData.access_token) return { status: 502, error: "YouTube authorization failed. Queue unchanged." };
  const brand = cleanText(meta.brand);
  const brandTag = brand.replace(/[^A-Za-z0-9]/g, "");
  const tags = [BRAND, "Shorts", "Fashion", ...(brandTag ? [brandTag] : [])];
  const title = [...cleanText(meta.title || `Authentic ${BRAND} Collection`)].slice(0, 100).join("") || `Authentic ${BRAND} Collection`;
  const description = `Discover authentic ${brand ? brand + " " : ""}pieces at ${BRAND}.\nShop: ${await shopLink(env, meta.productId || meta.slug || id, meta.slug || meta.productId || id)}\n\n${tags.map((t) => "#" + t.replace(/\s+/g, "")).join(" ")} ${SITE_HASHTAG}`;
  const metadata = { snippet: { title, description, tags, categoryId: "26" }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false } };
  const boundary = `rangoutlet-${crypto.randomUUID()}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: video/webm\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const clipBytes = clip instanceof Uint8Array ? clip : new Uint8Array(clip);
  const body = new Uint8Array(new TextEncoder().encode(head).byteLength + clipBytes.byteLength + new TextEncoder().encode(tail).byteLength);
  body.set(new TextEncoder().encode(head), 0); body.set(clipBytes, new TextEncoder().encode(head).byteLength); body.set(new TextEncoder().encode(tail), new TextEncoder().encode(head).byteLength + clipBytes.byteLength);
  await env.VIDEOS.put(`short_upload_state:${id}`, JSON.stringify({ status: "uploading", startedAt: Date.now() }));
  let up;
  try { const req = new Request("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status", { method: "POST", headers: { Authorization: `Bearer ${tokenData.access_token}`, "Content-Type": `multipart/related; boundary=${boundary}` }, body }); up = env.YOUTUBE_SERVICE ? await env.YOUTUBE_SERVICE.fetch(req) : await fetch(req); }
  catch { return { status: 502, error: "YouTube upload outcome is uncertain. Check YouTube before retrying; queue retained and upload marker kept." }; }
  if (up.status >= 400 && up.status < 500) { await env.VIDEOS.delete(`short_upload_state:${id}`); return { status: 502, error: `YouTube upload rejected (${up.status}). Queue unchanged.` }; }
  if (!up.ok) return { status: 502, error: "YouTube upload outcome is uncertain. Check YouTube before retrying; queue retained and upload marker kept." };
  let data = {}; try { data = await up.json(); } catch { return { status: 502, error: "YouTube upload outcome is uncertain. Check YouTube before retrying; queue retained and upload marker kept." }; }
  if (!/^[A-Za-z0-9_-]+$/.test(data.id || "")) return { status: 502, error: "YouTube upload outcome is uncertain. Check YouTube before retrying; queue retained and upload marker kept." };
  const receipt = { youtubeVideoId: data.id, youtubeUrl: "https://www.youtube.com/watch?v=" + data.id, title, privacyStatus: privacy, uploadedAt: Date.now() };
  await env.VIDEOS.put(`short_youtube:${id}`, JSON.stringify(receipt));
  await env.VIDEOS.delete(`short_upload_state:${id}`);
  return { status: 200, receipt };
}
async function publishNextShort(env) {
  if (!env.VIDEOS) return { status: 503, body: { ok: false, error: "VIDEOS KV not configured. Queue unchanged." } };
  const queue = await getQueue(env);
  for (const id of queue) {
    if (shortPublishLocks.has(id)) return { status: 409, body: { ok: false, error: "Publish in progress. Do not run overlapping schedulers." } };
    const obj = await env.VIDEOS.getWithMetadata(`short_blob:${id}`, { type: "arrayBuffer" });
    if (!obj.value || obj.metadata?.priceFree !== true) continue;
    shortPublishLocks.add(id);
    try {
      const existing = await env.VIDEOS.get(`short_youtube:${id}`);
      if (existing) { const receipt = JSON.parse(existing); await env.VIDEOS.put("short_queue", JSON.stringify((await getQueue(env)).filter((x) => x !== id))); return { status: 200, body: { ok: true, videoId: id, ...receipt } }; }
      if (await env.VIDEOS.get(`short_upload_state:${id}`)) return { status: 409, body: { ok: false, error: "Previous upload may be in progress or uncertain. Check YouTube before retrying; queue retained." } };
      let meta = {}; try { meta = JSON.parse((await env.VIDEOS.get(`short_meta:${id}`)) || "{}"); } catch {}
      const result = await publishYouTubeShort(env, id, new Uint8Array(obj.value), meta);
      if (result.status !== 200) return { status: result.status, body: { ok: false, error: result.error } };
      await env.VIDEOS.put("short_queue", JSON.stringify((await getQueue(env)).filter((x) => x !== id)));
      return { status: 200, body: { ok: true, videoId: id, ...result.receipt } };
    } finally { shortPublishLocks.delete(id); }
  }
  return { status: 200, body: { ok: false, error: "No price-free clips in queue. Queue unchanged." } };
}
async function handlePublish(request, env) {
  const bearer = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const tokenOk = env.SHORTS_AUTOMATION_TOKEN && bearer && (await constantTimeEqual(bearer, env.SHORTS_AUTOMATION_TOKEN));
  if (!tokenOk && !(await authorizedAdmin(request, env))) return adminJson({ error: "Unauthorized" }, 401);
  const result = await publishNextShort(env);
  return adminJson(result.body, result.status);
}

async function handleAdmin(request, env = {}, ctx) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  if (/^\/_private(?:\/|$)/i.test(path)) return adminResponse("Not found", { status: 404 });
  if (path === "/admin/login" && request.method === "POST") return handleLogin(request, env);
  if (path === "/admin/logout" && request.method === "POST") return handleLogout(request, env);
  if (path === "/admin" || path === "/admin/" || path === "/admin.html") {
    if (!["GET", "HEAD"].includes(request.method)) return adminJson({ error: "Method not allowed" }, 405);
    return serveAdminPage(request, env);
  }
  if (BRIDGE[path]) return handleBridge(request, env, BRIDGE[path], url);
  if (path.startsWith("/admin")) return adminResponse("Not found", { status: 404 });
  if (path === "/api/video") return handleVideo(request, env, url);
  if (path === "/api/shorts-queue") {
    if (!(await authorizedAdmin(request, env))) return adminJson({ error: "Unauthorized" }, 401);
    if (request.method === "GET") { const q = await getQueue(env); return adminJson({ queue: q, queueCount: q.length }); }
    if (request.method === "DELETE") { const q = await getQueue(env); await env.VIDEOS.put("short_queue", "[]"); return adminJson({ success: true, deletedCount: q.length }); }
    return adminJson({ error: "Method not allowed" }, 405);
  }
  if (path === "/api/enqueue-short" && request.method === "POST") return handleEnqueue(request, env, url);
  if (path === "/api/publish-next-short" && request.method === "POST") return handlePublish(request, env);
  return null;
}
// Standalone fetch used by tests / local harnesses; production routes through handleAdmin.
const worker = {
  async fetch(request, env = {}, ctx) {
    const admin = await handleAdmin(request, env, ctx);
    if (admin) return admin;
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
  async scheduled(controller, env, ctx) {
    const result = await publishNextShort(env);
    console.log(JSON.stringify({ event: "shorts.scheduled", cron: controller.cron, ...result.body, status: result.status }));
    if (!result.body.ok) throw new Error(result.body.error || "Scheduled publish failed");
  },
};
export { publishNextShort, publishYouTubeShort, authorizedAdmin, normalizePath, ADMIN_HEADERS, handleAdmin };
export default worker;
