// Usage: node unapproved-sale.mjs <repo-root>
// Checkout on the orders service with an EMPTY sellable_variants table (test mode, mocked gateway).
import fs from 'node:fs'; import path from 'node:path'; import {DatabaseSync} from 'node:sqlite'; import {pathToFileURL} from 'node:url';
const root = path.resolve(process.argv[2]) + '/';
const {api, settings} = await import(pathToFileURL(root + 'worker/free/commerce.mjs').href);
const catalog = JSON.parse(fs.readFileSync(root + 'assets/catalog.json'));
const sql = new DatabaseSync(':memory:'); sql.exec(fs.readFileSync(root + 'worker/free/orders.sql', 'utf8'));
const D1 = {prepare(q) { const s = sql.prepare(q); return {bind(...a) { return {run: () => s.run(...a), first: () => s.get(...a)}; }, all: () => ({results: s.all()})}; }};
const url = new URL('https://checkout-test-rangoutlet.khatrihemant.workers.dev/api/checkout');
const env = {CHECKOUT_MODE: 'test', ORDERS: D1, SHIPPING_CENTS: '0', STATE_TAX_BPS: '{}', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture', PAYPAL_MODE: 'sandbox', PAYPAL_CLIENT_ID: 'fixture', PAYPAL_CLIENT_SECRET: 'fixture', PAYPAL_WEBHOOK_ID: 'fixture', catalog: new Map(catalog.map(p => [p.id, p]))};
const gateway = (e, c, store) => ({async start(row) { await store.attach(row.id, 'r-' + row.id, 'https://example.invalid/pay'); return 'https://example.invalid/pay'; }});
const cfg = settings(env, url, true);
console.log('rows in sellable_variants:', sql.prepare('SELECT COUNT(*) AS n FROM sellable_variants').get().n);
for (const [id, claimed] of [['p6', null], ['p514', null], ['p6', 1]]) {
  const p = catalog.find(o => o.id === id), v = p.variants[0];
  const total = claimed ?? Math.round(v.price * 100);
  const body = {attempt: crypto.randomUUID(), provider: 'stripe', total, items: [{id, variant: 0, sku: v.sku, qty: 1}], customer: {name: 'Fixture', email: 'x@example.invalid', address: '1 Test Way', city: 'Test', state: 'NJ', zip: '08830', country: 'US'}};
  const res = await api(new Request(url, {method: 'POST', headers: {origin: url.origin, 'content-type': 'application/json'}, body: JSON.stringify(body)}), env, url, cfg, (status, text, headers) => new Response(text, {status, headers}), gateway);
  console.log(id, p.status, 'sku', v.sku, 'catalogue $' + v.price, 'client total', total / 100, '->', res.status, await res.text());
}
