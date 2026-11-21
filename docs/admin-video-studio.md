# RangOutlet Admin Video Studio

## Setup
- Deploy via the repo-root `wrangler.json` (worker name `rangoutlet`, build `node worker/free/build.mjs --hosted`, `assets.run_worker_first: true` — never drop `run_worker_first`). The admin is integrated into that Worker in `worker/free/admin.mjs`, dispatched from `worker/free/handler.mjs`.
- The build copies `admin.html` only to the staged assets' `_private/admin.html`. It is never copied to the public root; the Worker returns 404 for `/_private/*`.
- Replace the placeholder `VIDEOS` KV id in `wrangler.json` with a newly created namespace id (secrets/KV are operator-provisioned, not committed).
- Set secrets (operator only, never in chat or source): `npx wrangler secret put ADMIN_PASSWORD` and optionally `ORDERS_ADMIN_PASSWORD` (falls back to `ADMIN_PASSWORD` server-side).
- Keep the `VIDEOS` KV binding. Add an edge/WAF rate limit on `/admin/login` (the Worker also throttles 5 attempts / 15 min per IP in-memory).

## Upstream contract (orders / newsletter / prospectors)
No upstream orders/newsletter/prospect service exists in this repo: orders are stored by the Node server (`server/store.js`, SQLite `orders.sqlite`) and there is no newsletter store. The Worker bridge therefore implements the fixed contract against `ORDERS_API_BASE` (default `https://orders-api.khatrihemant.workers.dev`, set as a Worker var):
- `GET|POST|DELETE {ORDERS_API_BASE}/api/orders` (`POST` = full updated order JSON, `DELETE ?id=`)
- `GET {ORDERS_API_BASE}/api/newsletter` → `{subscribers:[{email,source,subscribedAt}], count}`
- `GET {ORDERS_API_BASE}/api/prospect-creators` → `{creators:[{handle,title,subscribers,channelUrl,sampleVideoTitle,sampleVideoUrl}]}`
The upstream must require `X-Admin-Password`. Until such a service is deployed, Orders/Newsletter/Outreach panels show a load failure; the Video Studio and Shorts queue are fully local (KV) and unaffected.

Products: the source of truth is `assets/catalog.json` (632 products: `{id,title,vendor,type,variants,photos}`). the Worker build generates `products.json` in the staged assets (normalized `{id,slug,name,brand,type,size,price,image}`) for the admin picker; the admin also falls back to `/assets/catalog.json`. Product pages are the hash-routed modal in `assets/site.js` (`#detail-body .gallery`), linked as `/#<productId>`.

## Owner workflow
Open `/admin.html`, enter the password, choose Video Studio, keep the tab active while rendering (canvas + WebAudio require an active tab), then check the product page — it shows an image-first click-to-play tile below the packshot when a price-free video exists.

## Access boundaries
Anonymous visitors see the login form only; the full page lives under `_private` and is injected with `window.__MEDIA_ADMIN_SESSION=true;` only after a signed-cookie session (`__Host-rangoutlet_admin`, HMAC-SHA256, 4 h). Header + `X-Admin-Password` is the trusted-tooling path. POST/DELETE require a same-origin `Origin`. Reads bridge via fixed `/admin/api/*` routes; no upstream credentials ever reach the browser (they are not stored in localStorage; cookie mode stores no password at all).

## Verification and known limits
Run `npm test`. No automated OCR inspects video contents — price-free compliance is by renderer construction + the `X-Video-Price-Free: true` attestation. Legacy clips without `priceFree` metadata stay hidden until reviewed/regenerated.

## How to access the dashboard

### A. Local / preview (no deployment, works today)
```bash
npm ci --ignore-scripts
ADMIN_PASSWORD='choose-a-strong-local-password' npm run admin
# open http://localhost:3000/admin
```
You will see only a login card. Enter the `ADMIN_PASSWORD` you just set; a signed,
HttpOnly, SameSite=Strict cookie (4 h) unlocks the dashboard (Orders, Newsletter,
Video Studio, Influencer Outreach). Logout is top-right. Locally, uploaded videos
and the Shorts queue persist under `.cache/admin-videos/` (gitignored); local
orders are read read-only from `order-data/orders.sqlite` if present (otherwise
the Orders list is empty). Order edits/deletes, newsletter sends and YouTube
publishing require the upstream/YouTube configuration below and report that
clearly instead of faking success. **Never commit the password.**

