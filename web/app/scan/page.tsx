"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LayoutDashboard, Plus } from "lucide-react";
import { ResultView } from "@/components/scan/result-view";
import { ScannerCard } from "@/components/scan/scanner-card";
import { Wordmark } from "@/components/site/wordmark";
import { buttonClass } from "@/components/ui/button";
import { WhoWroteDialog } from "@/components/scan/who-wrote-dialog";
import { afterAnswer, detectorOf, labelPrefs, shareLabel } from "@/lib/scan/labels";
import { answerScan, clearAnswer, dialogStep, getScan, markShared, resumeIfNeeded, startScan, useScan } from "@/lib/scan/store";

/** The dialog "Who wrote this text?" opens this long after the result shows; the dock slides down after it. */
const REVEAL_MS = 2500;

const SAVED_MAP_KEY = "gpthero:saved-scan-ids";

function readSavedMap(): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(SAVED_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeSavedId(localId: string, dashboardId: string) {
  try {
    const map = readSavedMap();
    map[localId] = dashboardId;
    sessionStorage.setItem(SAVED_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/**
 * Result workspace for scans started on the public pages. Completed scans are
 * saved automatically to the Dashboard history so you can revisit them anytime.
 * 2.5 s after an AI result shows, a required dialog asks who wrote the text, then whether to share the result
 * (who-wrote-dialog.tsx). After it closes (or 2.5 s after the result when no dialog shows), the "Humanize this
 * text" dock slides down over the document for "ai" and "mixed" results.
 */
export default function ScanPage() {
  const scan = useScan();
  useEffect(() => resumeIfNeeded(), []);

  const resultId = scan?.status === "done" && scan.result ? scan.id : null;
  const [savedIds, setSavedIds] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<Record<string, "saving" | "error">>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const persistScan = useCallback(async (localId: string, title: string, text: string, result: NonNullable<typeof scan>["result"]) => {
    if (!result) return;
    if (inFlightRef.current.has(localId)) return;
    const existing = readSavedMap()[localId];
    if (existing) {
      setSavedIds((prev) => (prev[localId] === existing ? prev : { ...prev, [localId]: existing }));
      return;
    }
    inFlightRef.current.add(localId);
    setSaveState((prev) => ({ ...prev, [localId]: "saving" }));
    try {
      const res = await fetch("/api/dashboard/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          text,
          selected: ["ai"],
          result: { ai: result },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { scan?: { id?: string } };
      const dashId = data?.scan?.id;
      if (!dashId) throw new Error("Missing saved scan id");
      writeSavedId(localId, dashId);
      setSavedIds((prev) => ({ ...prev, [localId]: dashId }));
      setSaveState((prev) => {
        const next = { ...prev };
        delete next[localId];
        return next;
      });
    } catch {
      setSaveState((prev) => ({ ...prev, [localId]: "error" }));
    } finally {
      inFlightRef.current.delete(localId);
    }
  }, []);

  useEffect(() => {
    if (!resultId || !scan?.result) return;
    const existing = readSavedMap()[resultId];
    if (existing) {
      setSavedIds((prev) => (prev[resultId] === existing ? prev : { ...prev, [resultId]: existing }));
      return;
    }
    void persistScan(resultId, scan.title, scan.text, scan.result);
  }, [resultId, scan, persistScan]);

  const savedId = resultId ? savedIds[resultId] : undefined;
  const currentSaveState = resultId ? saveState[resultId] : undefined;

  const [revealedFor, setRevealedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!resultId) return;
    const t = setTimeout(() => {
      // "Ask me who wrote each text" was turned off after the scan: send the waiting record without an answer.
      const s = getScan();
      if (s?.id === resultId && s.ask === "pending" && labelPrefs().asksOff) answerScan(resultId, null);
      setRevealedFor(resultId);
    }, REVEAL_MS);
    return () => clearTimeout(t);
  }, [resultId]);
  const revealed = resultId !== null && revealedFor === resultId;
  const step = revealed ? dialogStep(scan) : null;

  return (
    <>
      <header className="no-print flex h-14 shrink-0 items-center gap-4 border-b border-line bg-white px-4 sm:px-6">
        <Wordmark size="sm" />
        <span className="hidden h-5 w-px bg-line sm:block" />
        <h1 className="min-w-0 flex-1 truncate text-[16px] font-medium text-ink">{scan ? scan.title : "New scan"}</h1>
        {savedId ? (
          <Link
            href={`/dashboard/scans/${savedId}`}
            className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-label-xs font-medium text-emerald-700 hover:bg-emerald-100 md:inline-flex"
            title="Open the saved report in Dashboard."
          >
            <Check className="size-3.5" strokeWidth={2} /> Saved to Dashboard
          </Link>
        ) : currentSaveState === "saving" ? (
          <span className="hidden rounded-full bg-gray-75 px-2.5 py-1 text-label-xs text-muted md:inline">
            Saving to dashboard…
          </span>
        ) : currentSaveState === "error" && resultId && scan?.result ? (
          <button
            type="button"
            onClick={() => void persistScan(resultId, scan.title, scan.text, scan.result)}
            className="hidden rounded-full bg-amber-50 px-2.5 py-1 text-label-xs font-medium text-amber-700 hover:bg-amber-100 md:inline"
            title="Click to retry saving this scan to the Dashboard."
          >
            Save to Dashboard
          </button>
        ) : null}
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
          // Re-scan keeps the kind of the scan; "Scan for AI" and "Try again" on the AI tab run an AI scan.
          // A re-scan asks no question and stores the parent scan id (an edit pair in the labels store).
          onRescan={(text, o) => void startScan({ text, kind: o?.withAi ? "ai" : scan.kind, title: scan.title, parentId: scan.id })}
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
