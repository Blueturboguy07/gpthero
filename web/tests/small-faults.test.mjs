// The small faults of January 2, 2027: each test names what a person saw.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import ts from "typescript";

const base = import.meta.url;
// A link of the page that a test can press.
const LINK = 'import { createElement as el } from "react"; const Link = ({ href, onClick, children }) => (globalThis.links.set(href, onClick), el("a", { href }, children));';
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
    const source = readFileSync(new URL(url), "utf8").replace("subscribe, getRun, () => null", "subscribe, getRun, getRun").replace('import Link from "next/link";', LINK);
    if (/\.json(\?|$)/.test(url)) return { format: "module", source: `const json = ${source}; export default json; export const { version } = json;`, shortCircuit: true };
    const compilerOptions = { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});

const map = new Map();
const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
Object.assign(globalThis, { links: new Map(), window: { localStorage: storage, sessionStorage: storage, addEventListener() {}, removeEventListener() {} }, localStorage: storage, sessionStorage: storage });

const { createElement } = await import("react");
const { renderToString } = await import("react-dom/server");
const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
const { ToastProvider } = await import("../components/ui/toast.tsx");
const { ResultView } = await import("../components/scan/result-view.tsx");
const { ExportMenu } = await import("../components/scan/export.tsx");
const run = await import("../lib/scan/humanizer-run.ts");

const ORIGINAL = "The old words of a person.";
const html = (el, path = "/scan") =>
  renderToString(createElement(AppRouterContext.Provider, { value: {} }, createElement(PathnameContext.Provider, { value: path }, createElement(ToastProvider, null, el)))).replace(/<!-- -->/g, "");
const words = (page) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const result = { document: { ai_probability: 0.9, class: "ai", class_probabilities: { human: 0, mixed: 0.1, ai: 0.9 }, confidence: "high", result_message: "AI", ai_share: 1 }, sentences: [], paragraphs: [] };
const page = (props) => html(createElement(ResultView, { text: ORIGINAL, result, onRescan() {}, ...props }));
/** A rewrite that passes after one round. */
async function rewrite() {
  const stepFn = async (req) => {
    if (req.step === "scan") return { ...req, class: "human", ai_probability: 0.1 };
    if (req.step === "review") return { ...req, changed: false, points_total: 8, points_kept: 8 };
    return { ...req, text: `New words ${req.round}.`, changed: req.step === "sweep", ai_probability: 0.1 };
  };
  run.startRun({ original: ORIGINAL, stepFn });
  while (run.getRun().status === "running") await new Promise((r) => setTimeout(r, 1));
}
const kept = (key) => JSON.parse(map.get(key) ?? "null");
beforeEach(() => {
  run.clearRuns();
  map.clear();
});

test("Proofread after a rewrite opens the new text", async () => {
  page();
  links.get("/grammar-check")();
  assert.equal(kept("litmus:handoff").text, ORIGINAL);
  await rewrite();
  page();
  links.get("/grammar-check")();
  assert.equal(kept("litmus:handoff").text, "New words 1.");
});

test("Copy at the top: the summary of the scan, and after a rewrite the new text", async () => {
  const menu = (rewrite) => html(createElement(ExportMenu, { text: ORIGINAL, result, rewrite }));
  assert.match(menu(), /aria-label="Copy summary"/);
  assert.match(menu("New words 1."), /aria-label="Copy the new text"/);
  assert.match(page(), /aria-label="Copy summary"/);
  await rewrite();
  assert.match(page(), /aria-label="Copy the new text"/);
  assert.doesNotMatch(page(), /aria-label="Copy summary"/);
});

test("words that were typed and not scanned come back after a reload, for the same scan only", async () => {
  const { keepTyped, typedDraft } = await import("../lib/scan/typed-draft.ts");
  keepTyped("result", `${ORIGINAL} And more.`, `s1 ${ORIGINAL}`);
  const doc = (props) => words(/<section[^>]*aria-label="Document".*?<\/section>/s.exec(page({ editable: true, ...props }))[0]);
  assert.match(doc({ scanId: "s1" }), /And more\./);
  assert.doesNotMatch(doc({ scanId: "s2" }), /And more\./);
  // No text: nothing stays. The sign-out finds the words by "litmus:" in the storage of the tab.
  assert.deepEqual([...map.keys()], ["litmus:typed-result"]);
  keepTyped("result", "");
  assert.deepEqual([typedDraft("result"), map.size], [null, 0]);
});

test("a text on the dashboard goes along to the Humanizer, and stays on the dashboard", async () => {
  const { Sidebar } = await import("../components/dashboard/sidebar.tsx");
  const { DashboardProvider } = await import("../components/dashboard/context.tsx");
  const open = (path) => html(createElement(DashboardProvider, { initialRailOpen: true }, createElement(Sidebar)), path);
  map.set("litmus:dashboard-draft", JSON.stringify({ title: "", text: "My words." }));
  open("/dashboard");
  links.get("/humanizer")();
  assert.equal(kept("litmus:typed-scanner").text, "My words.");
  assert.equal(kept("litmus:dashboard-draft").text, "My words.");
  // Changes that the person made in the Humanizer stay there, until the text on the dashboard is another one.
  const again = (there, here) => {
    map.set("litmus:typed-scanner", JSON.stringify({ text: there, of: "paste" }));
    map.set("litmus:dashboard-draft", JSON.stringify({ title: "", text: here }));
    links.get("/humanizer")();
    return kept("litmus:typed-scanner").text;
  };
  assert.equal(again("My words. And more.", "My words."), "My words. And more.");
  assert.equal(again("My words. And more.", "New words."), "New words.");
  // The Humanizer used the text: its card is empty, so the text goes along again.
  map.delete("litmus:typed-scanner");
  links.get("/humanizer")();
  assert.equal(kept("litmus:typed-scanner").text, "New words.");
  // From another page of the dashboard no text goes along.
  open("/dashboard/settings");
  assert.equal(links.get("/humanizer"), undefined);
});

