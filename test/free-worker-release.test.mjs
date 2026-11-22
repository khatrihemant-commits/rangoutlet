import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {compile} from '../worker/free/build.mjs';

const root=new URL('../',import.meta.url);
const digest=createHash('sha256').update(JSON.stringify(compile().seed)).digest('hex');

test('Cloudflare build is build-only and validates the pinned seed without a staging receipt',()=>{
  const config=JSON.parse(readFileSync(new URL('../wrangler.json',import.meta.url)));
  assert.equal(config.build.command,'node worker/free/build.mjs --hosted');
  const env={...process.env};delete env.RANG_STAGED_SEED;
  const result=spawnSync(process.execPath,['worker/free/build.mjs','--hosted','--check-only'],{
    cwd:root,env,encoding:'utf8',timeout:30000
  });
  assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
});

test('production deploy build rejects missing and stale staged-seed receipts',()=>{
  for(const receipt of [undefined,'0'.repeat(64),digest]){
    const env={...process.env};
    if(receipt===undefined)delete env.RANG_STAGED_SEED;else env.RANG_STAGED_SEED=receipt;
    const result=spawnSync(process.execPath,['worker/free/build.mjs','--hosted','--require-staged','--check-only'],{
      cwd:root,env,encoding:'utf8',timeout:30000
    });
    assert.ifError(result.error);
    if(receipt===digest)assert.equal(result.status,0,result.stderr);
    else{assert.equal(result.status,1);assert.match(result.stderr,/Production publish blocked/);}
  }
});

test('standalone Worker build validates the pinned seed without publishing or requiring a receipt',()=>{
  const env={...process.env};delete env.RANG_STAGED_SEED;
  const result=spawnSync('npm',['run','build:worker','--','--check-only'],{
    cwd:root,env,encoding:'utf8',timeout:30000
  });
  assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
});
