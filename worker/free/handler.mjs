import {modeFor, forward} from './orders-link.mjs';
import {handleAdmin, publishNextShort} from './admin.mjs';
import {bucket, quizPath} from './shared.mjs';
import trackingOnly from '../../release/batch1/tracking.cjs';

const service='rangoutlet.khatrihemant.workers.dev';
const versionHost=/^[a-z0-9-]+-rangoutlet\.khatrihemant\.workers\.dev$/;
const enc=new TextEncoder();
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
const decodeText=value=>String(value||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&#x27;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/\s+/g,' ').trim();
const escapeHTML=value=>String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeJSON=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
function pageHeading(html){return decodeText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]||'');}
function linkedItems(html,pattern,labelPattern){
  const rows=[];
  for(const match of html.matchAll(pattern)){
    const href=match[1],inner=match[2],label=decodeText(inner.match(labelPattern)?.[1]||'');
    if(!label)continue;
    const url=new URL(href,'https://rangoutlet.com');
    if(url.origin!=='https://rangoutlet.com')continue;
    rows.push({name:label,url:url.href});
  }
  return rows;
}
function relatedDiscoveryLinks(path,meta){
  if(!meta?.guides?.length||!meta?.brands?.length)return '';
  const guideMatch=(guide,type)=>guide.match.some(part=>type.includes(part));
  const section=(label,rows,kind)=>rows.length?`<nav class="related-links" aria-label="${label}"><h2>${label}</h2><ul>${rows.map(row=>`<li><a href="/${kind}/${row.slug}">${escapeHTML(row.name)}</a></li>`).join('')}</ul></nav>`:'';
  const guidePath=path.match(/^\/guides\/([^/]+)$/);
  if(guidePath){
    const guide=meta.guides.find(item=>item.slug===guidePath[1]);if(!guide)return '';
    const brands=meta.brands.map(brand=>({slug:brand.slug,name:brand.name,count:brand.activeTypes.filter(type=>guideMatch(guide,type)).length})).filter(row=>row.count>0).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).slice(0,3);
    const siblings=meta.guides.map(item=>({slug:item.slug,name:item.title,count:meta.activeTypes.filter(type=>guideMatch(guide,type)&&guideMatch(item,type)).length})).filter(row=>row.count>0&&row.slug!==guide.slug).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).slice(0,3);
    return section('Related catalogue labels',brands,'brands')+section('Related shopping guides',siblings,'guides');
  }
  const brandPath=path.match(/^\/brands\/([^/]+)$/);
  if(brandPath){
    const brand=meta.brands.find(item=>item.slug===brandPath[1]);if(!brand)return '';
    const guides=meta.guides.map(item=>({slug:item.slug,name:item.title,count:brand.activeTypes.filter(type=>guideMatch(item,type)).length})).filter(row=>row.count>0).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).slice(0,3);
    return section('Related shopping guides',guides,'guides');
  }
  return '';
}
function pageSchemas(path,html){
  const family=path==='/guides'||path.startsWith('/guides/')?'guides':path==='/brands'||path.startsWith('/brands/')?'brands':null;
  if(!family)return [];
  const title=pageHeading(html),base='/'+family,section=family==='guides'?'Guides':'Brands';
  const crumbs=[{name:'Home',url:'https://rangoutlet.com/'},{name:section,url:'https://rangoutlet.com'+base}];
  if(path!==base)crumbs.push({name:title,url:'https://rangoutlet.com'+path});
  const breadcrumb={'@context':'https://schema.org','@type':'BreadcrumbList','itemListElement':crumbs.map((c,i)=>({'@type':'ListItem',position:i+1,name:c.name,item:c.url}))};
  let rows=[];
  if(path===base){
    const prefix=base+'/';
    const pattern=new RegExp(`<a\\b[^>]*href=["'](${prefix}[a-z0-9-]+)["'][^>]*>([\\s\\S]*?)<\\/a>`,'gi');
    rows=linkedItems(html,pattern,family==='guides'?/<h2\b[^>]*>([\s\S]*?)<\/h2>/i:/<strong\b[^>]*>([\s\S]*?)<\/strong>/i);
  }else{
    const pattern=/<a\b[^>]*class=["'][^"']*\bpiece-card\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    rows=linkedItems(html,pattern,/<strong\b[^>]*>([\s\S]*?)<\/strong>/i);
  }
  const schemas=[breadcrumb];
  // Mirror only rendered links; ItemList entries make no stock or sale-eligibility assertion.
  if(rows.length)schemas.push({'@context':'https://schema.org','@type':'ItemList','name':path===base?section:(family==='guides'?'Related catalogue pieces':title),'numberOfItems':rows.length,'itemListElement':rows.map((row,i)=>({'@type':'ListItem',position:i+1,name:row.name,url:row.url}))});
  return schemas;
}
function addDiscoverySemantics(path,html,discoveryMeta){
  if(!path.startsWith('/guides')&&!path.startsWith('/brands'))return html;
  const related=relatedDiscoveryLinks(path,discoveryMeta);
  if(related)html=html.replace(/<\/main>/i,`${related}</main>`);
  const title=pageHeading(html),family=path.startsWith('/guides')?'guides':'brands',section=family==='guides'?'Guides':'Brands';
  const crumb=path==='/'+family
    ? `<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> / <span aria-current="page">${section}</span></nav>`
    : `<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/${family}">${section}</a> / <span aria-current="page">${escapeHTML(title)}</span></nav>`;
  if(!/aria-label=["']Breadcrumb["']/i.test(html))html=html.replace(/(<main\b[^>]*>)/i,`$1${crumb}`);
  for(const schema of pageSchemas(path,html)){
    if(!html.includes(`"@type":"${schema['@type']}"`))html=html.replace(/<\/head>/i,`<script type="application/ld+json">${safeJSON(schema)}</script></head>`);
  }
  return html;
}

export function makeWorker(keys,homeDocument,discoveryMeta) {
  return {
    async fetch(req,env){
      const url=new URL(req.url),host=url.host,preview=env.ROUTING_MODE!=='production' || host===service || versionHost.test(host);
      const reply=(status,text='',headers={})=>new Response(req.method==='HEAD'?null:text,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(preview?{'X-Robots-Tag':'noindex, nofollow'}:{}),...headers}});
      
      if(host!==service&&!versionHost.test(host)&&!(!preview && ['rangoutlet.com','www.rangoutlet.com'].includes(host)))return reply(421);
      
      const adminReply=await handleAdmin(req,env); if(adminReply)return adminReply;
      
      // Version preview and workers.dev must not be an unauthenticated staging bypass.
      const p=url.pathname,i=req.url.indexOf('?'),q=i<0?null:req.url.slice(i+1);
      const cfg=env.ORDERS_API && env.CHECKOUT_MODE===(preview?'test':'live') && modeFor(url)===env.CHECKOUT_MODE;
      
      // Only the two signature-verified callbacks bypass interactive preview login.
      const callback=cfg && req.method==='POST' && ['/api/webhooks/stripe','/api/webhooks/paypal'].includes(p);
      
      if(preview&&!callback){
        if(!env.REVIEW_PASSWORD || env.REVIEW_PASSWORD.length<20)return reply(503,'Private review is not configured.');
        const provided=req.headers.get('Authorization')||'';
        if(!provided.startsWith('Basic ') || await sha(provided)!==await sha('Basic '+btoa('review:'+env.REVIEW_PASSWORD)))return reply(401,'Private review',{'WWW-Authenticate':'Basic realm="Private routing review"'});
      }
      
      // Forward payment gateway requests to the Orders API service binding
      if(cfg && p.startsWith('/api/'))return forward(req,env,url,reply);
      
      // If checkout is disabled (cfg is null), return 503 for payment routes
      if(p==='/api/checkout'||p==='/api/order'||p.startsWith('/api/webhooks/'))return reply(503,'{"error":"Checkout and order processing are disabled."}',{'Content-Type':'application/json'});
      
      if(!['HEAD','GET'].includes(req.method))return reply(405,'',{'Allow':'GET, HEAD'});
      
      if(p==='/api/shop')return reply(200,JSON.stringify({providers:{demo:false,stripe:false,paypal:false},shipping:0,taxes:{},states:[]}),{'Content-Type':'application/json'});
      
      if(!cfg && (p==='/checkout'||p==='/receipt'))return reply(503,'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Checkout unavailable · RangOutlet</title><main><h1>Checkout currently unavailable</h1><p>RangOutlet is not accepting online orders right now.</p><p><a href="/cart">View your bag</a> · <a href="/">Continue browsing</a></p></main></html>',{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow'});
      
      if(p==='/robots.txt')return reply(200,preview?'User-agent: *\nDisallow: /\n':'User-agent: *\nAllow: /\nSitemap: https://rangoutlet.com/sitemap.xml\n',{'Content-Type':'text/plain'});
      
      // Never forward request headers, secrets, cookies or queries to a destination or asset.
      async function asset(internal,expected=false,indexable=false,noindex=false){
        const r=await env.ASSETS.fetch(new Request(new URL(internal,url.origin),{method:req.method}));
        if(r.status!==200)return reply(expected?503:404);
        const headers=new Headers(r.headers);headers.set('Referrer-Policy','no-referrer');
        const privatePage=['/cart','/shop.html','/checkout','/receipt'].includes(p);
        const queryPage=p==='/quiz'&&url.search.length>0;
        if(preview){headers.set('Cache-Control','private, no-store');headers.set('X-Robots-Tag','noindex, nofollow');}
        else if(privatePage||queryPage||noindex)headers.set('X-Robots-Tag','noindex, follow');
        const htmlResponse=r.headers.get('Content-Type')?.includes('text/html');
        const replaceCheckoutNotice=cfg&&['/','/index.html','/cart','/shop.html','/checkout','/receipt'].includes(p);
        const decorateIndexable=!preview&&indexable&&!privatePage;
        let html='';
        let bodyRead=false;
        let bodyChanged=false;
        if(htmlResponse&&req.method!=='HEAD'&&(replaceCheckoutNotice||decorateIndexable)){
          html=await r.text();
          bodyRead=true;
          const originalHtml=html;
          if(replaceCheckoutNotice)html=html.replace('Catalogue only · Checkout is disabled.',env.CHECKOUT_MODE==='test'?'Test checkout · No real payments.':'Secure checkout · Stripe or PayPal');
          if(decorateIndexable){
            const canonicalPath=p==='/index.html'?'/':p;
            html=addDiscoverySemantics(canonicalPath,html,discoveryMeta);
            const canonical='https://rangoutlet.com'+canonicalPath;
            if(!/rel=["']canonical["']/i.test(html))html=html.replace(/<\/head>/i,`<link rel="canonical" href="${canonical}"></head>`);
            if(canonicalPath==='/'&&!/<meta\s+name=["']description["']/i.test(html))html=html.replace(/<\/head>/i,'<meta name="description" content="Explore RangOutlet’s collection of Indian clothing, textiles and adornments, with shopping guides, brand pages, and a style finder."></head>');
            if(canonicalPath==='/'&&!/application\/ld\+json/i.test(html))html=html.replace(/<\/head>/i,'<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"RangOutlet","url":"https://rangoutlet.com/","inLanguage":"en"}</script></head>');
          }
          bodyChanged=html!==originalHtml;
        }
        if(indexable&&!preview&&!privatePage)headers.set('Link',`<https://rangoutlet.com${p==='/index.html'?'/':p}>; rel="canonical"`);
        if(bodyChanged)for(const h of ['content-length','content-encoding','etag','last-modified'])headers.delete(h);
        return new Response(req.method==='HEAD'?null:(bodyRead?html:r.body),{status:200,headers});
      }
      
      try {
        // The build pins the real home document from this same asset deployment.
        // Only these two known routes may skip KV (never fall back on a lookup miss).
        if(homeDocument && (p==='/' || p==='/index.html'))return await asset(homeDocument,true,true);
        if(p==='/llms.txt')return await asset('/llms.txt',true);
        if(p==='/favicon.ico')return await asset('/assets/favicon.ico');
        if(p.startsWith('/assets/')||p.startsWith('/images/')){
          if(/%2f|%5c|%2e/i.test(p))return reply(404);
          return await asset(p);
        }
        if(p==='/sitemap.xml')return await asset('/_documents/sitemap.xml',true);
        if(!/^\/[a-z0-9./-]*$/.test(p)||p.includes('..')||p.includes('//')||p.startsWith('/_'))return reply(404);
        
        const path=p==='/quiz'?quizPath(url.searchParams):(cfg && ['/checkout','/receipt'].includes(p)?'/cart':p);
        const key=keys[bucket(path)],data=await env.ROUTES.get(key);
        
        // Content-addressed keys: stale, partial, missing or corrupted seeds fail closed.
        if(data===null || ('rang:b1:'+await sha(data))!==key)return reply(503,'Route store unavailable.');
        
        const table=JSON.parse(data),row=Object.hasOwn(table,path)?table[path]:null;
        if(!row)return reply(404);
        
        const [kind,to,variantDoc]=row;
        if(kind==='perfume')return q===null||trackingOnly(q)?reply(301,'',{Location:to}):reply(404);
        if(kind==='nested')return reply(301,'',{Location:to+(q===null?'':'?'+q)});
        // Historical product reservations are not approved public route inventory.
        // Keep their documents unreachable even if an older immutable KV seed contains them.
        // Approved product pages arrive as 'doc' (active) or 'archive' (noindex) rows.
        if(kind==='product'||kind==='collection')return reply(404);
        
        return await asset(variantDoc&&url.searchParams.has('variant')?variantDoc:to,true,kind==='doc',kind==='archive');
      } catch {
        return reply(503,'Preview or route storage unavailable.');
      }
    },
    async scheduled(controller,env,ctx){ 
      const result=await publishNextShort(env); 
      console.log(JSON.stringify({event:'shorts.scheduled',cron:controller.cron,...result.body,status:result.status})); 
      if(!result.body.ok)throw new Error(result.body.error||'Scheduled publish failed'); 
    }
  };
}
