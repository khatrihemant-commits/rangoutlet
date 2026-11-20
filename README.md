# rangoutlet

## Download product images from a CSV

1. Edit `image-urls.csv` on GitHub, or upload and commit your own CSV. Use a `url`, `Image URL`, or Shopify `Image Src` column, with one full image URL per row. Other columns are ignored. The included CSV contains the two original product URLs.
2. Open **Actions → Download product images → Run workflow**. Choose the branch containing the CSV, enter its repository-relative path (default: `image-urls.csv`), and run.
3. After success, open **Code → images/** on that branch. The workflow adds or updates the downloaded files; it doesn't delete older images. Open an individual file and click **Download raw file** to save it to your computer. No ZIP is created.

Filenames and extensions come from the URL path, not its query string: `265717766757-0.jpg?v=1673833696` is saved as `images/265717766757-0.jpg`. Every nonblank URL row is downloaded, even if the URL repeats. The first `photo.jpg` goes in `images/`; the second goes in `images/.duplicates/2/photo.jpg`, the third in `images/.duplicates/3/photo.jpg`, and so on in CSV order. This keeps every copy with its original filename and extension.

The workflow needs permission to write repository contents. If branch protection blocks its push, run it on a writable branch.

**Run locally** (Node.js 22): `npm ci`, then `node download-images.js image-urls.csv`. Output goes to `images/`.
