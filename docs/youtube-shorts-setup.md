# YouTube Shorts Setup — RangOutlet

## What the app does
The Video Studio can (a) render a 5 s price-free WebM and attach it to a product page, and (b) queue price-free Shorts clips in the `VIDEOS` KV (`short_blob:*`, `short_meta:*`, `short_queue`). Auto-Render 30 Days queues 90 clips (30 days × 3/day); a test render queues exactly 1. Uploads use the YouTube Data API v3 with OAuth (`publishYouTubeShort` in `_worker.js`). Title/description are price-free, brand-sanitized, tagged `#RangOutlet`, and link to `https://www.rangoutlet.com/#<slug>`. There is no auto-retry of uncertain uploads.

## Required secrets (operator sets; never commit or paste in chat)
`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`, `SHORTS_AUTOMATION_TOKEN` via `npx wrangler secret put <NAME> --config wrangler.jsonc`. Var `YOUTUBE_PRIVACY_STATUS` defaults to `private`; set `unlisted`/`public` explicitly only when ready.

## Exactly one scheduler
**Either** the Worker cron `0 0,13,18 * * *` (00:00, 13:00, 18:00 UTC, ≈3 uploads/day; check `shorts.scheduled` logs and Cloudflare Settings → Trigger events) **or** Make.com — never both, they will double-publish.
Make.com: HTTP POST `https://www.rangoutlet.com/api/publish-next-short` with header `Authorization: Bearer <SHORTS_AUTOMATION_TOKEN>`, 3× daily (e.g. 08:30/13:30/19:30 site timezone). The token only authorizes that endpoint (it gets 401 on `/admin/api/orders`).

## Failure handling
Missing YouTube config → 503, queue unchanged. Token refresh failure → 502. YouTube 4xx → 502, upload marker deleted, retry allowed after fixing the cause. YouTube 5xx/network/malformed response → 502 with the marker (`short_upload_state:<id>`) kept; subsequent attempts return 409 until an operator checks the channel and clears the marker manually. Receipts (`short_youtube:<id>`) prevent re-upload of already-published clips. A per-clip in-process lock returns 409 for overlapping schedulers.
