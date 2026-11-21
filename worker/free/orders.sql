-- Apply to a NEW private D1 database, separate databases for test and live.
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, attempt TEXT NOT NULL UNIQUE, digest TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('test','live')),
 provider TEXT NOT NULL CHECK(provider IN ('stripe','paypal')), data TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', remote TEXT, redirect TEXT, payment TEXT,
 created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT,
 UNIQUE(provider,remote), UNIQUE(provider,payment)
);
-- Only operator-confirmed catalogue variants can be purchased. Empty by default.
CREATE TABLE IF NOT EXISTS sellable_variants (
 product_id TEXT NOT NULL, variant_index INTEGER NOT NULL, sku TEXT NOT NULL,
 PRIMARY KEY(product_id,variant_index)
);
