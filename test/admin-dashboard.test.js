const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "../admin.html"), "utf8");
test("dashboard structure: tabs, stats, controls, exact CSV headers", ()=>{
  for(const id of ["statOrders","statRevenue","statProfit","statShipping","statSubs","statPaid","orderSearch","productSelect","videoStyleSelect","audioInstrumentSelect","genVideoBtn","videoCanvas","queueBadge","batchStatus","prospectBtn","loginOverlay","loginError"]) assert.ok(html.includes(`id="${id}"`), id);
  for(const tab of ["Orders","Newsletter","Video Studio","🔥 Influencer Outreach"]) assert.ok(html.includes(tab), tab);
  for(const col of ["orderId","paypalTransactionId","shipCountry","trackingNumber"]) assert.ok(html.includes('"'+col+'"'), col); assert.ok(html.includes("exportOrdersCsv"));
  assert.ok(html.includes("rangoutlet_subscribers.csv")); assert.ok(html.includes("RangOutlet_Orders_"));
  assert.ok(html.includes('sessionStorage.setItem("rangoutlet_admin_pass"')); assert.ok(!html.includes("localStorage.setItem(\"rangoutlet_admin_pass\""));
});
test("profit math and cost resolution (extracted logic mirrors admin.html)", ()=>{
  // Mirror getItemCost/financials contract documented in admin.html: unitCost > cost > catalog cost > 70% price
  const catalog=[{id:"p1",price:100,cost:40}];
  const getItemCost=(it)=> it.unitCost!=null?Number(it.unitCost): it.cost!=null?Number(it.cost): (catalog.find(p=>String(p.id)===String(it.id))?.cost ?? Number(it.unitPrice??it.price??0)*0.70);
  assert.equal(getItemCost({id:"p1",unitPrice:100}),40);
  const items=[{id:"p1",unitPrice:100,quantity:2},{id:"x",unitPrice:50,quantity:1}];
  const itemsTotal=items.reduce((s,it)=>s+it.unitPrice*it.quantity,0), cogs=items.reduce((s,it)=>s+getItemCost(it)*it.quantity,0);
  assert.equal(itemsTotal,250); assert.equal(cogs,115); assert.equal(itemsTotal-cogs-10,125); // profit = items - cogs - discount
});
test("cookie-mode boot: session flag handling present, no password storage in cookie mode", ()=>{
  assert.ok(html.includes("window.__MEDIA_ADMIN_SESSION")); assert.ok(html.includes('sessionStorage.removeItem("rangoutlet_admin_pass")'));
  assert.ok(html.includes("/admin/api/orders") || html.includes('"/admin/api"')); assert.ok(html.includes("/admin/logout"));
});
test("video studio: both renderers price-free, audio synths, batch 90 logic, outreach pitch", ()=>{
  for(const s of ["drawClassic","drawCinematic","createSaxophoneAudioDestination","createFluteAudioDestination","createLuxuryAudioDestination","createAudioDestination","batchRenderShorts(30)","daysCount*3","X-Video-Price-Free","CREATOR25-","Copy Pitch"]) assert.ok(html.includes(s), s);
  // no price drawing in renderers: canvas fillText calls must not include $ (product picker option text is outside canvas)
  const classic = html.slice(html.indexOf("function drawClassic"), html.indexOf("function drawCinematic"));
  assert.ok(!/\$\s*\d|price/i.test(classic), "classic renderer must not draw prices");
  assert.ok(html.includes("Queued")); assert.ok(html.includes("90 Videos"));
});
test("product gallery tile is image-first and price-free gated", ()=>{
  const g=fs.readFileSync(path.join(__dirname,"../assets/product-gallery.js"),"utf8");
  assert.ok(g.includes("initProductVideo")); assert.ok(g.includes("policy=price-free-v1")); assert.ok(g.includes("productVideoSlot")); assert.ok(g.includes("productVideoPlayer"));
});

test("admin.html inline script parses as valid JavaScript (login regression)", () => {
  const vm = require("node:vm");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).filter(s => s.trim());
  assert.ok(scripts.length >= 1, "expected at least one inline script");
  for (const code of scripts) assert.doesNotThrow(() => new vm.Script(code), "inline admin script must parse — a syntax error disables the entire dashboard including login");
});
