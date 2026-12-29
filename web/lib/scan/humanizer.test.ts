// Tests of the humanizer split and schedule. Run in web/:  npx tsx --test lib/scan/humanizer.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { humanizerParts, humanizerWords, joinParts, splitForHumanizer } from "./humanizer-parts";
import { busyWait, clearRun, getRun, pauseRun, playRun, startRun, stopRun, subscribe, type HumanizerRun, type StepAnswer, type StepFn, type StepRequest } from "./humanizer-run";
import { EngineError } from "./types";
import { changedRanges, changedWordCount } from "./word-diff";

let seed = 1;
const rnd = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
const pick = <T>(xs: T[]) => xs[rnd(xs.length)];

const WORDS = ["river", "study", "result", "the", "of", "students", "measured", "careful", "Dr.", "e.g.", "3.5", "market", "shows", "we"];
let nth = 0;
const word = () => (rnd(3) ? pick(WORDS) : `w${nth++}`);
const sentence = (n: number) => "The " + Array.from({ length: n - 1 }, word).join(" ") + pick([".", ".", "?", "!", '."']);

/** A text of about `total` words with random white space. */
function randomText(total: number, maxSentence = 60): string {
  let out = pick(["", "", "  ", "\n\n"]);
  let n = 0;
  while (n < total) {
    const len = 2 + rnd(maxSentence);
    out += sentence(len);
    n += len;
    out += n < total ? pick([" ", " ", "  ", "\n\n", "\n", "\r\n\r\n", " \n\n\t"]) : pick(["", "\n", "   "]);
  }
  return out;
}

