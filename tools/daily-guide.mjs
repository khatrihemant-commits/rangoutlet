// Writes up to GUIDES_PER_DAY (default 5, hard cap 5) draft guides into
// content/guide-queue with the Groq free tier; the release workflow publishes
// queued guides after tests pass.
// (openai/gpt-oss-120b via the OpenAI-compatible API). Each is kept only if every check
// and `npm test` pass.
// Reviewed 2026-12-24 against the guide bar: 900-1,500 words, title <60, meta <155,
// 4-8 sections, 5-6 FAQs matching schema, 3-5 related links, one catalogue image alt,
// unique primary keyword, no prices/invented claims/frequency claims.
//
// Groq free-tier limits for openai/gpt-oss-120b checked 2026-12-25 against
// https://console.groq.com/docs/rate-limits : 10 requests/min, 100 requests/day,
// 8,000 tokens/min (TPM), 200,000 tokens/day (TPD). The TPM limit is the binding one:
// a single request whose tokens exceed 8,000 is refused outright (HTTP 413), and
// back-to-back requests share the same per-minute window (HTTP 429). So every
// request below keeps estimated input + max_completion_tokens inside a 7,600-token
// budget (the estimator is pessimistic at 3.5 chars/token, and a 413 shrinks the
// cap and retries once using Groq's own Requested count), calls are serialised through a
// sliding-window token bucket (windows run from each call's completion, which
// is when Groq starts counting it) with a minimum gap between calls, and 429s
// retry after Groq's retry-after value. Each guide is drafted in two calls —
// a small metadata/FAQ JSON call and a body-only text call — plus the editor
// review: 3 calls per guide. A single combined JSON draft was tried first and
// mostly failed (body cut off mid-object by the completion cap, and bodies
// landing near 700 words); splitting it keeps every call's reply short enough
// to finish. A clean day is about 15 calls and 60-75k tokens, inside the
// 200k/day cap; rejected attempts are the main extra spend, so the brief
// states every measured limit explicitly.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PER_DAY = Math.min(Number(process.env.GUIDES_PER_DAY) || 5, 5);
// Optional: real Semrush / Search Console keywords live here, one per line.
const TARGETS = fs.existsSync('tools/keyword-targets.txt') ? fs.readFileSync('tools/keyword-targets.txt', 'utf8').trim() : '';

const DIR = 'content/guides';
const QUEUE_DIR = 'content/guide-queue';
const KEY = process.env.GROQ_API_KEY;
if (!KEY) {
  console.log('::error::GROQ_API_KEY repository secret is missing or empty. Add it under Settings > Secrets and variables > Actions.');
  throw new Error('Add the GROQ_API_KEY secret first.');
}
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

// --- Groq free-tier pacing ---------------------------------------------------
// FREE_TPM is Groq's published per-minute token ceiling for this model. Requests
// are sized and spaced to stay under TPM_BUDGET (8,000 minus headroom): the
// estimator uses 3.5 chars/token (a little pessimistic for English prose), the
// completion cap is trimmed so input estimate + cap fits the budget, successful
// calls reserve their full request size in a sliding 60-second window counted
// from when the call completed (dry runs showed Groq's TPM window runs from
// completion, not from request start), calls wait at least 65 seconds after
// the previous call completed as well as MIN_GAP_MS after it started, and no
// two calls start less than MIN_GAP_MS apart. Reasoning is held to 'low' and
// kept out of the reply because reasoning tokens also count against the request.
const FREE_TPM = 8000;
const TPM_BUDGET = 7600;
const MIN_GAP_MS = 15000;
const MAX_RETRIES = 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const estimateTokens = (text) => Math.ceil(String(text).length / 3.5);
const callWindow = []; // { at: completion time, reserve } for successful calls in the last minute
let lastCallAt = 0;
let lastCompletedAt = 0;

