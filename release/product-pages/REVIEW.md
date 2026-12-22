# Release record: product pages, photo zoom and a build fix

22 December 2026. The repository owner authorized this release; `approval.json` records what was approved.

## What is in it

| Change | Effect for shoppers |
|---|---|
| Footer year fixed at 2026 | none. Without it, `main` could neither build nor deploy from 1 January 2027 ([log](evidence/year-fix.log)) |
| Photo zoom on product pages and in the quick view | hover magnifier and "View larger image" |
| Product pages, published | 397 buyable pages and 235 archived `noindex` pages at their historical URLs; 39 old links that ended in 404 now land on a page |
| Deploy safety | none. A push no longer overwrites production secrets, and storefront-only changes no longer redeploy the orders service |

The footer reads 2026 until someone changes the constant and recomputes both pins in `worker/free/build.mjs`.

## Production before the release

The read-only check ran from a GitHub runner on 22 December at 21:02 UTC ([report](evidence/live-before.txt)):

- `rangoutlet.com` and `www` matched what `main` builds, with 0 differences.
- `/`, `/guides` and a guide page answered 200 on both hosts, without a redirect.
- The sitemap listed 115 URLs. Product URLs answered 404, and so did the targets of the 39 old links.
- The one perfume URL checked still redirected to `perfumeregistry.com`.

An earlier packet warned that a zone redirect rule might sit in front of the Worker. No such rule applied to any path checked. The deploy smoke test's `404` for the guide page on 18–20 December did not reproduce, and its cause is unexplained.

## Checks on the release candidate

| Claim | Evidence |
|---|---|
| `npm test` 110/110 with approval on, and 110/110 with it off | [final-checks.log](evidence/final-checks.log) |
| 397 active pages, 235 archived, sitemap 512 URLs, 4,211 internal destinations and 39 redirects, no problems | [final-checks.log](evidence/final-checks.log) |
| The orders service bundle is byte-identical to `main`'s | [final-checks.log](evidence/final-checks.log) |
| Mobile journeys 5/5; no known advisory in production dependencies | [final-checks.log](evidence/final-checks.log) |
| All 632 product pages and 632 quick views: 15/15 zoom checks | [zoom-all.log](evidence/zoom-all.log) |
| The tests catch 20 of 20 injected regressions | [mutations.log](evidence/mutations.log), [script](evidence/mutations.mjs) |
| Demo orders placed from product pages are stored identically to the same purchases on `main` | [orders.log](evidence/orders.log), [script](evidence/orders.mjs) |

## Released

[PR #50](https://github.com/khatrihemant-commits/rangoutlet/pull/50) merged on 22 December at 21:33 UTC (`3dd92c2`). The storefront workflow ran its tests, uploaded the new route keys and deployed. It wrote no secrets, and the orders service was not deployed.

**Version that was live before, to roll back to: `4de8978d-b428-4ab9-9335-aa469f2dd734`.**

Checked on production afterwards, from a GitHub runner:

| Result | Evidence |
|---|---|
| 0 differences from what `main` builds | [live-after.txt](evidence/live-after.txt) |
| All 632 product URLs on both hosts: 397 answer 200, 235 answer 200 with `noindex` | [live-after.txt](evidence/live-after.txt) |
| All 3,253 product photos served; sitemap lists 512 URLs; the 39 old links end on a page | [live-after.txt](evidence/live-after.txt) |
| Checkout settings are the same as before the release | [live-before.txt](evidence/live-before.txt), [live-after.txt](evidence/live-after.txt) |
| Active pages offer Add to cart and Buy now; the archived page checked offers neither | [live-purchase-controls.txt](evidence/live-purchase-controls.txt) |

To check again at any time: GitHub → Actions → **Live site check (read-only)** → Run workflow.

## Rollback

- **Fastest:** Cloudflare → Workers & Pages → `rangoutlet` → Deployments → roll back to the previous version (or `npx wrangler rollback <version-id>`). Route data is only ever added to KV, so the older version still finds its own. Then fix git too, or the next deploy brings the change back.
- **Withdraw the product pages only:** set `"publish": false` in `approval.json` and merge. Zoom and the other fixes stay.
- **Do not revert the footer-year fix after 31 December.** The build breaks again.

## Not covered

Physical phones, Safari, Firefox, screen readers, a real payment (no purchase control was used on production) and a real product video (the tile is stubbed in tests). Tables on 4 guides overflow at 320px, as they did before this release.

## For the owner to decide

1. **Turn off the Cloudflare Git build.** Workers Builds is connected to this repository and fails on branch pushes. It did not run on the merge. `worker/free/README.md` says GitHub Actions should be the only publisher: Cloudflare → `rangoutlet` → Settings → Builds.
2. **Seven pairs of listings share a SKU and both halves are on sale**, three at different prices: p6 $18 and p514 $55, p7 $18 and p484 $55, p9 $21 and p491 $18 ([table](README.md)).
3. **Three redirects from archived duplicates** are proposed in `replacements.json` and off.
4. **Checkout has no approval or stock gate.** Every active variant can be bought at its catalogue price ([log](evidence/unapproved-sale.log)).
5. **A price change needs a manual orders deploy**, or checkout rejects the item. `deploy-orders.yml` does not list `assets/catalog.json`.
6. **Four old branches still deploy to production when pushed:** `arena/24cd4791-`, `cb72cba2-`, `44a14881-` and `41f2d1e4-rangoutlet`. Each still carries its 21 November workflow, so a push touching storefront files there would deploy that code over this release and overwrite the Worker's secrets. Deleting the branches closes that.
7. **A development tool has an open advisory:** `ws` 8.21.0 through `wrangler` ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)). It is not in either built bundle; `wrangler` 4.176.2 fixes it.
8. **One SKU looks mistyped:** p424 size L is `1000000617200-L`; S and M start `100000061720`.
