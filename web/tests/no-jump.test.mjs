// Report b8064943: the page jumped to the text when the pointer was over a row, and when a row opened its details.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import ts from "typescript";

// Loads the real AI tab (TSX, "@/..." and imports without an ending). The JSX runtime notes the props of each button.
const buttons = (globalThis.__buttons = []);
const jsx = `import * as R from ${JSON.stringify(import.meta.resolve("react/jsx-runtime"))};
const note = (make) => (type, props, key) => { if (type === "button") globalThis.__buttons.push(props); return make(type, props, key); };
export const jsx = note(R.jsx), jsxs = note(R.jsxs), Fragment = R.Fragment;`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "react/jsx-runtime" && context.parentURL.endsWith(".tsx")) return { url: `data:text/javascript,${encodeURIComponent(jsx)}`, shortCircuit: true };
    if (/^next\/\w+$/.test(specifier)) return next(`${specifier}.js`, context);
    if (!/^(@\/|\.)/.test(specifier) || context.parentURL.includes("node_modules")) return next(specifier, context);
    const base = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}`, import.meta.url) : new URL(specifier, context.parentURL);
    return { url: base.href + ["", ".tsx", ".ts", "/index.ts"].find((end) => /\.\w+$/.test(base.href + end) && existsSync(new URL(base.href + end))), shortCircuit: true };
  },
  load(url, context, next) {
    if (url.startsWith("data:") || url.includes("node_modules") || !/\.(tsx?|json)$/.test(url)) return next(url, context);
    // These tests render on the server: the humanizer run must show there too.
    const source = readFileSync(new URL(url), "utf8").replace("subscribe, getRun, () => null", "subscribe, getRun, getRun");
    if (url.endsWith(".json")) return { format: "module", source: `const json = ${source}; export default json; export const { version } = json;`, shortCircuit: true };
    const compilerOptions = { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});
const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { AiTab } = await import("../components/scan/ai-tab.tsx");
const { ToastProvider } = await import("../components/ui/toast.tsx");
const { mayScroll } = await import("../lib/scan/focus-scroll.ts");

test("pointer and focus never scroll to the text, a click on a row only while the text stands beside the panel", () => {
  const sentences = [0, 1].map((n) => ({ text: "A made-up sentence.", start: n * 20, end: n * 20 + 19, paragraph: n, ai_probability: 0.9, label: "ai", highlight: true }));
  const paragraphs = sentences.map((s, n) => ({ ...s, sentences: [n, n + 1] }));
  const document = { ai_probability: 0.9, class: "ai", class_probabilities: { human: 0, mixed: 0.1, ai: 0.9 }, confidence: "high", result_message: "AI", ai_share: 1 };
  const calls = [];
  const ctx = { text: "", currentText: "", result: { document, sentences, paragraphs }, setMarks() {}, setTab() {}, activeMarkId: null, setActiveMarkId() {}, focusRange: (...args) => calls.push(args[2]) };
  renderToString(createElement(ToastProvider, null, createElement(AiTab, { ctx, segments: [] })));

  const row = buttons.find((b) => b.onMouseEnter && "aria-expanded" in b);
  const paragraph = buttons.filter((b) => "aria-expanded" in b).at(-1);
  row.onMouseEnter();
  row.onFocus();
  row.onClick();
  paragraph.onClick();
  const scrolls = [false, true].map((wide) => {
    globalThis.window = { matchMedia: () => ({ matches: wide }) };
    return calls.map((scroll) => mayScroll(scroll ?? "always"));
  });
  delete globalThis.window;
  assert.deepEqual(scrolls, [[false, false, false, false], [false, false, true, true]]);
});

test("the end of an earlier flash does not cut the next one short", async () => {
  const { ResultView } = await import("../components/scan/result-view.tsx");
  let ctx;
  const tabs = [{ key: "ai", label: "AI", render: (c) => ((ctx = c), null) }];
  renderToString(createElement(ToastProvider, null, createElement(ResultView, { text: "A made-up sentence.", result: null, tabs })));
  const real = { setTimeout, clearTimeout };
  const running = new Set();
  globalThis.setTimeout = (run) => (running.add(run), run);
  globalThis.clearTimeout = (run) => running.delete(run);
  try {
    ctx.focusRange(0, 8, "never");
    ctx.focusRange(9, 19, "never");
  } finally {
    Object.assign(globalThis, real);
  }
  assert.equal(running.size, 1);
});

test("a kept rewrite never replaces the text on the plagiarism page or in a scan without an AI result", async () => {
  const { ResultView } = await import("../components/scan/result-view.tsx");
  const { clearRuns, getRun, startRun } = await import("../lib/scan/humanizer-run.ts");
  const text = "A made-up sentence.";
  startRun({ original: text, stepFn: async (req) => ({ step: req.step, round: 1, text: "A rewritten sentence.", changed: req.step === "styles", class: "human", ai_probability: 0.1 }) });
  while (getRun().status === "running") await new Promise((done) => setTimeout(done, 1));
  const document = { ai_probability: 0.9, class: "ai", class_probabilities: { human: 0, mixed: 0.1, ai: 0.9 }, confidence: "high", result_message: "AI", ai_share: 1 };
  const result = { document, sentences: [], paragraphs: [] };
  const tabs = ["ai", "plagiarism"].map((key) => ({ key, label: key, render: () => null }));
  const shown = (props) => /rewritten/.test(renderToString(createElement(ToastProvider, null, createElement(ResultView, { text, tabs, ...props }))));
  assert.deepEqual([shown({ result }), shown({ result, initialTab: "plagiarism" }), shown({ result: null })], [true, false, false]);
  clearRuns();
});
