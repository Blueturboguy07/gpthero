// Writing Report analysis: totals, a typing heuristic, paste ranges and a compressed timeline for the
// replay player. Pure functions over a ReplayRecord (no network, no React).
//
// The typing score is a HEURISTIC. No open keystroke dataset with a permissive license was found to fit
// a model, so the score combines simple signals with fixed weights (see `typingScore`). It shows how
// natural the edit log looks; it is not proof of how the text was written.

import type { ReplayEvent, ReplayRecord } from "./types";

export const PASTE_KINDS = new Set(["paste", "drop"]);
const TYPE_KINDS = new Set(["type", "other"]);
/** Gaps longer than this are shortened in the replay (ms of "virtual" time). */
export const MAX_GAP_MS = 2000;
/** A paste of at least this many words gets its own card. */
export const LARGE_PASTE_WORDS = 25;

export interface TypingFactor {
  key: "rhythm" | "speed" | "pauses" | "revisions" | "typed_share";
  label: string;
  /** 0..1, 1 = natural */
  value: number;
  weight: number;
  detail: string;
}

export interface TypingScore {
  /** 0..100 or null when there is too little typing to judge */
  score: number | null;
  label: string;
  detail: string;
  factors: TypingFactor[];
}

export interface PasteInfo {
  /** index of the event */
  event: number;
  /** ms since started_at */
  t: number;
  chars: number;
  words: number;
  text: string;
  via: string;
  session: number;
  /** range in the final text (UTF-16), null when the pasted text was deleted later */
  final: { start: number; end: number } | null;
  /** share of the pasted characters still in the final text */
  kept: number;
}

export interface TimelineBin {
  /** virtual ms at the start of the bin */
  x: number;
  typed: number;
  deleted: number;
  pasted: number;
}

export interface ReplayAnalysis {
  totals: {
    edits: number;
    pastes: number;
    largePastes: number;
    activeMinutes: number;
    spanMinutes: number;
    words: number;
    startWords: number;
    typedChars: number;
    pastedChars: number;
    toolChars: number;
    deletedChars: number;
    pasteShare: number;
    sessions: number;
  };
  typing: TypingScore;
  pastes: PasteInfo[];
  /** virtual time of each event (gaps capped at MAX_GAP_MS) */
  vt: number[];
  /** total virtual time */
  duration: number;
  bins: TimelineBin[];
  /** session start markers (virtual ms) */
  sessionMarks: { x: number; session: number }[];
}

const words = (t: string) => (t.trim().match(/\S+/g) ?? []).length;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Map a position through one change (insertion at the boundary stays outside the range). */
function mapStart(x: number, e: ReplayEvent) {
  const D = e.d.length;
  if (x < e.p) return x;
  if (x >= e.p + D) return x - D + e.i.length;
  return e.p + e.i.length;
}
function mapEnd(x: number, e: ReplayEvent) {
  const D = e.d.length;
  if (x <= e.p) return x;
  if (x >= e.p + D) return x - D + e.i.length;
  return e.p;
}