test("split and join give the original text, parts in range", () => {
  for (let k = 0; k < 300; k++) {
    seed = k + 7;
    const text = randomText(100 + rnd(9000), k % 3 === 0 ? 400 : 60);
    const parts = splitForHumanizer(text);
    assert.ok(parts, `case ${k}: no parts`);
    assert.equal(joinParts(parts), text, `case ${k}: join`);
    const words = humanizerWords(text);
    if (words <= 3000) {
      assert.deepEqual(parts, [{ lead: "", body: text, trail: "" }]);
      continue;
    }
    assert.ok(parts.length >= 2, `case ${k}`);
    for (const p of parts) {
      assert.match(p.lead + p.trail, /^\s*$/);
      assert.equal(p.body, p.body.trim());
      assert.ok(humanizerWords(p.body) <= 3000, `case ${k}: ${humanizerWords(p.body)} words`);
      // Only a part that took a small last part can pass the target size.
      assert.ok(humanizerWords(p.body) <= 2640, `case ${k}: ${humanizerWords(p.body)} words`);
      assert.ok(humanizerWords(p.body) >= 40 && p.body.length >= 250, `case ${k}: small part`);
    }
    for (const p of parts.slice(0, -1)) assert.match(p.body, /[.!?]["')]*$/, `case ${k}: cut inside a sentence`);
    for (const p of parts.slice(0, -1)) assert.doesNotMatch(p.body, /(Dr|e\.g)\.$/, `case ${k}: cut after a short form`);
  }
});

const block = (words: number, end = ".") => Array.from({ length: words / 10 }, () => "alpha beta gamma delta epsilon zeta eta theta iota kappa" + end).join(" ");

test("3,000 words stay one part; 3,001 words are two parts", () => {
  const edge = "  " + block(3000) + "\n\n";
  assert.deepEqual(splitForHumanizer(edge), [{ lead: "", body: edge, trail: "" }]);
  assert.equal(humanizerParts(edge), 1);
  assert.equal(humanizerParts(edge + "One."), 2);
});

test("a cut prefers a paragraph end", () => {
  const parts = splitForHumanizer(`${block(2000)}\n\n${block(1500)}`)!;
  assert.deepEqual(parts.map((p) => humanizerWords(p.body)), [2000, 1500]);
});

test("a last part under the scan minimum joins the part before it", () => {
  const text = `${block(2600)}\n\n${block(2600)}\n\nThe end is here now.`;
  const parts = splitForHumanizer(text)!;
  assert.deepEqual(parts.map((p) => humanizerWords(p.body)), [2600, 2605]);
  assert.equal(joinParts(parts), text);
});

test("a short title before a very long sentence does not become a part alone", () => {
  const long = "Start " + "word ".repeat(2800) + "end.";
  const text = `A title\n\n${long}\n\n${block(500)}`;
  const parts = splitForHumanizer(text)!;
  assert.equal(joinParts(parts), text);
  for (const p of parts) assert.ok(humanizerWords(p.body) >= 40 && humanizerWords(p.body) <= 3000);
});

test("no place to cut, or over the scan limit: no parts", () => {
  assert.equal(splitForHumanizer("word ".repeat(3500)), null);
  assert.equal(humanizerParts("word ".repeat(3500)), null);
  assert.equal(humanizerParts(block(300) + " " + "word ".repeat(3200)), null);
  assert.equal(humanizerParts("A sentence is here. ".repeat(3100)), null); // 62,000 characters
});

// ------------------------------------------------------------------ schedule

const settled = () =>
  new Promise<HumanizerRun>((resolve) => {
    const check = () => {
      const s = getRun();
      if (s && s.status !== "running") {
        off();
        resolve(s);
      }
    };
    const off = subscribe(check);
    check();
  });

/** Every step changes one word of the part; `scan` says how each check ends. */
function script(opts: { scan?: (part: number, round: number) => number; fail?: (req: StepRequest, part: number) => boolean; bodies: string[] }) {
  const requests: (StepRequest & { part: number })[] = [];
  let k = 0;
  const fn: StepFn = async (req) => {
    const part = opts.bodies.indexOf(req.original);
    assert.ok(part >= 0, "the original of a request is one part");
    requests.push({ ...req, part });
    if (opts.fail?.(req, part)) throw new Error("the model did not answer");
    const base: StepAnswer = { step: req.step, round: req.round, text: req.text };
    if (req.step === "scan") {
      const p = opts.scan?.(part, req.round) ?? 0.1;
      return { ...base, ai_probability: p, class: p < 0.5 ? "human" : "ai" };
    }
    if (req.step === "sweep") return { ...base, changed: false, ai_probability: 0.4 };
    const text = req.text.replace("alpha", `changed${k++}`);
    return { ...base, text: `\n${text}\n`, changed: true, ai_probability: 0.4, points: [{ point: `p${part}`, quote: "beta" }] };
  };
  return { fn, requests };
}

const long = `  ${block(2600)}\n\n\n${block(2600, "!")}\r\n\r\n${block(900, "?")}\n`;
const bodies = splitForHumanizer(long)!.map((p) => p.body);
/** The document without the changed words: equal to the original when no white space moved. */
const shape = (t: string) => t.replace(/changed\d+/g, "alpha");

test("parts run one after the other; every version is the full document", async () => {
  const { fn, requests } = script({ bodies, scan: (part, round) => (part === 1 && round === 1 ? 0.8 : 0.1) });
  startRun({ original: long, stepFn: fn, originalScan: { ai_probability: 0.9, class: "ai" } });
  const s = await settled();
  assert.equal(s.status, "done");
  assert.equal(s.outcome, "human");
  assert.deepEqual(requests.map((r) => r.part), [...requests.map((r) => r.part)].sort());
  assert.deepEqual(
    requests.filter((r) => r.part === 0).map((r) => r.step),
    ["styles", "sweep", "review", "scan"],
  );
  assert.equal(requests.filter((r) => r.part === 1).length, 7);
  // The checklist goes back only to the reviews of the same part.
  const reviews = requests.filter((r) => r.step === "review");
  assert.deepEqual(reviews.map((r) => r.points?.[0].point), [undefined, undefined, "p1", undefined]);
  for (const v of s.versions) assert.equal(shape(v.text), long);
  assert.equal(s.versions[0].ai_probability, 0.9); // the check of a part never goes on the original
  assert.equal(s.cursor, s.versions.length - 1);
  assert.equal(s.versions.at(-1)!.label, "Part 3 · Round 1 · Claude review");
  assert.equal(s.results.length, 3);
});

test("a part that does not pass keeps its best version, and the run goes on", async () => {
  const chances = [0.7, 0.55, 0.8, 0.9, 0.85];
  const { fn, requests } = script({ bodies, scan: (part, round) => (part === 1 ? chances[round - 1] : 0.1) });
  startRun({ original: long, stepFn: fn });
  const s = await settled();
  assert.equal(s.outcome, "max_rounds");
  assert.deepEqual(s.results.map((r) => r.class), ["human", "ai", "human"]);
  const best = s.versions.find((v) => v.label === "Part 2 · best version (round 2)");
  assert.ok(best);
  const last = splitForHumanizer(s.versions.at(-1)!.text)!;
  assert.equal(last[1].body, splitForHumanizer(best.text)![1].body);
  assert.equal(requests.filter((r) => r.part === 2 && r.step === "styles").length, 1);
});

test("a failure in part 3 keeps parts 1 and 2; Try again goes on", async () => {
  let failed = false;
  const { fn, requests } = script({ bodies, fail: (req, part) => part === 2 && req.step === "review" && !failed && (failed = true) });
  startRun({ original: long, stepFn: fn });
  let s = await settled();
  assert.equal(s.status, "error");
  assert.equal(s.part, 2);
  const kept = s.versions.at(-1)!.text;
  assert.equal((kept.match(/changed\d+/g) ?? []).length, 5);
  const before = requests.length;
  playRun();
  s = await settled();
  assert.equal(s.status, "done");
  assert.deepEqual([requests[before].part, requests[before].step], [2, "review"]);
  assert.equal(shape(s.versions.at(-1)!.text), long);
});

test("no change: the only version is the original, byte for byte", async () => {
  startRun({ original: long, stepFn: async (req) => ({ step: req.step, round: req.round, text: req.text, changed: false, class: "human", ai_probability: 0.1 }) });
  const s = await settled();
  assert.equal(s.versions.length, 1);
  assert.equal(joinParts(s.parts, s.bodies), long);
});

const busyStep = (fails: number, seen: string[]): StepFn => async (req) => {
  seen.push(req.step);
  if (seen.length <= fails) throw new EngineError(503, "publik_busy", "publik is busy right now. Try again in a minute.");
  return { step: req.step, round: req.round, text: req.text, changed: false, class: "human", ai_probability: 0.1 };
};

test("publik is busy: the run says so, waits, and goes on with the same step", async () => {
  busyWait.ms = 5;
  const seen: string[] = [];
  let waited = 0;
  const off = subscribe(() => void (getRun()?.waiting && getRun()?.status === "running" && waited++));
  startRun({ original: block(120), stepFn: busyStep(3, seen) });
  const s = await settled();
  off();
  assert.equal(s.status, "done");
  assert.equal(s.waiting, false);
  assert.ok(waited >= 3);
  assert.deepEqual(seen.slice(0, 4), ["styles", "styles", "styles", "styles"]);
  clearRun();
});

test("publik stays busy: after the last try the run stops with the busy message, and Try again goes on", async () => {
  busyWait.ms = 1;
  const seen: string[] = [];
  startRun({ original: block(120), stepFn: busyStep(busyWait.tries + 1, seen) });
  let s = await settled();
  assert.equal(s.status, "error");
  assert.equal(s.error?.code, "publik_busy");
  assert.equal(s.waiting, false);
  assert.equal(seen.length, busyWait.tries + 1);
  playRun();
  s = await settled();
  assert.equal(s.status, "done");
  clearRun();
});

test("Pause and Stop work while the run waits for publik", async () => {
  busyWait.ms = 40;
  const seen: string[] = [];
  startRun({ original: block(120), stepFn: busyStep(1, seen) });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(getRun()?.waiting, true);
  pauseRun();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(getRun()?.status, "paused");
  assert.equal(getRun()?.inFlight, false);
  assert.equal(seen.length, 1);
  playRun();
  assert.equal((await settled()).status, "done");
  startRun({ original: block(120), stepFn: busyStep(99, seen) });
  await new Promise((r) => setTimeout(r, 10));
  const n = seen.length;
  stopRun();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(getRun()?.status, "stopped");
  assert.equal(getRun()?.waiting, false);
  assert.equal(seen.length, n);
  clearRun();
});

test("a part that grows over the limit stays as it was", async () => {
  startRun({
    original: long,
    stepFn: async (req) => ({ step: req.step, round: req.round, text: req.step === "styles" ? req.text + " more".repeat(900) : req.text, changed: true, class: "human", ai_probability: 0.1 }),
  });
  const s = await settled();
  assert.equal(s.status, "done");
  assert.ok(s.bodies.slice(0, 2).every((b, i) => b === bodies[i]));
});

test("a text of one part: requests and versions as before", async () => {
  const text = `\n${block(400)}  \n`;
  const seen: StepRequest[] = [];
  const chances = [0.7, 0.55, 0.8, 0.9, 0.85];
  startRun({
    original: text,
    stepFn: async (req) => {
      seen.push(req);
      if (req.step === "scan") return { step: req.step, round: req.round, text: req.text, class: "ai", ai_probability: chances[req.round - 1] };
      const changed = req.step === "review";
      return { step: req.step, round: req.round, text: changed ? req.text.replace("alpha", `r${req.round}`) : req.text, changed };
    },
  });
  const s = await settled();
  assert.equal(seen[0].original, text);
  assert.equal(seen[0].text, text);
  assert.equal(s.parts.length, 1);
  assert.ok(s.versions.every((v) => v.part === undefined && !v.label.startsWith("Part")));
  assert.equal(s.versions.length, 6); // no extra "best version" row
  assert.equal(s.cursor, 2); // the version of round 2 had the lowest AI chance
  clearRun();
});

test("diff of a long text marks the changed words, not one block", () => {
  seed = 99;
  const before = randomText(5000);
  let n = 0;
  const after = before.replace(/measured/g, (m) => (n++ % 4 === 0 ? "counted" : m));
  const changed = Math.ceil(n / 4);
  assert.ok(changed > 20);
  assert.equal(changedWordCount(changedRanges(before, after, true), after), changed);
});
