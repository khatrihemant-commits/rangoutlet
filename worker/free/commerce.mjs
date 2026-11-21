import pricing from '../../server/order-pricing.js';
import payment from '../../server/payments.js';
const {config, states, priceOrder, fail}=pricing;
const hex = bytes => Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,'0')).join('');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Never mix a preview with real money, or expose a sandbox checkout to the live store.
export function settings(env, url, preview) {
  const mode=env.CHECKOUT_MODE;
  if(!env.ORDERS || (preview ? mode!=='test' : mode!=='live') ||
     (!preview && !['rangoutlet.com','www.rangoutlet.com'].includes(url.hostname)) ||
     (preview && !/-rangoutlet\.khatrihemant\.workers\.dev$/.test(url.hostname)) ||
     !env.SHIPPING_CENTS?.match(/^\d+$/) || !env.STATE_TAX_BPS ||
     env.PAYPAL_MODE!==(preview?'sandbox':'live') ||
     !env.STRIPE_SECRET_KEY?.startsWith(preview?'sk_test_':'sk_live_')) return null;
  try {
    const cfg=config({...env,NODE_ENV:'production',PUBLIC_ORIGIN:url.origin});
    return cfg.providers.stripe && cfg.providers.paypal ? cfg : null;
  } catch {return null;}
}
export function orders(db,mode) {
  const query=(sql,...args)=>db.prepare(sql).bind(...args);
  const first=(sql,...args)=>query(sql,...args).first();
  return {
    async begin(attempt, provider, order) {
      if(!uuid.test(attempt)) fail('Invalid checkout attempt.');
      const data=JSON.stringify(order), digest=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(provider+data)));
      await query('INSERT INTO orders(id,attempt,digest,environment,provider,data) VALUES (?,?,?,?,?,?) ON CONFLICT(attempt) DO NOTHING',crypto.randomUUID(),attempt,digest,mode,provider,data).run();
      const row=await first('SELECT * FROM orders WHERE attempt=? AND environment=?',attempt,mode);
      if(!row || row.digest!==digest) fail('Checkout changed. Start a new checkout.',409);
      return row;
    },
    read:id=>first('SELECT * FROM orders WHERE id=? AND environment=?',id,mode),
    findRemote:(provider,remote)=>first('SELECT * FROM orders WHERE provider=? AND remote=? AND environment=?',provider,remote,mode),
    attach:(id,remote,url)=>query('UPDATE orders SET remote=?,redirect=? WHERE id=? AND environment=? AND (remote IS NULL OR remote=?)',remote,url,id,mode,remote).run(),
    paid:(id,payment,live)=>{
      if(live!==(mode==='live') || !payment)fail('Unexpected payment mode or reference.',409);
      return query("UPDATE orders SET status=?,payment=?,paid_at=CURRENT_TIMESTAMP WHERE id=? AND environment=? AND status='pending'",live?'paid':'test',payment,id,mode).run();
    }
  };
}
async function limitedBody(req){
  if(!req.body)return '';
  const reader=req.body.getReader();const decoder=new TextDecoder();let size=0,text='';
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>65536){await reader.cancel();fail('Request too large.',413);}text+=decoder.decode(value,{stream:true});}
  return text+decoder.decode();
}
export async function api(req,env,url,cfg,reply,createGateway=payment.payments) {
 const json=(code,obj)=>reply(code,JSON.stringify(obj),{'Content-Type':'application/json'});
 try {
   const p=url.pathname;
   if(p==='/api/shop'&&['HEAD','GET'].includes(req.method))return json(200,{providers:cfg.providers,taxes:cfg.taxes,shipping:cfg.shipping,states:[...states],mode:env.CHECKOUT_MODE});
   if(req.method!=='POST')return json(405,{error:'Use POST.'});
   const store=orders(env.ORDERS,env.CHECKOUT_MODE),gateway=createGateway(env,cfg,store);
   if(p==='/api/webhooks/stripe'){await gateway.webhook(await limitedBody(req),req.headers.get('stripe-signature'));return json(200,{received:true});}
   if(p==='/api/webhooks/paypal'){await gateway.paypalWebhook(await limitedBody(req),Object.fromEntries(req.headers));return json(200,{received:true});}
   if(req.headers.get('origin')!==url.origin||req.headers.get('sec-fetch-site')==='cross-site')fail('Invalid origin.',403);
   if(req.headers.get('content-type')?.split(';')[0]!=='application/json')fail('JSON required.',415);
   let data;try{data=JSON.parse(await limitedBody(req));}catch(e){if(e.status)throw e;fail('Invalid JSON.');}
   if(!data||typeof data!=='object')fail('Invalid request.');
   if(p==='/api/order'){
     const row=uuid.test(data.id)?await store.read(data.id):null;if(!row)fail('Order not found.',404);
     await gateway.confirm(row);const {items,total,subtotal,tax,shipping}=JSON.parse(row.data);
     return json(200,{id:row.id,status:(await store.read(row.id)).status,items,total,subtotal,tax,shipping,provider:row.provider});
   }
   if(p!=='/api/checkout')return json(404,{error:'Not found.'});
   if(!['stripe','paypal'].includes(data.provider))fail('Unknown payment provider.');
   const result=await env.ASSETS.fetch(new Request(new URL('/_documents/pricing.json',url.origin)));
   if(!result.ok)fail('Prices unavailable.',503);
   const order=priceOrder(data,cfg,new Map((await result.json()).map(p=>[p.id,p])));
   if(order.total!==data.total)fail('Prices changed. Review the cart.',409);
   // Verify the specific product/variant/SKU, not just a possibly shared SKU or active export flag.
   const available=await env.ORDERS.prepare('SELECT product_id,variant_index,sku FROM sellable_variants').all();
   const keys=new Set(available.results.map(v=>JSON.stringify([v.product_id,v.variant_index,v.sku])));
   if(order.items.some(v=>!keys.has(JSON.stringify([v.id,v.variant,v.sku]))))fail('This selection is not currently offered for sale.',409);
   const row=await store.begin(data.attempt,data.provider,order);
   return json(200,{id:row.id,url:await gateway.start(row)});
 }catch(e){return json(Number.isInteger(e.status)&&e.status>=400&&e.status<600?e.status:502,{error:e.status?e.message:'Payment service unavailable. Please try again.'});}
}
