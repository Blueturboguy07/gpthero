// Tests of the humanizer split and schedule. Run in web/:  npx tsx --test lib/scan/humanizer.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { costLine, runUse } from "./humanizer-cost";
import { humanizerParts, humanizerWords, joinParts, splitForHumanizer } from "./humanizer-parts";
import { busyWait, clearRuns, closeRun, getRun, humanize, leaveRun, openRun, pauseRun, playRun, startRun, stopHere, stopRun, subscribe, type HumanizerRun, type StepAnswer, type StepFn, type StepRequest } from "./humanizer-run";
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

/** The end of a run that gets "Go on" each time it asks. */
const ended = async () => {
  let s = await settled();
  for (; s.asking; s = await settled()) playRun();
  return s;
};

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
  const s = await ended();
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
  clearRuns();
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
  clearRuns();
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
  clearRuns();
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
  const s = await ended();
  assert.equal(seen[0].original, text);
  assert.equal(seen[0].text, text);
  assert.equal(s.parts.length, 1);
  assert.ok(s.versions.every((v) => v.part === undefined && !v.label.startsWith("Part")));
  assert.equal(s.versions.length, 6); // no extra "best version" row
  assert.equal(s.cursor, 2); // the version of round 2 had the lowest AI chance
  clearRuns();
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

// ------------------------------------------------------------------ nothing is paid two times (Dec 31, 2026)

/** The storage of one browser tab. */
function tab(limit = Infinity) {
  const data = new Map<string, string>();
  const sessionStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
  Object.assign(globalThis, { sessionStorage });
  return data;
}
let loads = 0;
/** The module after a reload of the page: the same storage, an empty memory. */
const reloaded = () => import(`./humanizer-run.ts?reload=${loads++}`) as Promise<typeof import("./humanizer-run")>;

/** The engine: a review is `calls` Claude calls, one for each request. `text` changes in styles and in the review. */
function engine(calls = 3, opts: { hold?: () => Promise<void> | undefined; busy?: number[] } = {}) {
  const paid: string[] = [];
  let tries = 0;
  const fn: StepFn = async (req) => {
    const base: StepAnswer = { step: req.step, round: req.round, text: req.text };
    if (req.step !== "review") paid.push(req.step);
    if (req.step === "scan") return { ...base, class: "human", ai_probability: 0.1 };
    if (req.step === "sweep") return { ...base, changed: false, ai_probability: 0.1 };
    if (req.step === "styles") return { ...base, text: req.text.replace("alpha", "styled"), changed: true, ai_probability: 0.3 };
    assert.ok(req.review, "the app asks for one Claude call at a time");
    if (opts.busy?.includes(++tries)) throw new EngineError(503, "publik_busy", "publik is busy");
    const n = Number(req.review.n ?? 0) + 1;
    paid.push(`claude ${n}`);
    await opts.hold?.();
    if (n < calls) return { ...base, changed: false, partial: true, review: { n } };
    return { ...base, text: req.text.replace("beta", "repaired"), changed: true, points: [{ point: "p", quote: "beta" }], review: { n } };
  };
  return { fn, paid };
}
const ONCE = ["styles", "sweep", "claude 1", "claude 2", "claude 3", "scan"];

test("a busy answer inside a review goes on with the next Claude call", async () => {
  tab();
  clearRuns();
  busyWait.ms = 2;
  const e = engine(3, { busy: [2, 3, 5] });
  startRun({ original: block(120), stepFn: e.fn });
  assert.equal((await settled()).outcome, "human");
  assert.deepEqual(e.paid, ONCE);
});

test("a review that never ends stops with an error", async () => {
  tab();
  clearRuns();
  const e = engine(1000);
  startRun({ original: block(120), stepFn: e.fn });
  assert.equal((await settled()).status, "error");
  assert.ok(e.paid.length <= 12);
});

