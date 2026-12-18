"use strict";
const Stripe = require("stripe");
const { fail } = require("./order-pricing");
const dollars = (cents) => (cents / 100).toFixed(2);
function payments(env, cfg, store, request = fetch, stripeClient) {
  const stripe =
    stripeClient ||
    (cfg.providers.stripe
      ? new Stripe(env.STRIPE_SECRET_KEY, {
          maxNetworkRetries: 2,
          timeout: 15000,
        })
      : null);
  const host =
    env.PAYPAL_MODE === "live"
      ? "https://api-m.paypal.com"
      : "https://api-m.sandbox.paypal.com";
  let token,
    expires = 0;
  async function paypal(path, opts = {}) {
    if (!token || Date.now() >= expires) {
      const r = await request(host + "/v1/oauth2/token", {
        method: "POST",
        headers: {
          Authorization:
            "Basic " +
            btoa(env.PAYPAL_CLIENT_ID + ":" + env.PAYPAL_CLIENT_SECRET),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) fail("PayPal is unavailable. Please try again later.", 502);
      const data = await r.json();
      token = data.access_token;
      expires = Date.now() + (data.expires_in - 60) * 1000;
    }
    const r = await request(host + path, {
      ...opts,
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...opts.headers,
      },
    });
    if (!r.ok) {
      if (r.status === 401) expires = 0;
      fail(
        "PayPal could not complete this request. Check your payment status before trying again.",
        502,
      );
    }
    return r.json();
  }
  async function start(row) {
    const receipt = "/receipt?id=" + row.id;
    if (row.status !== "pending") return receipt;
    if (row.redirect) return row.redirect;
    if (row.created && Date.now() - Date.parse(row.created.replace(' ', 'T') + 'Z') > 5 * 3600000)
      fail('Checkout attempt expired. Start a new checkout.', 409);
    if (row.provider === "demo") {
      await store.demo(row.id);
      return receipt;
    }
    const o = JSON.parse(row.data),
      c = o.customer,
      success = cfg.origin + receipt,
      cancel = cfg.origin + "/checkout?cancelled=1";
    if (row.provider === "stripe") {
      const line = (name, amount, quantity) => ({
        price_data: {
          currency: "usd",
          product_data: { name: name.slice(0, 127) },
          unit_amount: amount,
        },
        quantity,
      });
      const lines = o.items.map((i) =>
        line([i.name, i.options].filter(Boolean).join(" · "), i.cents, i.qty),
      );
      if (o.shipping) lines.push(line("Standard shipping", o.shipping, 1));
      if (o.tax) lines.push(line("Sales tax", o.tax, 1));
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          customer_email: c.email,
          line_items: lines,
          client_reference_id: row.id,
          metadata: { order: row.id },
          payment_intent_data: {
            metadata: { order: row.id },
            receipt_email: c.email,
            description: "Rang Outlet order " + row.id.slice(0, 8).toUpperCase(),
            shipping: {
              name: c.name,
              phone: c.phone || undefined,
              address: {
                line1: c.address,
                line2: c.apartment,
                city: c.city,
                state: c.state,
                postal_code: c.zip,
                country: c.country,
              },
            },
          },
          success_url: success,
          cancel_url: cancel,
        },
        { idempotencyKey: row.id },
      );
      await store.attach(row.id, session.id, session.url);
      return session.url;
    }
    if (cfg.paypalMode === "sdk") return null;
    const result = await paypal("/v2/checkout/orders", {
      method: "POST",
      headers: { "PayPal-Request-Id": row.id },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: row.id,
            custom_id: row.id,
            amount: {
              currency_code: "USD",
              value: dollars(o.total),
              breakdown: {
                item_total: {
                  currency_code: "USD",
                  value: dollars(o.subtotal),
                },
                shipping: { currency_code: "USD", value: dollars(o.shipping) },
                tax_total: { currency_code: "USD", value: dollars(o.tax) },
              },
            },
            description: "RangOutlet order " + row.id.slice(0, 8),
            // Rounded order-level tax cannot always be represented as per-unit taxes.
            // Send the order breakdown without individual items in that case.
            items: o.tax
              ? undefined
              : o.items.map((i) => ({
                  name: [i.name, i.options]
                    .filter(Boolean)
                    .join(" · ")
                    .slice(0, 127),
                  quantity: String(i.qty),
                  unit_amount: {
                    currency_code: "USD",
                    value: dollars(i.cents),
                  },
                  sku: i.sku,
                })),
            shipping: {
              name: { full_name: c.name },
              address: {
                address_line_1: c.address,
                address_line_2: c.apartment || undefined,
                admin_area_2: c.city,
                admin_area_1: c.state,
                postal_code: c.zip,
                country_code: c.country,
              },
            },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              shipping_preference: "SET_PROVIDED_ADDRESS",
              user_action: "PAY_NOW",
              return_url: success,
              cancel_url: cancel,
            },
          },
        },
      }),
    });
    const url = result.links?.find((l) =>
      ["approve", "payer-action"].includes(l.rel),
    )?.href;
    if (!result.id || !url)
      fail("PayPal did not provide an approval link.", 502);
    await store.attach(row.id, result.id, url);
    return url;
  }
  async function stripePaid(row, s) {
    if (
      !row ||
      row.provider !== "stripe" ||
      s.id !== row.remote ||
      s.client_reference_id !== row.id ||
      s.metadata?.order !== row.id ||
      s.currency !== "usd" ||
      s.amount_total !== JSON.parse(row.data).total
    )
      fail("Payment does not match the order.", 409);
    if (s.payment_status === "paid" && s.status === "complete")
      await store.paid(row.id, s.payment_intent, s.livemode === true);
  }
  async function confirm(row) {
    if (row.status !== "pending" || !row.remote) return;
    if (row.provider === "stripe") {
      await stripePaid(row, await stripe.checkout.sessions.retrieve(row.remote));
      return;
    }
    if (row.provider !== "paypal") return;
    const path = "/v2/checkout/orders/" + encodeURIComponent(row.remote),
      o = JSON.parse(row.data);
    let remote = await paypal(path);
    function matches(r) {
      const u = r.purchase_units?.[0];
      return (
        r.id === row.remote &&
        r.purchase_units?.length === 1 &&
        u.reference_id === row.id &&
        u.amount?.currency_code === "USD" &&
        u.amount.value === dollars(o.total)
      );
    }
    if (!matches(remote)) fail("Payment does not match the order.", 409);
    if (remote.status === "APPROVED") {
      await paypal(path + "/capture", {
        method: "POST",
        headers: { "PayPal-Request-Id": "capture-" + row.id },
        body: "{}",
      });
      remote = await paypal(path);
    }
    const capture = remote.purchase_units?.[0]?.payments?.captures?.find(
      (c) =>
        c.status === "COMPLETED" &&
        c.amount.currency_code === "USD" &&
        c.amount.value === dollars(o.total),
    );
    if (matches(remote) && remote.status === "COMPLETED" && capture)
      await store.paid(row.id, capture.id, env.PAYPAL_MODE === "live");
  }
  // SDK mode: the buyer approved and captured in the PayPal buttons. Without the
  // REST secret the capture cannot be re-read, so it is recorded as paid but
  // flagged unverified for reconciliation in the PayPal dashboard.
  async function paypalSdkComplete(row, info) {
    if (!row || row.provider !== "paypal" || cfg.paypalMode !== "sdk")
      fail("Not a PayPal checkout.", 409);
    const id = /^[A-Za-z0-9-]{8,40}$/;
    if (!id.test(info.paypalOrderId || "") || !id.test(info.captureId || ""))
      fail("Invalid PayPal reference.");
    const o = JSON.parse(row.data);
    if (info.status !== "COMPLETED" || info.amount !== dollars(o.total) || info.currency !== "USD")
      fail("Payment does not match the order.", 409);
    if (row.status !== "pending") return;
    if (store.sdkPaid) await store.sdkPaid(row.id, info.paypalOrderId, info.captureId, env.PAYPAL_MODE === "live");
  }
  async function webhook(body, signature) {
    if (!stripe) fail("Stripe not configured.", 503);
    let event;
    try {
      event = await stripe.webhooks.constructEventAsync(
        body,
        signature,
        env.STRIPE_WEBHOOK_SECRET,
      );
    } catch {
      fail("Invalid webhook signature.");
    }
    if (event.type === "checkout.session.completed") {
      const s = event.data.object,
        row = await store.read(s.metadata?.order || "");
      if (row) await stripePaid(row, s);
    }
  }
  // Approval may arrive even if the shopper closes the provider tab before returning.
  async function paypalWebhook(body, headers) {
    if (!cfg.providers.paypal || !env.PAYPAL_WEBHOOK_ID)
      fail("PayPal webhook is not configured.", 503);
    let event;
    try {
      event = JSON.parse(body);
    } catch {
      fail("Invalid webhook.");
    }
    const verification = await paypal(
      "/v1/notifications/verify-webhook-signature",
      {
        method: "POST",
        body: JSON.stringify({
          auth_algo: headers["paypal-auth-algo"],
          cert_url: headers["paypal-cert-url"],
          transmission_id: headers["paypal-transmission-id"],
          transmission_sig: headers["paypal-transmission-sig"],
          transmission_time: headers["paypal-transmission-time"],
          webhook_id: env.PAYPAL_WEBHOOK_ID,
          webhook_event: event,
        }),
      },
    );
    if (verification.verification_status !== "SUCCESS")
      fail("Invalid webhook signature.");
    let remote;
    if (event.event_type === "CHECKOUT.ORDER.APPROVED")
      remote = event.resource?.id;
    if (event.event_type === "PAYMENT.CAPTURE.COMPLETED")
      remote = event.resource?.supplementary_data?.related_ids?.order_id;
    if (remote) {
      const row = await store.findRemote('paypal',remote);
      if (row) await confirm(row);
    }
  }
  return { start, confirm, webhook, paypalWebhook, paypalSdkComplete };
}
module.exports = { payments };
