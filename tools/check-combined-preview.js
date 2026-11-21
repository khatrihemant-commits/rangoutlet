// Authenticated loopback-only sweep. Never follow Location, resolve historical DNS or send credentials to a destination.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const dir = path.join(__dirname,'../migration-review/batch1');
const rows = name => fs.readFileSync(path.join(dir,name),'utf8').trimEnd().split('\n').map(s=>JSON.parse(s));
const products = require('../rangoutlet-historical-clothing-ownership.json').clothingHandles;
const collections = require('../rangoutlet-historical-clothing-collections.json').collections;
const {escape:e} = require('../server/information');
const batch = rows('candidate-routes.jsonl'), missing = rows('excluded-missing.jsonl');
const picked = new Set(batch.map(r=>r.sourcePath));
const authorities = ['rangoutlet.com','www.rangoutlet.com'];
const auth = 'Basic '+Buffer.from('review:'+process.env.PREVIEW_PASSWORD).toString('base64');
function get(raw, host=authorities[1], extra={}) {
  return new Promise((resolve,reject)=>{
    const req = http.get({hostname:'127.0.0.1',port:3002,path:raw,headers:{host,authorization:auth,...extra},timeout:10000},res=>{
      let body=''; res.setEncoding('utf8'); res.on('data',s=>body+=s);res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,location:res.headers.location??null,body,robots:res.headers['x-robots-tag']}));
    }); req.on('timeout',()=>req.destroy(Error('Listener timed out')));req.on('error',reject);
  });
}
async function map(list, fn) {const result=[];for(let i=0;i<list.length;i+=16)result.push(...await Promise.all(list.slice(i,i+16).map(fn)));return result;}
const absent = r => r.status===404 && !r.location && !r.body;
(async()=>{
 if(!process.env.PREVIEW_PASSWORD || !(await get('/api/shop')).robots?.includes('noindex')) throw Error('Authenticated review listener required');
 const firstHops=await map(batch,async r=>{
   const checks=await Promise.all(authorities.map(async host=>{const h=await get(r.sourcePath,host);return {host,status:h.status,location:h.location,pass:h.status===301&&h.location===r.candidateDestination};}));
   const rejected=await Promise.all(['?variant=123','?utm_source=review','/'].map(q=>get(r.sourcePath+q)));
   return {sourcePath:r.sourcePath,expectedSku:r.expectedSku,expectedName:r.expectedName,checks,queryAndSlashHeld:rejected.every(absent),sourcePass:checks.every(x=>x.pass)&&rejected.every(absent),visibleDestination:'not_checked',endToEnd:'unverified',approval:r.approval};
 });
 const clothing=await map(products,async p=>{const h=await get(p.shopifyPath);return {path:p.shopifyPath,catalogId:p.catalogId,status:h.status,pass:h.status===200&&!h.location&&h.body.includes(`<h1>${e(p.title)}</h1>`)&&h.body.includes(`data-catalog-id="${p.catalogId}"`)&&h.body.includes(`rel="canonical" href="${p.shopifyPath}"`)&&p.variants.every(v=>h.body.includes(`data-variant-index="${v.catalogVariantIndex}">${e(v.options.filter(Boolean).join(' / '))} · SKU ${e(v.sku)}</li>`))&&h.body.includes(p.statusField==='archived'?'not offered for purchase here':'Current stock is not verified.')};});
 const nested=await map(collections.filter(c=>c.restoration==='isolated_preview_same_path').flatMap(c=>c.members),async m=>{const h=await get(m.path),dest='/products/'+m.handle,q='?variant=unverified%2Bvalue',qr=await get(m.path+q);return {path:m.path,status:h.status,location:h.location,pass:h.status===301&&h.location===dest&&qr.status===301&&qr.location===dest+q&&clothing.some(x=>x.path===dest&&x.catalogId===m.catalogId&&x.pass)};});
 const excluded=await map(missing,async r=>({sourcePath:r.sourcePath,expectedSku:r.expectedSku,pass:(await Promise.all(authorities.map(host=>get(r.sourcePath,host)))).every(absent)}));
 const collectionResults=await map(collections,async c=>{const h=await get(c.path);return {path:c.path,status:h.status,pass:c.restoration==='isolated_preview_same_path'?h.status===200&&c.members.length>0&&c.members.every(m=>h.body.includes(`href="${m.path}"`)):absent(h)};});
 const extra=['/collections','/collections/all','/collections/unknown'+batch[0].sourcePath,'/products/not-in-reviewed-catalogues','/guides/unknown-batch-one',...collections.find(c=>c.path==='/collections/2-piece-set').members.map(m=>m.path)];
 const controls=await map(extra,async path=>({path,pass:absent(await get(path))}));
 controls.push({label:'unsupported Host (even with spoofed forwarding header)',pass:absent(await get(batch[0].sourcePath,'unreviewed.invalid',{'X-Forwarded-Host':authorities[1]}))});
 // Caller supplies a JSON array of exact historical source paths, not a prefix pattern.
 const rest=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).filter(p=>!picked.has(p));
 const heldFailures=(await map(rest,async p=>absent(await get(p))?null:p)).filter(Boolean);
 const failures={firstHops:firstHops.filter(r=>!r.sourcePass).map(r=>r.sourcePath), clothing:clothing.filter(x=>!x.pass), nested:nested.filter(x=>!x.pass), exclusions:excluded.filter(x=>!x.pass), collections:collectionResults.filter(x=>!x.pass), controls:controls.filter(x=>!x.pass), otherPaths:heldFailures};
 const report={scope:'Authenticated port 3002, simulated historical Host, no automatic follow. Not production. See separate live browser gate.',approvedRows:0, counts:{batch:batch.length,distinctCandidateDestinations:new Set(batch.map(r=>r.candidateDestination)).size,sourceHostChecks:batch.length*2,querySlashControls:batch.length*3,clothing:clothing.length,nested:nested.length,excluded:missing.length,otherPathsChecked:rest.length,liveDestinationChecks:0},failures,excluded,controls,clothing,nested,collections:collectionResults};
 fs.writeFileSync(path.join(dir,'first-hop-results.jsonl'),firstHops.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(dir,'combined-report.json'),JSON.stringify(report,null,2)+'\n');console.log(report.counts,failures);if(Object.values(failures).some(arr=>arr.length))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
