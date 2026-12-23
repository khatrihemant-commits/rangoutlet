import {settings, api} from '../free/commerce.mjs';
import {methodsFor, modeFor, contract} from '../free/orders-link.mjs';
import pricing from '../../server/order-pricing.js';
const {config: pricingConfig, priceOrder} = pricing;

// --- RangOutlet admin (separate from PerfumeRegistry) -----------------------
// Served only on this named entrypoint, only from RangOutlet's own D1
// (RANG_ORDERS, environment derived from the RangOutlet origin), and only with
// the RangOutlet-specific RANG_ORDERS_ADMIN_PASSWORD secret on this service.
// Perfume orders/newsletter data is never read here.
const ADMIN_PATHS = new Set(['/api/orders', '/api/newsletter', '/api/prospect-creators', '/api/pay-test/list', '/api/pay-test/order', '/api/pay-test/session', '/api/pay-test/refund']);
const PAY_TEST_PURPOSE = 'rangoutlet-admin-payment-test';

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
    isTest: row.environment === 'test', testNote: row.environment === 'test' ? (d.testNote || 'TEST ORDER - no real order, nothing ships') : '',
    paymentStatus: d.paymentStatus || '', paypalUnverified: !!d.paypalUnverified,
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
  if (!expected) return reply(503, '{"error":"RangOutlet admin is not configured on the orders service (RANG_ORDERS_ADMIN_PASSWORD)."}');
  if (!(await secretMatches(req.headers.get('x-admin-password') || '', expected))) return reply(401, '{"error":"Unauthorized"}');
  
  const db = bindings.RANG_ORDERS;
  if (!db) return reply(503, '{"error":"RangOutlet orders database is not bound."}');
  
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
    
    if (p.startsWith('/api/pay-test/')) return payTest(req, bindings, url, db, reply, p);

    // /api/orders (Admin dashboard read/write)
    if (p === '/api/orders') {
      if (req.method === 'GET') {
        const {results} = await db.prepare('SELECT id,environment,provider,status,remote,payment,created,paid_at,data FROM orders WHERE environment=? OR environment=\'test\' ORDER BY created DESC LIMIT 500').bind(environment).all();
        return reply(200, JSON.stringify({orders: (results || []).map(adminOrder), source: 'rangoutlet'}));
      }
      if (req.method === 'DELETE') {
        const id = url.searchParams.get('id');
        if (!id) return reply(400, '{"error":"Missing id"}');
        await db.prepare('DELETE FROM orders WHERE id=? AND (environment=? OR environment=\'test\')').bind(id, environment).run();
        return reply(200, '{"ok":true,"source":"rangoutlet"}');
      }
      if (req.method === 'POST') {
        let body; try { body = JSON.parse(await req.text()); } catch { return reply(400, '{"error":"Invalid JSON"}'); }
        const id = body.orderId || body.id;
        if (!id) return reply(400, '{"error":"Missing order id"}');
        const row = await db.prepare('SELECT * FROM orders WHERE id=? AND (environment=? OR environment=\'test\')').bind(id, environment).first();
        if (!row) return reply(404, '{"error":"Order not found"}');
        
        let d = {}; try { d = JSON.parse(row.data); } catch {}
        for (const key of ['trackingNumber', 'tracking', 'carrier', 'shippingCarrier', 'shippedAt']) 
          if (body[key] !== undefined) d[key] = body[key];
        if (body.tracking && !body.trackingNumber) d.trackingNumber = body.tracking;
        
        const status = ['pending', 'review', 'paid', 'shipped', 'completed', 'refunded', 'cancelled', 'test'].includes(String(body.status || '').toLowerCase()) 
          ? String(body.status).toLowerCase() : row.status;
        // Set only by the "Verified in PayPal" button, after the owner finds the payment.
        if (body.paypalVerified === true && d.paypalUnverified) { d.paypalUnverified = false; d.paypalVerifiedAt = new Date().toISOString(); }
        
        await db.prepare('UPDATE orders SET status=?, data=? WHERE id=? AND (environment=? OR environment=\'test\')').bind(status, JSON.stringify(d), id, environment).run();
        return reply(200, '{"ok":true,"source":"rangoutlet"}');
      }
      return reply(405, '{}');
    }
    return reply(405, '{}');
  } catch { 
    return reply(502, '{"error":"RangOutlet orders database unavailable."}'); 
  }
}

