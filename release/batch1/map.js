// Immutable batch input: review evidence is never edited or marked approved.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const dir = path.join(__dirname, '../../migration-review/batch1');
function read(name, hash) {
  const bytes = fs.readFileSync(path.join(dir, name));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Unexpected review input: ' + name);
  return bytes.toString('utf8').trimEnd();
}
const manifest = JSON.parse(read('manifest.json','17a17467613444528c87311a17e7b5d9081ac1f11d939a1d5066d2f8c9153cd5'));
const held = new Set(read('excluded-missing.jsonl','0b18f905f280770b483af24e347db43201d4f4dafbbfb04b016f4edca6e46c33').split('\n').map(s => JSON.parse(s).sourcePath));
const products = require('../../tools/review-products');
const destinations = new Map();
for (const line of read('candidate-routes.jsonl','e793e77e8a64fb40555e75ee0516eb0363c5296872e98d324a48ba78f5711464').split('\n')) {
  const r = JSON.parse(line);
  if (!/^\/products\/[a-z0-9-]+$/.test(r.sourcePath) || !/^https:\/\/www\.perfumeregistry\.com\/products\/[a-z0-9-]+$/.test(r.candidateDestination) ||
      r.approval !== 'not_approved' || r.deployable !== false || r.proposedStatus !== 301 || !r.expectedSku || !r.expectedName ||
      products(r.sourcePath) || held.has(r.sourcePath) || destinations.has(r.sourcePath)) throw Error('Invalid batch identity: '+r.sourcePath);
  destinations.set(r.sourcePath,r.candidateDestination);
}
if (!manifest.reviewOnly || manifest.deployable || manifest.approvedRows !== 0 || destinations.size !== 3741 || held.size !== 8) throw Error('Unexpected batch scope');
module.exports = rawPath => destinations.get(rawPath) ?? null;
