# Merges for batch 1 — owner decision applied

**Date:** 24 December 2026. Builds on the five merges already recorded in
`audit.csv`. Principle per owner direction: 900 words is not a target to pad
to. If a topic cannot support that much useful detail on its own, or the
stronger guide already answers it, merge instead of padding.

**Owner decision (24 December): proposals 1–16 and 19 accepted and executed
in batch 1 — all 22 merges (including the five from `audit.csv`) are live in
this PR: each absorbed guide is deleted, its content folded into the parent,
and a 301 added (covered by a new test in `test/free-worker.test.mjs`).**
**Proposals 17 and 18 rejected; those two guides stay as rewrites.** Both can
reach 900 words with real decision content — fold-crease removal by fabric and
method (iron, steamer, hanging, when to hand it to a cleaner, what not to do),
petticoat colour by visibility test, colour family and saree pairing — so
neither needs padding. If either fails that test when it is rewritten, the
merge is re-proposed instead of padded.

Every proposal below was checked against the parent guide's actual text (the
evidence line quotes what the parent already covers). Absorbing guides are
deleted, the parent gains the content, and a `301` redirect from the old
`/guides/<slug>` is added in the Worker build (guide routes are excluded from
the pinned non-guide route digest, so the redirect ships with content alone).

## High confidence (parent already covers the topic)

| # | Absorbed thin guide | Survives as | Evidence from the parent |
|---|---|---|---|
| 1 | `sample-garment-for-your-tailor` | `ethnic-wear-size-measurement-guide` | Parent section "Measure a reference garment" is this exact method; `fit-and-stitching` also says "Bring one reference garment… to the tailor" |
| 2 | `kurti-for-a-desk-day` | `kurta-sets-everyday-wear` | Parent already advises on office wear ("If you work in an office…") and its catalogue image is a kurta set "sitting comfortably at a desk"; editorial, no word cap |
| 3 | `mens-kurta-bottom-pairing` | `mens-ethnic-wear-guide` | Parent section "Choose trousers and shoes together" already covers bottoms pairing (waist, rise, leg opening, hem, shoe) |
| 4 | `organising-a-saree-shelf` | `care-and-store-sarees-lehengas-silk` | Parent's title is care *and store* for sarees; it already covers drying before storage and stacking; editorial, no word cap |
| 5 | `saree-loose-threads-reverse` | `saree-arrival-checklist` | A loose thread is an arrival-inspection finding; as a standalone page it is one instruction ("snip, do not pull") plus FAQ padding |
| 6 | `saree-pallu-tassels` | `saree-fall-and-edging` | Both are tailoring-finish decisions you order before wearing (fall, edging/pico, tassels: add, keep or remove) |
| 7 | `wet-bag-after-rain` | `storing-handbags` | Survivor rewritten as handbag care and storage: drying, reshaping, stuffing, then storage. A wet-bag emergency alone cannot hold a guide |
| 8 | `chain-straps-and-delicate-fabric` | `bag-hardware-checklist` | Straps and chains are hardware: extend the checklist to what can catch and snag cloth, not only what fails |
| 9 | `dupatta-and-jewellery-snags` | `pinning-a-dupatta` | Both keep the dupatta out of harm's way; `styling-accessories` already notes rough jewellery contact points catching fine cloth (legacy word cap prevents using it as parent) |
| 10 | `choosing-suit-sleeve-length` | `choosing-a-suit-neckline` | One buyer question — how your stitched suit should be cut: neckline *and* sleeves. Two34/37-word pages compete on "suit cut" |
| 11 | `embroidery-placement-before-stitching` | `inspecting-unstitched-fabric` | All are pre-cut decisions; the legacy `unstitched-suit` guide already covers motif feasibility, lining shopping and tailor logistics at length, so one focused pre-cut guide replaces four thin pages |
| 12 | `lining-an-unstitched-suit` | `inspecting-unstitched-fabric` | (same parent, same reason — lining choice is made before the cut) |
| 13 | `finishing-a-suit-dupatta` | `inspecting-unstitched-fabric` | (same parent — edge/lining/finishing choices are agreed before cutting) |

