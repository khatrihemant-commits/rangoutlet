const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("csv-parse/sync");
const guides = require("../server/guides");

// Guide quality ratchet. A published guide below the word floor fails unless it
// is listed in release/guide-cleanup/thin-baseline.csv, and a listed guide that
// has reached the floor ( or that was merged away ) fails too, so the baseline
// can only shrink, and only by finishing the guide. The audit CSV decides which
// verdicts may appear there, so hiding a new thin page means editing a reviewed
// file rather than a passing test.
const MIN_WORDS = 900;
const root = path.join(__dirname, "..");
const baselineFile = path.join(root, "release/guide-cleanup/thin-baseline.csv");
const auditFile = path.join(root, "release/guide-cleanup/audit.csv");
const count = (s) =>
  (s.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || []).length;

function bodyWords(g) {
  if (!g.contentMarkdown)
    return count([g.intro, ...g.sections.flat()].join(" "));
  const body = g.contentMarkdown
    .replace(/^#\s+.+\n*/, "")
    .split(/^## Frequently asked questions\s*$/m)[0]
    .split(/^## FAQ structured data draft\s*$/m)[0];
  const prose = body
    .split(/\n\s*\n/)
    .filter((part) => part.trim() && !part.startsWith("Related reading:"));
  return count(prose.join(" "));
}

function readRows(file) {
  return parse(fs.readFileSync(file, "utf8"), {
    columns: true,
    skip_empty_lines: true,
  });
}

test("no published guide is thin, and the thin baseline only shrinks", () => {
  const baselineRows = readRows(baselineFile);
  const baseline = new Set(baselineRows.map((row) => row.slug));
  const audit = new Map(readRows(auditFile).map((row) => [row.slug, row]));

  for (const g of guides) {
    const words = bodyWords(g);
    if (words >= MIN_WORDS) continue;
    assert.ok(
      baseline.has(g.slug),
      `thin guide /guides/${g.slug} has ${words} words and is not listed in ` +
        `release/guide-cleanup/thin-baseline.csv: rewrite it to at least ` +
        `${MIN_WORDS} words, or merge it and add it to the baseline with an ` +
        `audit verdict of REWRITE or MERGE`,
    );
  }

  for (const row of baselineRows) {
    const g = guides.find((guide) => guide.slug === row.slug);
    assert.ok(
      g,
      `release/guide-cleanup/thin-baseline.csv lists ${row.slug}, which is no ` +
        `longer a published guide: remove the row`,
    );
    assert.ok(
      g.contentMarkdown,
      `release/guide-cleanup/thin-baseline.csv lists legacy guide ${row.slug}: ` +
        `legacy guides are covered by their own word floor`,
    );
    const words = bodyWords(g);
    assert.ok(
      words < MIN_WORDS,
      `release/guide-cleanup/thin-baseline.csv lists ${row.slug}, which now has ` +
        `${words} words: remove the row so the baseline keeps shrinking`,
    );
    const auditRow = audit.get(row.slug);
    assert.ok(
      auditRow,
      `${row.slug} is in thin-baseline.csv but missing from release/guide-cleanup/audit.csv`,
    );
    assert.ok(
      auditRow.verdict === "REWRITE" || auditRow.verdict === "MERGE",
      `${row.slug} is in thin-baseline.csv with audit verdict ` +
        `${auditRow.verdict}: only REWRITE or MERGE rows may be listed`,
    );
  }
});

test("no two guides repeat sentences, near-duplicate bodies, or a primary keyword", () => {
  // Link targets are stripped so shared anchor wording is not mistaken for
  // copied prose. The Related reading navigation block and the FAQ schema draft
  // are excluded: one is a link list, the other repeats each guide's own visible
  // questions, and neither is article prose. Everything else, including the
  // visible FAQ answers, is compared.
  const normalized = guides.map((g) => {
    const source = g.contentMarkdown
      ? g.contentMarkdown.split(/^## FAQ structured data draft\s*$/m)[0]
      : [g.title, g.intro, ...g.sections.flat()].join("\n");
    const prose = source
      .split(/\n\s*\n/)
      .filter((part) => !part.startsWith("Related reading:"))
      .join("\n");
    return prose.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").toLowerCase();
  });

  const sentences = new Map();
  const grams = new Map();
  normalized.forEach((text, i) => {
    const slug = guides[i].slug;
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      const words = sentence.match(/[a-z0-9]+/g) || [];
      if (words.length < 10) continue;
      const key = words.join(" ");
      if (!sentences.has(key)) sentences.set(key, new Set());
      sentences.get(key).add(slug);
    }
    const words = text.match(/[a-z0-9]+/g) || [];
    const set = new Set();
    for (let at = 0; at + 5 <= words.length; at++)
      set.add(words.slice(at, at + 5).join(" "));
    grams.set(slug, set);
  });

  for (const [sentence, owners] of sentences)
    assert.equal(
      owners.size,
      1,
      `repeated sentence in ${[...owners].join(" and ")}: "${sentence.slice(0, 120)}"`,
    );

  const slugs = [...grams.keys()];
  for (let a = 0; a < slugs.length; a++)
    for (let b = a + 1; b < slugs.length; b++) {
      const left = grams.get(slugs[a]);
      const right = grams.get(slugs[b]);
      let shared = 0;
      for (const gram of left) if (right.has(gram)) shared++;
      const containment = shared / Math.min(left.size, right.size);
      assert.ok(
        shared < 40 && containment < 0.25,
        `near-duplicate guides: ${slugs[a]} and ${slugs[b]} share ${shared} ` +
          `word sequences (containment ${containment.toFixed(2)})`,
      );
    }

  const keywordOwners = new Map();
  for (const g of guides.filter((guide) => guide.contentMarkdown)) {
    const keyword = g.primaryKeyword.trim().toLowerCase();
    assert.ok(keyword, `guide ${g.slug} has no primary keyword`);
    assert.ok(
      !keywordOwners.has(keyword),
      `primary keyword "${keyword}" is targeted by both ` +
        `${keywordOwners.get(keyword)} and ${g.slug}: each guide needs its own`,
    );
    keywordOwners.set(keyword, g.slug);
  }
});
