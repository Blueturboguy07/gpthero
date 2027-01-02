"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, ChevronDown, Copy, Pause, Play, Redo2, RotateCcw, Square, Undo2, Wand2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useCopyText } from "./copy-text";
import { beforeLosingWords } from "./typed-words";
import { useHosted } from "@/components/publik/publik-provider";
import { pct } from "@/lib/scan/analysis";
import { getScan, startScan } from "@/lib/scan/store";
import {
  MAX_ROUNDS,
  QUIET_CODES,
  closeRun,
  pauseRun,
  playRun,
  redo,
  revertRun,
  sameText,
  selectVersion,
  stopHere,
  stopNow,
  stopRun,
  undo,
  type HumanizerRun,
  type StepLog,
  type StepName,
  type Version,
} from "@/lib/scan/humanizer-run";
import { showDetails, useDetails } from "@/lib/scan/humanizer-view";

export const REPLACE_LINE = "A new rewrite replaces these versions.";

type StageState = "done" | "active" | "waiting" | "error" | "pending" | "skipped";

interface Stage {
  key: string;
  label: string;
  state: StageState;
  detail?: ReactNode;
}

const NOW_LINE: Record<StepName, (run: HumanizerRun) => string> = {
  styles: () => "Writing 3 style rewrites and keeping the one that reads most human.",
  sweep: (r) => `Sweep ${r.sweep}: rewriting each sentence 4 ways and keeping the rewrites that lower the AI score.`,
  review: (r) => `${r.last ? "Last step for the best version: " : ""}Claude is checking each point of your original, and fixing only what it finds.`,
  scan: () => "Running a full AI check on this version.",
};

const STEP_NAME: Record<StepName, string> = {
  styles: "the style rewrite",
  sweep: "the sentence sweep",
  review: "the Claude review",
  scan: "the AI check",
};

/** The step in the simple view. */
const WORK_LINE: Record<StepName, string> = {
  styles: "Rewriting your text",
  sweep: "Rewriting your text",
  review: "Checking that the meaning stays the same",
  scan: "Checking if the new text reads as human",
};

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The stages of the shown round, with their state and a short result. After a repair by Claude the AI check runs again. */
function stagesOf(run: HumanizerRun): Stage[] {
  const r = run.round;
  const inRound = run.log.filter((l) => l.part === run.part && l.round === r);
  const find = (step: StepName) => inRound.filter((l) => l.step === step);
  const live = run.status === "running";
  const ended = run.status === "done" || run.status === "stopped";
  const stateFor = (step: StepName, done: boolean): StageState => {
    if (run.step === step && !done) {
      if (ended) return "pending";
      if (run.status === "error") return "error";
      return live ? "active" : "waiting";
    }
    return done ? "done" : "pending";
  };

  const styles = find("styles")[0];
  const sweeps = find("sweep");
  const sweepDone = sweeps.length > 0 && run.step !== "sweep";
  const lastSweep: StepLog | undefined = sweeps[sweeps.length - 1];

  const sweepState = run.step === "sweep" ? stateFor("sweep", false) : sweepDone ? "done" : "pending";
  const sweepLabel =
    run.step === "sweep" && !ended ? `Sentence sweep ${run.sweep}` : sweeps.length > 1 ? `Sentence sweeps (${sweeps.length})` : "Sentence sweep";

  const scanLabel = (i: number) => (inRound.slice(0, i).some((l) => l.step === "scan") ? "AI check again" : CHECK_LABEL.scan);
  const checks: Stage[] = inRound.flatMap((l, i) =>
    l.step === "scan"
      ? { key: `check-${i}`, label: scanLabel(i), state: "done" as const, detail: <ScanDetail scan={l} /> }
      : l.step === "review"
        ? { key: `check-${i}`, label: CHECK_LABEL.review, state: "done" as const, detail: <MeaningDetail review={l} /> }
        : [],
  );
  const step = run.step;
  if ((step === "scan" || step === "review") && !ended && !run.asking) {
    checks.push({ key: "check-now", label: step === "scan" ? scanLabel(inRound.length) : CHECK_LABEL.review, state: stateFor(step, false) });
  }
  if (!checks.some((c) => c.label === CHECK_LABEL.scan)) checks.push({ key: "scan", label: CHECK_LABEL.scan, state: "pending" });
  if (!checks.some((c) => c.label === CHECK_LABEL.review)) {
    // An ended part without a review: no word changed, an earlier round has it, or "Stop now" was pressed.
    const end = run.results[run.part];
    checks.push({ key: "review", label: CHECK_LABEL.review, state: "pending", detail: !ended ? "When the text passes the AI check" : end ? (end.meaning ? "Not needed" : "Not done") : null });
  }

  return [
    {
      key: "styles",
      label: "Rewrite styles",
      state: r === 1 ? stateFor("styles", !!styles) : "skipped",
      detail:
        r !== 1 ? "Round 1 only" : styles ? (styles.changed ? quick("New style kept", styles.ai_probability) : "Original style kept") : null,
    },
    {
      key: "sweep",
      label: sweepLabel,
      state: sweepState,
      detail: lastSweep
        ? (run.step === "sweep" && !ended ? `Sweep ${lastSweep.sweep}: ` : "") +
          (lastSweep.changed
          ? quick(plural(lastSweep.swaps ?? 0, "sentence") + " rewritten", lastSweep.ai_probability)
          : "No better sentences")
        : null,
    },
    ...checks,
  ];
}

