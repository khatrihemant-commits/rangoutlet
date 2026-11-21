"use strict";
const catalog = require("../assets/catalog.json");
const guides = require("./guides");
const { escape: e, brand, footer, discoverLinks } = require("./information");
const slug = (name) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const vendors = new Map();
for (const p of catalog) {
  const name = p.vendor.trim();
  if (!vendors.has(name)) vendors.set(name, []);
  vendors.get(name).push(p);
}
const brands = new Map();
for (const [name, products] of [...vendors].sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  let key = slug(name) || "label";
  while (brands.has(key)) key += "-label";
  brands.set(key, { name, products });
}
const questions = [
  [
    "piece",
    "What would you like to find?",
    {
      any: "Surprise me",
      saree: "A saree",
      outfit: "Clothing or a suit",
      wrap: "A dupatta or wrap",
      accessory: "Jewelry or a bag",
    },
  ],
  [
    "palette",
    "Which colours are you drawn to?",
    {
      any: "Any palette",
      warm: "Warm reds, pinks & golds",
      cool: "Cool blues & greens",
      neutral: "Black, white & neutrals",
    },
  ],
  [
    "budget",
    "What is your budget per piece?",
    {
      any: "Open budget",
      50: "Up to $50",
      100: "Up to $100",
      200: "Up to $200",
    },
  ],
];
const palettes = {
  warm: /\b(red|pink|maroon|orange|gold(?:en)?|yellow|mustard|rust|peach)\b/i,
  cool: /\b(blue|green|teal|turquoise|purple|violet|mint|aqua)\b/i,
  neutral: /\b(black|white|ivory|beige|grey|gray|cream|brown|tan)\b/i,
};
const family = (t) =>
  t.endsWith("Sarees")
    ? "saree"
    : t.includes("Dupatta")
      ? "wrap"
      : /Earrings|Necklaces|Bags|Clutch/.test(t)
        ? "accessory"
        : "outfit";
function recommend(answers) {
  const result = [];
  for (const p of catalog) {
    if (
      p.status !== "active" ||
      (answers.piece !== "any" && family(p.type) !== answers.piece)
    )
      continue;
    const ci = p.options.findIndex((o) => /^colou?r$/i.test(o));
    const i = p.variants.findIndex(
      (v) =>
        v.price > 0 &&
        (answers.budget === "any" || v.price <= Number(answers.budget)) &&
        (answers.palette === "any" ||
          palettes[answers.palette]?.test(ci >= 0 ? v.options[ci] : p.title)),
    );
    if (i >= 0) result.push({ p, i });
  }
  return result;
}
const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n,
  );