test("a finished run is there after a reload, after Close, and for the same text again", async () => {
  tab();
  clearRuns();
  startRun({ original: block(120), stepFn: engine().fn });
  const end = await settled();
  const again = await reloaded();
  again.openRun(block(130));
  assert.equal(again.getRun(), null, "another text does not show it");
  again.openRun(block(120));
  const run = again.getRun()!;
  assert.deepEqual([run.status, run.outcome, run.cursor], ["done", "human", 2]);
  assert.equal(JSON.stringify(run.versions), JSON.stringify(end.versions));
  closeRun();
  const closed = await reloaded();
  closed.openRun(block(120));
  assert.equal(closed.getRun()!.closed, true);
  closed.reopenRun();
  assert.equal(closed.getRun()!.versions.length, 3);
  // A new rewrite of the same text replaces it.
  closed.startRun({ original: block(120), stepFn: engine().fn });
  assert.equal(closed.getRun()!.versions.length, 1);
  closed.clearRuns();
  assert.equal((globalThis as unknown as { sessionStorage: { getItem(k: string): string | null } }).sessionStorage.getItem("litmus:humanizer-runs"), null);
});

test("a reload in the middle of a review: Play goes on with the next Claude call", async () => {
  tab();
  clearRuns();
  let never: Promise<void> | undefined;
  const e = engine(3, { hold: () => (e.paid.at(-1) === "claude 3" ? never : undefined) });
  never = new Promise(() => {});
  startRun({ original: block(120), stepFn: e.fn });
  while (e.paid.at(-1) !== "claude 3") await new Promise((r) => setTimeout(r, 1));
  const page = await reloaded();
  page.openRun(block(120));
  const run = page.getRun()!;
  assert.deepEqual([run.status, run.step, run.inFlight, run.versions.length, run.review], ["paused", "review", false, 2, { n: 2 }]);
  clearRuns();
});

test("another page: the step in flight is recorded, then the run waits; two texts keep their runs", async () => {
  tab();
  clearRuns();
  let open: (() => void) | undefined;
  const e = engine(3, { hold: () => (e.paid.at(-1) === "claude 1" && !open ? new Promise<void>((r) => (open = r)) : undefined) });
  const [a, b] = [block(120), block(130)];
  startRun({ original: a, stepFn: e.fn });
  while (e.paid.at(-1) !== "claude 1") await new Promise((r) => setTimeout(r, 1));
  leaveRun(a);
  open!();
  const left = await settled();
  assert.deepEqual([left.status, left.step, left.review], ["paused", "review", { n: 1 }]);
  startRun({ original: b, stepFn: e.fn });
  await settled();
  openRun(a);
  assert.equal(getRun()!.original, a);
  playRun();
  assert.equal((await settled()).outcome, "human");
  assert.deepEqual(e.paid, [...ONCE.slice(0, 3), ...ONCE, ...ONCE.slice(3)]);
  openRun(b);
  assert.equal(getRun()!.versions.length, 3);
});

test("a very long run fits: the checked versions stay, and a full storage is no fault", async () => {
  const data = tab();
  clearRuns();
  const { saveRuns } = await import("./humanizer-kept");
  startRun({ original: block(120), stepFn: engine().fn });
  const run = await settled();
  const text = "x".repeat(60_000);
  const versions = Array.from({ length: 150 }, (_, i) => ({ ...run.versions[1], text, label: `v${i}`, ai_probability: i % 8 ? undefined : 0.5 }));
  saveRuns([{ ...run, versions, cursor: 99 }, run]);
  assert.ok(data.get("litmus:humanizer-runs")!.length < 2_000_000);
  const page = await reloaded();
  page.openRun(run.original);
  const back = page.getRun()!;
  assert.deepEqual([back.versions[0].label, back.versions[back.cursor].label, back.versions.at(-1)!.label], ["v0", "v99", "v149"]);
  assert.equal(back.versions.filter((v) => v.ai_probability === 0.5).length, 19);
  const full = tab(1000);
  startRun({ original: block(120), stepFn: engine().fn });
  assert.equal((await settled()).outcome, "human");
  assert.equal(full.size, 0);
  clearRuns();
});

test("a rewrite of 60,000 characters that does not fit is not lost: original, newest and selected version stay", async () => {
  tab();
  clearRuns();
  const { saveRuns, loadRuns } = await import("./humanizer-kept");
  startRun({ original: block(120), stepFn: engine().fn });
  const run = await settled();
  // 4 parts, 5 AI checks each, and the rewrites are 10% longer than the text.
  const versions = Array.from({ length: 125 }, (_, i) => ({ ...run.versions[1], text: `${i}`.padEnd(66_000, "x"), ai_probability: i % 4 ? undefined : 0.5 }));
  saveRuns([{ ...run, original: "x".repeat(60_000), versions, cursor: 50 }]);
  const [back] = loadRuns();
  assert.deepEqual(back?.versions.map((v) => Number(v.text.split("x")[0])), [0, 50, 124]);
  assert.equal(back.cursor, 1);
  clearRuns();
});

