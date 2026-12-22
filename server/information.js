"use strict";
// Only the public settings referenced below are rendered. Never expose the environment object.
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const groups = {
  RangOutlet: [
    ["/about", "About us"],
    ["/contact", "Contact us"],
  ],
  "Customer care": [
    ["/shipping", "Shipping & delivery"],
    ["/returns", "Returns & refunds"],
    ["/faq", "Shopping FAQ"],
  ],
  "Legal & privacy": [
    ["/terms", "Terms of service"],
    ["/privacy", "Privacy policy"],
    ["/cookies", "Cookies & site storage"],
    ["/accessibility", "Accessibility"],
    ["/legal", "Legal notice"],
  ],
};
const brand =
  '<a class="brand" href="/" aria-label="RangOutlet home"><img src="/assets/mark.svg" alt=""><span class="brand-rang">Rang</span><span>Outlet</span></a>';
const discoverLinks = '<a href="/brands">Brands</a><a href="/quiz">Style quiz</a><a href="/guides">Shopping guides</a>';
function links(group, current) {
  return groups[group]
    .map(
      ([url, title]) =>
        `<a href="${url}"${url === current ? ' aria-current="page"' : ""}>${escape(title)}</a>`,
    )
    .join("");
}
// A fixed year keeps published documents, and so the pinned route-seed
// fingerprint, identical on every build. Change it only with a reviewed re-stage.
const COPYRIGHT_YEAR = 2026;
function footer() {
  return `<footer class="site-foot"><div class="foot-grid wrap"><div>${brand}<p>Indian clothing, textiles & adornments.</p><nav aria-label="Discover">${discoverLinks}</nav></div>${Object.keys(
    groups,
  )
    .map(
      (g) =>
        `<nav aria-label="${escape(g)} footer links"><h2>${escape(g)}</h2>${links(g)}</nav>`,
    )
    .join(
      "",
    )}</div><div class="foot-end wrap">© ${COPYRIGHT_YEAR} RangOutlet <a href="#page-start">Back to top ↑</a></div></footer>`;
}
function policyPages(env) {
  const supportEmail = env.STORE_SUPPORT_EMAIL?.trim() || "care@rangoutlet.com";
  const email = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(
    supportEmail,
  )
    ? supportEmail
    : "";
  const contact = '<a href="/contact">contact RangOutlet</a>';
  const section = (title, text) =>
    `<section><h2>${title}</h2><p>${text}</p></section>`;
  const business = escape(env.STORE_LEGAL_NAME?.trim() || "Rang Outlet");
  const address = escape(env.STORE_BUSINESS_ADDRESS?.trim() || "25 Hillcrest Ave, Iselin, NJ 08830");
  const faq = (q, a) => `<details><summary>${q}</summary><p>${a}</p></details>`;
  return {
    "/about": [
      "The house of RangOutlet",
      "Indian clothing, textiles and adornments, brought together in one collection.",
      section(
        "A wardrobe in colour",
        "A silk saree, a printed kurti, an embroidered dupatta: each brings a different texture and silhouette to a wardrobe. RangOutlet brings these pieces together with jewelry and bags so you can explore the whole look, from fabric to finishing detail.",
      ) +
        section(
          "Look a little closer",
          "Open a piece to browse its gallery, read the material and sizing notes, and see the options listed for that particular product. Use the heart to keep a shortlist as you move through the collection.",
        ) +
        '<a class="primary" href="/#catalog">Explore the collection →</a>',
    ],
    "/shipping": [
      "Shipping & delivery",
      "Where we ship, how charges are calculated and what to check before paying.",
      section(
        "Delivery area",
        "Checkout accepts addresses in the 50 United States and the District of Columbia. International destinations and US territories are not currently available.",
      ) +
        section(
          "Shipping charges",
          "Standard shipping is a flat charge per order. You can see the shipping amount in your cart. Enter your state at checkout to review the applicable tax and final USD total before payment.",
        ) +
        section(
          "Dispatch and delivery",
          escape(env.STORE_DELIVERY_POLICY?.trim()) ||
            "Allow 2 business days for handling, followed by an estimated 3 to 5 business days for shipping.",
        ) +
        section(
          "Address changes and delivery problems",
          "Check the street, apartment number and ZIP code before paying. If an address is incorrect, a parcel is missing, or an item arrives damaged, " +
            contact +
            " with the order reference. A change may not be possible once shipping has begun.",
        ),
    ],
    "/returns": [
      "Returns & refunds",
      "What to do if an item is not right for you.",
      section(
        "Before sending anything back",
        escape(env.STORE_RETURN_POLICY?.trim()) ||
          "Returns are accepted within 30 days. The buyer pays return shipping.",
      ) +
        section(
          "Request a return or exchange",
          "To request help, " +
            contact +
            " with the order reference, item name or SKU, and the reason for your request. For an incorrect or damaged item, retain the packaging and a photo of the issue. Do not send a parcel to an unconfirmed address.",
        ) +
        section(
          "Cancellations and refunds",
          "If you want to cancel after payment, ask about the order before dispatch. Leaving the payment screen is not a cancellation of an already paid order. Refunds are not issued automatically by this site; ask for confirmation of the approved amount and payment method. Posting times depend on the payment provider.",
        ) +
        section(
          "Your rights",
          "Nothing on this page limits legal rights that apply to defective, misdescribed or undelivered goods.",
        ),
    ],
    "/contact": [
      "Contact us",
      "Questions about a piece, an order or your information?",
      section(
        "Customer care",
        email
          ? `Email <a href="mailto:${escape(email)}">${escape(email)}</a> for product, order, accessibility or privacy enquiries.`
          : "A public support email has not yet been added to this storefront. Please check back before placing an order that requires assistance.",
      ) +
        section("Business mailing address", `${business}<br>${address}<br>Please contact us before sending a return.`) +
        section(
          "Help us identify the piece",
          "For product questions, include the product title, SKU and selected size or colour. For an existing order, include your order reference and the email used at checkout. Do not send card numbers, passwords or payment account credentials.",
        ) +
        section(
          "Quick answers",
          'Read about <a href="/shipping">shipping</a>, <a href="/returns">returns</a> or <a href="/faq">shopping and payment</a>.',
        ),
    ],
    "/faq": [
      "Shopping FAQ",
      "A short guide to shopping the collection.",
      faq(
        "How do I choose a size or colour?",
        "Open the product details and select an available variant. Check the description for measurements, fabric and what is included. Archived products can be viewed but not purchased.",
      ) +
        faq(
          "What is the difference between Buy now and Add to cart?",
          "Buy now checks out just the selected variant. Add to cart keeps pieces together so you can change quantities before checking out.",
        ) +
        faq(
          "Which payment methods can I use?",
          "Checkout shows which methods are enabled. Card checkout is hosted by Stripe; PayPal approval takes place on PayPal. A test order takes no money and will not ship.",
        ) +
        faq(
          "How do I know payment succeeded?",
          "Look for a paid order confirmation and keep the reference private. If the status is pending, check it again and check your provider account before placing another order.",
        ) +
        faq(
          "Can I return an order?",
          'See <a href="/returns">Returns & refunds</a> before shipping anything back.',
        ),
    ],
    "/terms": [
      "Terms of service",
      "Terms for browsing the catalogue and ordering from the shop.",
      section(
        "Shopping with RangOutlet",
        "Review the product description, variant, quantity, total and delivery address before submitting an order. Provide accurate contact information and use a payment method you are authorised to use. A saved piece or cart entry does not reserve stock.",
      ) +
        section(
          "Prices and payments",
          "Prices are in US dollars. Review shipping and tax at checkout. Payments are handled by the provider you select; their terms also apply to their payment services. A pending status or a test order is not confirmation of a paid purchase.",
        ) +
        section(
          "Fulfillment and returns",
          'Read our <a href="/shipping">shipping information</a> and <a href="/returns">returns policy</a> before placing an order. If an item or its details appear incorrect, ' +
            contact +
            " before paying.",
        ) +
        section(
          "Using the site",
          'Do not interfere with the operation of the shop, submit fraudulent orders or use another person’s payment information without permission. See the <a href="/legal">legal notice</a> for information about site content.',
        ) +
        section(
          "Consumer protections",
          "These terms do not exclude rights or remedies that cannot legally be excluded. For questions about an order or these terms, " +
            contact +
            ".",
        ),
    ],
    "/privacy": [
      "Privacy policy",
      "What information the shop uses when you browse, pay or request help.",
      section(
        "Information used for orders",
        "Checkout collects your name, email, shipping address and optional telephone number. The server records the items, selected variants, quantities, amounts, order reference, payment provider, payment status and provider references. An order record may exist even if you leave before completing payment.",
      ) +
        section(
          "Why this information is used",
          "These details are used to calculate the total, request and verify payment, identify your order, arrange delivery and respond to order enquiries. Order information may also be needed for accounting, disputes and applicable legal obligations.",
        ) +
        section(
          "Providers and external requests",
          'Relevant order and shipping details are shared with your selected payment provider. Enter payment credentials on the provider’s page; this store does not collect or store full card numbers. See <a href="https://stripe.com/privacy">Stripe’s privacy policy</a> or <a href="https://www.paypal.com/us/legalhub/privacy-full">PayPal’s privacy statement</a>. Product photos can load from Shopify’s CDN, which receives the network request, including your IP address.',
        ) +
        section(
          "Storage and retention",
          "The storefront stores order records on its server and shopping preferences in your browser. Clearing browser data does not delete order records. " +
            (escape(env.STORE_RETENTION_POLICY) ||
              "Contact us for information about how long a particular order record is retained."),
        ) +
        section(
          "Your choices and requests",
          "Depending on the laws that apply, you may have rights to access, correct or request deletion of your information. To make a request, " +
            contact +
            '. Identity verification may be needed; some records may need to be retained by law. Read <a href="/cookies">Cookies & site storage</a> for browser controls.',
        ),
    ],
    "/cookies": [
      "Cookies & site storage",
      "How the shopping bag, saved pieces and checkout remember your choices.",
      section(
        "On this storefront",
        "The shopping bag and saved pieces use local storage on your device. Session storage keeps the buy-now selection, checkout attempt identifiers and cart references used to reconcile a completed checkout. This information is not a customer account.",
      ) +
        section(
          "Payment provider sites",
          "When you leave the shop for Stripe or PayPal, those services may use their own cookies or storage for authentication, fraud prevention and payment processing. Their privacy policies explain their practices.",
        ) +
        section(
          "Your controls",
          "Use your browser’s site settings to inspect, block or clear stored data for this site. Clearing it removes saved pieces and the cart on that device. Blocking storage can prevent checkout from working. These controls do not cancel a paid order or erase its server record.",
        ),
    ],
    "/accessibility": [
      "Accessibility",
      "Help with navigating the shop and reporting a barrier.",
      section(
        "Navigating the collection",
        "Use Tab to move between links, buttons and form fields. Open product details with Enter and close the product dialog with Escape. Use your browser’s zoom controls to enlarge text and images.",
      ) +
        section(
          "Let us know about a barrier",
          "If you cannot use a feature, " +
            contact +
            " with the page or product name, the step that did not work, and the browser or assistive technology you used. Do not include payment details. Payment screens hosted by Stripe or PayPal have their own accessibility support.",
        ),
    ],
    "/legal": [
      "Legal notice",
      "Store identity, site content and related policies.",
      section(
        "Store information",
        `${business} operates this storefront. Business mailing address: ${address}. For enquiries, ${contact}. A business mailing address is not a return authorisation.`,
      ) +
        section(
          "Content and trademarks",
          "Product descriptions, photographs and marks may belong to RangOutlet or their respective owners. Their appearance in the catalogue does not grant a licence for commercial reuse. For a rights concern, identify the page, the material and how to reach you.",
        ) +
        section(
          "Related policies",
          'See <a href="/terms">Terms of service</a> for purchases and <a href="/privacy">Privacy policy</a> for use of personal information.',
        ),
    ],
  };
}
function information(path, env = process.env) {
  const pages = policyPages(env);
  if (!Object.hasOwn(pages, path)) return null;
  const [title, intro, content] = pages[path],
    group = Object.keys(groups).find((g) =>
      groups[g].some(([url]) => url === path),
    );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · RangOutlet</title><meta name="description" content="${escape(intro)}"><link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png"><link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/info.css"><script defer src="/assets/bag.js"></script></head><body id="page-start"><header><div class="head wrap">${brand}<nav aria-label="Store navigation"><a href="/">Shop the collection</a></nav><a href="/cart">Shopping bag (<b id="bag-count">0</b>)</a></div></header><main class="wrap info-main"><nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> / ${escape(group)}</nav><div class="info-hero ${path === "/about" ? "story" : ""}"><div class="eyebrow">${escape(group.toUpperCase())}</div><h1>${escape(title)}</h1><p>${escape(intro)}</p></div><div class="info-layout"><nav class="info-nav" aria-label="${escape(group)} pages"><h2>${escape(group)}</h2>${links(group, path)}</nav><article>${content}</article></div></main>${footer()}</body></html>`;
}
module.exports = { information, footer, groups, escape, brand, discoverLinks };
