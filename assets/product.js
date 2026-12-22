"use strict";
// Product page: photo gallery, option choice and the same bag / buy-now flow as
// the catalogue quick view. The page stays readable without this script.
(() => {
  const photo = document.querySelector("#pdImage");
  const thumbs = [...document.querySelectorAll(".product-thumbs a")];
  const fallback = (img) => {
    if (img.dataset.original && img.src !== img.dataset.original) img.src = img.dataset.original;
  };
  document.addEventListener("error", (e) => {
    if (e.target instanceof HTMLImageElement) fallback(e.target);
  }, true);
  // Catch images that failed before this deferred script ran.
  for (const img of document.querySelectorAll("img[data-original]"))
    if (img.complete && !img.naturalWidth) fallback(img);

  function show(i) {
    const thumb = thumbs[i];
    if (!thumb) return;
    photo.dataset.original = thumb.dataset.original;
    photo.src = thumb.getAttribute("href");
    photo.alt = thumb.querySelector("img").alt;
    thumbs.forEach((a) => a.removeAttribute("aria-current"));
    thumb.setAttribute("aria-current", "true");
  }
  document.querySelector(".product-thumbs")?.addEventListener("click", (e) => {
    const thumb = e.target.closest("[data-photo]");
    if (!thumb || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    show(Number(thumb.dataset.photo));
  });

  // Shows the video tile only when one has been published for this piece.
  window.initProductVideo?.({ id: document.querySelector("[data-catalog-id]").dataset.catalogId });

  const data = JSON.parse(document.querySelector("#product-data")?.textContent || "null");
  if (!data) return; // Archived pieces have no purchase controls.
  const select = document.querySelector("#product-variant");
  const add = document.querySelector("[data-add]");
  const buy = document.querySelector("[data-buy]");
  const note = document.querySelector("[data-checkout-note]");
  const notice = document.querySelector(".purchase + .bag-notice");
  const chosen = () => (select ? (select.value === "" ? -1 : Number(select.value)) : 0);

  function update() {
    const v = data.variants[chosen()];
    if (!v) return;
    document.querySelector("#product-price").textContent = v.price;
    if (v.photo >= 0) show(v.photo);
  }
  // A link from the style finder or the bag can preselect an option (?pick=p12:1).
  const [id, index] = (new URLSearchParams(location.search).get("pick") || "").split(":");
  if (select && id === data.id && data.variants[index]) {
    select.value = index;
    update();
  }
  select?.addEventListener("change", () => {
    notice.textContent = "";
    update();
  });

  function item() {
    const i = chosen();
    if (i < 0) {
      notice.textContent = "Choose an option first.";
      select.focus();
      return null;
    }
    return { id: data.id, variant: i, sku: data.variants[i].sku, qty: 1 };
  }
  add.disabled = false;
  add.addEventListener("click", () => {
    const line = item();
    if (!line) return;
    try {
      Bag.add(line);
      notice.innerHTML = 'Added to your cart. <a href="/cart">View cart →</a>';
    } catch (err) {
      notice.textContent = err.message;
    }
  });
  buy.addEventListener("click", () => {
    const line = item();
    if (!line) return;
    sessionStorage.setItem("rang-buy", JSON.stringify([line]));
    location.assign("/checkout?buy=1");
  });
  fetch("/api/shop", { cache: "no-store", redirect: "error" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((settings) => {
      const open = Bag.canCheckout(settings);
      buy.hidden = !open;
      note.hidden = open;
    });
})();
