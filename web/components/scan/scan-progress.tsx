"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Progress bar at the top of the document while a scan runs.
 *
 * The detector answers in one request and sends no progress, so the bar is an ESTIMATE from the word count,
 * fitted to measured hosted scan times (about 4-5 s for 160 words, 11 s for 500 words, at most about 20 s):
 * it moves quickly at first, reaches about 85% at the expected time, then creeps toward 95% if the scan takes
 * longer. When the answer arrives it fills to 100% and fades out.
 */
export function expectedSeconds(words: number): number {
  return Math.min(20, 3 + 0.016 * Math.max(0, words));
}

/** Estimated share done (0-0.95) after `t` seconds of a scan expected to take `expected` seconds. */
export function estimatedProgress(t: number, expected: number): number {
  if (t <= 0) return 0;
  const k = 1.9 / expected; // 1 - e^-1.9 = 0.85 at t = expected
  const main = 0.9 * (1 - Math.exp(-k * t));
  const late = t > expected ? 0.05 * (1 - Math.exp(-(t - expected) / (2 * expected))) : 0;
  return Math.min(0.95, main + late);
}

interface View {
  share: number;
  done: boolean;
  fading: boolean;
}

export function ScanProgress({ running, words, className }: { running: boolean; words: number; className?: string }) {
  const [view, setView] = useState<View | null>(null);
  const run = useRef<{ start: number; end: number | null } | null>(null);

  useEffect(() => {
    if (running) run.current = { start: Date.now(), end: null };
    else if (run.current && run.current.end === null) run.current = { ...run.current, end: Date.now() };
    else return;
    const expected = expectedSeconds(words);
    let raf = 0;
    const tick = () => {
      const r = run.current;
      if (!r) return;
      const t = Date.now();
      if (r.end !== null && t - r.end >= FADE_MS) {
        setView(null);
        return;
      }
      setView({
        share: r.end !== null ? 1 : estimatedProgress((t - r.start) / 1000, expected),
        done: r.end !== null,
        fading: r.end !== null && t - r.end > 250,
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, words]);

  if (!view) return null;
  const pct = Math.round(view.share * 100);
  return (
    <div
      className={cn("no-print sticky top-0 z-10 bg-white/95 backdrop-blur-sm transition-opacity duration-500", view.fading && "opacity-0", className)}
      data-testid="scan-progress"
    >
      <div className="mx-auto w-full max-w-[720px] px-6 pb-3 pt-4 sm:px-8">
        <div className="mb-2 flex items-center justify-between text-[13px]">
          <span className="text-muted">{view.done ? "Detection done" : `Detecting AI in ${words.toLocaleString("en-US")} words`}</span>
          <span className="font-medium tabular-nums text-ink">{pct}%</span>
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-gray-75"
          role="progressbar"
          aria-label="AI detection progress (estimate)"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="h-full rounded-full bg-ai-500" style={{ width: `${view.share * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

const FADE_MS = 800;
