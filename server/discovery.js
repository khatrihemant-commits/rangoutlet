"use strict";
const catalog = require("../assets/catalog.json");
const guides = require("./guides");
const { escape: e, brand, footer, discoverLinks } = require("./information");
const { linkPath } = require("./product-paths");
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
// Local copy of a catalogue photo, falling back to the original CDN URL.
const photoUrl = (x) =>
  x.local ? "/" + x.local.split("/").map(encodeURIComponent).join("/") : x.src;
function photo(p) {
  const x = p.photos[0];
  return x
    ? `<img loading="lazy" src="${e(photoUrl(x))}" alt="${e(x.alt || p.title)}">`
    : "";
}
function card(p, i) {
  const chosen = Number.isInteger(i),
    v = p.variants[chosen ? i : 0],
    price = chosen ? v.price : Math.min(...p.variants.map((v) => v.price)),
    pick = chosen ? "?pick=" + encodeURIComponent(p.id + ":" + i) : "",
    path = linkPath(p.id),
    href = path ? path + pick : "/" + pick + "#" + p.id;
  return `<a class="piece-card" href="${e(href)}">${photo(p)}<small>${e(p.vendor)} · ${p.status === "active" ? e(p.type) : "Archive"}</small><strong>${e(p.title)}</strong><span>${!chosen && p.variants.some((v) => v.price !== price) ? "From " : ""}${money(price)}${chosen ? " · " + e(v.options.filter(Boolean).join(" / ")) : ""}</span></a>`;
}
function shell(title, kicker, intro, content, metadata = {}) {
  const pageTitle = metadata.seoTitle || `${title} · RangOutlet`;
  const description = metadata.metaDescription || intro;
  const structured = metadata.faqSchema
    ? `<script type="application/ld+json">${metadata.faqSchema}</script>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(pageTitle)}</title><meta name="description" content="${e(description)}">${structured}<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png"><link rel="stylesheet" href="/assets/site.css"><link rel="stylesheet" href="/assets/info.css"><link rel="stylesheet" href="/assets/discovery.css"><script defer src="/assets/bag.js"></script></head><body id="page-start"><header><div class="head wrap">${brand}<a href="/">Shop the collection</a><a href="/cart">Bag (<b id="bag-count">0</b>)</a></div></header><main class="wrap discover"><nav class="discovery-bar" aria-label="Discover RangOutlet"><span>THE EDIT</span>${discoverLinks}</nav><div class="info-hero"><div class="eyebrow">${e(kicker)}</div><h1>${e(title)}</h1><p>${e(intro)}</p></div>${content}</main>${footer()}</body></html>`;
}
function guideCard(g, i) {
  const covers = catalog.filter((p) => p.status === "active" && g.type(p.type));
  const p = covers[i % covers.length];
  return `<a class="guide-card" href="/guides/${g.slug}">${p ? photo(p) : ""}<div><small>FIELD GUIDE ${String(i + 1).padStart(2, "0")} · ${e(g.label)}</small><h2>${e(g.title)}</h2><p>${e(g.intro)}</p><b>Read guide →</b></div></a>`;
}
function markdownInline(source) {
  const links = [];
  let text = source.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_all, label, href) => {
    const target = href.startsWith("/") && !href.startsWith("//") ? href : "#";
    const token = `GUIDELINK${links.length}TOKEN`;
    links.push(`<a href="${e(target)}">${e(label)}</a>`);
    return token;
  });
  text = e(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return text.replace(/GUIDELINK(\d+)TOKEN/g, (_all, index) => links[Number(index)]);
}

