const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../assets/catalog.json');
const { imageList } = require('../download-images');
const { readFileSync } = require('node:fs');
const path = require('node:path');

test('every gallery download maps to its original URL and a unique product-specific filename', () => {
  const csv = readFileSync(path.join(__dirname, '../image-urls.csv'), 'utf8');
  const sources = new Map(imageList(csv).map(i => ['images/' + i.relativePath.split(path.sep).join('/'), i.url.href]));
  const names = new Set();
  for (const p of catalog) {
    for (const photo of p.photos) {
      assert.equal(sources.get(photo.local), photo.src);
      const ext = path.extname(new URL(photo.src).pathname);
      assert.ok(photo.downloadName.endsWith(`-${p.id}-image-${String(photo.position).padStart(2, '0')}${ext}`));
      assert.match(photo.downloadName, /^[a-z0-9-]+\.[a-z0-9]+$/i);
      assert.ok(!names.has(photo.downloadName.toLowerCase()), photo.downloadName);
      names.add(photo.downloadName.toLowerCase());
    }
    for (const variant of p.variants.filter(v => v.image)) {
      assert.ok(p.photos.some(photo => photo.src === variant.image));
    }
  }
});