export function typingScore(ev: ReplayEvent[], typedChars: number, deletedChars: number, outsideChars: number): TypingScore {
  // inter-key intervals between single-character typing events in the same burst
  const iki: number[] = [];
  let pauses = 0;
  let lastKey: number | null = null;
  for (const e of ev) {
    const key = TYPE_KINDS.has(e.v) && e.i.length + e.d.length <= 2;
    if (!key) {
      lastKey = null;
      continue;
    }
    if (lastKey != null) {
      const gap = e.t - lastKey;
      if (gap > 0 && gap < 2000) iki.push(gap);
      else if (gap >= 2000 && gap < 5 * 60_000) pauses++;
    }
    lastKey = e.t;
  }
  const totalIn = typedChars + outsideChars;
  const typedShare = totalIn ? typedChars / totalIn : 0;
  if (typedChars < 80 || iki.length < 30) {
    return {
      score: null,
      label: "Not enough typing to judge",
      detail:
        outsideChars > 0 && typedShare < 0.2
          ? "Most of the text arrived by paste, upload or as starting text. Type in the editor to build a typing record."
          : "The typing analysis needs at least a few sentences typed in the GPTHero editor.",
      factors: [],
    };
  }
  const mean = iki.reduce((a, b) => a + b, 0) / iki.length;
  const sd = Math.sqrt(iki.reduce((a, b) => a + (b - mean) ** 2, 0) / iki.length);
  const cv = mean ? sd / mean : 0;
  const med = median(iki);
  const pausesPer100 = (100 * pauses) / Math.max(1, typedChars);
  const revision = deletedChars / Math.max(1, typedChars);

  const factors: TypingFactor[] = [
    {
      key: "typed_share",
      label: "Typed share",
      value: clamp(typedShare),
      weight: 0.4,
      detail: `${Math.round(typedShare * 100)}% of the added text was typed here (the rest was pasted, uploaded or there at the start).`,
    },
    {
      key: "rhythm",
      label: "Rhythm",
      value: clamp((cv - 0.15) / 0.35),
      weight: 0.2,
      detail: `Key intervals vary by ${Math.round(cv * 100)}% (people are uneven; very even rhythm looks automated).`,
    },
    {
      key: "speed",
      label: "Speed",
      value: med < 40 ? 0 : med < 70 ? (med - 40) / 30 : med <= 700 ? 1 : clamp(1 - (med - 700) / 1300),
      weight: 0.1,
      detail: `Median ${Math.round(med)} ms between keys (about ${Math.round(12000 / Math.max(1, med))} words per minute).`,
    },
    {
      key: "pauses",
      label: "Pauses",
      value: clamp(pausesPer100 / 1.0),
      weight: 0.1,
      detail: `${pauses} thinking pauses of 2 s or more (${pausesPer100.toFixed(1)} per 100 typed characters).`,
    },
    {
      key: "revisions",
      label: "Revisions",
      value: clamp(revision / 0.06),
      weight: 0.2,
      detail: `${deletedChars.toLocaleString("en-US")} characters deleted (${Math.round(revision * 100)}% of the typed text).`,
    },
  ];
  let score = Math.round(100 * factors.reduce((s, f) => s + f.value * f.weight, 0));
  // Faster than any person can type (median under 45 ms between keys): a script or a macro typed it.
  if (med < 45) score = Math.min(score, 25);
  const label = score >= 70 ? "Mostly natural typing" : score >= 45 ? "Some unusual patterns" : "Less natural typing";
  const weakest = [...factors].sort((a, b) => a.value - b.value || b.weight - a.weight)[0];
  const detail =
    score >= 70
      ? "The log shows steady typing with pauses and corrections."
      : `The weakest signal is ${weakest.label.toLowerCase()}: ${weakest.detail}`;
  return { score, label, detail, factors };
}

