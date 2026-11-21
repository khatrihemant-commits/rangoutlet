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
