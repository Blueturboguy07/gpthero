"use client";

// The live humanizer run. The client runs the schedule, one engine step per request:
//
//   for round = 1..10:
//       if round == 1: styles
//       sweep, repeated while (changed and ai_probability >= 0.2 and sweeps in this round < 6)
//       scan (costs the person nothing)
//       class == "human": review (Claude). No change: the run ends. A repair: scan again, and stop when class == "human"
//       after round 3: ask the person "Go on?" (rounds 4 to 10 run only after "Go on")
//   no round is left, or "Check meaning and stop": review the best version one time; after a repair, scan it again
//
// A run that ends gives a version with both checks. Every other version says that its meaning is not checked, also the
// best version after "Stop now", which ends the run at the question with nothing more to pay.
//
// A text over the limit of one request runs the schedule for part 1, then part 2, and so on (humanizer-parts.ts).
// Every version is the full document: the finished parts, the current part and the parts not started.
//
// The run lives in module memory (like lib/scan/store.ts), so the result panel (controls) and the document pane
// (the text of the selected version) read the same state. One run at a time. The last runs of this tab are kept
// (humanizer-kept.ts): a reload, Close, a new scan or another page does not lose a rewrite that the person paid for.

import { useSyncExternalStore } from "react";
import { isHostedClient } from "@/lib/publik/client";
import { onSignOut } from "@/lib/publik/signed-out";
import { engineFetch, errorMessage } from "./engine";
import { atRest, loadRuns, MAX_RUNS, saveRuns } from "./humanizer-kept";
import { HUMANIZER_MAX_WORDS, humanizerWords, joinParts, splitForHumanizer, type TextPart } from "./humanizer-parts";
import { EngineError, type DocClass } from "./types";

export type StepName = "styles" | "sweep" | "review" | "scan";
export type RunStatus = "running" | "paused" | "done" | "stopped" | "error";

/** hz_core.py refuses a higher round. A round without the review costs little, and a long text can still pass after round 5. */
export const MAX_ROUNDS = 10;
/** After this round the person decides if the run goes on: few texts pass later, and each round is paid. */
export const ASK_ROUND = 3;
const MAX_SWEEPS = 6;
const SWEEP_TARGET = 0.2;
/** A review has at most 6 Claude calls (hz_core.py: points, check, 2 x repair and check). More: something is wrong. */
const MAX_REVIEW_CALLS = 10;

/** One point of the original (the meaning checklist). The engine makes it at the first review; later reviews send it back. */
export interface MeaningPoint {
  point: string;
  quote: string;
}

/** The notes of a Claude review. The engine writes and reads them; the browser only sends them back. */
export type ReviewNotes = Record<string, unknown>;

export interface StepRequest {
  original: string;
  text: string;
  step: StepName;
  round: number;
  /** review: the checklist from the first review of this run, so every round checks the same points */
  points?: MeaningPoint[];
  /** review: the notes of the last answer ({} at first). The engine then does one Claude call for each request. */
  review?: ReviewNotes;
}

export interface StepAnswer {
  step: StepName;
  round: number;
  /** the new current version */
  text: string;
  seconds?: number;
  changed?: boolean;
  /** quick score (styles, sweep) or full scan score (scan), 0-1 */
  ai_probability?: number;
  /** sweep: sentences replaced */
  swaps?: number;
  /** review: problems still there after the repair (a point changed or missing, a number missing, an unclear sentence) */
  lost?: string[];
  /** review: problems the check found and the repair fixed */
  fixed?: string[];
  /** review: points of the original, and how many the text keeps */
  points_total?: number;
  points_kept?: number;
  points?: MeaningPoint[];
  /** review: one Claude call is ready and the review is not finished. Send `review` back for the next call. */
  partial?: boolean;
  review?: ReviewNotes;
  /** scan */
  class?: DocClass;
  confidence?: string;
}

export type StepFn = (req: StepRequest, signal: AbortSignal) => Promise<StepAnswer>;

