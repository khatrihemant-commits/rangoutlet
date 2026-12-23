# Release follow-up, 23 December 2026

Nothing here is live yet. **Merging this branch publishes both the storefront and
the orders service.**

| # | Item | Status |
|---|---|---|
| 1 | Old branches and old runs can publish to production | Fix written. **Blocked** until merge, then disabling the two old workflows |
| 2 | Live site against catalogue and build | **Done**: no differences |
| 3 | Google Change of Address | **Blocked**: [owner check](search-console.md) |
| 4 | Seven duplicate pairs | **Done**: [classified](duplicate-pairs.md). Prices are the owner's call |
| 5 | Checkout safeguards | Written and tested. **Blocked** until merge |
| 6 | Checkout tests with fake providers | **Done** |
| 7 | Cloudflare Git build | Guard written. **Blocked**: dashboard setting |
| 8 | Browsers, touch, reduced motion, 320px | **Done** in emulation. No real devices |

## 1. What can publish today

`main` and the old `arena/*` branches carry `deploy.yml` or `deploy-orders.yml`,
and GitHub does not restrict them:

- a push to `arena/24cd4791-`, `cb72cba2-`, `44a14881-` or `41f2d1e4-rangoutlet`
  publishes that old storefront and overwrites its secrets;
- "Run workflow" accepts `deploy.yml` on 27 branches and `deploy-orders.yml` on 3;
- re-running an old run republishes old code.

The fix renames the publishers (`publish-storefront.yml`, `publish-orders.yml`),
which publish only the current `main` (`tools/publish-guard.mjs`) and are
triggered by everything they build from. The old file names must then be
disabled. Disabling was tried on a temporary workflow: no run on push, and a
re-run was refused.

**Durable fix (owner).** GitHub → Settings → Environments → `production`: allow
only the `main` branch, add the Cloudflare and other deploy secrets there, then
delete the repository-level copies. Old workflows do not name the environment,
so they get no Cloudflare token.

## 2. Reconciliation

[Live run 51212029199](https://github.com/khatrihemant-commits/rangoutlet/actions/runs/51212029199),
read-only, against the build of `main`: 0 differences, 0 problems. 632 products
(397 active, 235 archived), 683 variants, 512 sitemap URLs, 39 of 39 redirects.
[Summary](evidence/reconcile-live.json),
[products](evidence/reconcile-live-products.csv),
[redirects](evidence/reconcile-live-redirects.csv),
[page check](evidence/live-check.txt). The orders service's own copy of the
catalogue cannot be read until the new `/api/shop` field is live.

## 5 and 6. Checkout

- A PayPal payment reported by the browser is saved as **review**, not paid. The
  admin asks for it to be checked in PayPal, and also flags earlier orders that
  were never checked.
- `/api/shop` reports a hash of the price list. The storefront publish waits for
  the orders service to match, and a catalogue change now publishes both.
- `test/checkout-flow.test.mjs` runs the real storefront and orders handlers with
  fake providers and no network. The same flow was run once in `workerd` with
  fake keys.
- Not added: a stock or approval gate. Every active variant can still be bought.

**Until this is live, check each PayPal order in PayPal before shipping.** The
server can also verify PayPal itself without any publish: see
`worker/free/PAYMENTS.md`, "PayPal without the REST secret".

## 7. Cloudflare Git build

Nothing in the repository stopped a dashboard `wrangler deploy` before; after the
merge the build refuses it. **Owner:** Cloudflare → `rangoutlet` → Settings →
Builds: disconnect, or set the deploy command to
`node worker/free/build.mjs --hosted`.

## 8. Browsers

16 checks pass in Chromium 159, Firefox 159 and WebKit 27.2 on GitHub runners
(`browser-check.yml`), including all 632 product pages, all 3,253 photos and
320px. Swipe and pinch are checked in Chromium only. Safari on a real iPhone,
physical touch screens and screen readers are untested.
