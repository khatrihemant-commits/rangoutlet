# Guide cleanup — audit and rollout

**Audit date:** 24 December 2026. **Scope:** all 157 published guides under
`content/guides/` (43 legacy source guides registered in `index.json`, 114
editorial Markdown guides).

**Status:** audit complete (`audit.csv`), pilot complete and awaiting owner
approval. The pilot rewrites `alteration-margin-explained`,
`earrings-with-glasses`, `saree-border-width`, `mens-kurta-care` and
`will-my-phone-fit-in-a-clutch`, adds `test/guide-quality.test.js` and the
`thin-baseline.csv` ratchet (95 entries left), and fixes the 320px table
overflow found by `check-320.mjs` (four pre-existing guides scrolled sideways
because `.guide-table-wrap` had no styles; one `overflow-x: auto` rule fixes
every guide table site-wide).

**Owner review round 1 (24 December):** corrected the alteration-margin
measuring method (flat width, side seam to side seam, 3 cm flat ≈ 1.5 cm of
let-out per seam) and removed an unsupported return-rate claim from
`saree-border-width`. A claim sweep of all five pilot guides then found and
fixed eleven more issues of the same kind (frequency claims without data,
speculative inference about shop returns, invented precision). The sweep
patterns are in `audit.csv`'s `unsupported_claims` column. Further merges
proposed for batch 1 in `merge-proposals.md` (19 more, awaiting approval).

**Batch 1 (24 December, after pilot approval):** all 22 approved merges
executed — the five from `audit.csv` plus proposals 1–16 and 19. Each
absorbed guide was deleted, its substance folded into the parent guide (new
sections in the 13 small parents, extended sections in the 6 large ones), and
a `301` added in `worker/free/build.mjs` (query preserved) with assertions in
`test/free-worker.test.mjs` and `tools/reconcile.mjs`. `thin-baseline.csv`
dropped from 95 to 73 rows; `reconcile.test.mjs` redirect counts updated
39 → 61 to cover the new rows. Proposals 17 and 18 rejected by the owner and
kept as rewrites. Pilot step 2 is merged to main and verified live: publish
workflow green, strict live-site check green for all 157 guide pages.

## Data sources — and what is missing

- **No Semrush or Search Console export was attached to this task.** The only
  Search Console material in the repository (`release/followup/search-console.md`,
  `migration-review/gsc-nov/*.csv`) concerns the perfume Change of Address and a
  historical crawl review, not keyword queries, volumes or positions for the
  guides. Nothing in `audit.csv` therefore reports a search volume, ranking,
  click or impression figure, and none was estimated.
- Every word count, keyword, intent, overlap and claim flag in `audit.csv` is
  derived from the repository files themselves (method below), so the audit is
  reproducible with `python3` against `content/guides/`.

## `audit.csv` columns

| Column | Meaning |
|---|---|
| `slug`, `url`, `type` | Guide identity; `legacy` = Reddit-attributed source guide in `index.json`, `editorial` = Markdown front-matter guide |
| `body_words_excl_faq` | Words in the visible body: front matter, H1, FAQ section, FAQ JSON block and the "Related reading" link line excluded |
| `faq_words` | Words in the visible FAQ answers only |
| `target_keyword` | Editorial: front-matter `primary_keyword`. Legacy: derived from the guide title (legacy records carry no keyword field) |
| `keyword_source` | Which of the two methods above applied |
| `search_intent` | Classified from the keyword: commercial investigation (pre-purchase research), commercial (gift purchase research), informational (care/how-to) |
| `overlap` | Other guides whose keyword/title token overlap reaches Jaccard ≥ 0.25, plus reviewed content-level observations (a topic already covered by a stronger guide) |
| `unsupported_claims` | Result of a pattern scan of every guide body and FAQ for prices, stock/availability claims, invented testing or personal experience, health/medical claims, and cultural rules stated as fact. Where a pattern matched, the surrounding text is quoted; otherwise the cell says so |
| `verdict` | `KEEP` / `REWRITE` / `MERGE` |
| `merge_into` | For `MERGE` rows: the surviving guide that receives the content, with a 301 redirect from the old URL |
| `notes` | Reason for the verdict |

## Verdict summary

| Verdict | Count | Definition used |
|---|---|---|
| KEEP | 57 | Body ≥ 900 words (43 legacy at ~1,050–1,100; 14 editorial at 1,005–1,601) |
| REWRITE | 95 | Thin (body < 900 words; 90 are under 100) but the buyer question can support a distinct full guide |
| MERGE | 5 | Topic is already answered by a stronger guide, so a standalone page cannot stay distinct |

