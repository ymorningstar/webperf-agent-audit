// Capture the generated HTML report with Playwright. Run after `npm run audit:demo`.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const report = resolve(process.argv[2] ?? "reports/atlas.html");
const outDir = resolve(process.argv[3] ?? "reports/gif-frames");
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: process.env.WEBPERF_BROWSER ?? "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(report).href, { waitUntil: "load" });
await page.waitForTimeout(500);

let index = 0;
async function shot(label) {
  index += 1;
  const file = resolve(outDir, `frame-${String(index).padStart(2, "0")}.png`);
  await page.screenshot({ path: file, type: "png" });
  console.log(`shot ${index}: ${label}`);
}

await shot("budget overview");
await page.evaluate(() => window.scrollTo(0, 520));
await page.waitForTimeout(300);
await shot("budget checks");
await page.evaluate(() => window.scrollTo(0, 1050));
await page.waitForTimeout(300);
await shot("blocking and unused JS");
await page.evaluate(() => window.scrollTo(0, 1550));
await page.waitForTimeout(300);
await shot("network waterfall");
await page.evaluate(() => window.scrollTo(0, 2100));
await page.waitForTimeout(300);
await shot("findings");
await page.locator('#filters button[data-filter="error"]').click();
await page.waitForTimeout(250);
await shot("errors only");
await page.locator('#filters button[data-filter="warn"]').click();
await page.waitForTimeout(250);
await shot("warnings only");
await page.locator('#filters button[data-filter="all"]').click();
await page.waitForTimeout(250);
await shot("all findings");
await page.evaluate(() => window.scrollTo(0, 2600));
await page.waitForTimeout(300);
await shot("diagnostics");
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(350);
await shot("report summary");
await page.evaluate(() => window.scrollTo(0, 2100));
await page.waitForTimeout(250);
await shot("findings revisited");
await page.locator('#filters button[data-filter="info"]').click();
await page.waitForTimeout(250);
await shot("informational findings");
await page.locator('#filters button[data-filter="all"]').click();
await page.waitForTimeout(250);
await shot("full report");
await page.evaluate(() => window.scrollTo(0, 700));
await page.waitForTimeout(250);
await shot("first paint resources");

await browser.close();
console.log(`captured ${index} frames in ${outDir}`);
