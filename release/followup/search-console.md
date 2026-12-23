# Google "Change of Address": owner check needed

**Status: blocked.** Whether a move is filed can only be seen in the owner's
Search Console account. Nothing in this repository or the connected apps shows it.

## What the repository says

- `docs/clothing-deployment-plan.md`, line 74: "Any change to the reported
  October 27, 2026 whole-site move is a separate owner decision after partial
  routing is proven."
- `migration-review/batch1/manifest.json`: "broad redirects and Google
  whole-site move remain unchanged".

Neither records which property was filed or where to. The assumption below is
`rangoutlet.com` to `perfumeregistry.com`, matching the old blanket redirect.
The live check of 23 December found the clothing pages answering 200 without a
redirect.

## Why it matters

[Google's rules](https://support.google.com/webmasters/answer/9370220), read
23 December 2026: for 180 days a filed move makes Google favour crawling and
indexing the new site, forward the old site's signals to it, and prefer it when
choosing canonical pages. Old URLs with no equivalent on the new site can still
appear in results. So the clothing pages are not removed, but a move from
`rangoutlet.com` works against getting the 397 new product pages crawled and
ranked. If filed on 27 October, the 180 days end about 25 April 2027, and it can
only be cancelled before then.

## What to do

1. In [Search Console](https://search.google.com/search-console/settings/change-address),
   select each `rangoutlet.com` property (apex and `www`, or the domain property)
   and open Settings → Change of address.
2. If no move is shown, nothing else is needed.
3. If a move is shown and `rangoutlet.com` is staying a clothing shop, choose
   **Cancel move**, in every property that shows it.
4. Then submit `https://rangoutlet.com/sitemap.xml` under Sitemaps.

Google's cancel steps also say to remove the old-to-new redirects and add
redirects back. Those are written for undoing a whole move. Here, **keep** the
single-page perfume redirects, and **do not** redirect `perfumeregistry.com` to
`rangoutlet.com`.
