# SEO Cycle 48 Handover — discovery links and release verification

**Date:** 2026-11-22 UTC  
**Branch:** `arena/1b56e452-rangoutlet`  
**Scope:** Repository audit, relevant guide/brand cross-links, regression tests, and a release-verification checklist. This document does not assert a production deployment, a live stock position, or active Merchant Center/review feeds.

## Executive result

- Buying guides continue to link to up to four active catalogue records whose catalogue types match each guide. The Worker response now adds contextual links from each guide to up to three relevant brand hubs, from brand hubs to up to three matching guides, and from guide pages to up to three sibling guides sharing active catalogue categories. Links are derived from catalogue/guide metadata at build time and inserted at response time, so this does not rewrite the pinned static route documents or their seed.
- The catalogue's `active` flag is not inventory. No priority **in-stock** SKU selection was possible: the repository catalogue has no stock/quantity/availability fields, and no authorized current live D1 inventory export was read. The new hub cross-links rely on catalogue category/status records only and make no stock promise.
- No Merchant Center product-feed or review-feed generator was found. The admin-picker `products.json` is not a public Merchant Center feed.
- Source emits `WebSite` on the homepage and `BreadcrumbList`/`ItemList` on public guide/brand pages. No public product-detail documents or verified approved review records were found; no `Product`, `Offer`, `Review`, `AggregateRating`, `Organization`, or `sameAs` markup was found/emitted. No unsupported facts were added.
- Local source/build/test checks do not verify production. Deployment, inventory, live feed diagnostics, and production network behavior remain unchecked.

## 1. Guide and hub linking

### Exists in source code
- `server/discovery.js` renders 43 guides, a 44-label directory, and the brand detail hubs.
- Each guide has up to four `/#p…` product-selection links selected from catalogue records with `status: "active"` and a matching guide category. These are links into the homepage selector, not standalone product-detail URLs.
- Worker response-time links connect a guide to up to three brand hubs with matching active catalogue categories; it also cross-links to up to three sister guides sharing active catalogue categories. Brand pages link back to up to three guides relevant to that brand's active catalogue categories. Selection is deterministic by category match count then label/title; this is a relevance rule, not an inventory ranking. The extra links are visible HTML navigation, not additional entries in the product `ItemList` JSON-LD.
- Tests validate that generated cross-links resolve to known guide/brand records and that the associated active catalogue records satisfy the matching category predicates. Existing guide-product tests validate matching active catalogue IDs and disallow stock claims.
- Catalogue contains 632 products (397 `active`) and 683 variants with variant SKUs. It has no live inventory quantity, `availability`, GTIN, MPN, `product_highlight`, or `video_link` fields. `sellable_variants` in D1 is checkout approval, not evidence of physical stock; live D1 contents were not queried.

### Intended/configured
- Link generation is deterministic and built from checked-in catalogue/guide content. It does not consult a live availability source, elevate sale priority, or promise the selected pieces are purchasable.
- Canonical clothing routes stay on `rangoutlet.com`. Existing route approval and redirect inventories are unchanged. The route inventory has no localized route set; no `hreflang` is configured.

### Actually deployed/live-verified
- Not verified. Render tests exercise local source and the compiled Worker. No production crawl, live D1 lookup, or deployment version/traffic check was performed.

## 2. Product/review feeds and structured data

### Exists in source code
- No Merchant Center product-feed generator (XML/TSV/CSV) or review-feed generator was found. `worker/free/build.mjs` creates a normalized admin product-picker JSON asset; it is not a public product feed. Local Worker tests assert 404 for common product/review feed paths; this is not a production endpoint check.
- No approved-review store or feed output exists in the reviewed source. Therefore there is no `status === "approved"` review export to validate, and no basis for genuine review/rating structured data.
- Catalogue records contain `vendor`, title, description, product IDs, variants, and SKU values. The absent fields listed above are not inferred or synthesized. Availability/condition feed values cannot be verified from this source.
- JSON-LD currently includes homepage `WebSite` and guide/brand `BreadcrumbList`/`ItemList` output derived from visible links. Tests compare the rendered discovery links with matching list/breadcrumb data. No `Product`/`Offer` markup is emitted for the hash-based product-selection cards; no `Review`, `AggregateRating`, `Organization`, `sameAs`, or unsupported `FAQPage` markup was found/emitted.

### Intended/configured
- No feed, Merchant Center connection, approved review source, or organization social profile mapping is configured in the repository. Do not create feed claims, `sameAs` URLs, or Product/Review data absent verified source records and eligible public product/review pages.
- Local feed-path 404 assertions and schema checks protect the current source behavior only.

