"use client";

import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { DetectorRingIcon, FeedbackPenIcon, PlagiarismDocIcon } from "@/components/scan/icons";
import { cn } from "@/lib/cn";
import { fmtNum } from "@/lib/dashboard/format";
import type { RunProgress } from "@/lib/dashboard/scans";
import { toHumanizer } from "@/lib/dashboard/draft";
import { FEATURE_LABELS, type FeatureKey } from "@/lib/dashboard/types";
import { useDashboard } from "./context";
import { HostedText } from "@/components/publik/publik-provider";

const CARDS: { key: FeatureKey; sub: React.ReactNode; icon: React.ReactNode; title?: string }[] = [
  { key: "ai", sub: "In-depth AI analysis", icon: <DetectorRingIcon className="size-8" /> },
  { key: "plagiarism", sub: "Check for copied content", icon: <PlagiarismDocIcon className="size-8" /> },
  // The dashboard runs one reviewer (DEFAULT_REVIEWER in lib/dashboard/scans.ts): the card names it.
  { key: "feedback", title: "Expert Feedback (college essay)", sub: <HostedText local="Scores from a local AI reviewer" hosted="Scores from an AI reviewer" />, icon: <FeedbackPenIcon className="size-8" /> },
];

export interface PanelProps {
  selected: FeatureKey[];
  onToggle: (k: FeatureKey) => void;
  available: Record<FeatureKey, boolean> | null;
  words: number;
  scanning: boolean;
  progress: Partial<Record<FeatureKey, RunProgress>>;
  error: string | null;
  onScan: () => void;
  batchLabel?: string | null;
}

export function ScanPanel({ selected, onToggle, available, words, scanning, progress, error, onScan, batchLabel }: PanelProps) {
  const { summary, profile } = useDash();
  const n = selected.length;
  const greeting = profile.firstName ? `Welcome back, ${profile.firstName}.` : "Welcome back.";
  return (
    <div className="relative flex h-full min-h-0 w-full flex-col bg-cream">
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="flex flex-col items-center px-6 py-8 text-center">
          <h1 className="text-[24px] font-bold leading-8 text-ink">{greeting}</h1>
          <p className="mt-1 text-[14px] leading-5 text-muted">Add your text, tick the checks you want and press Scan.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 px-6 pb-4" role="group" aria-label="Scan types">
          {CARDS.map((c) => {
            const on = selected.includes(c.key);
            const off = available ? !available[c.key] : false;
            const st = progress[c.key];
            return (
              <button
                key={c.key}
                type="button"
                role="checkbox"
                aria-checked={on}
                data-testid={`scan-option-${c.key}`}
                disabled={scanning}
                onClick={() => onToggle(c.key)}
                className={cn(
                  "relative flex w-full items-center justify-between rounded-[20px] border bg-white px-4 py-3 text-left shadow-depth2 transition-all hover:shadow-depth4 focus-ring",
                  on ? "border-gray-400" : "border-gray-75",
                )}
              >
                <span className="flex min-w-0 items-center gap-4">
                  <span className="shrink-0">{c.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-medium leading-6 text-ink">{c.title ?? FEATURE_LABELS[c.key]}</span>
                    <span className="block truncate text-[12px] leading-4 text-ink/60">
                      {st?.state === "running" ? "Scanning…" : st?.state === "done" ? "Done" : st?.state === "unavailable" ? "Engine package not loaded" : st?.state === "error" ? "Failed" : off ? "Engine package not loaded" : c.sub}
                    </span>
                  </span>
                </span>
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-[6px] border transition-colors",
                    on ? "border-gray-800 bg-gray-800 text-white" : "border-gray-400 bg-white",
                  )}
                >
                  {st?.state === "running" ? <Loader2 className="size-3.5 animate-spin" /> : on && <Check className="size-3.5" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
        <p className="px-6 pb-4 text-center text-[14px] leading-5 text-muted" data-testid="scan-panel-humanizer">
          To rewrite a text, open the{" "}
          <Link href="/humanizer" onClick={toHumanizer} className="rounded-sm font-medium text-ink underline underline-offset-2 hover:opacity-70 focus-ring">
            Humanizer
          </Link>
          .
        </p>
      </div>
      <div className="sticky bottom-0 w-full shrink-0 bg-cream/80 px-6 py-4 shadow-[0_-1px_2px_0_rgba(0,0,0,0.1)] backdrop-blur-[8px]">
        <div className="flex w-full flex-col items-center gap-2">
          {error && (
            <p role="alert" data-testid="scan-error" className="w-full rounded-lg bg-red-50 px-3 py-2 text-[13px] leading-5 text-red-500">
              {error}
            </p>
          )}
          <button
            type="button"
            data-testid="scan-button"
            onClick={onScan}
            disabled={scanning}
            className="mt-1 flex h-[52px] w-full items-center justify-between rounded-[16px] bg-gray-500 px-6 text-[16px] font-medium text-gray-50 shadow-depth3 transition-colors hover:bg-gray-600 focus-ring disabled:cursor-wait disabled:opacity-90"
          >
            {scanning ? (batchLabel ?? "Scanning…") : "Scan"}
            {scanning ? <Loader2 className="size-5 animate-spin" /> : <ArrowRight />}
          </button>
          <div className="flex items-center gap-1 text-[12px] leading-4 text-muted" data-testid="scan-count-line">
            <span className="text-black">
              {n} {n === 1 ? "scan" : "scans"}
            </span>
            ·<span>{fmtNum(words)} words</span>
          </div>
          <p className="text-[12px] leading-4 text-muted" data-testid="words-scanned-month">
            {fmtNum(summary.wordsUsed)} words scanned this month
          </p>
        </div>
      </div>
    </div>
  );
}

function ArrowRight() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M4 12h16m-6-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function useDash() {
  const d = useDashboard();
  return { summary: d.summary, profile: d.summary.profile };
}
