// Checkout with fake providers: the real storefront Worker forwards to the real
// orders service, configured with the production vars and a SQLite stand-in for
// D1. No network: any outbound request fails the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {makeWorker} from '../worker/free/handler.mjs';
import {handle} from '../worker/orders-api/handle.mjs';
import {api, orders, settings} from '../worker/free/commerce.mjs';
import payment from '../server/payments.js';
import {parity} from '../tools/price-list-parity.mjs';

const require = createRequire(import.meta.url);
const {priceListHash} = require('../server/price-list.js');
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const catalog = JSON.parse(read('../assets/catalog.json'));
// The same projection the orders service bundle embeds (worker/orders-api/build.mjs).
const embed = list => new Map(list.map(({id, title, status, variants}) =>
  [id, {title, status, variants: variants.map(({sku, price, options}) => ({sku, price, options}))}]));
const production = JSON.parse(read('../wrangler.orders.json')).vars;
const secrets = {RANG_STRIPE_SECRET_KEY: 'sk_live_fake', RANG_STRIPE_WEBHOOK_SECRET: 'whsec_fake', RANG_ORDERS_ADMIN_PASSWORD: 'fake-admin-password'};
const ORIGIN = 'https://rangoutlet.com';

function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(read('../worker/free/orders.sql'));
  return {sql, prepare: q => ({bind: (...args) => ({
    run: async () => sql.prepare(q).run(...args),
    first: async () => sql.prepare(q).get(...args),
    all: async () => ({results: sql.prepare(q).all(...args)}),
  })})};
}

function store({ordersCatalog = embed(catalog), direct = false} = {}) {
  const db = d1();
  const bindings = {...production, ...secrets, RANG_ORDERS: db};
  const env = {ROUTING_MODE: 'production', CHECKOUT_MODE: 'live', ADMIN_PASSWORD: secrets.RANG_ORDERS_ADMIN_PASSWORD,
    ORDERS_API: {fetch: req => handle(req, bindings, ordersCatalog)},
    // The admin's other path: its own binding to the orders database.
    ...(direct && {RANG_ORDERS_DB: db, RANG_DIRECT_D1: '1'})};
  const worker = makeWorker([]);
  const call = async (path, {method = 'POST', body, origin = ORIGIN, headers = {}} = {}) => {
    const r = await worker.fetch(new Request(ORIGIN + path, {method, headers: {origin, 'content-type': 'application/json', ...headers},
      body: body === undefined ? undefined : JSON.stringify(body)}), env);
    return {status: r.status, body: await r.json().catch(() => null)};
  };
  const admin = async (body) => call('/admin/api/orders', body
    ? {body, headers: {'x-admin-password': secrets.RANG_ORDERS_ADMIN_PASSWORD}}
    : {method: 'GET', headers: {'x-admin-password': secrets.RANG_ORDERS_ADMIN_PASSWORD}});
  const row = id => db.sql.prepare('SELECT * FROM orders WHERE id=?').get(id);
  return {db, call, admin, row};
}

const product = catalog.find(p => p.id === 'p6');
const cart = (extra = {}) => ({
  attempt: crypto.randomUUID(), provider: 'paypal', total: Math.round(product.variants[0].price * 100) + Number(production.RANG_SHIPPING_CENTS),
  items: [{id: product.id, variant: 0, sku: product.variants[0].sku, qty: 1}],
  customer: {name: 'Test Buyer', email: 'buyer@example.invalid', address: '1 Test Way', city: 'Iselin', state: 'NJ', zip: '08830', country: 'US'},
  ...extra,
});
const report = (id, total, ids = 'A') => ({id, paypalOrderId: 'ORDER-' + ids + 'FAKE', captureId: 'CAPTURE-' + ids + 'FAKE', status: 'COMPLETED', amount: (total / 100).toFixed(2), currency: 'USD'});

test.beforeEach(t => t.mock.method(globalThis, 'fetch', async url => { throw Error('outbound request: ' + url); }));

test('the live configuration is PayPal in-browser mode with both providers and this price list', async () => {
  const shop = (await store().call('/api/shop', {method: 'GET'})).body;
  assert.equal(shop.paypalMode, 'sdk');
  assert.deepEqual(shop.providers, {stripe: true, paypal: true, demo: false});
  assert.equal(shop.priceList, await priceListHash(catalog.map(p => [p.id, p])));
});

