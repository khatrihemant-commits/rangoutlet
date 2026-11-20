# rangoutlet
Rangoutlet.com store

## Download product images without installing Node.js

Once the workflow and `download-images.js` are on the default branch:

1. Open the repository on GitHub and select **Actions → Download product images**.
2. Select **Run workflow**, choose the default branch, and confirm **Run workflow**.
3. Open the completed run. Under **Artifacts**, click **product-images** to download the ZIP of JPGs.

The workflow doesn't change the repository. To save the files directly into your local `images/` folder instead, run `node download-images.js` with Node.js 18 or newer.