function markdownTable(lines) {
  const rows = lines.map((line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()));
  const header = rows[0] || [];
  const body = rows.slice(2);
  return `<div class="guide-table-wrap"><table><thead><tr>${header.map((cell) => `<th scope="col">${markdownInline(cell)}</th>`).join("")}</tr></thead><tbody>${body.map((row) => `<tr>${header.map((_cell, i) => `<td>${markdownInline(row[i] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function renderEditorialMarkdown(markdown) {
  const source = markdown
    .replace(/^## FAQ structured data draft\s*\n```json[\s\S]*?```\s*$/m, "")
    .replace(/^#\s+.+\n*/m, "");
  const lines = source.split(/\r?\n/);
  const blocks = [];
  let paragraph = [], table = [], list = [], currentSection = null;
  const flushParagraph = () => {
    if (paragraph.length) blocks.push(`<p>${markdownInline(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const flushTable = () => {
    if (table.length > 1) blocks.push(markdownTable(table));
    else if (table.length) blocks.push(`<p>${markdownInline(table.join(" "))}</p>`);
    table = [];
  };
  const flushList = () => {
    if (list.length) blocks.push(`<ol>${list.map((item) => `<li>${markdownInline(item)}</li>`).join("")}</ol>`);
    list = [];
  };
  const flush = () => { flushParagraph(); flushTable(); flushList(); };
  for (const line of lines) {
    if (!line.trim()) { flush(); continue; }
    const heading = line.match(/^(##|###)\s+(.+)$/);
    if (heading) {
      flush();
      if (heading[1] === "##") {
        if (currentSection !== null) blocks.push("</section>");
        const id = `section-${blocks.filter((item) => item.startsWith('<section id="section-')).length + 1}`;
        currentSection = { id, title: heading[2].trim() };
        blocks.push(`<section id="${id}"><h2>${markdownInline(heading[2].trim())}</h2>`);
      } else blocks.push(`<h3>${markdownInline(heading[2].trim())}</h3>`);
      continue;
    }
    if (/^\|/.test(line)) { flushParagraph(); flushList(); table.push(line); continue; }
    if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim())) { table.push(line); continue; }
    const item = line.match(/^\d+\.\s+(.+)$/);
    if (item) { flushParagraph(); flushTable(); list.push(item[1]); continue; }
    flushTable(); flushList(); paragraph.push(line.trim());
  }
  flush();
  if (currentSection !== null) blocks.push("</section>");
  const html = blocks.join("");
  const toc = [...html.matchAll(/<section id="(section-[0-9]+)"><h2>([\s\S]*?)<\/h2>/g)]
    .map((row) => `<li><a href="#${row[1]}">${row[2]}</a></li>`).join("");
  return { html, toc };
}

function guideArticle(g) {
  if (g.contentMarkdown) {
    // The page header already shows the opening paragraph.
    const body = g.contentMarkdown.replace(/^#\s+.+\n*/, "");
    const rendered = renderEditorialMarkdown(body.startsWith(g.intro) ? body.slice(g.intro.length) : body);
    const meta = `<p class="guide-byline">By ${e(g.byline)} · Last updated ${e(g.lastUpdated)}</p>`;
    const toc = rendered.toc ? `<details class="guide-contents"><summary>In this guide</summary><ol>${rendered.toc}</ol></details>` : "";
    return `${meta}<article class="guide-copy">${toc}${rendered.html}</article>`;
  }
  const sections = g.sections
    .map(
      ([heading, text], i) =>
        `<section id="section${i + 1}"><h2>${e(heading)}</h2>${text
          .split(/\n\s*\n/)
          .map((p) => `<p>${e(p)}</p>`)
          .join("")}</section>`,
    )
    .join("");
  const contents = g.sections
    .map(
      ([heading], i) => `<li><a href="#section${i + 1}">${e(heading)}</a></li>`,
    )
    .join("");
  const source = g.source
    ? `<aside class="guide-source">Topic inspiration: a reader discussion in r/${e(new URL(g.source.url).pathname.split("/")[2])} <a href="${e(g.source.url)}" aria-label="Read the original Reddit discussion">[${e(g.source.id)}]</a>. The shopping advice is original to this guide.</aside>`
    : "";
  return `<article class="guide-copy"><details class="guide-contents"><summary>In this guide</summary><ol>${contents}</ol></details>${sections}${source}</article>`;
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
      g.contentMarkdown ? {seoTitle:g.seoTitle,metaDescription:g.metaDescription,faqSchema:g.faqSchema} : {},
    );
  return null;
}
module.exports = { discovery, brands, recommend, shell, photo, photoUrl, card };
