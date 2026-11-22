# Google crawl reports: current routing decision

PR #24 prepared **929 exact redirects**; after the 2026-11-21 live gate the exact map holds **918** (11 rejected). The 929 comprised 344 from the initial reconciliation, 451 brand/size matches and 134 full-name/SKU matches. Across 1,224 distinct reported paths, 289 remain unresolved and six existing routes/edge exceptions are intentionally unchanged. Of the original 606 product candidates, 32 remain unmapped (21 held in the pattern review, 11 held by the live gate). `pattern-routes.jsonl` lists the **574** selected source/SKU/target triples. They are catalog matches, not claims of live destination success. The deployment workflow runs the direct-200/canonical/visible-name/Product-SKU check before any production writes; a failure stops release. For manual deployment the same check is required.

### Live gate: 2026-11-21

The first live gate run checked all 585 candidates from `fd0af36` and rejected **11**; 574 passed. Each rejected path is an exact source with an exact destination, but the destination did not meet the gate: nine pages rendered without the expected `Product` SKU, and two (`kenneth-cole-reaction-eau-de-parfum-spray-1-oz`, `victorinox-swiss-army-steel-eau-de-toilette-spray-tester-3-4-oz`) returned 404. `live-rejected.jsonl` records the rejected rows and problems; `brand_patterns.py --live-rejected` holds them and `reconcile.py` regenerates `pattern-routes.jsonl` (574), `pending-products.jsonl` (32) and `aliases.json` (918) without touching any other decision. Those 11 paths now return 404 with no redirect: a missing page is not repaired by guessing. Re-check a destination before re-selecting it; do not approve a row by editing the results file.

The next run (574 routes) failed **2** rows. The checker now re-renders a failing URL once and writes attempt 2 as final, prints one `FAIL <source> -> <destination> (attempt 2): <reasons>` line per final failure, and writes the same lines to the Actions step summary, so the failing paths are visible without downloading the artifact. A transient render therefore retries instead of holding a path; a destination that fails twice is held exactly as described above.

## Initial reconciliation: Oct 23–Nov 18, 2026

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

## Supplemental report: Nov 7–17, 2026

`supplement.csv` and `supplement-review.csv` keep the second submission separate. There are 388 crawl rows, 387 distinct path/query combinations across the two hosts, including five also in the first report. The review flags that overlap without dropping either crawl observation.

| Distinct path/query combinations | Decision |
|---:|---|
| 92 | Add exact perfume 301s to the same SKU and canonical destination reported in the checked batch. Size and numeric slug suffixes are part of the lookup. |
| 1 | Redirect the orange Phulkari dupatta root slug to its local clothing page, preserving its query. |
| 1 | B.A.D Homme: retain the existing edge exception; do not add a Worker override or an alias for the line-wrapped prefix. |
| 153 | Archive has a product candidate but no matching prior destination check (includes the five overlaps). |
| 82 | No unique catalogue destination. |
| 57 | No exact archive record, including brand aliases, shop and German product paths. |
| 1 | German necklaces `?page=9`: no verified equivalent. This observation does not approve a rule for the path or any other page. |

Before pattern resolution, both reports together yielded 344 additions (341 perfume, three clothing) and 606 further product candidates (`before-pattern.jsonl`). The tables above show this initial pass; the two review CSVs show the current decisions. Neither the existing B.A.D Homme nor Michael Kors edge rule is changed.

## Reproduce and release

From repo root: `python3 migration-review/gsc-nov/reconcile.py`, `npm ci`, `npm test`, `node worker/free/build.mjs --hosted`. Reconciliation uses unmodified original review archives, held records and the authenticated batch-1 input in this repository. Local tests do not prove a destination still renders correctly. The build rejects route collisions, and the release workflow must stage the newly pinned immutable KV shards before switching Worker versions. Do not upload the old seed or change DNS or broad redirect rules. Rollback uses the prior Worker version and retained immutable shards.

## Resolve the next group

From this revision on an operator Mac with Chrome installed, run the existing **read-only** identity checker against the staged candidates. The destination must respond directly with 200, the correct canonical, visible product heading and Product SKU. A blocked request, changed name, redirect, or soft 404 is not a pass. This does not modify Cloudflare or Search Console.

```sh
CHROMIUM_EXECUTABLE='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node tools/check-visible-perfume-destinations.mjs --live migration-review/gsc-nov/pending-products.jsonl gsc-destination-results.jsonl
```

Review the output before promoting further paths. For unverified brand, guide, shop and localized routes, obtain the destination sitemap/route export including locale; do not manufacture targets by switching domains. The two URLs supplied before the crawl report (Bvlgari White and French Avenue Grow) are not part of its counts and still need destination verification.

### Prioritize product checks using the brand patterns

`brand_patterns.py` compares only existing pending records, not other paths on the site. It compares an exact archived size and a brand/name slug prefix against SKUs in `perfume-migration-review.zip`. It uses the catalogue size even when the destination slug doesn't spell it out, keeps each original source (including `-2` etc.), and never constructs a destination. `brand-pattern-review.csv` includes the competing SKUs. A single SKU in this archive is not proof of a live page.

Of the 276 outside the original doubled-brand group, 266 use `{brand}-{name}-by-{brand}-{size}` (optionally followed by a numeric suffix), five match doubled brands after apostrophe handling, and five have no source size. 190/276 narrow to one archived SKU. Using catalogue size rather than requiring the size to appear in the destination slug yields 261 single-SKU matches among the original 330 doubled-brand rows. This first pass selects 451 original source paths. No pattern is evaluated on incoming traffic.

For the remaining 155, the second pass uses the full archived English product name from the exact source record (Unicode NFKC, case and whitespace normalization only). The name must map to exactly the expected (SKU, destination) pair, and that SKU must map to only that destination in the English product candidates. It does not strip concentration, size, tester/unboxed or other variant tokens. This selects 113 of the 133 prefix ambiguities and 21 of the 22 manual comparisons. The `selection` column distinguishes these passes from holds. All 574 selected paths retain the same exact destination and SKU in the live release check; no missing source records, unknown variants, brand pages or categories were inferred.

On a Mac with Chrome, from this branch, run `npm ci` first if dependencies aren't installed. Generate the queue and run the read-only checker (use fresh filenames; results are retained even when some checks fail):

```sh
python3 migration-review/gsc-nov/brand_patterns.py --queue /tmp/rang-pattern-queue.jsonl
CHROMIUM_EXECUTABLE='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node tools/check-visible-perfume-destinations.mjs --live /tmp/rang-pattern-queue.jsonl rang-pattern-results.jsonl
```
