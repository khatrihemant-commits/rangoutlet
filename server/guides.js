"use strict";
const fs = require("node:fs");
const path = require("node:path");
const directory = path.join(__dirname, "../content/guides");

// Plain editorial Markdown: a lead paragraph, then ## sections and paragraphs.
// Nothing in these files is interpreted as HTML.
module.exports = require("../content/guides/index.json").map(
  ({ match, ...meta }) => {
    const copy = fs
      .readFileSync(path.join(directory, `${meta.slug}.md`), "utf8")
      .trim();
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
      type: (type) => types.some((part) => type.includes(part)),
    };
  },
);
