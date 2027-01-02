"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, Wand2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { HUMANIZER_MAX_WORDS, humanizerParts, humanizerWords } from "@/lib/scan/humanizer-parts";
import { engineStep, hasRun, humanize, mockEnabled, mockStep, reopenRun, sameText, startRun, useHumanizerRun, type HumanizerRun } from "@/lib/scan/humanizer-run";
import { useDetails } from "@/lib/scan/humanizer-view";
import { scanBack, useScan } from "@/lib/scan/store";
import type { DocClass } from "@/lib/scan/types";
import { CostLine, useCostLine } from "./cost-line";
import { HumanizePanel, REPLACE_LINE } from "./humanize-panel";
import { beforeLosingWords } from "./typed-words";

export interface HumanizeTarget {
  text: string;
  scanId?: string;
  originalScan?: { ai_probability: number; class: DocClass };
  /** The person edited the text after the scan: `text` is not the text on the screen. */
  edited?: boolean;
  /** Scans the edited text and starts its rewrite (/scan). Where it is missing, the person presses Re-scan first. */
  onHumanizeEdited?: () => void;
  /** The document beside the button shows the rewrite (ResultTabContext.showsRewrite). */
  textBeside?: boolean;
}

/**
 * Start the live humanizer run of a scanned text. The button below the AI rating and the dock over the document
 * both call it, so both control the same run (one run at a time, lib/scan/humanizer-run.ts). An edited text is scanned
 * first: nobody pays for a rewrite of the old text.
 */
export function startHumanize(target: HumanizeTarget) {
  if (target.edited) return target.onHumanizeEdited?.();
  startRun(runOptions(target));
}

/**
 * "Humanize" was pressed on the scanner card and the scan is ready (/scan): the rewrite starts without a second press.
 * A long text waits for the button, which says first in how many parts it runs.
 */
export function humanizeScan(target: HumanizeTarget) {
  if (humanizerParts(target.text) === 1) humanize(runOptions(target));
}

function runOptions({ text, scanId, originalScan }: HumanizeTarget) {
  return { original: text, scanId, originalScan, stepFn: mockEnabled() ? mockStep : engineStep };
}

/** Said before a run of a long text starts. */
function partsLine(parts: number): string {
  return `This long text runs in ${parts} parts, so it uses more publik credit.`;
}

/**
 * Glow + pulse that draws the eye: 3 gold pulses (2 s each), then a static gold glow. The pulse also stops after
 * the first hover. With reduced motion only the static glow shows.
 */
function usePulse() {
  const [calm, setCalm] = useState(false);
  return {
    className: cn("hz-glow", !calm && "animate-hz-pulse motion-reduce:animate-none"),
    onMouseEnter: () => setCalm(true),
  };
}

/**
 * "Humanize this text": shown right below the AI rating. It glows when the result is AI or mixed.
 * The button starts a live humanizer run (lib/scan/humanizer-run.ts): one engine step
 * per request (POST humanizer/step), each new version shows in the document pane. While the run exists, the live
 * panel replaces the button. At the end, "Scan this version" gives the selected version a normal scan at /scan.
 * `scanId` links that new scan to the one it came from, and "Back to the versions" goes there. After Close, the
 * versions of this text stay one press away.
 */
