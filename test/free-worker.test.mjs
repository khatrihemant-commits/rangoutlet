import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';
import {compile} from '../worker/free/build.mjs';import {makeWorker} from '../worker/free/handler.mjs';
const require=createRequire(import.meta.url),{seed,docs,home,discoveryMeta}=compile(),kv=new Map(seed.map(r=>[r.key,r.value])),api=makeWorker(seed.map(r=>r.key),home,discoveryMeta);
const catalog=require('../assets/catalog.json'),byId=new Map(catalog.map(p=>[p.id,p])),{productId,publication}=require('../server/product-paths');
// Product URLs answer only once their publication is approved. Both states are asserted.
const {published}=publication();
const ownPage=async(res,path)=>{assert.equal(res.status,200,path);assert.ok((await res.text()).includes(`<link rel="canonical" href="https://rangoutlet.com${path}">`),path);};
const guideCount=require('../server/guides').length,sitemapCount=(require('../server/sitemap').sitemap('https://rangoutlet.com').match(/<loc>/g)||[]).length;
const env={ROUTING_MODE:'production',ROUTES:{get:key=>kv.get(key)??null},ASSETS:{fetch:req=>{const p=new URL(req.url).pathname;if(p==='/llms.txt')return new Response(fs.readFileSync(new URL('../llms.txt',import.meta.url),'utf8'),{status:200,headers:{'Content-Type':'text/plain; charset=utf-8'}});return new Response(docs.get(p)||null,{status:docs.has(p)?200:404,headers:{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':'application/xml'}})}}};
const get=(path,host='rangoutlet.com',opts={},bindings=env)=>api.fetch(new Request('https://'+host+path,opts),bindings);
const jsonld=html=>[...html.matchAll(new RegExp('<script type="application/ld[+]json">([\\s\\S]*?)</script>','gi'))].map(m=>JSON.parse(m[1]));
const rows=f=>fs.readFileSync(new URL('../migration-review/batch1/'+f,import.meta.url),'utf8').trimEnd().split('\n').map(JSON.parse);
test('free Worker: entire batch and both authorities, valid tracking only',async()=>{
  assert.equal(seed.length,64); const all=rows('candidate-routes.jsonl');assert.equal(all.length,3741);
  for(const r of all)for(const host of ['rangoutlet.com','www.rangoutlet.com'])for(const q of ['','?utm_source=test&gclid=x']){const res=await get(r.sourcePath+q,host);assert.equal(res.status,301);assert.equal(res.headers.get('Location'),r.candidateDestination);}
  for(const q of ['?','?variant=123','?utm_source=x&variant=123','?bad=x','/'])assert.equal((await get(all[0].sourcePath+q)).status,404);
  for(const r of rows('excluded-missing.jsonl'))assert.equal((await get(r.sourcePath)).status,404);
});
test('free Worker clothing identities, redirects, exclusions and held API',async()=>{
  const ownership=require('../rangoutlet-historical-clothing-ownership.json');
  assert.equal(ownership.approvedRows,0);assert.equal(ownership.deployable,false);
  // Published with owner approval: each recorded URL shows its own piece; archived ones stay unindexed.
  for(const h of ownership.clothingHandles){
    const res=await get(h.shopifyPath);if(!published){assert.equal(res.status,404,h.shopifyPath);continue;}
    const html=await res.text();assert.equal(res.status,200,h.shopifyPath);
    assert.ok(html.includes(`data-catalog-id="${h.catalogId}"`)&&html.includes(`<link rel="canonical" href="https://rangoutlet.com${h.shopifyPath}">`),h.shopifyPath);
    assert.equal(res.headers.get('x-robots-tag'),byId.get(h.catalogId).status==='active'?null:'noindex, follow',h.shopifyPath);
  }
  for(const c of require('../rangoutlet-historical-clothing-collections.json').collections){assert.equal((await get(c.path)).status,404);for(const m of c.members){const on=c.restoration==='isolated_preview_same_path',q='?variant=unverified%2B1',res=await get(m.path+q);assert.equal(res.status,on?301:404);if(on){assert.equal(res.headers.get('Location'),'/products/'+m.handle+q);const end=await get(res.headers.get('Location'));if(published)await ownPage(end,'/products/'+m.handle);else assert.equal(end.status,404,m.path);}}}
  assert.deepEqual((await (await get('/api/shop')).json()).providers,{demo:false,stripe:false,paypal:false});assert.equal((await get('/api/checkout',undefined,{method:'POST'})).status,503);
  for(const p of ['/unknown','/collections','/collections/all','/_documents/hidden.html','/products/no-match'])assert.equal((await get(p)).status,404);
});
test('SEO crawl controls: apex canonicals, homepage description, private noindex, sitemap and llms',async()=>{
  const homePage=await get('/','www.rangoutlet.com');const homeText=await homePage.text();
  assert.equal(homePage.status,200);assert.match(homeText,/<link rel="canonical" href="https:\/\/rangoutlet\.com\/">/);assert.match(homeText,/<meta name="description" content="Explore RangOutlet/);assert.match(homePage.headers.get('link'),/https:\/\/rangoutlet\.com\/>; rel="canonical"/);
  const jsonld=JSON.parse(homeText.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);assert.equal(jsonld['@type'],'WebSite');assert.equal(jsonld.url,'https://rangoutlet.com/');assert.equal(jsonld.aggregateRating,undefined);
  const policy=await get('/about');assert.match(await policy.text(),/<link rel="canonical" href="https:\/\/rangoutlet\.com\/about">/);
  const head=await get('/about','rangoutlet.com',{method:'HEAD'});assert.equal(head.status,200);assert.match(head.headers.get('link'),/\/about>;/);
  for(const p of ['/cart','/shop.html']){const r=await get(p);assert.equal(r.headers.get('x-robots-tag'),'noindex, follow');assert.equal(r.headers.get('link'),null);}
  for(const p of ['/checkout','/receipt']){const r=await get(p);assert.equal(r.status,503);assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');}
  assert.equal((await get('/quiz?piece=any')).headers.get('x-robots-tag'),'noindex, follow');
  const robots=await (await get('/robots.txt')).text();assert.match(robots,/Allow: \/\nSitemap: https:\/\/rangoutlet\.com\/sitemap\.xml/);
  const sitemap=await (await get('/sitemap.xml')).text();assert.match(sitemap,/https:\/\/rangoutlet\.com\/guides/);assert.doesNotMatch(sitemap,/\/cart|\/receipt|\/checkout/);
  // Published: exactly the active pieces, once each; the loop below fetches every one. Otherwise none.
  if(published)assert.deepEqual([...sitemap.matchAll(/<loc>https:\/\/rangoutlet\.com(\/products\/[^<]*)<\/loc>/g)].map(m=>productId(m[1])).sort(),catalog.filter(p=>p.status==='active').map(p=>p.id).sort());
  else assert.doesNotMatch(sitemap,/\/products\//);
  const listed=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname);assert.equal(listed.length,sitemapCount);
  for(const p of listed){const page=await get(p);assert.equal(page.status,200,p);const body=await page.text();assert.match(body,/<title>[^<]+<\/title>/,p);assert.ok(body.includes(`<link rel="canonical" href="https://rangoutlet.com${p}">`),p);assert.match(body,/<meta\s+name="description"/i,p);}
  assert.match(await (await get('/llms.txt')).text(),/Public discovery pages/);
  for(const path of ['/products.json','/reviews.xml','/product-feed.xml','/reviews-feed.xml'])assert.equal((await get(path)).status,404,path);
  const preview={...env,ROUTING_MODE:'review',REVIEW_PASSWORD:'fixture-review-only-password'};const auth={headers:{authorization:'Basic '+btoa('review:'+preview.REVIEW_PASSWORD)}};
  assert.match(await (await get('/robots.txt','batch-preview-rangoutlet.khatrihemant.workers.dev',auth,preview)).text(),/Disallow: \/\n/);
});
test('discovery hubs and guide pages emit visible matching breadcrumbs and truthful ItemLists',async()=>{
  for(const [path,expected] of [['/guides',guideCount],['/brands',44]]){
    const response=await get(path),html=await response.text(),schemas=jsonld(html);
    const breadcrumb=schemas.find(s=>s['@type']==='BreadcrumbList'),list=schemas.find(s=>s['@type']==='ItemList');
    assert.equal(response.status,200);assert.ok(html.includes('aria-label="Breadcrumb"'));
    assert.ok(breadcrumb);assert.ok(list);assert.equal(list.numberOfItems,expected);assert.equal(list.itemListElement.length,expected);
    assert.deepEqual(breadcrumb.itemListElement.map(x=>x.name),['Home',path==='/guides'?'Guides':'Brands']);
    assert.doesNotMatch(JSON.stringify(schemas),/FAQPage|AggregateRating|Review|availability|"@type":"Product"/);
  }
  const sitemap=await (await get('/sitemap.xml')).text(),paths=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname);
  const guidePath=paths.find(p=>p.startsWith('/guides/')),brandPath=paths.find(p=>p.startsWith('/brands/'));
  for(const path of [guidePath,brandPath]){
    const html=await (await get(path)).text(),schemas=jsonld(html),crumb=schemas.find(s=>s['@type']==='BreadcrumbList'),list=schemas.find(s=>s['@type']==='ItemList');
    assert.ok(html.includes('aria-label="Breadcrumb"'));assert.ok(crumb);assert.ok(list);
    assert.equal(crumb.itemListElement.length,3);assert.equal(crumb.itemListElement.at(-1).item,'https://rangoutlet.com'+path);
    assert.ok(list.itemListElement.length>0);assert.ok(list.itemListElement.every(x=>published?x.url.startsWith('https://rangoutlet.com/products/')&&byId.has(productId(new URL(x.url).pathname)):x.url.startsWith('https://rangoutlet.com/#p')));
    assert.doesNotMatch(JSON.stringify(schemas),/FAQPage|AggregateRating|Review|availability|"@type":"Product"/);
  }
  const routes=require('../rangoutlet-clothing-route-inventory.json');assert.deepEqual(routes.locales.localePrefixedPaths,[]);
  for(const path of paths){const html=await (await get(path)).text();assert.doesNotMatch(html,/<link[^>]+hreflang=/i);}
});
test('Worker adds relevant guide and brand cross-links without inventory claims',async()=>{
  const sitemap=await (await get('/sitemap.xml')).text(),paths=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname);
  const match=(guide,type)=>guide.match.some(part=>type.includes(part));
  for(const path of paths.filter(p=>p.startsWith('/guides/'))){
    const guide=discoveryMeta.guides.find(row=>path==='/guides/'+row.slug),html=await (await get(path)).text();assert.ok(guide);
    const brandNav=html.match(/<nav class="related-links" aria-label="Related catalogue labels">([\s\S]*?)<\/nav>/),guideNav=html.match(/<nav class="related-links" aria-label="Related shopping guides">([\s\S]*?)<\/nav>/);
    const brandSlugs=[...(brandNav?.[1]||'').matchAll(/href="\/brands\/([a-z0-9-]+)"/g)].map(m=>m[1]);
    const siblingSlugs=[...(guideNav?.[1]||'').matchAll(/href="\/guides\/([a-z0-9-]+)"/g)].map(m=>m[1]);
    assert.ok(brandSlugs.length>0&&brandSlugs.length<=3,path);assert.ok(siblingSlugs.length>0&&siblingSlugs.length<=3,path);
    for(const slug of brandSlugs){const brand=discoveryMeta.brands.find(row=>row.slug===slug);assert.ok(brand);assert.ok(brand.activeTypes.some(type=>match(guide,type)));}
    for(const slug of siblingSlugs){const sibling=discoveryMeta.guides.find(row=>row.slug===slug);assert.ok(sibling&&sibling.slug!==guide.slug);assert.ok(discoveryMeta.activeTypes.some(type=>match(guide,type)&&match(sibling,type)));}
    assert.doesNotMatch(brandNav?.[0]||'',/in stock|available now/i);
  }
  for(const path of paths.filter(p=>p.startsWith('/brands/'))){
    const brand=discoveryMeta.brands.find(row=>path==='/brands/'+row.slug),html=await (await get(path)).text();assert.ok(brand);
    const nav=html.match(/<nav class="related-links" aria-label="Related shopping guides">([\s\S]*?)<\/nav>/),slugs=[...(nav?.[1]||'').matchAll(/href="\/guides\/([a-z0-9-]+)"/g)].map(m=>m[1]);
    assert.ok(slugs.length<=3,path);
    for(const slug of slugs){const guide=discoveryMeta.guides.find(row=>row.slug===slug);assert.ok(guide);assert.ok(brand.activeTypes.some(type=>match(guide,type)));}
  }
});
test('tracking remains absent by default and no enhanced-conversion identifiers are added',()=>{
  const files=['index.html','shop.html','assets/site.js','assets/shop.js','assets/bag.js','assets/product-gallery.js','server/discovery.js','server/information.js','worker/free/handler.mjs'];
  const source=files.map(f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8')).join('\n');
  assert.doesNotMatch(source,/gtag|googletagmanager|google-analytics|googleadservices|doubleclick|fbq\s*\(|enhanced.?conversions/i);
});
test('free Worker fails closed: wrong host, absent/corrupt KV, staging without authentication',async()=>{
  const path=rows('candidate-routes.jsonl')[0].sourcePath,host='rangoutlet.khatrihemant.workers.dev';
  assert.equal((await get(path,'other.invalid')).status,421);
  for(const val of [null,'{}'])assert.equal((await get(path,host,{}, {...env,ROUTES:{get:()=>val}})).status,503);
  assert.equal((await get(path,host,{}, {...env,ROUTING_MODE:'review'})).status,503);
  const preview={...env,ROUTING_MODE:'review',REVIEW_PASSWORD:'fixture-not-real-password'};
  assert.equal((await get('/assets/site.js',host,{},preview)).status,401);
  const r=await get(path,host,{headers:{authorization:'Basic '+btoa('review:'+preview.REVIEW_PASSWORD)}},preview);assert.equal(r.status,301);assert.ok(r.headers.has('x-robots-tag'));
});
test('private version previews only target the separate rangoutlet service',async()=>{
  const review={...env,ROUTING_MODE:'review',REVIEW_PASSWORD:'test-fixture-password-0001'};
  const opts={headers:{authorization:'Basic '+btoa('review:'+review.REVIEW_PASSWORD)}};
  const h='batch1-review-rangoutlet.khatrihemant.workers.dev';
  assert.equal((await get('/api/shop',h,{},review)).status,401);
  assert.equal((await get('/api/shop',h,opts,review)).status,200);
  for(const wrong of ['rangoutlet-store.khatrihemant.workers.dev','batch1-review-rangoutlet-store.khatrihemant.workers.dev'])assert.equal((await get('/api/shop',wrong,opts,review)).status,421);
});
test('Buy now query serves an unavailable page or the configured checkout shell on both storefront hosts',async()=>{
 for(const host of ['rangoutlet.com','www.rangoutlet.com']){
  const off=await get('/checkout?buy=1',host);assert.equal(off.status,503);assert.match(await off.text(),/View your bag/);
  const on=await get('/checkout?buy=1',host,{}, {...env,CHECKOUT_MODE:'live',ORDERS_API:{}});assert.equal(on.status,200);assert.match(await on.text(),/assets\/shop\.js/);
 }
});
test('cart loads on apex and www with and without orders service',async()=>{
 for(const host of ['rangoutlet.com','www.rangoutlet.com']) for(const bindings of [env,{...env,CHECKOUT_MODE:'live',ORDERS_API:{fetch:()=>{throw Error('offline')}}}]){
  const cart=await get('/cart',host,{},bindings);assert.equal(cart.status,200);assert.match(await cart.text(),/Your shopping bag/);
 }
});

test('upgrading the original routing KV restores both home URLs without replacing rollback keys',async()=>{
 const {execFileSync}=await import('node:child_process');
 const {missingEntries}=await import('../worker/free/seed-missing.mjs');
 const original=JSON.parse(execFileSync('unzip',['-p','rangoutlet-batch1-kv-seed.zip','seed.json'],{maxBuffer:2e6}));
 const store=new Map(original.map(r=>[r.key,r.value]));
 const bindings={...env,ROUTES:{get:k=>store.get(k)??null}};
 const missing=()=>missingEntries(seed,Array.from(store.keys(),name=>({name})));
 for(const host of ['rangoutlet.com','www.rangoutlet.com'])for(const path of ['/','/index.html']){
  const r=await get(path,host,{}, {...bindings,ROUTES:{get(){throw Error('offline')}}});
  assert.equal(r.status,200);const expected=docs.get(home).replace('</head>','<link rel="canonical" href="https://rangoutlet.com/"><meta name="description" content="Explore RangOutlet’s collection of Indian clothing, textiles and adornments, with shopping guides, brand pages, and a style finder."><script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"RangOutlet","url":"https://rangoutlet.com/","inLanguage":"en"}</script></head>');assert.equal(await r.text(),expected);
 }
 assert.equal((await get('/','rangoutlet.khatrihemant.workers.dev',{}, {...env,ROUTING_MODE:'review',REVIEW_PASSWORD:'test-private-review-1234'})).status,401);
 for(const {key,value} of missing())store.set(key,value);
 for(const host of ['rangoutlet.com','www.rangoutlet.com'])for(const path of ['/','/index.html']){
  const r=await get(path,host,{},bindings);assert.equal(r.status,200);assert.match(await r.text(),/RangOutlet/);
 }
 assert.deepEqual(missing(),[]);
 for(const {key,value} of original)assert.equal(store.get(key),value);
});

const patterns=new Map(fs.readFileSync(new URL('../migration-review/gsc-nov/pattern-routes.jsonl',import.meta.url),'utf8').trimEnd().split('\n').map(line=>{const r=JSON.parse(line);return [r.sourcePath,r];}));

test('GSC aliases are exact, keep local clothing queries and use reviewed destination/SKU pairs',async()=>{
 const aliases=require('../migration-review/gsc-nov/aliases.json');
 const checked=new Set(rows('candidate-routes.jsonl').map(r=>r.candidateDestination));
 for(const [p,[kind,to]] of Object.entries(aliases)){
  if(kind==='perfume')assert.ok(checked.has(to)||patterns.get(p)?.candidateDestination===to);else assert.equal(kind,'nested');
  for(const host of ['rangoutlet.com','www.rangoutlet.com']){
   for(const [suffix,method] of [['','GET'],['?utm_source=google','HEAD'],['?variant=123','GET']]){
    const res=await get(p+suffix,host,{method});
    if(kind==='perfume' && suffix.includes('variant')){assert.equal(res.status,404);continue;}
    assert.equal(res.status,301);assert.equal(res.headers.get('location'),to+(kind==='nested'?suffix:''));
   }
   if(kind==='nested'){const end=await get(to,host);if(published)await ownPage(end,to);else assert.equal(end.status,404,to);}
  }
 }
 for(const p of ['/brand/calvin-klein','/shop/womens-perfume','/fr/products/bogart-cologne-by-jacques-bogart-eau-de-toilette-spray-tester','/products/calvin-klein-ck-be-by-calvin-klein-3-4-oz'])assert.equal((await get(p)).status,404);
 for(const p of ['/','/faq'])assert.equal((await get(p)).status,200);
 const kurti=await get('/products/black-embroidered-voile-kurti');assert.equal(kurti.status,published?200:404);if(published)assert.ok((await kurti.text()).includes('data-catalog-id="p418"'));
});

test('second GSC report: every row reconciled, exact identities only, holds never receive a new redirect',async()=>{
 const {parse}=require('csv-parse/sync');
 const report=file=>parse(fs.readFileSync(new URL('../migration-review/gsc-nov/'+file,import.meta.url)),{columns:true});
 const input=report('supplement.csv'),review=report('supplement-review.csv');
 assert.deepEqual(review.map(({url,last_crawled})=>({url,last_crawled})),input);
 const aliases=require('../migration-review/gsc-nov/aliases.json');
 const checked=new Set(rows('candidate-routes.jsonl').map(r=>JSON.stringify([r.expectedSku,r.candidateDestination])));
 for(const r of review){
  const {pathname,search}=new URL(r.url);
  if(r.decision.startsWith('perfume alias')){
   assert.ok(checked.has(JSON.stringify([r.expected_sku,r.destination_or_candidate])));
   assert.deepEqual(aliases[pathname],['perfume',r.destination_or_candidate]);
  }else if(r.decision.startsWith('pattern alias:')){
   assert.deepEqual(aliases[pathname],['perfume',r.destination_or_candidate]);
   assert.equal(patterns.get(pathname)?.expectedSku,r.expected_sku);
  }else if(r.decision==='clothing alias')assert.deepEqual(aliases[pathname],['nested',r.destination_or_candidate]);
  else{
   assert.ok(!Object.hasOwn(aliases,pathname));
   if(r.decision.startsWith('hold:'))for(const host of ['rangoutlet.com','www.rangoutlet.com']){
    const res=await get(pathname+search,host);assert.equal(res.status,404,r.url);assert.equal(res.headers.get('Location'),null);
   }
  }
 }
});


test('pattern aliases partition the original queue by exact source, expected SKU and catalog size',async()=>{
 const {parse}=require('csv-parse/sync');
 const read=name=>fs.readFileSync(new URL('../migration-review/gsc-nov/'+name,import.meta.url),'utf8');
 const before=new Map(read('before-pattern.jsonl').trimEnd().split('\n').map(l=>{const r=JSON.parse(l);return [r.sourcePath,r];}));
 const pending=new Set(read('pending-products.jsonl').trimEnd().split('\n').map(l=>JSON.parse(l).sourcePath));
 const rejected=new Set(read('live-rejected.jsonl').trimEnd().split('\n').map(l=>JSON.parse(l).sourcePath));
 assert.equal(rejected.size,14);
 const aliases=require('../migration-review/gsc-nov/aliases.json');
 assert.equal(patterns.size,571);assert.equal(pending.size,35);assert.equal(before.size,patterns.size+pending.size);
 for(const r of parse(read('brand-pattern-review.csv'),{columns:true})){
  const p=r.source_path;
  assert.equal(before.get(p).expectedSku,r.expected_sku);
  if(r.selection!=='held'){
   if(r.selection==='full name and SKU'){
    assert.equal(r.name_pair_count,'1');assert.equal(r.sku_target_count,'1');assert.notEqual(r.triage,'one archived SKU');
   }else{
    assert.equal(r.selection,'brand and size');assert.equal(r.triage,'one archived SKU');
    assert.equal(r.matching_archived_skus,r.expected_sku);assert.ok(r.archived_size_slug);
   }
   assert.deepEqual(patterns.get(p),before.get(p));assert.ok(!pending.has(p));
   assert.deepEqual(aliases[p],['perfume',before.get(p).candidateDestination]);
  }else{
   assert.ok(pending.has(p));assert.ok(!Object.hasOwn(aliases,p));
   assert.equal(r.selection_note==='live gate rejected on this revision',rejected.has(p));
   for(const host of ['rangoutlet.com','www.rangoutlet.com'])assert.equal((await get(p,host)).status,404);
  }
 }
});
test('merged guide URLs 301 to the guide that absorbed them, query preserved, out of the sitemap',async()=>{
  const merges={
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
  const sitemap=await (await get('/sitemap.xml')).text();
  for(const [from,to] of Object.entries(merges)){
    const res=await get(from+'?utm_source=test');
    assert.equal(res.status,301,from);
    assert.equal(res.headers.get('Location'),to+'?utm_source=test',from);
    assert.equal((await get(to)).status,200,to);
    assert.ok(!sitemap.includes(`<loc>https://rangoutlet.com${from}</loc>`),from+' left the sitemap');
  }
});
