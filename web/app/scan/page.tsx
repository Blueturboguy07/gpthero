"use client";

import Link from "next/link";
import { useEffect } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { ResultView } from "@/components/scan/result-view";
import { ScannerCard } from "@/components/scan/scanner-card";
import { Wordmark } from "@/components/site/wordmark";
import { buttonClass } from "@/components/ui/button";
import { clearAnswer, resumeIfNeeded, startScan, useScan } from "@/lib/scan/store";

/**
 * Result workspace for scans started on the public pages. No account:
 * the scan and the result live in this browser tab (sessionStorage).
 */
export default function ScanPage() {
  const scan = useScan();
  useEffect(() => resumeIfNeeded(), []);

  return (
    <>
      <header className="no-print flex h-14 shrink-0 items-center gap-4 border-b border-line bg-white px-4 sm:px-6">
        <Wordmark size="sm" />
        <span className="hidden h-5 w-px bg-line sm:block" />
        <h1 className="min-w-0 flex-1 truncate text-[16px] font-medium text-ink">{scan ? scan.title : "New scan"}</h1>
        <span className="hidden rounded-full bg-gray-75 px-2.5 py-1 text-label-xs text-muted md:inline" title="This scan stays in this browser tab only.">Not saved to the dashboard</span>
        <Link href="/dashboard" className={buttonClass("ghost", "sm", "hidden sm:inline-flex")}>
          <LayoutDashboard className="size-4" strokeWidth={1.75} /> Dashboard
        </Link>
        <Link href="/" className={buttonClass("dark", "sm")}>
          <Plus className="size-4" strokeWidth={2} /> New scan
        </Link>
      </header>
      {scan ? (
        <ResultView
          className="min-h-0 flex-1"
          text={scan.text}
          result={scan.result ?? null}
          status={scan.status}
          error={scan.error}
          sourceCheck={scan.sourceCheck}
          initialTab={scan.kind === "hallucination" ? "hallucination" : undefined}
          // Re-scan keeps the kind of the scan; "Scan for AI" and "Try again" on the AI tab run an AI scan.
          // A re-scan asks no question and stores the parent scan id (an edit pair in the labels store).
          onRescan={(text, o) => void startScan({ text, kind: o?.withAi ? "ai" : scan.kind, title: scan.title, parentId: scan.id })}
          scanId={scan.result ? scan.id : undefined}
          sourceAnswer={scan.answer}
          onAnswerUndone={() => clearAnswer(scan.id)}
        />
      ) : (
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
