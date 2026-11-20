# rangoutlet

## Download product images from a CSV

1. Edit `image-urls.csv` on GitHub, or upload and commit your own CSV. Use a `url`, `Image URL`, or Shopify `Image Src` column, with one full image URL per row. Other columns are ignored. The included CSV contains the two original product URLs.
2. Open **Actions → Download product images → Run workflow**. Choose the branch containing the CSV, enter its repository-relative path (default: `image-urls.csv`), and run.
3. After success, open **Code → images/** on that branch. The workflow adds or updates the downloaded files; it doesn't delete older images. To download them to your computer, open the run and click **product-images** under **Artifacts**. Your browser won't download them automatically.

The workflow needs permission to write repository contents. If branch protection blocks its push, the ZIP is still available; use a writable branch to save the files to Git.

**Run locally** (Node.js 22): `npm ci`, then `node download-images.js image-urls.csv`. Output goes to `images/`.
