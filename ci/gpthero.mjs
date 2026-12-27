import { boxes, faults, open, say, shot } from "./lib.mjs";
import { mkdirSync } from "node:fs";
mkdirSync("out", { recursive: true });
const base = "http://127.0.0.1:3100", hosted = "http://127.0.0.1:3101";
const pages = ["/", "/ai-vision", "/how-it-works", "/pricing", "/scan", "/plagiarism-checker/scan", "/dashboard", "/dashboard/scans", "/dashboard/settings/account", "/grammar-check/editor", "/authorship/write", "/expert-feedback/review", "/expert-feedback/grade", "/replay", "/no-such-page"];
const browser = await open();
let sent = null;
async function tab(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.route("https://publikhq.com/**", (r) => { if (!r.request().url().endsWith("/api/report")) return r.abort(); sent = { body: r.request().postDataBuffer().toString(), auth: r.request().headers().authorization }; return r.fulfill({ json: { ok: true }, headers: { "access-control-allow-origin": "*" } }); });
  return page;
}
for (const [size, width, height] of [["s", 320, 640], ["s375", 375, 740], ["m", 800, 700], ["w", 1280, 800]]) {
  const page = await tab(width, height);
  for (const [at, path] of [...pages.map((p) => [base, p]), [hosted, "/dashboard"], [hosted, "/"]]) {
    const name = `${at === hosted ? "signin" : ""}${path.replace(/\//g, "_") || "_"}`;
    await page.goto(at + path, { waitUntil: "load" }); await page.waitForTimeout(2600);
    await boxes(page, `${size} ${name}`);
    if (name.startsWith("signin")) console.log(`SIGNIN ${size} ${name}: card=${await page.getByTestId("publik-gate").count()} headerSignIn=${await page.getByTestId("header-sign-in").count()}`);
    if (size === "s" || size === "w") await shot(page, `${size}-${name}`);
  }
  await page.close();
}
for (const [size, width, height] of [["s", 320, 640], ["w", 1280, 800]]) {
  const page = await tab(width, height);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/scan`); await page.goto(`${base}/`); await page.waitForTimeout(1500);
  const box = page.locator("textarea, [contenteditable=true]").first();
  if (await box.count()) await box.fill("PRIVATE-PASTE my secret essay about Anna").catch(() => {});
  await page.locator("header publik-report button").first().click();
  await page.locator("publik-report textarea").fill("The scan button did nothing on my phone.");
  await page.waitForTimeout(400);
  await shot(page, `${size}-report`);
  sent = null;
  await page.getByRole("button", { name: "Send Report" }).click();
  await page.getByText("Report sent").waitFor({ timeout: 10000 });
  const b = sent.body;
  say(/name="appSlug"\r\n\r\ngpthero\r\n/.test(b) && /name="appVersion"\r\n\r\n0\.1\.1\r\n/.test(b) && /name="platform"\r\n\r\nweb\r\n/.test(b) && !sent.auth && !b.includes("PRIVATE-PASTE"), `${size} send: slug, version, web, no key, no pasted text`);
  console.log(b.split("\r\n").filter((l) => /^GPTHero|^Pages|^Messages/.test(l)).join(" / "));
  say(!errors.length, `${size} no script errors ${errors.join(" | ")}`);
  await page.close();
}
// The menu under 1280px has no old link, and the keyboard reaches the button.
const page = await tab(375, 740);
await page.goto(`${base}/`); await page.waitForTimeout(800);
await page.locator("header publik-report button").first().focus(); await page.keyboard.press("Enter");
say(await page.getByRole("dialog", { name: "Report a Bug" }).isVisible(), "Enter opens the page");
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
say((await page.getByRole("dialog", { name: "Report a Bug" }).count()) === 0, "Escape closes it");
await page.getByRole("button", { name: "Open menu" }).click(); await page.waitForTimeout(400);
say((await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Report a bug" }).count()) === 0, "the menu has no old link");
await shot(page, "s-menu");
await browser.close();
console.log(`FAULTS ${faults.length}`); process.exit(faults.length ? 1 : 0);
