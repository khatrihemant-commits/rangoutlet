import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {discovery}=require('../server/discovery');
const {sitemap}=require('../server/sitemap');

test('deployment smoke target is a sitemap-listed guide, not a reserved product route',()=>{
  const path='/guides/choosing-a-saree';
  const workflow=fs.readFileSync(new URL('../.github/workflows/publish-storefront.yml',import.meta.url),'utf8');
  assert.ok(sitemap('https://rangoutlet.com').includes(`https://rangoutlet.com${path}`));
  assert.match(discovery(path),/<h1>Choosing a saree<\/h1>/);
  assert.match(workflow,/for path in \/ \/index\.html \/guides\/choosing-a-saree/);
  assert.doesNotMatch(workflow,/for path in[^\n]*\/products\/black-embroidered-voile-kurti/);
});