### B. Production (Cloudflare, the real URL)
1. Create a KV namespace and put its id in `wrangler.json` (`VIDEOS` binding) — the deploy workflow does this automatically.
2. `npx wrangler secret put ADMIN_PASSWORD` (and optionally
   `ORDERS_ADMIN_PASSWORD`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
   `YOUTUBE_REFRESH_TOKEN`, `SHORTS_AUTOMATION_TOKEN`).
3. Deploy (`node worker/free/build.mjs --hosted` runs via the Wrangler build command in `wrangler.json`). The Worker is
   the only thing that serves `public/_private/admin.html`.
4. Open **https://www.rangoutlet.com/admin** (or `/admin.html`) and log in with
   `ADMIN_PASSWORD`. Anonymous visitors only ever see the login card.

## Domain separation (planned)
This repo's admin is fully self-contained for RangOutlet — it shares no state
with any other site's admin:
- Worker: `name: "rangoutlet"` in `wrangler.json`, admin module `worker/free/admin.mjs`
- Brand/URLs: `BRAND=RangOutlet`, `SITE_URL=https://www.rangoutlet.com`, `#RangOutlet`
- Secrets are per-Worker: `ADMIN_PASSWORD` (and optional `ORDERS_ADMIN_PASSWORD`,
  `YOUTUBE_*`, `SHORTS_AUTOMATION_TOKEN`) set on **this** Worker only
- Storage: this site's own `VIDEOS` KV namespace (replace the placeholder id in
  `wrangler.json` with the RangOutlet namespace before deploying)
- Orders/newsletter/prospect data: `ORDERS_API_BASE` Worker var — point it at
  RangOutlet's own upstream service once the domain is separated (the default
  in `wrangler.json` is only a placeholder pattern)

When the traffic split happens, no code changes are needed: point
`rangoutlet.com` DNS at this Worker, set the secrets above, and the admin is
live at `https://www.rangoutlet.com/admin`. The other site's admin keeps its
own Worker, password, KV and domain independently.

## One-click production deploy (GitHub Actions)
`.github/workflows/deploy.yml` (manual dispatch) tests, creates the `VIDEOS`
KV namespace if the placeholder is still present, pushes the Worker secrets
from GitHub repo secrets, and runs `wrangler deploy`. The Worker is attached
to `rangoutlet.com` and `www.rangoutlet.com` as custom domains in
`wrangler.json`. Required repo secrets (Settings → Secrets and variables →
Actions — set them in the GitHub UI, never in chat or code):
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ADMIN_PASSWORD`
(optional: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`,
`SHORTS_AUTOMATION_TOKEN`, `ORDERS_ADMIN_PASSWORD`).
After it finishes: open https://www.rangoutlet.com/admin and log in.
Note: the Worker serves the static storefront + admin. The Node checkout API
(`/api/checkout`, payments) is not part of the Worker — keep the Node service
for payments or bridge orders via `ORDERS_API_BASE` as documented above.

## RangOutlet-only data (separation from PerfumeRegistry)
The admin bridge (`worker/free/admin.mjs`) fetches **only** RangOutlet's own
`ORDERS_API` service binding (`orders-api#RangOutletOrders`) addressed on a
RangOutlet origin. There is no public-URL fallback: if the binding is missing
the bridge returns a RangOutlet-specific 502. The old shared orders hostname
must never be reintroduced here — it serves the other store's data.
The entrypoint (`worker/orders-api/handle.mjs`) serves `/api/orders`,
`/api/newsletter` and `/api/prospect-creators` from RangOutlet's own D1
(`RANG_ORDERS`, live environment), gated by the RangOutlet-specific secret
`RANG_ORDERS_ADMIN_PASSWORD` **on the orders-api service**. Newsletter and
prospector return RangOutlet-specific empty results until RangOutlet has its
own store/prospector. Videos use RangOutlet's own `VIDEOS` KV namespace only.

### Owner step to activate live order data
1. `npm run build:orders-api` (regenerates `.cache/shared-orders/rangoutlet-orders.mjs`).
2. Install that companion module on the production `orders-api` Worker exactly
   as in `worker/free/PAYMENTS.md` (named export only; perfume default/scheduled
   handlers untouched).
3. On the **orders-api** Worker set secret `RANG_ORDERS_ADMIN_PASSWORD` to the
   same value as the RangOutlet Worker's `ORDERS_ADMIN_PASSWORD` (or its
   `ADMIN_PASSWORD` if the former is unset).
Until then the dashboard correctly shows zero RangOutlet orders (never the
other store's), and the Video Studio/queue work independently.
