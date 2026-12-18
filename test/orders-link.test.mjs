import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeWorker} from '../worker/free/handler.mjs';
import {handle} from '../worker/orders-api/handle.mjs';
const host='https://checkout-test-rangoutlet.khatrihemant.workers.dev';
const backend={RANG_ORDERS:{},RANG_CHECKOUT_MODE:'test',RANG_PAYPAL_MODE:'sandbox',RANG_PAYPAL_CLIENT_ID:'fixture',RANG_PAYPAL_CLIENT_SECRET:'fixture',RANG_PAYPAL_WEBHOOK_ID:'fixture',RANG_STRIPE_SECRET_KEY:'sk_test_fixture',RANG_STRIPE_WEBHOOK_SECRET:'fixture',RANG_STATE_TAX_BPS:'{}',RANG_SHIPPING_CENTS:'0'};
const password='fixture-preview-password';
const auth={authorization:'Basic '+btoa('review:'+password)};
const send=(path,opts,service,origin=host)=>makeWorker([]).fetch(new Request(origin+path,opts),{
 ROUTING_MODE:'production',REVIEW_PASSWORD:password,CHECKOUT_MODE:'test',ORDERS_API:service,
});
test('Orders API build emits only a named RangOutlet entrypoint; sandbox default is a 404',()=>{
 const build=readFileSync(new URL('../worker/orders-api/build.mjs',import.meta.url),'utf8');
 const sandbox=readFileSync(new URL('../worker/orders-api/sandbox-main.mjs',import.meta.url),'utf8');
 const guide=readFileSync(new URL('../worker/free/PAYMENTS.md',import.meta.url),'utf8');
 assert.ok(build.includes('export class RangOutletOrders extends WorkerEntrypoint'));
 assert.ok(!build.includes('export default'));
 assert.ok(!build.includes('scheduled('));
 assert.ok(sandbox.includes('export {RangOutletOrders}'));
 assert.ok(sandbox.includes('status:404'));
 assert.ok(guide.includes('Leave the perfume default/scheduled exports in place'));
});
test('storefront calls only named checkout service, not public perfume endpoints',async()=>{
 let calls=0;
 const service={fetch(req){calls++; assert.equal(req.headers.get('cookie'),null);assert.equal(req.headers.get('authorization'),null);assert.equal(req.headers.get('x-admin-key'),null);assert.equal(req.headers.get('x-store'),null);assert.equal(new URL(req.url).search,'');return handle(req,backend,new Map());}};
 for(const [p,options,status] of [['/api/shop',{},401],['/api/orders',{headers:auth},404],['/api/checkout',{headers:auth},405]])assert.equal((await send(p,options,service)).status,status);
 assert.equal((await send('/api/checkout',{method:'POST'},service,'https://rangoutlet.com')).status,503);
 assert.equal(calls,0);
 const result=await send('/api/shop?store=perfume',{headers:{...auth,cookie:'ignored','x-admin-key':'ignored','x-store':'perfume'}},service);
 assert.deepEqual((await result.json()).providers,{stripe:true,paypal:true,demo:false}); assert.equal(calls,1);
 assert.equal((await send('/api/webhooks/stripe',{method:'POST',body:'{}'},service)).status,400);
 assert.equal((await send('/api/checkout',{method:'POST',headers:{...auth,origin:'https://other.invalid'},body:'{}'},service)).status,403);
});
test('legacy or unavailable service cannot leak orders or enable either provider',async()=>{
 for(const service of [{fetch:()=>Response.json([{order:'private'}])},{fetch(){throw Error();}}]){
 const res=await send('/api/shop',{headers:auth},service);assert.equal(res.status,503);assert.doesNotMatch(await res.text(),/private/);
 }
 for(const bindings of [{...backend,RANG_ORDERS:null,ORDERS_KV:{}},{...backend,RANG_STRIPE_SECRET_KEY:'',STRIPE_SECRET_KEY:'sk_test_fixture'}])assert.equal((await handle(new Request(host+'/api/shop'),bindings,new Map())).status,503);
});

test('production release advertises Stripe and PayPal together on both clothing hosts', async () => {
  const {readFileSync} = await import('node:fs');
  const release = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url)));
  assert.deepEqual(release.services, [{binding:'ORDERS_API', service:'rangoutlet-orders', entrypoint:'RangOutletOrders'}]);
  const live = {...backend, RANG_CHECKOUT_MODE:'live', RANG_PAYPAL_MODE:'live', RANG_STRIPE_SECRET_KEY:'rk_live_fixture'};
  for (const origin of ['https://rangoutlet.com','https://www.rangoutlet.com']) {
    const shop = bindings => makeWorker([]).fetch(new Request(origin+'/api/shop'), {
      ...release.vars, ORDERS_API:{fetch:req=>handle(req,bindings,new Map())},
    });
    const response = await shop(live);
    assert.equal(response.status,200);
    const config = await response.json();
    assert.equal(config.mode,'live');
    assert.deepEqual(config.providers,{stripe:true,paypal:true,demo:false});
    for (const key of ['RANG_PAYPAL_CLIENT_SECRET','RANG_STRIPE_WEBHOOK_SECRET']) {
      assert.equal((await shop({...live,[key]:''})).status,503);
    }
  }
});
