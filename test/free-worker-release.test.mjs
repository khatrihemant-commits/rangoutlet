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

// Cloudflare's dashboard Git build runs Wrangler with WORKERS_CI set; it must never publish.
test('a dashboard Git build cannot publish, while build-only and local commands still work',()=>{
  const run=(vars)=>{
    const env={...process.env,...vars};
    for(const name of ['RANG_STAGED_SEED','WORKERS_CI','WRANGLER_COMMAND'])if(!(name in vars))delete env[name];
    return spawnSync(process.execPath,['worker/free/build.mjs','--hosted','--check-only'],{cwd:root,env,encoding:'utf8',timeout:30000});
  };
  for(const command of ['deploy','versions upload']){
    const blocked=run({WORKERS_CI:'1',WRANGLER_COMMAND:command});
    assert.equal(blocked.status,1,command);assert.match(blocked.stderr,/Production publish blocked/);
  }
  for(const vars of [{WORKERS_CI:'1'},{WRANGLER_COMMAND:'deploy'},{WORKERS_CI:'1',WRANGLER_COMMAND:'dev'},{WORKERS_CI:'1',WRANGLER_COMMAND:'deploy',RANG_STAGED_SEED:digest}]){
    const ok=run(vars);assert.equal(ok.status,0,JSON.stringify(vars)+' '+ok.stderr);
  }
});

// Seed documents are content-addressed, so anything time-dependent in a page
// changes the fingerprint. Run the pinned build as if it were later.
const clock=now=>'data:text/javascript,'+encodeURIComponent(`const t=${Date.parse(now)},D=Date;globalThis.Date=class extends D{constructor(...a){super(...(a.length?a:[t]))}static now(){return t}};`);
test('the pinned seed is identical when the build runs in 2026, 2027 or later',()=>{
  const digests=new Set();
  for(const now of ['2026-12-31T23:59:59Z','2027-01-01T00:00:00Z','2035-06-15T12:00:00Z']){
    const env={...process.env};delete env.RANG_STAGED_SEED;
    const run=args=>spawnSync(process.execPath,['--import',clock(now),...args],{cwd:root,env,encoding:'utf8',timeout:60000});
    const check=run(['worker/free/build.mjs','--hosted','--check-only']);
    assert.equal(check.status,0,now+': '+check.stderr);
    const seed=run(['--input-type=module','-e',"import {createHash} from 'node:crypto';const {compile}=await import('./worker/free/build.mjs');console.log(new Date().getUTCFullYear(),createHash('sha256').update(JSON.stringify(compile().seed)).digest('hex'))"]);
    assert.equal(seed.status,0,seed.stderr);
    const [year,hash]=seed.stdout.trim().split(' ');
    assert.equal(year,now.slice(0,4),'the simulated clock must be in effect');
    digests.add(hash);
  }
  assert.equal(digests.size,1,'route seed changes with the build date');
});
