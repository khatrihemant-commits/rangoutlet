# Combined preview, batch 1 — source checks passed; destination gate open

[Private combined preview: port 3002](https://3002-i443ywjp82gqj6y7w4tu9.e2b.app/). The previous clothing-only preview stays separate on port 3001. No deployment, domain attachment, Cloudflare rule, or Google move change. Zero approved rows.

## Passed in this preview

| Check | Observation |
|---|---|
| Input and identity join | Unpacked the supplied `.txt` as ZIP (SHA-256 `522d5768de34c40090fa4fba8ff12c262fb49b3bcc33ecfe6d8da0cabba93583`). All 3,741 literal source paths and their **entire SKU sets** agree with the versioned mixed-CSV perfume inventory. No clothing collisions. 3,737 distinct destination URLs; repeated destinations agree on name and SKU. |
| Exact first hop | 7,482 authenticated, no-follow GETs: each of 3,741 source paths returned exactly the proposed HTTP 301 and the exact absolute product Location on **both simulated source hosts**. No intermediate URL or homepage was configured. This does not by itself prove what that Location serves. |
| Query, path and host controls | All 11,223 query/slash probes (variant, tracking and trailing slash for every path) gave true 404s; unsupported host with spoofed `X-Forwarded-Host` did not redirect. No inferred collection-nested, case, language or variant aliases. |
| Clothing | 632/632 canonical clothing pages (397 catalogue, 235 archive); title, ID, all SKU/option rows and status text verified. 36/36 reviewed nested pairs still 301 to the correct clothing page and preserve queries. Three membership-backed collections served; 66 other recorded collection paths stayed 404. |
| Exclusions | Eight held sources tested on both hosts: 404 with no Location. No request to those eight destinations or search for alternatives. All 53,249 non-batch paths in the previous perfume-path test set returned empty 404s, including the 4,397 historical mixed-CSV perfume handles outside this batch. This is a preview observation, not a production 404 decision. Shared indexes and unknown controls remained 404. |
| Isolation | Private access required on port 3002; port 3001 still gave 404 for the sampled perfume source. Repository tests: 23/23. |

## Failures and incomplete checks

- **Observed source-side failures: 0.** See [first hop evidence by source and host](first-hop-results.jsonl) and [clothing, exclusions and control results](combined-report.json).
- **Destination verification blocked, not passed:** 0/3,737 destination pages independently rendered here. This workspace cannot reach the production destination host. The supplied batch attributes HTTP 200, self-canonical and Product SKU checks to run `44931018761`; it contains no visible headings, rendered pages or soft-404 evidence. Expected names and URL slugs are not proof of visible identity. No end-to-end pass is claimed for any of the 3,741 sources. The eight previously reported missing pages are documented separately in [excluded-missing.jsonl](excluded-missing.jsonl), not destination failures in the new included batch.

## Proposed host/query treatment — preview only

The exact apex and `www` authorities are tested via `Host` on loopback, not production DNS. The configured preview authority is a stand-in for `www`; unrelated Host and forwarded-host values cannot activate a perfume rule. Bare literal GET/HEAD requests only. Any query, including tracking-only and empty query strings, stays outside the perfume allowlist, rather than dropping a possible identity selection or leaking query data cross-site. Extra slashes, nested paths and unknown sources are not normalized into redirects. Browser fragments are not sent to the listener. Historical host ownership and any broader query or slash behavior need separate approval.

## Complete the destination gate

In an authorized environment with production read access, Node, `playwright-core` and Chromium, run the following read-only browser check. Use a fresh output filename; no source preview credentials are required. The browser fetches each distinct candidate destination once and emits one result **per source**.

```sh
CHROMIUM_EXECUTABLE=/path/to/chromium node tools/check-visible-perfume-destinations.mjs --live \
  migration-review/batch1/candidate-routes.jsonl visible-destination-results.jsonl
```

Check every result for direct HTTP 200/no further redirect, unchanged final URL, self-canonical, visible heading matching the expected identity, expected Product SKU, and absence of common soft-404 text. Hold mismatches for visual review; do not substitute destinations. Join results with `first-hop-results.jsonl` by exact `sourcePath` and destination. A missing row, timeout, challenge or mismatch is **not** a pass. Neither a complete pass nor either file is authorization for cutover.
