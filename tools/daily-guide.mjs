// Writes up to GUIDES_PER_DAY (default 5) guides with the Gemini free tier. Each is kept only if every check and `npm test` pass.
// Reviewed 2026-12-24 against the guide bar: 900-1,500 words, title <60, meta <155,
// 4-8 sections, 5-6 FAQs matching schema, 3-5 related links, one catalogue image alt,
// unique primary keyword, no prices/invented claims/frequency claims.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PER_DAY = Math.min(Number(process.env.GUIDES_PER_DAY) || 5, 5);
// Optional: real Semrush / Search Console keywords live here, one per line.
const TARGETS = fs.existsSync('tools/keyword-targets.txt') ? fs.readFileSync('tools/keyword-targets.txt', 'utf8').trim() : '';

const DIR = 'content/guides';
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) {
  console.log('::error::GEMINI_API_KEY repository secret is missing or empty. Add it under Settings > Secrets and variables > Actions.');
  throw new Error('Add the GEMINI_API_KEY secret first.');
}
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash-lite'].filter(Boolean);

// Model names drift; if every configured name 404s, ask the API which
// flash generateContent models it actually serves and try those too.
let DISCOVERED = null;
async function discoveredModels() {
  if (DISCOVERED) return DISCOVERED;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': KEY },
    });
    if (!res.ok) return (DISCOVERED = []);
    const data = await res.json();
    DISCOVERED = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((n) => n.includes('gemini') && n.includes('flash'))
      .sort().reverse();
  } catch {
    DISCOVERED = [];
  }
  return DISCOVERED;
}

async function ask(prompt) {
  const failures = [];
  const models = [...new Set([...MODELS, ...(await discoveredModels())])];
  for (const model of models) {
    let res;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
      });
    } catch (e) {
      failures.push(`${model}: ${e.message}`);
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      failures.push(`${model}: ${res.status} ${body.replace(/\s+/g, ' ').slice(0, 300)}`);
      continue;
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) { failures.push(`${model}: empty candidate`); continue; }
    try {
      return JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    } catch (e) {
      failures.push(`${model}: bad JSON (${e.message})`);
      continue;
    }
  }
  const detail = failures.join(' | ') || 'no models to try';
  console.log(`::error::No Gemini model answered: ${detail}`);
  throw new Error(`No model answered (${detail}).`);
}