/** What the Claude review says about a version. Missing: nobody checked its meaning. */
export type Meaning = "kept" | "problem";

export interface Version {
  text: string;
  /** "Original", "Round 1 · style rewrite", "Round 1 · sweep 2", "Round 1 · Claude review" ("Part 2 · " first in a long text) */
  label: string;
  round: number;
  step: StepName | "original";
  /** the part that this version changed (long text only). The scores below are then for that part. */
  part?: number;
  /** quick score from the step that made this version */
  quick?: number;
  /** full AI scan of this version */
  ai_probability?: number;
  class?: DocClass;
  /** the meaning check of this version (of its part in a long text) */
  meaning?: Meaning;
  /** the problems that this check left */
  lost?: string[];
  /** the run ended with this version */
  best?: boolean;
}

/** One finished step (the step track and the round chips read it). */
export interface StepLog {
  /** 0-based */
  part: number;
  round: number;
  step: StepName;
  /** sweep number in the round (sweep steps only) */
  sweep?: number;
  changed: boolean;
  ai_probability?: number;
  swaps?: number;
  lost?: string[];
  fixed?: string[];
  points_total?: number;
  points_kept?: number;
  class?: DocClass;
  seconds?: number;
}

/** How one part ended: the checks of the version that the run keeps. */
export interface PartResult {
  class: DocClass;
  ai_probability: number;
  /** meaning problems that the review did not repair */
  lost?: string[];
  meaning?: Meaning;
}

/** A version of the current part with an AI check. */
type Checked = PartResult & { body: string; round: number };

export interface HumanizerRun {
  id: number;
  original: string;
  scanId?: string;
  status: RunStatus;
  /** one part for a text that fits one request */
  parts: TextPart[];
  /** the current text of each part; joined, they are the newest version */
  bodies: string[];
  /** the current part, 0-based */
  part: number;
  /** the finished parts */
  results: PartResult[];
  /** the version of the current part with the lowest AI chance (without the ones that the review repaired) */
  best: Checked | null;
  /** `best` before the newest version took its place: it is the best again when Claude repairs the newest one */
  before?: Checked | null;
  /** the same, of the versions with a meaning check */
  sure?: Checked | null;
  /** the meaning check of the current text of the part, and the problems that it left. Missing: not checked. */
  meaning?: Meaning;
  lost?: string[];
  /** The last review of the part runs: no round is left, or the person pressed "Check meaning and stop". */
  last?: "rounds" | "stop";
  /** The AI check comes before the review. Missing: a run of an older version (humanizer-kept.ts changes it). */
  checkFirst?: boolean;
  /** the round of the current (or next) step, 1..MAX_ROUNDS */
  round: number;
  /** the current (or next) step */
  step: StepName;
  /** number of the current (or next) sweep in this round, 1-based */
  sweep: number;
  /** a request is in flight */
  inFlight: boolean;
  /** Pause was pressed while a request was in flight: the run pauses when it ends. */
  pausing: boolean;
  /** publik is busy: the run tries the step again by itself */
  waiting?: boolean;
  stepStartedAt: number | null;
  /** the run works without a stop since then (the last press of Humanize, Play, Try again or Go on) */
  workingSince?: number;
  versions: Version[];
  /** index of the selected version (the document pane shows it) */
  cursor: number;
  log: StepLog[];
  lastScan: { round: number; class: DocClass; ai_probability: number; confidence?: string } | null;
  error: { code: string; message: string } | null;
  /** why the run ended. "human": every part passed. "max_rounds": a part did not pass. */
  outcome: "human" | "max_rounds" | "stopped" | null;
  /** the meaning checklist of the current part (from its first review) */
  points?: MeaningPoint[];
  /** the notes of the last review of the current part, finished or not: no Claude call is paid two times */
  review?: ReviewNotes;
  /** Close was pressed: the scan shows again, and the versions are kept */
  closed?: boolean;
  /** The part did not pass in ASK_ROUND rounds: the run is paused until the answer (playRun, stopHere or stopNow). */
  asking?: boolean;
  /** "Go on" was the answer for the current part. Missing in a run of an older page, also after round 3: it asks too. */
  goOn?: boolean;
}