export function HumanizeButton(props: HumanizeTarget) {
  const run = useHumanizerRun();
  const scan = useScan();
  const pulse = usePulse();
  const parts = useMemo(() => humanizerParts(props.text), [props.text]);
  const mine = run && sameText(run.original, props.text) ? run : null;
  const cost = useCostLine(props.text, !mine || !!mine.closed || mine.status === "done" || mine.status === "stopped");
  // This text came from "Scan this version": its versions are at the scan before it.
  const back = scan?.id === props.scanId && !!scan?.back && hasRun(scan.back.text);
  const goBack = (label: string, className?: string) => (
    <Button data-testid="humanize-back" variant="white" size="lg" className={className} onClick={() => beforeLosingWords(scanBack)}>
      {label}
    </Button>
  );
  if (mine) {
    return (
      <div className="min-w-0">
        {mine.closed ? (
          <KeptVersions run={mine} target={props} cost={cost} />
        ) : (
          // The open panel works on the scanned text, also when the text was edited before.
          <HumanizePanel run={mine} cost={cost} onNew={() => startHumanize({ ...props, edited: false })} textBeside={props.textBeside} />
        )}
        {back && mine.status !== "running" ? goBack("Back to the earlier versions", "mt-3") : null}
      </div>
    );
  }

  if (parts === null) {
    const words = humanizerWords(props.text);
    return (
      <p className="rounded-xl bg-ai-75 px-4 py-3 text-[14px] leading-5 text-ink" data-testid="humanize-too-long">
        <span className="font-semibold">This text is too long to humanize.</span> The humanizer takes up to{" "}
        {HUMANIZER_MAX_WORDS.toLocaleString("en-US")} words at a time, and this text has {words.toLocaleString("en-US")} with no place
        to cut it. Scan one part of it, then humanize that part.
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="humanize-button"
          disabled={needsRescan(props)}
          onClick={() => startHumanize(props)}
          onMouseEnter={pulse.onMouseEnter}
          className={cn(
            "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-ink px-5 text-[15px] font-medium text-gray-50 transition-colors hover:bg-gray-600 focus-ring disabled:pointer-events-none disabled:opacity-40",
            props.originalScan?.class !== "human" && !needsRescan(props) && pulse.className,
          )}
        >
          <Wand2 className="size-4 text-ai-400" strokeWidth={1.75} aria-hidden />
          Humanize this text
        </button>
        {back ? goBack("Back to the versions") : null}
      </div>
      {needsRescan(props) ? <RescanFirst /> : null}
      {parts > 1 ? (
        <p className="mt-2 text-[13px] leading-5 text-muted" data-testid="humanize-parts-note">
          {partsLine(parts)}
        </p>
      ) : null}
      <CostLine>{cost}</CostLine>
    </div>
  );
}

const needsRescan = (t: HumanizeTarget) => !!t.edited && !t.onHumanizeEdited;

function RescanFirst() {
  return <p className="mt-2 text-[13px] leading-5 text-muted">You changed the text. Press Re-scan first.</p>;
}

/** After Close: the versions that exist, or a new rewrite. */
function KeptVersions({ run, target, cost }: { run: HumanizerRun; target: HumanizeTarget; cost: string | null }) {
  const rewrites = run.versions.length - 1;
  const details = useDetails();
  const kept = details ? `${rewrites} version${rewrites === 1 ? " is" : "s are"} kept in this tab. ${REPLACE_LINE}` : "The new text is kept in this tab. A new rewrite replaces it.";
  return (
    <section data-testid="humanize-kept" aria-label="Humanizer" className="rounded-xl border border-line bg-white px-4 py-4">
      <p className="text-[14px] font-semibold leading-5 text-ink">You already humanized this text</p>
      <p className="mt-0.5 text-[12px] leading-4 text-muted">
        {rewrites ? kept : "GPTHero found no better rewrite."} {cost}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button data-testid="humanize-show-kept" variant="dark" size="md" onClick={reopenRun}>
          {details ? "Show the versions" : "Show the new text"}
        </Button>
        <Button data-testid="humanize-new" variant="white" size="md" className="disabled:opacity-40" disabled={needsRescan(target)} onClick={() => startHumanize(target)}>
          Start a new rewrite
        </Button>
      </div>
      {needsRescan(target) ? <RescanFirst /> : null}
    </section>
  );
}

const DOCK_LINE: Record<"ai" | "mixed", string> = {
  ai: "We found AI writing in this text. Rewrite it to read like you.",
  mixed: "Parts of this text read as AI. Rewrite them to read like you.",
};

/**
 * The humanize dock at the top of the document pane (result-view.tsx). It slides down and takes its own space
 * (the text moves down). The chevron collapses it to a slim tab. Pressing it starts the same run as the button.
 */
export function HumanizeDock({ cls, onStart, ...target }: HumanizeTarget & { cls: "ai" | "mixed"; onStart?: () => void }) {
  const [collapsed, setCollapsed] = useState(false);
  // The wrapper clips while it slides open; after that the glow may spill over the padding.
  const [opened, setOpened] = useState(false);
  const pulse = usePulse();
  const parts = useMemo(() => humanizerParts(target.text), [target.text]);
  const cost = useCostLine(target.text);
  const start = () => {
    startHumanize(target);
    onStart?.();
  };
  // Too long for the humanizer: the panel says so below the AI rating (HumanizeButton).
  if (parts === null) return null;

  return (
    <div
      className="no-print grid shrink-0 animate-dock-open"
      data-testid="humanize-dock"
      data-collapsed={collapsed || undefined}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setOpened(true);
      }}
    >
      <div className={cn("min-h-0", !opened && "overflow-hidden")}>
        <div className="mx-auto w-full max-w-[720px] px-6 pb-1 pt-4 sm:px-8 sm:pt-5">
          {collapsed ? (
            <div className="inline-flex animate-dock-in items-center gap-1 rounded-full bg-ai-75 p-1 pl-1 hz-glow">
              <button
                type="button"
                data-testid="humanize-dock-start"
                onClick={start}
                className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[14px] font-semibold text-ink hover:bg-ai-100 focus-ring"
              >
                <Wand2 className="size-4 text-ai-700" strokeWidth={1.75} aria-hidden />
                Humanize this text
              </button>
              <button
                type="button"
                aria-label="Show the humanize dock"
                aria-expanded={false}
                onClick={() => setCollapsed(false)}
                className="flex size-8 items-center justify-center rounded-full text-ai-700 hover:bg-ai-100 focus-ring"
              >
                <ChevronDown className="size-4" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="animate-dock-in pb-2">
              <div
                onMouseEnter={pulse.onMouseEnter}
                style={{ ["--hz-scale" as string]: "1.012" }}
                className={cn("flex items-center gap-2 rounded-2xl bg-[linear-gradient(100deg,var(--color-ai-100),#fff_75%)] p-2 sm:gap-3 sm:p-3", pulse.className)}
              >
                <button
                  type="button"
                  data-testid="humanize-dock-start"
                  onClick={start}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-left focus-ring sm:gap-4"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink text-ai-400 sm:size-14">
                    <Wand2 className="size-5 sm:size-6" strokeWidth={1.75} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[18px] font-semibold leading-6 text-ink sm:text-[22px] sm:leading-7">Humanize this text</span>
                    <span className="mt-0.5 block text-[13px] leading-5 text-ink/70 sm:text-[14px]">{DOCK_LINE[cls]}</span>
                    {parts > 1 ? <span className="block text-[13px] leading-5 text-ink/70 sm:text-[14px]">{partsLine(parts)}</span> : null}
                    {cost ? <span className="mt-1 block text-[13px] leading-5 text-ink/70">{cost}</span> : null}
                  </span>
                  <span className="hidden h-10 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[14px] font-medium text-gray-50 transition-colors group-hover:bg-gray-600 md:inline-flex">
                    Start <ArrowRight className="size-4" aria-hidden />
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Hide the humanize dock"
                  aria-expanded
                  onClick={() => setCollapsed(true)}
                  className="flex size-9 shrink-0 items-center justify-center self-start rounded-full text-ink/60 hover:bg-black/5 hover:text-ink focus-ring"
                >
                  <ChevronUp className="size-5" aria-hidden />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
