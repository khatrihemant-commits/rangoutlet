// Read-only second-hop gate. Run in a production-access environment, without preview credentials.
// node tools/check-visible-perfume-destinations.mjs --live <candidate-routes.jsonl> <new-results.jsonl>
import fs from 'node:fs';
import {chromium} from 'playwright-core';
const [flag,input,output]=process.argv.slice(2);
if (flag!=='--live'||!input||!output||!process.env.CHROMIUM_EXECUTABLE) throw Error('Supply --live, candidate JSONL, NEW result JSONL and CHROMIUM_EXECUTABLE');
const byURL=new Map();
for(const line of fs.readFileSync(input,'utf8').trimEnd().split('\n')) {
  const r=JSON.parse(line);
  if(!/^https:\/\/www\.perfumeregistry\.com\/products\/[a-z0-9-]+$/.test(r.candidateDestination)||!r.expectedName||!r.expectedSku||r.approval!=='not_approved') throw Error('Invalid gate input');
  if(!byURL.has(r.candidateDestination))byURL.set(r.candidateDestination,[]);
  byURL.get(r.candidateDestination).push(r);
}
const fd=fs.openSync(output,'wx');let browser;let failures=0;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE});
 // A fresh browser context has no login state, Authorization or preview cookies.
 const context=await browser.newContext({serviceWorkers:'block'});
 for(const [url,rows] of byURL) {
  const page=await context.newPage();let evidence={};let failure;
  try {
   const res=await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});
   await page.locator('h1:visible').first().waitFor({timeout:8000});
   const dom=await page.evaluate(()=>{
    const productSkus=[];
    function visit(obj){if(!obj||typeof obj!=='object')return;
      if([obj['@type']].flat().includes('Product')&&obj.sku!=null)productSkus.push(String(obj.sku));
      Object.values(obj).forEach(visit);
    }
    for(const el of document.querySelectorAll('script[type="application/ld+json"]')){try{visit(JSON.parse(el.textContent));}catch{}}
    return {canonicals:Array.from(document.querySelectorAll('link[rel~="canonical"]'),el=>el.href),productSkus,
      notFoundText:/\b(?:product (?:was )?not found|page (?:was )?not found|404 not found|we (?:couldn.t|could not) find (?:this|that) (?:product|page))\b/i.test(document.body.innerText)};
   });
   evidence={http:res?.status(),redirected:!!res?.request().redirectedFrom(),finalURL:page.url(),visibleH1:await page.locator('h1:visible').allInnerTexts(),...dom};
  }catch(err){failure=String(err.message).split('\n')[0];}
  finally{await page.close();}
  const norm=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  for(const r of rows){const problems=[];
   if(failure)problems.push(failure);else{
    if(evidence.http!==200||evidence.redirected||evidence.finalURL!==url)problems.push('not a direct final HTTP 200');
    if(evidence.canonicals.length!==1||evidence.canonicals[0]!==url)problems.push('canonical mismatch');
    if(evidence.visibleH1.length!==1||norm(evidence.visibleH1[0])!==norm(r.expectedName))problems.push('visible identity mismatch; manual review');
    if(!evidence.productSkus.includes(r.expectedSku))problems.push('expected Product SKU absent');
    if(evidence.notFoundText)problems.push('possible soft 404');
   }
   if(problems.length)failures++;
   fs.writeSync(fd,JSON.stringify({sourcePath:r.sourcePath,url,expectedName:r.expectedName,expectedSku:r.expectedSku,...evidence,problems,pass:!problems.length,approval:'not_approved'})+'\n');
  }
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 console.log(`Checked ${byURL.size} destination URLs; ${failures} source rows failed or require review.`);if(failures)process.exitCode=1;
}finally{await browser?.close();fs.closeSync(fd);}
