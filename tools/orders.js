// Merchant-only CLI. Run on the host; never expose this database or its output publicly.
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const dir = process.env.ORDER_DATA_DIR || path.join(__dirname, "../order-data");
const db = new DatabaseSync(path.join(dir, "orders.sqlite"), {
  readOnly: true,
});
const id = process.argv[2];
if (id) {
  const o = db
    .prepare(
      "SELECT id,provider,status,payment,created,paid_at,data FROM orders WHERE id=?",
    )
    .get(id);
  if (!o) {
    console.error("Order not found");
    process.exitCode = 1;
  } else
    console.log(JSON.stringify({ ...o, data: JSON.parse(o.data) }, null, 2));
} else
  console.table(
    db
      .prepare(
        "SELECT id,provider,paid_at,json_extract(data,'$.total') AS usd_cents FROM orders WHERE status='paid' ORDER BY paid_at DESC LIMIT 100",
      )
      .all(),
  );
db.close();
