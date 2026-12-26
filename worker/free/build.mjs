import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
import {bucket,buckets,pieces,palettes,budgets} from './shared.mjs';
const require=createRequire(import.meta.url),root=fileURLToPath(new URL('../../',import.meta.url));
const load=p=>require(path.join(root,p)),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const hex=s=>createHash('sha256').update(s).digest('hex');
// Reviewed fingerprints of every non-guide route. 'unpublished' is main's value;
// 'published' applies once release/product-pages/approval.json approves product pages.
export const PINS={
  unpublished:'91549809028487cffb0695ee1990adec2d9ad9b46c6a0bba5812ad6e4f2a8345',
  published:'1c003cca52acb5961eed6b9ec178be8216c91c59d5bf3f0f0dd9df1bc27f175b',
};
// Keep every non-guide route pinned while allowing a new editorial page to be
// added by content alone.
export function protectedDigest(seed){
  return hex(JSON.stringify(seed.map(({value})=>{const routes=JSON.parse(value);for(const p of Object.keys(routes))if(p==='/guides'||p.startsWith('/guides/'))delete routes[p];return JSON.stringify(routes);})));
}
export function compile(){
  const shards=Array.from({length:buckets},()=>Object.create(null)),docs=new Map();
  function add(p,row){const shard=shards[bucket(p)];if(Object.hasOwn(shard,p))throw Error('Collision '+p);shard[p]=row;}
  function document(html){if(!html)throw Error('Missing page');const p='/_documents/'+hex(html)+'.html';docs.set(p,html);return p;}
  const lookup=load('release/batch1/map.js'); // checks upload hashes, collisions and exclusions
  const candidates=read('migration-review/batch1/candidate-routes.jsonl').trim().split('\n').map(JSON.parse);
  for(const r of candidates)add(r.sourcePath,['perfume',lookup(r.sourcePath)]);
  const paths=load('server/product-paths.js'),published=paths.publication().published;
  const collection=load('tools/review-collections.js');
  if(!published){
    // Reservations only: the Worker keeps 'product' rows unreachable.
    const product=load('tools/review-products.js');
    for(const h of load('rangoutlet-historical-clothing-ownership.json').clothingHandles){const html=product(h.shopifyPath);add(h.shopifyPath,['product',document(html),document(html.replace('</h1>','</h1><p>The requested historical variant cannot be verified. No variant has been selected.</p>'))]);}
  }else{
    // Active pieces are indexable documents, archived ones are served noindex, and
    // reviewed duplicates redirect to the current listing of the same piece.
    const {productPage}=load('server/products.js'),catalog=load('assets/catalog.json');
    const unrouted=catalog.filter(p=>p.status==='active'&&!paths.productPath(p.id));
    if(unrouted.length)throw Error('Active products without a product URL: '+unrouted.map(p=>p.id).join(', '));
    for(const p of catalog){
      const path=paths.productPath(p.id);if(!path)continue;
      const to=paths.redirectFor(path);
      add(path,to?['nested',to]:[p.status==='active'?'doc':'archive',document(productPage(path)),document(productPage(path,{variantNote:true}))]);
    }
  }
  // The catalogue page's product links; empty while unpublished.
  docs.set('/assets/product-paths.json',JSON.stringify(paths.linkPaths()));
  for(const c of load('rangoutlet-historical-clothing-collections.json').collections){if(!collection(c.path))continue;add(c.path,['collection',document(collection(c.path))]);for(const m of c.members)add(m.path,['nested',collection.redirect(m.path)]);}
  const {groups,information,footer,discoverLinks}=load('server/information.js'),{discovery,brands}=load('server/discovery.js');
  const guideRows=load('server/guides.js');
  const catalog=load('assets/catalog.json');
  const discoveryMeta={
    guides:guideRows.map(({slug,title,match})=>({slug,title,match:Array.isArray(match)?match:[match]})),
    brands:[...brands].map(([slug,brand])=>({slug,name:brand.name,activeTypes:[...new Set(brand.products.filter(p=>p.status==='active').map(p=>p.type))]})),
    activeTypes:[...new Set(catalog.filter(p=>p.status==='active').map(p=>p.type))]
  };
  const shell=p=>read(p).replace('<!--STORE_FOOTER-->',footer()).replace('<!--DISCOVER_LINKS-->',discoverLinks).replace(/(<body[^>]*>)/,'$1<p style="text-align:center">Catalogue only · Checkout is disabled.</p>');
  const home=document(shell('index.html')),cart=document(shell('shop.html'));
  for(const p of ['/','/index.html'])add(p,['doc',home]);for(const p of ['/cart','/shop.html'])add(p,['doc',cart]);
  for(const [p] of Object.values(groups).flat())add(p,['doc',document(information(p,{}))]);
  for(const {path:p,inSitemap} of load('rangoutlet-clothing-route-inventory.json').exactServerPaths){if(inSitemap&&!Object.hasOwn(shards[bucket(p)],p))add(p,['doc',document(discovery(p))]);}
  // New published guides are content files, so route them without editing the
  // migration inventory or changing any product, redirect, or commerce route.
  for(const guide of guideRows){const p='/guides/'+guide.slug;if(!Object.hasOwn(shards[bucket(p)],p))add(p,['doc',document(discovery(p))]);}
  // Guide merges: the absorbed guide's URL keeps answering with a 301 to the
  // guide that now carries its content. 'nested' preserves the query string.
  const guideMerges={
    '/guides/checking-loose-stones':'/guides/jewellery-arrival-checklist',
    '/guides/petticoat-length-and-footwear':'/guides/footwear-for-wearing-a-saree',
    '/guides/tangled-dupatta-tassels':'/guides/folding-and-storing-dupattas',
    '/guides/lehenga-waist-and-height-check':'/guides/lehenga-buying-guide',
    '/guides/venue-where-shoes-come-off':'/guides/what-to-wear-indian-wedding',
    '/guides/sample-garment-for-your-tailor':'/guides/ethnic-wear-size-measurement-guide',
    '/guides/kurti-for-a-desk-day':'/guides/kurta-sets-everyday-wear',
    '/guides/mens-kurta-bottom-pairing':'/guides/mens-ethnic-wear-guide',
    '/guides/organising-a-saree-shelf':'/guides/care-and-store-sarees-lehengas-silk',
    '/guides/saree-loose-threads-reverse':'/guides/saree-arrival-checklist',
    '/guides/saree-pallu-tassels':'/guides/saree-fall-and-edging',
    '/guides/net-saree-pallu-length-guide':'/guides/saree-pallu-design-check',
    '/guides/wet-bag-after-rain':'/guides/storing-handbags',
    '/guides/chain-straps-and-delicate-fabric':'/guides/bag-hardware-checklist',
    '/guides/dupatta-and-jewellery-snags':'/guides/pinning-a-dupatta',
    '/guides/choosing-suit-sleeve-length':'/guides/choosing-a-suit-neckline',
    '/guides/embroidery-placement-before-stitching':'/guides/inspecting-unstitched-fabric',
    '/guides/lining-an-unstitched-suit':'/guides/inspecting-unstitched-fabric',
    '/guides/finishing-a-suit-dupatta':'/guides/inspecting-unstitched-fabric',
    '/guides/saree-length-and-width':'/guides/how-to-read-a-saree-listing',
    '/guides/makeup-marks-on-occasion-wear':'/guides/food-spills-on-silk',
    '/guides/perfume-and-deodorant-on-silk':'/guides/food-spills-on-silk',
    '/guides/kurti-sheerness-check':'/guides/kurti-neckline-and-innerwear',
  };
  for(const [from,to] of Object.entries(guideMerges))add(from,['nested',to]);
  for(const piece of pieces)for(const palette of palettes)for(const budget of budgets){const q=new URLSearchParams({piece,palette,budget});add('/quiz?'+q,['doc',document(discovery('/quiz',q))]);}
  // Exact, collision-checked GSC aliases; never expand a brand, locale or product wildcard.
  for(const [p,row] of Object.entries(load('migration-review/gsc-nov/aliases.json')))add(p,row);
  docs.set('/_documents/sitemap.xml',load('server/sitemap.js').sitemap('https://rangoutlet.com'));
  const seed=shards.map(shard=>{const value=JSON.stringify(shard);return {key:'rang:b1:'+hex(value),value};});return {seed,docs,home,discoveryMeta};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const out=path.join(root,'.cache/free-worker'),pub=path.join(out,'public');
  const {seed,docs,home,discoveryMeta}=compile();
  const {preview,published}=load('server/product-paths.js').publication();
  // Neither a hosted build nor a live-mode config may come from the local review switch.
  if(preview&&(process.argv.includes('--hosted')||process.env.RANGOUTLET_ORDERS_MODE==='live'))throw Error('PRODUCT_PAGES=preview is for local review; hosted and live-mode builds publish only what release/product-pages/approval.json approves');
  if(process.argv.includes('--hosted')){
    // Cloudflare's dashboard Git build must never publish: it skips the KV staging
    // the GitHub deploy workflow does. Workers Builds sets WORKERS_CI, and Wrangler
    // names its command in WRANGLER_COMMAND when it runs this build, so only a
    // dashboard `wrangler deploy` or `versions upload` is stopped here.
    if(process.env.WORKERS_CI && ['deploy','versions upload'].includes(process.env.WRANGLER_COMMAND) && process.env.RANG_STAGED_SEED!==hex(JSON.stringify(seed)))throw Error('Production publish blocked: Cloudflare Git builds do not publish this Worker. Set the dashboard Deploy command to node worker/free/build.mjs --hosted, or disconnect the Git build. Only the GitHub deploy workflow publishes.');
    if(process.argv.includes('--require-staged') && process.env.RANG_STAGED_SEED!==hex(JSON.stringify(seed)))throw Error('Production publish blocked: this deploy does not have the staged route seed. For Cloudflare Git Builds use the build-only command node worker/free/build.mjs --hosted instead of npx wrangler deploy. Only the GitHub deploy workflow should publish.');
    // The workflow still stages the complete immutable seed, records
    // RANG_STAGED_SEED, and verifies its receipt before deployment.
    if(protectedDigest(seed)!==PINS[published?'published':'unpublished'])throw Error('Non-guide route seed changed; review and stage through the guarded release workflow');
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
