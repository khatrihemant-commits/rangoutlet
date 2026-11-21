const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
test('bag renders and remains editable before and after shop API failure',async()=>{
  const content={},list=[{id:'p1',sku:'sku1',qty:1,variant:0}]; let offline;
  const bag={read:()=>list, same:(a,b)=>a===b, write:()=>{}, canCheckout:s=>!!s?.providers?.stripe};
  const ctx={URLSearchParams,Intl,location:{pathname:'/cart',search:''},Bag:bag,
    document:{querySelector:()=>content,addEventListener(){}},window:{addEventListener(){}},
    fetch:url=>url==='/api/shop'?new Promise((_,reject)=>{offline=reject}):Response.json([{id:'p1',title:'Test garment',photos:[],status:'active',variants:[{price:12,sku:'sku1',options:[]}]}])};
  const run=vm.runInNewContext(fs.readFileSync('assets/shop.js','utf8'),ctx);
  await new Promise(resolve=>setImmediate(resolve));assert.match(content.innerHTML,/Test garment/);assert.doesNotMatch(content.innerHTML,/href="\/checkout"|Free<\/strong>/);
  offline(Error('unavailable'));await run;
  content.onclick({target:{closest:()=>({dataset:{action:'plus',index:'0'}})}});assert.equal(list[0].qty,2);assert.match(content.innerHTML,/\$24\.00/);
});

test('delayed Stripe and PayPal availability enables checkout without losing a bag edit', async () => {
  const storage = new Map(), content = {};
  const window = { addEventListener() {} };
  const ctx = vm.createContext({
    URLSearchParams, Intl, location: { pathname: '/cart', search: '' }, window,
    localStorage: { getItem: key => storage.get(key), setItem: (key, val) => storage.set(key, val) },
    document: { querySelector: s => s === '#store-content' ? content : null, addEventListener() {} },
  });
  vm.runInContext(fs.readFileSync('assets/bag.js', 'utf8'), ctx);
  ctx.Bag = window.Bag;
  ctx.Bag.add({ id: 'p1', variant: 0, sku: 'sku1' });

  const shop = Promise.withResolvers(), requested = Promise.withResolvers();
  ctx.fetch = url => {
    if (url === '/api/shop') { requested.resolve(); return shop.promise; }
    assert.equal(url, '/assets/catalog.json');
    return Response.json([{ id: 'p1', title: 'Garment', photos: [], status: 'active',
      variants: [{ sku: 'sku1', price: 12, options: [] }] }]);
  };
  const render = vm.runInContext(fs.readFileSync('assets/shop.js', 'utf8'), ctx);
  await Promise.race([requested.promise, render]);
  assert.match(content.innerHTML, /Garment/);
  assert.doesNotMatch(content.innerHTML, /href="\/checkout"/);
  content.onclick({ target: { closest: () => ({ dataset: { action: 'plus', index: '0' } }) } });

  shop.resolve(Response.json({ providers: { stripe: true, paypal: true, demo: false }, shipping: 500, taxes: {} }));
  await render;
  assert.equal(ctx.Bag.read()[0].qty, 2);
  assert.match(content.innerHTML, /href="\/checkout"/);
  assert.match(content.innerHTML, /Estimated total<\/span><strong>\$29\.00/);
});
