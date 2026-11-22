// Build an additive ES module for the Orders API service binding (RangOutletOrders)
// Reuses the PerfumeRegistry worker-thread build pattern but scoped to RangOutlet.
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const dir=fileURLToPath(new URL('.',import.meta.url));
// Load catalog for the payment gateway product verification
const rows=JSON.parse(readFileSync(new URL('../../assets/catalog.json',import.meta.url),'utf8'))
  .map(({id,title,status,variants})=>[id,{title,status,variants:variants.map(({sku,price,options})=>({sku,price,options}))}]);

// Build the worker entrypoint
await build({
  stdin:{
    contents:`// BUILD_PARAM_VERSION: 2026-11-22-0806-FIX-AGAIN-6FD7
import {WorkerEntrypoint} from 'cloudflare:workers';
import {handle} from './handle.mjs';
const catalog=new Map(${JSON.stringify(rows)});\nexport class RangOutletOrders extends WorkerEntrypoint {\n  fetch(req){return handle(req,this.env,catalog);}\n}`,
    resolveDir:dir
  },
  bundle:true,
  minify:true,
  format:'esm',
  platform:'browser',
  conditions:['workerd'],
  external:['cloudflare:workers'],
  outfile:fileURLToPath(new URL('../../.cache/shared-orders/rangoutlet-orders.mjs',import.meta.url))
});
console.log('RangOutlet Orders API service built successfully.');