const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
async function loadWorker(){ return import(path.join(__dirname, "../worker/free/admin.mjs")); }
function mockKV(){ const m=new Map(); return { _m:m, async get(k){ return m.has(k)?m.get(k).value:null; }, async put(k,v,o={}){ m.set(k,{value:v,metadata:o.metadata}); }, async delete(k){ m.delete(k); }, async getWithMetadata(k,opts){ const e=m.get(k); if(!e) return {value:null,metadata:null}; let v=e.value; if(opts?.type==="arrayBuffer" && v instanceof Uint8Array) v=v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength); return {value:v,metadata:e.metadata||null}; } }; }
const ORIGIN="https://www.rangoutlet.com";
function baseEnv(over={}){ return { ADMIN_PASSWORD:"pw", VIDEOS:mockKV(), YOUTUBE_CLIENT_ID:"cid", YOUTUBE_CLIENT_SECRET:"csecret", YOUTUBE_REFRESH_TOKEN:"rtoken", YOUTUBE_PRIVACY_STATUS:"private", ...over }; }
async function enqueue(w,e,id="p1"){ const r=await w.fetch(new Request(`${ORIGIN}/api/enqueue-short?id=${id}&title=Test%20Saree&brand=Acme&slug=${id}`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN,"Content-Type":"video/webm","X-Video-Price-Free":"true"},body:new Uint8Array([1,2,3])}), e); assert.equal(r.status,200); return r.json(); }
test("enqueue requires attestation, stores metadata+queue, public video price-free only", async ()=>{
  const w=(await loadWorker()).default; const e=baseEnv();
  let r=await w.fetch(new Request(`${ORIGIN}/api/enqueue-short?id=p1`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN,"Content-Type":"video/webm"},body:new Uint8Array([1])}), e); assert.equal(r.status,422);
  const {videoId}=await enqueue(w,e);
  assert.ok(videoId.startsWith("p1_")); const meta=JSON.parse(await e.VIDEOS.get(`short_meta:${videoId}`)); assert.equal(meta.productId,"p1");
  assert.deepEqual(JSON.parse(await e.VIDEOS.get("short_queue")),[videoId]);
  r=await w.fetch(new Request(`${ORIGIN}/api/video?id=p1&policy=price-free-v1`), e); assert.equal(r.status,200); assert.match(r.headers.get("Content-Type"),/video\/webm/);
  // legacy unverified clip hidden
  await e.VIDEOS.put("video:legacy", new Uint8Array([9])); r=await w.fetch(new Request(`${ORIGIN}/api/video?id=legacy`), e); assert.equal(r.status,404);
  r=await w.fetch(new Request(`${ORIGIN}/api/video`), e); assert.equal(r.status,400);
  r=await w.fetch(new Request(`${ORIGIN}/api/video?id=p1`,{method:"POST",headers:{"Content-Type":"video/webm","X-Video-Price-Free":"true"},body:new Uint8Array([1])}), e); assert.equal(r.status,401);
});
test("publish: multipart price-free, no prices, drains queue, receipt prevents replay, token scope", async ()=>{
  const w=await loadWorker(); const e=baseEnv();
  const calls=[];
  e.YOUTUBE_SERVICE={ async fetch(request){ const u=request.url; calls.push(request); if(u.includes("oauth2")) return new Response(JSON.stringify({access_token:"tok"}),{status:200,headers:{"Content-Type":"application/json"}}); const body=new Uint8Array(await request.arrayBuffer()); const text=new TextDecoder().decode(body); assert.match(text,/Test Saree/); assert.match(text,/#RangOutlet/); assert.ok(!/\$\d/.test(text)); return new Response(JSON.stringify({id:"yt123"}),{status:200,headers:{"Content-Type":"application/json"}}); } };
  await enqueue(w.default,e);
  let r=await w.default.fetch(new Request(`${ORIGIN}/api/publish-next-short`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); let d=await r.json(); assert.equal(r.status,200); assert.equal(d.youtubeVideoId,"yt123"); assert.equal(d.privacyStatus,"private");
  assert.deepEqual(JSON.parse(await e.VIDEOS.get("short_queue")),[]);
  // replay: enqueue again same product but publish returns receipt without upload? New clip id differs, so test receipt path via publishNextShort on existing receipt clip
  const clip="p9_fixed"; await e.VIDEOS.put(`short_blob:${clip}`, new Uint8Array([1]),{metadata:{priceFree:true}}); await e.VIDEOS.put(`short_youtube:${clip}`, JSON.stringify({youtubeVideoId:"yt123",youtubeUrl:"https://www.youtube.com/watch?v=yt123",title:"t",privacyStatus:"private"})); await e.VIDEOS.put("short_queue", JSON.stringify([clip]));
  const before=calls.length; const res=await w.publishNextShort(e); assert.equal(res.body.youtubeVideoId,"yt123"); assert.equal(calls.length,before);
  // automation token scope
  e.SHORTS_AUTOMATION_TOKEN="auto-tok";
  r=await w.default.fetch(new Request(`${ORIGIN}/admin/api/orders`,{headers:{Authorization:"Bearer auto-tok"}}), e); assert.equal(r.status,401);
});
test("publish failures: 503 missing config, 502 rejected (marker cleared, retry ok), 409 ambiguity (marker kept)", async ()=>{
  const w=await loadWorker();
  let e=baseEnv({YOUTUBE_CLIENT_ID:""}); await enqueue(w.default,e); let r=await w.default.fetch(new Request(`${ORIGIN}/api/publish-next-short`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); assert.equal(r.status,503); assert.equal(JSON.parse(await e.VIDEOS.get("short_queue")).length,1);
  e=baseEnv(); e.YOUTUBE_SERVICE={ async fetch(request){ if(request.url.includes("oauth2")) return new Response(JSON.stringify({access_token:"tok"}),{status:200}); return new Response("bad",{status:400}); } }; const {videoId}=await enqueue(w.default,e);
  r=await w.default.fetch(new Request(`${ORIGIN}/api/publish-next-short`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); assert.equal(r.status,502); assert.equal(await e.VIDEOS.get(`short_upload_state:${videoId}`),null);
  e.YOUTUBE_SERVICE={ async fetch(request){ if(request.url.includes("oauth2")) return new Response(JSON.stringify({access_token:"tok"}),{status:200}); return new Response("err",{status:500}); } };
  r=await w.default.fetch(new Request(`${ORIGIN}/api/publish-next-short`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); assert.equal(r.status,502); assert.ok(await e.VIDEOS.get(`short_upload_state:${videoId}`));
  r=await w.default.fetch(new Request(`${ORIGIN}/api/publish-next-short`,{method:"POST",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); assert.equal(r.status,409);
});
test("publishNextShort skips unverified clips; queue endpoints auth", async ()=>{
  const w=await loadWorker(); const e=baseEnv(); await e.VIDEOS.put("short_blob:bad", new Uint8Array([1])); await e.VIDEOS.put("short_queue", JSON.stringify(["bad"]));
  const res=await w.publishNextShort(e); assert.equal(res.body.ok,false);
  let r=await w.default.fetch(new Request(`${ORIGIN}/api/shorts-queue`), e); assert.equal(r.status,401);
  r=await w.default.fetch(new Request(`${ORIGIN}/api/shorts-queue`,{headers:{"X-Admin-Password":"pw"}}), e); assert.equal((await r.json()).queueCount,1);
  r=await w.default.fetch(new Request(`${ORIGIN}/api/shorts-queue`,{method:"DELETE",headers:{"X-Admin-Password":"pw",Origin:ORIGIN}}), e); assert.equal((await r.json()).deletedCount,1);
});