// --- Admin payment test console -------------------------------------------
// 1) /order: a full simulated order (real products, prices, shipping) stored
//    as a TEST row. No Stripe call, no charge, no email, never fulfilled.
// 2) /session: a REAL Stripe Checkout for the same cart (so the whole payment,
//    receipt and webhook path is exercised); the order row is still TEST.
// 3) /refund: one-click refund of a test charge.
const form = (obj, prefix = '', out = new URLSearchParams()) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? prefix + '[' + k + ']' : k;
    if (Array.isArray(v)) v.forEach((x, i) => (x && typeof x === 'object') ? form(x, key + '[' + i + ']', out) : out.append(key + '[' + i + ']', String(x)));
    else if (v && typeof v === 'object') form(v, key, out);
    else if (v !== undefined && v !== null) out.append(key, String(v));
  }
  return out;
};
async function stripeCall(bindings, method, path, params) {
  const key = bindings.RANG_STRIPE_SECRET_KEY;
  if (!key) throw Object.assign(new Error('Stripe is not configured.'), {code: 503});
  let u = 'https://api.stripe.com/v1/' + path, body;
  const headers = {Authorization: 'Bearer ' + key};
  if (method === 'GET') { const qs = form(params || {}).toString(); if (qs) u += '?' + qs; }
  else { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = form(params || {}).toString(); }
  const r = await fetch(u, {method, headers, body});
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data?.error?.message || 'Stripe request failed'), {code: 400});
  return data;
}
const TEST_CUSTOMER = {name: 'Test Customer', email: 'test@rangoutlet.com', phone: '', address: '25 Hillcrest Avenue', apartment: '', city: 'Iselin', state: 'NJ', zip: '08830', country: 'US'};
async function insertTestOrder(db, order, extra, bindings, remote) {
  const id = crypto.randomUUID(), data = JSON.stringify({...order, isTest: true, testNote: 'TEST ORDER - no real order, nothing ships', ...extra});
  await db.prepare("INSERT INTO orders(id,attempt,digest,environment,provider,data,status,remote,paid_at) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)")
    .bind(id, crypto.randomUUID(), 'test-' + id, 'test', 'stripe', data, 'test', remote || null).run();
  return id;
}
async function payTest(req, bindings, url, db, reply, p) {
  const cfg = pricingConfig({SHIPPING_CENTS: bindings.RANG_SHIPPING_CENTS, STATE_TAX_BPS: bindings.RANG_STATE_TAX_BPS, NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://rangoutlet.com'});
  const catalog = bindings.__catalog;
  const readBody = async () => { try { const t = await req.text(); return t.length > 65536 ? {} : JSON.parse(t || '{}'); } catch { return {}; } };
  const buildOrder = async body => {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map(i => {
      const prod = catalog.get(String(i.id)), variant = Number.isInteger(i.variant) ? i.variant : 0;
      return {id: String(i.id), variant, sku: prod?.variants?.[variant]?.sku, qty: Math.max(1, Math.min(99, Number(i.qty) || 1))};
    });
    const customer = {...TEST_CUSTOMER, ...Object.fromEntries(Object.entries(body.customer || {}).filter(([, v]) => typeof v === 'string' && v.trim()))};
    return priceOrder({items, customer}, cfg, catalog);
  };
  try {
    if (p === '/api/pay-test/list' && req.method === 'GET') {
      let intents = [];
      if (bindings.RANG_STRIPE_SECRET_KEY) {
        const s = await stripeCall(bindings, 'GET', 'payment_intents/search', {query: "metadata['purpose']:'" + PAY_TEST_PURPOSE + "'", limit: '20', expand: ['data.latest_charge']}).catch(() => ({data: []}));
        intents = s.data || [];
      }
      const payments = intents.map(i => {
        const ch = i.latest_charge && typeof i.latest_charge === 'object' ? i.latest_charge : null;
        return {id: i.id, amount: i.amount, status: i.status, created: i.created, email: i.receipt_email || '', order: i.metadata?.test_order || '', refundedAmount: ch ? ch.amount_refunded : 0, fullyRefunded: !!ch?.refunded};
      });
      // Keep the dashboard's TEST orders in step with the Stripe result.
      for (const pay of payments) if (pay.order) {
        const row = await db.prepare("SELECT data FROM orders WHERE id=? AND environment='test'").bind(pay.order).first();
        if (!row) continue;
        let d = {}; try { d = JSON.parse(row.data); } catch {}
        const label = pay.fullyRefunded ? 'refunded' : pay.status === 'succeeded' ? 'paid (real Stripe charge, test order)' : pay.status;
        if (d.paymentStatus !== label) { d.paymentStatus = label; await db.prepare("UPDATE orders SET data=?, payment=? WHERE id=?").bind(JSON.stringify(d), pay.id, pay.order).run(); }
      }
      return reply(200, JSON.stringify({configured: !!bindings.RANG_STRIPE_SECRET_KEY, payments, source: 'rangoutlet'}));
    }
    if (req.method !== 'POST') return reply(405, '{}');
    const body = await readBody();
    if (p === '/api/pay-test/order') {
      const order = await buildOrder(body);
      const id = await insertTestOrder(db, order, {paymentStatus: 'simulated - no payment taken'}, bindings);
      return reply(200, JSON.stringify({ok: true, id, total: order.total, source: 'rangoutlet'}));
    }
    if (p === '/api/pay-test/session') {
      const order = await buildOrder(body);
      const id = await insertTestOrder(db, order, {paymentStatus: 'awaiting Stripe payment'}, bindings);
      const line = (name, amount, quantity) => ({price_data: {currency: 'usd', unit_amount: amount, product_data: {name: name.slice(0, 127)}}, quantity});
      const lines = order.items.map(i => line('[TEST] ' + [i.name, i.options].filter(Boolean).join(' · '), i.cents, i.qty));
      if (order.shipping) lines.push(line('Standard shipping', order.shipping, 1));
      if (order.tax) lines.push(line('Sales tax', order.tax, 1));
      const params = {mode: 'payment', line_items: lines, client_reference_id: id,
        metadata: {purpose: PAY_TEST_PURPOSE, test_order: id},
        payment_intent_data: {metadata: {purpose: PAY_TEST_PURPOSE, test_order: id}, description: 'Rang Outlet admin payment test ' + id.slice(0, 8).toUpperCase(), receipt_email: order.customer.email},
        customer_email: order.customer.email,
        success_url: 'https://rangoutlet.com/admin.html?paytest=success', cancel_url: 'https://rangoutlet.com/admin.html?paytest=cancel'};
      const session = await stripeCall(bindings, 'POST', 'checkout/sessions', params);
      await db.prepare("UPDATE orders SET remote=? WHERE id=?").bind(session.id, id).run();
      return reply(200, JSON.stringify({url: session.url, id, source: 'rangoutlet'}));
    }
    if (p === '/api/pay-test/refund') {
      const pi = String(body.paymentIntentId || '');
      if (!/^pi_[A-Za-z0-9]{1,200}$/.test(pi)) return reply(400, '{"error":"Missing the payment to refund."}');
      const check = await stripeCall(bindings, 'GET', 'payment_intents/' + pi, {});
      if (check.metadata?.purpose !== PAY_TEST_PURPOSE) return reply(403, '{"error":"Only admin test payments can be refunded here."}');
      const refund = await stripeCall(bindings, 'POST', 'refunds', {payment_intent: pi, reason: 'requested_by_customer'});
      return reply(200, JSON.stringify({refunded: true, status: refund.status, amount: refund.amount, source: 'rangoutlet'}));
    }
    return reply(404, '{}');
  } catch (e) {
    return reply(Number.isInteger(e.status) ? e.status : (e.code || 400), JSON.stringify({error: e.message || 'Payment test failed'}));
  }
}

// Main handler for the Orders API service binding
export async function handle(req, bindings, catalog) {
  const url = new URL(req.url), mode = modeFor(url);
  const reply = (status, body) => new Response(req.method==='HEAD'?null:body, {status, headers:{
    'content-type':'application/json', 'cache-control':'no-store', 'x-orders-contract':contract,
  }});
  
  // Admin paths are handled separately
  if (ADMIN_PATHS.has(url.pathname)) return handleAdmin(req, {...bindings, __catalog: catalog}, url, mode, reply);
  
  const methods = methodsFor(url.pathname);
  if (!methods) return reply(404,'{}');
  if (!methods.includes(req.method)) return reply(405,'{}');
  
  // Environment configuration for payment gateway
  const env = {catalog};
  for (const key of ['ORDERS','CHECKOUT_MODE','SHIPPING_CENTS','STATE_TAX_BPS','PAYPAL_MODE','PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET','PAYPAL_WEBHOOK_ID','PAYPAL_SDK','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET']) {
    env[key] = bindings['RANG_'+key];
  }
  
  const cfg = mode && mode===env.CHECKOUT_MODE && settings(env,url,mode==='test');
  if (!cfg) return reply(503,'{"error":"Clothing checkout unavailable."}');
  
  return api(req,env,url,cfg,reply);
}
