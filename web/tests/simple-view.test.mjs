// Report 22e4c195: "humanizing it is complicated". The humanizer shows "Working" and then the new text. The rounds, the
// scores and the versions wait behind "Show details".
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import ts from "typescript";

const base = import.meta.url;
registerHooks({
  resolve(specifier, context, next) {
    if (/^next\/[\w-]+$/.test(specifier)) return next(`${specifier}.js`, context);
    if (!/^(@\/|\.)/.test(specifier) || context.parentURL.includes("node_modules")) return next(specifier, context);
    const [path, query = ""] = specifier.split("?");
    const url = path.startsWith("@/") ? new URL(`../${path.slice(2)}`, base) : new URL(path, context.parentURL);
    const end = ["", ".tsx", ".ts", "/index.ts"].find((e) => /\.\w+$/.test(url.href + e) && existsSync(new URL(url.href + e)));
    return { url: url.href + end + (query && `?${query}`), shortCircuit: true };
  },
  load(url, context, next) {
    if (url.startsWith("data:") || url.includes("node_modules") || !/\.(tsx?|json)(\?|$)/.test(url)) return next(url, context);
    // These tests render on the server: the humanizer run must show there too.
    const source = readFileSync(new URL(url), "utf8").replace("subscribe, getRun, () => null", "subscribe, getRun, getRun");
    if (/\.json(\?|$)/.test(url)) return { format: "module", source: `const json = ${source}; export default json; export const { version } = json;`, shortCircuit: true };
    const compilerOptions = { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});

const map = new Map();
const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
Object.assign(globalThis, { window: { localStorage: storage, sessionStorage: storage, addEventListener() {}, removeEventListener() {} }, localStorage: storage, sessionStorage: storage });

const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { ToastProvider } = await import("../components/ui/toast.tsx");
const { ResultView } = await import("../components/scan/result-view.tsx");
const { HumanizePanel } = await import("../components/scan/humanize-panel.tsx");
const { EngineError } = await import("../lib/scan/types.ts");
const run = await import("../lib/scan/humanizer-run.ts");

const ORIGINAL = "The old words of a person.";
const html = (el) => renderToString(createElement(AppRouterContext.Provider, { value: {} }, createElement(ToastProvider, null, el))).replace(/<!-- -->/g, "");
const words = (page) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const panel = (props) => html(createElement(HumanizePanel, { run: run.getRun(), cost: null, onNew() {}, ...props }));
/** The result page. What is hidden is taken out. */
const page = () => {
  const document = { ai_probability: 0.9, class: "ai", class_probabilities: { human: 0, mixed: 0.1, ai: 0.9 }, confidence: "high", result_message: "AI", ai_share: 1 };
  const all = html(createElement(ResultView, { text: ORIGINAL, result: { document, sentences: [], paragraphs: [] }, onRescan() {} }));
  const [doc, aside] = [/<section[^>]*aria-label="Document".*?<\/section>/s.exec(all)[0], /<aside.*<\/aside>/s.exec(all)[0]];
  return { doc: words(doc), marks: /data-mark-id/.test(doc), oldResult: !/<div class="contents" hidden="">.*Advanced scan/s.test(aside) };
};
const settled = async () => {
  while (run.getRun().status === "running") await new Promise((r) => setTimeout(r, 1));
};
/** Each round changes the text. `cls`: what every AI check says. */
const engine = (cls) => async (req) => {
  if (req.step === "scan") return { ...req, class: cls, ai_probability: cls === "human" ? 0.1 : 0.9 };
  if (req.step === "review") return { ...req, changed: false, points_total: 8, points_kept: 8 };
  return { ...req, text: `New words ${req.round}.`, changed: req.step === "sweep", ai_probability: 0.1 };
};
const DETAILS = /Round \d|Versions|Sentence sweep|Claude review|AI chance|Undo|\d%/;
beforeEach(() => {
  run.clearRuns();
  map.clear();
});

test("while it works: Working, the step in few words, the time, Pause and Stop. The text of the person stays", async () => {
  let answer;
  run.startRun({ original: ORIGINAL, stepFn: (req) => (req.step === "scan" ? new Promise((r) => (answer = r)) : engine("human")(req)) });
  while (!answer) await new Promise((r) => setTimeout(r, 1));
  assert.match(words(panel()), /Working 0 s Show details .*Checking if the new text reads as human Pause Stop/);
  assert.doesNotMatch(words(panel()), DETAILS);
  assert.match(panel(), /<button[^>]*aria-expanded="false"[^>]*>Show details/);
  const live = /<div role="status".*?<\/div>/s.exec(panel())[0];
  assert.match(words(live), /Working\. Checking if/);
  assert.doesNotMatch(live, /humanize-time/, "the live region does not talk each second");
  assert.match(page().doc, /The old words of a person/);
  assert.doesNotMatch(page().doc, /New words/);
  run.stopRun();
});

test("the end: the new text first, then the result, and Copy this text", async () => {
  run.startRun({ original: ORIGINAL, stepFn: engine("human") });
  await settled();
  assert.match(words(panel()), /Finished Show details New words 1\. Your new text passed the AI check Copy this text/);
  assert.doesNotMatch(words(panel()), DETAILS);
  const { doc, marks, oldResult } = page();
  assert.match(doc, /Your new text passed the AI check New words 1\./);
  assert.deepEqual([marks, oldResult], [false, false], "no marked changes, and not the result of the old text");
});

test("a text that did not pass is never said to pass", async () => {
  for (const cls of ["ai", "mixed"]) {
    run.startRun({ original: ORIGINAL, stepFn: engine(cls) });
    await settled();
    assert.match(words(panel()), /Waiting for you .*still reads as (partly )?AI after 3 rounds\. .*Go on/);
    assert.match(page().doc, /The humanizer waits for you/, "the document promises no new text while nothing runs");
    run.stopNow();
    for (const said of [words(panel()), page().doc]) {
      assert.match(said, /This text did not pass the AI check/);
      assert.doesNotMatch(said, /\bpassed\b/);
    }
    assert.match(words(panel()), cls === "ai" ? /It still reads as AI\. .*Meaning not checked\./ : /It still reads as partly AI\./);
  }
  // Stopped before the first AI check: nobody knows it.
  run.startRun({ original: ORIGINAL, stepFn: async (req) => (req.step === "scan" ? new Promise(() => {}) : engine("ai")(req)) });
  while (run.getRun().step !== "scan") await new Promise((r) => setTimeout(r, 1));
  run.stopRun();
  assert.match(words(panel()), /This text has no AI check yet .*Scan this version/);
  // "passed" belongs to the version that shows, not to the run.
  run.startRun({ original: ORIGINAL, stepFn: engine("human") });
  await settled();
  run.undo();
  assert.match(words(panel()), /This is your original text/);
  assert.doesNotMatch(words(panel()), /\bpassed\b/);
});

test("a meaning problem that Claude did not repair shows with its words, without a press", async () => {
  const problems = ["Missing: the price is 40 dollars", "The number 12 is missing."];
  const stepFn = async (req) => (req.step === "review" ? { ...req, changed: false, lost: problems, points_total: 8, points_kept: 6 } : engine("human")(req));
  const said = /Claude still found a problem\. Missing: the price is 40 dollars The number 12 is missing\. Copy this text/;
  run.startRun({ original: ORIGINAL, stepFn });
  await settled();
  assert.match(words(panel()), said);
  run.undo();
  assert.doesNotMatch(words(panel()), /40 dollars/, "they belong to the version that Claude read");
  // The same in a part of a long text.
  run.startRun({ original: Array.from({ length: 12 }, (_, i) => `Part ${i}. ${"Many old words of a person. ".repeat(50)}`).join("\n\n"), stepFn });
  await settled();
  assert.ok(run.getRun().parts.length > 1);
  assert.match(words(panel()), /Claude still found a problem\. .*Missing: the price is 40 dollars/);
});

test("when the original stays the best text, the page does not call it a new text", async () => {
  // Round 1 finds nothing better. The rounds after it make the text worse.
  const stepFn = async (req) => {
    if (req.step === "scan") return { ...req, class: "ai", ai_probability: req.round > 1 ? 0.95 : 0.8 };
    return { ...req, text: req.round > 1 ? `Worse words ${req.round}.` : req.text, changed: req.round > 1, ai_probability: 0.1 };
  };
  run.startRun({ original: ORIGINAL, stepFn });
  await settled();
  run.stopNow();
  assert.match(words(panel()), /The old words of a person\. This text did not pass the AI check GPTHero found no better text\. Your text is not changed\./);
  assert.match(panel(), /aria-label="Your original text"/);
});

test("an error, no credit and the daily limit say what to do, and Stop stays", async () => {
  const fails = [
    ["insufficient_credit", "", /Your balance is too low to go on .*Add credit to your publik balance, then press Try again\./],
    ["daily_cap_reached", "", /Stopped by the daily limit .*Then press Try again\./],
    ["sign_in_required", "", /Sign in to go on Sign in with publik, then press Try again\./],
    ["llm_failed", "The model did not answer.", /Stopped by an error The model did not answer\./],
  ];
  for (const [code, message, said] of fails) {
    const stepFn = async (req) => {
      if (req.step === "scan") throw new EngineError(402, code, message);
      return engine("ai")(req);
    };
    run.startRun({ original: ORIGINAL, stepFn });
    await settled();
    assert.match(words(panel()), said);
    assert.match(words(panel()), /Or press Stop to get the best version so far\. Try again Stop/);
    assert.doesNotMatch(words(panel()), DETAILS);
  }
});

test("Show details shows all as before, and the choice stays until the next sign-out", async () => {
  const view = await import("../lib/scan/humanizer-view.ts");
  let loads = 0;
  const shown = async () => {
    const { useDetails } = await import(`../lib/scan/humanizer-view.ts?reload=${loads++}`);
    return renderToString(createElement(() => (useDetails() ? "open" : "closed")));
  };
  run.startRun({ original: ORIGINAL, stepFn: engine("human") });
  await settled();
  assert.equal(await shown(), "closed");
  view.showDetails(true);
  assert.match(panel(), /<button[^>]*aria-expanded="true"[^>]*>Hide details/);
  assert.match(words(panel()), /Round 1 of 10 .*Human after 1 round .*Scan this version .*Versions .*Round 1 · sweep 1/);
  assert.equal(page().oldResult, true);
  assert.equal(await shown(), "open", "after a reload");
  map.set("gpthero:signed-out", "abc done");
  assert.equal(await shown(), "closed", "the next person");
  view.showDetails(true);
  assert.equal(await shown(), "open");
  view.showDetails(false);
  assert.equal(await shown(), "closed");
});
