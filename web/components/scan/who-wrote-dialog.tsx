"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { AFTER_OPTIONS, NOT_SURE, type SourceValue } from "@/lib/scan/labels";

const DOT: Record<string, string> = { ai: "bg-ai-500", mixed: "bg-mixed-500", self: "bg-human-500" };

/** ms since `t` (answer timer; called from click handlers only) */
function since(t: number): number {
  return Date.now() - t;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])';

/**
 * The required dialog on /scan after the result (app/scan/page.tsx opens it 2.5 s after the result shows, so the
 * person sees that the result does not depend on the answer).
 * Step "who": "Who wrote this text?" (Entirely AI / Partly AI / Entirely human, or "Not sure").
 * Step "share": "Share this result to improve GPTHero?" (Yes / No).
 * No close button, no click outside, no Escape: only an answer moves on. Focus stays in the dialog.
 * On large screens the dialog sits over the document pane, so the result panel on the right stays in view.
 */
export function WhoWroteDialog({
  step,
  onAnswer,
  onShare,
}: {
  step: "who" | "share";
  onAnswer: (value: SourceValue, answerMs: number) => void;
  onShare: (yes: boolean) => void;
}) {
  const titleId = useId();
  const lineId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const shownAt = useRef(0);

  // Escape does nothing; Tab and Shift+Tab stay in the dialog. Page scroll is locked while it shows.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const f = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      const inside = panel.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === head.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) head.current?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, []);

  // Each step starts with focus on its title (no choice is pre-selected) and starts the answer timer.
  useEffect(() => {
    shownAt.current = Date.now();
    head.current?.focus();
  }, [step]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 lg:pr-[calc(480px+1rem)] 2xl:pr-[calc(520px+1rem)]" data-testid="who-wrote-dialog">
      <div className="absolute inset-0 bg-black/20 animate-overlay-in" aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={lineId}
        className="relative w-full max-w-[520px] rounded-2xl bg-white px-5 py-6 shadow-depth4 animate-modal-in sm:px-8 sm:py-8"
      >
        {step === "who" ? (
          <div key="who" data-step="who">
            <p className="text-eyebrow uppercase text-muted">One quick question</p>
            <h2 id={titleId} ref={head} tabIndex={-1} className="mt-1 rounded-sm text-[22px] font-semibold leading-8 text-ink outline-none">
              Who wrote this text?
            </h2>
            <p id={lineId} className="mt-1 text-[14px] leading-5 text-muted">
              Your answer does not change the result. It helps GPTHero get more accurate.
            </p>
            <div className="mt-5 grid gap-2 sm:grid-cols-3 sm:gap-3">
              {AFTER_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  data-answer={o.value}
                  onClick={() => onAnswer(o.value, since(shownAt.current))}
                  className="flex h-14 items-center gap-3 rounded-xl bg-white px-4 text-left text-[16px] font-semibold leading-5 text-ink ring-1 ring-inset ring-gray-200 transition-colors hover:bg-sand hover:ring-ink focus-ring sm:h-[88px] sm:flex-col sm:items-start sm:justify-center sm:gap-2"
                >
                  <span className={cn("size-3 shrink-0 rounded-full", DOT[o.value])} aria-hidden />
                  {o.label}
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                data-answer="not_sure"
                onClick={() => onAnswer(NOT_SURE, since(shownAt.current))}
                className="inline-flex h-9 items-center rounded-md px-3 text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline focus-ring"
              >
                Not sure
              </button>
            </div>
          </div>
        ) : (
          <div key="share" data-step="share" className="animate-fade-in">
            <h2 id={titleId} ref={head} tabIndex={-1} className="rounded-sm text-[22px] font-semibold leading-8 text-ink outline-none">
              Share this result to improve GPTHero?
            </h2>
            <p id={lineId} className="mt-2 text-[14px] leading-6 text-muted">
              We add this text, your answer and our result to GPTHero&apos;s public dataset, so the detector gets more accurate. Do not share a text
              with personal information.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                data-share="yes"
                onClick={() => onShare(true)}
                className="inline-flex h-12 items-center justify-center rounded-full bg-ink px-4 text-[15px] font-medium text-gray-50 transition-colors hover:bg-gray-600 focus-ring"
              >
                Yes, share it
              </button>
              <button
                type="button"
                data-share="no"
                onClick={() => onShare(false)}
                className="inline-flex h-12 items-center justify-center rounded-full bg-white px-4 text-[15px] font-medium text-ink ring-1 ring-inset ring-gray-200 transition-colors hover:bg-gray-50 focus-ring"
              >
                No
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
