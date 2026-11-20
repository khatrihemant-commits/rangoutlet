const test = require('node:test');
const assert = require('node:assert/strict');
const { imageList, download } = require('../download-images');
const { mkdtemp, writeFile, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

test('reads Shopify CSV and preserves distinct images with matching basenames', () => {
  const csv = '\uFEFFTitle,Image Src\r\n"Red, blue",https://example.com/a.jpg?v=1\r\nOther,https://example.com/a.jpg?v=2\r\nBlank,\r\nDuplicate,https://example.com/a.jpg?v=1';
  assert.deepEqual(imageList(csv).map(x => x.filename), ['a.jpg', 'a-2.jpg']);
  assert.throws(() => imageList('title\nitem'), /column/);
  assert.throws(() => imageList('url\n'), /no image URLs/);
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
