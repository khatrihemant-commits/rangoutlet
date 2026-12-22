"use strict";
const $ = (s) => document.querySelector(s);
const drawings = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  heart:
    '<path d="M20.8 4.9a5.4 5.4 0 0 0-7.6 0L12 6.1l-1.2-1.2a5.4 5.4 0 1 0-7.6 7.6L12 21l8.8-8.5a5.4 5.4 0 0 0 0-7.6Z"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  sort: '<path d="M3 6h17M3 12h12M3 18h7"/>',
  sliders:
    '<path d="M3 7h9m4 0h5M3 17h3m4 0h11"/><circle cx="14" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  saree: '<path d="M8 3h8l-1 7 4 11H5l4-11Zm0 11 7-7M8 17l8-7m-6 11 2-6"/>',
  suit: '<path d="m8 3 4 2 4-2 5 6-3 2-2-3 1 9H7l1-9-2 3-3-2Zm1 14-1 4h3l1-4 1 4h3l-1-4"/>',
  kurti: '<path d="m8 3 4 2 4-2 5 6-3 2-2-3 2 13H6L8 8l-2 3-3-2Zm4 3v5"/>',
  wrap: '<path d="m6 3 11 1-4 12-4-1-2 6-4-1 4-13Zm11 1 3 14-4 1-2-8M4 18l4 1m8-3 4-1"/>',
  jewel: '<path d="M5 3h14l3 6-10 12L2 9Zm-3 6h20M8 9l4 12 4-12-4-6Z"/>',
  bag: '<rect x="4" y="8" width="16" height="13" rx="3"/><path d="M8 9V7a4 4 0 0 1 8 0v2"/>',
  men: '<path d="m8 3 4 2 4-2 6 5-4 4-2-2v11H8V10l-2 2-4-4Z"/>',
};
const icon = (k) =>
  `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${drawings[k]}</svg>`;
document
  .querySelectorAll("[data-icon]")
  .forEach((e) => (e.innerHTML = icon(e.dataset.icon)));
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const cats = {
  "All pieces": "grid",
  Sarees: "saree",
  "Salwar suits": "suit",
  Kurtis: "kurti",
  Dupattas: "wrap",
  Jewelry: "jewel",
  Bags: "bag",
  Men: "men",
};
const group = (t) =>
  t.includes("Sarees")
    ? "Sarees"
    : t.includes("Salwar")
      ? "Salwar suits"
      : t.includes("Kurtis")
        ? "Kurtis"
        : t.includes("Dupattas")
          ? "Dupattas"
          : ["Earrings", "Necklaces"].includes(t)
            ? "Jewelry"
            : ["Handbags", "Sling Bags", "Clutch"].includes(t)
              ? "Bags"
              : t;
// Keep occasional categories in the export browseable too.
cats["Lehengas"] = "saree";
const editSkus = [
  "100000042517",
  "100000061668",
  "100000055740",
  "100000052895",
  "100000030967",
  "100000042549",
  "100000056603",
  "100000061637",
  "100000043797",
  "100000042155",
  "100000058126",
  "100000042454",
];
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
});
let previews = {},
  productPaths = {},
  products = [],
  mode = "all",
  category = "All pieces",
  limit = 16,
  currentPhoto = 0,
  currentVariant = 0,
  saved = new Set(),
  activeProduct = null;
try {
  saved = new Set(JSON.parse(localStorage.getItem("rang-saved") || "[]"));
} catch {}
function save(id) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  try {
    localStorage.setItem("rang-saved", JSON.stringify([...saved]));
  } catch {}
  render();
}
function image(photo, classes = "", lazy = true) {
  if (!photo) return '<span class="unavailable">No product photo</span>';
  const local =
    (classes === "cover" && previews[photo.src]) ||
    photo.local?.split("/").map(encodeURIComponent).join("/");
  return `<img class="${classes}" ${lazy ? 'loading="lazy"' : ""} decoding="async" src="${esc(local || photo.src)}" data-original="${esc(photo.src)}" alt="${esc(photo.alt)}">`;
}
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.original) return;
    if (img.src !== img.dataset.original) {
      img.src = img.dataset.original;
    } else {
      const msg = document.createElement("span");
      msg.className = "unavailable " + img.className;
      msg.textContent = "Photo unavailable";
      img.replaceWith(msg);
    }
  },
  true,
);
const scrollCatalog = () =>
  $("#catalog").scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
