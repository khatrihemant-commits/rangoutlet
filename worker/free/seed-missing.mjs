// Compare the hosted build's validated seed to `wrangler kv key list` output.
// Existing content-addressed keys (including rollback versions) are never modified.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export function missingEntries(seed, listed) {
  if (!Array.isArray(listed) || !listed.every(row => typeof row?.name === 'string')) throw Error('Invalid KV key listing');
  const existing = new Set(listed.map(row => row.name));
  if (seed.length !== 64 || new Set(seed.map(row => row.key)).size !== 64) throw Error('Incomplete route seed');
  for (const {key,value} of seed) {
    if (key !== 'rang:b1:'+createHash('sha256').update(value).digest('hex')) throw Error('Invalid route seed digest');
  }
  return seed.filter(row => !existing.has(row.key));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [seed, list, output] = process.argv.slice(2);
  const read = p => JSON.parse(fs.readFileSync(p,'utf8'));
  const missing = missingEntries(read(seed), read(list));
  fs.writeFileSync(output, JSON.stringify(missing));
  console.log(`${missing.length} new route shards required`);
}
