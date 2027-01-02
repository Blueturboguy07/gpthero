"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Loader2, RefreshCw } from "lucide-react";
import type { ResultTabContext } from "@/components/scan/types";
import { getReviewer, runReview, studioError } from "@/lib/writing-studio/api";
import { handoff } from "@/lib/writing-studio/draft";
import type { Annotation, ReviewResult, Reviewer } from "@/lib/writing-studio/types";
import { ReviewerIcon } from "./reviewer-icon";
import { ReviewerPicker } from "./reviewer-picker";
import { KIND_STYLE, ReviewResultView } from "./review-result";
import { isHostedClient } from "@/lib/publik/client";

/**
 * Feedback tab of the shared result view (/scan, /dashboard/scans/[id]): pick a reviewer, run a rubric
 * review of the scanned text with the local model, and show scores, anchored comments and next steps.
 * Comments are highlighted in the document; a click on a card scrolls to its passage.
 * Results are kept per text in memory and sessionStorage, so a tab switch does not lose them.
 */

const DEFAULT_REVIEWER = "college-essay";
const MIN_CHARS = 250;
const PREFIX = "litmus:review:";

type Job = { status: "idle" | "running" | "done" | "error"; result?: ReviewResult; error?: string; startedAt?: number };
const IDLE: Job = Object.freeze({ status: "idle" }) as Job;
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function hashText(t: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + t.length.toString(36);
}

function getJob(key: string): Job {
  let j = jobs.get(key);
  if (!j && typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      if (raw) {
        j = { status: "done", result: JSON.parse(raw) as ReviewResult };
        jobs.set(key, j);
      }
    } catch {
      /* ignore */
    }
  }
  return j ?? IDLE;
}

function setJob(key: string, j: Job) {
  jobs.set(key, j);
  if (j.status === "done" && j.result && typeof window !== "undefined") {
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(j.result));
    } catch {
      /* storage full */
    }
  }
  emit();
}

/** Put a stored review (for example from a saved dashboard scan) into the cache for this text. */
export function seedReview(text: string, result: ReviewResult) {
  const key = hashText(text);
  // Silent on purpose: callers seed during render, and a subscriber reads the cache when it subscribes.
  if (getJob(key).status === "idle") jobs.set(key, { status: "done", result });
}

function useReviewJob(key: string): Job {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => getJob(key),
    () => IDLE,
  );
}

async function startReview(key: string, text: string, reviewer: Reviewer) {
  if (getJob(key).status === "running") return;
  setJob(key, { status: "running", startedAt: Date.now() });
  try {
    const result = await runReview({ text, reviewer });
    setJob(key, { status: "done", result });
  } catch (e) {
    setJob(key, { status: "error", error: studioError(e) });
  }
}

const markId = (a: Annotation) => `rv-${a.id}`;