const CHECK_LABEL = { scan: "AI check", review: "Claude review" };

function ScanDetail({ scan }: { scan: StepLog }) {
  return (
    <span className={cn("font-medium", scan.class === "human" ? "text-human-700" : scan.class === "mixed" ? "text-mixed-500" : "text-ai-700")}>
      AI {pct(scan.ai_probability ?? 0)}%{scan.class === "human" ? " · human" : scan.class === "mixed" ? " · mixed" : ""}
    </span>
  );
}

/** Said for each version, because a person can copy it: did Claude compare its meaning with the original? */
export function meaningLine({ meaning, part }: Pick<Version, "meaning" | "part">): string {
  const what = part === undefined ? "Meaning" : `Meaning of part ${part + 1}`;
  return meaning === "kept" ? `${what} checked by Claude` : meaning === "problem" ? `${what}: Claude found a problem` : `${what} not checked`;
}

/** The meaning check: points kept, what the repair fixed, and what is still wrong (red). */
function MeaningDetail({ review }: { review: StepLog }) {
  const total = review.points_total;
  const kept = total ? `${review.points_kept ?? total} of ${total} points kept` : null;
  const fixed = review.fixed?.length ? `fixed ${plural(review.fixed.length, "problem")}` : null;
  if (review.lost?.length) {
    return (
      <span className="text-red-500" data-meaning-lost>
        {[kept, fixed].filter(Boolean).join(" · ")}
        {kept || fixed ? ". " : ""}Still wrong: {review.lost.join("; ")}
      </span>
    );
  }
  if (!total && !fixed) return <>{review.changed ? "Small repairs made" : "No changes needed"}</>;
  return <span title={review.fixed?.join("\n")}>{[kept ?? "Meaning kept", fixed ?? "no changes needed"].join(" · ")}</span>;
}

function quick(text: string, p?: number) {
  return typeof p === "number" ? `${text} · AI ~${pct(p)}%` : text;
}

/**
 * The live humanizer panel. It starts simple: "Working", then the finished text (SimpleView). "Show details" shows it
 * below the AI rating with the round track, the step track, what happens now, the controls (Pause / Play, Stop, Undo,
 * Redo, Revert) and the version list, and at the end the result and "Scan this version".
 * `textBeside`: from 1024px the document beside the panel shows the finished text.
 */
