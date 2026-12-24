// 320px horizontal-overflow check for /guides and every published guide page.
// Needs a browser, which is not in the repository:
//   npm i --no-save @sparticuz/chromium puppeteer-core
//   npm start &            (tools/preview.js, http://localhost:3000)
//   node release/guide-cleanup/check-320.mjs
// Exits non-zero if any page scrolls sideways at a 320px viewport or reports a
// page-level horizontal overflow.
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";

const origin = process.env.CHECK_ORIGIN || "http://localhost:3000";
const listed = (await (await fetch(origin + "/guides")).text())
  .match(/href="\/guides\/[a-z0-9-]+"/g)
  ?.map((tag) => tag.slice(6, -1)) ?? [];
const guides = [...new Set(["/guides", ...listed, ...process.argv.slice(2)])];

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  args: chromium.args,
  headless: "shell",
});
const page = await browser.newPage();
await page.setViewport({ width: 320, height: 568 });
const failures = [];
for (const path of guides) {
  const response = await page.goto(origin + path, { waitUntil: "networkidle0" });
  if (!response || response.status() !== 200) {
    failures.push(`${path}: HTTP ${response && response.status()}`);
    continue;
  }
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const outside = [...document.querySelectorAll("main *")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.right > 321 || box.left < -1;
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${el.className || ""}`);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      outside,
      doubledIntro: (() => {
        const hero = document.querySelector(".info-hero p");
        if (!hero) return false;
        const text = hero.textContent.trim();
        return (
          text.length > 80 && [...document.querySelectorAll(".guide-copy p")].some(
            (p) => p.textContent.trim() === text,
          )
        );
      })(),
    };
  });
  if (result.scrollWidth > 321)
    failures.push(`${path}: page scrolls sideways (${result.scrollWidth}px wide at 320px)`);
  if (result.doubledIntro) failures.push(`${path}: opening paragraph appears twice`);
  // Elements past the viewport edge are only informational: a container with
  // its own overflow can hold them without scrolling the page, which the
  // scrollWidth check above already rules out.
  if (result.outside.length) console.log(`note ${path}: beyond edge: ${result.outside.join(", ")}`);
  if (!failures.some((f) => f.startsWith(path + ":")))
    console.log(`ok  ${path} (${result.scrollWidth}px)`);
}
await browser.close();
if (failures.length) {
  console.error("FAIL");
  for (const failure of failures) console.error(" - " + failure);
  process.exit(1);
}
console.log(`all ${guides.length} pages fit a 320px viewport`);
