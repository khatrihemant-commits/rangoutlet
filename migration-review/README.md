# PerfumeRegistry reconciliation handoff · v1.0.0

Download **[rangoutlet-perfume-handles-v1.0.0.zip](rangoutlet-perfume-handles-v1.0.0.zip)**. SHA-256: `29fc18c6c6f8850bfc913633583a6ac26d8854fa6942d1a2a1272f1fbf9924fd`.

The ZIP contains `manifest.json` (schema version, input hashes, definitions, totals and payload checksum) and `handles.jsonl` (one literal Shopify handle per line). It is source evidence, **not an approved redirect list**. All 8,138 records are `not_approved` and have no destination. The 632 verified clothing handles are excluded. The original mixed CSV is not included.

For each historical path, retain its whole `variants` array: 9,201 records, 9,177 distinct normalized SKUs. **827 handles have more than one SKU.** Match each variant using its raw/normalized SKU, ordered options, and product identity; check reuse across handles. Do not promote the first or any single SKU to a handle-level redirect. If candidate owners diverge, are absent, or remain uncertain, leave the handle unresolved. Verify historical host/locale/query evidence and live destinations separately before proposing routes. Keep archived or temporarily unavailable identities in the reconciliation.

Source: `products_export_1.csv`, SHA-256 `b0ea879d600866bbc5d47133976090abc7305f62457fa87dce388f18606abee6`. `headerRecord` and `sourceRecord` are 1-based logical CSV records after the header. Explicit perfume taxonomy or fragrance tags are required in addition to exclusion from the clothing ledger; handle text is not a classifier. Option slots preserve blanks, and `skuRaw` preserves any leading apostrophe. No numeric Shopify variant ID is inferred. To reproduce with the original authorized input: `python tools/export_perfume_handles.py /path/to/products_export_1.csv /tmp/handles-v1.zip`.
