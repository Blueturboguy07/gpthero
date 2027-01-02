// Report f2b7bd91: "Humanizer" on the start page gave only the AI check, and a text that reads as human had no way to humanize.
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
    const source = readFileSync(new URL(url), "utf8");
    if (/\.json(\?|$)/.test(url)) return { format: "module", source: `const json = ${source}; export default json; export const { version } = json;`, shortCircuit: true };
    const compilerOptions = { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});

/** One browser tab: its storage, and an engine that finds AI writing (or does not answer). */
const map = new Map();
const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
Object.assign(globalThis, { window: { localStorage: storage, sessionStorage: storage, addEventListener() {}, removeEventListener() {} }, localStorage: storage, sessionStorage: storage });
const document = { ai_probability: 0.9, class: "ai", class_probabilities: { human: 0, mixed: 0.1, ai: 0.9 }, confidence: "high", result_message: "AI", ai_share: 1 };
let up = true;
globalThis.fetch = async () => (up ? Response.json({ document, sentences: [], paragraphs: [] }) : Response.json({ error: { code: "engine_unreachable", message: "no answer" } }, { status: 502 }));
beforeEach(() => {
  map.clear();
  up = true;
});

const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { ToastProvider } = await import("../components/ui/toast.tsx");
const { AiTab } = await import("../components/scan/ai-tab.tsx");
const { ScannerCard } = await import("../components/scan/scanner-card.tsx");
const { startHumanize } = await import("../components/scan/humanize-button.tsx");
const { HumanizePanel } = await import("../components/scan/humanize-panel.tsx");
const store = await import("../lib/scan/store.ts");
const run = await import("../lib/scan/humanizer-run.ts");
const { showDetails } = await import("../lib/scan/humanizer-view.ts");
let loads = 0;
/** The scan store after a reload of the page. */
const reloaded = () => import(`../lib/scan/store.ts?reload=${loads++}`);
const html = (el) => renderToString(createElement(AppRouterContext.Provider, { value: {} }, createElement(ToastProvider, null, el)));
const context = ({ cls = "ai", ...more } = {}) => ({ text: "A made-up text.", currentText: "A made-up text.", result: { document: { ...document, class: cls }, sentences: [], paragraphs: [] }, setMarks() {}, setTab() {}, activeMarkId: null, setActiveMarkId() {}, focusRange() {}, ...more });
const button = (page, id) => new RegExp(`<button[^>]*data-testid="${id}".*?</button>`).exec(page)?.[0].replace(/<[^>]*>/g, "");

test("the button of the card says what it does", () => {
  assert.equal(button(html(createElement(ScannerCard, { initialMode: "humanizer" })), "scan-button"), "Humanize");
  assert.equal(button(html(createElement(ScannerCard, {})), "scan-button"), "Scan");
});

test("each result has a way to humanize, also a text that reads as human", () => {
  for (const cls of ["ai", "mixed", "human"]) {
    assert.equal(button(html(createElement(AiTab, { ctx: context({ cls }) })), "humanize-button"), "Humanize this text", cls);
  }
});

test("an edited text: no rewrite of the old text starts", () => {
  const off = (ctx, id) => new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html(createElement(AiTab, { ctx })))[0].includes("disabled=\"\"");
  const edited = { currentText: "An edited text." };
  assert.equal(off(context({ currentText: " A made-up text.\n\n" }), "humanize-button"), false, "only spaces around it: the same text");
  const scanned = [];
  const onHumanizeEdited = () => scanned.push(edited.currentText);
  assert.equal(off(context(), "humanize-button"), false);
  assert.equal(off(context({ ...edited, onHumanizeEdited }), "humanize-button"), false, "/scan: one press");
  assert.equal(off(context(edited), "humanize-button"), true, "dashboard: Re-scan first");
  startHumanize({ text: "A made-up text.", edited: true, onHumanizeEdited });
  startHumanize({ text: "A made-up text.", edited: true });
  assert.deepEqual([scanned, run.getRun()], [["An edited text."], null]);
});

