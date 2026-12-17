"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  AI_TOOLS,
  EDIT_OPTIONS,
  SOURCE_LABEL,
  SOURCE_OPTIONS,
  noteAnswered,
  noteConsentCardShown,
  noteSkip,
  shouldShowConsentCard,
  skipsBefore,
  type ConsentState,
  type EditLevel,
  type SourceAnswer,
  type SourceValue,
} from "@/lib/scan/labels";
import { RadioChips, type RadioChipsHandle } from "./radio-chips";

/**
 * F1 + F2 of the design notes section 4.2: the optional row "who wrote this text?" on the scanner
 * card, before the verdict. It never blocks Scan and stays usable while the scan runs.
 * Steps: ask -> (tool -> edit, only after "ai" or "mixed") -> consent card (once; rendered by the
 * scanner card in place of the row) -> "Saved." + Undo for 8 seconds -> "You said: ..." + Change.
 */
export type RowStep = "ask" | "tool" | "edit" | "consent" | "saved" | "done";

export interface RowState {
  step: RowStep;
  value: SourceValue | null;
  aiTool: string | null;
  editLevel: EditLevel | null;
  answerMs: number | null;
  /** ms epoch of the first render of the row for this text; null = the row did not show */
  shownAt: number | null;
  skipsBefore: number;
  /** Skip was clicked for this text: the row hides */
  skipped: boolean;
  /** this Skip started the 7-day pause */
  paused: boolean;
  consentShown: boolean;
}

export const EMPTY_ROW: RowState = {
  step: "ask",
  value: null,
  aiTool: null,
  editLevel: null,
  answerMs: null,
  shownAt: null,
  skipsBefore: 0,
  skipped: false,
  paused: false,
  consentShown: false,
};

/** What the scan record stores for the row; null when the row did not show for this text. */
export function rowAnswer(r: RowState): SourceAnswer | null {
  if (r.shownAt === null) return null;
  const followUps = r.value === "ai" || r.value === "mixed";
  return {
    value: r.value,
    ai_tool: followUps ? r.aiTool : null,
    edit_level: followUps ? r.editLevel : null,
    answer_ms: r.value ? r.answerMs : null,
    verdict_visible: 0,
    ask_mode: "row",
    p_ask: 1,
    wording_version: "row-v1",
    order_variant: "fixed",
    skips_before: r.skipsBefore,
    skipped: r.skipped,
    paused: r.paused,
    consent_shown: r.consentShown,
  };
}

/** After the last question: the consent card once (labeled answers only), else "Saved.". */
function afterAnswer(r: RowState, consent: ConsentState): RowState {
  if (r.value && r.value !== "not_mine" && !r.consentShown && shouldShowConsentCard(consent)) {
    noteConsentCardShown();
    return { ...r, step: "consent", consentShown: true };
  }
  return { ...r, step: "saved" };
}

const QUESTIONS: Record<"ask" | "tool" | "edit", string> = {
  ask: "Optional: who wrote this text?",
  tool: "Which AI tool?",
  edit: "Did you change the AI text after?",
};

