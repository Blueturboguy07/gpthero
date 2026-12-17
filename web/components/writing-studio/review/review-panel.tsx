"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Loader2, RefreshCw, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { codePointToUtf16 } from "@/lib/scan/offsets";
import { getReviewer, runReview, studioError } from "@/lib/writing-studio/api";
import type { Annotation, ReviewResult, Reviewer } from "@/lib/writing-studio/types";
import { MIN_CHARS, useStudio } from "../studio/context";
import { ReviewerIcon } from "./reviewer-icon";
import { ReviewerPicker, useReviewers } from "./reviewer-picker";
import { KIND_STYLE, ReviewResultView } from "./review-result";
import { isHostedClient } from "@/lib/publik/client";

const LAYER = "review";
const QUICK = ["college-essay", "cover-letter", "research-paper", "blog-post", "argument-essay", "resume"];

/** Review tab of the writing studio: pick a reviewer, get scores, anchored comments and next steps. */
export function ReviewPanel({ active }: { active: boolean }) {
  const { api, text, options, onLayerClick } = useStudio();
  const { toast } = useToast();
  const { templates } = useReviewers();
  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const autoRan = useRef(false);
  const chars = text.trim().length;

  const run = useCallback(
    async (rev: Reviewer) => {
      if (!api) return;
      const t = api.getText();
      if (t.trim().length < MIN_CHARS) {
        setError(`Enter at least ${MIN_CHARS} characters for a review.`);
        setStatus("error");
        return;
      }
      ctrl.current?.abort();
      const ac = new AbortController();
      ctrl.current = ac;
      setElapsed(0);
      setStatus("running");
      setError(null);
      setResult(null);
      api.clearLayer(LAYER);
      try {
        const r = await runReview({ text: t, reviewer: rev }, ac.signal);
        if (ac.signal.aborted) return;
        // engine offsets are code points into t; the editor wants UTF-16
        const f = codePointToUtf16(t);
        const annotations = r.annotations.map((a) => ({ ...a, start: f(a.start), end: f(a.end) }));
        setResult({ ...r, annotations });
        setStatus("done");
        api.setLayer(
          LAYER,
          annotations.map((a) => ({
            id: a.id,
            start: a.start,
            end: a.end,
            style: `background-color:${KIND_STYLE[a.kind].fill};border-bottom:2px solid ${KIND_STYLE[a.kind].color};cursor:pointer;`,
            title: `${KIND_STYLE[a.kind].label}: ${a.comment}`,
          })),
        );
      } catch (e) {
        if (ac.signal.aborted) return;
        setError(studioError(e));
        setStatus("error");
      }
    },
    [api],
  );

  // Preselected reviewer (template id or saved reviewer id from the URL or the landing card).
  useEffect(() => {
    if (!options.reviewerId) return;
    let alive = true;
    getReviewer(options.reviewerId)
      .then((r) => alive && setReviewer(r))
      .catch((e) => alive && toast({ kind: "error", message: studioError(e) }));
    return () => {
      alive = false;
    };
  }, [options.reviewerId, toast]);

  useEffect(() => {
    if (autoRan.current || !reviewer || !api || !active) return;
    if (!options.autoReview || api.getText().trim().length < MIN_CHARS) return;
    // Start on the next tick (not inside the effect body). The flag is set there, so a
    // cleared timer (Strict Mode, or a dependency change) does not block the run.
    const t = setTimeout(() => {
      if (autoRan.current) return;
      autoRan.current = true;
      void run(reviewer);
    }, 0);
    return () => clearTimeout(t);
  }, [reviewer, api, active, options.autoReview, run]);

  useEffect(() => {
    if (status !== "running") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  useEffect(() => {
    onLayerClick(LAYER, (id) => {
      setActiveId(id);
      api?.setActive(LAYER, id);
      document.querySelector(`[data-annotation="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => onLayerClick(LAYER, null);
  }, [api, onLayerClick]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const select = (a: Annotation) => {
    if (!api) return;
    setActiveId(a.id);
    const r = api.getRange(LAYER, a.id);
    if (r) api.focusRange(r.start, r.end, { select: false });
    api.setActive(LAYER, a.id);
  };

  const apply = (a: Annotation) => {
    if (!api || !a.suggestion) return;
    if (api.replaceItem(LAYER, a.id, a.suggestion)) {
      toast({ kind: "success", message: "Rewrite applied." });
      setResult((r) => (r ? { ...r, annotations: r.annotations.filter((x) => x.id !== a.id) } : r));
    } else toast({ kind: "error", message: "The passage changed since the review. Review again." });
  };

  const quick = (templates ?? []).filter((t) => QUICK.includes(t.id));

  return (
    <div className="flex flex-col gap-5 p-6" data-review-panel>
      <div>
        <h2 className="text-[18px] font-semibold leading-7 text-ink">Expert review</h2>
        <p className="text-[13px] leading-5 text-muted">{isHostedClient() ? "Scores on clear criteria, comments tied to sentences and next steps, from a language model." : "Scores on clear criteria, comments tied to sentences and next steps, from a local model."}</p>
      </div>

      {reviewer ? (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3" data-selected-reviewer={reviewer.id}>
          <ReviewerIcon reviewer={reviewer} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium text-ink">{reviewer.name}</p>
            <p className="truncate text-[12px] text-muted">
              {reviewer.criteria.length} criteria · scale {reviewer.scale.min} to {reviewer.scale.max}
            </p>
          </div>
          <button type="button" onClick={() => setPickerOpen(true)} className="h-8 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50">
            Change
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-sand/60 p-4 text-left hover:bg-sand"
            data-testid="choose-reviewer"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-white text-ink shadow-depth0">
              <Users className="size-5" strokeWidth={1.5} />
            </span>
            <span className="flex-1">
              <span className="block text-[15px] font-medium text-ink">Choose a reviewer</span>
              <span className="block text-[12px] text-muted">16 templates, or build your own from a rubric</span>
            </span>
            <ChevronRight className="size-4 text-muted" />
          </button>
          {quick.length ? (
            <div className="flex flex-wrap gap-1.5">
              {quick.map((t) => (
                <button key={t.id} type="button" onClick={() => setReviewer(t)} className="h-8 rounded-full bg-[#E1E7F8] px-3 text-[13px] text-ink hover:bg-[#d4ddf5]">
                  {t.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {reviewer ? (
        <button
          type="button"
          onClick={() => void run(reviewer)}
          disabled={status === "running" || chars < MIN_CHARS}
          className={cn(
            "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium",
            status === "running" || chars < MIN_CHARS ? "bg-gray-75 text-muted" : "bg-ink text-white hover:bg-gray-600",
          )}
          data-testid="run-review"
        >
          {status === "running" ? <Loader2 className="size-4 animate-spin" /> : result ? <RefreshCw className="size-4" /> : null}
          {status === "running" ? `Reviewing… ${elapsed} s` : result ? "Review again" : "Review my draft"}
        </button>
      ) : null}
      {chars < MIN_CHARS ? <p className="text-[13px] text-muted">Enter at least {MIN_CHARS} characters. You have {chars}.</p> : null}
      {status === "running" ? (
        <p className="text-[13px] leading-5 text-muted" aria-live="polite">
          {isHostedClient() ? "The reviewer reads the whole draft and scores each criterion. This takes 20 to 60 seconds." : "The reviewer reads the whole draft and scores each criterion. This takes 20 to 60 seconds on this computer."}
        </p>
      ) : null}
      {status === "error" && error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[14px] text-red-500">
          {error}
        </p>
      ) : null}

      {result ? <ReviewResultView result={result} activeId={activeId} onSelect={select} onApply={apply} /> : null}

      <ReviewerPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(r) => {
          setReviewer(r);
          setPickerOpen(false);
          setResult(null);
          api?.clearLayer(LAYER);
        }}
      />
    </div>
  );
}
