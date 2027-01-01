// Tests of the humanizer split and schedule. Run in web/:  npx tsx --test lib/scan/humanizer.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyLimitMessage } from "./engine";
import { costLine, runUse } from "./humanizer-cost";
import { humanizerParts, humanizerWords, joinParts, splitForHumanizer } from "./humanizer-parts";
import { busyWait, clearRuns, closeRun, getRun, humanize, leaveRun, openRun, pauseRun, playRun, startRun, stopHere, stopNow, stopRun, subscribe, type HumanizerRun, type StepAnswer, type StepFn, type StepRequest } from "./humanizer-run";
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
function script(opts: { sweeps?: boolean; scan?: (part: number, round: number) => number; fail?: (req: StepRequest, part: number) => boolean; bodies: string[] }) {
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
    if (req.step === "sweep" && !opts.sweeps) return { ...base, changed: false, ai_probability: 0.4 };
    const text = req.text.replace("alpha", `changed${k++}`);
    return { ...base, text: `\n${text}\n`, changed: true, ai_probability: req.step === "sweep" ? 0.1 : 0.4, points: [{ point: `p${part}`, quote: "beta" }] };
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
    ["styles", "sweep", "scan", "review", "scan"],
  );
  // Part 2 does not pass in round 1: no review there.
  assert.deepEqual(
    requests.filter((r) => r.part === 1).map((r) => `${r.round} ${r.step}`),
    ["1 styles", "1 sweep", "1 scan", "2 sweep", "2 scan", "2 review", "2 scan"],
  );
  // The checklist never goes to another part.
  const reviews = requests.filter((r) => r.step === "review");
  assert.deepEqual(reviews.map((r) => r.points?.[0].point), [undefined, undefined, undefined]);
  for (const v of s.versions) assert.equal(shape(v.text), long);
  assert.equal(s.versions[0].ai_probability, 0.9); // the check of a part never goes on the original
  assert.equal(s.cursor, s.versions.length - 1);
  assert.equal(s.versions.at(-1)!.label, "Part 3 · Round 1 · Claude review");
  assert.equal(s.results.length, 3);
});

