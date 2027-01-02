"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ClipboardCheck, ListChecks, ThumbsDown, ThumbsUp, Type } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AI_SHADES,
  HUMAN_SHADES,
  classPercents,
  fmt,
  formatSeconds,
  pct,
  sentenceImpact,
  sentenceReason,
  topSentences,
} from "@/lib/scan/analysis";
import type { DetectParagraph, DetectResult } from "@/lib/scan/types";
import {
  answerLabel,
  newRatingId,
  recordRating,
  undoAnswer,
  useConsent,
  type RatingReason,
  type RatingValue,
} from "@/lib/scan/labels";
import { ExportMenu } from "./export";
import { ImpactBar, IntensityDots } from "./impact";
import { ProbabilityChips, VerdictBlock } from "./verdict";
import { HumanizeButton } from "./humanize-button";
import { sameText, useHumanizerRun } from "@/lib/scan/humanizer-run";
import { useDetails } from "@/lib/scan/humanizer-view";
import { ShowInText } from "./show-in-text";
import type { AiSegment, Mark, ResultTabContext } from "./types";
import { mergeByKey } from "./extensions";
import { RadioChips, type RadioChipsHandle } from "./radio-chips";
import { isHostedClient } from "@/lib/publik/client";

/** Sentence marks for the document: AI side (yellow) or human side (green). */
export function sentenceMarks(result: DetectResult, side: "ai" | "human"): Mark[] {
  return (result.sentences || []).flatMap((s, i) => {
    const imp = sentenceImpact(s, i);
    if (imp.side !== side) return [];
    const color = side === "ai" ? AI_SHADES[imp.level] : HUMAN_SHADES[imp.level];
    return [{ start: s.start, end: s.end, color, id: `s-${i}`, label: `AI ${pct(s.ai_probability)}%` }];
  });
}

export function vocabMarks(result: DetectResult): Mark[] {
  const hits = result.stats?.ai_vocab?.hits || [];
  return hits.flatMap((h) =>
    h.offsets.map(([start, end], k) => ({
      start,
      end,
      color: "#D6E0FB",
      underline: "#5984EF",
      id: `v-${h.word}-${k}`,
      label: `${h.ratio.toFixed(1)}x more common in AI text`,
    })),
  );
}

/**
 * The "Advanced" (AI) tab of the result panel. Optional `segments` add or
 * replace segments of the segmented control (keys "sentences" and
 * "vocab"); `extra` renders under the tab content.
 */
const EMPTY_SEGMENTS: AiSegment[] = [];

