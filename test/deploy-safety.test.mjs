// A push must never write production secrets, and a storefront-only change must
// not redeploy the orders service.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const workflow = name => fs.readFileSync(root + '.github/workflows/' + name, 'utf8');

test('a deploy writes secrets only when a manual run asks for it', () => {
  for (const file of fs.readdirSync(root + '.github/workflows')) {
    const text = workflow(file);
    const writing = text.split(/\n      - /).filter(step => /wrangler(@\S+)? secret (put|bulk|delete)/.test(step));
    for (const step of writing) {
      assert.match(step, /\n        if: github\.event_name == 'workflow_dispatch' && inputs\.sync_secrets\n/, file);
      assert.match(text, /\n      sync_secrets:\n        description: .+\n        type: boolean\n        default: false\n/, file);
    }
  }
});

test('files left out of the orders trigger are not part of the orders service', async () => {
  const excluded = [...workflow('deploy-orders.yml').matchAll(/"!([^"]+)"/g)].map(m => m[1]);
  assert.ok(excluded.length > 0);
  const {metafile} = await build({
    stdin: {contents: "export {handle} from './handle.mjs';", resolveDir: root + 'worker/orders-api'},
    absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', conditions: ['workerd'],
    external: ['cloudflare:workers'], metafile: true, write: false, logLevel: 'silent',
  });
  const bundled = Object.keys(metafile.inputs);
  assert.ok(bundled.includes('server/order-pricing.js'), 'the bundle listing must be real');
  for (const file of excluded) {
    assert.ok(fs.existsSync(root + file), file);
    assert.ok(!bundled.includes(file), file + ' is bundled into the orders service');
  }
});
