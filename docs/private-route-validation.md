# Private clothing route validation — migration preparation

[Private preview](https://3001-i443ywjp82gqj6y7w4tu9.e2b.app/) · [Per-path evidence](../rangoutlet-private-route-validation.json) · [Perfume handoff](../migration-review/README.md)

| Authenticated HTTP check | Result |
|---|---|
| 632 literal historical `/products/{handle}` requests | 397 catalogue detail pages + 235 explicitly archived pages, all HTTP 200; 0 unresolved. Each had the correct heading, catalogue ID, option/SKU rows and self-canonical path. No current stock inferred. |
| 36 documented nested URLs | All returned one 301 to the exact same-product canonical path. All query-preservation probes passed; unknown query values were not used to select a Shopify variant. |
| 69 recorded collection paths | 3 served documented members; 66 returned 404. Western 2 Piece Set and its three nested paths were not restored. No new collections inferred from menu links. |
| Fragrance isolation | All 56,990 distinct tested perfume paths (including 8,138 from the mixed CSV) were empty HTTP 404 responses with no redirects. |
| Negative controls | All 25 passed, including shared `/collections` and `/collections/all`, excluded perfume collections, unknown guides/products and wrong nested pair. |
| Cart and checkout | Mobile Chromium logged in through the form, followed the clutch nested redirect to `p59`, opened catalogue details, changed cart quantity and completed a $49.00 **no-charge demo** order. Matching receipt, cleared cart, Stripe and PayPal disabled. |

The previous preview failed the 632 exact-path and 36 canonical/redirect checks; these two blockers are resolved in **isolated preview only**. No failures in the route sweep. The browser exercised the configured preview origin via a local TLS bridge; the sweep used the same port 3001 listener with automatic redirects disabled. This is not certification of the user's external ingress or production routing. Example: `/collections/clutch/products/golden-silver-zari-clutch` → `/products/golden-silver-zari-clutch`.

No deployment or approval of production routing. Do not disable either broad migration rule. The 52 Western candidates stay excluded. Shared collection indexes, fragrance destination reconciliation, historic host/locale/query evidence and cutover review remain separate gates.
