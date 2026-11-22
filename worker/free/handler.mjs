import {modeFor, forward} from './orders-link.mjs';
import {handleAdmin, publishNextShort} from './admin.mjs';
import {bucket, quizPath} from './shared.mjs';
import trackingOnly from '../../release/batch1/tracking.cjs';

const service='rangoutlet.khatrihemant.workers.dev';
const versionHost=/^[a-z0-9-]+-rangoutlet\.khatrihemant\.workers\.dev$/;
const enc=new TextEncoder();
const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text))),v=>v.toString(16).padStart(2,'0')).join('');

export function makeWorker(keys,homeDocument) {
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
        if(!provided.startsWith('Basic ') || await sha(provided)!==await sha('Basic '+btoa('review:'+env.REVIEW_PASSWORD)))return reply(401,'Private review',{'WWW-Authenticate':'Basic realm=\"Private routing review\"'});
      }
      
      // Forward payment gateway requests to the Orders API service binding
      if(cfg && p.startsWith('/api/'))return forward(req,env,url,reply);
      
      // If checkout is disabled (cfg is null), return 503 for payment routes
      if(p==='/api/checkout'||p==='/api/order'||p.startsWith('/api/webhooks/'))return reply(503,'{\"error\":\"Checkout and order processing are disabled.\"}',{'Content-Type':'application/json'});
      
      if(!['HEAD','GET'].includes(req.method))return reply(405,'',{'Allow':'GET, HEAD'});
      
      if(p==='/api/shop')return reply(200,JSON.stringify({providers:{demo:false,stripe:false,paypal:false},shipping:0,taxes:{},states:[]}),{'Content-Type':'application/json'});
      
      if(!cfg && (p==='/checkout'||p==='/receipt'))return reply(503,'<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Checkout unavailable · RangOutlet</title><main><h1>Checkout currently unavailable</h1><p>RangOutlet is not accepting online orders right now.</p><p><a href=\"/cart\">View your bag</a> · <a href=\"/\">Continue browsing</a></p></main></html>',{'Content-Type':'text/html; charset=utf-8'});
      
      if(p==='/robots.txt')return reply(200,preview?'User-agent: *\\nDisallow: /\\n':'User-agent: *\\nAllow: /\\nSitemap: https://rangoutlet.com/sitemap.xml\\n',{'Content-Type':'text/plain'});
      
      // Never forward request headers, secrets, cookies or queries to a destination or asset.
      async function asset(internal,expected=false){
        const r=await env.ASSETS.fetch(new Request(new URL(internal,url.origin),{method:req.method}));
        if(r.status!==200)return reply(expected?503:404);
        if(cfg && ['/', '/index.html', '/cart', '/shop.html', '/checkout', '/receipt'].includes(p) && r.headers.get('Content-Type')?.includes('text/html')){
          const html=req.method==='HEAD'?'':(await r.text()).replace('Catalogue only · Checkout is disabled.',env.CHECKOUT_MODE==='test'?'Test checkout · No real payments.':'Secure checkout · Stripe or PayPal');
          return reply(200,html,{'Content-Type':'text/html; charset=utf-8'});
        }
        const headers=new Headers(r.headers);headers.set('Referrer-Policy','no-referrer');
        if(preview){headers.set('Cache-Control','private, no-store');headers.set('X-Robots-Tag','noindex, nofollow');}
        return new Response(req.method==='HEAD'?null:r.body,{status:200,headers});
      }
      
      try {
        // The build pins the real home document from this same asset deployment.
        // Only these two known routes may skip KV (never fall back on a lookup miss).
        if(homeDocument && (p==='/' || p==='/index.html'))return await asset(homeDocument,true);
        if(p==='/favicon.ico')return await asset('/assets/favicon.ico');
        if(p.startsWith('/assets/')||p.startsWith('/images/')){
          if(/%2f|%5c|%2e/i.test(p))return reply(404);
          return await asset(p);
        }
        if(p==='/sitemap.xml')return await asset('/_documents/sitemap.xml',true);
        if(!/^\\/[a-z0-9./-]*$/.test(p)||p.includes('..')||p.includes('//')||p.startsWith('/_'))return reply(404);
        
        const path=p==='/quiz'?quizPath(url.searchParams):(cfg && ['/checkout','/receipt'].includes(p)?'/cart':p);
        const key=keys[bucket(path)],data=await env.ROUTES.get(key);
        
        // Content-addressed keys: stale, partial, missing or corrupted seeds fail closed.
        if(data===null || ('rang:b1:'+await sha(data))!==key)return reply(503,'Route store unavailable.');
        
        const table=JSON.parse(data),row=Object.hasOwn(table,path)?table[path]:null;
        if(!row)return reply(404);
        
        const [kind,to,variantDoc]=row;
        if(kind==='perfume')return q===null||trackingOnly(q)?reply(301,'',{Location:to}):reply(404);
        if(kind==='nested')return reply(301,'',{Location:to+(q===null?'':'?'+q)});
        if(kind==='collection' && q!==null)return reply(404);
        
        return await asset(variantDoc&&url.searchParams.has('variant')?variantDoc:to,true);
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