test("spaces and line breaks around the text: the rewrite that was paid shows, and no new one starts", async () => {
  tab();
  clearRuns();
  const e = engine();
  humanize({ original: block(120), stepFn: e.fn });
  await settled();
  for (const same of [`${block(120)}\n`, `\n\n  ${block(120)} \r\n`, `\u00a0${block(120)}`]) {
    humanize({ original: same, stepFn: e.fn });
    assert.equal((await settled()).versions.length, 3);
    const page = await reloaded();
    page.openRun(same);
    assert.equal(page.getRun()?.versions.length, 3, "after a reload");
  }
  assert.deepEqual(e.paid, ONCE);
  // A run that waits goes on; "Start a new rewrite" replaces the kept one; a change inside the text is another text.
  startRun({ original: `${block(120)} `, stepFn: e.fn });
  leaveRun(block(120));
  assert.equal((await settled()).status, "paused");
  humanize({ original: block(120), stepFn: e.fn });
  assert.equal((await settled()).outcome, "human");
  assert.deepEqual(e.paid, [...ONCE, ...ONCE]);
  assert.equal(JSON.parse(sessionStorage.getItem("litmus:humanizer-runs")!).length, 1);
  humanize({ original: block(120).replace(" ", "  "), stepFn: e.fn });
  await settled();
  assert.equal(e.paid.length, 3 * ONCE.length);
  clearRuns();
});

// ------------------------------------------------------------------ the question after round 3 (Dec 31, 2026)

/** An engine whose text never passes, or passes in round `pass`. Every sweep changes one word. */
function stubborn(pass = 99, chances = [0.9, 0.6, 0.7, 0.8, 0.65]) {
  const paid: string[] = [];
  let k = 0;
  const fn: StepFn = async (req) => {
    paid.push(`${req.round} ${req.step}`);
    const base: StepAnswer = { step: req.step, round: req.round, text: req.text };
    if (req.step === "scan") return { ...base, class: req.round >= pass ? "human" : "ai", ai_probability: req.round >= pass ? 0.1 : chances[req.round - 1] };
    if (req.step === "review") return { ...base, changed: false };
    return { ...base, text: req.text.replace("alpha", `changed${k++}`), changed: true, ai_probability: 0.1 };
  };
  return { fn, paid };
}

test("still AI after round 3: the run asks, and Go on continues with round 4 with nothing paid two times", async () => {
  tab();
  clearRuns();
  const e = stubborn(4);
  startRun({ original: block(120), stepFn: e.fn });
  const s = await settled();
  assert.deepEqual([s.status, s.asking, s.round, s.step, s.versions.length], ["paused", true, 3, "scan", 5]);
  const before = [...e.paid];
  assert.equal(before.at(-1), "3 scan");
  playRun();
  const end = await settled();
  assert.deepEqual([end.status, end.outcome, end.asking, end.round], ["done", "human", false, 4]);
  assert.deepEqual(e.paid.slice(before.length), ["4 sweep", "4 review", "4 scan"]);
  assert.equal(new Set(e.paid).size, e.paid.length);
  clearRuns();
});

test("the question stays after a reload, Close, another page and a second press on Humanize", async () => {
  tab();
  clearRuns();
  const e = stubborn();
  startRun({ original: block(120), stepFn: e.fn });
  await settled();
  const n = e.paid.length;
  leaveRun(block(120));
  humanize({ original: `${block(120)}\n`, stepFn: e.fn });
  closeRun();
  const page = await reloaded();
  page.openRun(block(120));
  page.reopenRun();
  page.humanize({ original: block(120), stepFn: e.fn });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([page.getRun()!.status, page.getRun()!.asking, page.getRun()!.round], ["paused", true, 3]);
  assert.equal(e.paid.length, n, "nothing is paid while the question is open");
  clearRuns();
});