/** The real step function: one engine request (POST /api/engine/humanizer/step). */
export const engineStep: StepFn = async (req, signal) => {
  // A dropped connection (network_error) gets one more try after 3 s: every step is safe to run twice.
  try {
    return await engineFetch<StepAnswer>("humanizer/step", { json: req, signal });
  } catch (e) {
    if ((e as { code?: string }).code !== "network_error" || signal.aborted) throw e;
    await new Promise((r) => setTimeout(r, 3000));
    if (signal.aborted) throw e;
    return engineFetch<StepAnswer>("humanizer/step", { json: req, signal });
  }
};

/** Errors that are no fault of a step: the publik layer shows its own notice (sign-in frame, "Get a plan"), or the person waits. */
export const QUIET_CODES = ["sign_in_required", "insufficient_credit", "publik_unreachable", "publik_busy", "daily_cap_reached"];

/** publik (or the model behind it) is busy for some minutes: the run waits and tries the same step again by itself.
 *  In the local version, llm_unavailable means that Ollama is not running: the person must see that at once. */
const isBusy = (code: string) => code === "publik_busy" || (code === "llm_unavailable" && isHostedClient());
/** 20 tries, 20 s apart: longer than the longest block that we saw (5 minutes). Tests change `ms`. */
export const busyWait = { ms: 20_000, tries: 20 };

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      done();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end);
    if (signal.aborted) end();
  });
}

/** the run on the screen */
let state: HumanizerRun | null = null;
/** the runs of this tab, newest first, one for each text. `state` is one of them. */
let kept: HumanizerRun[] | null = null;
let seq = 0;
let stepFn: StepFn = engineStep;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function load(): HumanizerRun[] {
  kept ??= loadRuns().map((r) => ({ ...r, id: ++seq }));
  return kept;
}

function set(patch: Partial<HumanizerRun>) {
  if (!state) return;
  const next = { ...state, ...patch };
  state = next;
  kept = load().map((r) => (r.id === next.id ? next : r));
  saveRuns(kept);
  emit();
}