## Medium confidence (owner should weigh the trade-off)

| # | Absorbed thin guide | Survives as | Reason and trade-off |
|---|---|---|---|
| 14 | `saree-length-and-width` | `how-to-read-a-saree-listing` | Both decode a listing's numbers (length, blouse piece, width). Combined they clear 900 words. The survivor must stay scoped to *reading fields*, not judging quality, so it stays distinct from `choosing-a-saree` |
| 15 | `makeup-marks-on-occasion-wear` | `food-spills-on-silk` | Three stain-response pages (food, makeup, perfume) each hold only first-aid detail. Survivor rewritten as "stain first response for sarees and occasion wear". Trade-off: the `food-spills-on-silk` slug stays but the query broadens |
| 16 | `perfume-and-deodorant-on-silk` | `food-spills-on-silk` | (same reason — spray-before-dressing and blotting belong with the other first-response advice) |
| 17 | `removing-saree-fold-creases` | `pressing-georgette-and-chiffon` | Both remove creases from a saree; survivor broadened to cover fold marks and pressing by fabric. Trade-off: fabric-specific slug takes on a general job |
| 18 | `choosing-a-petticoat-colour` | `petticoat-or-shapewear` | Legacy parent already contains the mirror test for colour showing through. **Cap risk:** legacy guides must stay ≤1,200 words; only ~110 words of headroom, so this merge needs a trim elsewhere in the parent |
| 19 | `kurti-sheerness-check` | `kurti-neckline-and-innerwear` | What to wear under a kurti follows from how see-through it is; one guide answers both questions in sequence |

If all 19 are accepted: **24 merges total, 71 rewrites remain** (from the
original 95). If only the high-confidence 13 are accepted: 18 merges, 77
rewrites.

## Considered and kept as full rewrites (each can reach 900 useful words)

- `necklace-clasp-types`, `necklace-length-before-buying`, `necklace-set-contents` — distinct comparisons (closure catalogue and security; length and the string test; what a set actually contains).
- `saree-arrival-checklist`, `lehenga-delivery-check`, `salwar-suit-try-on-after-delivery` — garment-specific inspection sequences; merging them would collapse three real queries into one generic page.
- `bag-colour-with-festive-outfit`, `dupatta-colour-with-a-plain-suit` — different items being matched; each has its own worked matching example.
- `prewashing-unstitched-suit-fabric` — a genuine yes/no decision the legacy `unstitched-suit` guide does not answer.
- `lending-a-saree` — the lender's side of the agreement; `rent-borrow-buy` covers the borrower.
- `carrying-essentials-in-a-saree` — the no-pockets problem, distinct from clutch/handbag capacity.
- `gifting-a-handbag`, `gifting-earrings` — recipient questions parallel to `gifting-a-saree`.
- `collecting-clothes-from-a-tailor` — the fitting-room checklist, distinct from `reporting-a-flaw-in-an-order`.
- `blouse-hooks-zips-and-ties`, `blouse-lining-and-padding` — construction comparisons with their own tables.
- `printed-or-woven-motifs`, `georgette-or-chiffon-saree`, `chanderi-saree-what-to-check` — comparisons/fabric checks already part-written (165–237 words) and clearly searchable.

## Implementation notes for batch 1

- Redirects: add `add('/guides/<old>', ['nested', '/guides/<parent>'])` rows in
  `worker/free/build.mjs` next to the guide routing loop; guide routes are
  already excluded from `protectedDigest`, so the pinned non-guide seed does
  not change. A test asserts each merged URL 301s and leaves the sitemap.
- `thin-baseline.csv` loses a row for every absorbed or finished guide in the
  same PR (the ratchet test enforces this).
- Absorbed guides' inbound links (from pilot guides: `drop-or-stud-earrings`,
  `earring-backing-types`, etc.) are repointed to the surviving guide.