export function ResultFeedback({ ctx, initial }: { ctx: ResultTabContext; initial?: ReviewResult | null }) {
  const { setMarks, focusRange, setActiveMarkId, activeMarkId } = ctx;
  const text = ctx.text;
  const key = useMemo(() => hashText(text), [text]);
  if (initial) seedReview(text, initial);
  const job = useReviewJob(key);
  const result = job.status === "done" ? job.result ?? null : null;

  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const loadErr = useRef<string | null>(null);

  // Default reviewer: the one of the stored result, else the college essay template.
  useEffect(() => {
    if (reviewer) return;
    if (result?.reviewer) {
      const t = setTimeout(() => setReviewer(result.reviewer), 0);
      return () => clearTimeout(t);
    }
    let alive = true;
    getReviewer(DEFAULT_REVIEWER)
      .then((r) => alive && setReviewer(r))
      .catch((e) => {
        loadErr.current = studioError(e);
      });
    return () => {
      alive = false;
    };
  }, [reviewer, result]);

  useEffect(() => {
    if (job.status !== "running") return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - (job.startedAt ?? Date.now())) / 1000)), 1000);
    return () => clearInterval(t);
  }, [job.status, job.startedAt]);

  useEffect(() => {
    if (!result) {
      setMarks([]);
      return;
    }
    setMarks(
      result.annotations.map((a) => ({
        id: markId(a),
        start: a.start,
        end: a.end,
        color: KIND_STYLE[a.kind].fill,
        underline: KIND_STYLE[a.kind].color,
        label: `${KIND_STYLE[a.kind].label}: ${a.comment}`,
      })),
    );
  }, [result, setMarks]);

  // A click on a highlighted passage selects its comment card.
  const activeId = activeMarkId?.startsWith("rv-") ? activeMarkId.slice(3) : null;
  useEffect(() => {
    if (!activeId) return;
    document.querySelector(`[data-annotation="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeId]);

  const select = useCallback(
    (a: Annotation) => {
      setActiveMarkId(markId(a));
      focusRange(a.start, a.end);
    },
    [focusRange, setActiveMarkId],
  );

  const short = text.trim().length < MIN_CHARS;
  const run = (r: Reviewer | null = reviewer) => {
    if (!r || short) return;
    setElapsed(0);
    void startReview(key, text, r);
  };

  const openStudio = () => handoff(ctx.rewrite ?? ctx.currentText, "scan");

  return (
    <div className="flex flex-col gap-5 px-6 py-5" data-testid="result-feedback">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold leading-7 text-ink">Expert feedback</h2>
          <p className="mt-0.5 text-[14px] leading-5 text-muted">Scores per criterion, comments on passages and next steps.</p>
        </div>
        {result ? (
          <button
            type="button"
            onClick={() => run()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[14px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50 focus-ring"
          >
            <RefreshCw className="size-3.5" /> Review again
          </button>
        ) : null}
      </div>

      <button
        type="button"
        data-testid="feedback-reviewer"
        onClick={() => setPickerOpen(true)}
        disabled={job.status === "running"}
        className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left hover:border-gray-300 focus-ring disabled:opacity-70"
      >
        {reviewer ? <ReviewerIcon reviewer={reviewer} size={36} /> : <span className="size-9 rounded-full bg-gray-50" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] leading-4 text-muted">Reviewer</span>
          <span className="block truncate text-[15px] font-medium leading-6 text-ink">{reviewer?.name ?? "Loading reviewers..."}</span>
        </span>
        <span className="flex items-center gap-1 text-[13px] text-muted">
          Change <ChevronRight className="size-4" />
        </span>
      </button>

      {job.status === "idle" || (job.status === "error" && !result) ? (
        <div className="flex flex-col items-start gap-3">
          {job.status === "error" ? (
            <p role="alert" className="w-full rounded-lg bg-red-50 px-3 py-2 text-[13px] leading-5 text-red-500">
              {job.error}
            </p>
          ) : null}
          {short ? <p className="text-[13px] text-muted">A review needs at least {MIN_CHARS} characters.</p> : null}
          <button
            type="button"
            data-testid="run-feedback"
            onClick={() => run()}
            disabled={!reviewer || short}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-white hover:bg-gray-600 focus-ring disabled:opacity-50"
          >
            {job.status === "error" ? "Try again" : "Get feedback"}
          </button>
          <p className="text-[12px] leading-5 text-muted">{isHostedClient() ? "A language model reads the text. A review takes 20 to 60 seconds." : "A local language model reads the text. A review takes 20 to 60 seconds."}</p>
        </div>
      ) : null}

      {job.status === "running" ? (
        <div className="flex items-center gap-3 rounded-2xl bg-sand px-4 py-4 text-[14px] text-ink" data-testid="feedback-running">
          <Loader2 className="size-5 animate-spin text-muted" />
          <span>
            Reviewing with {reviewer?.name ?? "the reviewer"}... <span className="tabular-nums text-muted">{elapsed} s</span>
          </span>
        </div>
      ) : null}

      {result ? <ReviewResultView result={result} activeId={activeId} onSelect={select} /> : null}

      <Link
        href={reviewer ? `/expert-feedback/review?reviewer=${encodeURIComponent(reviewer.id)}` : "/expert-feedback/review"}
        onClick={openStudio}
        className="inline-flex items-center gap-1 self-start text-[14px] font-medium text-blue-500 hover:underline"
      >
        Open in the writing studio <ChevronRight className="size-4" />
      </Link>

      <ReviewerPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(r) => {
          setReviewer(r);
          setPickerOpen(false);
        }}
      />
    </div>
  );
}