async function waitForSlot(reserve) {
  for (;;) {
    const now = Date.now();
    while (callWindow.length && now - callWindow[0].at >= 60000) callWindow.shift();
    let wait = 0;
    if (lastCallAt && now - lastCallAt < MIN_GAP_MS) wait = Math.max(wait, MIN_GAP_MS - (now - lastCallAt));
    if (lastCompletedAt && now - lastCompletedAt < 65000) wait = Math.max(wait, 65000 - (now - lastCompletedAt));
    const used = callWindow.reduce((sum, c) => sum + c.reserve, 0);
    if (callWindow.length && used + reserve > TPM_BUDGET) {
      wait = Math.max(wait, 60000 - (now - callWindow[0].at) + 500);
    }
    if (!wait) return;
    console.log(`Groq pacing: waiting ${Math.ceil(wait / 1000)}s before the next call (window ${used} + this request ${reserve} tokens, budget ${TPM_BUDGET}/${FREE_TPM} per minute)`);
    await sleep(wait);
  }
}

function retryAfterSeconds(res, bodyText) {
  const header = res.headers?.get?.('retry-after');
  if (header) {
    const asNumber = Number(header);
    if (Number.isFinite(asNumber)) return asNumber;
    const asDate = Date.parse(header);
    if (!Number.isNaN(asDate)) return Math.max(0, (asDate - Date.now()) / 1000);
  }
  const match = String(bodyText || '').match(/try again in ([\d.]+)\s*s/i);
  return match ? Number(match[1]) : null;
}