export function AiTab({
  ctx,
  segments = EMPTY_SEGMENTS,
  extra,
}: {
  ctx: ResultTabContext;
  segments?: AiSegment[];
  extra?: ReactNode;
}) {
  const result = ctx.result;
  const [seg, setSeg] = useState("sentences");
  const [side, setSide] = useState<"ai" | "human">("ai");
  // The simple view of a rewrite stands alone: the result of the old text waits behind its "Show details", or "Close".
  const run = useHumanizerRun();
  const details = useDetails();
  const mine = !!run && !run.closed && sameText(run.original, ctx.text);
  const simple = mine && !details;

  const builtIn: AiSegment[] = useMemo(() => {
    const vocabCount = result?.stats?.ai_vocab?.hits.length ?? 0;
    return [
      {
        key: "sentences",
        label: "AI Sentences",
        icon: <ListChecks />,
        render: (c) => <SentencesView ctx={c} side={side} setSide={setSide} />,
      },
      {
        key: "vocab",
        label: "AI Vocab",
        icon: <Type />,
        badge: vocabCount ? (
          <span className="flex size-[18px] items-center justify-center rounded-full bg-ai-500 text-[11px] font-semibold text-white">{vocabCount}</span>
        ) : undefined,
        render: (c) => <VocabView ctx={c} />,
      },
    ];
  }, [result, side]);

  const merged = useMemo(() => mergeByKey(builtIn, segments), [builtIn, segments]);

  // Document highlights follow the segment and the AI / human toggle.
  const { setMarks } = ctx;
  useEffect(() => {
    if (!result) return;
    if (seg === "sentences") setMarks(sentenceMarks(result, side));
    else if (seg === "vocab" && !segments.some((s) => s.key === "vocab")) setMarks(vocabMarks(result));
  }, [seg, side, result, setMarks, segments]);

  if (!result) return null;
  const d = result.document;
  const sents = result.sentences || [];
  const aiCount = sents.filter((s) => s.label === "ai").length;
  const active = merged.find((s) => s.key === seg) || merged[0];

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-5 border-b border-line px-6 pb-6 pt-5">
        <div className="contents" hidden={simple}>
          <ResultRating ctx={ctx} result={result} rewrite={mine && run.cursor > 0 ? run.versions[run.cursor].text : undefined} />

          <VerdictBlock result={result} />
        </div>

        <HumanizeButton
          text={ctx.text}
          scanId={ctx.scanId}
          originalScan={{ ai_probability: d.ai_probability, class: d.class }}
          edited={!sameText(ctx.currentText, ctx.text)}
          onHumanizeEdited={ctx.onHumanizeEdited}
          textBeside={ctx.showsRewrite}
        />

        <div className="contents" hidden={simple}>
          {d.class === "mixed" ? (
            <p className="-mb-2 text-[14px] leading-5 text-ink">
              <span className="font-semibold">
                {aiCount}/{sents.length}
              </span>{" "}
              sentences likely AI generated
            </p>
          ) : null}
          <ProbabilityChips result={result} />
        </div>
      </div>

      <div className="flex flex-col gap-5 px-6 py-5" hidden={simple}>
        <YouSaid ctx={ctx} />
        <button
          type="button"
          onClick={() => ctx.setTab("feedback")}
          className="flex min-h-[68px] items-center gap-3 rounded-xl border border-line bg-white px-4 text-left transition-colors hover:bg-gray-50 focus-ring"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-blue-50 text-blue-400">
            <ClipboardCheck className="size-5" strokeWidth={1.5} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold leading-5 text-ink">Get feedback on this draft</span>
            <span className="block text-[12px] leading-4 text-muted">{isHostedClient() ? "Rubric scores and comments from an AI reviewer" : "Rubric scores and comments from a local AI reviewer"}</span>
          </span>
          <ChevronRight className="size-5 text-muted" strokeWidth={1.5} />
        </button>

        <Segmented ariaLabel="AI result views" items={merged.map((s) => ({ key: s.key, label: s.label, icon: s.icon, badge: s.badge }))} value={active.key} onChange={setSeg} />

        <div>{active.render(ctx)}</div>

        {result.paragraphs && result.paragraphs.length >= 2 ? <ParagraphBreakdown ctx={ctx} paragraphs={result.paragraphs} /> : null}

        <StatsBlock result={result} />
        {extra}
      </div>
    </div>
  );
}

const REASONS: { value: RatingReason; label: string }[] = [
  { value: "ai_but_mine", label: "It says AI, but I wrote it" },
  { value: "human_but_ai", label: "It says human, but an AI tool wrote it" },
  { value: "sentences_wrong", label: "The highlighted sentences are wrong" },
  { value: "percent_wrong", label: "The percent does not make sense" },
  { value: "other", label: "Something else" },
];
const NOTE_MAX = 280;

/**
 * F4 of the design notes section 4.4: the header with the two thumbs and, after a thumbs-down, the
 * reason list. With a scan id (/scan, dashboard) each change writes one `ratings` row (never a label, never
 * text); elsewhere (writing studio) a rating is a local toast only.
 */