/** Drop the request in flight. The run stays at its last finished step. */
function halt() {
  controller?.abort();
  controller = null;
  if (state?.status === "running") set(atRest(state));
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getRun(): HumanizerRun | null {
  return state;
}

/** Spaces and line breaks before and after a text do not make another text: its rewrite is paid one time. */
export const sameText = (a: string | undefined, b: string | undefined) => a?.trim() === b?.trim();

/** A rewrite of `original` is kept in this tab. */
export const hasRun = (original: string) => load().some((r) => sameText(r.original, original));

export function useHumanizerRun(): HumanizerRun | null {
  return useSyncExternalStore(subscribe, getRun, () => null);
}

export function stepLabel(round: number, step: StepName, sweep?: number, part?: number): string {
  if (part !== undefined) return `Part ${part + 1} · ${stepLabel(round, step, sweep)}`;
  if (step === "styles") return `Round ${round} · style rewrite`;
  if (step === "sweep") return `Round ${round} · sweep ${sweep ?? 1}`;
  if (step === "review") return `Round ${round} · Claude review`;
  return `Round ${round} · AI check`;
}

/**
 * Start a run on `original` (the scanned text). `originalScan` is the result of that scan (the "Original" version
 * shows its AI chance). `fn` replaces the engine step (tests, the dev mock). A run of another text stops at its last
 * finished step; an older run of the same text is replaced.
 */
export function startRun(opts: {
  original: string;
  scanId?: string;
  originalScan?: { ai_probability: number; class: DocClass };
  stepFn?: StepFn;
}) {
  halt();
  stepFn = opts.stepFn ?? engineStep;
  const parts = splitForHumanizer(opts.original) ?? [{ lead: "", body: opts.original, trail: "" }];
  state = {
    id: ++seq,
    original: opts.original,
    scanId: opts.scanId,
    status: "running",
    parts,
    bodies: parts.map((p) => p.body),
    part: 0,
    results: [],
    best: null,
    checkFirst: true,
    round: 1,
    step: "styles",
    sweep: 1,
    inFlight: false,
    pausing: false,
    stepStartedAt: null,
    workingSince: Date.now(),
    versions: [{ text: opts.original, label: "Original", round: 0, step: "original", ...opts.originalScan }],
    cursor: 0,
    log: [],
    lastScan: null,
    error: null,
    outcome: null,
  };
  kept = [state, ...load().filter((r) => !sameText(r.original, opts.original))].slice(0, MAX_RUNS);
  saveRuns(kept);
  emit();
  void loop(state.id);
}

/** Show the kept run of `original`, if there is one (a reload, a new scan of the same text, or back from another page). */
export function openRun(original: string) {
  if (sameText(state?.original, original)) return;
  const run = load().find((r) => sameText(r.original, original));
  if (!run) return;
  halt();
  state = run;
  emit();
}

/**
 * "Humanize" on the scanner card. The rewrite of this text that is kept shows (a run that waits goes on), so nothing
 * is paid two times. Without one, or when it was stopped before its first version, a new run starts.
 */
export function humanize(opts: Parameters<typeof startRun>[0]) {
  openRun(opts.original);
  if (!state || !sameText(state.original, opts.original) || (state.status === "stopped" && state.versions.length === 1)) return startRun(opts);
  reopenRun();
  if (!state.asking) playRun();
}

async function loop(runId: number) {
  for (let calls = 0; ; ) {
    const s = state;
    if (!s || s.id !== runId || s.status !== "running" || s.inFlight) return;
    if (s.pausing) {
      set({ status: "paused", pausing: false, stepStartedAt: null });
      return;
    }
    const ac = new AbortController();
    controller = ac;
    // Undo and Redo only move the view: the schedule goes on from the newest text.
    const req: StepRequest = { original: s.parts[s.part].body, text: s.bodies[s.part], step: s.step, round: s.round };
    if (s.step === "review") {
      if (s.points?.length) req.points = s.points;
      req.review = s.review ?? {};
    }
    set({ inFlight: true, stepStartedAt: s.stepStartedAt ?? Date.now(), error: null });
    let ans: StepAnswer;
    for (let busy = 0; ; ) {
      try {
        ans = await stepFn(req, ac.signal);
        break;
      } catch (e) {
        if (state?.id !== runId) return;
        if (ac.signal.aborted || (e as Error)?.name === "AbortError") {
          // Stop (or a new run) aborted the request: the step is not recorded.
          set({ inFlight: false, waiting: false, stepStartedAt: null });
          return;
        }
        const code = e instanceof EngineError ? e.code : "error";
        if (isBusy(code) && busy < busyWait.tries && !state.pausing) {
          busy++;
          set({ waiting: true });
          await sleep(busyWait.ms, ac.signal);
          if (state?.id !== runId || ac.signal.aborted) return;
          if (!state.pausing) continue;
          set({ inFlight: false, waiting: false, pausing: false, stepStartedAt: null, status: "paused" });
          return;
        }
        set({ inFlight: false, waiting: false, pausing: false, stepStartedAt: null, status: "error", error: { code, message: errorMessage(e) } });
        return;
      }
    }
    if (state?.waiting) set({ waiting: false });
    if (state?.id !== runId || ac.signal.aborted) return;
    controller = null;
    if (!ans.partial || !ans.review) {
      calls = 0;
      apply(ans);
    } else if (++calls < MAX_REVIEW_CALLS) {
      set({ inFlight: false, review: ans.review });
    } else {
      set({ inFlight: false, pausing: false, stepStartedAt: null, status: "error", error: { code: "error", message: "The review did not end." } });
      return;
    }
  }
}

/** Record one step answer and move the schedule on. */
function apply(ans: StepAnswer) {
  const s = state;
  if (!s) return;
  const long = s.parts.length > 1;
  const part = long ? s.part : undefined;
  const prev = s.bodies[s.part];
  let bodies = s.bodies;
  let versions = [...s.versions];
  let cursor = s.cursor;
  const followNewest = cursor === versions.length - 1;
  let text = typeof ans.text === "string" && ans.text.trim() ? ans.text : prev;
  if (long) {
    // The white space around a part belongs to the document. A part that grew over the limit stays as it was.
    text = text.trim();
    if (humanizerWords(text) > HUMANIZER_MAX_WORDS) text = prev;
  }
  const changed = s.step !== "scan" && text !== prev && ans.changed !== false;
  const entry: StepLog = { part: s.part, round: s.round, step: s.step, changed, seconds: ans.seconds };
  if (s.step === "sweep") entry.sweep = s.sweep;
  if (typeof ans.ai_probability === "number") entry.ai_probability = ans.ai_probability;
  if (typeof ans.swaps === "number") entry.swaps = ans.swaps;
  if (ans.lost?.length) entry.lost = ans.lost;
  if (ans.fixed?.length) entry.fixed = ans.fixed;
  if (typeof ans.points_total === "number") entry.points_total = ans.points_total;
  if (typeof ans.points_kept === "number") entry.points_kept = ans.points_kept;

  const addVersion = (version: Omit<Version, "text">) => {
    versions.push({ ...version, text: joinParts(s.parts, bodies), ...(long ? { part: s.part } : {}) });
    if (followNewest) cursor = versions.length - 1;
  };

  if (changed) {
    bodies = bodies.map((body, i) => (i === s.part ? text : body));
    addVersion({
      label: stepLabel(s.round, s.step, s.sweep, part),
      round: s.round,
      step: s.step,
      quick: s.step === "review" ? undefined : ans.ai_probability,
    });
  }

  const patch: Partial<HumanizerRun> = { log: [...s.log, entry], inFlight: false, stepStartedAt: null };
  if (changed) Object.assign(patch, { meaning: undefined, lost: undefined } satisfies Partial<HumanizerRun>);
  let { best } = s;
  if (s.step === "review") {
    // A repair that is too long is not used: then the problems are still there.
    const lost = [...(ans.lost ?? []), ...(ans.changed && !changed ? (ans.fixed ?? []) : [])];
    patch.lost = lost.length ? lost : undefined;
    patch.meaning = lost.length ? "problem" : "kept";
    if (!s.points?.length && ans.points?.length) patch.points = ans.points;
    patch.review = ans.review;
    const [before, after] = [joinParts(s.parts, s.bodies), joinParts(s.parts, bodies)];
    versions = versions.map((v) => (v.text === after ? { ...v, meaning: patch.meaning, lost: patch.lost } : v.text === before ? { ...v, meaning: "problem" } : v));
    if (changed && best?.body === prev) best = s.before ?? s.sure ?? null;
  }
  const now: HumanizerRun = { ...s, ...patch, bodies, versions, cursor, best };

  switch (s.step) {
    case "styles":
      patch.step = "sweep";
      patch.sweep = 1;
      break;
    case "sweep": {
      const again = changed && (ans.ai_probability ?? 1) >= SWEEP_TARGET && s.sweep < MAX_SWEEPS;
      if (again) patch.sweep = s.sweep + 1;
      else patch.step = "scan";
      break;
    }
    case "review":
      // Only a text with an AI check gets a review. Without a repair, both checks are there.
      if (changed || !s.lastScan) patch.step = "scan";
      else Object.assign(patch, endPart(now, { ...s.lastScan, body: bodies[s.part], lost: patch.lost, meaning: patch.meaning }));
      break;
    case "scan": {
      const cls: DocClass = ans.class ?? ((ans.ai_probability ?? 1) >= 0.5 ? "ai" : "human");
      const p = ans.ai_probability ?? 1;
      entry.class = cls;
      const last = versions.length - 1;
      // In a long text the newest version can be of an earlier part (or the original): it keeps its own score.
      if (!long || versions[last].part === s.part) versions[last] = { ...versions[last], ai_probability: p, class: cls };
      patch.lastScan = { round: s.round, class: cls, ai_probability: p, confidence: ans.confidence };
      // Where no word changed there is no meaning to check.
      const meaning = s.meaning ?? (bodies[s.part].trim() === s.parts[s.part].body.trim() ? "kept" : undefined);
      const checked: Checked = { body: bodies[s.part], round: s.round, class: cls, ai_probability: p, lost: s.lost, meaning };
      if (!best || p <= best.ai_probability) {
        patch.before = best;
        best = checked;
      }
      if (meaning && (!s.sure || p <= s.sure.ai_probability)) patch.sure = checked;
      const next = { ...now, best };
      if (cls === "human") Object.assign(patch, meaning ? endPart(next, checked) : { step: "review" });
      else if (s.last) Object.assign(patch, endPart(next, patch.sure ?? s.sure ?? checked));
      else if (s.round >= MAX_ROUNDS) Object.assign(patch, lastReview(next, best, "rounds"));
      else if (s.round >= ASK_ROUND && !s.goOn) Object.assign(patch, { status: "paused", pausing: false, asking: true } satisfies Partial<HumanizerRun>);
      else Object.assign(patch, nextRound(s));
      break;
    }
  }
  set({ bodies, versions, cursor, best, ...patch });
}

const nextRound = (s: HumanizerRun) => ({ round: s.round + 1, step: "sweep", sweep: 1 }) satisfies Partial<HumanizerRun>;

/** `kept` becomes the newest text of the part. */
function take(s: HumanizerRun, kept: Checked): Pick<HumanizerRun, "bodies" | "versions" | "cursor"> {
  const { bodies, versions, cursor } = s;
  if (kept.body === bodies[s.part]) return { bodies, versions, cursor };
  const now = bodies.map((body, i) => (i === s.part ? kept.body : body));
  const long = s.parts.length > 1;
  const name = kept.body === s.parts[s.part].body ? "original text" : `best version (round ${kept.round})`;
  const version: Version = {
    text: joinParts(s.parts, now),
    label: long ? `Part ${s.part + 1} · ${name}` : name[0].toUpperCase() + name.slice(1),
    round: s.round,
    step: "scan",
    class: kept.class,
    ai_probability: kept.ai_probability,
    meaning: kept.meaning,
    lost: kept.lost,
    ...(long ? { part: s.part } : {}),
  };
  return { bodies: now, versions: [...versions, version], cursor: cursor === versions.length - 1 ? cursor + 1 : cursor };
}

/** No more rounds for this part: Claude checks the version that the person gets, one time. */
function lastReview(s: HumanizerRun, kept: Checked, last: NonNullable<HumanizerRun["last"]>): Partial<HumanizerRun> {
  if (kept.meaning) return endPart({ ...s, last }, kept);
  const { round, class: cls, ai_probability } = kept;
  return { ...take(s, kept), step: "review", last, lastScan: { round, class: cls, ai_probability } };
}

/** The part ends with `kept`, which has both checks (after "Stop now": maybe only the AI check). After a stop the parts
 *  after it do not run. */
function endPart(s: HumanizerRun, kept: Checked): Partial<HumanizerRun> {
  const { bodies, versions, cursor } = take(s, kept);
  const results = [...s.results, { class: kept.class, ai_probability: kept.ai_probability, lost: kept.lost, meaning: kept.meaning }];
  const end = versions.length - 1;
  if (s.part < s.parts.length - 1) {
    if (s.last === "stop") return { bodies, versions, results, cursor: end, status: "stopped", outcome: "stopped" };
    // The meaning checklist and the best versions belong to one part.
    const fresh = { points: undefined, review: undefined, best: null, before: null, sure: null, lost: undefined, meaning: undefined, last: undefined, goOn: undefined };
    return { ...fresh, bodies, versions, results, cursor, part: s.part + 1, round: 1, step: "styles", sweep: 1 };
  }
  const passed = results.every((r) => r.class === "human");
  return {
    bodies,
    versions: versions.map((v, i) => (i === end ? { ...v, best: true } : v)),
    results,
    cursor: end,
    status: "done",
    outcome: passed ? "human" : "max_rounds",
    pausing: false,
  };
}

/** Pause: the request in flight finishes and is recorded, then the run waits. */
export function pauseRun() {
  const s = state;
  if (!s || s.status !== "running") return;
  if (s.inFlight) set({ pausing: true });
  else set({ status: "paused" });
}

/** Play and "Go on": go on with the schedule from where it was. After an error it tries the failed step again. */
export function playRun() {
  const s = state;
  if (!s) return;
  if (s.status === "running") {
    if (s.pausing) set({ pausing: false });
    return;
  }
  if (s.status !== "paused" && s.status !== "error") return;
  set({ status: "running", workingSince: Date.now(), pausing: false, error: null, ...(s.asking ? { asking: false, goOn: true, ...nextRound(s) } : {}) });
  void loop(s.id);
}

/** "Check meaning and stop" after ASK_ROUND rounds: the run ends as after the last round, with the last review of
 *  the best version. */
export function stopHere() {
  const s = state;
  if (!s?.asking || !s.best) return;
  set({ status: "running", workingSince: Date.now(), asking: false, error: null, ...lastReview(s, s.best, "stop") });
  void loop(s.id);
}

/** "Stop now" after ASK_ROUND rounds: the run ends with the best version as it is. Nothing more is paid. */
export function stopNow() {
  const s = state;
  if (!s?.asking || !s.best) return;
  set({ asking: false, error: null, ...endPart({ ...s, last: "stop" }, s.best) });
}

/** Stop: end the run now (the request in flight is dropped) and keep the versions. As after "Stop now", the person gets the
 *  best version with an AI check. The newest one stays when its AI estimate is lower, or when Claude just repaired it. */
export function stopRun() {
  const s = state;
  if (!s || s.status === "done" || s.status === "stopped") return;
  controller?.abort();
  controller = null;
  const newest = s.versions[s.versions.length - 1];
  const { best } = s;
  const end = best && (newest.ai_probability ?? newest.quick ?? 0) >= best.ai_probability ? take(s, best) : null;
  if (end) end.versions = end.versions.map((v, i) => (i && i === end.versions.length - 1 && (v.part ?? s.part) === s.part ? { ...v, best: true } : v));
  set({ ...end, status: "stopped", outcome: "stopped", inFlight: false, waiting: false, pausing: false, stepStartedAt: null });
}

export function selectVersion(i: number) {
  const s = state;
  if (!s) return;
  const k = Math.max(0, Math.min(s.versions.length - 1, i));
  if (k !== s.cursor) set({ cursor: k });
}

export function undo() {
  if (state) selectVersion(state.cursor - 1);
}

export function redo() {
  if (state) selectVersion(state.cursor + 1);
}

/** Revert: select the original. During a run it pauses first. */
export function revertRun() {
  const s = state;
  if (!s) return;
  if (s.status === "running") pauseRun();
  selectVersion(0);
}

/** Close: the document pane goes back to the scan. The versions are kept. */
export function closeRun() {
  set({ closed: true });
}

export function reopenRun() {
  set({ closed: false });
}

/** The result view of `original` went away: the request in flight finishes and is recorded, then the run waits. */
export function leaveRun(original: string) {
  if (sameText(state?.original, original)) pauseRun();
}

/** End and forget every run of this tab (sign-out). */
export function clearRuns() {
  controller?.abort();
  controller = null;
  state = null;
  kept = [];
  saveRuns(kept);
  emit();
}
onSignOut(clearRuns);

// ---------------------------------------------------------------------------------------------------------------
// Dev-only mock: localStorage["gpthero:mock-humanizer"] = "1" makes the run use scripted answers (1-2 s each,
// a few words changed per step, human after round 2). "max": still AI after the last round (round 3 is the best).
// "fail": the first Claude review fails once (the "Try again" path). Never in production builds.

function mockMode(): string | null {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem("gpthero:mock-humanizer");
    return v === "1" || v === "max" || v === "fail" ? v : null;
  } catch {
    return null;
  }
}

