const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createAdminServer } = require("../tools/admin-dev");
async function withServer(t, env={}) {
  const server = createAdminServer({ ADMIN_PASSWORD: "local-test-pass", ...env });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}
test("local admin: anonymous sees login only, wrong pass 401, right pass unlocks dashboard, APIs gated", async (t) => {
  const base = await withServer(t);
  let r = await fetch(base + "/admin"); let text = await r.text();
  assert.equal(r.status, 200); assert.ok(!text.includes("genVideoBtn")); assert.match(text, /\/admin\/login/);
  r = await fetch(base + "/admin.html"); assert.ok(!(await r.text()).includes("genVideoBtn"));
  r = await fetch(base + "/admin/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: base }, body: "password=wrong", redirect: "manual" });
  assert.equal(r.status, 401);
  r = await fetch(base + "/admin/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: base }, body: "password=local-test-pass", redirect: "manual" });
  assert.equal(r.status, 303); const cookie = r.headers.get("set-cookie"); assert.match(cookie, /HttpOnly/);
  r = await fetch(base + "/admin.html", { headers: { Cookie: cookie.split(";")[0] } });
  text = await r.text(); assert.ok(text.includes("window.__MEDIA_ADMIN_SESSION=true;")); assert.ok(text.includes('id="genVideoBtn"'));
  for (const tab of ["tabContentOrders","tabContentSubs","tabContentVideo","tabContentOutreach"]) assert.ok(text.includes(tab), tab);
  r = await fetch(base + "/admin/api/orders"); assert.equal(r.status, 401);
  r = await fetch(base + "/admin/api/orders", { headers: { Cookie: cookie.split(";")[0] } }); assert.equal(r.status, 200); assert.ok(Array.isArray((await r.json()).orders));
  r = await fetch(base + "/products.json", { headers: { Cookie: cookie.split(";")[0] } }); const products = await r.json(); assert.ok(products.length > 100); assert.ok(products[0].name);
  r = await fetch(base + "/api/shorts-queue", { headers: { Cookie: cookie.split(";")[0] } }); assert.equal((await r.json()).queueCount, 0);
  r = await fetch(base + "/_private/admin.html", { headers: { Cookie: cookie.split(";")[0] } }); assert.equal(r.status, 404);
});
test("local admin: not configured -> 503 message", async (t) => {
  const server = createAdminServer({}); await new Promise(r => server.listen(0, "127.0.0.1", r)); t.after(() => server.close());
  const r = await fetch(`http://127.0.0.1:${server.address().port}/admin`);
  assert.equal(r.status, 503); assert.match(await r.text(), /ADMIN_PASSWORD/);
});
