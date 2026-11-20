const test = require("node:test");
const assert = require("node:assert/strict");
const { information, footer, groups } = require("../server/information");

test("all customer-care and legal links resolve to separate labelled documents", () => {
  for (const [route] of Object.values(groups).flat()) {
    const page = information(route, {});
    assert.ok(footer().includes(`href="${route}"`));
    assert.match(page, /<h1>[^<]+<\/h1>/);
    assert.ok(page.includes(`href="${route}" aria-current="page"`));
    for (const [, link] of page.matchAll(/href="(\/[a-z]+)"/g))
      assert.ok(link === "/cart" || information(link, {}));
  }
  assert.equal(information("/order-data", {}), null);
});
test("public merchant details are optional, escaped, and scoped to relevant pages", () => {
  assert.ok(!information("/contact", {}).includes("mailto:"));
  assert.ok(
    information("/contact", {
      STORE_SUPPORT_EMAIL: "care@example.org",
    }).includes("mailto:care@example.org"),
  );
  assert.ok(
    !information("/contact", {
      STORE_SUPPORT_EMAIL: "bad@example.org?body=oops",
    }).includes("mailto:"),
  );
  const html = information("/returns", {
    STORE_RETURN_POLICY: "Contact us <first>.",
    STRIPE_SECRET_KEY: "not-public-test",
  });
  assert.ok(html.includes("Contact us &lt;first&gt;."));
  assert.ok(!html.includes("not-public-test"));
});