test("Stop here ends like the last round: all versions, and the best one is selected", async () => {
  tab();
  clearRuns();
  const e = stubborn();
  startRun({ original: block(120), stepFn: e.fn });
  const open = await settled();
  const n = e.paid.length;
  stopHere();
  const s = getRun()!;
  assert.deepEqual([s.status, s.outcome, s.asking, s.round], ["done", "max_rounds", false, 3]);
  assert.equal(s.versions.length, open.versions.length);
  assert.equal(s.versions[s.cursor].ai_probability, 0.6);
  playRun();
  assert.equal(e.paid.length, n);
  clearRuns();
});

test("Pause in the third AI check: the question comes, and one Play is enough", async () => {
  tab();
  clearRuns();
  const e = stubborn(4);
  startRun({ original: block(120), stepFn: (req, signal) => (req.step === "scan" && req.round === 3 && pauseRun(), e.fn(req, signal)) });
  assert.equal((await settled()).asking, true);
  playRun();
  assert.equal((await settled()).outcome, "human");
  clearRuns();
});

test("a long text asks one time for each part; Stop here keeps the best version of the part and the parts after it", async () => {
  tab();
  clearRuns();
  const chances = [0.9, 0.55, 0.8, 0.7, 0.6];
  const run = () => script({ bodies, scan: (part, round) => (part === 2 ? 0.1 : chances[round - 1]) });
  const a = run();
  startRun({ original: long, stepFn: a.fn });
  const asked: number[] = [];
  let s = await settled();
  for (; s.asking; s = await settled()) {
    asked.push(s.part);
    playRun();
  }
  assert.deepEqual([asked, s.outcome, s.results.length], [[0, 1], "max_rounds", 3]);
  const b = run();
  startRun({ original: long, stepFn: b.fn });
  await settled();
  playRun();
  await settled();
  stopHere();
  s = getRun()!;
  assert.deepEqual([s.status, s.outcome, s.part, s.cursor], ["stopped", "stopped", 1, s.versions.length - 1]);
  assert.equal(s.versions.at(-1)!.label, "Part 2 · best version (round 2)");
  assert.equal(splitForHumanizer(s.versions.at(-1)!.text)![2].body, bodies[2]);
  assert.equal(shape(s.versions.at(-1)!.text), long);
  assert.ok(b.requests.every((r) => r.part < 2));
  clearRuns();
});

// ------------------------------------------------------------------ the line before the start (Dec 31, 2026)

test("the line says the share of the plan, or of what is left, and never an amount", () => {
  const plan = (month: number, used = 0, extra = 0) => ({ left: month - used + extra, plan: month, planLeft: month - used });
  const credit = (left: number) => ({ left, plan: 0, planLeft: 0 });
  const M = 1_000_000;
  const said = (words: number, l: Parameters<typeof costLine>[1]) => costLine(words, l)?.replace("This text can use ", "").replace(" You can stop at any time and keep the last version.", "") ?? null;
  assert.equal(said(700, plan(3 * M)), "up to about a quarter of your plan for this month.");
  assert.equal(said(1000, plan(3.3 * M)), "up to about a third of your plan for this month.");
  assert.equal(said(700, plan(8 * M)), null, "under a tenth of what is left");
  assert.equal(said(700, plan(8 * M, 6.5 * M)), "up to about half of what you have left.", "a small share of the plan, a large share of the rest");
  assert.equal(said(700, plan(3 * M, 2.9 * M, 1.4 * M)), "up to about half of what you have left.", "the plan alone cannot pay for it");
  assert.equal(said(700, credit(1.4 * M)), "up to about half of what you have left.");
  assert.equal(said(700, credit(0.8 * M)), "nearly all of what you have left.");
  assert.equal(said(700, credit(0.5 * M)), "all that you have left.");
  assert.equal(said(700, credit(20 * M)), null);
  for (const none of [null, credit(0), credit(NaN)]) assert.equal(said(700, none), null);
  for (let w = 40; w < 11_000; w += 7) {
    assert.ok(runUse(w + 7) >= runUse(w) * 0.9, `${w} words`);
    const line = costLine(w, plan(20 * M, 5 * M));
    if (line) assert.match(line, /^This text can use [a-z ]+\. You can stop at any time and keep the last version\.$/);
  }
  assert.ok(runUse(10_000) > 4 * runUse(2000) && runUse(10_000) < 4 * runUse(3000));
});
