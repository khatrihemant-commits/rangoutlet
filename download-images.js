const { mkdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { parse } = require('csv-parse/sync');

function imageList(csv) {
  const [headers = [], ...rows] = parse(csv, { bom: true, trim: true, skip_empty_lines: true });
  const column = headers.findIndex(h => ['url', 'image url', 'image src'].includes(h.toLowerCase()));
  if (column === -1) throw new Error('CSV needs a url, Image URL, or Image Src column.');

  const occurrences = new Map();
  const images = [];
  for (const [index, row] of rows.entries()) {
    const value = row[column].trim();
    if (!value) continue;
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`Expected HTTP(S) in record ${index + 2}`);
    // Query strings and fragments are not part of the original filename.
    const filename = decodeURIComponent(url.pathname.split('/').pop());
    if (!filename || filename.startsWith('.') || /[/\\\x00-\x1f\x7f]/u.test(filename)) {
      throw new Error(`Missing or unsafe image filename in record ${index + 2}`);
    }
    const key = filename.toLowerCase();
    const occurrence = (occurrences.get(key) || 0) + 1;
    occurrences.set(key, occurrence);
    // Leading dots are rejected above, so no input filename can occupy this folder.
    const relativePath = occurrence === 1 ? filename : path.join('.duplicates', String(occurrence), filename);
    images.push({ url, filename, relativePath });
  }
  if (!images.length) throw new Error('CSV contains no image URLs.');
  return images;
}

async function download(csvPath, directory) {
  const images = imageList(await readFile(csvPath, 'utf8'));
  await mkdir(directory, { recursive: true });
  let saved = 0;
  for (const { url, relativePath } of images) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = response.headers.get('content-type')?.split(';')[0];
      if (type && !type.startsWith('image/') && type !== 'application/octet-stream') {
        throw new Error(`Expected an image, received ${type}`);
      }
      const image = Buffer.from(await response.arrayBuffer());
      if (!image.length) throw new Error('Empty response');
      const destination = path.join(directory, relativePath);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, image);
      console.log(`Saved images/${relativePath}`);
      saved++;
    } catch (error) {
      console.error(`Could not download ${relativePath}: ${error.message}`);
    }
  }
  console.log(`Saved ${saved} of ${images.length} images.`);
  if (saved !== images.length) throw new Error('Some downloads failed.');
}

if (require.main === module) {
  download(process.argv[2] || path.join(__dirname, 'image-urls.csv'), process.argv[3] || path.join(__dirname, 'images'))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { imageList, download };