function photo(p) {
  const x = p.photos[0];
  return x
    ? `<img loading="lazy" src="${e(x.local ? "/" + x.local.split("/").map(encodeURIComponent).join("/") : x.src)}" alt="${e(x.alt || p.title)}">`
    : "";
}
function card(p, i) {
  const chosen = Number.isInteger(i),
    v = p.variants[chosen ? i : 0],
    price = chosen ? v.price : Math.min(...p.variants.map((v) => v.price));
  return `<a class="piece-card" href="/${chosen ? "?pick=" + encodeURIComponent(p.id + ":" + i) : ""}#${e(p.id)}">${photo(p)}<small>${e(p.vendor)} · ${p.status === "active" ? e(p.type) : "Archive"}</small><strong>${e(p.title)}</strong><span>${!chosen && p.variants.some((v) => v.price !== price) ? "From " : ""}${money(price)}${chosen ? " · " + e(v.options.filter(Boolean).join(" / ")) : ""}</span></a>`;
}
function shell(title, kicker, intro, content) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · RangOutlet</title><meta name="description" content="${e(intro)}"><link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png"><link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/info.css"><link rel="stylesheet" href="/assets/discovery.css"><script defer src="/assets/bag.js"></script></head><body id="page-start"><header><div class="head wrap">${brand}<a href="/">Shop the collection</a><a href="/cart">Bag (<b id="bag-count">0</b>)</a></div></header><main class="wrap discover"><nav class="discovery-bar" aria-label="Discover RangOutlet"><span>THE EDIT</span>${discoverLinks}</nav><div class="info-hero"><div class="eyebrow">${e(kicker)}</div><h1>${e(title)}</h1><p>${e(intro)}</p></div>${content}</main>${footer()}</body></html>`;
}
function guideCard(g, i) {
  const covers = catalog.filter((p) => p.status === "active" && g.type(p.type));
  const p = covers[i % covers.length];
  return `<a class="guide-card" href="/guides/${g.slug}">${p ? photo(p) : ""}<div><small>FIELD GUIDE ${String(i + 1).padStart(2, "0")} · ${e(g.label)}</small><h2>${e(g.title)}</h2><p>${e(g.intro)}</p><b>Read guide →</b></div></a>`;
}
function guideArticle(g) {
  const sections = g.sections
    .map(
      ([heading, text], i) =>
        `<section id="section${i + 1}"><h2>${e(heading)}</h2>${text
          .split(/\n\s*\n/)
          .map((p) => `<p>${e(p)}</p>`)
          .join("")}</section>`,
    )
    .join("");
  if (!g.source) return `<article class="guide-copy">${sections}</article>`;
  const contents = g.sections
    .map(
      ([heading], i) => `<li><a href="#section${i + 1}">${e(heading)}</a></li>`,
    )
    .join("");
  const community = new URL(g.source.url).pathname.split("/")[2];
  return `<article class="guide-copy"><details class="guide-contents"><summary>In this guide</summary><ol>${contents}</ol></details>${sections}<aside class="guide-source">Topic inspiration: a reader discussion in r/${e(community)} <a href="${e(g.source.url)}" aria-label="Read the original Reddit discussion">[${e(g.source.id)}]</a>. The shopping advice is original to this guide.</aside></article>`;
}
function quiz(params) {
  const answers = Object.fromEntries(
    questions.map(([key, , choices]) => [
      key,
      Object.hasOwn(choices, params.get(key)) ? params.get(key) : "",
    ]),
  );
  const complete = Object.values(answers).every(Boolean);
  const form = `<form class="quiz" action="/quiz#matches" method="get">${questions
    .map(
      ([key, label, choices], i) =>
        `<fieldset><legend><small>0${i + 1}</small> ${e(label)}</legend><div>${Object.entries(
          choices,
        )
          .map(
            ([value, text]) =>
              `<label><input type="radio" required name="${key}" value="${value}" ${answers[key] === value ? "checked" : ""}>${e(text)}</label>`,
          )
          .join("")}</div></fieldset>`,
    )
    .join("")}<button class="discovery-cta">Find my pieces →</button></form>`;
  let results = "";
  if (complete) {
    const matches = recommend(answers);
    results = `<section id="matches"><small>YOUR PERSONAL EDIT</small><h2>${matches.length ? "Pieces for you" : "No exact matches"}</h2><p>${matches.length ? `Showing ${Math.min(12, matches.length)} of ${matches.length} matching catalogue pieces. Open a piece to see the selected option.` : "Try a wider budget or choose Any palette. We have not substituted pieces outside your preferences."} <a href="/quiz">Start again</a></p><div class="piece-grid">${matches
      .slice(0, 12)
      .map(({ p, i }) => card(p, i))
      .join("")}</div></section>`;
  }
  return shell(
    "Find your style",
    "The style finder",
    "Three choices, one personal edit. Pick a silhouette, palette and budget to discover pieces from our active collection.",
    form + results,
  );
}
function discovery(path, params = new URLSearchParams()) {
  if (path === "/quiz") return quiz(params);
  if (path === "/brands")
    return shell(
      "The brand directory",
      "Labels A–Z",
      `Explore all ${brands.size} labels in the RangOutlet catalogue, from textiles to finishing details.`,
      `<div class="brand-list">${[...brands].map(([key, b]) => `<a href="/brands/${key}"><strong>${e(b.name)}</strong><small>${b.products.length} ${b.products.length === 1 ? "piece" : "pieces"} →</small></a>`).join("")}</div>`,
    );
  const b = path.startsWith("/brands/") && brands.get(path.slice(8));
  if (b)
    return shell(
      b.name,
      "The brand directory",
      `${b.products.length} catalogue ${b.products.length === 1 ? "piece" : "pieces"} from ${b.name}. Archived pieces are labelled.`,
      `<p><a href="/brands">← All brands</a></p><div class="piece-grid">${[
        ...b.products,
      ]
        .sort(
          (a, b) =>
            Number(b.status === "active") - Number(a.status === "active"),
        )
        .map((p) => card(p))
        .join("")}</div>`,
    );
  if (path === "/guides")
    return shell(
      "The field guides",
      "The reading room",
      "Notes on fabric, fit and finishing touches to help you choose a piece with confidence.",
      `<div class="guide-grid">${guides.map(guideCard).join("")}</div>`,
    );
  const g = guides.find((g) => path === "/guides/" + g.slug);
  if (g)
    return shell(
      g.title,
      g.label,
      g.intro,
      `<p><a href="/guides">← All guides</a></p>${guideArticle(g)}<h2>Explore related pieces</h2><div class="piece-grid">${catalog
        .filter((p) => p.status === "active" && g.type(p.type))
        .slice(0, 4)
        .map((p) => card(p))
        .join("")}</div>`,
    );
  return null;
}
module.exports = { discovery, brands, recommend };
