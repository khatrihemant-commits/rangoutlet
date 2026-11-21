import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {compile} from '../worker/free/build.mjs';

// Use the actual production config: testing an invented command with --require-staged
// would still pass if someone removed that flag from the Cloudflare build.
test('production build rejects missing and stale stage receipts, accepts this exact seed',()=>{
  const config=JSON.parse(readFileSync(new URL('../wrangler.json',import.meta.url)));
  const [node,...args]=config.build.command.split(/\s+/);
  assert.equal(node,'node');
  const digest=createHash('sha256').update(JSON.stringify(compile().seed)).digest('hex');
  for(const receipt of [undefined,'0'.repeat(64),digest]){
    const env={...process.env};
    if(receipt===undefined)delete env.RANG_STAGED_SEED;else env.RANG_STAGED_SEED=receipt;
    const result=spawnSync(process.execPath,[...args,'--check-only'],{
      cwd:new URL('../',import.meta.url),env,encoding:'utf8',timeout:30000
    });
    assert.ifError(result.error);
    if(receipt===digest)assert.equal(result.status,0,result.stderr);
    else{assert.equal(result.status,1);assert.match(result.stderr,/Production publish blocked/);}
  }
});

test('standalone Worker build validates the pinned seed without publishing or requiring a receipt',()=>{
  const env={...process.env};delete env.RANG_STAGED_SEED;
  const result=spawnSync('npm',['run','build:worker','--','--check-only'],{
    cwd:new URL('../',import.meta.url),env,encoding:'utf8',timeout:30000
  });
  assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
});
