// Before publishing the storefront: does the live orders service charge from the
// same price list as this checkout? Reads GET /api/shop only.
//
//   node tools/price-list-parity.mjs [--origin https://rangoutlet.com] [--wait <seconds>]
//
// Exits 1 if they still differ after waiting. A service that does not report a
// price list yet (deployed before this check) gets a warning, not a failure.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const load = createRequire(import.meta.url);

export async function parity({catalog, shop, waitMs = 0, everyMs = 15000, sleep = ms => new Promise(r => setTimeout(r, ms))}) {
  const want = await load('../server/price-list.js').priceListHash(catalog.map(p => [p.id, p]));
  for (let waited = 0; ; waited += everyMs) {
    let got = null, error = null;
    try { got = (await shop()).priceList ?? null; } catch (e) { error = e.message; }
    if (got === want) return {ok: true, message: 'The orders service charges from this price list.'};
    if (!error && got === null) return {ok: true, warning: true, message: 'The orders service does not report its price list (not yet redeployed, or checkout is off). Deploy it so this can be checked.'};
    if (waited >= waitMs) return {ok: false, message: error
      ? `Could not read /api/shop: ${error}`
      : 'The orders service charges from a different price list: publishing now would make checkout reject carts. Deploy the orders service from the same commit first (Publish orders service), then run this again.'};
    await sleep(everyMs);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
  const origin = arg('--origin') ?? 'https://rangoutlet.com';
  const shop = async () => {
    const r = await fetch(origin + '/api/shop', {signal: AbortSignal.timeout(20000)});
    const body = await r.json().catch(() => null);
    if (!body) throw Error(`${r.status} without JSON`);
    return body;
  };
  const result = await parity({catalog: load('../assets/catalog.json'), shop, waitMs: Number(arg('--wait') ?? 0) * 1000});
  console.log(`${!result.ok ? '::error' : result.warning ? '::warning' : '::notice'} title=price list::${result.message}`);
  if (!result.ok) process.exitCode = 1;
}