test('a browser-reported PayPal capture never marks an order paid; the owner verifies it', async () => {
  const s = store(), order = cart();
  assert.equal((await s.call('/api/checkout', {body: {...order, total: order.total - 1}})).status, 409);
  const started = (await s.call('/api/checkout', {body: order})).body;
  assert.equal(started.sdk, true);
  assert.equal(started.order.total, order.total);
  assert.equal((await s.call('/api/paypal-complete', {body: report(started.id, order.total - 1)})).status, 409);
  assert.equal((await s.call('/api/paypal-complete', {body: {...report(started.id, order.total), captureId: 'x'}})).status, 400);
  assert.equal((await s.call('/api/paypal-complete', {body: report(started.id, order.total), origin: 'https://elsewhere.invalid'})).status, 403);
  assert.equal(s.row(started.id).status, 'pending');

  // Ids PayPal never issued, with the right amount.
  const forged = await s.call('/api/paypal-complete', {body: report(started.id, order.total)});
  assert.deepEqual(forged.body, {id: started.id, status: 'review'});
  assert.equal(s.row(started.id).paid_at, null);
  assert.equal((await s.call('/api/order', {body: {id: started.id}})).body.status, 'review');
  assert.equal((await s.call('/api/checkout', {body: order})).body.url, '/receipt?id=' + started.id, 'no second PayPal buttons');

  // The same PayPal ids cannot be claimed for another order.
  const second = (await s.call('/api/checkout', {body: cart()})).body;
  assert.notEqual((await s.call('/api/paypal-complete', {body: report(second.id, order.total)})).status, 200);
  assert.equal(s.row(second.id).status, 'pending');

  const listed = () => s.admin().then(r => r.body.orders.find(o => o.id === started.id));
  let entry = await listed();
  assert.equal(entry.status, 'review');
  assert.equal(entry.paypalUnverified, true);
  assert.equal(entry.paypalTransactionId, 'CAPTURE-AFAKE');
  // Saving tracking or changing status without the check keeps the warning.
  await s.admin({orderId: started.id, status: 'review', trackingNumber: '9400'});
  assert.equal((await listed()).paypalUnverified, true);
  assert.equal((await s.admin({orderId: started.id, status: 'paid', paypalVerified: true})).status, 200);
  entry = await listed();
  assert.equal(entry.status, 'paid');
  assert.equal(entry.paypalUnverified, false);
});

test('the direct-database admin path shows and clears the same flag', async () => {
  const s = store({direct: true}), order = cart();
  const started = (await s.call('/api/checkout', {body: order})).body;
  await s.call('/api/paypal-complete', {body: report(started.id, order.total)});
  const listed = () => s.admin().then(r => r.body.orders.find(o => o.id === started.id));
  assert.equal((await listed()).paypalUnverified, true);
  await s.admin({orderId: started.id, status: 'review'});
  assert.deepEqual((({status, paypalUnverified}) => [status, paypalUnverified])(await listed()), ['review', true]);
  await s.admin({orderId: started.id, status: 'paid', paypalVerified: true});
  assert.deepEqual((({status, paypalUnverified}) => [status, paypalUnverified])(await listed()), ['paid', false]);
});

test('a price changed in one deployment only is refused, never charged differently', async () => {
  const stale = structuredClone(catalog);
  stale.find(p => p.id === product.id).variants[0].price += 1;
  const s = store({ordersCatalog: embed(stale)});
  const r = await s.call('/api/checkout', {body: cart()});
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Prices changed. Review the cart.');
  assert.equal(s.db.sql.prepare('SELECT COUNT(*) n FROM orders').get().n, 0);

  const shop = async () => (await s.call('/api/shop', {method: 'GET'})).body;
  const checked = await parity({catalog, shop});
  assert.equal(checked.ok, false);
  assert.match(checked.message, /different price list/);
  assert.equal((await parity({catalog: stale, shop})).ok, true);
});

