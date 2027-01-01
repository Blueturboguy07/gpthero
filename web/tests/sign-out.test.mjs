// "Sign out of publik" in one tab clears every open tab of this browser (lib/publik/signed-out.ts).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import ts from "typescript";

// A file with ?tab=N, and all that it imports, is the page of tab N: each tab has its own memory.
const base = import.meta.url;
registerHooks({
  resolve(specifier, context, next) {
    if (!/^(@\/|\.)/.test(specifier) || context.parentURL.includes("node_modules")) return next(specifier, context);
    const [path, own] = specifier.split("?");
    const query = own ?? context.parentURL.split("?")[1];
    const url = path.startsWith("@/") ? new URL(`../${path.slice(2)}`, base) : new URL(path, context.parentURL);
    const end = ["", ".tsx", ".ts"].find((e) => /\.\w+$/.test(url.pathname + e) && existsSync(new URL(url.pathname + e, base)));
    return { url: new URL(url.pathname + end, base).href + (query ? `?${query}` : ""), shortCircuit: true };
  },
  load(url, context, next) {
    if (url.includes("node_modules") || !/\.(ts|json)(\?|$)/.test(url)) return next(url, context);
    const source = readFileSync(new URL(url.split("?")[0]), "utf8");
    if (/\.json(\?|$)/.test(url)) return { format: "module", source: `export default ${source}`, shortCircuit: true };
    const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
    return { format: "module", source: ts.transpileModule(source, { compilerOptions }).outputText, shortCircuit: true };
  },
});

class Storage {
  getItem = (k) => (Object.hasOwn(this, k) ? this[k] : null);
  setItem = (k, v) => void (this[k] = String(v));
  removeItem = (k) => void delete this[k];
}
const local = new Storage();
// The long wait of a tab (for "done") ends when the test says so.
const wait = globalThis.setTimeout;
let later;
globalThis.setTimeout = (fn, ms) => (ms > 10_000 ? void (later = fn) : wait(fn, ms));
let n = 0;

