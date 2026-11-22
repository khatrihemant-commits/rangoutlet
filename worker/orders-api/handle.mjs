import {settings, api} from '../free/commerce.mjs';
import {methodsFor, modeFor, contract} from '../free/orders-link.mjs';

// --- RangOutlet admin (separate from PerfumeRegistry) -----------------------
// Served only on this named entrypoint, only from RangOutlet's own D1
// (RANG_ORDERS, environment derived from the RangOutlet origin), and only with
// the RangOutlet-specific RANG_ORDERS_ADMIN_PASSWORD secret on this service.
// Perfume orders/newsletter data is never read here.
const ADMIN_PATHS = new Set(['/api/orders', '/api/newsletter', '/api/prospect-creators']);

async function digestHex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

async function secretMatches(supplied, expected) {
  if (!supplied || !expected) return false;
  const [a, b] = await Promise.all([digestHex(supplied), digestHex(expected)]);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function adminOrder(row) {
  let d = {}; try { d = JSON.parse(row.data); } catch {}
  const c = d.customer || {};
  return {
    orderId: row.id, id: row.id, status: row.status, provider: row.provider,
    date: row.created, orderDate: row.created, paidAt: row.paid_at || '',
    customerName: c.name || '', customerEmail: c.email || '', email: c.email || '', customerPhone: c.phone || '',
    customer: {name: c.name || '', email: c.email || '', phone: c.phone || ''},
    shippingAddress: {name: c.name || '', line1: c.address || '', line2: c.apartment || '', city: c.city || '', state: c.state || '', postal_code: c.zip || '', country: c.country || 'US'},
    items: (d.items || []).map(i => ({id: i.id, sku: i.sku, name: i.name, size: i.options || '', quantity: i.qty, unitPrice: (i.cents || 0) / 100})),
    itemsTotal: (d.subtotal || 0) / 100, subtotal: (d.subtotal || 0) / 100,
    shipping: (d.shipping || 0) / 100, tax: (d.tax || 0) / 100, discount: 0, total: (d.total || 0) / 100,
    trackingNumber: d.trackingNumber || '', tracking: d.trackingNumber || '', carrier: d.carrier || '', shippedAt: d.shippedAt || '',
    paypalOrderId: row.provider === 'paypal' ? (row.remote || '') : '', paypalTransactionId: row.provider === 'paypal' ? (row.payment || '') : '',
  };
}

export async function handleAdmin(req, bindings, url, mode, reply) {
  const expected = bindings.RANG_ORDERS_ADMIN_PASSWORD || '';
  if (!expected) return reply(503, '{\"error\":\"RangOutlet admin is not configured on the orders service (RANG_ORDERS_ADMIN_PASSWORD).\"}');
  if (!(await secretMatches(req.headers.get('x-admin-password') || '', expected))) return reply(401, '{\"error\":\"Unauthorized\"}');
  
  const db = bindings.RANG_ORDERS;
  if (!db) return reply(503, '{\"error\":\"RangOutlet orders database is not bound.\"}');
  
  const environment = mode || 'live';
  const p = url.pathname;
  
  try {
    // Newsletter and prospect creators (RangOutlet-specific empty results)
    if (p === '/api/newsletter') {
      return reply(200, JSON.stringify({subscribers: [], count: 0, source: 'rangoutlet'}));
    }
    if (p === '/api/prospect-creators') {
      return reply(200, JSON.stringify({creators: [], source: 'rangoutlet'}));
    }
    
    // /api/orders (Admin dashboard read/write)
    if (p === '/api/orders') {
      if (req.method === 'GET') {
        const {results} = await db.prepare('SELECT id,provider,status,remote,payment,created,paid_at,data FROM orders WHERE environment=? ORDER BY created DESC LIMIT 500').bind(environment).all();
        return reply(200, JSON.stringify({orders: (results || []).map(adminOrder), source: 'rangoutlet'}));
      }
      if (req.method === 'DELETE') {
        const id = url.searchParams.get('id');
        if (!id) return reply(400, '{\"error\":\"Missing id\"}');
        await db.prepare('DELETE FROM orders WHERE id=? AND environment=?').bind(id, environment).run();
        return reply(200, '{\"ok\":true}');
      }
      if (req.method === 'POST') {
        let body; try { body = JSON.parse(await req.text()); } catch { return reply(400, '{\"error\":\"Invalid JSON\"}'); }
        const id = body.orderId || body.id;
        if (!id) return reply(400, '{\"error\":\"Missing order id\"}');
        const row = await db.prepare('SELECT * FROM orders WHERE id=? AND environment=?').bind(id, environment).first();
        if (!row) return reply(404, '{\"error\":\"Order not found\"}');
        
        let d = {}; try { d = JSON.parse(row.data); } catch {}
        for (const key of ['trackingNumber', 'tracking', 'carrier', 'shippingCarrier', 'shippedAt']) 
          if (body[key] !== undefined) d[key] = body[key];
        if (body.tracking && !body.trackingNumber) d.trackingNumber = body.tracking;
        
        const status = ['pending', 'paid', 'shipped', 'completed', 'refunded', 'cancelled', 'test'].includes(String(body.status || '').toLowerCase()) 
          ? String(body.status).toLowerCase() : row.status;
        
        await db.prepare('UPDATE orders SET status=?, data=? WHERE id=? AND environment=?').bind(status, JSON.stringify(d), id, environment).run();
        return reply(200, '{\"ok\":true}');
      }
      return reply(405, '{}');
    }
    return reply(405, '{}');
  } catch { 
    return reply(502, '{\"error\":\"RangOutlet orders database unavailable.\"}'); 
  }
}

// Main handler for the Orders API service binding
export async function handle(req, bindings, catalog) {
  const url = new URL(req.url), mode = modeFor(url);
  const reply = (status, body) => new Response(req.method==='HEAD'?null:body, {status, headers:{
    'content-type':'application/json', 'cache-control':'no-store', 'x-orders-contract':contract,
  }});
  
  // Admin paths are handled separately
  if (ADMIN_PATHS.has(url.pathname)) return handleAdmin(req, bindings, url, mode, reply);
  
  const methods = methodsFor(url.pathname);
  if (!methods) return reply(404,'{}');
  if (!methods.includes(req.method)) return reply(405,'{}');
  
  // Environment configuration for payment gateway
  const env = {catalog};
  for (const key of ['ORDERS','CHECKOUT_MODE','SHIPPING_CENTS','STATE_TAX_BPS','PAYPAL_MODE','PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET','PAYPAL_WEBHOOK_ID','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET']) {
    env[key] = bindings['RANG_'+key];
  }
  
  const cfg = mode && mode===env.CHECKOUT_MODE && settings(env,url,mode==='test');
  if (!cfg) return reply(503,'{\"error\":\"Clothing checkout unavailable.\"}');
  
  return api(req,env,url,cfg,reply);
}
