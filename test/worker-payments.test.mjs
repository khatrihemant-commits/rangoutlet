import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {DatabaseSync} from 'node:sqlite';
import {api,orders,settings} from '../worker/free/commerce.mjs';
import payment from '../server/payments.js';
const url=new URL('https://checkout-test-rangoutlet.khatrihemant.workers.dev/api/checkout');
const secrets={CHECKOUT_MODE:'test',ORDERS:{},SHIPPING_CENTS:'100',STATE_TAX_BPS:'{"NJ":500}',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',PAYPAL_MODE:'sandbox',PAYPAL_CLIENT_ID:'fixture',PAYPAL_CLIENT_SECRET:'fixture',PAYPAL_WEBHOOK_ID:'fixture'};
test('provider pair requires separate environment, scoped credentials, D1 and merchant settings',()=>{
 assert.deepEqual(settings(secrets,url,true).providers,{stripe:true,paypal:true,demo:false});
 assert.ok(settings({...secrets,STRIPE_SECRET_KEY:'rk_test_scoped'},url,true));
 assert.equal(settings({...secrets,STRIPE_SECRET_KEY:'rk_live_wrong'},url,true),null);
 const live=new URL('https://www.rangoutlet.com/checkout');
 assert.equal(settings(secrets,live,false),null);
 for(const change of [{ORDERS:null},{PAYPAL_MODE:'live'},{STRIPE_SECRET_KEY:'sk_live_wrong'},{STRIPE_WEBHOOK_SECRET:''},{PAYPAL_WEBHOOK_ID:''},{SHIPPING_CENTS:'-1'}])assert.equal(settings({...secrets,...change},url,true),null);
 const prod={...secrets,CHECKOUT_MODE:'live',PAYPAL_MODE:'live',STRIPE_SECRET_KEY:'sk_live_fixture'};
 assert.equal(settings(prod,url,true),null);assert.ok(settings(prod,live,false));
 assert.equal(settings(prod,new URL('https://rangoutlet.khatrihemant.workers.dev'),false),null);
});
function d1(sql){return {prepare(q){const stmt=sql.prepare(q);return {bind(...args){return {run:()=>stmt.run(...args),first:()=>stmt.get(...args)}},all:()=>({results:stmt.all()})}}};}
for(const provider of ['stripe','paypal'])test(`Worker cart, durable intent, retry and receipt (${provider}, mocked gateway)`,async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('../worker/free/orders.sql',import.meta.url),'utf8'));
 try{
 const product={id:'p1',title:'Test garment',status:'active',variants:[{price:20,options:['green'],sku:'SKU1'}]};
 const env={...secrets,ORDERS:d1(sql),catalog:new Map([[product.id,product]])},cfg=settings(env,url,true);
 const data={attempt:crypto.randomUUID(),provider,total:2200,items:[{id:'p1',variant:0,sku:'SKU1',qty:1}],customer:{name:'Test buyer',email:'test@example.invalid',address:'1 Test Way',city:'Test',state:'NJ',zip:'08830',country:'US'}};
 const remote='remote-session';const gateway=(env,cfg,store)=>({async start(row){await store.attach(row.id,remote,'https://example.invalid/provider');return 'https://example.invalid/provider'},async confirm(row){assert.equal(row.remote,remote);await store.paid(row.id,'test-txn',false)}});
 const send=(path,input,origin=url.origin)=>{const u=new URL(path,url);return api(new Request(u,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(input)}),env,u,cfg,(status,text,headers)=>new Response(text,{status,headers}),gateway)};
 assert.equal((await send('/api/checkout',data)).status,409); // no operator approval
 sql.prepare('INSERT INTO sellable_variants VALUES(?,?,?)').run('p1',0,'SKU1');
 assert.equal((await send('/api/checkout',{...data,total:1})).status,409);
 assert.equal((await send('/api/checkout',data,'https://unrelated.invalid')).status,403);
 const a=await send('/api/checkout',data);assert.equal(a.status,200);const order=await a.json();
 assert.deepEqual(await (await send('/api/checkout',data)).json(),order);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM orders').get().n,1);
 const receipt=await (await send('/api/order',{id:order.id})).json();assert.equal(receipt.status,'test');assert.equal(receipt.total,2200);assert.equal(receipt.items[0].sku,'SKU1');assert.ok(!('customer' in receipt));
 assert.throws(()=>orders(env.ORDERS,'test').paid(order.id,'real',true));assert.equal(await orders(env.ORDERS,'live').read(order.id),undefined);
 }finally{sql.close()}
});
test('signed Stripe callback updates asynchronous order store exactly once; unsigned callback rejected',async()=>{
 const {default:Stripe}=await import('stripe');const sql=new DatabaseSync(':memory:');
 try{sql.exec(fs.readFileSync(new URL('../worker/free/orders.sql',import.meta.url),'utf8'));
 const env={...secrets,ORDERS:d1(sql)},cfg=settings(env,url,true),store=orders(env.ORDERS,'test');
 const row=await store.begin(crypto.randomUUID(),'stripe',{total:1225});await store.attach(row.id,'cs_fixture','https://checkout.stripe.com/example');
 const event=JSON.stringify({type:'checkout.session.completed',data:{object:{id:'cs_fixture',client_reference_id:row.id,metadata:{order:row.id},currency:'usd',amount_total:1225,livemode:false,status:'complete',payment_status:'paid',payment_intent:'pi_fixture'}}});
 const signature=new Stripe(env.STRIPE_SECRET_KEY).webhooks.generateTestHeaderString({payload:event,secret:env.STRIPE_WEBHOOK_SECRET});
 const u=new URL('/api/webhooks/stripe',url);const send=sig=>api(new Request(u,{method:'POST',headers:{'stripe-signature':sig},body:event}),env,u,cfg,(status,text,headers)=>new Response(text,{status,headers}));
 assert.equal((await send('bad')).status,400);assert.equal((await store.read(row.id)).status,'pending');
 for(let i=0;i<2;i++)assert.equal((await send(signature)).status,200);
 assert.equal((await store.read(row.id)).status,'test');assert.equal((await store.read(row.id)).payment,'pi_fixture');
 }finally{sql.close()}
});