/** One tab. `as` makes it the tab that runs now: its storage, its window and its server. */
function browserTab(sessionStorage = new Storage()) {
  const id = ++n;
  const events = new EventTarget();
  const t = { id, sessionStorage, loads: [], stopped: 0, calls: [], answer: async () => Response.json({}) };
  const location = { pathname: "/scan", search: "", href: "/scan", replace: (to) => t.loads.push(to) };
  const window = { location, sessionStorage, localStorage: local, stop: () => t.stopped++, addEventListener: (k, f) => events.addEventListener(k, f) };
  const fetch = async (url, init) => (t.calls.push(String(url)), t.answer(String(url), init));
  t.as = () => Object.assign(globalThis, { window, localStorage: local, sessionStorage, location, fetch });
  t.wake = (name = "visibilitychange") => (t.as(), events.dispatchEvent(new Event(name)));
  /** The page loads (again): new memory, the same storage. */
  t.open = async () => {
    t.as();
    const page = `?tab=${id}-${++n}`;
    t.publik = await import(`../lib/publik/client.ts${page}`);
    t.scan = await import(`../lib/scan/store.ts${page}`);
    t.run = await import(`../lib/scan/humanizer-run.ts${page}`);
    t.checks = await import(`../lib/source-check/store.ts${page}`);
    t.engine = await import(`../lib/scan/engine.ts${page}`);
    t.dashboard = await import(`../lib/dashboard/client.ts${page}`);
    t.publik.initPublik(true, "");
    return t;
  };
  return t;
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const human = { document: { ai_probability: 0.9, class: "ai" }, sentences: [], paragraphs: [] };
const texts = (t) => Object.keys(t.sessionStorage).filter((k) => k.startsWith("litmus:"));
/** The server of a person who is signed in. A humanizer step answers when `open` is called. */
function signedIn(t) {
  t.answer = async (url, init) => {
    if (url.endsWith("/state")) return Response.json({ state: "claimed", hasPlan: true });
    if (!url.endsWith("/step")) return Response.json(human);
    return new Promise((done, fail) => {
      t.step = () => done(Response.json({ step: "styles", round: 1, text: "a rewrite", changed: true, ai_probability: 0.3 }));
      init.signal.addEventListener("abort", () => fail(new DOMException("x", "AbortError")));
    });
  };
}
/** A tab with a scan, a plagiarism text and a run whose first step is at the engine. */
async function busyTab() {
  const t = await browserTab().open();
  signedIn(t);
  await t.scan.startScan({ text: "the text of the first person" });
  t.checks.saveDoc("plagiarism", "the text of the first person");
  t.sessionStorage.setItem("litmus:dashboard-draft", "the text of the first person");
  t.run.startRun({ original: "the text of the first person" });
  await tick();
  assert.equal(t.run.getRun().inFlight, true);
  assert.equal(texts(t).length, 4);
  return t;
}
const steps = (t) => t.calls.filter((c) => c.endsWith("/step")).length;

test("sign-out in one tab: the other tab forgets all and its request ends; it loads again when the new sign-in record is there", async () => {
  const other = await busyTab();
  const first = await busyTab();
  const order = [];
  const answer = first.answer;
  first.answer = async (url, init) => {
    order.push([url, local.getItem("gpthero:signed-out")?.split(" ")[1] ?? "pressed"]);
    other.wake("storage");
    assert.deepEqual([texts(other), other.run.getRun(), other.scan.getScan(), other.stopped, other.loads], [[], null, null, 1, []], url);
    first.as();
    return url.endsWith("/state") ? Response.json({ state: "sign_in", embedUrl: "x" }) : answer(url, init);
  };
  first.as();
  await first.publik.signOut();
  assert.deepEqual(order, [["/api/publik/signout", "pressed"], ["/api/publik/state", "pressed"]]);
  assert.deepEqual([texts(first), first.run.getRun(), first.scan.getScan(), first.stopped, first.loads], [[], null, null, 1, ["/scan"]]);
  other.wake("storage");
  other.wake("focus");
  assert.deepEqual(other.loads, ["/scan"]);
  other.step();
  await tick();
  assert.deepEqual([steps(other), other.run.getRun(), texts(other)], [1, null, []], "an answer that comes late changes nothing");
});

test("a tab that slept looks when it wakes up, and it pays no step for the next person", async () => {
  const other = await busyTab();
  const first = await browserTab().open();
  signedIn(first);
  await first.publik.signOut(); // the other tab gets no event: it sleeps
  other.as();
  other.step(); // its answer waited for the tab
  await tick();
  assert.deepEqual([steps(other), other.run.getRun(), texts(other), other.loads], [1, null, [], ["/scan"]]);
  const second = await busyTab();
  first.as();
  await first.publik.signOut();
  second.wake();
  assert.deepEqual([second.run.getRun(), texts(second), second.loads], [null, [], ["/scan"]]);
});

test("a tab that slept in a list of papers or a dashboard scan pays nothing and stores no text for the next person", async () => {
  const other = await browserTab().open();
  signedIn(other);
  await other.publik.refresh();
  const first = await browserTab().open();
  signedIn(first);
  await first.publik.signOut(); // the other tab sleeps. The next person signs in, and the tab goes on where it was.
  other.as();
  const before = other.calls.length;
  await assert.rejects(other.engine.engineFetch("writing-studio/review", { json: { text: "paper 2 of the first person" } }), { name: "AbortError" });
  await assert.rejects(other.dashboard.api.saveScan({ title: "", text: "the text of the first person", selected: [], result: {} }), { name: "AbortError" });
  assert.deepEqual([other.calls.length - before, other.loads], [0, ["/scan"]]);
});

test("the tab with the button: a list of papers that still runs there ends too, and the page loads again", async () => {
  const t = await browserTab().open();
  signedIn(t);
  await t.publik.refresh();
  const answer = t.answer;
  t.answer = async (url, init) => {
    if (url.endsWith("/signout")) await assert.rejects(t.engine.engineFetch("writing-studio/review", { json: { text: "paper 2" } }), { name: "AbortError" });
    return answer(url, init);
  };
  await t.publik.signOut();
  assert.deepEqual([t.calls.filter((c) => c.endsWith("/review")).length, t.loads], [0, ["/scan"]]);
});

test("a tab that the browser closed and opened again shows no text of before the sign-out", async () => {
  const old = await busyTab();
  const first = await browserTab().open();
  signedIn(first);
  await first.publik.signOut();
  const back = await browserTab(old.sessionStorage).open();
  assert.deepEqual([back.scan.getScan(), back.run.hasRun("the text of the first person"), texts(back), back.stopped], [null, false, [], 0]);
});

test("a sign-in clears nothing, and a tab is cleared one time for one sign-out", async () => {
  const t = await busyTab();
  const other = await browserTab().open();
  signedIn(other);
  await other.publik.signOut();
  await other.open();
  await other.publik.refresh(); // signed in again
  await other.scan.startScan({ text: "the next text" });
  other.wake();
  other.wake("storage");
  await other.open();
  assert.equal(other.scan.getScan().text, "the next text");
  t.wake();
  await t.open();
  signedIn(t);
  await t.scan.startScan({ text: "the next text" });
  for (const name of ["storage", "focus", "pageshow", "visibilitychange"]) t.wake(name);
  assert.deepEqual([t.scan.getScan().text, t.loads.length], ["the next text", 1]);
});

test("Back to a page that the browser kept from before the sign-out: it loads again, and the new work of the tab stays", async () => {
  const kept = await busyTab();
  kept.run.clearRuns();
  const now = await browserTab(kept.sessionStorage).open();
  signedIn(now);
  await now.publik.signOut();
  await now.open();
  await now.scan.startScan({ text: "the next text" });
  kept.wake("pageshow");
  assert.deepEqual(kept.loads, ["/scan"]);
  assert.equal((await browserTab(kept.sessionStorage).open()).scan.getScan().text, "the next text");
});

test("the tab with the button closes before the end: the other tabs load again by themselves", async () => {
  const other = await busyTab();
  const first = await browserTab().open();
  first.answer = () => new Promise(() => {});
  void first.publik.signOut();
  other.wake("storage");
  assert.deepEqual([texts(other), other.loads], [[], []]);
  later();
  assert.deepEqual(other.loads, ["/scan"]);
});

test("a sign-out that did not reach the server says so: the person is still signed in, every tab goes on, and the button works again", async () => {
  const other = await busyTab();
  const first = await busyTab();
  const answer = first.answer;
  for (const fault of [() => Promise.reject(new TypeError("no connection")), async () => Response.json({}, { status: 503 })]) {
    first.answer = async (url, init) => (url.endsWith("/signout") ? fault() : answer(url, init));
    first.as();
    await first.publik.signOut();
    assert.deepEqual([first.publik.getSnapshot().notice?.kind, first.loads, texts(first)], ["still_signed_in", [], []]);
    assert.ok(await first.engine.engineFetch("writing-studio/review", { json: { text: "x" } }), "the tab is not blocked");
    other.wake("storage");
    later();
    assert.deepEqual(other.loads, [], "a page that loads again with no connection is an error page");
    assert.ok(await other.engine.engineFetch("writing-studio/review", { json: { text: "x" } }));
    first.as();
    await tick(); // the next press has its own time
  }
  first.answer = answer;
  await first.publik.signOut();
  other.wake("storage");
  assert.deepEqual([first.loads, other.loads], [["/scan"], ["/scan"]]);
});
