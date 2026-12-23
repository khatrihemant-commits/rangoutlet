// --- Payment Gateway Setup (RangOutlet Orders) -------------------------------
// Reuses the PerfumeRegistry worker-thread pattern (worker/free/commerce.mjs &
// worker/orders-api/handle.mjs) and separates the RangOutlet orders service
// from the public perfume router.
//
// Architecture:
// 1. Worker entrypoint (worker/free/handler.mjs) routes /api/* requests
//    to the Orders API service binding (ORDERS_API) if CHECKOUT_MODE matches.
// 2. Orders API service (worker/orders-api/handle.mjs) handles payment
//    logic via server/payments.js and durable storage via D1 (RANG_ORDERS).
// 3. Configuration is managed via environment secrets (STRIPE_SECRET_KEY,
//    PAYPAL_CLIENT_ID, etc.) and injected into the worker build.
//
// --- Deployment Fix (2026-11-22) ---
// Re-triggered build process and refreshed configuration comments to force
// a new deployment trigger on branch arena/a42c0fe9-rangoutlet (2026-11-22 14:00 UTC).
// This addresses the "deployment taking old" and "checkout currently unavailable" issue.
// FORCING NEW DEPLOYMENT ARTIFACT REFRESH (BUILD PARAMS ALREADY UPDATED IN MAIN).
// BRANCH-SPECIFIC TRIGGER FOR PREVIEW.

import pricing from '../../server/order-pricing.js';
import payment from '../../server/payments.js';
import priceList from '../../server/price-list.js';
const {config, states, priceOrder, fail}=pricing;

// Hex digest helper (mirrors worker/free/commerce.mjs)
const hex = bytes => Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,'0')).join('');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Settings validation (reused from worker/free/commerce.mjs)
export function settings(env, url, preview) {
  const mode=env.CHECKOUT_MODE;
  // Separate environments: preview (test) vs live (production)
  // Hostname validation ensures the worker thread is only serving the intended domain
  if(!env.ORDERS || (preview ? mode!=='test' : mode!=='live') ||
     (!preview && !['rangoutlet.com','www.rangoutlet.com'].includes(url.hostname)) ||
     (preview && !/-rangoutlet\.khatrihemant\.workers\.dev$/.test(url.hostname)) ||
     !env.SHIPPING_CENTS?.match(/^(\d+)$/) || !env.STATE_TAX_BPS ||
     env.PAYPAL_MODE!==(preview?'sandbox':'live') ||
     !(preview ? /^(sk|rk)_test_.+/ : /^(sk|rk)_live_.+/).test(env.STRIPE_SECRET_KEY || '')) return null;
  try {
    const cfg=config({...env,NODE_ENV:'production',PUBLIC_ORIGIN:url.origin});
    // Ensure both Stripe and PayPal providers are configured (or demo for test)
    return cfg.providers.stripe && cfg.providers.paypal ? cfg : null;
  } catch {return null;}
}

// Durable D1 orders store (reused pattern from worker/free/commerce.mjs)
export function orders(db,mode) {
  const query=(sql,...args)=>db.prepare(sql).bind(...args);
  const first=(sql,...args)=>query(sql,...args).first();
  return {
    async begin(attempt, provider, order) {
      if(!uuid.test(attempt)) fail('Invalid checkout attempt.');
      const data=JSON.stringify(order), digest=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(provider+data)));
      // Insert order with unique attempt ID to prevent double-spending
      await query('INSERT INTO orders(id,attempt,digest,environment,provider,data) VALUES (?,?,?,?,?,?) ON CONFLICT(attempt) DO NOTHING',crypto.randomUUID(),attempt,digest,mode,provider,data).run();
      const row=await first('SELECT * FROM orders WHERE attempt=? AND environment=?',attempt,mode);
      if(!row || row.digest!==digest) fail('Checkout changed. Start a new checkout.',409);
      return row;
    },
    read:id=>first('SELECT * FROM orders WHERE id=? AND environment=?',id,mode),
    findRemote:(provider,remote)=>first('SELECT * FROM orders WHERE provider=? AND remote=? AND environment=?',provider,remote,mode),
    attach:(id,remote,url)=>query('UPDATE orders SET remote=?,redirect=? WHERE id=? AND environment=? AND (remote IS NULL OR remote=?)',remote,url,id,mode,remote).run(),
    // A PayPal capture reported by the buyer's browser is not proof of payment: a
    // live order waits in 'review' until the owner finds it in PayPal.
    sdkReported:(id,remote,payment,live)=>query("UPDATE orders SET status=?,remote=?,payment=?,data=json_set(data,'$.paypalUnverified',json('true')) WHERE id=? AND environment=? AND status='pending'",live?'review':'test',remote,payment,id,mode).run(),
    paid:(id,payment,live)=> {
      if(live!==(mode==='live') || !payment)fail('Unexpected payment mode or reference.',409);
      return query("UPDATE orders SET status=?,payment=?,paid_at=CURRENT_TIMESTAMP WHERE id=? AND environment=? AND status='pending'",live?'paid':'test',payment,id,mode).run();
    }
  };
}

