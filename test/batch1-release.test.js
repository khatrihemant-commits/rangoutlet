// Full release entrypoint rehearsal on ephemeral loopback; no external DNS, deploy or provider keys.
const {test} = require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path'),http=require('node:http');
const {spawn}=require('node:child_process'), {once}=require('node:events');
const root=path.join(__dirname,'..');
const rows=name=>fs.readFileSync(path.join(root,'migration-review/batch1',name+'.jsonl'),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
const clothing=require('../rangoutlet-historical-clothing-ownership.json').clothingHandles;
const nested=require('../rangoutlet-historical-clothing-collections.json').collections.filter(c=>c.restoration==='isolated_preview_same_path').flatMap(c=>c.members);
test('batch 1 production candidate: exact host, source, query, clothing and exclusions', {timeout:90000}, async()=>{
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'release-rc-'));
 const child=spawn(process.execPath,['tools/preview.js','--release-batch1'],{cwd:root,env:{NODE_ENV:'production',PUBLIC_ORIGIN:'https://rangoutlet.com',DEMO_CHECKOUT:'0',ORDER_DATA_DIR:data,SHIPPING_CENTS:'0',STATE_TAX_BPS:'{}',PORT:'0',BATCH1_LOOPBACK:'1'},stdio:['ignore','pipe','inherit']});
 const exit=once(child,'exit'); const agent=new http.Agent({keepAlive:true,maxSockets:16});
 try{
  const [log]=await Promise.race([once(child.stdout,'data'),exit.then(()=>{throw Error('Failed to start candidate')})]);
  const port=Number(log.toString().match(/127\.0\.0\.1:(\d+)/)[1]);
  const get=(p,host='rangoutlet.com',method='GET')=>new Promise((resolve,reject)=>{http.request({agent,hostname:'127.0.0.1',port,path:p,method,headers:{host}},r=>{let body='';r.setEncoding('utf8');r.on('data',s=>body+=s);r.on('end',()=>resolve({status:r.statusCode,body,location:r.headers.location,robots:r.headers['x-robots-tag']}));r.on('error',reject)}).on('error',reject).end()});
  const candidates=rows('candidate-routes');assert.equal(candidates.length,3741);
  async function sweep(items,fn){for(let i=0;i<items.length;i+=12)await Promise.all(items.slice(i,i+12).map(fn));}
  await sweep(candidates,async r=>{for(const host of ['rangoutlet.com','www.rangoutlet.com'])for(const suffix of ['','?utm_source=review&gclid=123']){const h=await get(r.sourcePath+suffix,host);assert.equal(h.status,301);assert.equal(h.location,r.candidateDestination);}});
  // Published pages carry the public canonical and keep archived pieces unindexed;
  // until then this server answers with the review pages and their relative canonical.
  const {published}=require('../server/product-paths').publication();
  assert.equal(clothing.length,632);await sweep(clothing,async p=>{const h=await get(p.shopifyPath);assert.equal(h.status,200);assert.ok(h.body.includes(`data-catalog-id="${p.catalogId}"`) && h.body.includes(`rel="canonical" href="${published?'https://rangoutlet.com':''}${p.shopifyPath}"`));if(published)assert.equal(h.robots,p.statusField==='active'?undefined:'noindex, follow');});
  assert.equal(nested.length,36);await sweep(nested,async m=>{const q='?variant=123&utm_source=x',h=await get(m.path+q);assert.equal(h.status,301);assert.equal(h.location,'/products/'+m.handle+q);const target=await get(h.location);assert.equal(target.status,200);assert.ok(target.body.includes('No variant has been selected.'));});
  const sample=candidates[0].sourcePath;
  for(const suffix of ['/','?','?variant=12','?utm_source=x&variant=12','?utm_source=x&%76ariant=12','?sku=x','?utm_other=x','?utm_source=x;variant=12','?utm_source=%zz','?gclid=','?utm_source=x&&gclid=y']) {const h=await get(sample+suffix);assert.equal(h.status,404,suffix);assert.equal(h.location,undefined);}
  assert.equal((await get(sample,'unrelated.invalid')).status,421);assert.equal((await get(sample,'rangoutlet.com','POST')).status,404);assert.equal((await get(sample,'www.rangoutlet.com','HEAD')).status,301);
  for(const p of [...rows('excluded-missing').map(r=>r.sourcePath),'/collections','/collections/all','/products/unknown-release-item','/products/../','/guides/unknown-release-guide']) {const h=await get(p);assert.equal(h.status,404);assert.equal(h.location,undefined);}
  assert.deepEqual(JSON.parse((await get('/api/shop')).body).providers,{stripe:false,paypal:false,demo:false});
 }finally{agent.destroy();child.kill();await exit;fs.rmSync(data,{recursive:true,force:true});}
});
