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
      assert.ok(link === "/cart" || information(link, {}) || require("../server/discovery").discovery(link));
  }
  assert.equal(information("/order-data", {}), null);
});
test("public merchant details are optional, escaped, and scoped to relevant pages", () => {
  assert.ok(information("/contact", {}).includes("mailto:care@rangoutlet.com"));
  assert.match(information("/legal", {}), /Rang Outlet operates this storefront. Business mailing address: 25 Hillcrest Ave, Iselin, NJ 08830/);
  assert.match(information("/shipping", {}), /2 business days for handling.*3 to 5 business days for shipping/);
  assert.match(information("/returns", {}), /within 30 days. The buyer pays return shipping/);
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