function ResultRating({ ctx, result, rewrite }: { ctx: ResultTabContext; result: DetectResult; rewrite?: string }) {
  const { toast } = useToast();
  const recording = !!ctx.scanId;
  const consent = useConsent(recording);
  const train = recording && consent.scope === "train";
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<RatingReason | null>(null);
  const [note, setNote] = useState("");
  const [ratingId, setRatingId] = useState<string | null>(null);
  // A new result (re-scan) starts a new rating (adjust state during render, no effect).
  const [ratedResult, setRatedResult] = useState(result);
  if (ratedResult !== result) {
    setRatedResult(result);
    setVote(null);
    setOpen(false);
    setReason(null);
    setNote("");
    setRatingId(null);
  }
  const downRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<RadioChipsHandle>(null);
  const qid = useId();
  const noteId = useId();

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const send = (value: RatingValue, why: RatingReason | null = null, text: string | null = null) => {
    if (!ctx.scanId) return;
    const id = ratingId ?? newRatingId();
    if (!ratingId) setRatingId(id);
    recordRating({ ratingId: id, scanId: ctx.scanId, surface: ctx.labelSurface || "scan_page", value, reason: why, note: text, result });
  };

  const thanks = () => {
    if (train)
      toast({
        kind: "success",
        message: "Thanks. Your rating is saved on this computer.",
        action: {
          label: "Undo",
          onClick: () => {
            setVote(null);
            setOpen(false);
            send("cleared");
          },
        },
      });
    else toast({ kind: "success", message: (isHostedClient() ? "Thanks for the rating." : "Thanks. Your rating stays on this device.") });
  };

  const close = (focusThumb: boolean) => {
    setOpen(false);
    if (focusThumb) requestAnimationFrame(() => downRef.current?.focus());
  };

  const clickThumb = (v: "up" | "down") => {
    if (vote === v) {
      // The same thumb again clears the rating.
      setVote(null);
      setOpen(false);
      send("cleared");
      return;
    }
    setVote(v);
    setReason(null);
    if (v === "up") {
      setOpen(false);
      send("right");
      thanks();
    } else if (recording) {
      send("wrong");
      setOpen(true);
    } else thanks();
  };

  const verdict = result.document.class;
  const reasons = REASONS.filter(
    (r) => !(r.value === "ai_but_mine" && verdict === "human") && !(r.value === "human_but_ai" && verdict === "ai"),
  );
  const thumb = (v: "up" | "down") =>
    cn(
      "-my-1 flex size-8 items-center justify-center rounded-md transition-colors hover:bg-gray-50 hover:text-ink focus-ring",
      vote === v ? "bg-gray-75 text-ink" : "text-muted",
    );

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h2 className="mr-1 text-[18px] font-semibold leading-7 text-ink">Advanced scan</h2>
          <Tooltip content="Is this result right?" width={180} side="bottom">
            <span className="flex items-center gap-0.5">
              <button type="button" aria-label="This result is right" aria-pressed={vote === "up"} onClick={() => clickThumb("up")} className={thumb("up")}>
                <ThumbsUp className="size-4" strokeWidth={1.75} fill={vote === "up" ? "currentColor" : "none"} />
              </button>
              <button
                ref={downRef}
                type="button"
                aria-label="This result is wrong"
                aria-pressed={vote === "down"}
                aria-expanded={recording ? open : undefined}
                onClick={() => clickThumb("down")}
                className={thumb("down")}
              >
                <ThumbsDown className="size-4" strokeWidth={1.75} fill={vote === "down" ? "currentColor" : "none"} />
              </button>
            </span>
          </Tooltip>
        </div>
        <ExportMenu text={ctx.text} result={result} rewrite={rewrite} />
      </div>
      {open ? (
        <div
          className="-mt-2 rounded-xl border border-line bg-white p-4"
          data-rating-reasons
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close(true);
            }
          }}
        >
          <p id={qid} className="text-[14px] font-semibold leading-5 text-ink">
            What is wrong?
          </p>
          <RadioChips
            ref={listRef}
            items={reasons}
            value={reason}
            onPick={setReason}
            labelledBy={qid}
            className="mt-2 flex flex-col items-start gap-2"
          />
          {train ? (
            <div className="mt-3">
              <textarea
                id={noteId}
                aria-label="Add a note (optional)"
                aria-describedby={`${noteId}-hint`}
                placeholder="Add a note (optional)"
                maxLength={NOTE_MAX}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
                className="block w-full resize-none rounded-lg border border-line px-3 py-2 text-[13px] leading-5 text-ink outline-none placeholder:text-placeholder focus:border-blue-400"
              />
              <p id={`${noteId}-hint`} className="mt-1 flex justify-between gap-3 text-[12px] leading-4 text-muted">
                <span>Do not put private data in the note.</span>
                <span className="tabular-nums">
                  {note.length}/{NOTE_MAX}
                </span>
              </p>
            </div>
          ) : null}
          <div className="mt-3 flex items-center gap-3">
            <Button
              variant="dark"
              size="sm"
              onClick={() => {
                send("wrong", reason, train ? note : null);
                close(true);
                thanks();
              }}
            >
              Send
            </Button>
            <button
              type="button"
              onClick={() => {
                close(true);
                thanks();
              }}
              className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-muted hover:text-ink hover:underline focus-ring"
            >
              Skip
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** F3: "You said: ..." + Undo, only when this scan has an answer "who wrote this text?". */
function YouSaid({ ctx }: { ctx: ResultTabContext }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  /** the scan whose answer was just deleted (a re-scan has a new id, so the line goes away) */
  const [undoneFor, setUndoneFor] = useState<string | null>(null);
  const done = !!ctx.scanId && undoneFor === ctx.scanId;
  const answer = ctx.sourceAnswer;
  const value = answer?.value;
  if (!ctx.scanId || (!value && !done)) return null;
  if (done || !value)
    return (
      <p role="status" className="-mb-2 text-[13px] leading-5 text-muted">
        Your answer is deleted.
      </p>
    );
  return (
    <p className="-mb-2 text-[13px] leading-5 text-ink">
      You said: {answerLabel(answer!)}.{" "}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            // The hosted version has no training store: the answer lives in this tab only.
            if (!isHostedClient()) await undoAnswer(ctx.scanId!);
            setUndoneFor(ctx.scanId!);
            ctx.onAnswerUndone?.();
          } catch {
            toast({ kind: "error", message: "The training store did not answer. Your answer is still saved." });
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-sm font-medium underline underline-offset-2 hover:opacity-80 focus-ring disabled:opacity-50"
      >
        Undo
      </button>
    </p>
  );
}

