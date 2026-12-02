import test from 'node:test';
import assert from 'node:assert/strict';
import {problemsFor, resultFor, finalResults, report} from '../tools/destination-checks.mjs';

const row={sourcePath:'/products/old',expectedName:'Ajyad  Baroque Eau De Parfum',expectedSku:'569070'};
const url='https://www.perfumeregistry.com/products/ajyad-baroque';
const good={http:200,redirected:false,finalURL:url,canonicals:[url],visibleH1:['ajyad baroque eau de parfum'],productSkus:['569070'],notFoundText:false};

test('a clean destination passes every rule',()=>assert.deepEqual(problemsFor(row,url,good),[]));

test('an unreported failure is still a failure, not an empty pass',()=>{
 assert.deepEqual(problemsFor(row,url,{failure:'Timeout 25000ms exceeded'}),['Timeout 25000ms exceeded']);
 assert.equal(resultFor(row,url,{failure:'net::ERR_FAILED'},1).pass,false);
});

test('a product H1 may append structured catalog metadata to the exact expected title',()=>{
 const heading=`${row.expectedName} · Eau De Parfum · 1.7 oz · Unspecified · SKU ${row.expectedSku}`;
 assert.deepEqual(problemsFor(row,url,{...good,visibleH1:[heading]}),[]);
});

test('appended H1 metadata must retain the exact title and expected SKU',()=>{
 const validPrefix=`${row.expectedName} · Eau De Parfum · 1.7 oz · Unspecified · SKU `;
 assert.deepEqual(problemsFor(row,url,{...good,visibleH1:[`${validPrefix}463402`]}),['visible identity mismatch; manual review']);
 assert.deepEqual(problemsFor(row,url,{...good,visibleH1:[`Different Product · Eau De Parfum · 1.7 oz · Unspecified · SKU ${row.expectedSku}`]}),['visible identity mismatch; manual review']);
 assert.deepEqual(problemsFor(row,url,{...good,visibleH1:[`${row.expectedName} · Eau De Parfum · Unspecified · SKU ${row.expectedSku}`]}),['visible identity mismatch; manual review']);
 assert.deepEqual(problemsFor(row,url,{...good,visibleH1:[row.expectedName,row.expectedName]}),['visible identity mismatch; manual review']);
});

test('missing Product SKU, canonical drift and soft 404 are each rejected',()=>{
 assert.deepEqual(problemsFor(row,url,{...good,productSkus:['463402']}),['expected Product SKU absent']);
 assert.deepEqual(problemsFor(row,url,{...good,canonicals:[url+'?variant=1']}),['canonical mismatch']);
 assert.deepEqual(problemsFor(row,url,{...good,notFoundText:true}),['possible soft 404']);
 assert.deepEqual(problemsFor(row,url,{...good,http:404,visibleH1:['Page Not Found']}),
  ['not a direct final HTTP 200','visible identity mismatch; manual review']);
});

test('a second attempt supersedes the first for the same path',()=>{
 const first=resultFor(row,url,{...good,productSkus:[]},1), second=resultFor(row,url,good,2);
 const final=finalResults([first,second]);
 assert.equal(final.length,1);assert.equal(final[0].attempt,2);assert.equal(final[0].pass,true);
 assert.equal(report(final).failed,0);
});

test('failure lines name the path, destination and reason',()=>{
 const final=[resultFor(row,url,{...good,productSkus:['463402']},2)];
 const out=report(final);
 assert.equal(out.failed,1);assert.match(out.lines[0],/FAIL \/products\/old -> https:\/\/www\.perfumeregistry\.com\/products\/ajyad-baroque \(attempt 2\): expected Product SKU absent/);
});