test('archived items and tampered lines are refused', async () => {
  const s = store(), archived = catalog.find(p => p.status === 'archived' && p.variants[0].price > 0);
  for (const items of [
    [{id: archived.id, variant: 0, sku: archived.variants[0].sku, qty: 1}],
    [{id: product.id, variant: 0, sku: 'wrong', qty: 1}],
    [{id: product.id, variant: 0, sku: product.variants[0].sku, qty: 0}],
  ]) assert.notEqual((await s.call('/api/checkout', {body: cart({items})})).status, 200, JSON.stringify(items));
  assert.equal(s.db.sql.prepare('SELECT COUNT(*) n FROM orders').get().n, 0);
});

test('price-list parity: waits for the orders deploy, then fails; warns when the service cannot say', async () => {
  const want = await priceListHash(catalog.map(p => [p.id, p]));
  let answers = [{priceList: 'old'}, {priceList: 'old'}, {priceList: want}];
  const shop = async () => answers.length > 1 ? answers.shift() : answers[0];
  const sleep = async () => {};
  assert.equal((await parity({catalog, shop, waitMs: 60000, sleep})).ok, true);
  answers = [{priceList: 'old'}];
  assert.equal((await parity({catalog, shop, waitMs: 60000, sleep})).ok, false);
  assert.deepEqual((({ok, warning}) => ({ok, warning}))(await parity({catalog, shop: async () => ({providers: {}})})), {ok: true, warning: true});
  assert.equal((await parity({catalog, shop: async () => { throw Error('502 without JSON'); }})).ok, false);
});

test('a live Stripe order is paid only by a signed, matching, paid session', async () => {
  const {default: Stripe} = await import('stripe');
  const db = d1();
  const env = {ORDERS: db, catalog: embed(catalog), CHECKOUT_MODE: 'live', SHIPPING_CENTS: production.RANG_SHIPPING_CENTS,
    STATE_TAX_BPS: production.RANG_STATE_TAX_BPS, PAYPAL_MODE: 'live', PAYPAL_CLIENT_ID: production.RANG_PAYPAL_CLIENT_ID, PAYPAL_SDK: '1',
    STRIPE_SECRET_KEY: secrets.RANG_STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: secrets.RANG_STRIPE_WEBHOOK_SECRET};
  const url = new URL(ORIGIN + '/api/checkout'), cfg = settings(env, url, false);
  let created;
  const stripe = {webhooks: new Stripe(env.STRIPE_SECRET_KEY).webhooks, checkout: {sessions: {create: async args => {
    created = args;
    return {id: 'cs_live_fake', url: 'https://checkout.stripe.com/fake'};
  }}}};
  const gateway = (env, cfg, st) => payment.payments(env, cfg, st, fetch, stripe);
  const send = async (path, body, headers) => {
    const u = new URL(path, ORIGIN);
    const r = await api(new Request(u, {method: 'POST', headers: headers ?? {origin: ORIGIN, 'content-type': 'application/json'}, body}), env, u, cfg,
      (status, text, h) => new Response(text, {status, headers: h}), gateway);
    return {status: r.status, body: await r.json()};
  };
  const order = cart({provider: 'stripe'});
  const started = await send('/api/checkout', JSON.stringify(order));
  assert.equal(started.body.url, 'https://checkout.stripe.com/fake');
  assert.equal(created.line_items.reduce((n, l) => n + l.price_data.unit_amount * l.quantity, 0), order.total);

  const event = session => JSON.stringify({type: 'checkout.session.completed', data: {object: {id: 'cs_live_fake', client_reference_id: started.body.id,
    metadata: {order: started.body.id}, currency: 'usd', amount_total: order.total, livemode: true, status: 'complete', payment_status: 'paid',
    payment_intent: 'pi_fake', ...session}}});
  const hook = (body, signature = stripe.webhooks.generateTestHeaderString({payload: body, secret: env.STRIPE_WEBHOOK_SECRET})) =>
    send('/api/webhooks/stripe', body, {'stripe-signature': signature});
  const status = () => orders(db, 'live').read(started.body.id).then(r => r.status);
  assert.equal((await hook(event({}), 'forged')).status, 400);
  assert.equal((await hook(event({amount_total: 1}))).status, 409);
  assert.equal((await hook(event({payment_status: 'unpaid', status: 'open'}))).status, 200);
  assert.equal(await status(), 'pending');
  assert.equal((await hook(event({}))).status, 200);
  assert.equal(await status(), 'paid');
});