export function HumanizePanel({ run, cost, onNew, textBeside }: { run: HumanizerRun; cost: string | null; onNew: () => void; textBeside?: boolean }) {
  const router = useRouter();
  const details = useDetails();
  const ref = useRef<HTMLElement>(null);
  // The simple view takes the AI rating above it away. On a phone, the panel could then stand above the screen.
  useEffect(() => {
    if (!details) ref.current?.scrollIntoView({ block: "nearest" });
  }, [details, run.id]);
  const ended = run.status === "done" || run.status === "stopped";
  const selected = run.versions[run.cursor];
  const copy = useCopyText();
  const stages = stagesOf(run);
  const steps = (
    <ol className="flex flex-col gap-0.5 rounded-lg bg-sand/60 p-1.5" aria-label={`Steps of round ${run.round}`}>
      {stages.map((s) => (
        <StageRow key={s.key} stage={s} startedAt={s.state === "active" ? run.stepStartedAt : null} />
      ))}
    </ol>
  );

  const scanSelected = () => {
    const text = selected.text;
    const title = text.trim().split(/\s+/).slice(0, 6).join(" ");
    const scan = getScan();
    const back = scan?.result && sameText(scan.text, run.original) ? scan : undefined;
    void startScan({ text, kind: "humanizer", title, parentId: run.scanId, back });
    router.push("/scan");
  };

  const working = run.status === "running";
  const statusWord =
    working
      ? run.pausing
        ? "Pausing"
        : details
          ? "Humanizing"
          : run.waiting
            ? "Waiting"
            : "Working"
      : run.status === "paused"
        ? run.asking && !details
          ? "Waiting for you"
          : "Paused"
        : run.status === "error"
          ? details
            ? "Stopped by an error"
            : "Not finished"
          : run.status === "done"
            ? "Finished"
            : "Stopped";

  return (
    <section ref={ref} data-testid="humanize-panel" aria-label="Humanizer" className="min-w-0 overflow-hidden rounded-xl border border-line bg-white">
      <div className="flex flex-wrap items-center gap-x-2 border-b border-line bg-sand py-1.5 pl-4 pr-2">
        {working && !details ? <Spinner className="size-4 shrink-0 text-ai-500" /> : <Wand2 className="size-4 shrink-0 text-ink" strokeWidth={1.75} aria-hidden />}
        <span className="flex-1 whitespace-nowrap text-[14px] font-semibold text-ink" data-testid="humanize-status">
          {statusWord}
        </span>
        {details ? (
          <span className="shrink-0 text-[13px] font-medium text-ink">
            {run.parts.length > 1 ? (
              <span data-testid="humanize-part">
                Part {run.part + 1} of {run.parts.length} ·{" "}
              </span>
            ) : null}
            <span data-testid="humanize-round">
              Round {run.round} of {MAX_ROUNDS}
            </span>
          </span>
        ) : working && run.workingSince ? (
          <Elapsed since={run.workingSince} minutes />
        ) : null}
        <button
          type="button"
          data-testid="humanize-details"
          aria-expanded={details}
          onClick={() => showDetails(!details)}
          className="ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-ink hover:bg-black/5 focus-ring"
        >
          {details ? "Hide details" : "Show details"}
          <ChevronDown className={cn("size-4 transition-transform", details && "rotate-180")} strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      {details ? (
        <div className="flex flex-col gap-4 px-4 py-4">
          <RoundTrack run={run} />

          {ended ? (
            <>
              <EndResult run={run} />
              <div className="-mt-1 flex flex-wrap items-center gap-2">
                <Button data-testid="humanize-scan-version" variant="dark" size="md" onClick={() => beforeLosingWords(scanSelected)} disabled={run.cursor === 0} arrow>
                  Scan this version
                </Button>
                <Button data-testid="humanize-copy" variant="white" size="md" onClick={() => void copy(selected.text)} icon={<Copy className="size-4" strokeWidth={1.75} aria-hidden />}>
                  Copy this text
                </Button>
                <Button variant="ghost" size="md" onClick={closeRun} icon={<X className="size-4" strokeWidth={1.75} aria-hidden />}>
                  Close
                </Button>
                <Button data-testid="humanize-new" variant="white" size="md" onClick={onNew}>
                  Start a new rewrite
                </Button>
                {run.cursor === 0 || run.versions.length > 1 ? (
                  <p className="w-full text-[12px] leading-4 text-muted">{run.cursor === 0 ? "The original is selected. Select a rewrite to scan it." : REPLACE_LINE}</p>
                ) : null}
                {cost ? <p className="w-full text-[12px] leading-4 text-muted">{cost}</p> : null}
              </div>
            </>
          ) : null}

          {run.asking ? <GoOn run={run} /> : null}

          {ended ? null : steps}
          {ended || run.asking ? null : <NowLine run={run} />}

          <Controls run={run} />

          <VersionList run={run} />

          {ended ? steps : null}
        </div>
      ) : (
        <SimpleView run={run} cost={cost} onNew={onNew} onScan={() => beforeLosingWords(scanSelected)} textBeside={textBeside} />
      )}
    </section>
  );
}

