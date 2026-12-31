// The humanizer runs of this browser tab. They stay next to the saved scan (lib/scan/store.ts), in sessionStorage: a
// reload keeps them, and they go away with the tab. No text goes to a server from here.

import type { HumanizerRun } from "./humanizer-run";

const KEY = "litmus:humanizer-runs";
export const MAX_RUNS = 5;
/** A browser gives about 5 million characters to all the keys of a site. */
const MAX_CHARS = 2_000_000;

/** The run without its request in flight: it waits at the last finished step. */
export function atRest(run: HumanizerRun): HumanizerRun {
  const status = run.status === "running" ? "paused" : run.status;
  return { ...run, status, inFlight: false, pausing: false, waiting: false, stepStartedAt: null };
}

/** A very long text can have more than 100 versions: keep the original, the checked ones, the newest and the selected one. */
function thin(run: HumanizerRun): HumanizerRun {
  const last = run.versions.length - 1;
  const stay = run.versions.map((v, i) => i === 0 || i === last || i === run.cursor || typeof v.ai_probability === "number");
  return { ...run, versions: run.versions.filter((_, i) => stay[i]), cursor: stay.slice(0, run.cursor).filter(Boolean).length };
}

export function loadRuns(): HumanizerRun[] {
  try {
    const runs = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as HumanizerRun[];
    return runs.filter((r) => typeof r.original === "string" && r.versions[r.cursor] && r.parts.length === r.bodies.length);
  } catch {
    return [];
  }
}

/** `runs`: newest first. When they do not fit, the steps between the checks go away first, then the oldest runs. */
export function saveRuns(runs: HumanizerRun[]) {
  let list = runs.map(atRest);
  for (let thinned = false; list.length; thinned = true) {
    try {
      const raw = JSON.stringify(list);
      if (raw.length <= MAX_CHARS) return sessionStorage.setItem(KEY, raw);
    } catch {
      /* storage full or blocked */
    }
    list = thinned ? list.slice(0, -1) : list.map(thin);
  }
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* blocked: the runs are in memory only */
  }
}
