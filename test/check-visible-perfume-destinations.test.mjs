import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOptions,runDestinationChecks} from '../tools/check-visible-perfume-destinations.mjs';

const row=(i,url)=>({sourcePath:`/source/${String(i).padStart(3,'0')}`,expectedName:`Product ${i}`,expectedSku:String(i),url});
const evidence=(url,i)=>({http:200,redirected:false,finalURL:url,canonicals:[url],visibleH1:[`Product ${i}`],productSkus:[String(i)],notFoundText:false});
const destinations=(count)=>Array.from({length:count},(_,i)=>{
 const url=`https://example.test/product/${i}`;
 return {url,rows:[row(i,url)]};
});

function capture() {
 const records=[];
 return {records,write:record=>records.push(record)};
}

test('concurrency option defaults to six, supports CLI and environment overrides',()=>{
 assert.equal(parseOptions(['--live','in.jsonl','out.jsonl'],{CHROMIUM_EXECUTABLE:'/chromium'}).concurrency,6);
 assert.equal(parseOptions(['--live','in.jsonl','out.jsonl','--concurrency','4'],{CHROMIUM_EXECUTABLE:'/chromium'}).concurrency,4);
 assert.equal(parseOptions(['--live','in.jsonl','out.jsonl','--concurrency=3'],{CHROMIUM_EXECUTABLE:'/chromium',DESTINATION_CHECK_CONCURRENCY:'2'}).concurrency,3);
 assert.equal(parseOptions(['--live','in.jsonl','out.jsonl'],{CHROMIUM_EXECUTABLE:'/chromium',DESTINATION_CHECK_CONCURRENCY:'2'}).concurrency,2);
 assert.throws(()=>parseOptions(['--live','in.jsonl','out.jsonl','--concurrency','0'],{CHROMIUM_EXECUTABLE:'/chromium'}),/integer from 1 to 32/);
 assert.throws(()=>parseOptions(['--live','in.jsonl','out.jsonl','--nope'],{CHROMIUM_EXECUTABLE:'/chromium'}),/Unknown option/);
});

test('worker pool respects its concurrency bound and writes deterministic input order',async()=>{
 const items=destinations(12);
 let active=0,maxActive=0;
 const {records,write}=capture();
 const run=await runDestinationChecks({destinations:items,concurrency:3,write,
  inspect:async url=>{
   active++;maxActive=Math.max(maxActive,active);
   const index=Number(url.split('/').at(-1));
   await new Promise(resolve=>setTimeout(resolve,(12-index%6)*2));
   active--;
   return evidence(url,index);
  },
 });
 assert.equal(maxActive,3);
 assert.equal(run.checked,12);assert.equal(run.failures,0);
 assert.deepEqual(records.map(record=>record.sourcePath),items.map(item=>item.rows[0].sourcePath));
 assert.ok(records.every(record=>record.attempt===1&&record.pass));
});

test('a failing first render is retried once and the second result supersedes it',async()=>{
 const [item]=destinations(1);let calls=0;const delays=[];
 const {records,write}=capture();
 const run=await runDestinationChecks({destinations:[item],concurrency:1,write,
  inspect:async url=>++calls===1?{failure:'temporary render issue'}:evidence(url,0),
  retryDelayMs:()=>1750,pause:async ms=>delays.push(ms),
 });
 assert.equal(calls,2);assert.deepEqual(delays,[1750,200]);
 assert.deepEqual(records.map(record=>record.attempt),[1,2]);
 assert.equal(records[0].pass,false);assert.equal(records[1].pass,true);
 assert.equal(run.failures,0);assert.equal(run.results.length,2);
});

test('a persistent failure remains a failure after the unchanged one-retry policy',async()=>{
 const [item]=destinations(1);let calls=0;
 const run=await runDestinationChecks({destinations:[item],concurrency:2,
  inspect:async()=>{calls++;return {failure:'still unavailable'};},
  retryDelayMs:()=>0,pause:async()=>{},
 });
 assert.equal(calls,2);assert.equal(run.failures,1);
 assert.deepEqual(run.results.map(record=>record.attempt),[1,2]);
 assert.equal(run.results.at(-1).pass,false);
});

test('progress reports completed work, elapsed time, and final failures',async()=>{
 const items=destinations(5),events=[];let tick=100;
 await runDestinationChecks({destinations:items,concurrency:2,progressEvery:2,now:()=>tick+=100,
  inspect:async url=>evidence(url,Number(url.split('/').at(-1))),
  onProgress:event=>events.push(event),
 });
 assert.deepEqual(events.map(event=>event.checked),[2,4,5]);
 assert.ok(events.every(event=>event.total===5&&event.elapsedMs>0&&event.failures===0));
});

test('completion timing does not change the JSONL record sequence or shape',async()=>{
 const items=destinations(6);
 const runWithDelays=async reverse=>{
  const {records,write}=capture();
  await runDestinationChecks({destinations:items,concurrency:4,write,
   inspect:async url=>{
    const index=Number(url.split('/').at(-1));
    await new Promise(resolve=>setTimeout(resolve,reverse?index*2:(5-index)*2));
    return evidence(url,index);
   },
  });
  return records;
 };
 const [forward,reverse]=await Promise.all([runWithDelays(false),runWithDelays(true)]);
 assert.deepEqual(forward,reverse);
 assert.deepEqual(Object.keys(forward[0]),[
  'sourcePath','url','expectedName','expectedSku','http','redirected','finalURL','canonicals','visibleH1','productSkus','notFoundText','attempt','problems','pass','approval',
 ]);
});
