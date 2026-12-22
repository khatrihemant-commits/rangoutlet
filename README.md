# rangoutlet

## Download product images from a CSV 

1. Edit `image-urls.csv` on GitHub, or upload and commit your own CSV. Use a `url`, `Image URL`, or Shopify `Image Src` column, with one full image URL per row. Other columns are ignored. The included CSV contains the two original product URLs.
2. Open **Actions → Download product images → Run workflow**. Choose the branch containing the CSV, enter its repository-relative path (default: `image-urls.csv`), and run.
3. After success, open **Code → images/** on that branch. The workflow adds or updates the downloaded files; it doesn't delete older images. Open an individual file and click **Download raw file** to save it to your computer. No ZIP is created.

Filenames and extensions come from the URL path, not its query string: `265717766757-0.jpg?v=1673833696` is saved as `images/265717766757-0.jpg`. Every nonblank URL row is downloaded, even if the URL repeats. The first `photo.jpg` goes in `images/`; the second goes in `images/.duplicates/2/photo.jpg`, the third in `images/.duplicates/3/photo.jpg`, and so on in CSV order. This keeps every copy with its original filename and extension.

The workflow needs permission to write repository contents. If branch protection blocks its push, run it on a writable branch.

**Run locally** (Node.js 22): `npm ci`, then `node download-images.js image-urls.csv`. Output goes to `images/`.

## Product catalogue

Run `npm start` and open port 3000. For purchase flows, run the Node storefront described below. No change to the live domain is made by this preview.

To refresh the public data, run `python3 tools/import_catalog.py /path/to/products_export.csv`. A nonblank Title starts a new product; continuation rows belong to that product, never to a different product with the same title or filename. Galleries use Image Position and the exact Image Src from the export, with local paths resolved using the downloader's URL manifest. Missing local images fall back to that same Shopify URL. Only public-facing catalogue fields are exported; description HTML is converted to plain text. All items are browseable, including labelled archived products. The header photograph is editorial, not a product listing.

### Save a product image to your device

Open a product, select a gallery thumbnail, then click **Download image**. The link saves the full-resolution original from `images/`, not the card preview. The suggested device filename contains the product title, primary SKU, catalogue product ID, Shopify image position (e.g. `image-02`), and original extension. The ID distinguishes products even when both title and SKU repeat. GitHub keeps each original Shopify filename, including the downloader's subfolders for name collisions.

## Shopping cart, checkout, and payments

**The storefront now requires a Node.js backend.** The self-contained `RangOutlet-Catalogue.html` is a browse-only export: do not put payment credentials into it. GitHub Pages or a file opened directly in a browser cannot process payments. These changes do not publish anything to rangoutlet.com.

### Try a complete order without a sandbox link or payment account

1. On your computer, download/extract or clone this repository and install Node.js **22.16+**.
2. In the repository folder run `npm ci`, then `npm run demo`. Open `http://localhost:3000`.
3. Open an active product, select its variant, and choose **Add to cart** or **Buy now**. Buy now checks out just that variant, leaving the rest of the cart alone. In the cart, update quantities or remove items.
4. At checkout use **fictional** US contact and address details. Select **Test order · No charge**. The confirmation is labelled as a test; it is not a payment or a fulfillment request. Test checkout is disabled in production. `npm start` doesn't enable it by default.

### Connect real payment providers (start with test accounts)

Deploy the Node service behind HTTPS with a **persistent private disk**, not a static host. Only the web pages, `assets/`, and `images/` are publicly served. Set credentials in your hosting service’s secret settings. For local development you can copy `.env.example` to `.env`, adjust storage/URL, and use `node --env-file=.env tools/preview.js`. Do not paste secrets into chat or Git. Configure:

- **PUBLIC_ORIGIN:** exact storefront origin used for provider return/cancel URLs. Use an HTTPS testing host/tunnel for webhooks.
- **Stripe Checkout:** set `STRIPE_SECRET_KEY` (test key first) and `STRIPE_WEBHOOK_SECRET` from the endpoint registered at `/api/webhooks/stripe`. Subscribe to `checkout.session.completed`. The hosted checkout collects card details, not this app.
- **PayPal:** set `PAYPAL_MODE=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` for your REST app. Register `/api/webhooks/paypal` for `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`; set `PAYPAL_WEBHOOK_ID`. The server creates a USD order, redirects to PayPal for approval, and captures it upon approved return or verified webhook. Live uses a separate REST app, `PAYPAL_MODE=live`, and live webhook ID.
- **Order storage:** `ORDER_DATA_DIR` should be on a private, backed-up, persistent volume (default: gitignored `order-data/`). Run a single service instance with this SQLite database. The server snapshots line items, prices, shipping address, email, phone, totals and provider reference. No card numbers are stored. Limit host/database access, encrypt the disk and backups, and define a retention policy.
- **Shipping/tax:** USD, US states and DC only. Set `SHIPPING_CENTS` (flat amount per order) and `STATE_TAX_BPS` (JSON object, illustrative only: `{"NJ":500}`; 500 = 5%). Rates apply to merchandise; omitted states have zero tax. Both settings are mandatory for `NODE_ENV=production`. These are simple merchant rules, not a tax service. Configure appropriate tax, product exemptions and shipping coverage for your business **before accepting money**.

An order is marked paid only after the server verifies the expected provider order, amount, currency and successful payment/capture. Closing or cancelling checkout does not clear the cart or mark an order paid. Webhooks and confirmation retries are idempotent. If a session expires, start a new checkout. A random order reference in the return URL is private: don't share it.

**Fulfillment:** on the host run `node tools/orders.js` to list paid orders, then `node tools/orders.js <full-order-id>` for the shipping details and items. Use the same `ORDER_DATA_DIR`. Only fulfill `paid` orders. Demo orders, Stripe test payments, and PayPal sandbox captures are labelled `test` and excluded from the paid order list. This catalogue uses the export’s active/archived flag; it does not synchronize live Shopify inventory, reserve stock, email receipts, or process refunds. Use provider dashboards for refunds and reconcile before fulfillment.

**Before going live:** verify Stripe test-card and PayPal sandbox buyer payments, cancellations, repeat callbacks and webhook delivery in your accounts. Configure live credentials, `PUBLIC_ORIGIN`, `NODE_ENV=production`, HTTPS, backups, rate limits at the proxy, privacy/shipping policies, and merchant tax settings. No live transactions or DNS changes are performed by repository setup.

## Customer care and legal pages

The hosted storefront serves `/about`, `/contact`, `/shipping`, `/returns`, `/faq`, `/terms`, `/privacy`, `/cookies`, `/accessibility` and `/legal`. All have direct links in the shared footer, including on cart, checkout and receipt pages. Checkout also links to the four purchase policies without navigating away from the form. The standalone catalogue and screenshot walkthrough are separate exports.

**Public store details:** Contact, Legal Notice, Shipping and Returns use the approved Rang Outlet identity, mailing address, support email and policies by default. To override a detail, set its public `STORE_…` value on the host and restart. Before launch, confirm any return eligibility exceptions, exchange/cancellation conditions, refund timing and data retention schedule. Tax, privacy, accessibility and other legal obligations vary by jurisdiction and business practices: review the copy with qualified counsel against the store’s actual operations and update it when they change. Do not add tracking or marketing integrations without revisiting privacy, storage and consent requirements. Edit page copy and navigation in `server/information.js`.

## Discover the collection

`/brands` lists the labels in the Shopify export; each label has its own `/brands/<slug>` page with its catalogue pieces (including labelled archives). `/quiz` is a no-signup, three-question style finder: it matches category, colour and per-piece USD budget against active variants, then opens the matching option in the product view. Answers travel in the page URL; the quiz does not create a profile or write answers to the order database. `/guides` contains illustrated guides to choosing a saree, fit and stitching, and styling accessories, with links to relevant pieces. These pages are part of the hosted storefront, not the offline HTML export.

### Product pages

Each catalogue product has a page at `/products/<handle>`, its historical Shopify URL. An active product has an indexable page with every photo, the price, options, SKUs and add to cart, and is listed in the sitemap. An archived product keeps its URL as a `noindex` page that cannot be bought. Redirects from three archived duplicates to current listings are proposed in `replacements.json` and switched off.

The pages are served while `release/product-pages/approval.json` says `"publish": true` (approved 22 December 2026). Setting it to `false` and merging withdraws them. `PRODUCT_PAGES=preview` turns them on for local review without approval; hosted or live-mode builds and production-configured servers refuse that setting. See [release/product-pages/README.md](release/product-pages/README.md) for what changes, how to check the live site and the open listing questions. Handles come from `rangoutlet-historical-clothing-ownership.json`. A changed title, status, SKU or option stops the build, and so does a new active product without an entry once pages are published.

`npm run check:products` audits the published state locally: one working, canonical, indexable page in the sitemap per active product, unique titles and descriptions, and internal links and redirects that resolve. Add `-- --csv report.csv` for a per-product list. On the live site, run the "Live site check (read-only)" workflow, which compares every product URL and photo with what `main` builds.

### Photo zoom

On product pages and in the catalogue quick view, a mouse pointer magnifies the photo in place when the file has enough pixels (nothing is upscaled), and "View larger image" opens it at full size. Touch screens keep normal scrolling and pinch zoom. With `npm run demo` running, `npm run test:zoom` checks this in Chromium; add `-- --all` to visit every product page and quick view.

### Long reads and sitemap

The reading room includes 43 long reads: the three expanded originals and forty additional customer guides. Each guide has its own text in `content/guides/<slug>.md`. Use an introductory paragraph, `##` section headings and blank lines between paragraphs. Metadata, related product types and, for the forty additional topics, the Reddit discussion that inspired each one are in `content/guides/index.json`. The links document the questions behind the guides, not an endorsement, market ranking or reproduction of commenters’ advice. Have a human editor review the copy before publication if a human editorial signoff is required.

`/sitemap.xml` lists the canonical public pages including every guide and, while product pages are published, every active product. `/robots.txt` points crawlers to it. Deploy with `PUBLIC_ORIGIN` set to the public HTTPS origin; if unset, the sitemap uses `https://rangoutlet.com`. The sitemap deliberately omits shopping bags, checkout, receipts, archived products, product hash fragments and quiz answer URLs. After deployment the owner can submit the sitemap to their search engine webmaster accounts.

### Mobile shopping smoke test

Run `npm ci` and `npx playwright-core install chromium` (or point `CHROMIUM_EXECUTABLE` at an installed Chromium binary). Start `npm run demo` on port 3000 with real payment providers disabled and a disposable `ORDER_DATA_DIR`. In a second terminal run `npm run test:mobile`. This opt-in test uses touch emulation at 320 and 412 CSS pixels plus a desktop window, and creates three fictional demo orders. It checks guide-to-product navigation, direct visits and refresh of product pages, galleries, stitching descriptions, cart variant round trip, checkout, receipts, and navigation from the catalogue grid, quick view, related pieces and brand pages. This is Chromium emulation, not a physical iPhone or Safari test.

### Isolated clothing preview (no cloud provisioning)

Run `npm ci` and `npm run test:preview` to check the preview guard, routes, demo checkout and SQLite restart/restore against a temporary local directory. The test opens only a loopback port, uses fictional order details, and removes its data afterward. `npm test` also includes these checks.

For a manual preview, copy `config/isolated-preview.env.example` to `.env.preview` (gitignored). Set a new private data directory outside the repository and a random, preview-only password. Run `node --env-file=.env.preview tools/preview.js --isolated-preview` and open `http://localhost:3000` with username `review`. When the preview variables are already exported, `npm run preview:isolated` is equivalent. Local HTTP review mode listens only on loopback. For mobile browser tests use the same `PREVIEW_PASSWORD` in the test process and run `npm run test:mobile` against this local preview.

The preview does not read live commerce credentials or use the production order directory. Use fictional details only. See [the deployment plan](docs/clothing-deployment-plan.md) for the separate HTTPS preview configuration and release gates. Nothing here provisions hosting, registers webhooks, or updates the perfume Worker, domains or redirects.

### Free Worker routing option (not live)

For the routing-only alternative on the existing `rangoutlet` Worker, see [Workers Free + KV: build, private staging and rollback](worker/free/README.md). It does not provision Render, migrate SQLite orders or enable payments.
