# rangoutlet

## Download product images from a CSV

1. Edit `image-urls.csv` on GitHub, or upload and commit your own CSV. Use a `url`, `Image URL`, or Shopify `Image Src` column, with one full image URL per row. Other columns are ignored. The included CSV contains the two original product URLs.
2. Open **Actions → Download product images → Run workflow**. Choose the branch containing the CSV, enter its repository-relative path (default: `image-urls.csv`), and run.
3. After success, open **Code → images/** on that branch. The workflow adds or updates the downloaded files; it doesn't delete older images. Open an individual file and click **Download raw file** to save it to your computer. No ZIP is created.

Filenames and extensions come from the URL path, not its query string: `265717766757-0.jpg?v=1673833696` is saved as `images/265717766757-0.jpg`. Every nonblank URL row is downloaded, even if the URL repeats. The first `photo.jpg` goes in `images/`; the second goes in `images/.duplicates/2/photo.jpg`, the third in `images/.duplicates/3/photo.jpg`, and so on in CSV order. This keeps every copy with its original filename and extension.

The workflow needs permission to write repository contents. If branch protection blocks its push, run it on a writable branch.

**Run locally** (Node.js 22): `npm ci`, then `node download-images.js image-urls.csv`. Output goes to `images/`.

## Product catalogue

Run `npm start` and open port 3000. The catalogue is a static site: deploy `index.html`, `assets/`, and the downloaded `images/` together. No Shopify checkout or change to the live domain is made by this preview.

To refresh the public data, run `python3 tools/import_catalog.py /path/to/products_export.csv`. A nonblank Title starts a new product; continuation rows belong to that product, never to a different product with the same title or filename. Galleries use Image Position and the exact Image Src from the export, with local paths resolved using the downloader's URL manifest. Missing local images fall back to that same Shopify URL. Only public-facing catalogue fields are exported; description HTML is converted to plain text. All items are browseable, including labelled archived products. The header photograph is editorial, not a product listing.

### Save a product image to your device

Open a product, select a gallery thumbnail, then click **Download image**. The link saves the full-resolution original from `images/`, not the card preview. The suggested device filename contains the product title, primary SKU, catalogue product ID, Shopify image position (e.g. `image-02`), and original extension. The ID distinguishes products even when both title and SKU repeat. GitHub keeps each original Shopify filename, including the downloader's subfolders for name collisions.
