// Run with Node.js 18 or newer: node download-images.js
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');

const urls = [
  'https://cdn.shopify.com/s/files/1/0256/0789/7168/products/265717766757-0.jpg?v=1673833696',
  'https://cdn.shopify.com/s/files/1/0256/0789/7168/products/264941741223-0.jpg?v=1673832924',
];

async function main() {
  const directory = path.join(__dirname, 'images');
  await mkdir(directory, { recursive: true });

  for (const url of urls) {
    const filename = path.basename(new URL(url).pathname);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const image = Buffer.from(await response.arrayBuffer());
      await writeFile(path.join(directory, filename), image);
      console.log(`Saved images/${filename}`);
    } catch (error) {
      console.error(`Could not download ${filename}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