Baseline: median body across all 157 guides was **58 words** excluding FAQs;
100 guides were under 400 words. The audit reproduces those figures from
source (the task brief's "about 100 thin" matches).

## The five merges

| Old guide (thin) | Survives as | Reason |
|---|---|---|
| `checking-loose-stones` | `jewellery-arrival-checklist` | The loose-stone check is the core item of the arrival checklist; two pages would compete on the same inspection question |
| `lehenga-waist-and-height-check` | `lehenga-buying-guide` | Waistband, hem and footwear-length checks already have their own sections in the buying guide |
| `petticoat-length-and-footwear` | `footwear-for-wearing-a-saree` | The ankle-level question (petticoat hem against shoe) belongs to the saree footwear guide |
| `tangled-dupatta-tassels` | `folding-and-storing-dupattas` | Untangling and preventing tassel tangles is a storage-care step; the narrow page cannot hold a full guide |
| `venue-where-shoes-come-off` | `what-to-wear-indian-wedding` | Shoes-off venue advice is already a line in the wedding dressing guide; expand it there |

Each merge deletes the thin file, adds a `301` redirect from the old
`/guides/<slug>` URL in the Worker build (guide routes are excluded from the
pinned non-guide route digest, so content alone can change them), removes the
slug from the sitemap, and adds links back from the surviving guide where
natural. No other URL changes.

## Rollout plan

1. **Pilot (this PR):** rewrite 5 thin guides, add
   `test/guide-quality.test.js` (thin + near-duplicate + unique-keyword
   ratchet). Wait for owner approval.
2. **Batches of 20**, one pull request each, until the 95 rewrites and 5
   merges are done. Every batch runs `npm ci`, `npm test`,
   `npm run build:worker`, link/canonical/sitemap checks, the 320px `/guides`
   check, and the doubled-opening-paragraph check (existing test).
3. The thin-guide ratchet: `thin-baseline.csv` lists guides still below the
   900-word threshold. The test fails any published guide below the threshold
   that is *not* listed, and fails any listed guide that has reached the
   threshold — so the list can only shrink, and only by finishing the guide.

## Checks run for the pilot

- `npm ci`, `npm test` (127/127, including the two new guide-quality tests,
  verified to fail in both directions by tampering with the baseline),
  `npm run build:worker`.
- Rendered every pilot page: one `<h1>`, title and meta description present,
  FAQPage schema matching the visible questions, no dead `#` links, every
  `/guides/…` link resolves, `/#catalog` link present, opening paragraph shown
  exactly once, table rendered for the two guides that use one, four matching
  active product cards per page, sitemap contains each URL.
- `check-320.mjs`: all 158 pages (`/guides` + every guide) fit a 320px viewport
  with no sideways page scroll and no doubled opening paragraph. The check needs
  a browser that is not in the repository:
  `npm i --no-save @sparticuz/chromium puppeteer-core`, `npm start`, then
  `LD_LIBRARY_PATH=/tmp/al2023/lib node release/guide-cleanup/check-320.mjs`
  (the AL2023 library pack ships inside the `@sparticuz/chromium` npm tarball;
  this sandbox can only reach the npm registry, not browser CDNs).
- Canonical tags and sitemap entries are asserted by the existing
  `test/field-guides.test.js`, `test/discovery.test.js` and
  `test/free-worker.test.mjs`; the live copies are re-checked with
  `tools/live-check.mjs` after each merge.

## Quality bar applied to every rewrite

One distinct buyer question and one primary keyword no other guide targets;
a direct answer in the first paragraph (the paragraph that also becomes the
page intro — plain text, shown once); usually 900–1,500 words of substance
(decision steps, a comparison or checklist where useful, a worked example,
common mistakes, what to check before buying) and never padded; natural title
under 60 characters; unique meta description under 155; 4–8 descriptive
section headings; 5–6 FAQs that add new information with schema matching the
visible questions; 3–5 links to closely related guides with descriptive anchor
text plus a link to the current collection, and links back from those guides
where natural; an accurate `image_alt_suggestions` entry describing a real
catalogue photo; sources for factual fabric/care/craft claims; no invented
experience, testing, prices, stock, cultural rules or health claims; no
repeated boilerplate between guides.
