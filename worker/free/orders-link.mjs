// The named service binding is the authority; never fall back to a public URL.
// Reuses PerfumeRegistry worker-thread routing pattern but scoped to RangOutlet.
const origins = new Map([
  ['https://checkout-test-rangoutlet.khatrihemant.workers.dev', 'test'],
  ['https://rangoutlet.com', 'live'], ['https://www.rangoutlet.com', 'live'],
]);
export const modeFor = url => origins.get(url.origin);

// Payment API routes (reused from PerfumeRegistry but scoped to RangOutlet)
const routes = new Map([
  ['/api/shop', ['GET','HEAD']], ['/api/checkout', ['POST']], ['/api/order', ['POST']], ['/api/paypal-complete', ['POST']],
  ['/api/webhooks/stripe', ['POST']], ['/api/webhooks/paypal', ['POST']],
]);
export const methodsFor = path => routes.get(path);
export const contract = 'rangoutlet-orders-v1';

// Forward requests from the main worker thread to the Orders API service binding
export async function forward(req, env, url, reply) {
  const methods = methodsFor(url.pathname);
  if (!methods) return reply(404);
  if (!methods.includes(req.method)) return reply(405, '', {Allow: methods.join(', ')});
  
  // Forward only necessary headers (mirrors PerfumeRegistry pattern)
  const headers = new Headers();
  for (const key of ['content-type','origin','sec-fetch-site','stripe-signature','paypal-auth-algo','paypal-cert-url','paypal-transmission-id','paypal-transmission-sig','paypal-transmission-time']) {
    if (req.headers.has(key)) headers.set(key,req.headers.get(key));
  }
  
  try {
    // Use the ORDERS_API binding (RangOutletOrders entrypoint)
    const res = await env.ORDERS_API.fetch(new Request(url.origin+url.pathname, {
      method:req.method, headers, body:req.body, duplex:'half', redirect:'manual',
    }));
    // Verify contract and content type before returning
    if (res.headers.get('x-orders-contract') === contract && res.headers.get('content-type') === 'application/json') {
      return reply(res.status,res.body,{'Content-Type':'application/json'});
    }
  } catch { /* Misconfigured or unavailable service: do not retry a payment here. */ }
  return reply(503, '{"error":"Orders service unavailable."}', {'Content-Type':'application/json'});
}
