// 320px horizontal-overflow check for /guides and every published guide page.
// Needs a browser, which is not in the repository. Install it OUTSIDE the
// checkout: an in-repo `npm install --no-save` rewrote node_modules and broke
// the test suite once already. From a scratch directory:
//   mkdir -p /tmp/browsercheck && cd /tmp/browsercheck
//   npm init -y && npm i @sparticuz/chromium puppeteer-core
//   cp <repo>/release/guide-cleanup/check-320.mjs .
//   node -e "require('/tmp/browsercheck/node_modules/@sparticuz/chromium/build/lambdafs.js').inflate('/tmp/browsercheck/node_modules/@sparticuz/chromium/bin/al2023.tar.br')"   # once
//   cd <repo> && npm start &    # tools/preview.js, http://localhost:3000
//   LD_LIBRARY_PATH=/tmp/al2023/lib FONTCONFIG_PATH=/tmp/fonts \
//     node /tmp/browsercheck/check-320.mjs
// Exits non-zero if any page scrolls sideways at a 320px viewport or reports a
// doubled opening paragraph.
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
