// ONE adapter for every engine call that a dashboard scan makes.
// It asks /api/engine/health which feature routers exist and reports a clear
// "not available" state only when a router is not loaded. Shapes: the build notes.
import { detect, engineFetch, errorMessage, isDailyLimit, loadedFeatures } from "@/lib/scan/engine";
import type { PlagiarismResponse } from "@/lib/scan/source-check";
import { EngineError } from "@/lib/scan/types";
import { runReview } from "@/lib/writing-studio/api";
import type { FeatureKey, FeedbackResult, StoredResult } from "./types";

export const FEATURE_ROUTER: Record<FeatureKey, string | null> = {
  ai: null, // core engine
  plagiarism: "source-check",
  feedback: "writing-studio",
};

export type Availability = Record<FeatureKey, boolean>;

/** Which of the three scans can run right now. Expert feedback also needs its route (see runFeedback). */
export async function availability(force = false): Promise<Availability> {
  const loaded = await loadedFeatures(force);
  const has = (k: string | null) => k === null || loaded.has(k);
  return {
    ai: true,
    plagiarism: has(FEATURE_ROUTER.plagiarism),
    feedback: has(FEATURE_ROUTER.feedback),
  };
}

/** Marker for "the route does not exist (yet)". */
class NotAvailable extends Error {}

async function runPlagiarism(text: string, signal?: AbortSignal) {
  return engineFetch<PlagiarismResponse>("source-check/plagiarism", { method: "POST", json: { text }, signal });
}

async function runFeedback(text: string, reviewerId: string, signal?: AbortSignal): Promise<FeedbackResult> {
  try {
    // engine/features/writing-studio: POST /review { text, template_id } -> ReviewResult
    const r = await runReview({ text, template_id: reviewerId }, signal);
    return {
      score: r.overall?.percent ?? 0,
      summary: r.summary,
      criteria: (r.criteria || []).map((c) => ({
        name: c.name,
        score: c.score == null ? 0 : Math.round(((c.score - c.min) / Math.max(1, c.max - c.min)) * 100),
        comment: c.rationale,
      })),
      reviewer: { id: r.reviewer.id, name: r.reviewer.name },
      raw: r,
    };
  } catch (e) {
    if (e instanceof EngineError && (e.status === 404 || e.status === 405)) throw new NotAvailable();
    throw e;
  }
}

export interface RunProgress {
  feature: FeatureKey;
  state: "running" | "done" | "unavailable" | "error";
  message?: string;
  dailyLimit?: boolean;
}

/**
 * Run the selected scans one after another (the engine runs one inference at a time).
 * Never throws for a missing engine or a failed side scan. The AI scan is required:
 * when it fails, the error is thrown so the editor can show it.
 */
export const DEFAULT_REVIEWER = "college-essay";

export async function runScan(
  text: string,
  selected: FeatureKey[],
  onProgress?: (p: RunProgress) => void,
  signal?: AbortSignal,
  reviewerId: string = DEFAULT_REVIEWER,
): Promise<StoredResult> {
  const avail = await availability(true);
  const out: StoredResult = { unavailable: [], errors: {} };
  const step = (feature: FeatureKey, state: RunProgress["state"], message?: string, dailyLimit?: boolean) => onProgress?.({ feature, state, message, dailyLimit });

  for (const f of selected) {
    if (!avail[f]) {
      out.unavailable!.push(f);
      step(f, "unavailable");
      continue;
    }
    step(f, "running");
    try {
      if (f === "ai") out.ai = await detect(text, signal);
      else if (f === "plagiarism") out.plagiarism = await runPlagiarism(text, signal);
      else if (f === "feedback") out.feedback = await runFeedback(text, reviewerId, signal);
      step(f, "done");
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      if (e instanceof NotAvailable) {
        out.unavailable!.push(f);
        step(f, "unavailable");
        continue;
      }
      if (f === "ai") throw e;
      out.errors![f] = errorMessage(e);
      step(f, "error", errorMessage(e), isDailyLimit(e));
    }
  }
  return out;
}

/** Plain text of a stored plagiarism score: similarity may be 0..1 or 0..100. */
export const percent = (v: number) => Math.round(v <= 1 ? v * 100 : v);