function choose(nextMode = "all", cat = "All pieces") {
  mode = nextMode;
  category = cat;
  limit = 16;
  $("#type").value = "";
  $("#status").value = "";
  $("#query").value = "";
  $("#menu").hidden = true;
  $("#collections").setAttribute("aria-expanded", "false");
  render();
  scrollCatalog();
}
function card(p) {
  const isSaved = saved.has(p.id),
    // The product page is the canonical address; a plain click keeps the quick view.
    link = productPaths[p.id] ? `href="${esc(productPaths[p.id])}" data-open="${p.id}"` : `href="#${p.id}"`;
  return `<article class="card"><a class="card-photo" ${link} aria-label="View ${esc(p.title)}">${image(p.photos[0], "cover")}</a><button class="heart ${isSaved ? "saved" : ""}" data-save="${p.id}" aria-pressed="${isSaved}" aria-label="${isSaved ? "Unsave" : "Save"} ${esc(p.title)}">${icon("heart")}</button><div class="card-meta"><span class="product-type">${esc(p.type)}</span>${p.status === "archived" ? '<span class="archived">Archive</span>' : ""}</div><h3><a ${link}>${esc(p.title)}</a></h3><span class="price">${p.range ? "From " : ""}${money.format(p.min)}</span></article>`;
}
function render() {
  $("#saved-count").textContent = saved.size;
  $("#saved-open").setAttribute("aria-pressed", String(mode === "saved"));
  $("#heading").textContent =
    mode === "saved"
      ? "Your saved pieces"
      : mode === "edit"
        ? "The Heritage Edit"
        : "Shop the collection";
  $(".nav-shop").classList.toggle("selected", mode === "all");
  $("#edit-nav").classList.toggle("selected", mode === "edit");
  $("#tabs").innerHTML = Object.entries(cats)
    .map(
      ([c, k]) =>
        `<button class="chip ${category === c ? "active" : ""}" data-cat="${c}" aria-pressed="${category === c}">${icon(k)} ${c}</button>`,
    )
    .join("");
  const q = $("#query").value.trim().toLowerCase();
  let list = products.filter(
    (p) =>
      (mode !== "saved" || saved.has(p.id)) &&
      (mode !== "edit" || p.rank < editSkus.length) &&
      (category === "All pieces" || p.category === category) &&
      (!$("#type").value || p.type === $("#type").value) &&
      (!$("#status").value || p.status === $("#status").value) &&
      (!q || p.search.includes(q)),
  );
  const order = $("#sort").value;
  if (order === "low") list.sort((a, b) => a.min - b.min);
  if (order === "high") list.sort((a, b) => b.min - a.min);
  if (order === "name") list.sort((a, b) => a.title.localeCompare(b.title));
  $(".sort").dataset.label = $("#sort").selectedOptions[0].textContent;
  $("#summary").textContent =
    `${list.length} ${list.length === 1 ? "piece" : "pieces"}`;
  $("#grid").innerHTML =
    list.slice(0, limit).map(card).join("") ||
    `<div class="empty"><h3>${mode === "saved" && !saved.size ? "No saved pieces yet" : "No matching pieces"}</h3><p>${mode === "saved" && !saved.size ? "Tap the heart on a piece to keep it here." : "Try another category or search term."}</p><button data-browse>Browse all pieces</button></div>`;
  $("#more").hidden = list.length <= limit;
}
function photoDownload(photo, total) {
  if (!photo?.local) return "";
  const url = photo.local.split("/").map(encodeURIComponent).join("/");
  return `<a href="${esc(url)}" download="${esc(photo.downloadName)}">Download image ${photo.position} of ${total} ↓</a>`;
}
let checkoutAvailable = false;
function drawDetail() {
  const p = activeProduct,
    v = p.variants[currentVariant],
    pic = p.photos[currentPhoto];
  $("#detail-body").innerHTML =
    `<div class="gallery"><div class="zoom-frame">${image(pic, "large", false)}</div><button type="button" class="zoom-open">View larger image</button><div class="thumbs" aria-label="Product photos">${p.photos.map((x, i) => `<button data-photo="${i}" class="${i === currentPhoto ? "active" : ""}" aria-label="Photo ${i + 1} of ${p.photos.length}" aria-pressed="${i === currentPhoto}">${image(x)}</button>`).join("")}</div><div class="photo-download">${photoDownload(pic, p.photos.length)}</div></div><div class="detail-copy"><div class="product-type">${esc(p.type)}</div><h2 id="product-title">${esc(p.title)}</h2><div class="spec">${esc(p.vendor)}${p.status === "archived" ? " · Archived product" : ""}</div><div class="price">${money.format(v.price)}</div>${p.variants.length > 1 ? `<label><b>Variant</b><br><select class="variant">${p.variants.map((o, i) => `<option value="${i}" ${i === currentVariant ? "selected" : ""}>${esc(o.options.filter(Boolean).join(" / ") || o.sku)}</option>`).join("")}</select></label>` : ""}${p.status === "active" ? `<div class="purchase"><button data-add class="primary">Add to cart</button>${checkoutAvailable ? '<button data-buy class="secondary">Buy now</button>' : '<span>Checkout currently unavailable</span>'}</div><div class="bag-notice" role="status"></div>` : '<p class="archived">Archived · Not available to purchase</p>'}<h3>Product details</h3><p class="desc">${esc(p.description || "No description provided.")}</p><div class="spec">${p.options.map((k, i) => (k && v.options[i] && k !== "Title" ? `<p>${esc(k)}: ${esc(v.options[i])}</p>` : "")).join("")}SKU: ${esc(v.sku || "Not specified")}</div>${productPaths[p.id] ? `<p><a class="text-link" href="${esc(productPaths[p.id])}">View full product page →</a></p>` : ""}<div class="detail-tools"><button class="save-detail ${saved.has(p.id) ? "saved" : ""}" data-detail-save>${icon("heart")} ${saved.has(p.id) ? "Saved to your pieces" : "Save this piece"}</button></div></div>`;
  window.attachProductZoom?.($("#detail-body .zoom-frame"));
}
function route() {
  const id = location.hash.slice(1);
  const p = products.find((x) => x.id === id);
  if (!p) {
    if ($("#detail").open) $("#detail").close();
    activeProduct = null;
    return;
  }
  activeProduct = p;
  currentPhoto = 0;
  const pick = new URLSearchParams(location.search).get("pick");
  currentVariant = Math.max(0, p.variants.findIndex((_, i) => pick === `${p.id}:${i}`));
  if (pick) currentPhoto = Math.max(0, p.photos.findIndex(photo => photo.src === p.variants[currentVariant].image));
  drawDetail();
  if (window.initProductVideo) window.initProductVideo(p);
  if (!$("#detail").open) $("#detail").showModal();
  $("#detail").scrollTop = 0;
}
function closeDetail() {
  history.replaceState(null, "", location.pathname + location.search);
  route();
}
$("#detail .close").onclick = closeDetail;
$("#detail").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeDetail();
});
$("#detail").onclick = (e) => {
  if (e.target === $("#detail")) {
    const r = e.target.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeDetail();
  }
};
$("#detail-body").onclick = (e) => {
  const purchase = e.target.closest("[data-add],[data-buy]");
  if (purchase && activeProduct.status === "active") {
    const item = {
      id: activeProduct.id,
      variant: currentVariant,
      sku: activeProduct.variants[currentVariant].sku,
      qty: 1,
    };
    try {
      if (purchase.hasAttribute("data-buy")) {
        if (!checkoutAvailable) return;
        sessionStorage.setItem("rang-buy", JSON.stringify([item]));
        location.assign("/checkout?buy=1");
      } else {
        Bag.add(item);
        $(".bag-notice").innerHTML =
          'Added to your cart. <a href="/cart">View cart →</a>';
      }
    } catch (err) {
      $(".bag-notice").textContent = err.message;
    }
    return;
  }
  const thumb = e.target.closest("[data-photo]");
  if (thumb) {
    currentPhoto = Number(thumb.dataset.photo);
    $(".gallery .large").outerHTML = image(
      activeProduct.photos[currentPhoto],
      "large",
      false,
    );
    $(".photo-download").innerHTML = photoDownload(
      activeProduct.photos[currentPhoto],
      activeProduct.photos.length,
    );
    document.querySelectorAll("[data-photo]").forEach((b) => {
      const active = b === thumb;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", active);
    });
  }
  if (e.target.closest("[data-detail-save]")) {
    save(activeProduct.id);
    drawDetail();
    $("[data-detail-save]").focus();
  }
};
$("#detail-body").onchange = (e) => {
  if (e.target.matches(".variant")) {
    currentVariant = Number(e.target.value);
    const url = activeProduct.variants[currentVariant].image;
    const n = activeProduct.photos.findIndex((x) => x.src === url);
    if (n >= 0) currentPhoto = n;
    drawDetail();
    $(".variant").focus();
  }
};
window.addEventListener("hashchange", route);
$("#grid").onclick = (e) => {
  const link = e.target.closest("a[data-open]");
  if (link && !(e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
    e.preventDefault();
    location.hash = link.dataset.open;
  }
  const b = e.target.closest("[data-save]");
  if (b) {
    save(b.dataset.save);
    $('#grid [data-save="' + b.dataset.save + '"]')?.focus();
  }
  if (e.target.closest("[data-browse]")) choose();
};
$("#menu").innerHTML = Object.keys(cats)
  .map((c) => `<button data-cat="${c}">${c}</button>`)
  .join("");
$("#menu").onclick = (e) => {
  if (e.target.dataset.cat) choose("all", e.target.dataset.cat);
};
$("#tabs").onclick = (e) => {
  const b = e.target.closest("[data-cat]");
  if (!b) return;
  category = b.dataset.cat;
  limit = 16;
  render();
  const next = $("#tabs .active");
  next.focus({ preventScroll: true });
  $("#tabs").scrollLeft = Math.max(
    0,
    next.offsetLeft - $("#tabs").offsetLeft - 20,
  );
};
$("#collections").onclick = () => {
  const m = $("#menu");
  m.hidden = !m.hidden;
  $("#collections").setAttribute("aria-expanded", !m.hidden);
};
document.addEventListener("click", (e) => {
  if (!e.target.closest(".nav-categories")) {
    $("#menu").hidden = true;
    $("#collections").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#menu").hidden) {
    $("#menu").hidden = true;
    $("#collections").setAttribute("aria-expanded", "false");
    $("#collections").focus();
  }
});
$(".nav-shop").onclick = () => choose();
$("#saved-open").onclick = () => choose("saved");
$("#edit-nav").onclick = () => choose("edit");
$("#explore").onclick = () => choose();
document.querySelectorAll("a.brand").forEach(
  (a) =>
    (a.onclick = () => {
      choose();
      window.scrollTo({ top: 0, behavior: "instant" });
    }),
);
$("#search-open").onclick = () => {
  choose();
  $("#searchbox").hidden = false;
  $("#query").focus({ preventScroll: true });
};
$("#search-close").onclick = () => {
  $("#searchbox").hidden = true;
  $("#query").value = "";
  render();
  $("#search-open").focus();
};
$("#query").oninput = () => {
  limit = 16;
  render();
};
$("#filters").onclick = () => {
  const p = $("#filter-panel");
  p.hidden = !p.hidden;
  $("#filters").setAttribute("aria-expanded", !p.hidden);
};
$("#reset").onclick = () => {
  $("#type").value = $("#status").value = "";
  limit = 16;
  render();
};
for (const s of ["#sort", "#type", "#status"])
  $(s).onchange = () => {
    limit = 16;
    render();
  };
$("#more").onclick = () => {
  limit += 16;
  render();
};
fetch("/api/shop", {cache: "no-store", redirect: "error"})
  .then(r => r.ok ? r.json() : null)
  .then(settings => {
    checkoutAvailable = Bag.canCheckout(settings);
    if (checkoutAvailable && activeProduct) drawDetail();
  })
  .catch(() => {}); // Browsing and adding to the cart still work without payments.
Promise.all([
  fetch("assets/catalog.json").then((r) => {
    if (!r.ok) throw Error();
    return r.json();
  }),
  fetch("assets/previews.json")
    .then((r) => r.json())
    .catch(() => ({})),
  fetch("assets/product-paths.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({})),
])
  .then(([data, thumbs, paths]) => {
    previews = thumbs;
    productPaths = paths;
    products = data;
    for (const p of products) {
      p.category = p.type === "Lehenga Choli" ? "Lehengas" : group(p.type);
      const prices = p.variants.map((v) => v.price);
      p.min = Math.min(...prices);
      p.range = Math.max(...prices) !== p.min;
      const i = editSkus.indexOf(p.variants[0].sku);
      p.rank = i < 0 ? Infinity : i;
      p.search = [
        p.title,
        p.description,
        p.type,
        p.vendor,
        ...p.variants.map((v) => v.sku + " " + v.options.join(" ")),
      ]
        .join(" ")
        .toLowerCase();
    }
    products.sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.status === "active") - Number(a.status === "active"),
    );
    $("#type").innerHTML += Array.from(new Set(products.map((p) => p.type)))
      .sort()
      .map((t) => `<option>${esc(t)}</option>`)
      .join("");
    render();
    route();
  })
  .catch(() => {
    $("#grid").innerHTML =
      "<p>Could not load the catalogue. Please refresh and try again.</p>";
  });
