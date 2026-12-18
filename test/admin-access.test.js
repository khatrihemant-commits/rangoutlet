const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path");
async function loadWorker(){ return import(path.join(__dirname, "../worker/free/admin.mjs")); }
const adminHtml = fs.readFileSync(path.join(__dirname, "../admin.html"), "utf8");
function mockKV(){ const m=new Map(); return { _m:m, async get(k){ return m.has(k)?m.get(k).value:null; }, async put(k,v,o={}){ m.set(k,{value: typeof v==="string"||v instanceof Uint8Array||v instanceof ArrayBuffer?v: v, metadata:o.metadata}); if(v instanceof Uint8Array) m.get(k).value=v; }, async delete(k){ m.delete(k); }, async getWithMetadata(k){ const e=m.get(k); if(!e) return {value:null,metadata:null}; return {value:e.value, metadata:e.metadata||null}; } }; }
function env(over={}){ const kv=mockKV(); return { ADMIN_PASSWORD:"test-pass", VIDEOS:kv, ASSETS:{ async fetch(req){ const u=new URL(req.url); if(u.pathname==="/_private/admin.html") return new Response(adminHtml,{status:200,headers:{"Content-Type":"text/html"}}); return new Response("public",{status:200}); } }, ...over, _kv:kv }; }
function req(pathname, opts={}, envOrigin="https://www.rangoutlet.com"){ return new Request(envOrigin+pathname, opts); }
test("private paths denied incl encoded/backslash", async ()=>{
  const w=(await loadWorker()).default; const e=env();
  for(const p of ["/_private/admin.html","/%5fprivate/admin.html","/_private%2fadmin.html","/\\_private\\admin.html","/admin/evil","/administrator"]) {
    const r=await w.fetch(req(p), e); assert.equal(r.status,404,p);
  }
});
test("anonymous admin shows login only, no protected content", async ()=>{
  const w=(await loadWorker()).default; const r=await w.fetch(req("/admin.html"), env()); const t=await r.text();
  assert.equal(r.status,200); assert.match(t,/\/admin\/login/); assert.ok(!t.includes("genVideoBtn")); assert.equal(r.headers.get("X-Frame-Options"),"DENY"); assert.match(r.headers.get("Content-Security-Policy"),/frame-ancestors 'none'/);
});
test("no ADMIN_PASSWORD -> 503 configured message", async ()=>{
  const w=(await loadWorker()).default; const e=env(); delete e.ADMIN_PASSWORD; const r=await w.fetch(req("/admin"), e); assert.equal(r.status,503); assert.match(await r.text(),/Admin access is not configured/);
});
test("login: origin check, wrong 401, throttle 429, right 303 signed cookie, session serves injected admin, tampered -> login, logout clears", async ()=>{
  const w=(await loadWorker()).default; const e=env(); const origin="https://www.rangoutlet.com";
  let r=await w.fetch(req("/admin/login",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"password=test-pass"}), e); assert.equal(r.status,403);
  for(let i=0;i<5;i++){ r=await w.fetch(req("/admin/login",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:origin,"CF-Connecting-IP":"1.2.3.4"},body:"password=wrong"}), e); assert.equal(r.status,401); assert.match(await r.text(),/Incorrect password/); }
  r=await w.fetch(req("/admin/login",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:origin,"CF-Connecting-IP":"1.2.3.4"},body:"password=test-pass"}), e); assert.equal(r.status,429);
  r=await w.fetch(req("/admin/login",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:origin,"CF-Connecting-IP":"5.6.7.8"},body:"password=test-pass"}), e); assert.equal(r.status,303);
  const cookie=r.headers.get("Set-Cookie"); assert.match(cookie,/__Host-rangoutlet_admin=/); assert.match(cookie,/HttpOnly/); assert.match(cookie,/SameSite=Strict/);
  const pair=cookie.split(";")[0];
  r=await w.fetch(req("/admin.html",{headers:{Cookie:pair}}), e); assert.equal(r.status,200); const t=await r.text(); assert.ok(t.includes("window.__MEDIA_ADMIN_SESSION=true;")); assert.ok(t.includes('id="genVideoBtn"'));
  r=await w.fetch(req("/admin.html",{headers:{Cookie:pair+"tamper"}}), e); assert.ok(!(await r.text()).includes("genVideoBtn"));
  r=await w.fetch(req("/admin.html",{headers:{Cookie:"__Host-rangoutlet_admin=9999999999999.x."+"a".repeat(64)}}), e); assert.ok(!(await r.text()).includes("genVideoBtn"));
  r=await w.fetch(req("/admin/logout",{method:"POST",headers:{Origin:origin,Cookie:pair}}), e); assert.equal(r.status,303); assert.match(r.headers.get("Set-Cookie"),/Max-Age=0/);
});
test("admin api 401 without auth; header auth works and bridges only allowlisted", async ()=>{
  const w=(await loadWorker()).default; const e=env({ ORDERS_API:{ async fetch(request){ return new Response(JSON.stringify({orders:[],source:"rangoutlet"}),{status:200,headers:{"Content-Type":"application/json","Set-Cookie":"nope=1"}}); } } });
  let r=await w.fetch(req("/admin/api/orders"), e); assert.equal(r.status,401);
  r=await w.fetch(req("/admin/api/orders",{headers:{"X-Admin-Password":"test-pass"}}), e); assert.equal(r.status,200); assert.equal(r.headers.get("Set-Cookie"),null); assert.deepEqual(await r.json(),{orders:[],source:"rangoutlet"});
  r=await w.fetch(req("/admin/api/newsletter",{method:"POST",headers:{"X-Admin-Password":"test-pass",Origin:"https://www.rangoutlet.com"}}), e); assert.equal(r.status,405);
  r=await w.fetch(req("/admin/api/orders",{method:"DELETE",headers:{"X-Admin-Password":"test-pass"}}), e); assert.equal(r.status,400);
});
test("build output: admin only under _private", async ()=>{
  const { execFileSync } = require("node:child_process");
  // static checks without running full image copy: build.sh source guarantees
  const build=fs.readFileSync(path.join(__dirname,"../worker/free/build.mjs"),"utf8");
  assert.match(build,/_private/); assert.match(build,/admin\.html/); assert.ok(!build.includes("path.join(pub,'admin.html')"));
});

