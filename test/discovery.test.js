const test = require("node:test");
const assert = require("node:assert/strict");
const { brands, discovery, recommend } = require("../server/discovery");
const catalog = require("../assets/catalog.json");
const guides = require("../server/guides");
test("brand directory links every vendor to exactly its own catalogue pieces", () => {
  const index = discovery("/brands");
  assert.equal(brands.size, new Set(catalog.map((p) => p.vendor)).size);
  for (const [slug, b] of brands) {
    assert.ok(index.includes(`href="/brands/${slug}"`));
    const page = discovery("/brands/" + slug);
    assert.deepEqual(
      [...page.matchAll(/href="\/#(p\d+)"/g)].map((m) => m[1]).sort(),
      b.products.map((p) => p.id).sort(),
    );
  }
  assert.equal(discovery("/brands/nonexistent"), null);
});
test("all field guides have readable content and related products", () => {
  for (const g of guides) {
    assert.ok(discovery("/guides").includes(`/guides/${g.slug}`));
    const page = discovery("/guides/" + g.slug);
    assert.match(page, /<article/);
    assert.match(page, /href="\/#p\d+"/);
  }
  assert.equal(discovery("/guides/missing"), null);
});
test("quiz uses active matching variants and respects category, palette and price", () => {
  const answers = { piece: "saree", palette: "warm", budget: "200" };
  const rows = recommend(answers);
  assert.ok(rows.length);
  for (const { p, i } of rows) {
    assert.equal(p.status, "active");
    assert.match(p.type, /Sarees$/);
    assert.ok(p.variants[i].price <= 200);
    assert.match(
      p.variants[i].options[p.options.findIndex((o) => /^colou?r$/i.test(o))],
      /red|pink|maroon|orange|gold|yellow|mustard|rust|peach/i,
    );
  }
  assert.match(
    discovery("/quiz", new URLSearchParams(answers)),
    /\?pick=p\d+%3A\d+#p\d+/,
  );
  assert.doesNotMatch(
    discovery("/quiz", new URLSearchParams({ ...answers, budget: "-1" })),
    /id="matches"/,
  );
});