function paypalRequestFixture(row, verifyStatus, counts) {
 return async (input,init={})=>{
  const u=new URL(input);
  if(u.pathname==='/v1/oauth2/token')return new Response(JSON.stringify({access_token:'test-token',expires_in:3600}),{status:200,headers:{'content-type':'application/json'}});
  if(u.pathname==='/v1/notifications/verify-webhook-signature'){
   counts.verify++;
   const sent=JSON.parse(init.body);
   assert.equal(sent.webhook_id,secrets.PAYPAL_WEBHOOK_ID);
   assert.equal(sent.transmission_sig,'fixture-transmission-signature');
   assert.equal(sent.webhook_event.id,'event-fixture');
   return new Response(JSON.stringify({verification_status:verifyStatus}),{status:200,headers:{'content-type':'application/json'}});
  }
  if(u.pathname==='/v2/checkout/orders/paypal-order-fixture'){
   counts.orderRead++;
   assert.equal(init.method,undefined);
   return new Response(JSON.stringify({id:'paypal-order-fixture',status:'COMPLETED',purchase_units:[{reference_id:row.id,amount:{currency_code:'USD',value:'22.00'},payments:{captures:[{id:'paypal-capture-fixture',status:'COMPLETED',amount:{currency_code:'USD',value:'22.00'}}]}}]}),{status:200,headers:{'content-type':'application/json'}});
  }
  throw Error('Unexpected PayPal request '+u.pathname);
 };
}
const paypalHeaders={
 'paypal-auth-algo':'SHA256withRSA',
 'paypal-cert-url':'https://api.paypal.com/certs/fixture',
 'paypal-transmission-id':'transmission-fixture',
 'paypal-transmission-sig':'fixture-transmission-signature',
 'paypal-transmission-time':'2026-11-22T00:00:00Z',
};
for(const [eventType,resource] of [
 ['CHECKOUT.ORDER.APPROVED',{id:'paypal-order-fixture'}],
 ['PAYMENT.CAPTURE.COMPLETED',{supplementary_data:{related_ids:{order_id:'paypal-order-fixture'}}}],
])test(`PayPal ${eventType} webhook verifies signature and duplicate delivery is idempotent`,async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('../worker/free/orders.sql',import.meta.url),'utf8'));
 try{
  const env={...secrets,ORDERS:d1(sql)},cfg=settings(env,url,true),store=orders(env.ORDERS,'test');
  const row=await store.begin(crypto.randomUUID(),'paypal',{total:2200});
  await store.attach(row.id,'paypal-order-fixture','https://www.paypal.com/checkoutnow?token=fixture');
  const counts={verify:0,orderRead:0},request=paypalRequestFixture(row,'SUCCESS',counts);
  const gateway=payment.payments(env,cfg,store,request,{});
  const event=JSON.stringify({id:'event-fixture',event_type:eventType,resource});
  const u=new URL('/api/webhooks/paypal',url);
  const send=()=>api(new Request(u,{method:'POST',headers:paypalHeaders,body:event}),env,u,cfg,(status,text,headers)=>new Response(text,{status,headers}),()=>gateway);
  assert.equal((await send()).status,200);
  const paid=await store.read(row.id);assert.equal(paid.status,'test');assert.equal(paid.payment,'paypal-capture-fixture');
  assert.equal((await send()).status,200);
  const duplicate=await store.read(row.id);assert.equal(duplicate.status,'test');assert.equal(duplicate.payment,'paypal-capture-fixture');
  assert.equal(counts.verify,2);assert.equal(counts.orderRead,1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM orders').get().n,1);
 }finally{sql.close()}
});
test('PayPal webhook with failed signature verification cannot mark the order paid',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync(new URL('../worker/free/orders.sql',import.meta.url),'utf8'));
 try{
  const env={...secrets,ORDERS:d1(sql)},cfg=settings(env,url,true),store=orders(env.ORDERS,'test');
  const row=await store.begin(crypto.randomUUID(),'paypal',{total:2200});
  await store.attach(row.id,'paypal-order-fixture','https://www.paypal.com/checkoutnow?token=fixture');
  const counts={verify:0,orderRead:0},request=paypalRequestFixture(row,'FAILURE',counts);
  const gateway=payment.payments(env,cfg,store,request,{}),u=new URL('/api/webhooks/paypal',url);
  const event=JSON.stringify({id:'event-fixture',event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:'paypal-order-fixture'}});
  const response=await api(new Request(u,{method:'POST',headers:paypalHeaders,body:event}),env,u,cfg,(status,text,headers)=>new Response(text,{status,headers}),()=>gateway);
  assert.equal(response.status,400);assert.equal((await store.read(row.id)).status,'pending');
  assert.equal(counts.verify,1);assert.equal(counts.orderRead,0);
 }finally{sql.close()}
});