test("Humanize starts one rewrite after the check, also after a reload, and a scan starts none", async () => {
  await store.startScan({ text: "one", kind: "humanizer", humanize: true });
  const page = await reloaded();
  assert.equal(page.takeHumanize()?.text, "one");
  assert.equal(page.takeHumanize(), null, "one press, one rewrite");
  assert.equal((await reloaded()).takeHumanize(), null, "a later reload starts nothing");
  await store.startScan({ text: "two", kind: "humanizer", parentId: "x" }); // "Scan this version"
  assert.equal(store.takeHumanize(), null);
});

test("the check fails: nothing starts, and the press is not forgotten", async () => {
  up = false;
  await store.startScan({ text: "one", kind: "humanizer", humanize: true });
  assert.equal(store.takeHumanize(), null);
  assert.equal(store.getScan().humanize, true);
});

test("a reload during the check is no failed check: the scan goes on, and the rewrite still waits", async () => {
  const answer = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch"); // what Chrome gives for each open request of a page that goes away
  };
  const ended = store.startScan({ text: "one", kind: "humanizer", humanize: true });
  await new Promise((r) => setTimeout(r, 50));
  globalThis.fetch = answer;
  const page = await reloaded();
  page.resumeIfNeeded();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(page.takeHumanize()?.text, "one");
  assert.equal((await ended).status, "error", "no reload: the person sees the error");
});

test("Humanize on a text with a rewrite: the versions show and nothing runs again; a run that waits goes on", async () => {
  const steps = [];
  const stepFn = async (req) => {
    steps.push(req.step);
    if (req.step === "scan") return { ...req, class: "human", ai_probability: 0.1 };
    return { ...req, text: req.step === "styles" ? "new words" : req.text, changed: req.step === "styles", ai_probability: 0.1 };
  };
  const settled = async () => {
    while (run.getRun().status === "running") await new Promise((r) => setTimeout(r, 1));
    return run.getRun();
  };
  run.humanize({ original: "old words", stepFn });
  run.leaveRun("old words"); // another page in the middle
  assert.equal((await settled()).status, "paused");
  run.humanize({ original: "old words", stepFn });
  assert.equal((await settled()).outcome, "human");
  assert.deepEqual(steps, ["styles", "sweep", "scan", "review"]);
  run.closeRun();
  run.humanize({ original: "old words", stepFn });
  assert.deepEqual([run.getRun().closed, run.getRun().versions.length, steps.length], [false, 2, 4]);
  // Stop before the first version: there is nothing to show, so a new run starts.
  run.humanize({ original: "third text", stepFn });
  run.stopRun();
  run.humanize({ original: "third text", stepFn });
  assert.equal((await settled()).outcome, "human");
});

test("each version that a person can copy says if Claude checked its meaning", async () => {
  showDetails(true);
  // Round 1 reads as AI. Round 2 passes, and Claude finds no problem.
  const stepFn = async (req) => {
    if (req.step === "scan") return { ...req, class: req.round > 1 ? "human" : "ai", ai_probability: req.round > 1 ? 0.1 : 0.8 };
    const changed = req.step === "sweep";
    return { ...req, text: changed ? `${req.text} ${req.round}` : req.text, changed, ai_probability: 0.1, points_total: 8, points_kept: 8 };
  };
  run.humanize({ original: "first words", stepFn });
  while (run.getRun().status === "running") await new Promise((r) => setTimeout(r, 1));
  const page = () => html(createElement(HumanizePanel, { run: run.getRun(), cost: null, onNew: () => {} })).replace(/<[^>]+>/g, "|");
  assert.equal(run.getRun().versions.length, 3);
  assert.match(page(), /Meaning checked by Claude/);
  assert.doesNotMatch(page(), /Meaning not checked/);
  run.undo();
  assert.match(page(), /Meaning not checked/);
  run.undo();
  assert.doesNotMatch(page(), /Meaning (not )?checked/, "the original needs no check");
});