function SentencesView({ ctx, side, setSide }: { ctx: ResultTabContext; side: "ai" | "human"; setSide: (s: "ai" | "human") => void }) {
  const result = ctx.result!;
  const list = topSentences(result, side, 5);
  const [open, setOpen] = useState<number | null>(null);
  const activeIdx = ctx.activeMarkId?.startsWith("s-") ? Number(ctx.activeMarkId.slice(2)) : null;
  const activeSentence = activeIdx !== null ? result.sentences?.[activeIdx] : undefined;

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-[16px] font-semibold leading-6 text-ink">Sentences impacting the result</h3>
      <ImpactBar result={result} />

      {/* An open row shows the same facts. The card above the list would push its details off the screen. */}
      {activeSentence && activeIdx !== open ? (
        <div className="rounded-lg border border-line bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-eyebrow uppercase text-muted">Selected sentence</span>
            <button type="button" className="text-[12px] text-muted underline" onClick={() => ctx.setActiveMarkId(null)}>
              Clear
            </button>
          </div>
          <p className="mt-1 text-[14px] leading-6 text-ink">{activeSentence.text}</p>
          <p className="mt-1 text-[12px] leading-5 text-muted">
            <span className="font-semibold text-ink">{pct(activeSentence.ai_probability)}% AI</span> in context ·{" "}
            {sentenceReason(activeSentence, result.document.class)}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(["ai", "human"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            onClick={() => {
              setSide(s);
              setOpen(null);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-full bg-white px-3 text-[13px] font-medium text-ink transition-colors focus-ring",
              side === s ? "ring-2 ring-inset ring-ink" : "ring-1 ring-inset ring-line hover:bg-gray-50",
            )}
          >
            <span className={cn("size-2.5 rounded-full", s === "ai" ? "bg-ai-500" : "bg-human-500")} />
            {s === "ai" ? "Top AI sentences" : "Top human sentences"}
          </button>
        ))}
      </div>

      <div>
        <p className="mb-2 text-[14px] font-semibold leading-5 text-ink">{side === "ai" ? "Your most AI sentences" : "Your most human sentences"}</p>
        {list.length === 0 ? (
          <p className="text-[14px] leading-6 text-muted">{side === "ai" ? "No AI sentences to show." : "No human sentences to show."}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map(({ s, i, imp }) => {
              const isOpen = open === i;
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onMouseEnter={() => ctx.focusRange(s.start, s.end, "never")}
                    onFocus={() => ctx.focusRange(s.start, s.end, "never")}
                    onClick={() => {
                      setOpen(isOpen ? null : i);
                      ctx.setActiveMarkId(isOpen ? null : `s-${i}`);
                      if (!isOpen) ctx.focusRange(s.start, s.end, "beside");
                    }}
                    className="flex min-h-12 w-full items-center gap-3 rounded-lg bg-sand px-3 py-2 text-left transition-colors hover:bg-sand-dark focus-ring"
                  >
                    <IntensityDots level={imp.level || 1} side={side} />
                    <span className={cn("min-w-0 flex-1 text-[14px] leading-5 text-ink", !isOpen && "truncate")}>{s.text}</span>
                    <ChevronDown className={cn("size-4 shrink-0 text-muted transition-transform", isOpen && "rotate-180")} />
                  </button>
                  {isOpen ? (
                    <div className="px-3 pb-1 pt-2 text-[12px] leading-5 text-muted">
                      <span className="font-semibold text-ink">{pct(s.ai_probability)}% AI</span> in context · {sentenceReason(s, result.document.class)}
                      <ShowInText onClick={() => ctx.focusRange(s.start, s.end)} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="text-[12px] leading-5 text-muted">
        Sentence scores look at each sentence with two neighbors on each side. They are less reliable than the score for the whole text.
      </p>
    </div>
  );
}

function VocabView({ ctx }: { ctx: ResultTabContext }) {
  const result = ctx.result!;
  const v = result.stats?.ai_vocab;
  const hits = [...(v?.hits || [])].sort((a, b) => b.ratio - a.ratio);
  if (!hits.length) {
    return <p className="text-[14px] leading-6 text-muted">No words from the AI vocabulary list were found in this text.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] leading-5 text-ink">
        <span className="text-[24px] font-semibold leading-8">{v!.total}</span> uses of AI-typical words
        <span className="text-muted"> · {v!.per_1000_words.toFixed(1)} per 1,000 words</span>
      </p>
      <p className="text-[12px] leading-5 text-muted">These words appear far more often in AI text. They do not change the score.</p>
      <ul className="flex flex-col gap-2">
        {hits.map((h) => (
          <li key={h.word}>
            <button
              type="button"
              onClick={() => h.offsets[0] && ctx.focusRange(h.offsets[0][0], h.offsets[0][1])}
              className="flex w-full items-center gap-3 rounded-lg border border-line bg-white px-3 py-2.5 text-left hover:bg-gray-50 focus-ring"
            >
              <span className="flex-1 text-[14px] font-medium text-ink">{h.word}</span>
              <span className="text-[12px] text-blue-500">{h.ratio.toFixed(1)}x more likely in AI text</span>
              <span className="rounded-full bg-gray-75 px-2 text-[12px] leading-5 text-ink">{h.count}x</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ParagraphBreakdown({ ctx, paragraphs }: { ctx: ResultTabContext; paragraphs: DetectParagraph[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const result = ctx.result!;
  const allHuman = paragraphs.every((p) => p.label === "human");
  const allAi = paragraphs.every((p) => p.label === "ai");
  return (
    <div className="-mx-6 border-t border-line">
      <div className="flex items-center gap-3 px-6 py-4">
        <h3 className="text-[14px] font-medium text-ink">Paragraph by paragraph</h3>
        <span className={cn("size-2.5 rounded-full", allHuman ? "bg-human-500" : allAi ? "bg-ai-500" : "bg-mixed-500")} />
        <span className="text-[13px] text-muted">
          {allHuman ? "All paragraphs read as human" : allAi ? "All paragraphs read as AI" : "AI and human paragraphs"}
        </span>
      </div>
      {paragraphs.map((p, i) => {
        const isOpen = open === i;
        const aiP = pct(p.ai_probability);
        const sents = (result.sentences || []).slice(p.sentences[0], p.sentences[1]);
        return (
          <div key={i} className="border-t border-line">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                setOpen(isOpen ? null : i);
                if (!isOpen) ctx.focusRange(p.start, p.end, "beside");
              }}
              className={cn("flex w-full items-center gap-3 px-6 py-3 text-left hover:bg-gray-50 focus-ring", isOpen && "bg-gray-50")}
            >
              <span className="flex-1 text-[14px] text-ink">Paragraph {i + 1}</span>
              <span
                className={cn(
                  "rounded-full px-3 py-0.5 text-[13px] font-medium",
                  p.label === "ai" ? "bg-ai-100 text-ai-700" : "bg-human-75 text-human-700",
                )}
              >
                {p.label === "ai" ? `AI ${aiP}%` : `Human ${100 - aiP}%`}
              </span>
              <ChevronDown className={cn("size-4 text-muted transition-transform", isOpen && "rotate-180")} />
            </button>
            {isOpen ? (
              <div className="bg-gray-50 px-6 pb-4">
                <p className="text-[12px] text-muted">Sentence breakdown</p>
                <div className="mt-2 flex h-2 gap-[2px] overflow-hidden rounded-full">
                  {sents.map((s, k) => {
                    const imp = sentenceImpact(s, k);
                    return (
                      <span
                        key={k}
                        style={{
                          flexGrow: Math.max(1, s.text.split(/\s+/).length),
                          flexBasis: 0,
                          backgroundColor: imp.side === "ai" ? AI_SHADES[imp.level] : imp.side === "human" ? HUMAN_SHADES[imp.level] : "#E9E9E9",
                        }}
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[12px] leading-5 text-muted">
                  {sents.filter((s) => s.label === "ai").length} of {sents.length} sentences lean AI. Score for the paragraph: {aiP}% AI.
                </p>
                <ShowInText onClick={() => ctx.focusRange(p.start, p.end)} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function StatsBlock({ result }: { result: DetectResult }) {
  const s = result.stats;
  if (!s) return null;
  const pc = classPercents(result.document.class_probabilities);
  const grade = s.flesch_kincaid_grade;
  const tiles: { label: string; value: string; hint?: string }[] = [
    { label: "Words", value: fmt(s.words) },
    { label: "Sentences", value: fmt(s.sentences) },
    { label: "Avg. sentence", value: `${s.avg_words_per_sentence.toFixed(1)} words` },
    { label: "Burstiness", value: s.burstiness.toFixed(2), hint: "Variation of sentence length. Human text often varies more." },
    { label: "Reading level", value: grade < 1 ? "Grade 1" : `Grade ${Math.round(grade)}`, hint: `Flesch reading ease ${s.flesch_reading_ease.toFixed(0)}` },
    { label: "Vocabulary", value: `${Math.round(s.mattr_50 * 100)}%`, hint: "Share of different words in a moving 50-word window" },
    { label: "Reading time", value: formatSeconds(s.reading_time_seconds) },
    { label: "AI share of words", value: `${Math.round(result.document.ai_share * 100)}%`, hint: `Class chances: AI ${pc.ai}%, mixed ${pc.mixed}%, human ${pc.human}%` },
  ];
  return (
    <div className="-mx-6 border-t border-line px-6 pt-5">
      <h3 className="text-[16px] font-semibold leading-6 text-ink">Text statistics</h3>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg bg-sand px-3 py-2" title={t.hint}>
            <dt className="text-[12px] leading-4 text-muted">{t.label}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold leading-6 text-ink">{t.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
