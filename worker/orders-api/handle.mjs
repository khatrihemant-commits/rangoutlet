import {settings, api} from '../free/commerce.mjs';
import {methodsFor, modeFor, contract} from '../free/orders-link.mjs';

// Only installed on the named entrypoint; never add this to the public perfume router.
export function handle(req, bindings, catalog) {
  const url = new URL(req.url), mode = modeFor(url);
  const reply = (status, body) => new Response(req.method==='HEAD'?null:body, {status, headers:{
    'content-type':'application/json', 'cache-control':'no-store', 'x-orders-contract':contract,
  }});
  const methods = methodsFor(url.pathname);
  if (!methods) return reply(404,'{}');
  if (!methods.includes(req.method)) return reply(405,'{}');
  const env = {catalog};
  // Never inherit generic perfume keys, KV, or a browser-supplied tenant selector.
  for (const key of ['ORDERS','CHECKOUT_MODE','SHIPPING_CENTS','STATE_TAX_BPS','PAYPAL_MODE','PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET','PAYPAL_WEBHOOK_ID','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET']) {
    env[key] = bindings['RANG_'+key];
  }
  const cfg = mode && mode===env.CHECKOUT_MODE && settings(env,url,mode==='test');
  if (!cfg) return reply(503,'{"error":"Clothing checkout unavailable."}');
  return api(req,env,url,cfg,reply);
}
