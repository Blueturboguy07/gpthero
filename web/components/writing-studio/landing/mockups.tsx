import type { ReactNode } from "react";
import { ArrowRight, Check, Pencil, Quote, Sparkle, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { cn } from "@/lib/cn";

// Static product pictures for the landing pages, drawn with HTML. The sample text is original.

const SAMPLE_HL = "Community gardens give city residents a place to grow fresh food";
const SAMPLE_REST =
  " and meet their neighbors. A shared plot can turn an empty lot into a green space that people use every day. Volunteers often run the gardens with help from local schools.";

/** A browser-like frame with three dots. */
export function WindowFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("relative rounded-xl border border-line bg-white p-4 shadow-depth2", className)} aria-hidden>
      <div className="flex gap-1.5">
        <span className="size-2.5 rounded-full bg-gray-75" />
        <span className="size-2.5 rounded-full bg-gray-75" />
        <span className="size-2.5 rounded-full bg-gray-75" />
      </div>
      {children}
    </div>
  );
}

function DocSheet({ fade = true }: { fade?: boolean }) {
  return (
    <div className="relative mx-auto mt-3 max-w-[360px] rounded-lg bg-white px-5 py-5 text-[13px] leading-6 text-ink shadow-depth3">
      <span className="bg-blue-75 decoration-blue-400">{SAMPLE_HL}</span>
      <span className={fade ? "text-ink/80" : ""}>{SAMPLE_REST}</span>
      {fade ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-lg bg-gradient-to-t from-white to-transparent" /> : null}
    </div>
  );
}

/** Document with a content comment and an accepted suggestion. */
export function FeedbackPopoverMockup() {
  return (
    <div className="relative pb-20 sm:pr-10">
      <WindowFrame className="max-w-[460px] bg-sand">
        <DocSheet />
      </WindowFrame>
      <div className="absolute bottom-0 right-0 w-[300px] overflow-hidden rounded-lg bg-white text-[12px] leading-[18px] shadow-depth4 sm:w-[330px]" aria-hidden>
        <div className="flex items-start gap-2 px-3 py-2.5">
          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-blue-400" />
          <p className="flex-1 text-ink">
            <span className="font-semibold">Content:</span> The opening names one benefit. Add a second reason so the reader sees why the
            topic matters.
          </p>
          <Pencil className="size-3.5 text-muted" />
          <X className="size-3.5 text-muted" />
        </div>
        <div className="bg-blue-50 px-3 py-2.5">
          <p className="font-medium text-ink">Suggestion</p>
          <p className="mt-1 text-muted">
            Community gardens give city residents a place to grow fresh food, <strong className="text-ink">learn new skills</strong> and
            meet their neighbors.
          </p>
          <p className="mt-1.5 flex items-center justify-end gap-1 font-medium text-green-500">
            <Check className="size-3.5" /> Accept
          </p>
        </div>
      </div>
    </div>
  );
}

/** Selected text with the "ask" chat card under it. */
export function AskMockup() {
  return (
    <div className="relative pb-16 sm:pr-6">
      <WindowFrame className="max-w-[420px] bg-sand">
        <DocSheet />
      </WindowFrame>
      <div className="absolute bottom-0 left-10 w-[290px] overflow-hidden rounded-xl bg-white shadow-depth4 sm:left-16 sm:w-[310px]" aria-hidden>
        <p className="flex items-center gap-1.5 bg-blue-75 px-3 py-1.5 text-[12px] font-medium text-blue-600">
          <Quote className="size-3 fill-current" /> Selected text
        </p>
        <div className="px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[12px] text-placeholder">
            <Sparkle className="size-3.5" /> Ask about this passage...
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            {["Academic tone", "Make it shorter", "Check the grammar"].map((c) => (
              <span key={c} className="rounded-md bg-gray-50 px-1.5 py-0.5 text-[10.5px] text-ink">
                {c}
              </span>
            ))}
            <span className="ml-auto flex size-5 items-center justify-center rounded-full bg-ink text-white">
              <ArrowRight className="size-3" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Step 1: paste box and the scan options list. */
export function PasteStepMockup() {
  return (
    <div className="flex h-[150px] gap-3 overflow-hidden rounded-lg bg-blue-75 p-3" aria-hidden>
      <div className="flex-1 rounded bg-white p-2 text-[10px] text-placeholder shadow-depth1">Paste text</div>
      <div className="flex w-[90px] flex-col gap-1.5 text-[9px] text-ink">
        <p className="font-medium">Checks</p>
        {["AI scan", "Proofread", "AI vocabulary", "Review"].map((o, i) => (
          <span key={o} className={cn("rounded px-1.5 py-1", i === 1 ? "bg-white shadow-depth1" : "bg-white/50 text-muted")}>
            {o}
          </span>
        ))}
        <span className="mt-auto rounded bg-ink py-1 text-center text-white">Check</span>
      </div>
    </div>
  );
}

function MiniSuggestion({ kind, color, before, after, rest }: { kind: string; color: string; before: string; after: string; rest: string }) {
  return (
    <div className="rounded-md bg-white shadow-depth1">
      <div className="flex items-center gap-2 px-2.5 pt-2 text-[10px]">
        <span className="border-b-2 font-medium text-ink" style={{ borderColor: color }}>
          {kind}
        </span>
        <span className="ml-auto flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-ink">
          <Check className="size-2.5" /> Accept
        </span>
        <X className="size-3 text-muted" />
      </div>
      <p className="border-l-2 px-2.5 py-2 text-[10px] leading-4 text-ink" style={{ borderColor: color }}>
        <span className="text-muted line-through">{before}</span> <strong>{after}</strong> {rest}
      </p>
    </div>
  );
}

/** Step 2: two suggestion cards. */
export function AcceptStepMockup() {
  return (
    <div className="flex h-[150px] flex-col gap-2 overflow-hidden rounded-lg bg-sand-dark p-3" aria-hidden>
      <MiniSuggestion kind="Spelling" color="#E06E5C" before="recieve" after="receive" rest="the results by Friday." />
      <MiniSuggestion kind="Clarity" color="#5984EF" before="in order to" after="to" rest="finish the report on time." />
    </div>
  );
}

/** Step 3: a written comment with thumbs. */
export function FeedbackStepMockup() {
  return (
    <div className="flex h-[150px] items-center justify-center overflow-hidden rounded-lg bg-[#EEEAF8] p-3" aria-hidden>
      <div className="w-full rounded-md bg-white shadow-depth1">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[10px] font-medium text-ink">
          Use the active voice
          <ThumbsUp className="ml-auto size-3 text-muted" />
          <ThumbsDown className="size-3 text-muted" />
        </div>
        <p className="border-l-2 border-[#8A74D6] px-3 py-2 text-[10px] leading-4 text-ink">
          &ldquo;The survey was answered by most of the students&rdquo; reads better as &ldquo;Most students answered the survey.&rdquo;
        </p>
      </div>
    </div>
  );
}