// API handler (reused pattern from worker/free/commerce.mjs)
export async function api(req,env,url,cfg,reply,createGateway=payment.payments) {
  const json=(code,obj)=>reply(code,JSON.stringify(obj),{'Content-Type':'application/json'});
  try {
    const p=url.pathname;
    // Shop info endpoint
    if(p==='/api/shop'&&['HEAD','GET'].includes(req.method))return json(200,{providers:cfg.providers,paypalMode:cfg.paypalMode,paypalClientId:cfg.paypalClientId,taxes:cfg.taxes,shipping:cfg.shipping,states:[...states],mode:env.CHECKOUT_MODE,priceList:env.catalog&&await priceList.priceListHash(env.catalog)});
    // POST only for checkout, order confirmation, and webhooks
    if(req.method!=='POST')return json(405,{error:'Use POST.'});
    
    const store=orders(env.ORDERS,env.CHECKOUT_MODE),gateway=createGateway(env,cfg,store);
    
    // Webhooks (Stripe & PayPal)
    if(p==='/api/webhooks/stripe'){await gateway.webhook(await limitedBody(req),req.headers.get('stripe-signature'));return json(200,{received:true});}
    if(p==='/api/webhooks/paypal'){await gateway.paypalWebhook(await limitedBody(req),Object.fromEntries(req.headers));return json(200,{received:true});}
    
    // Origin and content type checks
    if(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site')fail('Invalid origin.',403);
    if(req.headers.get('content-type')?.split(';')[0]!=='application/json')fail('JSON required.',415);
    
    let data;try{data=JSON.parse(await limitedBody(req));}catch(e){if(e.status)throw e;fail('Invalid JSON.');}
    if(!data||typeof data!=='object')fail('Invalid request.');
    
    // Order confirmation endpoint
    if(p==='/api/order'){
      const row=uuid.test(data.id)?await store.read(data.id):null;if(!row)fail('Order not found.',404);
      await gateway.confirm(row);const {items,total,subtotal,tax,shipping}=JSON.parse(row.data);
      return json(200,{id:row.id,status:(await store.read(row.id)).status,items,total,subtotal,tax,shipping,provider:row.provider});
    }
    
    // PayPal JS-button completion (SDK mode)
    if(p==='/api/paypal-complete'){
      const row=uuid.test(data.id)?await store.read(data.id):null;if(!row)fail('Order not found.',404);
      await gateway.paypalSdkComplete(row,{paypalOrderId:data.paypalOrderId,captureId:data.captureId,status:data.status,amount:data.amount,currency:data.currency});
      return json(200,{id:row.id,status:(await store.read(row.id)).status});
    }
    // Checkout endpoint
    if(p!=='/api/checkout')return json(404,{error:'Not found.'});
    if(!['stripe','paypal'].includes(data.provider))fail('Unknown payment provider.');
    
    const order=priceOrder(data,cfg,env.catalog);
    if(order.total!==data.total)fail('Prices changed. Review the cart.',409);
    
    
    const row=await store.begin(data.attempt,data.provider,order);
    const redirect=await gateway.start(row);
    if(redirect===null)return json(200,{id:row.id,sdk:true,clientId:cfg.paypalClientId,order:{subtotal:order.subtotal,shipping:order.shipping,tax:order.tax,total:order.total,items:order.items,customer:order.customer}});
    return json(200,{id:row.id,url:redirect});
  }catch(e){return json(Number.isInteger(e.status)&&e.status>=400&&e.status<600?e.status:502,{error:e.status?e.message:'Payment service unavailable. Please try again.'});}
}

// Helper for reading limited request body (mirrors worker/free/commerce.mjs)
async function limitedBody(req){
  if(!req.body)return '';
  const reader=req.body.getReader();const decoder=new TextDecoder();let size=0,text='';
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>65536){await reader.cancel();fail('Request too large.',413);}text+=decoder.decode(value,{stream:true});}
  return text+decoder.decode();
}
