# Price-Free Video Policy — RangOutlet

- Videos contain **no prices, discounts, or shipping thresholds**. Both renderers (Classic Product Ad, Cinematic Reveal) in `admin.html` draw only brand, product name, size/type, and brand footer/collection copy.
- Uploads require the attestation header `X-Video-Price-Free: true` (`POST /api/video`, `POST /api/enqueue-short`; otherwise 422) and are stored in the `VIDEOS` KV with `metadata.priceFree: true`.
- Legacy clips without `priceFree` metadata are hidden: public `GET/HEAD /api/video?id=<id>&policy=price-free-v1` and the Shorts publisher both skip them. Never bulk-mark legacy clips as price-free; review-then-upload or regenerate.
- Product pages (`assets/product-gallery.js`) are image-first: the video tile appears only when the price-free endpoint returns 200 with a `video/*` content type, and the player loads lazily on click.
- All video/queue/admin responses use `Cache-Control: no-store`. No bot should bulk-mark clips; regeneration via the Video Studio is the supported path.
