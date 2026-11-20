const test = require('node:test');
const assert = require('node:assert/strict');
const { imageList, download } = require('../download-images');
const { mkdtemp, writeFile, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

test('reads Shopify CSV and preserves original filenames and extensions', () => {
  const csv = '\uFEFFTitle,Image Src\r\n"Red, blue",https://example.com/a.jpg?v=1\r\nOther,https://example.com/Red%20Bag.V2.JPG?v=2\r\nBlank,\r\nDuplicate,https://example.com/a.jpg?v=1';
  assert.deepEqual(imageList(csv).map(x => x.filename), ['a.jpg', 'Red Bag.V2.JPG']);
  assert.throws(() => imageList('title\nitem'), /column/);
  assert.throws(() => imageList('url\n'), /no image URLs/);
});

test('rejects collisions and unsafe names instead of renaming files', () => {
  assert.throws(() => imageList('url\nhttps://example.com/a.jpg?v=1\nhttps://example.com/a.jpg?v=2'), /conflict/);
  for (const tail of ['', '..%2Foutside.jpg', '%5Coutside.jpg', '.git']) {
    assert.throws(() => imageList(`url\nhttps://example.com/${tail}`), /filename/);
  }
});

test('saves bytes from the CSV URL and reports failed downloads', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rangoutlet-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const csv = path.join(dir, 'urls.csv');
  const url = 'https://example.com/a.jpg?v=42';
  await writeFile(csv, `url\n${url}\n`);
  const fetch = t.mock.method(global, 'fetch', async input => {
    assert.equal(String(input), url);
    return new Response(Buffer.from([255, 216]), { headers: { 'Content-Type': 'image/jpeg' } });
  });
  await download(csv, dir);
  assert.deepEqual(await readFile(path.join(dir, 'a.jpg')), Buffer.from([255, 216]));
  fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  await assert.rejects(download(csv, dir), /downloads failed/);
});