export function SourceRow({
  state,
  onChange,
  consent,
  onNeverAsk,
  onSkip,
}: {
  state: RowState;
  onChange: (next: RowState) => void;
  consent: ConsentState;
  onNeverAsk: () => void;
  onSkip?: (paused: boolean) => void;
}) {
  const qid = useId();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const groupRef = useRef<RadioChipsHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  /** set by a pick, Undo or Change: move focus into the next step after it renders */
  const focusNext = useRef(false);

  // The first render of the row for this text starts the answer timer.
  useEffect(() => {
    if (state.shownAt === null) onChange({ ...state, shownAt: Date.now(), skipsBefore: skipsBefore() });
  }, [state, onChange]);

  // "Saved." + Undo for 8 seconds, then "You said: ..." + Change.
  useEffect(() => {
    if (state.step !== "saved") return;
    const t = setTimeout(() => onChange({ ...state, step: "done" }), 8000);
    return () => clearTimeout(t);
  }, [state, onChange]);

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    if (state.step === "ask" || state.step === "tool" || state.step === "edit") groupRef.current?.focus();
    else boxRef.current?.focus();
  }, [state.step]);

  const go = (next: RowState) => {
    focusNext.current = true;
    onChange(next);
  };

  const pick = (v: SourceValue) => {
    noteAnswered();
    const same = v === state.value;
    const next: RowState = {
      ...state,
      value: v,
      answerMs: state.shownAt ? Date.now() - state.shownAt : null,
      aiTool: same ? state.aiTool : null,
      editLevel: same ? state.editLevel : null,
      skipped: false,
    };
    go(v === "ai" || v === "mixed" ? { ...next, step: "tool" } : afterAnswer(next, consent));
  };

  if (state.step === "consent") return null;

  if (state.step === "saved" || state.step === "done") {
    const saved = state.step === "saved";
    return (
      <div ref={boxRef} tabIndex={-1} data-source-row className="flex flex-wrap items-center gap-x-2 px-6 pb-3 text-[13px] leading-5 text-ink outline-none sm:px-8">
        <p role="status">{saved ? "Saved." : state.value ? `You said: ${SOURCE_LABEL[state.value]}` : ""}</p>
        <button
          type="button"
          onClick={() =>
            go(saved ? { ...state, step: "ask", value: null, aiTool: null, editLevel: null, answerMs: null } : { ...state, step: "ask" })
          }
          className="inline-flex h-8 items-center rounded-md px-1 text-[13px] font-medium text-ink underline underline-offset-2 hover:opacity-80 focus-ring"
        >
          {saved ? "Undo" : "Change"}
        </button>
      </div>
    );
  }

  const step = state.step;
  const help =
    consent.scope === "train"
      ? "Your answer and this text go to GPTHero's training store on this computer. It does not change the result."
      : "Your answer stays on this computer. It does not change the result.";

  return (
    <div ref={boxRef} tabIndex={-1} data-source-row className="px-6 pb-3 outline-none sm:px-8">
      <p aria-live="polite" className="sr-only">
        {step === "tool" ? "Which AI tool? Optional." : step === "edit" ? "Did you change the AI text after? Optional." : ""}
      </p>
      {step === "ask" ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 text-left text-[14px] leading-5 text-ink ring-1 ring-inset ring-gray-75 focus-ring sm:hidden"
        >
          {QUESTIONS.ask}
          <ChevronDown className={cn("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      ) : null}
      <div id={bodyId} className={cn(step === "ask" && !open && "max-sm:hidden", step === "ask" && "max-sm:mt-2")}>
        <p id={qid} className={cn("text-[14px] leading-5 text-ink", step === "ask" && "max-sm:hidden")}>
          {QUESTIONS[step]}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
          {step === "ask" ? (
            <RadioChips
              ref={groupRef}
              items={SOURCE_OPTIONS}
              value={state.value}
              onPick={pick}
              labelledBy={qid}
              stretch
              className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2"
            />
          ) : step === "tool" ? (
            <RadioChips
              ref={groupRef}
              items={AI_TOOLS}
              value={state.aiTool}
              onPick={(t) => go({ ...state, aiTool: t, step: "edit" })}
              labelledBy={qid}
              stretch
              className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2"
            />
          ) : (
            <RadioChips
              ref={groupRef}
              items={EDIT_OPTIONS}
              value={state.editLevel}
              onPick={(e) => go(afterAnswer({ ...state, editLevel: e }, consent))}
              labelledBy={qid}
              stretch
              className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2"
            />
          )}
          <button
            type="button"
            onClick={() => {
              if (step === "tool") return go({ ...state, step: "edit" });
              if (step === "edit") return go(afterAnswer(state, consent));
              const s = noteSkip();
              onChange({ ...state, step: "ask", value: null, aiTool: null, editLevel: null, answerMs: null, skipped: true, paused: s.paused, skipsBefore: s.skipsBefore });
              onSkip?.(s.paused);
            }}
            className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-muted hover:text-ink hover:underline focus-ring max-sm:h-11 max-sm:self-start"
          >
            Skip
          </button>
        </div>
        {step === "ask" ? (
          <p className="mt-2 text-[12px] leading-4 text-muted">
            {help}{" "}
            <button type="button" onClick={onNeverAsk} className="rounded-sm text-ink underline underline-offset-2 hover:opacity-80 focus-ring">
              Never ask me
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
}
