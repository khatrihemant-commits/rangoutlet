# Clothing product pages: built, not published

`approval.json` says `"publish": false`. While it does, no product page or product sitemap entry is served, and the built route table is identical to the one without product pages. Nobody has approved publication.

## What publishing changes

| | While unpublished | Published |
|---|---|---|
| 397 active products | URL reserved, returns 404 | indexable page, listed in the sitemap (115 → 512 URLs) |
| 235 archived products | URL reserved, returns 404 | `noindex` page, cannot be bought, not in the sitemap |
| 36 nested collection redirects and 3 search aliases that end on a product URL ([list](redirects.md)) | **301 to a 404** | 301 to a page |
| Product cards on the home, brand, guide and quiz pages | open the catalogue quick view | link to the product page (a plain click on the home grid still opens the quick view) |

## Why publishing needs an owner decision

The repository only reserves these URLs:

- `rangoutlet-historical-clothing-ownership.json`: `approvedRows: 0`, `deployable: false`, every row `not_approved`, "reservations, not live routes", "Keep archived products reserved".
- `RANGOUTLET_CYCLE_1_46_LEDGER.md`: "Do not promote historical/reserved product paths to public routes or sitemap entries".
- `docs/seo-cycle-47-handover.md` and `-48-`: the catalogue has no stock or availability field, and `active` is not inventory.

Approving publication overrides the first two, including for the 235 archived pages. `release/batch1/README.md` plans for all 632 product pages, but its own cutover is not authorized.

**Checkout has no approval or stock gate.** It accepts every `active` variant at its catalogue price. The operator-approval table `sellable_variants` is still created by `worker/free/orders.sql`, but nothing has read it since `d04b6ea` (2026-12-18). This is how `main` behaves today, with or without product pages; publishing makes those pieces easier to find. `worker/free/PAYMENTS.md` and `docs/seo-cycle-47-handover.md` still describe the old gate.

## To publish

0. **Confirm rangoutlet.com reaches this Worker below the home page.** Run `curl -sI https://rangoutlet.com/guides/choosing-a-saree` and expect `200`. The deploy smoke test got `301` for it on 2026-12-02 and has ended in `404` on every deploy from 2026-12-18 to 2026-12-20, although the Worker serves that page. If a Cloudflare redirect rule still catches it (see `docs/clothing-deployment-plan.md`, "Zone redirect inventory"), product URLs are likely caught too and publishing changes nothing on the live site.
1. Settle the listing questions below.
2. In `approval.json`, set `"publish": true` and fill in `approvedBy` and `approvedOn`. The build fails if either is missing.
3. Run `npm test`, `npm run check:products` and `npm run build:worker`. The build compares a fingerprint of every non-guide route with `PINS.published` in `worker/free/build.mjs`. If the catalogue or a page template changed since, it stops. Review the change, then recompute the value:
   `PRODUCT_PAGES=preview node -e "import('./worker/free/build.mjs').then(m=>console.log(m.protectedDigest(m.compile().seed)))"`
4. Merge to `main`, then start `.github/workflows/deploy.yml` by hand (Actions → Run workflow). A change to `approval.json` alone is outside the workflow's path filter and deploys nothing.

To undo, set `publish` back to `false`, merge, and start the workflow by hand again. Product URLs then return 404 as before.

To review without approval, run `PRODUCT_PAGES=preview npm run demo`. Hosted or live-mode builds and production-configured servers (`NODE_ENV=production`, a `rangoutlet.com` origin or `--release-batch1`) refuse that setting.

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

`replacements.json` holds the three proposals with their evidence. Title, SKU, options and price match and the photos are re-encoded copies; vendor and type labels differ, and p472 has four more description lines than p11. None of that shows whether a pair is one stock item in one condition, so none redirects. To switch one on, set its `"apply"` to `true` and recompute the pin (step 3). The build stops if an applied pair stops matching.

### Two active listings for the same SKU (7 pairs)

Both listings of each pair have the same SKU, title, description, options and photos, and both are in today's catalogue. Both can be bought today, each at its own price. Published, each gets its own indexable page. Nothing is redirected or merged.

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
