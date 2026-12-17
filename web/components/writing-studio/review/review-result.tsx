"use client";

import { Check, Copy, Lightbulb, MessageSquare, ThumbsUp, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import type { Annotation, ReviewResult } from "@/lib/writing-studio/types";
import { ReviewerIcon } from "./reviewer-icon";
import { isHostedClient } from "@/lib/publik/client";

export const KIND_STYLE: Record<Annotation["kind"], { label: string; color: string; bg: string; fill: string; icon: typeof ThumbsUp }> = {
  strength: { label: "Strength", color: "#2E7D55", bg: "#E3F1E8", fill: "rgba(56,150,109,.16)", icon: ThumbsUp },
  issue: { label: "Issue", color: "#B4482F", bg: "#FBE7E3", fill: "rgba(224,110,92,.16)", icon: TriangleAlert },
  suggestion: { label: "Suggestion", color: "#3F63C9", bg: "#E3EAFC", fill: "rgba(89,132,239,.16)", icon: Lightbulb },
};

function scoreColor(ratio: number) {
  if (ratio >= 0.7) return "#38966D";
  if (ratio >= 0.5) return "#E5B92F";
  return "#E06E5C";
}

/** Score ring: the overall review score on the reviewer's scale. */
export function ScoreRing({ score, min, max, size = 72 }: { score: number | null; min: number; max: number; size?: number }) {
  const ratio = score == null ? 0 : (score - min) / Math.max(1, max - min);
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={score == null ? "Not scored" : `${score} of ${max}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEE" strokeWidth={6} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={scoreColor(ratio)}
        strokeWidth={6}
        strokeLinecap="round"
        strokeDasharray={`${c * ratio} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="fill-ink" style={{ fontSize: size * 0.26, fontWeight: 600 }}>
        {score == null ? "–" : score}
      </text>
    </svg>
  );
}

/**
 * The result of one expert review: overall score, criteria with rationale, anchored comments and next steps.
 * Used by the studio Review tab and the grading page.
 */
export function ReviewResultView({
  result,
  activeId,
  onSelect,
  onApply,
  className,
}: {
  result: ReviewResult;
  activeId?: string | null;
  onSelect?: (a: Annotation) => void;
  /** apply an annotation's rewrite in the document; without it the rewrite is copied */
  onApply?: (a: Annotation) => void;
  className?: string;
}) {
  const { reviewer, overall } = result;
  const critName = Object.fromEntries(result.criteria.map((c) => [c.id, c.name]));
  return (
    <div className={cn("flex flex-col gap-6", className)} data-review-result>
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-white p-4">
        <ScoreRing score={overall.score} min={overall.min} max={overall.max} />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Overall</p>
          <p className="text-[20px] font-semibold leading-7 text-ink">
            {overall.label}
            {overall.score != null ? (
              <span className="ml-2 text-[14px] font-normal text-muted">
                {overall.score} / {overall.max}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-muted">
            <ReviewerIcon reviewer={reviewer} size={18} /> {reviewer.name}
          </p>
        </div>
      </div>

      {result.summary ? <p className="text-[14px] leading-6 text-ink">{result.summary}</p> : null}

      <section>
        <h3 className="mb-2 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Scores by criterion</h3>
        <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-white">
          {result.criteria.map((c) => {
            const steps = c.max - c.min + 1;
            const ratio = c.score == null ? 0 : (c.score - c.min) / Math.max(1, c.max - c.min);
            return (
              <li key={c.id} className="px-4 py-3" data-criterion={c.id}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-ink">{c.name}</span>
                  <span className="text-[14px] font-semibold tabular-nums" style={{ color: c.score == null ? "#727172" : scoreColor(ratio) }}>
                    {c.score == null ? "–" : c.score}
                    <span className="font-normal text-muted">/{c.max}</span>
                  </span>
                </div>
                <div className="mt-2 flex gap-1" aria-hidden>
                  {Array.from({ length: steps - (c.min === 0 ? 1 : 0) }, (_, i) => {
                    const on = c.score != null && i + (c.min === 0 ? 1 : c.min) <= c.score;
                    return <span key={i} className="h-1.5 flex-1 rounded-full" style={{ background: on ? scoreColor(ratio) : "#EEE" }} />;
                  })}
                </div>
                <p className="mt-2 text-[13px] leading-5 text-muted">{c.rationale}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">
          <MessageSquare className="size-3.5" /> Comments in the text <span className="tabular-nums">({result.annotations.length})</span>
        </h3>
        {result.annotations.length ? (
          <ul className="flex flex-col gap-2">
            {result.annotations.map((a) => (
              <AnnotationCard
                key={a.id}
                a={a}
                criterion={a.criterion ? critName[a.criterion] : undefined}
                active={activeId === a.id}
                onSelect={onSelect}
                onApply={onApply}
              />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">The reviewer did not quote any passage that GPTHero could find in the text.</p>
        )}
      </section>

      {result.recommendations.length ? (
        <section>
          <h3 className="mb-2 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Next steps</h3>
          <ol className="flex flex-col gap-2">
            {result.recommendations.map((r, i) => (
              <li key={i} className="flex gap-3 rounded-xl bg-sand px-3 py-2.5 text-[14px] leading-6 text-ink">
                <span className="font-mono text-[12px] leading-6 text-muted">{String(i + 1).padStart(2, "0")}</span>
                {r}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <p className="text-[12px] leading-5 text-muted">
        {isHostedClient() ? "Reviewed by a language model" : "Reviewed by a local language model"} ({result.model}) in {Math.round(result.seconds)} s. Scores are a guide, not a grade.
        {result.truncated ? ` The text was long, so the reviewer read the first ${(result.reviewed_chars ?? 0).toLocaleString("en-US")} characters.` : ""}
        {result.unanchored ? ` ${result.unanchored} comment${result.unanchored === 1 ? "" : "s"} quoted text that is not in the document and ${result.unanchored === 1 ? "was" : "were"} left out.` : ""}
      </p>
    </div>
  );
}

function AnnotationCard({
  a,
  criterion,
  active,
  onSelect,
  onApply,
}: {
  a: Annotation;
  criterion?: string;
  active: boolean;
  onSelect?: (a: Annotation) => void;
  onApply?: (a: Annotation) => void;
}) {
  const k = KIND_STYLE[a.kind];
  const Icon = k.icon;
  const [copied, setCopied] = useState(false);
  return (
    <li
      data-annotation={a.id}
      className={cn("rounded-xl border bg-white px-3 py-2.5 transition-shadow", active ? "border-gray-300 shadow-depth2" : "border-line", onSelect && "cursor-pointer hover:border-gray-300")}
      onClick={() => onSelect?.(a)}
    >
      <div className="flex items-center gap-2 text-[12px]">
        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium" style={{ background: k.bg, color: k.color }}>
          <Icon className="size-3" /> {k.label}
        </span>
        {criterion ? <span className="truncate text-muted">{criterion}</span> : null}
      </div>
      <p className="mt-2 border-l-2 pl-2 text-[13px] italic leading-5 text-muted" style={{ borderColor: k.color }}>
        {a.quote.length > 180 ? a.quote.slice(0, 177) + "…" : a.quote}
      </p>
      <p className="mt-2 text-[14px] leading-6 text-ink">{a.comment}</p>
      {a.suggestion ? (
        <div className="mt-2 rounded-lg bg-blue-50 px-3 py-2">
          <p className="text-[13px] leading-5 text-ink">
            <span className="font-medium">Try: </span>
            {a.suggestion}
          </p>
          <div className="mt-1.5 flex gap-2">
            {onApply ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onApply(a);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-ink px-3 text-[12px] font-medium text-white hover:bg-gray-600"
              >
                <Check className="size-3.5" /> Use this
              </button>
            ) : null}
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                try {
                  await navigator.clipboard.writeText(a.suggestion!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                } catch {
                  /* blocked */
                }
              }}
              className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] text-ink ring-1 ring-inset ring-line hover:bg-white"
            >
              <Copy className="size-3.5" /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