// One Groq chat call with sizing, pacing and retries; returns the reply text.
// With json:true the reply is requested as a JSON object and a validation
// failure (usually a reply cut off by the completion cap) retries compactly.
async function callGroq(prompt, { completionCap = 4096, json = true } = {}) {
  const estInput = estimateTokens(prompt);
  let max_completion_tokens = Math.min(completionCap, TPM_BUDGET - estInput);
  if (max_completion_tokens < 512) {
    const detail = `${MODEL}: prompt too large for the free tier (about ${estInput} input tokens, leaving ${Math.max(max_completion_tokens, 0)} of the ${TPM_BUDGET}-token per-minute budget for the reply)`;
    console.log(`::error::No Groq model answered: ${detail}`);
    throw new Error(`No Groq model answered (${detail}).`);
  }
  let reserve = estInput + max_completion_tokens;
  let effectivePrompt = prompt;
  let shrunkFor413 = false;
  let compactRetry = false;
  const failures = [];
  for (let retry = 0; retry <= MAX_RETRIES; retry++) {
    await waitForSlot(reserve);
    const startedAt = Date.now();
    lastCallAt = startedAt;
    let res;
    try {
      res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
        body: JSON.stringify({
          model: MODEL,
          messages: [{ role: 'user', content: effectivePrompt }],
          max_completion_tokens,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
          reasoning_effort: 'low',
          include_reasoning: false,
        }),
        signal: AbortSignal.timeout(180000),
      });
    } catch (e) {
      failures.push(`network: ${e.message}`);
      if (retry === MAX_RETRIES) break;
      const waitMs = Math.min(60000, 5000 * 2 ** retry);
      console.log(`Groq call failed (${e.message}); retrying in ${waitMs / 1000}s`);
      await sleep(waitMs);
      continue;
    }
    const remainingTokens = res.headers?.get?.('x-ratelimit-remaining-tokens');
    const remainingRequests = res.headers?.get?.('x-ratelimit-remaining-requests');
    if (remainingTokens != null || remainingRequests != null) {
      console.log(`Groq quota: ${remainingTokens} tokens left this minute, ${remainingRequests} requests left today (this request reserved about ${reserve})`);
    }
    if (res.ok) {
      lastCompletedAt = Date.now();
      callWindow.push({ at: lastCompletedAt, reserve });
      let data;
      try {
        data = await res.json();
      } catch (e) {
        failures.push(`${MODEL}: unreadable response (${e.message})`);
        break;
      }
      const text = data.choices?.[0]?.message?.content || '';
      if (!text) { failures.push(`${MODEL}: empty candidate (finish: ${data.choices?.[0]?.finish_reason || 'unknown'})`); break; }
      return text;
    }
    const body = await res.text().catch(() => '');
    let failedGenerationChars = 0;
    try {
      const failed = JSON.parse(body)?.error?.failed_generation;
      if (typeof failed === 'string') failedGenerationChars = failed.length;
    } catch { /* error bodies are not always JSON; the slice below still logs */ }
    const detail = `${MODEL}: ${res.status} ${body.replace(/\s+/g, ' ').slice(0, 600)}${failedGenerationChars ? ` [failed_generation: ${failedGenerationChars} chars]` : ''}`;
    failures.push(detail);
    if (res.status === 413) {
      // One request alone is over the per-minute token limit. Resending it
      // unchanged can never succeed, but Groq's message states how many
      // tokens it counted (Requested), so shrink the completion cap by the
      // overflow over a 7,000-token target and retry once on Groq's own count.
      const requested = Number((body.match(/Requested (\d+)/i) || [])[1]) || reserve;
      const overflow = requested - 7000;
      if (!shrunkFor413 && retry < MAX_RETRIES && overflow > 0 && max_completion_tokens - overflow >= 1024) {
        shrunkFor413 = true;
        max_completion_tokens -= overflow;
        reserve = estInput + max_completion_tokens;
        console.log(`::warning::Groq 413: requested ${requested} tokens; retrying with max_completion_tokens=${max_completion_tokens}`);
        continue;
      }
      console.log(`::error::Groq refused this request as too large for the free ${FREE_TPM} tokens/min limit (requested ${requested}, estimated ${reserve}); see the daily-guide pacing notes in tools/daily-guide.mjs`);
      throw new Error(`No Groq model answered (${detail}; requested ${requested} tokens exceeds the ${FREE_TPM} TPM single-request limit).`);
    }
    if (res.status === 400 && /json_validate_failed|Failed to generate JSON/i.test(body)) {
      // The reply was cut off mid-object (reasoning plus a long body can eat
      // the completion cap) or otherwise failed JSON validation. Retry with
      // a compactness instruction; a fresh roll usually finishes the object.
      if (retry === MAX_RETRIES) break;
      if (!compactRetry) {
        compactRetry = true;
        effectivePrompt = `${prompt}\nKeep the reply compact: aim for the shorter end of every length range so the JSON object completes.`;
      }
      const waitSeconds = Math.min(60, 5 * 2 ** retry);
      console.log(`::warning::Groq 400 json_validate_failed (attempt ${retry + 1}, failed_generation ${failedGenerationChars} chars); waiting ${waitSeconds}s and retrying compactly`);
      await sleep(waitSeconds * 1000 + 500);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      console.log('::error::Groq rejected the API key. Check that the GROQ_API_KEY repository secret holds a current key from console.groq.com.');
      throw new Error(`No Groq model answered (${detail}).`);
    }
    if (res.status === 429 || res.status === 502 || res.status === 503) {
      if (retry === MAX_RETRIES) break;
      let waitSeconds = retryAfterSeconds(res, body);
      if (waitSeconds == null) waitSeconds = Math.min(60, 5 * 2 ** retry);
      if (waitSeconds > 1200) {
        failures.push(`retry-after ${Math.round(waitSeconds)}s is too long to wait out in this run`);
        break;
      }
      console.log(`Groq ${res.status} (attempt ${retry + 1}); waiting ${Math.ceil(waitSeconds)}s before retrying`);
      await sleep(Math.ceil(waitSeconds * 1000) + 500);
      continue;
    }
    break;
  }
  const detail = failures.join(' | ') || 'no response';
  console.log(`::error::No Groq model answered: ${detail}`);
  throw new Error(`No Groq model answered (${detail}).`);
}