test("the question after round 3: each button says if it uses credit, and the end names a problem that Claude did not repair", async () => {
  showDetails(true);
  // Never passes. Claude finds a problem in the best version and cannot repair it.
  const stepFn = async (req) => {
    if (req.step === "scan") return { ...req, class: "ai", ai_probability: 0.8 };
    if (req.step === "review") return { ...req, changed: false, lost: ["Missing: the price"], points_total: 8, points_kept: 7 };
    return { ...req, text: `${req.text} ${req.round}`, changed: true, ai_probability: 0.1 };
  };
  run.humanize({ original: "asking words", stepFn });
  const panel = () => html(createElement(HumanizePanel, { run: run.getRun(), cost: null, onNew: () => {} })).replace(/<!-- -->/g, "");
  const settled = async () => {
    while (run.getRun().status === "running") await new Promise((r) => setTimeout(r, 1));
    return panel().replace(/<\/?(p|button)[^>]*>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  };
  const answers = () => ["humanize-go-on", "humanize-stop-here", "humanize-stop-now"].map((id) => button(panel(), id).trim());
  const asked = await settled();
  assert.match(asked, /still reads as AI after 3 rounds\. Up to 7 more rounds can run\./);
  // The local version pays nothing, so its buttons name no credit.
  assert.deepEqual(answers(), ["Go on", "Check meaning and stop", "Stop now"]);
  const publik = await import("../lib/publik/client.ts");
  publik.initPublik(true, "");
  assert.match(await settled(), /after 3 rounds\. Up to 7 more rounds can run, and the meaning check at the end uses the most credit\. Go on uses credit/);
  assert.deepEqual(answers(), ["Go on uses credit", "Check meaning and stop uses credit", "Stop now free"]);
  publik.initPublik(false, "");
  run.stopHere();
  assert.match(await settled(), /Check the meaning: Claude still found a problem\./);
  // The free stop: the box and the step list say that nobody checked the meaning.
  run.humanize({ original: "other asking words", stepFn });
  await settled();
  run.stopNow();
  const end = await settled();
  assert.match(end, /Still AI after 3 rounds: the best version is selected.*Meaning not checked\..*Claude review \(pending\) ?Not done/);
  assert.doesNotMatch(end, /Not needed|Claude still found/);
});

test("Scan this version: the way back to the versions costs nothing, also after a reload and a re-scan", async () => {
  await store.startScan({ text: "the original", title: "first" });
  const original = store.getScan();
  const pressed = store.startScan({ text: "a version", kind: "humanizer", parentId: original.id, back: original });
  const page = await reloaded(); // in the middle of the check
  page.resumeIfNeeded();
  await pressed;
  while (page.getScan().status === "running") await new Promise((r) => setTimeout(r, 1));
  assert.equal(page.getScan().text, "a version");
  await page.startScan({ text: "a version, edited", kind: "humanizer", parentId: page.getScan().id });
  const answer = globalThis.fetch;
  globalThis.fetch = () => assert.fail("nothing is asked");
  page.scanBack();
  globalThis.fetch = answer;
  assert.deepEqual(page.getScan(), original);
  assert.deepEqual((await reloaded()).getScan(), JSON.parse(JSON.stringify(original)));
  await page.startScan({ text: "a version", parentId: original.id, back: original });
  await page.startScan({ text: "another text" });
  page.scanBack();
  assert.equal(page.getScan().text, "another text", "no way back from a new scan");
});

test("sign-out: the next person in the tab sees no scanned text, also when a check was running", async () => {
  await store.startScan({ text: "the text of the first person" });
  store.clearScan();
  assert.deepEqual([store.getScan(), map.has("litmus:current-scan"), (await reloaded()).getScan()], [null, false, null]);
  const running = store.startScan({ text: "the text of the first person" });
  store.clearScan();
  await running;
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([store.getScan(), map.has("litmus:current-scan")], [null, false]);
  await store.startScan({ text: "the next person" });
  assert.equal(store.getScan().status, "done");
});

test("Scan this version fails, for example without credit: the paid versions stay one press away", async () => {
  const { ResultView } = await import("../components/scan/result-view.tsx");
  const failed = (props) => html(createElement(ResultView, { text: "a version", result: null, status: "error", onRescan() {}, ...props }));
  assert.match(failed({ onBack() {} }), /Try again.*Back to the versions/s);
  assert.doesNotMatch(failed({}), /Back to the versions/);
});

test("a full storage keeps the scan and drops the way back", async () => {
  await store.startScan({ text: "x".repeat(400) });
  const setItem = storage.setItem;
  storage.setItem = (k, v) => {
    if (v.length > 1500) throw new Error("QuotaExceededError");
    setItem(k, v);
  };
  await store.startScan({ text: "y".repeat(400), back: store.getScan() });
  storage.setItem = setItem;
  assert.equal((await reloaded()).getScan().text, "y".repeat(400));
});
