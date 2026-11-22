import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {rejectedPaths, summarize} from '../tools/live-gate-status.mjs';

const read=p=>fs.readFileSync(new URL('../migration-review/gsc-nov/'+p,import.meta.url),'utf8').trim().split('\n').map(JSON.parse);
const selected=read('pattern-routes.jsonl'), rejected=read('live-rejected.jsonl');

test('a failing selected row is reported for holding, not approval',()=>{
 const held=new Set(selected.slice(0,11).map(r=>r.sourcePath));
 const results=selected.map(r=>({sourcePath:r.sourcePath,pass:!held.has(r.sourcePath),problems:held.has(r.sourcePath)?['expected Product SKU absent']:[]}));
 const report=summarize(selected,results);
 assert.equal(report.selected,571);
 assert.equal(report.passed,560);
 assert.deepEqual(new Set(report.paths),held);
 assert.deepEqual(report.unknown,[]);
});

test('a gate result outside the selected queue is reported as unknown',()=>{
 const results=selected.map(r=>({sourcePath:r.sourcePath,pass:true,problems:[]}))
  .concat([{sourcePath:'/products/not-selected',pass:false,problems:['possible soft 404']}]);
 assert.deepEqual(summarize(selected,results).unknown,['/products/not-selected']);
});

test('a problem list fails a row even when pass was recorded true',()=>{
 assert.deepEqual(rejectedPaths([{sourcePath:'/x',pass:true,problems:['canonical mismatch']}]),['/x']);
});

test('no rejected path is selected for redirect',()=>{
 const paths=new Set(selected.map(r=>r.sourcePath));
 for(const r of rejected)assert.ok(!paths.has(r.sourcePath),r.sourcePath);
 for(const r of rejected)assert.equal(r.approval,'not_approved');
});
