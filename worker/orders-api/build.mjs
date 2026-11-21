// Build an additive ES module, not a replacement for the dashboard-managed Worker.
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url));
const rows=JSON.parse(readFileSync(new URL('../../assets/catalog.json',import.meta.url),'utf8'))
  .map(({id,title,status,variants})=>[id,{title,status,variants:variants.map(({sku,price,options})=>({sku,price,options}))}]);
await build({stdin:{contents:`import {WorkerEntrypoint} from 'cloudflare:workers';
import {handle} from './handle.mjs';
const catalog=new Map(${JSON.stringify(rows)});
export class RangOutletOrders extends WorkerEntrypoint {fetch(req){return handle(req,this.env,catalog);}}`,resolveDir:dir},
 bundle:true,minify:true,format:'esm',platform:'browser',conditions:['workerd'],external:['cloudflare:workers'],
 outfile:fileURLToPath(new URL('../../.cache/shared-orders/rangoutlet-orders.mjs',import.meta.url))});
