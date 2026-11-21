# Google crawl report: Oct 23–Nov 18, 2026

Source: the owner’s pasted Search Console rows. `crawled.csv` preserves URL, scheme, host, path suffix and crawl date (date is not an HTTP result). `review.csv` records a decision per row. Count paths, not rows, when comparing to the Worker map.

| Unique paths (842 across 858 rows) | Decision |
|---:|---|
| 249 | Exact product-history alias on both hosts with one owner SKU and the same SKU **and destination URL** as a previously checked batch-1 destination. Add literal 301. |
| 2 | Old clothing root slugs (grey/red viscose Anarkali and mahendi/purple salwar kameez): 301 to the exact local historical product page, retaining its query. |
| 3 | Already local: homepage, FAQ, black embroidered voile kurti. No migration. HTTP→HTTPS edge behavior is separate from Worker path routing. |
| 458 | Product target exists in the archive but lacks matching prior destination verification. Excluded from the active map. |
| 4 | Guide candidate, destination not verified. |
| 55 | No unique catalogue destination. |
| 69 | No exact archive match; includes brand/shop paths, French paths, and the old Jodhpur article. No guessed translation or homepage fallback. |
| 2 | Preserve Michael Kors exceptions (no new Worker override). |

## Reproduce and release

From repo root: `python3 migration-review/gsc-nov/reconcile.py`, `npm ci`, `npm test`, `node worker/free/build.mjs --hosted`. Reconciliation uses unmodified original review archives, held records and the authenticated batch-1 input in this repository. Local tests do not prove a destination still renders correctly. The build rejects route collisions, and the release workflow must stage the newly pinned immutable KV shards before switching Worker versions. Do not upload the old seed or change DNS or broad redirect rules. Rollback uses the prior Worker version and retained immutable shards.

## Resolve the next group

From this revision on an operator Mac with Chrome installed, run the existing **read-only** identity checker against the staged candidates. The destination must respond directly with 200, the correct canonical, visible product heading and Product SKU. A blocked request, changed name, redirect, or soft 404 is not a pass. This does not modify Cloudflare or Search Console.

```sh
CHROMIUM_EXECUTABLE='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node tools/check-visible-perfume-destinations.mjs --live migration-review/gsc-nov/pending-products.jsonl gsc-destination-results.jsonl
```

Review the output before promoting further paths. For unverified brand, guide, shop and localized routes, obtain the destination sitemap/route export including locale; do not manufacture targets by switching domains. The two URLs supplied before the crawl report (Bvlgari White and French Avenue Grow) are not part of its counts and still need destination verification.
