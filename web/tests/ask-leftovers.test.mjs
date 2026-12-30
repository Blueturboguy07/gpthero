// The small leftovers of "ask less": off and on before text 3, a cleared count, and a second open tab.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { textCounter } from "../lib/scan/ask-rule.ts";

const map = new Map();
const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), clear: () => map.clear() };
globalThis.window = { localStorage: storage, addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = storage;
globalThis.fetch = async () => new Response("{}");
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "react") return { url: "data:text/javascript,export const useSyncExternalStore=()=>{};export const useEffect=()=>{};export const useState=()=>[];export const useCallback=(f)=>f", shortCircuit: true };
    if (specifier === "@/lib/publik/client") return { url: "data:text/javascript,export const isHostedClient=()=>false", shortCircuit: true };
    if (specifier.endsWith(".json")) return { url: "data:text/javascript,export default []", shortCircuit: true };
    if (specifier.startsWith("./") && !/\.[a-z]+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const labels = await import("../lib/scan/labels.ts");

test("off and on before text 3 keeps the first three questions", () => {
  map.clear();
  labels.setQuestionsOn(false);
  labels.setQuestionsOn(true);
  assert.equal(labels.countText(), 1);
});

test("after Clear the count starts again, also without a page load", () => {
  const s = new Map();
  const counter = textCounter(() => ({ getItem: (k) => s.get(k) ?? null, setItem: (k, v) => s.set(k, v) }), "k");
  counter.next();
  counter.next();
  s.clear();
  assert.equal(counter.next(), 1);
});

test("a full storage keeps the count in memory", () => {
  const counter = textCounter(() => ({ getItem: () => "1", setItem: () => { throw new Error("full"); } }), "k");
  assert.deepEqual([counter.next(), counter.next(), counter.next()], [2, 3, 4]);
});

test("a tab that is already open sees that another tab turned the question off", () => {
  map.clear();
  labels.setQuestionsOn(true);
  assert.equal(labels.labelPrefs().asksOff, false);
  const [key, value] = [...map].find(([, v]) => v.includes("asksOff"));
  map.set(key, value.replace('"asksOff":false', '"asksOff":true'));
  assert.equal(labels.labelPrefs().asksOff, true);
});

test("Settings promises no pause that the dialog does not keep", () => {
  const src = readFileSync(new URL("../components/dashboard/settings-privacy.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /question is paused/);
});
