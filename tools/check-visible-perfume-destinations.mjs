// Read-only second-hop gate. Run in a production-access environment, without preview credentials.
// node tools/check-visible-perfume-destinations.mjs --live <candidate-routes.jsonl> <new-results.jsonl> [--concurrency N]
// A failing URL is rendered once more before the row is rejected, so a transient render
// does not hold a path. Both attempts are written; the second supersedes the first.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {resultFor, report, finalResults} from './destination-checks.mjs';

const DEFAULT_CONCURRENCY=6;
const MAX_CONCURRENCY=32;
const PROGRESS_EVERY=25;

export function parseOptions(argv, env=process.env) {
 const [flag,input,output,...rest]=argv;
 if(flag!=='--live'||!input||!output) throw Error('Supply --live, candidate JSONL, NEW result JSONL and CHROMIUM_EXECUTABLE');
 let rawConcurrency=env.DESTINATION_CHECK_CONCURRENCY??String(DEFAULT_CONCURRENCY);
 for(let i=0;i<rest.length;i++) {
  const arg=rest[i];
  if(arg==='--concurrency') {
   if(!rest[i+1]) throw Error('--concurrency requires an integer from 1 to 32');
   rawConcurrency=rest[++i];
  } else if(arg.startsWith('--concurrency=')) rawConcurrency=arg.slice('--concurrency='.length);
  else throw Error(`Unknown option: ${arg}`);
 }
 const concurrency=Number(rawConcurrency);
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>MAX_CONCURRENCY) {
  throw Error(`Concurrency must be an integer from 1 to ${MAX_CONCURRENCY}`);
 }
 if(!env.CHROMIUM_EXECUTABLE) throw Error('Supply CHROMIUM_EXECUTABLE');
 return {input,output,concurrency};
}

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const retryDelay=()=>1500+Math.floor(Math.random()*500);
const elapsedLabel=ms=>`${Math.floor(ms/60000)}m${String(Math.floor(ms/1000)%60).padStart(2,'0')}s`;

/**
 * Check distinct URLs with a fixed-size worker pool. Results are flushed in input order,
 * independent of completion order, preserving the historical JSONL structure exactly.
 * `inspect`, `pause`, `now`, and callbacks are injectable so scheduling can be tested offline.
 */
export async function runDestinationChecks({destinations,inspect,write=()=>{},concurrency=DEFAULT_CONCURRENCY,
 pause:wait=pause,retryDelayMs=retryDelay,afterRetryPauseMs=200,now=Date.now,progressEvery=PROGRESS_EVERY,onProgress=()=>{}}) {
 if(!Array.isArray(destinations)||typeof inspect!=='function') throw Error('destinations and inspect are required');
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>MAX_CONCURRENCY) throw Error(`Concurrency must be an integer from 1 to ${MAX_CONCURRENCY}`);
 if(!Number.isInteger(progressEvery)||progressEvery<1) throw Error('progressEvery must be a positive integer');
 const completed=new Array(destinations.length);
 const results=[];
 const started=now();
 let nextIndex=0,nextFlush=0,checked=0,failed=0,fatal;
 const flushReady=()=>{
  while(nextFlush<completed.length&&completed[nextFlush]!==undefined) {
   for(const record of completed[nextFlush]) { results.push(record);write(record); }
   nextFlush++;
  }
 };
 const worker=async()=>{
  while(!fatal) {
   const index=nextIndex++;
   if(index>=destinations.length)return;
   const {url,rows}=destinations[index];
   try {
    const firstEvidence=await inspect(url);
    const attempts=rows.map(row=>resultFor(row,url,firstEvidence,1));
    let final=attempts;
    if(attempts.some(result=>!result.pass)) {
     await wait(retryDelayMs(url,index));
     const secondEvidence=await inspect(url);
     final=rows.map(row=>resultFor(row,url,secondEvidence,2));
     attempts.push(...final);
     await wait(afterRetryPauseMs);
    }
    completed[index]=attempts;
    checked++;
    failed+=final.filter(result=>!result.pass).length;
    flushReady();
    if(checked%progressEvery===0||checked===destinations.length) {
     onProgress({checked,total:destinations.length,elapsedMs:now()-started,failures:failed});
    }
   } catch(error) {
    fatal??=error;
   }
  }
 };
 await Promise.all(Array.from({length:Math.min(concurrency,destinations.length)},worker));
 if(fatal) throw fatal;
 return {results,checked,failures:failed,elapsedMs:now()-started};
}

function readDestinations(input) {
 const byURL=new Map();
 for(const line of fs.readFileSync(input,'utf8').trimEnd().split('\n')) {
  const row=JSON.parse(line);
  if(!/^https:\/\/www\.perfumeregistry\.com\/products\/[a-z0-9-]+$/.test(row.candidateDestination)||!row.expectedName||!row.expectedSku||row.approval!=='not_approved') throw Error('Invalid gate input');
  if(!byURL.has(row.candidateDestination))byURL.set(row.candidateDestination,[]);
  byURL.get(row.candidateDestination).push(row);
 }
 return [...byURL].map(([url,rows])=>({url,rows}));
}

async function main() {
 const {input,output,concurrency}=parseOptions(process.argv.slice(2));
 const destinations=readDestinations(input);
 const fd=fs.openSync(output,'wx');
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
  const run=await runDestinationChecks({destinations,inspect,concurrency,
   write:record=>fs.writeSync(fd,JSON.stringify(record)+'\n'),
   onProgress:({checked,total,elapsedMs,failures})=>console.log(`Destination check ${checked}/${total}; elapsed ${elapsedLabel(elapsedMs)}; failures after retry ${failures}.`),
  });
  const final=finalResults(run.results),summary=report(final);
  console.log(`Checked ${destinations.length} destination URLs; ${summary.failed} source rows failed after a second check.`);
  for(const line of summary.lines)console.log(line);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
   `Checked ${summary.checked} rows; ${summary.failed} failed.\n\n${summary.lines.length?'```\n'+summary.lines.join('\n')+'\n```\n':'All selected destinations passed.\n'}`);
  if(summary.failed)process.exitCode=1;
 }finally{await browser?.close();fs.closeSync(fd);}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) await main();