/** One segment per round, five in a row: done rounds show the AI chance of their check, the current one pulses. */
function RoundTrack({ run }: { run: HumanizerRun }) {
  const ended = run.status === "done" || run.status === "stopped";
  return (
    <div className="grid grid-cols-5 gap-1.5" aria-hidden>
      {Array.from({ length: MAX_ROUNDS }, (_, i) => {
        const r = i + 1;
        const scan = run.log.filter((l) => l.part === run.part && l.round === r && l.step === "scan").at(-1);
        // After the AI check, the review of this round (or of the best version) can still run.
        const current = r === run.round && (!scan || (!ended && !run.asking));
        const done = !!scan && !current;
        return (
          <div key={r} className="flex min-w-0 flex-col gap-1">
            <span
              className={cn(
                "h-1.5 rounded-full",
                done ? (scan.class === "human" ? "bg-human-500" : "bg-ink") : current ? (ended ? "bg-gray-200" : "bg-ai-500") : "bg-gray-75",
                current && run.status === "running" && "animate-pulse-soft",
              )}
            />
            <span className={cn("truncate text-[11px] leading-4", current || done ? "text-ink" : "text-muted")}>
              R{r}
              {scan ? <span className="text-muted"> · {pct(scan.ai_probability ?? 0)}%</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function StageRow({ stage, startedAt }: { stage: Stage; startedAt: number | null }) {
  const icon =
    stage.state === "done" ? (
      <span className="flex size-5 items-center justify-center rounded-full bg-human-500 text-white">
        <Check className="size-3" strokeWidth={3} />
      </span>
    ) : stage.state === "active" ? (
      <Spinner className="size-5 text-ai-500" />
    ) : stage.state === "waiting" ? (
      <span className="flex size-5 items-center justify-center rounded-full bg-gray-75 text-ink">
        <Pause className="size-3" strokeWidth={2.5} fill="currentColor" />
      </span>
    ) : stage.state === "error" ? (
      <AlertCircle className="size-5 text-red-500" strokeWidth={2} />
    ) : stage.state === "skipped" ? (
      <span className="flex size-5 items-center justify-center text-[13px] text-gray-200">–</span>
    ) : (
      <span className="flex size-5 items-center justify-center">
        <span className="size-2.5 rounded-full border-[1.5px] border-gray-200" />
      </span>
    );
  return (
    <li
      aria-current={stage.state === "active" ? "step" : undefined}
      className={cn(
        "flex min-h-9 items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors duration-300",
        stage.state === "active" && "bg-white shadow-depth1",
        (stage.state === "waiting" || stage.state === "error") && "bg-white",
      )}
    >
      <span className="shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "text-[13px] leading-5",
            stage.state === "pending" || stage.state === "skipped" ? "text-muted" : "font-medium text-ink",
          )}
        >
          {stage.label}
          <span className="sr-only"> ({stage.state})</span>
        </span>
        {stage.detail ? <span className="text-[12px] leading-4 text-muted">{stage.detail}</span> : null}
      </span>
      {startedAt ? <Elapsed since={startedAt} /> : null}
    </li>
  );
}

function Elapsed({ since, minutes }: { since: number; minutes?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <span className={cn("shrink-0 tabular-nums text-muted", minutes ? "text-[13px]" : "font-mono text-[11px]")} data-testid={minutes && "humanize-time"}>
      {minutes && s > 59 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`}
    </span>
  );
}

/** After an error: what the person can do. */
function whatToDo(run: HumanizerRun): string {
  const code = run.error?.code ?? "";
  return code === "sign_in_required"
    ? "Sign in with publik, then press Try again."
    : code === "insufficient_credit"
      ? "Add credit to your publik balance, then press Try again."
      : code === "publik_unreachable"
        ? "publik did not answer. Press Try again."
        : code === "publik_busy"
          ? "publik is busy right now. Press Try again in a minute."
          : code === "daily_cap_reached"
            ? `${run.error?.message} Then press Try again.`
            : run.error?.message || "The step did not finish.";
}

const ERROR_TITLE: Record<string, string> = {
  sign_in_required: "Sign in to go on",
  insufficient_credit: "Your balance is too low to go on",
  daily_cap_reached: "Stopped by the daily limit",
};

/** The simple view: what happens now in few words, and at the end the finished text. An error, a stop and a text that did
 *  not pass show here too: only the rounds, the scores and the versions wait behind "Show details". */
function SimpleView({ run, cost, onNew, onScan, textBeside }: { run: HumanizerRun; cost: string | null; onNew: () => void; onScan: () => void; textBeside?: boolean }) {
  const copy = useCopyText();
  const ended = run.status === "done" || run.status === "stopped";
  const long = run.parts.length > 1;
  const shown = run.versions[run.cursor];
  const more = run.versions.length > 1;
  const orStop = more ? " Or press Stop to get the best version so far." : "";
  const error = run.status === "error" ? (run.error?.code ?? "") : null;
  const end = ended ? endWords(run) : null;
  const line = run.pausing
    ? "Pausing after this step."
    : run.waiting
      ? "publik is busy right now. The humanizer goes on by itself."
      : run.status === "paused"
        ? `Press Play to go on.${orStop}`
        : WORK_LINE[run.step] + (long ? ` (part ${run.part + 1} of ${run.parts.length})` : "");
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      {end ? (
        <div
          data-testid="humanize-text"
          role="region"
          aria-label={sameText(shown.text, run.original) ? "Your original text" : "Your new text"}
          tabIndex={0}
          className={cn("max-h-[45svh] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-line px-3 py-2.5 text-[15px] leading-6 text-ink focus-ring", textBeside && "lg:hidden")}
        >
          {shown.text}
        </div>
      ) : null}
      {/* One live region for the whole run. The time is not in it. */}
      <div role="status" className={cn(run.asking && "hidden")}>
        {end ? (
          <ResultBox {...end} testId="humanize-result" />
        ) : error !== null ? (
          <ResultBox title={ERROR_TITLE[error] ?? "Stopped by an error"} body={whatToDo(run) + orStop} testId="humanize-error" />
        ) : (
          <p className="text-[13px] leading-5 text-ink" data-testid="humanize-now">
            <span className="sr-only">{run.status === "running" ? "Working. " : "Paused. "}</span>
            {line}
          </p>
        )}
      </div>
      {run.asking ? <GoOn run={run} /> : null}
      {end ? (
        <div className="-mt-1 flex flex-wrap items-center gap-2">
          <Button data-testid="humanize-copy" variant="dark" size="md" onClick={() => void copy(shown.text)} icon={<Copy className="size-4" strokeWidth={1.75} aria-hidden />}>
            Copy this text
          </Button>
          {run.cursor && (long || !shown.class) ? (
            <Button data-testid="humanize-scan-version" variant="white" size="md" onClick={onScan}>
              Scan this version
            </Button>
          ) : null}
          <Button data-testid="humanize-new" variant="white" size="md" onClick={onNew}>
            Start a new rewrite
          </Button>
          <Button variant="ghost" size="md" onClick={closeRun} icon={<X className="size-4" strokeWidth={1.75} aria-hidden />}>
            Close
          </Button>
          {more ? <p className="w-full text-[12px] leading-4 text-muted">A new rewrite replaces this one.</p> : null}
          {cost ? <p className="w-full text-[12px] leading-4 text-muted">{cost}</p> : null}
        </div>
      ) : run.asking ? null : (
        <RunButtons run={run} />
      )}
    </div>
  );
}

function NowLine({ run }: { run: HumanizerRun }) {
  let line: ReactNode;
  if (run.status === "error") {
    line = (
      <span className={cn(QUIET_CODES.includes(run.error?.code ?? "") ? "text-ink" : "text-red-500")}>
        {STEP_NAME[run.step][0].toUpperCase() + STEP_NAME[run.step].slice(1)} did not finish. {whatToDo(run)}
      </span>
    );
  } else if (run.status === "paused") {
    line = `Paused. Press Play to continue with ${STEP_NAME[run.step]}.`;
  } else if (run.waiting) {
    line = "publik is busy right now. The humanizer goes on by itself.";
  } else if (run.pausing) {
    line = run.step === "review" ? "Pausing when this part of the Claude review ends." : `Pausing when ${STEP_NAME[run.step]} ends.`;
  } else {
    line = NOW_LINE[run.step](run);
  }
  return (
    <p className="text-[13px] leading-5 text-ink" aria-live="polite" data-testid="humanize-now">
      {line}
    </p>
  );
}

/** After round 3 the text still reads as AI: the person decides, and each button says if it uses credit. The run waits,
 *  also after a reload. */
function GoOn({ run }: { run: HumanizerRun }) {
  const hosted = useHosted();
  const long = run.parts.length > 1;
  const more = MAX_ROUNDS - run.round;
  const pays = hosted ? "uses credit" : "";
  const checked = !!run.best?.meaning;
  // On a narrow phone the cost goes below the words of the button.
  const answer = (id: string, label: string, cost: string, onClick: () => void, variant: "dark" | "white") => (
    <Button data-testid={id} variant={variant} size="md" className="h-auto! min-h-10 w-full flex-wrap gap-y-0! px-3! py-1.5" onClick={onClick}>
      {label} {cost ? <span className="text-[12px] font-normal">{cost}</span> : null}
    </Button>
  );
  return (
    <div data-testid="humanize-ask" role="status" className="rounded-lg bg-ai-75 px-3 py-3">
      <p className="text-[14px] font-semibold leading-5 text-ink">
        {long ? `Part ${run.part + 1} of ${run.parts.length}` : "This text"} still reads as {run.lastScan?.class === "mixed" ? "partly AI" : "AI"} after {run.round} rounds. Go on?
      </p>
      <p className="mt-1 text-[12px] leading-4 text-muted">
        {more > 1 ? `Up to ${more} more rounds` : "One more round"} can run, and a round can take a minute or more. Then Claude checks the meaning
        {hosted ? ". This check uses more credit than a round" : ""}. If you stop, you get the best version{checked ? "" : ", with or without this check"}. All versions stay
        {run.part < run.parts.length - 1 ? ", and the parts after this one do not change" : ""}.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {answer("humanize-go-on", "Go on", pays, playRun, "dark")}
        {checked ? null : answer("humanize-stop-here", "Check meaning and stop", pays, stopHere, "white")}
        {answer("humanize-stop-now", "Stop now", hosted ? "free" : "", stopNow, "white")}
      </div>
    </div>
  );
}

/** "Part 2", "Parts 1 and 3", "Parts 1, 2 and 4". */
function partList(numbers: number[]): string {
  if (numbers.length === 1) return `Part ${numbers[0]}`;
  return `Parts ${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;
}

/** Each part of a long text has its own check. None of them checks the whole text. */
function partsEnd(run: HumanizerRun) {
  const failed = run.results.flatMap((r, i) => (r.class === "human" ? [] : [i + 1]));
  const passed = run.parts.length - failed.length;
  const good = !failed.length;
  const title = good ? `All ${run.parts.length} parts passed the AI check` : passed ? `${passed} of ${run.parts.length} parts passed the AI check` : "No part passed the AI check";
  const body = good
    ? "Each part was checked on its own."
    : `${partList(failed)} did not pass. GPTHero kept the best version of ${failed.length === 1 ? "that part" : "those parts"}.`;
  return { good, title, body: `${body} Scan this version to check the whole text.` };
}

/** A text that reads as human can still have a meaning problem: it is named at the end, not only in the step list. */
function meaningEnd(run: HumanizerRun): string {
  const long = run.parts.length > 1;
  const unsure = run.results.flatMap((r, i) => (r.lost?.length ? [i + 1] : []));
  const open = run.results.findIndex((r) => !r.meaning);
  return (
    (unsure.length ? ` Check the meaning${long ? ` of ${partList(unsure).toLowerCase()}` : ""}: Claude still found a problem.` : "") +
    (open >= 0 ? ` ${meaningLine({ part: long ? open : undefined })}.` : "")
  );
}

/** The end in plain words, about the version that shows: "passed" only when this version passed its own AI check. */
export function endWords(run: HumanizerRun): { title: string; body: string; good?: boolean; lost?: string[] } {
  const v = run.versions[run.cursor];
  const passed = run.outcome === "human";
  // The best version can be the original text: then it must not look like a new one.
  if (run.versions.length === 1 || (v.best && sameText(v.text, run.original))) {
    if (run.outcome === "stopped") return { title: "Stopped", body: "There is no new text. Your text is not changed." };
    if (passed) return { title: "Your text passed the AI check as it is", body: "GPTHero did not change it.", good: true };
    return { title: "This text did not pass the AI check", body: "GPTHero found no better text. Your text is not changed." };
  }
  if (run.cursor === 0) return { title: "This is your original text", body: "The new text is under Show details." };
  if (run.parts.length > 1) {
    if (run.cursor < run.versions.length - 1) return { title: "This is an earlier version", body: "It has no AI check as a whole text." };
    const lost = run.results.flatMap((r) => r.lost ?? []);
    if (run.outcome !== "stopped") return { ...partsEnd(run), body: partsEnd(run).body + meaningEnd(run), lost };
    return { title: `Stopped in part ${run.part + 1} of ${run.parts.length}`, body: "This is the best version so far. Not all parts passed the AI check." + meaningEnd(run), lost };
  }
  const meaning = v.meaning === "problem" ? "Check the meaning: Claude still found a problem." : v.meaning ? "" : `${meaningLine(v)}.`;
  const words = (...w: (string | false | undefined)[]) => w.filter(Boolean).join(" ");
  const { lost } = v;
  if (v.class === "human") return { title: "Your new text passed the AI check", body: meaning, good: true, lost };
  if (!v.class) return { title: "This text has no AI check yet", body: words("Scan this version to see if it reads as AI.", meaning), lost };
  return {
    lost,
    title: "This text did not pass the AI check",
    body: words(`It still reads as ${v.class === "mixed" ? "partly AI" : "AI"}.`, v.best && "It is the best version that GPTHero made.", meaning),
  };
}

function EndResult({ run }: { run: HumanizerRun }) {
  const rewrites = run.versions.length - 1;
  const last = run.lastScan;
  let title: string;
  let body: string;
  let good = false;
  const long = run.parts.length > 1;
  if (!rewrites) {
    title = run.outcome === "stopped" ? "Stopped" : "No better rewrite";
    body = "GPTHero found no rewrite that reads more human. The text is not changed.";
  } else if (long && run.outcome !== "stopped") {
    ({ good, title, body } = partsEnd(run));
  } else if (run.outcome === "human") {
    good = true;
    title = `Human after ${plural(run.round, "round")}`;
    body = `AI chance ${pct(last?.ai_probability ?? 0)}%.` + (run.cursor === run.versions.length - 1 ? " The newest version is selected." : "");
  } else if (run.outcome === "max_rounds") {
    title = `Still ${last?.class === "mixed" ? "mixed" : "AI"} after ${plural(run.round, "round")}: the best version is selected`;
    const best = run.versions.find((v) => v.best);
    body = typeof best?.ai_probability === "number" ? `Best AI chance ${pct(best.ai_probability)}% (${best.label}).` : "";
  } else {
    title = long ? `Stopped in part ${run.part + 1} of ${run.parts.length}` : `Stopped in round ${run.round}`;
    const { best, part, ai_probability } = run.versions[run.cursor];
    const chance = best ? `AI chance ${pct(ai_probability ?? 0)}%${part === undefined ? "" : ` in part ${part + 1}`}` : "";
    body = `${plural(rewrites, "version")} kept. ` + (chance ? `The best one is selected: ${chance}. Scan it, or select another one.` : "Select one, then scan it.");
  }
  return <ResultBox title={title} body={body + meaningEnd(run)} good={good} role="status" testId="humanize-result" />;
}

/** `lost`: what Claude still found. The person must know it before the text is used. */
function ResultBox({ title, body, good, lost, role, testId }: { title: string; body: string; good?: boolean; lost?: string[]; role?: string; testId?: string }) {
  return (
    <div data-testid={testId} className={cn("flex items-start gap-2.5 rounded-lg px-3 py-2.5", good ? "bg-human-75" : "bg-ai-75")} role={role}>
      {good ? (
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-human-500 text-white">
          <Check className="size-3" strokeWidth={3} />
        </span>
      ) : (
        <AlertCircle className="mt-0.5 size-5 shrink-0 text-ai-700" strokeWidth={2} />
      )}
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold leading-5 text-ink">{title}</span>
        {body ? <span className="block text-[12px] leading-4 text-muted">{body}</span> : null}
        {lost?.map((line, i) => (
          <span key={i} className="mt-1 block break-words text-[12px] leading-4 text-ink">
            {line}
          </span>
        ))}
      </span>
    </div>
  );
}

function IconButton({ label, onClick, disabled, children, testId }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink ring-1 ring-inset ring-hairline transition-colors hover:bg-gray-50 focus-ring disabled:text-gray-200 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** Pause, Play or Try again, and Stop. */
function RunButtons({ run }: { run: HumanizerRun }) {
  return (
    <div className="flex items-center gap-2">
      {run.status === "error" && run.error?.code === "text_too_long" ? null : run.status === "error" ? (
        <Button data-testid="humanize-retry" variant="dark" size="sm" onClick={playRun} icon={<RotateCcw className="size-3.5" strokeWidth={2} aria-hidden />}>
          Try again
        </Button>
      ) : run.status === "paused" || run.pausing ? (
        <Button data-testid="humanize-play" variant="dark" size="sm" onClick={playRun} icon={<Play className="size-3.5" strokeWidth={2} fill="currentColor" aria-hidden />}>
          Play
        </Button>
      ) : (
        <Button data-testid="humanize-pause" variant="white" size="sm" onClick={pauseRun} icon={<Pause className="size-3.5" strokeWidth={2} fill="currentColor" aria-hidden />}>
          Pause
        </Button>
      )}
      <Button data-testid="humanize-stop" variant="white" size="sm" onClick={stopRun} icon={<Square className="size-3" strokeWidth={2} fill="currentColor" aria-hidden />}>
        Stop
      </Button>
    </div>
  );
}

function Controls({ run }: { run: HumanizerRun }) {
  const ended = run.status === "done" || run.status === "stopped";
  const atStart = run.cursor === 0;
  const atEnd = run.cursor === run.versions.length - 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {!ended && !run.asking ? <RunButtons run={run} /> : null}
      <div className="flex items-center gap-1.5">
        <IconButton testId="humanize-undo" label="Undo (previous version)" onClick={undo} disabled={atStart}>
          <Undo2 className="size-4" strokeWidth={1.75} />
        </IconButton>
        <IconButton testId="humanize-redo" label="Redo (next version)" onClick={redo} disabled={atEnd}>
          <Redo2 className="size-4" strokeWidth={1.75} />
        </IconButton>
        <Button
          data-testid="humanize-revert"
          variant="ghost"
          size="sm"
          className="px-2.5"
          onClick={revertRun}
          disabled={atStart && run.status !== "running"}
          icon={<RotateCcw className="size-3.5" strokeWidth={2} aria-hidden />}
        >
          Revert to original
        </Button>
      </div>
    </div>
  );
}

function VersionList({ run }: { run: HumanizerRun }) {
  const listRef = useRef<HTMLOListElement>(null);
  // One "best" version only for a text of one part: the scores of a long text are per part.
  const best = (run.outcome === "max_rounds" || run.outcome === "stopped") && run.parts.length === 1;
  const count = run.versions.length;

  // Keep the selected row in view inside the list (never scroll the page).
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-index="${run.cursor}"]`);
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }, [run.cursor, count]);

  return (
    <div>
      <p className="mb-1.5 flex items-baseline justify-between text-[12px] text-muted">
        <span className="font-medium text-ink">Versions</span>
        <span>
          {run.cursor + 1} of {count}
        </span>
      </p>
      <ol ref={listRef} className="relative max-h-48 overflow-y-auto rounded-lg border border-line" aria-label="Versions">
        {run.versions.map((v: Version, i) => {
          const sel = i === run.cursor;
          const p = typeof v.ai_probability === "number" ? `AI ${pct(v.ai_probability)}%` : typeof v.quick === "number" ? `~${pct(v.quick)}%` : "";
          return (
            <li key={i} data-index={i} className={cn(i > 0 && "border-t border-line")}>
              <button
                type="button"
                onClick={() => selectVersion(i)}
                aria-current={sel ? "true" : undefined}
                data-testid="humanize-version"
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] leading-5 transition-colors focus-ring",
                  sel ? "bg-blue-50 text-ink" : "text-ink hover:bg-gray-50",
                )}
              >
                <span className={cn("size-1.5 shrink-0 rounded-full", sel ? "bg-blue-500" : "bg-transparent")} aria-hidden />
                <span className={cn("min-w-0 flex-1 truncate", sel && "font-semibold")}>{v.label}</span>
                {best && v.best ? <span className="shrink-0 rounded bg-human-100 px-1.5 text-[11px] font-medium text-human-700">best</span> : null}
                <span
                  className={cn("shrink-0 tabular-nums", typeof v.ai_probability === "number" ? "font-medium" : "text-muted")}
                  title={
                    (typeof v.ai_probability === "number" ? "AI chance from a full AI check" : "Quick AI estimate from this step") +
                    (v.part === undefined ? "" : ` of part ${v.part + 1} only`)
                  }
                >
                  {p}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {run.cursor > 0 ? (
        <p className="mt-1.5 text-[12px] leading-4 text-muted" data-testid="humanize-meaning">
          {meaningLine(run.versions[run.cursor])}.
        </p>
      ) : null}
    </div>
  );
}
