"use strict";
const $ = (s) => document.querySelector(s),
  content = $("#store-content");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const usd = (c) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    c / 100,
  );
const query = new URLSearchParams(location.search),
  page = location.pathname,
  buy =
    query.get("buy") === "1" ||
    (query.has("cancelled") && sessionStorage.getItem("rang-mode") === "buy");
let products, settings, lines;
async function json(url, opts) {
  const r = await fetch(url, opts);
  if (!(r.headers.get("content-type") || "").includes("application/json"))
    throw Error("The shop server is unavailable. Please try again later.");
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Request failed.");
  return data;
}
const post = (url, body) =>
  json(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
function title(text) {
  $("#page-title").textContent = text;
  document.title = text + " · RangOutlet";
}
function empty(message = "Your bag is empty.") {
  content.innerHTML = `<section class="status-panel"><h2>${esc(message)}</h2><p>Explore the collection to find your next piece.</p><a class="primary" href="/">Explore the collection →</a></section>`;
}
function getLines() {
  let list = Bag.read();
  if (page === "/checkout" && buy) {
    try {
      list = JSON.parse(sessionStorage.getItem("rang-buy") || "[]");
    } catch {
      list = [];
    }
  }
  return list.map((i) => {
    const p = products.get(i.id),
      v = p?.variants[i.variant];
    return {
      i,
      p,
      v,
      photo: p?.photos.find((photo) => photo.src === v?.image) || p?.photos[0],
      available: p?.status === "active" && v?.sku === i.sku && v?.price > 0,
      cents: Math.round((v?.price || 0) * 100),
    };
  });
}
function totals(state) {
  const subtotal = lines.reduce((n, l) => n + l.i.qty * l.cents, 0),
    tax = Math.round((subtotal * (settings.taxes[state] || 0)) / 10000);
  return {
    subtotal,
    shipping: settings.shipping,
    tax,
    total: subtotal + settings.shipping + tax,
  };
}
function sum(label, value) {
  return `<div class="sum-line"><span>${label}</span><strong>${value}</strong></div>`;
}
function amounts(t, state) {
  return (
    sum("Subtotal", usd(t.subtotal)) +
    sum("Standard shipping", t.shipping ? usd(t.shipping) : "Free") +
    sum("Sales tax", state ? usd(t.tax) : "At checkout") +
    `<div class="sum-line sum-total"><span>${state ? "Total" : "Estimated total"}</span><strong>${usd(t.total)}</strong></div>`
  );
}
function cart() {
  lines = getLines();
  if (!lines.length) {
    empty();
    return;
  }
  const valid = lines.every((l) => l.available);
  content.innerHTML = `<div class="shop-layout"><section aria-label="Cart items">${lines.map(({ i, p, v, photo, available, cents }, idx) => `<article class="shop-row">${photo ? `<img src="${esc(photo.local || photo.src)}" alt="">` : ""}<div class="info"><h3><a href="/?pick=${encodeURIComponent(i.id + ":" + i.variant)}#${esc(i.id)}">${esc(p?.title || "Unavailable product")}</a></h3><small>${esc(v?.options.filter(Boolean).join(" / "))}</small><p>${available ? usd(cents) + " each" : "No longer available"}</p><button class="remove" data-action="remove" data-index="${idx}">Remove</button></div><div class="stepper"><button aria-label="Decrease quantity" data-action="minus" data-index="${idx}" ${i.qty <= 1 ? "disabled" : ""}>−</button><span>${i.qty}</span><button aria-label="Increase quantity" data-action="plus" data-index="${idx}" ${i.qty >= 99 ? "disabled" : ""}>+</button></div><strong>${usd(cents * i.qty)}</strong></article>`).join("")}</section><aside class="order-box"><h2>Order summary</h2>${Bag.canCheckout(settings) ? amounts(totals(""), "") : sum("Items subtotal", usd(lines.reduce((n,l) => n + l.i.qty*l.cents,0)))}${!Bag.canCheckout(settings) ? "<p>Checkout currently unavailable.</p>" : valid ? '<a class="primary" href="/checkout">Continue to checkout →</a>' : "<p>Remove unavailable items to check out.</p>"}<p class="shop-hint">Prices in USD. Shipping within the United States.</p></aside></div>`;
  content.onclick = (e) => {
    const b = e.target.closest("[data-action]");
    if (!b) return;
    const list = Bag.read(),
      index = list.findIndex((i) =>
        Bag.same(i, lines[Number(b.dataset.index)].i),
      );
    if (index < 0) return cart();
    if (b.dataset.action === "remove") list.splice(index, 1);
    else
      list[index].qty = Math.max(
        1,
        Math.min(99, list[index].qty + (b.dataset.action === "plus" ? 1 : -1)),
      );
    Bag.write(list);
    cart();
  };
}
function field(label, name, auto, opts = "") {
  return `<label>${label}<input name="${name}" autocomplete="${auto}" ${opts}></label>`;
}
function checkout() {
  title("Checkout");
  lines = getLines();
  if (!lines.length || lines.some((l) => !l.available)) {
    empty(
      lines.length
        ? "An item is no longer available."
        : "No items to check out.",
    );
    return;
  }
  const enabled = Object.keys(settings.providers).filter(
    (k) => settings.providers[k],
  );
  content.innerHTML = `${query.has("cancelled") ? '<p class="shop-hint">You left the payment page. Your items are still here.</p>' : ""}<div class="shop-layout"><form id="checkout"><section class="form-box"><h2>Contact details</h2><div class="form-grid">${field("Full name", "name", "shipping name", 'required maxlength="100"')}${field("Email address", "email", "email", 'type="email" required maxlength="254"')}${field("Phone (optional)", "phone", "tel", 'type="tel" maxlength="30"')}</div><h2>Shipping address</h2><div class="form-grid">${field("Street address", "address", "shipping address-line1", 'required maxlength="200"')}${field("Apartment, suite (optional)", "apartment", "shipping address-line2", 'maxlength="100"')}${field("City", "city", "shipping address-level2", 'required maxlength="100"')}<label>State<select name="state" autocomplete="shipping address-level1" required><option value="">Select state</option>${settings.states.map((s) => `<option>${s}</option>`).join("")}</select></label>${field("ZIP code", "zip", "shipping postal-code", 'required pattern="[0-9]{5}(-[0-9]{4})?" maxlength="10"')}<label>Country<select name="country" autocomplete="shipping country"><option value="US">United States</option></select></label></div></section><section class="form-box"><h2>Payment</h2>${[["stripe", "Credit or debit card · Stripe"], ["paypal", "PayPal"], ...(settings.providers.demo ? [["demo", "Test order · No charge"]] : [])].map(([k, label]) => `<label class="pay-method"><input name="provider" type="radio" value="${k}" ${settings.providers[k] ? "required" : "disabled"} ${k === enabled[0] ? "checked" : ""}>${label}${settings.providers[k] ? "" : " (unavailable)"}</label>`).join("")}<p class="shop-hint" id="payment-note"></p><p class="policy-links">Before placing your order, review our <a href="/shipping" target="_blank" rel="noopener">shipping</a> and <a href="/returns" target="_blank" rel="noopener">returns</a> policies, <a href="/terms" target="_blank" rel="noopener">terms of service</a> and <a href="/privacy" target="_blank" rel="noopener">privacy policy</a>. These links open in a new tab.</p><button class="primary" type="submit" ${enabled.length ? "" : "disabled"} id="pay">Continue to payment →</button><p class="shop-error" id="error" role="alert"></p></section></form><aside class="order-box"><h2>Your order</h2>${lines.map((l) => sum(`${esc(l.p.title)} <small>${esc(l.v.options.filter(Boolean).join(" / "))} · Qty ${l.i.qty}</small>`, usd(l.cents * l.i.qty))).join("")}<div id="amounts"></div><small>All amounts in USD</small><a class="text-link" href="/cart">View shopping bag</a></aside></div>`;
  const form = $("#checkout");
  function review() {
    const provider = form.elements.provider.value;
    $("#amounts").innerHTML = amounts(
      totals(form.state.value),
      form.state.value,
    );
    $("#payment-note").textContent = !enabled.length
      ? "Payments are not configured. No orders or charges can be placed."
      : provider === "demo"
        ? "Preview only. Use fictional shipping details. This is not a paid order."
        : "You’ll be redirected to the payment provider. We never collect your card details.";
    $("#pay").textContent =
      provider === "demo"
        ? "Place test order"
        : provider === "paypal"
          ? "Continue to PayPal →"
          : "Continue to secure checkout →";
  }
  form.onchange = review;
  review();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if ($("#pay").disabled) return;
    $("#pay").disabled = true;
    $("#error").textContent = "";
    try {
      const { provider, ...customer } = Object.fromEntries(new FormData(form)),
        items = lines.map((l) => l.i),
        total = totals(customer.state).total;
      const payload = { provider, customer, items, total };
      // Reuse the same request key for network retries; do not persist shipping information in the browser.
      const bytes = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(JSON.stringify(payload)),
        ),
        fingerprint = Array.from(new Uint8Array(bytes)).join(".");
      let attempt = sessionStorage.getItem("rang-attempt");
      if (
        !attempt ||
        sessionStorage.getItem("rang-fingerprint") !== fingerprint
      ) {
        attempt = crypto.randomUUID();
        sessionStorage.setItem("rang-attempt", attempt);
        sessionStorage.setItem("rang-fingerprint", fingerprint);
      }
      const result = await post("/api/checkout", { ...payload, attempt });
      sessionStorage.setItem("rang-mode", buy ? "buy" : "cart");
      sessionStorage.setItem(
        "rang-order-" + result.id,
        JSON.stringify({ items, buy }),
      );
      sessionStorage.removeItem("rang-attempt");
      location.assign(result.url);
    } catch (err) {
      $("#error").textContent = err.message;
      $("#pay").disabled = false;
    }
  };
}
async function receipt() {
  title("Order status");
  const id = query.get("id");
  if (!id) throw Error("Missing order reference.");
  const o = await post("/api/order", { id });
  const done = ["paid", "test"].includes(o.status);
  if (done) {
    const key = "rang-order-" + id,
      pending = JSON.parse(sessionStorage.getItem(key) || "null");
    if (pending) {
      if (!pending.buy) {
        const list = Bag.read();
        for (const line of pending.items) {
          const i = list.find((x) => Bag.same(x, line));
          if (i) i.qty -= line.qty;
        }
        Bag.write(list.filter((i) => i.qty > 0));
      } else sessionStorage.removeItem("rang-buy");
      sessionStorage.removeItem(key);
      sessionStorage.removeItem("rang-attempt");
    }
  }
  title(
    o.status === "paid"
      ? "Thank you for your order"
      : o.status === "test"
        ? "Test order complete"
        : "Payment not confirmed",
  );
  content.innerHTML = `<section class="status-panel"><div class="eyebrow">ORDER ${esc(o.id.slice(0, 8).toUpperCase())}</div><p>${o.status === "paid" ? "Payment received. Your order has been recorded for fulfillment." : o.status === "test" ? "Preview only. No payment was taken and nothing will ship." : "We have not confirmed payment. Check the status below before starting another order."}</p>${o.items.map((i) => sum(`${esc(i.name)} · ${esc(i.options)} × ${i.qty}`, usd(i.qty * i.cents))).join("")}${amounts(o, true)}${done ? '<a class="primary" href="/">Continue shopping</a>' : '<button class="secondary retry">Check payment status</button>'}</section>`;
}
function error(err) {
  content.innerHTML = `<section class="status-panel"><h2>Something needs attention</h2><p>${esc(err.message)}</p><button class="secondary retry">Try again</button></section>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest(".retry")) location.reload();
});
(async () => {
  if (page === "/receipt") return receipt();
  // The bag is local. Render it before contacting the payment service: a slow,
  // disabled or failed gateway must not hide items or prevent quantity changes.
  const data = await json("/assets/catalog.json");
  products = new Map(data.map((p) => [p.id, p]));
  if (page !== "/checkout") {
    cart();
    window.addEventListener("storage", cart);
    try { settings = await json("/api/shop"); } catch { return; }
    cart();
    return;
  }
  settings = await json("/api/shop");
  if (!Bag.canCheckout(settings)) throw Error("Checkout is currently unavailable. No payment was taken.");
  checkout();
})().catch(error);
