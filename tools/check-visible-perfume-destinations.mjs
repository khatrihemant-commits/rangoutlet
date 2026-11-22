// Read-only second-hop gate. Run in a production-access environment, without preview credentials.
// node tools/check-visible-perfume-destinations.mjs --live <candidate-routes.jsonl> <new-results.jsonl>
// A failing URL is rendered once more before the row is rejected, so a transient render
// does not hold a path. Both attempts are written; the second supersedes the first.
import fs from 'node:fs';
import {chromium} from 'playwright-core';
import {resultFor, report, finalResults} from './destination-checks.mjs';
const [flag,input,output]=process.argv.slice(2);
if (flag!=='--live'||!input||!output||!process.env.CHROMIUM_EXECUTABLE) throw Error('Supply --live, candidate JSONL, NEW result JSONL and CHROMIUM_EXECUTABLE');
const byURL=new Map();
for(const line of fs.readFileSync(input,'utf8').trimEnd().split('\n')) {
  const r=JSON.parse(line);
  if(!/^https:\/\/www\.perfumeregistry\.com\/products\/[a-z0-9-]+$/.test(r.candidateDestination)||!r.expectedName||!r.expectedSku||r.approval!=='not_approved') throw Error('Invalid gate input');
  if(!byURL.has(r.candidateDestination))byURL.set(r.candidateDestination,[]);
  byURL.get(r.candidateDestination).push(r);
}
const fd=fs.openSync(output,'wx');
const results=[];
const write=record=>{results.push(record);fs.writeSync(fd,JSON.stringify(record)+'\n');};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE});
 // A fresh browser context has no login state, Authorization or preview cookies.
 const context=await browser.newContext({serviceWorkers:'block'});
 const inspect=async url=>{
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
  return {...evidence,failure};
 };
 for(const [url,rows] of byURL) {
  const firstEvidence=await inspect(url);
  const first=rows.map(r=>resultFor(r,url,firstEvidence,1));
  first.forEach(write);
  if(!first.some(r=>!r.pass))continue;
  // Re-render only the failing URL, once, after a short pause.
  await pause(1500);
  const second=await inspect(url);
  for(const r of rows)write(resultFor(r,url,second,2));
  await pause(200);
 }
 const final=finalResults(results), summary=report(final);
 console.log(`Checked ${byURL.size} destination URLs; ${summary.failed} source rows failed after a second check.`);
 for(const line of summary.lines)console.log(line);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
   `Checked ${summary.checked} rows; ${summary.failed} failed.\n\n${summary.lines.length?'```\n'+summary.lines.join('\n')+'\n```\n':'All selected destinations passed.\n'}`);
 if(summary.failed)process.exitCode=1;
}finally{await browser?.close();fs.closeSync(fd);}