export function mockEnabled(): boolean {
  return mockMode() !== null;
}

let mockFailed = false;
const MOCK_MAX_SCANS = [0.62, 0.48, 0.39, 0.44, 0.51];

const SWAP_WORDS = ["plainly", "often", "really", "still", "simply", "mostly", "quietly", "rather", "fairly", "just", "kind of", "honestly"];

function mockRewrite(text: string, seed: number, count: number): string {
  const parts = text.split(/(\s+)/);
  const idx: number[] = [];
  parts.forEach((p, i) => {
    if (/^[A-Za-z]{5,}[,.;:]?$/.test(p)) idx.push(i);
  });
  if (!idx.length) return text + " Really.";
  for (let k = 0; k < count; k++) {
    const i = idx[(seed * 7 + k * 13) % idx.length];
    const m = /^([A-Za-z]+)([,.;:]?)$/.exec(parts[i]);
    if (!m) continue;
    let w = SWAP_WORDS[(seed + k * 5) % SWAP_WORDS.length];
    if (/^[A-Z]/.test(m[1])) w = w[0].toUpperCase() + w.slice(1);
    parts[i] = w + m[2];
  }
  return parts.join("");
}

/** Scripted answers. Round 1: styles, sweeps 1-3 (the 3rd finds nothing), scan AI. Round 2: two sweeps, scan human, review with a repair, scan human. */
export const mockStep: StepFn = (req, signal) =>
  new Promise<StepAnswer>((resolve, reject) => {
    const delay = 1000 + Math.round(Math.random() * 1000);
    const mode = mockMode();
    if (req.step === "styles") mockFailed = false;
    const sweepsSoFar = (mockSweeps.get(`${req.round}`) ?? 0) + (req.step === "sweep" ? 1 : 0);
    if (req.step === "sweep") mockSweeps.set(`${req.round}`, sweepsSoFar);
    if (req.step === "styles") mockSweeps.clear();
    const t = setTimeout(() => {
      const seed = req.round * 11 + sweepsSoFar * 3 + req.step.length;
      const base = { step: req.step, round: req.round, seconds: delay / 1000 };
      if (req.step === "styles") return resolve({ ...base, text: mockRewrite(req.text, seed, 4), changed: true, ai_probability: 0.71 });
      if (req.step === "sweep") {
        const script = req.round === 1 ? [0.58, 0.41, 0.41] : [0.27, 0.14];
        const p = script[Math.min(sweepsSoFar, script.length) - 1];
        const last = sweepsSoFar >= script.length && req.round === 1;
        const text = last ? req.text : mockRewrite(req.text, seed, 3);
        return resolve({ ...base, text, changed: !last, swaps: last ? 0 : 3, ai_probability: p });
      }
      if (req.step === "review" && mode === "fail" && !mockFailed) {
        mockFailed = true;
        return reject(new EngineError(502, "llm_failed", "The review model did not answer (mock)."));
      }
      if (req.step === "review")
        return resolve({ ...base, text: mockRewrite(req.text, seed + 1, 2), changed: true, lost: [], fixed: ["Missing: a point of the original (mock)"], points_total: 8, points_kept: 8 });
      if (mode === "max") return resolve({ ...base, text: req.text, class: "ai", confidence: "moderate", ai_probability: MOCK_MAX_SCANS[req.round - 1] ?? 0.5 });
      if (req.round === 1) return resolve({ ...base, text: req.text, class: "ai", confidence: "moderate", ai_probability: 0.62 });
      return resolve({ ...base, text: req.text, class: "human", confidence: "moderate", ai_probability: 0.12 });
    }, delay);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

const mockSweeps = new Map<string, number>();
