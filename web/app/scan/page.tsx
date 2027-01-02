"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";
import { useRouter } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { humanizeScan } from "@/components/scan/humanize-button";
import { ResultView } from "@/components/scan/result-view";
import { ScannerCard } from "@/components/scan/scanner-card";
import { beforeLosingWords } from "@/components/scan/typed-words";
import { Wordmark } from "@/components/site/wordmark";
import { buttonClass } from "@/components/ui/button";
import { WhoWroteDialog } from "@/components/scan/who-wrote-dialog";
import { afterAnswer, detectorOf, labelPrefs, shareLabel } from "@/lib/scan/labels";
import { hasRun } from "@/lib/scan/humanizer-run";
import { answerScan, clearAnswer, dialogStep, getScan, markShared, resumeIfNeeded, scanBack, startScan, takeHumanize, useScan } from "@/lib/scan/store";

/** The dialog "Who wrote this text?" opens this long after the result shows; the dock slides down after it. */
const REVEAL_MS = 2500;

/**
 * Result workspace for scans started on the public pages. No account:
 * the scan and the result live in this browser tab (sessionStorage).
 * 2.5 s after the result of some AI scans (lib/scan/ask-rule.ts), a required dialog asks who wrote the text, then whether to share the result
 * (who-wrote-dialog.tsx). After it closes (or 2.5 s after the result when no dialog shows), the "Humanize this
 * text" dock slides down over the document for "ai" and "mixed" results.
 */
export default function ScanPage() {
  const scan = useScan();
  const router = useRouter();
  useEffect(() => resumeIfNeeded(), []);
  /** A link that leaves the page asks first when typed words would be lost. A new tab loses nothing. */
  const leave = (href: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    beforeLosingWords(() => router.push(href));
  };

  const resultId = scan?.status === "done" && scan.result ? scan.id : null;
  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!resultId) return;
    const t = setTimeout(() => {
      // "Ask me who wrote my texts" was turned off after the scan: send the waiting record without an answer.
      const s = getScan();
      if (s?.id === resultId && s.ask === "pending" && labelPrefs().asksOff) answerScan(resultId, null);
      setRevealedFor(resultId);
    }, REVEAL_MS);
    return () => clearTimeout(t);
  }, [resultId]);
  // "Humanize" on the scanner card: the rewrite starts as soon as the AI check is there.
  useEffect(() => {
    if (!resultId) return;
    const t = setTimeout(() => {
      const s = takeHumanize();
      const d = s?.result?.document;
      if (s && d) humanizeScan({ text: s.text, scanId: s.id, originalScan: { ai_probability: d.ai_probability, class: d.class } });
    }, 0);
    return () => clearTimeout(t);
  }, [resultId]);
  const revealed = resultId !== null && revealedFor === resultId;
  const step = revealed ? dialogStep(scan) : null;

  return (
    <>
      <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b border-line bg-white px-4 sm:gap-4 sm:px-6">
        <Wordmark size="sm" />
        <span className="hidden h-5 w-px bg-line sm:block" />
        <h1 className="min-w-0 flex-1 truncate text-[16px] font-medium text-ink">{scan ? scan.title : "New scan"}</h1>
        <span className="hidden rounded-full bg-gray-75 px-2.5 py-1 text-label-xs text-muted md:inline" title="This scan stays in this browser tab only.">Not saved to the dashboard</span>
        <BalanceLink className="max-lg:hidden" />
        <BugButton />
        <Link href="/dashboard" onClick={leave("/dashboard")} className={buttonClass("ghost", "sm", "hidden sm:inline-flex")}>
          <LayoutDashboard className="size-4" strokeWidth={1.75} /> <span className="max-sm:sr-only">Dashboard</span>
        </Link>
        <Link href="/" onClick={leave("/")} className={buttonClass("dark", "sm")}>
          <Plus className="size-4" strokeWidth={2} /> <span className="max-sm:sr-only">New scan</span>
        </Link>
      </header>
      {scan ? (
        <ResultView
          className="min-h-0 flex-1"
          text={scan.text}
          result={scan.result ?? null}
          status={scan.status}
          error={scan.error}
          // Re-scan keeps the kind of the scan; "Scan for AI" and "Try again" on the AI tab run an AI scan.
          // A re-scan asks no question and stores the parent scan id (an edit pair in the labels store).
          // "Try again" after a failed scan still starts the rewrite when "Humanize" was pressed.
          onRescan={(text, o) => void startScan({ text, kind: o?.withAi && !scan.humanize ? "ai" : scan.kind, title: scan.title, parentId: scan.id, humanize: scan.humanize })}
          onHumanize={(text) => void startScan({ text, kind: "humanizer", title: scan.title, parentId: scan.id, humanize: true })}
          onBack={scan.back && hasRun(scan.back.text) ? scanBack : undefined}
          scanId={scan.result ? scan.id : undefined}
          sourceAnswer={scan.answer}
          onAnswerUndone={() => clearAnswer(scan.id)}
          humanizeDock={revealed && !step}
        />
      ) : null}
      {scan && step ? (
        <WhoWroteDialog
          step={step}
          onAnswer={(value, ms) => answerScan(scan.id, afterAnswer(value, ms))}
          onShare={(yes) => {
            const value = scan.answer?.value;
            if (yes && value && scan.result)
              shareLabel({
                scanId: scan.id,
                text: scan.text,
                answer: value,
                resultClass: scan.result.document.class,
                aiProbability: scan.result.document.ai_probability,
                detector: detectorOf(scan.result),
              });
            markShared(scan.id, yes ? "yes" : "no");
          }}
        />
      ) : null}
      {scan ? null : (
        <div className="flex flex-1 items-start justify-center overflow-y-auto bg-sand px-6 py-16">
          <div className="w-full max-w-[630px]">
            <h2 className="mb-2 text-headline text-ink">Start a scan</h2>
            <p className="mb-6 text-body-md text-muted">Paste a text or load an example. The result opens here.</p>
            <ScannerCard />
          </div>
        </div>
      )}
    </>
  );
}
