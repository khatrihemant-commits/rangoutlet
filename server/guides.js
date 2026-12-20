"use strict";
const fs = require("node:fs");
const path = require("node:path");
const directory = path.join(__dirname, "../content/guides");
const registry = require("../content/guides/index.json");

// Existing registered guides keep their established plain text format. New
// guides are discovered from one Markdown file and its front matter, so adding
// a future published guide does not require a second registry edit.
function legacyGuides() {
  return registry.map(({ match, ...meta }) => {
    const copy = fs.readFileSync(path.join(directory, `${meta.slug}.md`), "utf8").trim();
    const [intro, ...blocks] = copy.split(/\n## /);
    const sections = blocks.map((block) => {
      const boundary = block.indexOf("\n");
      return [block.slice(0, boundary).trim(), block.slice(boundary).trim()];
    });
    const types = Array.isArray(match) ? match : [match];
    return {
      ...meta,
      intro: intro.trim(),
      sections,
      match: types,
      type: (type) => types.some((part) => type.includes(part)),
    };
  });
}

function readFrontmatter(source, file) {
  const match = source.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) throw new Error(`Guide ${file} needs YAML front matter`);
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s/.test(line)) continue;
    const row = line.match(/^([a-z][a-z0-9_]*):\s*(.*)$/i);
    if (row) meta[row[1]] = row[2].trim();
  }
  return { meta, markdown: match[2].trim() };
}

function editorialGuides() {
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => {
      const file = entry.name;
      if (registry.some((guide) => file === `${guide.slug}.md`)) return null;
      const source = fs.readFileSync(path.join(directory, file), "utf8");
      const { meta, markdown } = readFrontmatter(source, file);
      if (meta.status !== "published") return null;
      const slug = meta.slug || file.slice(0, -3);
      if (slug !== file.slice(0, -3) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
        throw new Error(`Guide ${file} slug must match its filename and use lowercase words`);
      const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
      if (!title) throw new Error(`Guide ${file} needs one H1 title`);
      if (!meta.seo_title || meta.seo_title.length > 60)
        throw new Error(`Guide ${file} needs an SEO title of at most 60 characters`);
      if (!meta.meta_description || meta.meta_description.length > 155)
        throw new Error(`Guide ${file} needs a meta description of at most 155 characters`);
      if (!meta.label || !meta.match || !meta.primary_keyword || !meta.byline || !meta.last_updated)
        throw new Error(`Guide ${file} is missing label, match, primary keyword, byline or last updated`);
      const types = meta.match.split(",").map((value) => value.trim()).filter(Boolean);
      if (!types.length) throw new Error(`Guide ${file} needs at least one catalogue match`);
      const intro = markdown.replace(/^#\s+.+\n*/, "").split(/\n\s*\n/).find((part) => part.trim() && !part.startsWith("## "))?.trim();
      const faqSource = markdown.match(/^## FAQ structured data draft\s*\n```json\s*\n([\s\S]*?)\n```\s*$/m)?.[1];
      let faqSchema = null;
      if (faqSource) {
        try { faqSchema = JSON.parse(faqSource); }
        catch { throw new Error(`Guide ${file} has invalid FAQ structured data JSON`); }
        if (faqSchema["@type"] !== "FAQPage" || !Array.isArray(faqSchema.mainEntity) || faqSchema.mainEntity.length < 5 || faqSchema.mainEntity.length > 6)
          throw new Error(`Guide ${file} FAQ schema must contain five or six questions`);
        const faqBlock = markdown.split(/^## Frequently asked questions\s*$/m)[1] || "";
        const faqSection = faqBlock.split(/^## /m, 1)[0];
        const visibleQuestions = [...faqSection.matchAll(/^###\s+(.+)$/gm)].map((row) => row[1].trim());
        const schemaQuestions = faqSchema.mainEntity.map((row) => row.name);
        if (JSON.stringify(visibleQuestions) !== JSON.stringify(schemaQuestions))
          throw new Error(`Guide ${file} FAQ schema questions must match the visible FAQ headings`);
      }
      const safeFaq = faqSchema ? JSON.stringify(faqSchema).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026") : null;
      const imageAltSuggestions = [...source.matchAll(/^\s+\d+:\s*(.+)$/gm)].map((row) => row[1].trim());
      return {
        slug,
        title,
        label: meta.label,
        match: types,
        intro: intro || meta.meta_description,
        contentMarkdown: markdown,
        seoTitle: meta.seo_title,
        metaDescription: meta.meta_description,
        primaryKeyword: meta.primary_keyword,
        relatedKeywords: (meta.related_keywords || "").split(",").map((value) => value.trim()).filter(Boolean),
        byline: meta.byline,
        lastUpdated: meta.last_updated,
        imageAltSuggestions,
        faqSchema: safeFaq,
        type: (type) => types.some((part) => type.includes(part)),
      };
    })
    .filter(Boolean);
}

const guides = [...legacyGuides(), ...editorialGuides()];
const slugs = new Set();
for (const guide of guides) {
  if (slugs.has(guide.slug)) throw new Error(`Duplicate guide slug ${guide.slug}`);
  slugs.add(guide.slug);
}
module.exports = guides;
