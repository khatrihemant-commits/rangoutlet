const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const guides = require("../server/guides");
const registry = require("../content/guides/index.json");
const guideDirectory = path.join(__dirname, "../content/guides");
const publishedFiles = fs.readdirSync(guideDirectory).filter((file) => {
  if (!file.endsWith(".md") || registry.some((guide) => file === `${guide.slug}.md`)) return false;
  return /^status:\s*published\s*$/m.test(fs.readFileSync(path.join(guideDirectory, file), "utf8"));
});
const { discovery } = require("../server/discovery");
const { sitemap } = require("../server/sitemap");
const catalog = require("../assets/catalog.json");
const { productPath, publication } = require("../server/product-paths");
const count = (s) =>
  (s.match(/[\p{L}\p{N}]+(?:[’'][\p{L}\p{N}]+)*/gu) || []).length;

test("all 43 existing guide URLs remain and new published guides load from content files", () => {
  const legacy = guides.filter((g) => !g.contentMarkdown);
  const editorial = guides.filter((g) => g.contentMarkdown);
  assert.equal(guides.length, registry.length + publishedFiles.length);
  assert.equal(legacy.length, registry.length);
  assert.equal(editorial.length, publishedFiles.length);
  const originals = ["choosing-a-saree", "fit-and-stitching", "styling-accessories"];
  for (const slug of originals) assert.ok(guides.some((g) => g.slug === slug));
  assert.equal(new Set(guides.map((g) => g.slug)).size, guides.length);
  const paragraphs = new Set();
  for (const g of legacy) {
    const prose = g.sections.map(([, s]) => s).join("\n\n");
    const full = [g.title, g.label, g.intro, ...g.sections.flat()].join(" ");
    assert.ok(count(prose) >= 1000 && count(full) <= 1200, g.slug);
    assert.doesNotMatch(full, /[\p{Dash_Punctuation}\u2212]/u, g.slug);
    for (const p of prose.split(/\n\s*\n/)) {
      assert.ok(!paragraphs.has(p), "Repeated prose in " + g.slug);
      paragraphs.add(p);
    }
    const html = discovery("/guides/" + g.slug);
    if (!originals.includes(g.slug)) {
      assert.match(g.source.url, /^https:\/\/www\.reddit\.com\/r\/\w+\/comments\//);
      assert.ok(html.includes(`href="${g.source.url}"`));
    }
    assert.ok(html.includes('id="section1"'));
  }
});

test("editorial guide files render their SEO, article structure, links and matching FAQ schema", () => {
  for (const g of guides.filter((guide) => guide.contentMarkdown)) {
    assert.ok(g.seoTitle.length < 60, g.slug);
    assert.ok(g.metaDescription.length < 155, g.slug);
    assert.ok(g.relatedKeywords.length >= 5 && g.relatedKeywords.length <= 8, g.slug);
    assert.ok(g.imageAltSuggestions.length >= 1, g.slug);
    const html = discovery("/guides/" + g.slug);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, g.slug);
    const opening = html.match(/<div class="info-hero">[\s\S]*?(<p>[\s\S]*?<\/p>)<\/div>/)[1];
    assert.equal(html.split(opening).length - 1, 1, "opening paragraph shown twice: " + g.slug);
    // The renderer turns links that leave the site into dead "#" links.
    assert.ok(!html.includes('href="#"'), "dead link: " + g.slug);
    assert.ok(html.includes(`<title>${g.seoTitle.replaceAll("'", "&#39;")}</title>`), g.slug);
    assert.ok(html.includes(g.metaDescription.replaceAll("'", "&#39;")), g.slug);
    assert.ok(html.includes(`By ${g.byline} · Last updated ${g.lastUpdated}`), g.slug);
    assert.ok(html.includes('<script type="application/ld+json">'), g.slug);
    assert.ok(html.includes("FAQPage"), g.slug);
    assert.ok(html.includes("<h3>"), g.slug);
    assert.ok(html.includes('href="/#catalog"'), g.slug);
    assert.match(g.contentMarkdown, new RegExp(`\\]\\(/guides/(?!${g.slug}(?:[?#)]|$))[a-z0-9-]+\\)`), g.slug);
    assert.doesNotMatch(html, /```json|\| --- \|/);
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(schema["@type"], "FAQPage");
    const faqSection = g.contentMarkdown.split(/^## Frequently asked questions\s*$/m)[1].split(/^## /m, 1)[0];
    const visibleQuestions = [...faqSection.matchAll(/^###\s+(.+)$/gm)].map((row) => row[1].trim());
    assert.deepEqual(schema.mainEntity.map((row) => row.name), visibleQuestions, g.slug);
    if (g.contentMarkdown.includes("| --- |")) assert.ok(html.includes("<table>"), g.slug);
  }
});

test("sitemap includes each canonical guide URL exactly once and no private checkout state", () => {
  const xml = sitemap("https://shop.example.com");
  assert.match(
    xml,
    /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/,
  );
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(new Set(urls).size, urls.length);
  for (const g of guides)
    assert.ok(urls.includes("https://shop.example.com/guides/" + g.slug));
  assert.ok(
    !urls.some((url) => /\?|#|\/(cart|checkout|receipt|api)(\/|$)/.test(url)),
  );
  // Product URLs: once published, every active piece once and nothing else;
  // until then, none at all.
  assert.deepEqual(
    urls.filter((url) => /\/products(\/|$)/.test(url)).sort(),
    publication().published
      ? catalog.filter((p) => p.status === "active").map((p) => "https://shop.example.com" + productPath(p.id)).sort()
      : [],
  );
  assert.ok(urls.includes("https://shop.example.com/"));
  assert.ok(urls.includes("https://shop.example.com/brands"));
});