### Actually deployed/live-verified
- Not verified. No Merchant Center account, feed diagnostics, production feed URL, production JSON-LD, or review approval records were accessed.

## 3. Crawl and locale state

### Exists in source code
- Worker indexable-document responses add self-canonical links when the asset lacks one. The sitemap and the 101 canonical public routes are exercised by local Worker tests, including page response/canonical checks.
- English is the only locale in the route inventory. No localized route tree or `hreflang` tags are present.

### Intended/configured
- Canonicals and sitemap are assembled by source/build/Worker behavior for public documents. Preview routes remain private/noindex. Existing clothing route reservations and approved redirects were not changed.

### Actually deployed/live-verified
- Not verified. The production sitemap, canonicals, redirect destinations, indexability, and live route responses were not queried in this cycle.

## 4. Release verification checklist

Complete with authorized access before claiming a production release:

- [ ] Build the release artifact and confirm deployed Worker, asset bundle, route KV seed, and version identifiers correspond to the reviewed commit; confirm intended production traffic/version in the control plane.
- [ ] Obtain an authorized current RangOutlet inventory source. Define whether it represents physical stock and freshness; do not substitute catalogue `active` or D1 `sellable_variants` approval. Re-run guide/hub-to-SKU selection and confirm every prioritized SKU is actually in stock before using that language.
- [ ] Crawl guide, brand, product, and approved redirect routes on production. Verify every internal link resolves to the intended RangOutlet clothing route and self-canonical, the sitemap includes only approved canonical routes, and preview/private routes stay noindex.
- [ ] Confirm localized route availability before adding `hreflang`; ensure reciprocal language/region URLs and canonical consistency if translations are introduced.
- [ ] If product feeds are provisioned, inspect actual output and Merchant Center diagnostics for title accuracy, deterministic custom labels, factual non-promotional `product_highlight`, availability/condition source, real `gtin`/`mpn`/brand/SKU values, valid video links, and RangOutlet destination URLs. If no verified value exists, omit it rather than infer it.
- [ ] If reviews are provisioned, verify approval state and public visibility on the exact RangOutlet page before producing review feed entries or `Review`/`AggregateRating` schema. Validate rating/review values and URLs against the same source.
- [ ] Validate JSON-LD on production pages against visible content: `BreadcrumbList`/`ItemList` parity; add `Product` only on genuine product-detail URLs with verified fields; add Organization/`sameAs` only with verified profiles; no unsupported FAQ, review, stock, or rating claims.
- [ ] Run the Orders API and Worker builds and full test suite; review remote CI independently. Test payment providers only via explicitly authorized safe test configuration. Preserve server pricing, D1 approval gate, environment-scoped orders, verified webhook signatures, idempotency, and fail-closed missing-binding behavior.
- [ ] Confirm RangOutlet customer/order storage and `ORDERS_API` remain isolated from PerfumeRegistry. Do not route RangOutlet through its legacy Worker endpoint; preserve PerfumeRegistry's default handler and all existing KV/order/voucher/notification/webhook/scheduled-publishing behavior.
- [ ] Check production browser requests for tracking only after authorized deployment. Keep advertising/analytics opt-in and non-PII by default; no production network trace was captured here.
- [ ] Record exact commit, build/test output, deployment/version and traffic evidence, live crawl/feed evidence, inventory source timestamp, approver, and unresolved exceptions. Do not claim live checkout, `/api/shop`, payment, feed, or deployment success without direct verification.

## 5. Changes and local validation

- Added deterministic cross-links between guides and matching brand hubs, between category-related sibling guides, and from brand hubs to matching guides.
- Added regression coverage that each added link points to a known sister page supported by active catalogue categories. Existing link, Worker JSON-LD, sitemap, canonical, locale, feed-path, redirect, payment-boundary, and security tests remain in the full suite.
- No inventory, product route approval, redirect mapping, feed, review, D1 schema, payment code, secret, dependency, paid service, or GitHub workflow was added or changed.
- Cycle 47 repository run was 87/87 tests; this checkout's Cycle 48 `npm test` completed 88/88. The supplied 236/236 baseline is not the current `npm test` count in this checkout; it is not conflated with the measured run.
- Final local checks passed: `npm run build:orders-api`; `npm run build:worker` (64 immutable KV entries, 1,022,610 bytes; 4,735 public assets; local-only config); `npm test` (88/88); and `git diff --check`. These do not establish remote CI or production status.