test("bridge uses RangOutlet ORDERS_API binding on a RangOutlet origin — never the perfume hostname", async () => {
  const worker = (await import("../worker/free/admin.mjs")).default;
  const seen = [];
  const e = { ADMIN_PASSWORD: "pw", ORDERS_API: { async fetch(request) { seen.push(request.url); return new Response(JSON.stringify({ orders: [], source: "rangoutlet" }), { status: 200, headers: { "Content-Type": "application/json" } }); } } };
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("public fetch must not be used for admin data"); };
  try {
    const r = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/orders", { headers: { "X-Admin-Password": "pw" } }), e);
    assert.equal(r.status, 200); assert.equal((await r.json()).source, "rangoutlet");
  } finally { globalThis.fetch = oldFetch; }
  assert.equal(seen.length, 1); assert.ok(seen[0].startsWith("https://www.rangoutlet.com/api/orders"), seen[0]);
  assert.ok(!seen[0].includes("orders-api.khatrihemant"));
  // No binding configured -> explicit RangOutlet 502, still no perfume fallback
  const r2 = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/orders", { headers: { "X-Admin-Password": "pw" } }), { ADMIN_PASSWORD: "pw" });
  assert.equal(r2.status, 502); assert.match((await r2.json()).error, /RangOutlet orders service is not configured/);
});

test("legacy ORDERS_API_BASE is ignored; no public URL fallback is attempted", async () => {
  const worker = (await import("../worker/free/admin.mjs")).default;
  const oldFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("public fallback must not be used"); };
  try {
    const r = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/orders", { headers: { "X-Admin-Password": "pw" } }), {
      ADMIN_PASSWORD: "pw", ORDERS_API_BASE: "https://orders-api.khatrihemant.workers.dev",
    });
    assert.equal(r.status, 502); assert.match((await r.json()).error, /ORDERS_API binding missing/);
  } finally { globalThis.fetch = oldFetch; }
  assert.equal(calls, 0);
});

test("separation guard: unmarked upstream data (another store) is rejected, never displayed", async () => {
  const worker = (await import("../worker/free/admin.mjs")).default;
  const e = { ADMIN_PASSWORD: "pw", ORDERS_API: { async fetch() { return new Response(JSON.stringify({ orders: [{ orderId: "PR-1", total: 99 }] }), { status: 200, headers: { "Content-Type": "application/json" } }); } } };
  const r = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/orders", { headers: { "X-Admin-Password": "pw" } }), e);
  assert.equal(r.status, 502);
  const body = await r.text();
  assert.ok(!body.includes("PR-1"), "perfume order must not leak to the RangOutlet dashboard");
});

test("RangOutlet D1 path: orders come from RangOutlet's own database; newsletter is RangOutlet-local", async () => {
  const worker = (await import("../worker/free/admin.mjs")).default;
  const rows = [{ id: "o1", provider: "stripe", status: "paid", remote: "", payment: "", created: "2026-11-01", paid_at: "", environment: "live",
    data: JSON.stringify({ customer: { name: "Rang Buyer", email: "rang@example.com", address: "1 St", city: "NYC", state: "NY", zip: "10001", country: "US" }, items: [{ id: "p1", sku: "S1", name: "Silk Saree", options: "Free Size", qty: 1, cents: 5000 }], subtotal: 5000, shipping: 0, tax: 0, total: 5000 }) }];
  const db = { prepare(sql) { const s = { bind(...a) { s.a = a; return s; }, async all() { return { results: rows }; }, async first() { return rows[0]; }, async run() { return {}; } }; return s; } };
  const e = { ADMIN_PASSWORD: "pw", RANG_ORDERS_DB: db, RANG_DIRECT_D1: "1", ORDERS_API: { async fetch() { throw new Error("entrypoint must not be needed when D1 is bound"); } } };
  let r = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/orders", { headers: { "X-Admin-Password": "pw" } }), e);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.source, "rangoutlet"); assert.equal(d.orders[0].total, 50); assert.equal(d.orders[0].items[0].name, "Silk Saree");
  r = await worker.fetch(new Request("https://www.rangoutlet.com/admin/api/newsletter", { headers: { "X-Admin-Password": "pw" } }), e);
  assert.deepEqual(await r.json(), { subscribers: [], count: 0, source: "rangoutlet" });
});