test("a phone never shows the open menu before the page knows its width", async () => {
  const { Sidebar } = await import("../components/dashboard/sidebar.tsx");
  const { DashboardProvider } = await import("../components/dashboard/context.tsx");
  const first = html(createElement(DashboardProvider, { initialRailOpen: true }, createElement(Sidebar)), "/dashboard/settings");
  assert.doesNotMatch(first, /fixed inset-0/, "no grey cover");
  assert.match(/<aside[^>]*>/.exec(first)[0], /max-sm:hidden/);
});

test("the hosted site does not say that a name is on the computer that runs GPTHero", async () => {
  const publik = await import("../lib/publik/client.ts");
  const { AccountSettings } = await import("../components/dashboard/settings-account.tsx");
  const { DashboardProvider } = await import("../components/dashboard/context.tsx");
  const account = () => words(html(createElement(DashboardProvider, { initialRailOpen: true }, createElement(AccountSettings)), "/dashboard/settings"));
  assert.match(account(), /on the computer that runs GPTHero/);
  publik.initPublik(true, "");
  try {
    assert.doesNotMatch(account(), /computer/);
  } finally {
    publik.initPublik(false, "");
  }
});

test("a batch stops at the daily limit: publik is asked one time, and the texts before it stay", async () => {
  Object.assign(process.env, { PUBLIK_APP_TOKEN: "made-up", PUBLIK_INSTALL_SECRET: "a made-up secret of this test, 32 characters" });
  const { sessionFrom, withCookies } = await import("../lib/publik/cookie-store.ts");
  const { POST } = await import("../app/api/engine/[...path]/route.ts");
  const { NextRequest } = await import("next/server.js");
  const s = sessionFrom(new Request("https://gpthero.example/"));
  await s.store.set(s.userId, { key: "k", installId: "i", claimed: true, checkedAt: Date.now(), activeAt: Date.now() });
  const cookie = withCookies(s, new Response()).headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const text = "These are plain English words of a paper that a person wrote at home. ".repeat(6);
  const batch = async (good) => {
    let asked = 0;
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (!String(url).includes("detect")) return Response.json({});
      return ++asked <= good ? Response.json({ document: result.document }) : Response.json({ error: { type: "daily_cap_reached", message: "x" } }, { status: 429 });
    };
    try {
      const body = JSON.stringify({ items: [1, 2, 3, 4].map((id) => ({ id: String(id), text })) });
      const res = await POST(new NextRequest("https://gpthero.example/api/engine/detect/batch", { method: "POST", headers: { cookie, "content-type": "application/json" }, body }), { params: Promise.resolve({ path: ["detect", "batch"] }) });
      return [res.status, asked, await res.json()];
    } finally {
      globalThis.fetch = real;
    }
  };
  const [status, asked, none] = await batch(0);
  assert.deepEqual([status, asked, none.error?.code], [429, 1, "daily_cap_reached"]);
  const [ok, calls, some] = await batch(2);
  assert.deepEqual([ok, calls, some.results.map((r) => r.ok)], [200, 3, [true, true, false, false]]);
  assert.ok(some.results.slice(2).every((r) => r.error.code === "daily_cap_reached"));
});

// Report 3a0a6992: "where can i add my own api key", asked in the settings of the hosted site.
test("the hosted settings say where an own API key works, and the local version does not show the line", async () => {
  const { initPublik } = await import("../lib/publik/client.ts");
  const { SubscriptionSettings } = await import("../components/dashboard/settings-subscription.tsx");
  const { UsageSettings } = await import("../components/dashboard/settings-usage.tsx");
  const pages = () => [SubscriptionSettings, UsageSettings].map((page) => renderToString(createElement(page)));
  for (const html of pages()) assert.ok(!html.includes("API key of your own"));
  initPublik(true, "");
  for (const html of pages()) {
    assert.match(html, /This website takes no API key of your own\./);
    assert.match(html, /href="https:\/\/github\.com\/Blueturboguy07\/gpthero#run-it"/);
  }
});

// The Proofread tab showed "slips at once.Then a language model".
test("the Proofread text has a space between its two sentences", async () => {
  const { StudioContext } = await import("../components/writing-studio/studio/context.ts");
  const { ProofreadPanel } = await import("../components/writing-studio/proofread/proofread-panel.tsx");
  const studio = { api: {}, text: "", options: {}, onLayerClick: () => () => {}, onLayerDropped: () => () => {} };
  const html = renderToString(createElement(ToastProvider, null, createElement(StudioContext.Provider, { value: studio }, createElement(ProofreadPanel, { active: false }))));
  assert.match(html.replaceAll("<!-- -->", ""), /slips at once\. Then a /);
});