export function analyze(rec: Pick<ReplayRecord, "events" | "sessions" | "text"> & { base_text?: string }): ReplayAnalysis {
  const ev = rec.events;
  let typed = 0,
    pasted = 0,
    tool = 0,
    deleted = 0;
  const pastes: PasteInfo[] = [];
  const vt: number[] = [];
  const sessionMarks: { x: number; session: number }[] = [];
  let v = 0;
  let active = 0;
  for (let k = 0; k < ev.length; k++) {
    const e = ev[k];
    if (k > 0) {
      const gap = Math.max(0, e.t - ev[k - 1].t);
      v += Math.min(gap, MAX_GAP_MS);
      if (gap < 5 * 60_000) active += gap;
    }
    vt.push(v);
    if (k === 0 || e.s !== ev[k - 1].s) sessionMarks.push({ x: v, session: e.s + 1 });
    if (PASTE_KINDS.has(e.v)) {
      pasted += e.i.length;
      if (e.i.trim().length >= 1) {
        pastes.push({ event: k, t: e.t, chars: e.i.length, words: words(e.i), text: e.i, via: e.v, session: e.s, final: { start: e.p, end: e.p + e.i.length }, kept: 1 });
      }
    } else if (e.v === "suggestion" || e.v === "load") tool += e.i.length;
    else if (TYPE_KINDS.has(e.v)) typed += e.i.length;
    if (e.v !== "load") deleted += e.d.length;
  }
  // follow each paste range to the final text
  for (const p of pastes) {
    let r = p.final!;
    for (let j = p.event + 1; j < ev.length && r; j++) {
      const s = mapStart(r.start, ev[j]);
      const en = mapEnd(r.end, ev[j]);
      r = en > s ? { start: s, end: en } : (null as unknown as { start: number; end: number });
    }
    p.final = r ?? null;
    p.kept = r ? Math.min(1, (r.end - r.start) / Math.max(1, p.chars)) : 0;
  }
  const startText = rec.base_text ?? "";
  const outside = pasted + startText.length;
  const nBins = Math.max(1, Math.min(120, ev.length));
  const binW = Math.max(1, v / nBins);
  const bins: TimelineBin[] = Array.from({ length: nBins }, (_, i) => ({ x: i * binW, typed: 0, deleted: 0, pasted: 0 }));
  for (let k = 0; k < ev.length; k++) {
    const b = bins[Math.min(nBins - 1, Math.floor(vt[k] / binW))];
    const e = ev[k];
    if (PASTE_KINDS.has(e.v)) b.pasted += e.i.length;
    else if (TYPE_KINDS.has(e.v)) b.typed += e.i.length;
    if (e.v !== "load") b.deleted += e.d.length;
  }
  const typing = typingScore(ev, typed, deleted, outside);
  return {
    totals: {
      edits: ev.length,
      pastes: pastes.length,
      largePastes: pastes.filter((p) => p.words >= LARGE_PASTE_WORDS).length,
      activeMinutes: Math.round(active / 6000) / 10,
      spanMinutes: ev.length ? Math.round((ev[ev.length - 1].t - ev[0].t) / 6000) / 10 : 0,
      words: words(rec.text),
      startWords: words(startText),
      typedChars: typed,
      pastedChars: pasted,
      toolChars: tool,
      deletedChars: deleted,
      pasteShare: typed + outside ? outside / (typed + outside) : 0,
      sessions: new Set(ev.map((e) => e.s)).size || rec.sessions.length,
    },
    typing,
    pastes,
    vt,
    duration: v,
    bins,
    sessionMarks,
  };
}

/** Rebuilds the document at any event index. Keeps a snapshot every `step` events for fast seeking. */
export class TextTimeline {
  private snaps: string[] = [];
  constructor(
    private base: string,
    private ev: ReplayEvent[],
    private step = 200,
  ) {
    let t = base;
    for (let k = 0; k < ev.length; k++) {
      if (k % step === 0) this.snaps.push(t);
      t = apply(t, ev[k]);
    }
    this.snaps.push(t);
    this.final = t;
  }
  final: string;
  /** text after the first `n` events (n = 0 -> base text) */
  at(n: number): string {
    n = Math.max(0, Math.min(this.ev.length, n));
    if (n === this.ev.length) return this.final;
    const s = Math.floor(n / this.step);
    let t = this.snaps[s];
    for (let k = s * this.step; k < n; k++) t = apply(t, this.ev[k]);
    return t;
  }
}

export function apply(t: string, e: ReplayEvent) {
  return t.slice(0, e.p) + e.i + t.slice(e.p + e.d.length);
}

/** First event index whose virtual time is > x (binary search). */
export function eventsBefore(vt: number[], x: number) {
  let lo = 0,
    hi = vt.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (vt[m] <= x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Compact summary for the Investigate chat (sent with the question). */
export function analysisForChat(a: ReplayAnalysis) {
  return {
    heuristic_typing_score: a.typing.score,
    heuristic_label: a.typing.label,
    factors: a.typing.factors.map((f) => ({ name: f.label, value: Math.round(f.value * 100) / 100, detail: f.detail })),
    totals: a.totals,
  };
}
