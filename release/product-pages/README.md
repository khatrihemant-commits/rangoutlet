# Clothing product pages

Published. The repository owner approved publication on 22 December 2026; `approval.json` records the scope:

- **Approved:** product pages at `/products/<historical handle>` for 397 active products (indexable, can be bought) and 235 archived products (`noindex`, cannot be bought).
- **Not approved:** redirects between different listings (`replacements.json`), merging or repricing listings, and any change to prices or checkout.

`rangoutlet-historical-clothing-ownership.json` still records `approvedRows: 0` and `deployable: false`, and earlier notes (`RANGOUTLET_CYCLE_1_46_LEDGER.md`, `docs/seo-cycle-47-handover.md` and `-48-`) say the paths are only reserved and that `active` is not inventory. The approval above supersedes the reservation. It says nothing about stock, and neither do the pages.

## What publication changes

| | Before | Published |
|---|---|---|
| 397 active products | 404 | indexable page, listed in the sitemap (115 → 512 URLs) |
| 235 archived products | 404 | `noindex` page, cannot be bought, not in the sitemap |
| 36 nested collection redirects and 3 search aliases that end on a product URL ([list](redirects.md)) | 301 to a 404 | 301 to a page |
| Product cards on the home, brand, guide and quiz pages | open the catalogue quick view | link to the product page (a plain click on the home grid still opens the quick view) |

## Checking the live site

GitHub → Actions → **Live site check (read-only)** → Run workflow. It sends only `GET` and `HEAD`, to `rangoutlet.com` and `www`, and compares every product URL, the 39 redirects and the main pages with what `main` builds, checks every product photo, and walks from a catalogue card to a product page in Chromium without clicking a purchase control. The report is in the run's annotations.

## Unpublishing, and changing the pages

- **Unpublish:** set `"publish": false` in `approval.json` and merge to `main`. The storefront deploy runs on that change and product URLs return 404 again. `npm test` passes in both states. The orders service is not involved.
- **After a catalogue or page-template change** the build stops, because it compares a fingerprint of every non-guide route with `PINS.published` in `worker/free/build.mjs`. Review the change, then recompute the value:
  `PRODUCT_PAGES=preview node -e "import('./worker/free/build.mjs').then(m=>console.log(m.protectedDigest(m.compile().seed)))"`
- **Local review without approval:** `PRODUCT_PAGES=preview npm run demo`. Hosted or live-mode builds and production-configured servers (`NODE_ENV=production`, a `rangoutlet.com` origin or `--release-batch1`) refuse that setting.

## Checkout has no approval or stock gate

It accepts every `active` variant at its catalogue price. The operator-approval table `sellable_variants` is still created by `worker/free/orders.sql`, but nothing has read it since `d04b6ea` (2026-12-18). This was so before product pages existed; they make the pieces easier to find. `worker/free/PAYMENTS.md` and `docs/seo-cycle-47-handover.md` still describe the old gate.

The orders service validates prices against the copy of `assets/catalog.json` built into it, and `deploy-orders.yml` does not list that file. **After a price change, run "Deploy RangOutlet orders service" by hand**, or checkout rejects the item with "Prices changed".

## Listings to decide

`docs/product-url-coverage.csv` lists all 632 products with their disposition, URL, SKUs and related listings.

### Archived listings (235)

| Archived | Related listing | SKU | What the code does |
|---|---|---|---|
| p472 | p11, active | 100000060759 | `noindex` page; redirect proposed, off |
| p510 | p8, active | 100000060755 | `noindex` page; redirect proposed, off |
| p516 | p1, active | 100000060784 | `noindex` page; redirect proposed, off |
| p481 | p2, also archived | 100000060749 | both are `noindex` pages |
| p539, p544 | each other: same title and vendor only | CPPDC28AP15, CPPDC20AP61 | both are `noindex` pages |
| p553, p554 | each other: same title and vendor only | CPPD12MH58, CPPD12MH50 | both are `noindex` pages |
| 226 others | none found | | `noindex` pages |

`replacements.json` holds the three proposals with their evidence. Title, SKU, options and price match and the photos are re-encoded copies; vendor and type labels differ, and p472 has four more description lines than p11. None of that shows whether a pair is one stock item in one condition, so none redirects. To switch one on, set its `"apply"` to `true` and recompute the pin as above. The build stops if an applied pair stops matching.

### Two active listings for the same SKU (7 pairs)

Both listings of each pair have the same SKU, title, description and option values (p3/p482 and p9/p491 list them in a different slot order). Their photos match by perceptual hash, with two differences: p491 has an extra, different photo, and p514 has one of p6's two photos. Both listings can be bought, each at its own price, and each has its own indexable page. The pages do not link to each other. Nothing is redirected or merged.

| Pair | SKU | Prices |
|---|---|---|
| p3, p482 | 100000060745 | $18, $18 |
| p4, p461 | 100000061394 | $126, $126 |
| p5, p406 | 100000060777 | $18, $18 |
| p6, p514 | 100000060782 | **$18, $55** |
| p7, p484 | 100000059550 | **$18, $55** |
| p9, p491 | 100000059538 | **$21, $18** |
| p10, p488 | 100000059540 | $18, $18 |

For each pair: is it one item? If so, which listing and price stay? If not, what differs? Nothing in the catalogue explains the three price differences.

### Limits of this comparison

- The catalogue has no stock, quantity or condition fields.
- Listings were compared by SKU, title, description, options, price and a perceptual hash of the photos. Matching values do not prove one physical item, and different vendor labels do not prove two.
- There is no sales or traffic data here to pick which duplicate should survive.
- The Shopify export behind the ownership record is not in the repository.