// Titles for the brief come from the loader so legacy registry guides (no H1 in
// their file) show their real titles, not slug guesses.
const library = require('../server/guides.js');
const titles = new Map(library.map((g) => [g.slug, g.title]));
// Body text used for duplicate detection, normalised the way the near-dup test
// does: front matter and FAQ blocks out, Related reading dropped.
const bodyOf = (text) => text
  .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  .split(/^## Frequently asked questions\s*$/m)[0]
  .split(/^## FAQ structured data draft\s*$/m)[0]
  .replace(/^#\s+.+\n*/m, '')
  .split(/\n\s*\n/)
  .filter((p) => p.trim() && !p.startsWith('Related reading:'))
  .join('\n\n');

const guides = fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).map((f) => {
  const text = fs.readFileSync(`${DIR}/${f}`, 'utf8');
  return { slug: f.slice(0, -3), text, body: bodyOf(text), title: titles.get(f.slice(0, -3)) || (text.match(/^# (.+)$/m) || [])[1] || f.slice(0, -3).replace(/-/g, ' ') };
});
const slugs = new Set(guides.map((g) => g.slug));
// Slugs that already 301 elsewhere: a new guide with the same name would
// collide in the Worker build.
const mergedAway = new Set([...fs.readFileSync('worker/free/build.mjs', 'utf8').matchAll(/'(\/guides\/[a-z0-9-]+)':/g)].map((m) => m[1].slice('/guides/'.length)));
const catalog = JSON.parse(fs.readFileSync('assets/catalog.json', 'utf8'));
const products = Array.isArray(catalog) ? catalog : catalog.products || catalog.items;
const types = [...new Set(products.filter((p) => String(p.status).toLowerCase() === 'active').map((p) => p.type).filter(Boolean))];

const words = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
const shingles = (s) => { const w = words(s); return new Set(w.slice(4).map((_, i) => w.slice(i, i + 5).join(' '))); };
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };
const STOP = new Set(['how', 'the', 'and', 'for', 'your', 'what', 'with', 'choose', 'check', 'before', 'guide']);
const titleSet = (s) => new Set(words(s).filter((w) => !STOP.has(w)));

// Claims the audit flagged across the original 157 guides: frequencies with no
// data, invented testing, prices, health promises.
const BANNED = /[$₹£€]\s?\d|\b\d+\s?%|\bmost common\b|\bmost people\b|\bmost buyers\b|\bmost shoppers\b|\bmost return\b|\bin most cases\b|\bsend [a-z ]* back most\b|\busually\b|\bstudies show\b|\baccording to a (?:survey|study)\b|\bbest\b|\bguarantee|\bwe tested\b|\bour testing\b|\bcheapest\b|\bcure\b|\bhypoallergenic\b|\bsustainab/i;

function problems(g) {
  const out = [];
  const body = String(g.body || '');
  const all = JSON.stringify(g);
  if (!/^[a-z0-9]+(-[a-z0-9]+){2,9}$/.test(g.slug || '') || slugs.has(g.slug) || mergedAway.has(g.slug)) out.push('slug is invalid, taken, or redirects away');
  if (!g.title || g.title.length > 59) out.push('title must be under 60 characters');
  const kw = String(g.primaryKeyword || '').trim().toLowerCase();
  if (!kw || guides.some((x) => x.text.toLowerCase().includes(`primary_keyword: ${kw}\n`))) out.push('primary keyword is missing or already used');
  if (!g.description || g.description.length > 154) out.push('description must be under 155 characters');
  if (!g.label || !String(g.label).trim()) out.push('label is required');
  if (!g.imageAlt || !String(g.imageAlt).trim()) out.push('imageAlt is required');
  if (!types.includes(g.type)) out.push('type is not an active catalogue type');
  if (!Array.isArray(g.keywords) || g.keywords.length < 6 || g.keywords.length > 9 || g.keywords.some((k) => !String(k).trim())) out.push('need 6 to 9 keywords');
  const n = words(body).length;
  if (n < 1000) out.push('body is under 1000 words, add real substance');
  if (n > 1500) out.push('body is over 1500 words, cut it down');
  const sections = (body.match(/^## /gm) || []).length;
  if (sections < 4 || sections > 8) out.push('need 4 to 8 sections');
  if (/^# /m.test(body)) out.push('body must not repeat the H1');
  if (/^\s*## /.test(body)) out.push('body must open with the direct answer, not a heading');
  if (!/^## .*(mistake|avoid|error)/im.test(body)) out.push('need a common-mistakes section');
  if (!Array.isArray(g.faq) || g.faq.length < 5 || g.faq.length > 6 || g.faq.some((f) => !f.q || !f.a)) out.push('need 5 or 6 FAQs');
  if (!Array.isArray(g.related) || g.related.length < 3 || g.related.length > 5 || g.related.some((s) => !slugs.has(s))) out.push('need 3 to 5 related slugs from the list');
  if (/https?:|\]\(/.test(body)) out.push('no links in the body');
  if (BANNED.test(all)) out.push('contains a price, frequency claim or unsupported claim');
  const t = titleSet(g.title || '');
  const close = guides.find((x) => overlap(t, titleSet(x.title)) >= 0.45);
  if (close) out.push(`title too close to ${close.slug}`);
  const s = shingles(body);
  const copy = guides.find((x) => overlap(s, shingles(x.body)) >= 0.12);
  if (copy) out.push(`body repeats ${copy.slug}`);
  return out;
}

const brief = () => `You write for RangOutlet, a shop for Indian clothing, textiles and accessories. Readers are in the US.
Pick ONE buyer question that no existing guide answers, then write the guide. Plain, concrete, first-rate advice, 1100 to 1400 words.
${TARGETS ? `Prefer a topic that answers one of these real search queries, if not already covered:\n${TARGETS}` : ''}
Never invent experience, testing, cultural rules, prices, stock, health effects or product details, and never use frequency claims (most, usually, in most cases) unless the reader can verify them. Say what the reader should verify.
Catalogue types: ${types.join(' | ')}
Existing guides (slug: title):
${guides.map((g) => `${g.slug}: ${g.title}`).join('\n')}
Return JSON only: {"slug","title","description","label","type","primaryKeyword","keywords":[6 to 9],"imageAlt",
"body": markdown opening with a short direct answer, then 4 to 8 "## " sections including a common mistakes section, no H1, no links, 1100-1400 words,
"faq":[{"q","a"} x5 or 6],"related":[3 to 5 existing slugs]}`;

async function writeOne() {
  let guide, errors = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    guide = await ask(errors.length ? `${brief()}\nYour last draft was rejected: ${errors.join('; ')}. Fix this.` : brief());
    errors = problems(guide);
    if (!errors.length) {
      const review = await ask(`You are a strict editor. Fail this guide if any claim is likely false, unsafe or invented, if it carries frequency claims without evidence, if it is padded or generic, or if it mostly duplicates one of these titles: ${guides.map((g) => g.title).join('; ')}
Return JSON only: {"pass":true|false,"reason":""}
GUIDE: ${JSON.stringify(guide)}`);
      if (review.pass === true) break;
      errors = [`editor: ${review.reason}`];
    }
    console.log(`Attempt ${attempt} rejected: ${errors.join('; ')}`);
  }
  if (errors.length) return false;

  const one = (s) => String(s).replace(/\s+/g, ' ').trim();
  const faq = guide.faq.map((f) => ({ q: one(f.q), a: one(f.a) }));
  const links = guide.related.map((s) => `[${titles.get(s)}](/guides/${s})`).join(', ');
  const schema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  const file = `${DIR}/${guide.slug}.md`;
  fs.writeFileSync(file, `---
status: published
label: ${one(guide.label)}
match: ${guide.type}
slug: ${guide.slug}
seo_title: ${one(guide.title)}
meta_description: ${one(guide.description)}
primary_keyword: ${one(guide.primaryKeyword)}
related_keywords: ${guide.keywords.map((k) => one(k).replace(/,/g, '')).slice(0, 8).join(', ')}
proposed_url: /guides/${guide.slug}
last_updated: ${new Date().toISOString().slice(0, 10)}
byline: RangOutlet Editorial
image_alt_suggestions:
  1: ${one(guide.imageAlt)}
category_links: /#catalog for the ${guide.type} collection
---
# ${one(guide.title)}

${guide.body.trim()}

Related reading: ${links}. You can also [browse the current collection](/#catalog).

## Frequently asked questions

${faq.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}

## FAQ structured data draft
\`\`\`json
${JSON.stringify(schema, null, 1)}
\`\`\`
`);
  try {
    execSync('npm test', { stdio: 'pipe' });
  } catch (e) {
    fs.unlinkSync(file);
    const tail = String(e.stderr || '').split('\n').slice(-25).join('\n');
    console.log(`Removed /guides/${guide.slug}: repository tests failed\n${tail}`);
    return false;
  }
  slugs.add(guide.slug);
  guides.push({ slug: guide.slug, title: guide.title, text: fs.readFileSync(file, 'utf8'), body: bodyOf(fs.readFileSync(file, 'utf8')) });
  console.log(`Wrote /guides/${guide.slug}`);
  return true;
}

let written = 0;
for (let tries = 0; written < PER_DAY && tries < PER_DAY * 2; tries++) {
  try { if (await writeOne()) written++; }
  catch (e) {
    console.log(`Skipped: ${e.message}`);
    console.log(`::warning::daily-guide skipped an attempt: ${e.message}`);
    if (/No model answered/.test(e.message)) break;
  }
}
console.log(`${written} of ${PER_DAY} guides passed today.`);
if (!written && !process.env.ALLOW_EMPTY) {
  console.log(`::error::Daily guide produced no guides today (${written}/${PER_DAY}). The run fails so the day is visible.`);
  process.exitCode = 1;
}
