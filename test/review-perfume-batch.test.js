const test = require('node:test');
const assert = require('node:assert/strict');
const lookup = require('../tools/review-perfume-batch')('https://3002-example.e2b.app');
const path = '/products/1-million-cologne-by-paco-rabanne-eau-de-toilette-spray-tester';
const dest = 'https://www.perfumeregistry.com/products/paco-rabanne-1-million-eau-de-toilette-spray-tester-3-4-oz';
test('batch 1: host + exact raw request, only GET/HEAD, no unchecked expansion', () => {
  for (const host of ['rangoutlet.com','WWW.RANGOUTLET.COM','3002-example.e2b.app']) {
    for (const method of ['GET','HEAD']) assert.equal(lookup(method,host,path),dest);
    for (const suffix of ['?','?variant=123','?utm_source=test','/']) assert.equal(lookup('GET',host,path+suffix),null);
    assert.equal(lookup('GET',host,'/collections/clutch'+path),null);
    assert.equal(lookup('POST',host,path),null);
  }
  assert.equal(lookup('GET','www.rangoutlet.com.invalid',path),null);
});
