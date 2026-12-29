// Report a Bug: the button is in every header and on the sign-in card. Run: node --test tests/*.test.mjs (in web/).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the module names GPTHero", () => {
  assert.ok(existsSync(new URL("../components/report/publik-report.js", import.meta.url)));
  assert.match(read("components/report/publik-report.js"), /const APP_SLUG = "gpthero"/);
});

test("each header and the sign-in card have the button", () => {
  for (const [file, count] of [
    ["components/site/header.tsx", 2],
    ["components/dashboard/topbar.tsx", 1],
    ["app/scan/page.tsx", 1],
    ["components/source-check/result-shell.tsx", 1],
    ["components/writing-studio/studio/studio.tsx", 1],
    ["components/writing-studio/review/grade-papers.tsx", 1],
    ["components/writing-studio/replay/report-pages.tsx", 1],
    ["components/writing-studio/replay/writing-report.tsx", 1],
    ["components/publik/publik-provider.tsx", 1],
    ["components/site/blocks/status-page.tsx", 1],
  ])
    assert.equal(read(file).match(/<BugButton\b/g)?.length ?? 0, count, file);
  assert.doesNotMatch(read("components/site/header.tsx"), /bugReport/);
});

test("no text of a person goes with a report", () => {
  const code = read("components/report/bug-button.tsx");
  assert.match(code, /errors: false/);
  assert.match(code, /platform: "web"/);
});

test("the onboarding step: on the pages of the app, after the sign-in, when nothing is busy", async () => {
  const code = read("components/report/bug-button.tsx");
  assert.match(code, /isStepPage\(path\) \? PublikReport\.step\(\{ ready: quiet \}\)/);
  assert.match(code, /state === "claimed" && !s\.framing && !document\.querySelector\('\[aria-busy="true"\]'\)/);
  const { isStepPage } = await import("../components/report/page-name.ts");
  for (const path of ["/dashboard", "/dashboard/scans/abc", "/scan", "/plagiarism-checker/scan"]) assert.ok(isStepPage(path), path);
  for (const path of ["/", "/pricing", "/plagiarism-checker", "/authorship/write", "/scanx"]) assert.ok(!isStepPage(path), path);
});

test("the report page asks for ideas and promises an answer", () => {
  assert.match(read("components/report/publik-report.js"), /What went wrong, or what is your idea\?/);
});