// JSON caller over callGroq: parses the reply object (code fences stripped if
// the model added them despite json_object mode).
async function ask(prompt, completionCap = 4096) {
  const text = await callGroq(prompt, { completionCap, json: true });
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  } catch (e) {
    const detail = `${MODEL}: bad JSON (${e.message})`;
    console.log(`::error::No Groq model answered: ${detail}`);
    throw new Error(`No Groq model answered (${detail}).`);
  }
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
const queueGuides = fs.existsSync(QUEUE_DIR)
  ? fs.readdirSync(QUEUE_DIR).filter((f) => f.endsWith('.md')).map((f) => {
      const text = fs.readFileSync(`${QUEUE_DIR}/${f}`, 'utf8');
      return { slug: f.slice(0, -3), text, body: bodyOf(text), title: (text.match(/^# (.+)$/m) || [])[1] || f.slice(0, -3).replace(/-/g, ' ') };
    })
  : [];
const allGuides = [...guides, ...queueGuides];
const slugs = new Set(guides.map((g) => g.slug));
const allSlugs = new Set(allGuides.map((g) => g.slug));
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
  // Messages name the offending value: the retry prompt quotes them back to
  // the model, and a dry run's ::warning:: annotations are how a failed day
  // is diagnosed. The thresholds themselves are unchanged.
  if (!/^[a-z0-9]+(-[a-z0-9]+){2,9}$/.test(g.slug || '') || allSlugs.has(g.slug) || mergedAway.has(g.slug)) out.push(`slug "${g.slug}" is invalid, taken, or redirects away`);
  if (!g.title || g.title.length > 59) out.push(`title must be under 60 characters (got ${String(g.title || '').length}: "${g.title}")`);
  const kw = String(g.primaryKeyword || '').trim().toLowerCase();
  if (!kw || allGuides.some((x) => x.text.toLowerCase().includes(`primary_keyword: ${kw}\n`))) out.push(`primary keyword "${kw}" is missing or already used`);
  if (!g.description || g.description.length > 154) out.push(`description must be under 155 characters (got ${String(g.description || '').length})`);
  if (!g.label || !String(g.label).trim()) out.push('label is required');
  if (!g.imageAlt || !String(g.imageAlt).trim()) out.push('imageAlt is required');
  if (!types.includes(g.type)) out.push(`type must be copied exactly from the catalogue types list (got "${g.type}")`);
  if (!Array.isArray(g.keywords) || g.keywords.length < 6 || g.keywords.length > 9 || g.keywords.some((k) => !String(k).trim())) out.push(`need 6 to 9 keywords (got ${Array.isArray(g.keywords) ? g.keywords.length : typeof g.keywords})`);
  const n = words(body).length;
  if (n < 1000) out.push(`body is under 1000 words (got ${n}), add real substance`);
  if (n > 1500) out.push(`body is over 1500 words (got ${n}), cut it down`);
  const sections = (body.match(/^## /gm) || []).length;
  if (sections < 4 || sections > 8) out.push(`need 4 to 8 sections (got ${sections})`);
  if (/^# /m.test(body)) out.push('body must not repeat the H1');
  if (/^\s*## /.test(body)) out.push('body must open with the direct answer, not a heading');
  if (!/^## .*(mistake|avoid|error)/im.test(body)) out.push('need a common-mistakes section');
  if (!Array.isArray(g.faq) || g.faq.length < 5 || g.faq.length > 6 || g.faq.some((f) => !f.q || !f.a)) out.push(`need 5 or 6 FAQs as {"q","a"} objects (got ${Array.isArray(g.faq) ? `${g.faq.length} entries, keys: ${g.faq.map((f) => Object.keys(f || {}).join('+')).join(', ')}` : typeof g.faq})`);
  if (!Array.isArray(g.related) || g.related.length < 3 || g.related.length > 5 || g.related.some((s) => !slugs.has(s))) {
    const invalid = Array.isArray(g.related) ? g.related.filter((s) => !slugs.has(s)) : [];
    out.push(`need 3 to 5 related slugs copied exactly from the existing guides list (got ${Array.isArray(g.related) ? JSON.stringify(g.related) : typeof g.related}${invalid.length ? `; not in the list: ${invalid.join(', ')}` : ''})`);
  }
  if (/https?:|\]\(/.test(body)) out.push('no links in the body');
  const bannedHit = body.match(BANNED) || all.match(BANNED);
  if (bannedHit) {
    const source = body.includes(bannedHit[0]) ? body : all;
    const at = source.indexOf(bannedHit[0]);
    const context = source.slice(Math.max(0, at - 45), at + bannedHit[0].length + 45).replace(/\s+/g, ' ').trim();
    out.push(`contains a price, frequency claim or unsupported claim (matched "${bannedHit[0]}" in "...${context}..."; remove or reword that phrase)`);
  }
  const t = titleSet(g.title || '');
  const close = allGuides.find((x) => overlap(t, titleSet(x.title)) >= 0.45);
  if (close) out.push(`title too close to ${close.slug}`);
  const s = shingles(body);
  const copy = allGuides.find((x) => overlap(s, shingles(x.body)) >= 0.12);
  if (copy) out.push(`body repeats ${copy.slug}`);
  return out;
}

const BANNED_WORDS = 'best, usually, most people, most buyers, most shoppers, most common, in most cases, most return, guarantee, cheapest, cure, hypoallergenic, sustainable, we tested, our testing, studies show, according to a survey, according to a study';
// The model reliably reaches for a few of these phrases ("the best way...",
// "usually...") even when the list above is in the prompt, and a retry that
// only names the matched word still failed on "best" in dry runs 51748418825
// and 51763949838. Name the trap phrases with replacements instead.
const BANNED_TRAPS = 'Trap phrases to avoid by rewriting them: "the best way" becomes "a good way"; "best for" becomes "good for"; "usually" is deleted or replaced with what to check; "most common" becomes "common" only if it names something the reader can verify, otherwise cut it; "guarantee" becomes "check whether" phrased as the reader\'s own check.';

// Call 1 of 2: everything except the long body. A small JSON reply finishes
// comfortably inside the completion cap, and the outline it returns becomes
// the section list for the body call.
const metaBrief = () => `You plan a guide for RangOutlet, a shop for Indian clothing, textiles and accessories. Readers are in the US.
Pick ONE buyer question that no existing guide answers, then return the guide's metadata, FAQs and section outline (another writer will draft the body from your outline). Plain, concrete topics; never invent experience, testing, cultural rules, prices, stock, health effects or product details.
${TARGETS ? `Prefer a topic that answers one of these real search queries, if not already covered:\n${TARGETS}` : ''}
Never use these words or patterns anywhere in the JSON: ${BANNED_WORDS}. ${BANNED_TRAPS} Never give prices, currency amounts, percentages or stock levels.
Catalogue types (copy ONE of these EXACTLY as written for the "type" field, character for character): ${types.join(' | ')}
Existing guides (slug: title):
${guides.map((g) => `${g.slug}: ${g.title}`).join('\n')}
Hard limits, all measured automatically: "slug" is new (not any slug above), lowercase words joined by hyphens; "title" at most 55 characters and not a near-copy of any title above; "description" at most 150 characters; "primaryKeyword" is one short buyer phrase not already used as another guide's keyword; "keywords" is an array of 6 to 9 short phrases; "faq" is an array of EXACTLY 5 objects, each {"q": "...", "a": "..."} (short answers, each under 45 words); "related" is an array of 3 to 5 bare slugs copied EXACTLY from the Existing guides list above (for example fit-and-stitching), never URLs and never titles; "outline" is an array of 5 to 7 short section headings (plain text, no "##"), one of them containing the word Mistakes or Avoid.
Return JSON only: {"slug","title","description","label","type","primaryKeyword","keywords":[6 to 9 phrases],"imageAlt","faq":[{"q","a"} exactly 5],"related":[3 to 5 bare existing slugs],"outline":[5 to 7 headings]}`;

// Call 2 of 2: the body alone, as plain markdown text (not JSON), so its
// length is not squeezed by JSON structure or the other fields.
const bodyBrief = (meta, outline, errors) => `You write the body of a RangOutlet guide for US readers. Plain, concrete, first-rate advice; never invent experience, testing, cultural rules, prices, stock, health effects or product details. Say what the reader should verify.
Guide title: ${meta.title}
Use these section headings EXACTLY, in this order, each written as "## " followed by the heading:${outline.length ? `\n${outline.map((h) => `- ${h}`).join('\n')}` : ' (none supplied; choose 6 headings yourself, one containing the word Mistakes or Avoid)'}
Write 1250 to 1400 words in total (count carefully; under 1000 words is rejected). Open with a short direct answer paragraph before the first heading: no heading first, no H1, no links, no URLs, no code fences. Each section needs real substance, not padding.
Never use these words or patterns anywhere: ${BANNED_WORDS}. ${BANNED_TRAPS} Never give prices, currency amounts, percentages or stock levels.
${errors.length ? `Your last draft was rejected: ${errors.join('; ')}. Fix this.\n` : ''}Return only the markdown body text.`;

async function writeOne() {
  let guide, errors = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const meta = await ask(errors.length ? `${metaBrief()}\nYour last draft was rejected: ${errors.join('; ')}. Fix this.` : metaBrief(), 3072);
    const outline = Array.isArray(meta.outline) ? meta.outline.map((h) => String(h).replace(/^#+\s*/, '').trim()).filter(Boolean) : [];
    const bodyText = await callGroq(bodyBrief(meta, outline, errors), { completionCap: 6000, json: false });
    const body = bodyText.trim().replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/, '').trim();
    guide = { slug: meta.slug, title: meta.title, description: meta.description, label: meta.label, type: meta.type, primaryKeyword: meta.primaryKeyword, keywords: meta.keywords, imageAlt: meta.imageAlt, body, faq: meta.faq, related: meta.related };
    errors = problems(guide);
    if (!errors.length) {
      const review = await ask(`You are a strict editor. Fail this guide if any claim is likely false, unsafe or invented, if it carries frequency claims without evidence, if it is padded or generic, or if it mostly duplicates one of these titles: ${guides.map((g) => g.title).join('; ')}
Return JSON only: {"pass":true|false,"reason":""}
GUIDE: ${JSON.stringify(guide)}`, 2048);
      if (review.pass === true) break;
      errors = [`editor: ${review.reason}`];
    }
    console.log(`::warning::Attempt ${attempt} rejected: ${errors.join('; ')}`);
  }
  if (errors.length) return false;

  const one = (s) => String(s).replace(/\s+/g, ' ').trim();
  const faq = guide.faq.map((f) => ({ q: one(f.q), a: one(f.a) }));
  const links = guide.related.map((s) => `[${titles.get(s)}](/guides/${s})`).join(', ');
  const schema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  const file = `${QUEUE_DIR}/${guide.slug}.md`;
  fs.writeFileSync(file, `---
status: draft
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
    console.log(`::warning::Removed /guides/${guide.slug}: repository tests failed: ${tail.replace(/\s+/g, ' ').slice(0, 600)}`);
    return false;
  }
  allSlugs.add(guide.slug);
  const added = { slug: guide.slug, title: guide.title, text: fs.readFileSync(file, 'utf8'), body: bodyOf(fs.readFileSync(file, 'utf8')) };
  allGuides.push(added);
  console.log(`Queued /guides/${guide.slug}`);
  return true;
}

let written = 0;
for (let tries = 0; written < PER_DAY && tries < PER_DAY * 2; tries++) {
  try { if (await writeOne()) written++; }
  catch (e) {
    console.log(`Skipped: ${e.message}`);
    console.log(`::warning::daily-guide skipped an attempt: ${e.message}`);
    if (/No Groq model answered/.test(e.message)) break;
  }
}
console.log(`${written} of ${PER_DAY} guides passed today.`);
if (!written && !process.env.ALLOW_EMPTY) {
  console.log(`::error::Daily guide produced no guides today (${written}/${PER_DAY}). The run fails so the day is visible.`);
  process.exitCode = 1;
}
