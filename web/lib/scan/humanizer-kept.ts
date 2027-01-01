// The humanizer runs of this browser tab. They stay next to the saved scan (lib/scan/store.ts), in sessionStorage: a
// reload keeps them, and they go away with the tab. No text goes to a server from here.

import type { HumanizerRun, Meaning, PartResult, Version } from "./humanizer-run";

const KEY = "litmus:humanizer-runs";
export const MAX_RUNS = 5;
/** A browser gives about 5 million characters to all the keys of a site. */
const MAX_CHARS = 2_000_000;

/** The run without its request in flight: it waits at the last finished step. */
export function atRest(run: HumanizerRun): HumanizerRun {
  const status = run.status === "running" ? "paused" : run.status;
  return { ...run, status, inFlight: false, pausing: false, waiting: false, stepStartedAt: null };
}

/** A very long text can have more than 100 versions: keep the original, the newest, the selected one and (`checked`) the
 *  ones with an AI check. */
function thin(run: HumanizerRun, checked: boolean): HumanizerRun {
  const last = run.versions.length - 1;
  const stay = run.versions.map((v, i) => i === 0 || i === last || i === run.cursor || (checked && typeof v.ai_probability === "number"));
  return { ...run, versions: run.versions.filter((_, i) => stay[i]), cursor: stay.slice(0, run.cursor).filter(Boolean).length };
}

/** The version with the lowest scanned AI chance (the newest one on a tie). */
function bestIndex(versions: Version[]): number {
  let best = versions.length - 1;
  let bestP = Infinity;
  versions.forEach((v, i) => {
    if (typeof v.ai_probability === "number" && v.ai_probability <= bestP) {
      bestP = v.ai_probability;
      best = i;
    }
  });
  return best;
}

const meaningOf = (r?: { lost?: string[] }): Meaning | undefined => r && (r.lost?.length ? "problem" : "kept");

/**
 * A run that an older version of the page saved: there, a review came before each AI check. It goes on in the new order
 * from the same step. A review that was not finished waits until the text passes the AI check; its notes and the list of
 * points stay, so nothing is paid two times.
 */
function checkFirst(run: HumanizerRun): HumanizerRun {
  if (run.checkFirst) return run;
  const reviewOf = (part: number, round: number) => run.log.find((l) => l.step === "review" && l.part === part && l.round === round);
  const given = run.status === "done" ? bestIndex(run.versions) : -1;
  const versions = run.versions.map((v, i) => {
    if (i === 0 || (v.step !== "review" && typeof v.ai_probability !== "number")) return v;
    const part = v.part ?? 0;
    return { ...v, meaning: meaningOf(v.step === "scan" ? run.results[part] : reviewOf(part, v.round)), ...(i === given ? { best: true } : {}) };
  });
  const own = run.log.filter((l) => l.part === run.part);
  const last = own.map((l) => l.step).lastIndexOf("review");
  const same = last >= 0 && !own.slice(last + 1).some((l) => l.changed);
  const checked = <T extends PartResult>(r: T): T => ({ ...r, meaning: meaningOf(r) });
  const best = run.best && checked(run.best);
  const next: HumanizerRun = { ...run, checkFirst: true, versions, best, sure: best, results: run.results.map(checked), meaning: same ? meaningOf(run) : undefined, lost: same ? run.lost : undefined };
  if (run.step !== "review" || run.status === "done" || run.status === "stopped") return next;
  const points = run.points ?? (run.review?.points as HumanizerRun["points"] | null) ?? undefined;
  return { ...next, points, step: "scan", ...(run.status === "error" ? { status: "paused", error: null } : {}) };
}

export function loadRuns(): HumanizerRun[] {
  try {
    const runs = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as HumanizerRun[];
    return runs.filter((r) => typeof r.original === "string" && r.versions[r.cursor] && r.parts.length === r.bodies.length).map(checkFirst);
  } catch {
    return [];
  }
}

/** `runs`: newest first. When they do not fit, the steps between the checks go away first, then the oldest runs, and
 *  last the checked versions of the newest run. */
export function saveRuns(runs: HumanizerRun[]) {
  const all = runs.map(atRest);
  const few = all.map((r) => thin(r, true));
  for (const list of [all, ...few.map((_, i) => few.slice(0, few.length - i)), all.slice(0, 1).map((r) => thin(r, false))]) {
    if (!list.length) break;
    try {
      const raw = JSON.stringify(list);
      if (raw.length <= MAX_CHARS) return sessionStorage.setItem(KEY, raw);
    } catch {
      /* storage full or blocked */
    }
  }
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* blocked: the runs are in memory only */
  }
}
