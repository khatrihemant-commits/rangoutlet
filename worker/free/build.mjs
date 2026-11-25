import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
import {bucket,buckets,pieces,palettes,budgets} from './shared.mjs';
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('../../',import.meta.url));
const load=p=>require(path.join(root,p)),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const hex=s=>createHash('sha256').update(s).digest('hex');
export function compile(){
  const shards=Array.from({length:buckets},()=>Object.create(null)),docs=new Map();
  function add(p,row){const shard=shards[bucket(p)];if(Object.hasOwn(shard,p))throw Error('Collision '+p);shard[p]=row;}
  function document(html){if(!html)throw Error('Missing page');const p='/_documents/'+hex(html)+'.html';docs.set(p,html);return p;}
  const lookup=load('release/batch1/map.js'); // checks upload hashes, collisions and exclusions
  const candidates=read('migration-review/batch1/candidate-routes.jsonl').trim().split('\n').map(JSON.parse);
  for(const r of candidates)add(r.sourcePath,['perfume',lookup(r.sourcePath)]);
  const product=load('tools/review-products.js'),collection=load('tools/review-collections.js');
  for(const h of load('rangoutlet-historical-clothing-ownership.json').clothingHandles){const html=product(h.shopifyPath);add(h.shopifyPath,['product',document(html),document(html.replace('</h1>','</h1><p>The requested historical variant cannot be verified. No variant has been selected.</p>'))]);}
  for(const c of load('rangoutlet-historical-clothing-collections.json').collections){if(!collection(c.path))continue;add(c.path,['collection',document(collection(c.path))]);for(const m of c.members)add(m.path,['nested',collection.redirect(m.path)]);}
  const {groups,information,footer,discoverLinks}=load('server/information.js'),{discovery,brands}=load('server/discovery.js');
  const catalog=load('assets/catalog.json');
  const discoveryMeta={
    guides:load('content/guides/index.json').map(({slug,title,match})=>({slug,title,match:Array.isArray(match)?match:[match]})),
    brands:[...brands].map(([slug,brand])=>({slug,name:brand.name,activeTypes:[...new Set(brand.products.filter(p=>p.status==='active').map(p=>p.type))]})),
    activeTypes:[...new Set(catalog.filter(p=>p.status==='active').map(p=>p.type))]
  };
  const shell=p=>read(p).replace('<!--STORE_FOOTER-->',footer()).replace('<!--DISCOVER_LINKS-->',discoverLinks).replace(/(<body[^>]*>)/,'$1<p style="text-align:center">Catalogue only · Checkout is disabled.</p>');
  const home=document(shell('index.html')),cart=document(shell('shop.html'));
  for(const p of ['/','/index.html'])add(p,['doc',home]);for(const p of ['/cart','/shop.html'])add(p,['doc',cart]);
  for(const [p] of Object.values(groups).flat())add(p,['doc',document(information(p,{}))]);
  for(const {path:p,inSitemap} of load('rangoutlet-clothing-route-inventory.json').exactServerPaths){if(inSitemap&&!Object.hasOwn(shards[bucket(p)],p))add(p,['doc',document(discovery(p))]);}
  for(const piece of pieces)for(const palette of palettes)for(const budget of budgets){const q=new URLSearchParams({piece,palette,budget});add('/quiz?'+q,['doc',document(discovery('/quiz',q))]);}
  // Exact, collision-checked GSC aliases; never expand a brand, locale or product wildcard.
  for(const [p,row] of Object.entries(load('migration-review/gsc-nov/aliases.json')))add(p,row);
  docs.set('/_documents/sitemap.xml',load('server/sitemap.js').sitemap('https://rangoutlet.com'));
  const seed=shards.map(shard=>{const value=JSON.stringify(shard);return {key:'rang:b1:'+hex(value),value};});return {seed,docs,home,discoveryMeta};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const out=path.join(root,'.cache/free-worker'),pub=path.join(out,'public');
  const {seed,docs,home,discoveryMeta}=compile();
  if(process.argv.includes('--hosted')){
    if(process.argv.includes('--require-staged') && process.env.RANG_STAGED_SEED!==hex(JSON.stringify(seed)))throw Error('Production publish blocked: this deploy does not have the staged route seed. For Cloudflare Git Builds use the build-only command node worker/free/build.mjs --hosted instead of npx wrangler deploy. Only the GitHub deploy workflow should publish.');
    // A repo-root Workers Build uses wrangler.json, not the generated staging config.
    // Never publish a build referencing routing shards that are not in the approved seed.
    if(hex(JSON.stringify(seed))!=='d078d272132074009a2bd50611911be1e058231408f9e8e437b6654f99f4305f')throw Error('Hosted route seed changed; stage and verify new shards before release');
    if(process.env.RANGOUTLET_ORDERS_MODE && process.env.RANGOUTLET_ORDERS_MODE!=='live')throw Error('For checkout sandbox use the generated test config, not the live root config');
  }
  // Preflight exercises the real publishing gates without modifying staged assets.
  if(process.argv.includes('--check-only'))process.exit(0);
  // Rebuild the staged asset directory so removed files never survive a rebuild.
  fs.rmSync(pub,{recursive:true,force:true});fs.mkdirSync(pub,{recursive:true});
  let fileCount=docs.size;
  for(const p of execFileSync('git',['ls-files','-z','--','assets','images'],{cwd:root,maxBuffer:8e6}).toString().split('\0').filter(Boolean)){
    const src=path.join(root,p),dst=path.join(pub,p),st=fs.lstatSync(src);
    if(!st.isFile()||st.size>25*1024*1024)throw Error('Invalid asset: '+p);
    fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst);fileCount++;
  }
  fs.copyFileSync(path.join(root,'llms.txt'),path.join(pub,'llms.txt'));fileCount++;
  if(fileCount>20000)throw Error('Free asset count budget exceeded');
  for(const [p,body] of docs){const dst=path.join(pub,p);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,body);}
  // Admin dashboard: only ever staged under _private (Worker-gated, public 404).
  const adminDst=path.join(pub,'_private');fs.mkdirSync(adminDst,{recursive:true});fs.copyFileSync(path.join(root,'admin.html'),path.join(adminDst,'admin.html'));fileCount++;
  const adminCatalog=load('assets/catalog.json').map(p=>{const v=p.variants[0]||{};return {id:p.id,slug:p.id,name:p.title,brand:p.vendor,type:p.type,category:p.type,size:(v.options||[]).filter(Boolean).join(' / '),price:v.price||0,image:p.photos[0]?.local||p.photos[0]?.src||'',status:p.status};});
  fs.writeFileSync(path.join(pub,'products.json'),JSON.stringify(adminCatalog));fileCount++;
  fs.writeFileSync(path.join(out,'seed.json'),JSON.stringify(seed));
  fs.writeFileSync(path.join(out,'entry.mjs'),`import {makeWorker} from '../../worker/free/handler.mjs';\nexport default makeWorker(${JSON.stringify(seed.map(r=>r.key))},${JSON.stringify(home)},${JSON.stringify(discoveryMeta)});\n`);
  const id=process.env.ROUTES_NAMESPACE_ID;
  if(id&&!/^[a-f0-9]{32}$/.test(id))throw Error('Invalid namespace ID');
  const config={name:'rangoutlet',main:'entry.mjs',compatibility_date:'2026-02-01',preview_urls:true,vars:{ROUTING_MODE:'review'},assets:{directory:'public',binding:'ASSETS',run_worker_first:true,html_handling:'none',not_found_handling:'none'},kv_namespaces:[{binding:'ROUTES',id:id||'local-only'}]};
  const mode=process.env.RANGOUTLET_ORDERS_MODE;
  if(mode){
    if(!['test','live'].includes(mode))throw Error('Invalid shared orders mode');
    config.vars.CHECKOUT_MODE=mode;
    config.vars.ROUTING_MODE=mode==='live'?'production':'review';
    config.services=[{binding:'ORDERS_API',service:mode==='live'?'orders-api':'orders-api-rangoutlet-test',entrypoint:'RangOutletOrders'}];
  }
  fs.writeFileSync(path.join(out,'wrangler.json'),JSON.stringify(config,null,2)+'\n');console.log(`${seed.length} immutable KV entries (${seed.reduce((n,r)=>n+Buffer.byteLength(r.value),0)} bytes); ${fileCount} public assets; ${id?'operator-supplied namespace':'local-only config'}`);
}