test("a part that does not pass keeps its best version, and the run goes on", async () => {
  const chances = [0.7, 0.55, 0.8, 0.9, 0.85, 0.7, 0.75, 0.6, 0.9, 0.8];
  const { fn, requests } = script({ bodies, scan: (part, round) => (part === 1 ? chances[round - 1] : 0.1), sweeps: true });
  startRun({ original: long, stepFn: fn });
  const s = await ended();
  assert.equal(s.outcome, "max_rounds");
  assert.deepEqual(s.results.map((r) => [r.class, r.meaning]), [["human", "kept"], ["ai", "kept"], ["human", "kept"]]);
  const best = s.versions.findIndex((v) => v.label === "Part 2 · best version (round 2)");
  assert.ok(best > 0);
  assert.equal(s.versions[best + 1].label, "Part 2 · Round 10 · Claude review");
  assert.equal(requests.filter((r) => r.part === 1 && r.step === "review").length, 1);
  const last = splitForHumanizer(s.versions.at(-1)!.text)!;
  assert.equal(last[1].body, splitForHumanizer(s.versions[best + 1].text)![1].body);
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

test("the daily limit of publik: the run stops at once and says when it starts again, and Try again goes on", async () => {
  busyWait.ms = 1;
  let tries = 0;
  startRun({
    original: block(120),
    stepFn: async (req) => {
      if (++tries === 1) throw new EngineError(429, "daily_cap_reached", "You reached the daily limit of publik. It starts again at midnight UTC.");
      return { step: req.step, round: req.round, text: req.text, changed: false, class: "human", ai_probability: 0.1 };
    },
  });
  let s = await settled();
  assert.deepEqual([s.status, s.error?.code, tries], ["error", "daily_cap_reached", 1]);
  assert.equal(s.error?.message, dailyLimitMessage());
  playRun();
  s = await settled();
  assert.equal(s.status, "done");
  const zone = process.env.TZ;
  const at = (tz: string, now: string) => ((process.env.TZ = tz), dailyLimitMessage(new Date(now)).replace(/\s/g, " "));
  assert.match(at("America/Los_Angeles", "2027-01-01T20:00:00Z"), /again on Friday at 0?4:00 PM\.$/);
  assert.match(at("America/Los_Angeles", "2027-01-02T01:00:00Z"), /again on Saturday at 0?4:00 PM\.$/);
  assert.match(at("Asia/Kolkata", "2027-01-01T04:00:00Z"), /again on Saturday at 0?5:30 AM\.$/);
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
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
  const chances = [0.7, 0.55, 0.8, 0.9, 0.85, 0.7, 0.75, 0.6, 0.9, 0.8];
  startRun({
    original: text,
    stepFn: async (req) => {
      seen.push(req);
      if (req.step === "scan") return { step: req.step, round: req.round, text: req.text, class: "ai", ai_probability: chances[req.round - 1] };
      const changed = req.step === "sweep";
      return { step: req.step, round: req.round, text: changed ? req.text.replace("alpha", `r${req.round}`) : req.text, changed, ai_probability: 0.1 };
    },
  });
  const s = await ended();
  assert.equal(seen[0].original, text);
  assert.equal(seen[0].text, text);
  assert.equal(s.parts.length, 1);
  assert.ok(s.versions.every((v) => v.part === undefined && !v.label.startsWith("Part")));
  // The version of round 2 had the lowest AI chance: it gets the review, and the run ends with it.
  assert.equal(s.versions.length, 12);
  assert.equal(s.cursor, 11);
  assert.deepEqual([s.versions[11].label, s.versions[11].text, s.versions[11].best, s.versions[11].meaning], ["Best version (round 2)", s.versions[2].text, true, "kept"]);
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
const ONCE = ["styles", "sweep", "scan", "claude 1", "claude 2", "claude 3", "scan"];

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
  assert.ok(e.paid.length <= 13);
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
  assert.deepEqual(e.paid, [...ONCE.slice(0, 4), ...ONCE, ...ONCE.slice(4)]);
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
  // 4 parts, 5 AI checks each, and the rewrites are 10% longer than the text. No version shares much with the one before it.
  const versions = Array.from({ length: 125 }, (_, i) => ({ ...run.versions[1], text: `${i}`.padEnd(66_000, "x") + i, ai_probability: i % 4 ? undefined : 0.5 }));
  saveRuns([{ ...run, original: "x".repeat(60_000), versions, cursor: 50 }]);
  const [back] = loadRuns();
  assert.deepEqual(back?.versions.map((v) => Number(v.text.split("x")[0])), [0, 50, 124]);
  assert.equal(back.cursor, 1);
  clearRuns();
});

test("a text of more than 50,000 characters that never passes: all versions with an AI check are there after a reload", async () => {
  const data = tab();
  clearRuns();
  const cut = Array.from({ length: 4 }, (_, i) => block(2400, `${i}é😀.`));
  const text = cut.join("\n\n");
  let k = 0;
  const change = (t: string) => t.replace("alpha", `new${k++}`).replace(/theta(?!.*theta)/, `end${k++}`);
  startRun({
    original: text,
    stepFn: async ({ step, round, text }) =>
      step === "scan" ? { step, round, text, class: "ai", ai_probability: 0.9 - round / 100 } : step === "review" ? { step, round, text, changed: false } : { step, round, text: change(text), changed: true, ai_probability: 0.5 },
  });
  const s = await ended();
  assert.ok(text.length > 50_000 && s.parts.length === 4 && JSON.stringify(s).length > 5_000_000);
  const back = (await import("./humanizer-kept")).loadRuns()[0];
  const checked = (r: HumanizerRun) => r.versions.filter((v) => typeof v.ai_probability === "number").map((v) => v.label + v.text);
  assert.ok(checked(s).length >= 40);
  assert.deepEqual(checked(back), checked(s));
  assert.equal(back.versions[back.cursor].text, s.versions[s.cursor].text);
  assert.ok(data.get("litmus:humanizer-runs")!.length < 2_000_000);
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
function stubborn(pass = 99, chances = [0.9, 0.6, 0.7, 0.8, 0.65, 0.5, 0.55, 0.7, 0.6, 0.9]) {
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
  assert.deepEqual(before.filter((x) => x.endsWith("review")), [], "no review of a text that reads as AI");
  assert.deepEqual(e.paid.slice(before.length), ["4 sweep", "4 scan", "4 review"]);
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

test("Stop here ends like the last round: one review of the best version, which is then selected", async () => {
  tab();
  clearRuns();
  const e = stubborn();
  startRun({ original: block(120), stepFn: e.fn });
  const open = await settled();
  const n = e.paid.length;
  stopHere();
  const s = await settled();
  assert.deepEqual([s.status, s.outcome, s.asking, s.round], ["done", "max_rounds", false, 3]);
  assert.deepEqual(e.paid.slice(n), ["3 review"]);
  assert.equal(s.versions.length, open.versions.length + 1);
  const end = s.versions[s.cursor];
  assert.deepEqual([end.label, end.ai_probability, end.meaning, end.best], ["Best version (round 2)", 0.6, "kept", true]);
  playRun();
  assert.equal(e.paid.length, n + 1);
  clearRuns();
});

test("ten rounds: a text that passes in round 8 is asked about one time, and one that never passes ends after round 10", async () => {
  tab();
  clearRuns();
  for (const [pass, outcome, last] of [[8, "human", 8], [99, "max_rounds", 10]] as const) {
    const e = stubborn(pass);
    startRun({ original: block(120), stepFn: e.fn });
    assert.deepEqual([(await settled()).asking, getRun()!.round], [true, 3]);
    playRun();
    const s = await settled();
    assert.deepEqual([s.status, s.asking, s.outcome, s.round], ["done", false, outcome, last]);
    assert.equal(e.paid.filter((x) => x.endsWith("scan")).length, last);
    assert.deepEqual(e.paid.filter((x) => x.endsWith("review")), [`${last} review`], "Claude checks one version");
    if (last === 10) assert.deepEqual([s.versions.at(-1)!.label, s.versions.at(-1)!.ai_probability], ["Best version (round 6)", 0.5]);
  }
  clearRuns();
});

test("Stop now pays nothing: the run ends with the best version, which says that its meaning is not checked", async () => {
  tab();
  clearRuns();
  const e = stubborn();
  startRun({ original: block(120), stepFn: e.fn });
  const open = await settled();
  const n = e.paid.length;
  stopNow();
  const s = getRun()!;
  assert.deepEqual([s.status, s.outcome, s.asking, s.round], ["done", "max_rounds", false, 3]);
  assert.equal(s.versions.length, open.versions.length + 1);
  const end = s.versions[s.cursor];
  assert.deepEqual([end.label, end.ai_probability, end.meaning, end.best], ["Best version (round 2)", 0.6, undefined, true]);
  playRun();
  stopHere();
  stopNow();
  const page = await reloaded();
  page.openRun(block(120));
  page.playRun();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([page.getRun()!.status, page.getRun()!.versions.at(-1)!.meaning, getRun()!.versions.length], ["done", undefined, s.versions.length]);
  assert.equal(e.paid.length, n, "nothing is paid after Stop now");
  clearRuns();
});

test("Stop after the question: the best version is selected, unless the newest one has a lower AI estimate", async () => {
  for (const [estimate, want] of [[0.85, "Best version (round 2)"], [0.3, "Round 5 · sweep 1"]] as const) {
    tab();
    clearRuns();
    const e = stubborn();
    const fn: StepFn = async (req, signal) => {
      if (req.round === 5 && req.text.includes("stop")) return new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new DOMException("x", "AbortError"))));
      const ans = await e.fn(req, signal);
      return req.round === 5 && req.step === "sweep" ? { ...ans, text: `${ans.text} stop`, ai_probability: estimate } : ans;
    };
    startRun({ original: block(120), stepFn: fn });
    await settled();
    playRun();
    await new Promise((r) => setTimeout(r, 20));
    const open = getRun()!;
    assert.deepEqual([open.round, open.step, open.best?.ai_probability], [5, "sweep", 0.6]);
    stopRun();
    const s = getRun()!;
    const end = s.versions[s.cursor];
    assert.deepEqual([s.status, s.outcome, end.label, end.ai_probability, end.best], ["stopped", "stopped", want, want[0] === "B" ? 0.6 : undefined, want[0] === "B" || undefined]);
    assert.ok(s.versions.some((v) => v.label === "Round 5 · sweep 1"), "the newest version stays in the list");
    clearRuns();
  }
});

test("Stop now in part 2 of a long text: the best version of that part, and the parts after it do not change", async () => {
  tab();
  clearRuns();
  const chances = [0.9, 0.55, 0.8];
  const e = script({ bodies, scan: (part, round) => (part === 1 ? chances[round - 1] : 0.1), sweeps: true });
  startRun({ original: long, stepFn: e.fn });
  assert.equal((await settled()).part, 1);
  const n = e.requests.length;
  stopNow();
  const s = getRun()!;
  assert.deepEqual([s.status, s.outcome, s.part, s.asking, s.cursor], ["stopped", "stopped", 1, false, s.versions.length - 1]);
  assert.deepEqual([s.versions.at(-1)!.label, s.versions.at(-1)!.meaning], ["Part 2 · best version (round 2)", undefined]);
  assert.equal(splitForHumanizer(s.versions.at(-1)!.text)![2].body, bodies[2]);
  assert.equal(shape(s.versions.at(-1)!.text), long);
  assert.equal(e.requests.length, n);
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
  const chances = [0.9, 0.55, 0.8, 0.7, 0.6, 0.6, 0.7, 0.8, 0.9, 0.7];
  const run = () => script({ bodies, scan: (part, round) => (part === 2 ? 0.1 : chances[round - 1]), sweeps: true });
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
  s = await settled();
  assert.deepEqual([s.status, s.outcome, s.part, s.cursor], ["stopped", "stopped", 1, s.versions.length - 1]);
  assert.deepEqual(s.versions.slice(-2).map((v) => v.label), ["Part 2 · best version (round 2)", "Part 2 · Round 3 · Claude review"]);
  assert.equal(splitForHumanizer(s.versions.at(-1)!.text)![2].body, bodies[2]);
  assert.equal(shape(s.versions.at(-1)!.text), long);
  assert.ok(b.requests.every((r) => r.part < 2));
  clearRuns();
});

// ------------------------------------------------------------------ the AI check first, then Claude (Dec 31, 2026)

/** An engine with a memory: which texts got an AI check, and which ones a meaning check. `pass`: does this text read as
 *  human? `problems`: how many problems does Claude find in it? A repair removes them. */
function judge(pass: (k: number) => boolean, problems: (k: number) => number = () => 0, calls = 2) {
  const scanned = new Map<string, number>();
  const reviewed = new Map<string, boolean>();
  const paid: string[] = [];
  const asked: StepRequest[] = [];
  let word = 0;
  const change = (t: string) => t.replace(/alpha|changed\d+/, `changed${++word}`);
  const fn: StepFn = async (req) => {
    const base: StepAnswer = { step: req.step, round: req.round, text: req.text };
    const k = Number(/changed(\d+)/.exec(req.text)?.[1] ?? 0);
    if (req.step === "scan") {
      const human = pass(k);
      scanned.set(req.text.trim(), human ? 0.1 : 0.5 + ((k * 37) % 50) / 100);
      paid.push("scan");
      return { ...base, class: human ? "human" : "ai", ai_probability: scanned.get(req.text.trim())! };
    }
    if (req.step !== "review") {
      paid.push(req.step);
      return { ...base, text: change(req.text), changed: true, ai_probability: 0.1 };
    }
    asked.push(req);
    const n = Number(req.review!.for === req.text ? (req.review!.n ?? 0) : 0) + 1;
    const points = req.points ?? (req.review!.points as StepRequest["points"]) ?? [{ point: "p", quote: "beta" }];
    paid.push(n === 1 && !req.points ? "claude points" : "claude check");
    if (n < calls) return { ...base, changed: false, partial: true, review: { n, for: req.text, points } };
    const text = problems(k) ? change(req.text) : req.text;
    reviewed.set(req.text.trim(), !problems(k)).set(text.trim(), true);
    return { ...base, text, changed: text !== req.text, lost: [], fixed: problems(k) ? ["x"] : [], points, review: { n: calls, for: text, points } };
  };
  return { fn, paid, asked, scanned, reviewed };
}
const meanings = (s: HumanizerRun) => s.versions.slice(1).map((v) => v.meaning);

test("Claude reviews only the text that passes the AI check, and every other version says so", async () => {
  tab();
  clearRuns();
  const e = judge((k) => k >= 4);
  startRun({ original: block(120), stepFn: e.fn });
  const s = await settled();
  assert.deepEqual(e.paid, ["styles", "sweep", "scan", "sweep", "scan", "sweep", "scan", "claude points", "claude check"]);
  assert.deepEqual([s.outcome, s.round, s.cursor], ["human", 3, s.versions.length - 1]);
  assert.deepEqual(meanings(s), [undefined, undefined, undefined, "kept"]);
  clearRuns();
});

test("a repair by Claude gets a new AI check; when it reads as AI, the run goes on and asks for no new points", async () => {
  tab();
  clearRuns();
  // 1 styles, 2 sweep (passes, a problem), 3 the repair (reads as AI), 4 sweep (passes, no problem)
  const e = judge((k) => k === 2 || k === 4, (k) => (k === 2 ? 1 : 0));
  startRun({ original: block(120), stepFn: e.fn });
  const s = await settled();
  assert.deepEqual(e.paid, ["styles", "sweep", "scan", "claude points", "claude check", "scan", "sweep", "scan", "claude check", "claude check"]);
  assert.deepEqual([s.outcome, s.round], ["human", 2]);
  assert.deepEqual(meanings(s), [undefined, "problem", "kept", "kept"]);
  clearRuns();
});

test("whatever the checks say, a run that ends gives a version with both checks (not after Stop now), and Claude reviews at most one time for each round", async () => {
  tab();
  for (let k = 1; k <= 400; k++) {
    clearRuns();
    seed = k * 7919;
    const dice = Array.from({ length: 60 }, () => [rnd(100) < 25, rnd(100) < 50]);
    const e = judge((i) => dice[i % 60][0], (i) => (dice[i % 60][1] ? 1 : 0));
    startRun({ original: k % 4 ? block(120) : long, stepFn: e.fn });
    let s = await settled();
    let free = false;
    for (; s.asking; s = await settled()) {
      const answer = rnd(4);
      if (answer > 1) playRun();
      else if (answer) stopHere();
      else {
        free = true;
        const own = s.versions.filter((v, i) => i && (v.part ?? 0) === s.part && v.ai_probability !== undefined && v.meaning !== "problem");
        stopNow();
        assert.equal(getRun()!.results[s.part].ai_probability, Math.min(...own.map((v) => v.ai_probability!)), `case ${k}: the best version`);
      }
    }
    assert.ok(s.status === "done" || s.outcome === "stopped", `case ${k}`);
    const end = s.bodies.slice(0, s.part + 1).map((b) => b.trim());
    for (const [i, body] of end.entries()) {
      assert.equal(s.results[i].ai_probability, e.scanned.get(body), `case ${k}: AI check`);
      if (!free || i < s.part) assert.ok(e.reviewed.has(body), `case ${k}: meaning check`);
      assert.equal(s.results[i].meaning, e.reviewed.has(body) ? "kept" : undefined, `case ${k}: says what was checked`);
    }
    if (s.status === "done") assert.deepEqual([s.versions.at(-1)!.best, s.cursor], [true, s.versions.length - 1]);
    for (const v of s.versions.slice(1)) {
      const body = splitForHumanizer(v.text)![v.part ?? 0].body.trim();
      const known = e.reviewed.get(body);
      assert.equal(v.meaning, known === undefined ? undefined : known ? "kept" : "problem", `case ${k}: ${v.label}`);
    }
    for (let part = 0; part < s.parts.length; part++) {
      const own = e.asked.filter((r) => r.original === s.parts[part].body);
      assert.ok(own.length <= 2 * 10, `case ${k}: ${own.length / 2} reviews`);
      assert.ok(own.filter((r) => !r.points && !r.review!.n).length <= 1, `case ${k}: the points are asked one time`);
    }
  }
  clearRuns();
});

/** What the page before this change saved, in the middle of a run. */
function savedBefore(patch: Partial<HumanizerRun>): HumanizerRun {
  const text = block(120);
  const v = (label: string, step: StepAnswer["step"], round: number, word: string, p?: number) => ({ text: text.replace("alpha", word), label, step, round, ...(p ? { ai_probability: p, class: "ai" as const } : {}) });
  const versions = [
    { text, label: "Original", round: 0, step: "original" as const, ai_probability: 0.9, class: "ai" as const },
    v("Round 1 · sweep 1", "sweep", 1, "changed1"),
    v("Round 1 · Claude review", "review", 1, "changed2", 0.8),
    v("Round 2 · sweep 1", "sweep", 2, "changed3"),
  ];
  const points = [{ point: "p", quote: "beta" }];
  const best = { body: versions[2].text, round: 1, class: "ai" as const, ai_probability: 0.8 };
  const log = [
    { part: 0, round: 1, step: "sweep" as const, sweep: 1, changed: true },
    { part: 0, round: 1, step: "review" as const, changed: true },
    { part: 0, round: 1, step: "scan" as const, changed: false, class: "ai" as const, ai_probability: 0.8 },
    { part: 0, round: 2, step: "sweep" as const, sweep: 1, changed: true },
  ];
  return {
    id: 1, original: text, status: "paused", parts: [{ lead: "", body: text, trail: "" }], bodies: [versions[3].text], part: 0, results: [], best, round: 2, step: "review", sweep: 1,
    inFlight: false, pausing: false, stepStartedAt: null, versions, cursor: 3, log, lastScan: { round: 1, class: "ai", ai_probability: 0.8 }, error: null, outcome: null, points, ...patch,
  };
}
const goesOn = async (run: HumanizerRun, fn: StepFn) => {
  tab().set("litmus:humanizer-runs", JSON.stringify([run]));
  const page = await reloaded();
  page.openRun(run.original);
  const open = page.getRun()!;
  // The reloaded page has the real engine: a new run with `fn`, stopped at once, gives the kept run the test engine.
  page.startRun({ original: block(130), stepFn: fn });
  page.openRun(run.original);
  page.playRun();
  while (page.getRun()!.status === "running") await new Promise((r) => setTimeout(r, 1));
  return { open, end: page.getRun()! };
};

test("a run that the page before this change saved goes on in the new order, and nothing is paid two times", async () => {
  // A reload in the review of round 2: the list of points is paid, the check is not.
  const text = savedBefore({}).bodies[0];
  const notes = { n: 1, for: text, points: [{ point: "p", quote: "beta" }] };
  let e = judge(() => true);
  let { open, end } = await goesOn(savedBefore({ review: notes, points: undefined }), e.fn);
  assert.deepEqual([open.status, open.step, open.meaning, open.best?.meaning], ["paused", "scan", undefined, "kept"]);
  assert.deepEqual(meanings(open), [undefined, "kept", undefined]);
  assert.deepEqual([end.status, end.outcome], ["done", "human"]);
  assert.deepEqual(e.paid.filter((x) => x.startsWith("claude")), ["claude check"]);
  // The same, and the text reads as AI: the points stay for the review of a later round.
  e = judge((k) => k !== 3);
  ({ end } = await goesOn(savedBefore({ review: notes, points: undefined, status: "error", error: { code: "insufficient_credit", message: "" } }), e.fn));
  assert.deepEqual([end.status, end.outcome, e.paid.filter((x) => x === "claude points").length], ["done", "human", 0]);
  // A reload in the AI check after the review of round 2: both checks are there at the end of the AI check.
  const reviewed = savedBefore({ step: "scan" });
  e = judge(() => true);
  ({ end } = await goesOn({ ...reviewed, log: [...reviewed.log, { part: 0, round: 2, step: "review", changed: false }] }, e.fn));
  assert.deepEqual([end.status, end.outcome, e.paid.filter((x) => x.startsWith("claude"))], ["done", "human", []]);
  // An ended run keeps its best version.
  ({ open } = await goesOn(savedBefore({ status: "done", outcome: "max_rounds", cursor: 2 }), e.fn));
  assert.deepEqual([open.status, open.cursor, open.versions.findIndex((v) => v.best)], ["done", 2, 2]);
});

test("a run of the live page (5 rounds) that waits in round 4 or 5 asks before it pays for more rounds", async () => {
  for (const round of [4, 5]) {
    const e = stubborn();
    const { open, end } = await goesOn(savedBefore({ round, step: "sweep" }), e.fn);
    assert.deepEqual([open.status, end.status, end.asking, end.round], ["paused", "paused", true, round]);
    assert.equal(Math.max(...e.paid.map((x) => parseInt(x))), round);
  }
});

// ------------------------------------------------------------------ the line before the start (Dec 31, 2026)

test("the line says the share of the plan, or of what is left, and never an amount", () => {
  const plan = (month: number, used = 0, extra = 0) => ({ left: month - used + extra, plan: month, planLeft: month - used });
  const credit = (left: number) => ({ left, plan: 0, planLeft: 0 });
  const M = 1_000_000;
  const said = (words: number, l: Parameters<typeof costLine>[1]) => costLine(words, l)?.replace("This text can use ", "").replace(" You can stop at any time and keep the last version.", "") ?? null;
  assert.equal(said(700, plan(2 * M)), "up to about a quarter of your plan for this month.");
  assert.equal(said(1000, plan(1.3 * M)), "up to about half of your plan for this month.");
  assert.equal(said(700, plan(8 * M)), null, "under a tenth of what is left");
  assert.equal(said(700, plan(8 * M, 7.3 * M)), "up to about two thirds of what you have left.", "a small share of the plan, a large share of the rest");
  assert.equal(said(700, plan(3 * M, 2.9 * M, 0.6 * M)), "up to about two thirds of what you have left.", "the plan alone cannot pay for it");
  assert.equal(said(700, credit(0.63 * M)), "up to about two thirds of what you have left.");
  assert.equal(said(700, credit(0.5 * M)), "nearly all of what you have left.");
  assert.equal(said(700, credit(0.3 * M)), "all that you have left.");
  assert.equal(said(700, credit(20 * M)), null);
  for (const none of [null, credit(0), credit(NaN)]) assert.equal(said(700, none), null);
  for (let w = 40; w < 11_000; w += 7) {
    assert.ok(runUse(w + 7) >= runUse(w) * 0.9, `${w} words`);
    const line = costLine(w, plan(20 * M, 5 * M));
    if (line) assert.match(line, /^This text can use [a-z ]+\. You can stop at any time and keep the last version\.$/);
  }
  assert.ok(runUse(10_000) > 4 * runUse(2000) && runUse(10_000) < 4 * runUse(3000));
});
