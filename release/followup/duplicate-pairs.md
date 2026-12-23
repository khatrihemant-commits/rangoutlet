# Seven pairs of active listings that share a SKU

From `assets/catalog.json` and the photos, 23 December 2026. Nothing was
changed: the price and which listing stays are the owner's decision.

**All seven are the same design listed twice**: identical title, description,
SKU, colour and size, and the same photographs (re-saved, or with the background
kept or removed). Whether there are two physical pieces is unknown: the
catalogue has no stock figures, and the Shopify product export it was built
from (`products_export_1.csv`) is not in the repository.

| Pair | Price | Second listing's vendor | Difference to resolve |
|---|---|---|---|
| p3 / p482 | $18 / $18 | Adah Fashions | type |
| p4 / p461 | $126 / $126 | Ram Chand Punam Chand - RCPC | see below |
| p5 / p406 | $18 / $18 | JT International | type |
| p6 / p514 | **$18 / $55** | Adah Fashions | price, type |
| p7 / p484 | **$18 / $55** | Hypnotex | price, type |
| p9 / p491 | **$21 / $18** | Hypnotex | price, type |
| p10 / p488 | $18 / $18 | Hypnotex | type |

The first listing of each pair has the vendor `rangoutlet.com`. Where the type
differs, the first says "Salwar Kameez" and the second "Unstitched Salwar
Kameez". The descriptions of p3, p9 and p10 say unstitched, so the second
listing's type fits them. Those of p6 and p7 say *semi*-stitched, so neither
type states it exactly. p482's vendor is Adah Fashions, but its description
(like p3's) names Moksh Fashions.

**To decide:** for the three price differences, which price is right. Then, for
each pair, whether to keep both (two pieces) or archive one. Check the type, and
p482's vendor, on whichever listing stays; a redirect from the archived one can
go in `release/product-pages/replacements.json`. From PR #52 on, changing a price
or status on `main` publishes both services (see `worker/free/README.md`).

## Also seen while comparing

- **p4 and p461** lead with a picture of a celebrity carrying "240" and "This
  Image Is For Reference Purpose Only". It is not a photo of the item and may not
  be yours to use. The second photo carries a third-party runway watermark. The
  type says saree; the description says stitched lehenga choli.
- **p3, p5, p8, p10 and p11** lead with a cut-out on solid black, which looks
  like a removed background saved without transparency.
