const test = require('node:test');
const assert = require('node:assert/strict');
const {collections, counts} = require('../rangoutlet-historical-clothing-collections.json');
const review = require('../tools/review-collections');
const {discovery} = require('../server/discovery');
const {sitemap} = require('../server/sitemap');
test('only archive-supported collections and exact nested pairs are restored in review', () => {
  const paths = new Set(), xml = sitemap('https://rangoutlet.com');
  for (const c of collections) {
    assert.equal(new URL(c.url).pathname, c.path);
    assert.equal(discovery(c.path), null);
    assert.ok(!xml.includes(c.path));
    const html = review(c.path);
    if (c.restoration !== 'isolated_preview_same_path') {
      assert.equal(html, null);
      for (const m of c.members) assert.equal(review(m.path), null);
      continue;
    }
    assert.ok(c.members.length);
    for (const m of c.members) {
      assert.equal(new URL(m.url).pathname, m.path);
      assert.ok(m.evidence.length && m.path === c.path + '/products/' + m.handle);
      assert.ok(!paths.has(m.path)); paths.add(m.path);
      assert.ok(html.includes(`href="${m.path}"`));
      assert.equal(review(m.path), null);
      assert.equal(review.redirect(m.path), '/products/' + m.handle);
      const product = require('../tools/review-products')(review.redirect(m.path));
      assert.ok(product.includes(`data-catalog-id="${m.catalogId}"`));
      assert.equal(discovery(m.path), null);
    }
    assert.equal(review(c.path + '/products/not-in-archive'), null);
  }
  assert.equal(paths.size, counts.previewNestedUrls);
});

test('2023 menu evidence is not membership or routing approval', () => {
  const batch = require('../rangoutlet-2023-collection-review.json');
  const byPath = new Map(collections.map(c => [c.path, c]));
  assert.equal(new Set(batch.clothingCollections.map(x => x.path)).size, 22);
  for (const link of batch.clothingCollections) {
    assert.equal(link.approval, 'not_approved');
    const c = byPath.get(link.path);
    assert.equal(c.supplied2023Link.label, link.label);
    assert.equal(c.members.length, link.independentlyEvidencedMembers);
    if (!link.independentlyEvidencedMembers) assert.equal(review(link.path), null);
  }
  for (const row of [...batch.excludedPerfumeCollections, ...batch.sharedCollectionIndexes]) {
    assert.ok(!byPath.has(row.path));
    assert.equal(review(row.path), null);
  }
  assert.equal(review('/collections/2-piece-set'), null);
  assert.equal(batch.additionalCandidateQueue, undefined);
  assert.equal(batch.scopeExclusions.westernCandidateCountExcluded, 52);
});

test('exact private product documents preserve identities, variants and archive state', () => {
  const {clothingHandles} = require('../rangoutlet-historical-clothing-ownership.json');
  const product = require('../tools/review-products');
  const {escape:e} = require('../server/information');
  assert.equal(clothingHandles.length, 632);
  for (const h of clothingHandles) {
    const html = product(h.shopifyPath);
    assert.ok(html.includes(`<link rel="canonical" href="${h.shopifyPath}">`));
    assert.ok(html.includes(`<h1>${e(h.title)}</h1>`));
    assert.equal(html.includes('not offered for purchase here'), h.statusField === 'archived');
    for (const [i,v] of h.variants.entries()) assert.ok(html.includes(`data-variant-index="${i}">${e(v.options.filter(Boolean).join(' / '))} · SKU ${e(v.sku)}</li>`));
    assert.equal(discovery(h.shopifyPath), null);
  }
  assert.equal(product('/products/not-a-clothing-handle'), null);
});
