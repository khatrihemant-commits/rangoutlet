// Only loaded for `npm run preview:isolated`. Never inherit commerce settings.
const path = require("node:path");
const { createHash, timingSafeEqual } = require("node:crypto");
const digest = (value) => createHash("sha256").update(value).digest();

module.exports = function reviewConfig(env) {
  const origin = new URL(env.PREVIEW_ORIGIN);
  if (
    origin.href !== origin.origin + "/" ||
    !(
      (origin.protocol === "https:" &&
        /\.(e2b\.app|onrender\.com)$/.test(origin.hostname)) ||
      (origin.protocol === "http:" && origin.hostname === "localhost")
    )
  )
    throw Error("Use a dedicated preview hostname or HTTP localhost.");
  if (!env.PREVIEW_DATA_ROOT || !path.isAbsolute(env.PREVIEW_DATA_ROOT))
    throw Error("Set an absolute PREVIEW_DATA_ROOT outside the served assets.");
  const store = path.resolve(env.PREVIEW_DATA_ROOT, "isolated-review-orders");
  const repo = path.resolve(__dirname, "..");
  if (store.startsWith(repo + path.sep))
    throw Error(
      "Use a separate preview disk or directory outside the repository.",
    );
  if (!env.PREVIEW_PASSWORD || env.PREVIEW_PASSWORD.length < 20)
    throw Error(
      "Set a randomly generated preview-only password (at least 20 characters).",
    );
  const expected = digest(
    "Basic " + Buffer.from(`review:${env.PREVIEW_PASSWORD}`).toString("base64"),
  );
  return {
    env: {
      PUBLIC_ORIGIN: origin.origin,
      ORDER_DATA_DIR: store,
      NODE_ENV: "development",
      DEMO_CHECKOUT: "1",
      SHIPPING_CENTS: "0",
      STATE_TAX_BPS: "{}",
    },
    allow(req, res) {
      res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
      res.setHeader("Cache-Control", "private, no-store");
      if (timingSafeEqual(expected, digest(req.headers.authorization || "")))
        return true;
      res
        .writeHead(401, {
          "WWW-Authenticate":
            'Basic realm="RangOutlet preview", charset="UTF-8"',
        })
        .end();
      return false;
    },
  };
};
