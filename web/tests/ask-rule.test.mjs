// "Who wrote this text?" shows for the first 3 texts of a browser, then for every 5th one.
// Run: node --test tests/*.test.mjs (in web/).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { askChance, isAsked, textCounter } from "../lib/scan/ask-rule.ts";

const store = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const asked = (counter, texts) => Array.from({ length: texts }, () => counter.next()).filter(isAsked);

test("texts 1, 2, 3, 8, 13 and 18 get the question", () => {
  assert.deepEqual(asked(textCounter(() => null, "k"), 20), [1, 2, 3, 8, 13, 18]);
  assert.deepEqual([1, 3, 8, 13].map(askChance), [1, 1, 0.2, 0.2]);
});

test("two tabs share one count", () => {
  const s = store();
  const a = textCounter(() => s, "k");
  const b = textCounter(() => s, "k");
  assert.deepEqual([a.next(), b.next(), a.next(), b.next()], [1, 2, 3, 4]);
});

test("turning the question on again starts no run of questions", () => {
  const off = textCounter(() => null, "k");
  off.skipFirst();
  assert.deepEqual(asked(off, 6), [8]);
  const later = textCounter(() => null, "k");
  asked(later, 10);
  later.skipFirst();
  assert.equal(later.next(), 11);
});

test("the scan store counts new AI scans only, and a resumed re-scan stays a re-scan", () => {
  const src = readFileSync(new URL("../lib/scan/store.ts", import.meta.url), "utf8");
  assert.match(src, /const fresh = kind === "ai" && !opts\.parentId && !answer;/);
  assert.match(src, /const textNo = fresh \? countText\(\) : 0;/);
  assert.match(src, /resumeIfNeeded[\s\S]*parentId: current\.parentId/);
});
