"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Info, Printer } from "lucide-react";
import { ResultView } from "@/components/scan";
import type { ResultTab } from "@/components/scan";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/dashboard/client";
import { runScan } from "@/lib/dashboard/scans";
import { FEATURE_LABELS, type ScanRecord, type StoredResult } from "@/lib/dashboard/types";
import { errorMessage } from "@/lib/scan/engine";
import { plagiarismKey, seedJob } from "@/lib/source-check/store";
import type { PlagiarismResult } from "@/lib/source-check/types";
import { ResultFeedback } from "@/components/writing-studio/review/result-feedback";
import { FeedbackPenIcon } from "@/components/scan/icons";
import { useDashboard } from "./context";
import { feedbackTab, plagiarismTab } from "./stored-tabs";

export function ScanDetail({ id }: { id: string }) {
  const { setDocTitle, refresh } = useDashboard();
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getScan(id)
      .then((s) => {
        if (!alive) return;
        // A full engine response goes to the source-check Plagiarism tab (sources, citations, missing citations).
        const plag = s.result.plagiarism as unknown as PlagiarismResult | undefined;
        if (plag?.meta) seedJob(plagiarismKey(s.text), plag);
        setScan(s);
        setDocTitle(s.title);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
      setDocTitle("");
    };
  }, [id, setDocTitle]);

  const tabs = useMemo<ResultTab[]>(() => {
    if (!scan) return [];
    const t: ResultTab[] = [];
    const plag = scan.result.plagiarism as unknown as PlagiarismResult | undefined;
    // Older records without `meta` keep the simple stored view; full responses were seeded on load.
    if (plag && !plag.meta) t.push(plagiarismTab(scan.result.plagiarism!));
    const fb = scan.result.feedback;
    if (fb?.raw) {
      const raw = fb.raw;
      t.push({ key: "feedback", label: "Feedback", icon: <FeedbackPenIcon />, render: (ctx) => <ResultFeedback ctx={ctx} initial={raw} /> });
    } else if (fb) t.push(feedbackTab(fb));
    return t;
  }, [scan]);

  if (error)
    return (
      <div className="mx-auto max-w-[480px] px-6 py-24 text-center" data-testid="scan-missing">
        <h1 className="text-[20px] font-semibold text-ink">We cannot find this scan</h1>
        <p className="mt-2 text-[14px] text-muted">{error}</p>
        <Link href="/dashboard/scans" className="mt-6 inline-flex h-10 items-center rounded-full bg-gray-500 px-5 text-[14px] font-medium text-gray-50 hover:bg-gray-600">
          Back to scans
        </Link>
      </div>
    );
  if (!scan)
    return (
      <div className="flex h-64 items-center justify-center text-muted">
        <Spinner className="size-6" />
      </div>
    );

  const r = scan.result;
  const notes: string[] = [];
  for (const f of r.unavailable ?? []) notes.push(`${FEATURE_LABELS[f]} did not run: its engine package was not loaded at scan time. Open its tab to run it now.`);
  for (const [f, m] of Object.entries(r.errors ?? {})) notes.push(`${FEATURE_LABELS[f as keyof typeof FEATURE_LABELS]} failed: ${m}`);
  const initialTab = r.ai ? "ai" : r.hallucination?.available ? "hallucination" : r.plagiarism ? "plagiarism" : r.feedback ? "feedback" : "ai";

  const rescan = async (text: string, withAi = false) => {
    setBusy(true);
    try {
      // The same document is scanned again: update this record, stay on this page.
      // "Scan for AI" and "Try again" on the AI tab add the AI check when the stored scan did not have it.
      const addAi = withAi && !scan.selected.includes("ai");
      const selected = addAi ? [...scan.selected, "ai" as const] : scan.selected;
      let result: StoredResult;
      if (addAi && text === scan.text) {
        // Same text: run only the AI check and keep the other stored results.
        const ai = await runScan(text, ["ai"]);
        const errors = { ...scan.result.errors, ...ai.errors };
        if (!ai.errors?.ai) delete errors.ai;
        result = { ...scan.result, ai: ai.ai, errors };
      } else result = await runScan(text, selected);
      const rec = await api.rescanScan(scan.id, { text, selected, result });
      const plag = rec.result.plagiarism as unknown as PlagiarismResult | undefined;
      if (plag?.meta) seedJob(plagiarismKey(rec.text), plag);
      setScan(rec);
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="scan-detail">
      <div className="no-print flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-gray-100 bg-white px-5 py-2 text-[13px] text-muted md:px-8">
        <Link href="/dashboard/scans" className="font-medium text-ink hover:underline">
          Scans
        </Link>
        <span>
          {scan.words.toLocaleString("en-US")} words
        </span>
        {r.plagiarism && <span>Plagiarism {scan.summary.plagiarism ?? 0}%</span>}
        {r.feedback && (
          <span>
            Review score{" "}
            {r.feedback.raw?.overall?.score != null
              ? `${r.feedback.raw.overall.score} / ${r.feedback.raw.overall.max}`
              : `${scan.summary.reviewer ?? 0} / 100`}
          </span>
        )}
        <span className="ml-auto" />
        {busy && <Spinner className="size-4" />}
        <Link href={`/dashboard/scans/${scan.id}/report`} target="_blank" className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium text-ink ring-1 ring-inset ring-gray-100 hover:bg-gray-50">
          <Printer className="size-4" /> Print report
        </Link>
      </div>
      {notes.length > 0 && (
        <ul className="no-print shrink-0 space-y-1 border-b border-orange-100 bg-orange-100/40 px-5 py-2 text-[13px] text-orange-700 md:px-8" data-testid="scan-notes">
          {notes.map((n) => (
            <li key={n} className="flex items-center gap-2">
              {n.includes("failed") ? <AlertTriangle className="size-4 shrink-0" /> : <Info className="size-4 shrink-0" />} {n}
            </li>
          ))}
        </ul>
      )}
      <ResultView
        key={scan.id}
        className="min-h-0 flex-1"
        text={scan.text}
        result={r.ai ?? null}
        status={busy ? "running" : r.ai || r.hallucination || r.plagiarism || r.feedback ? "done" : "error"}
        error={r.ai ? null : { code: "no_ai_scan", message: "This scan did not include the Advanced AI Scan." }}
        sourceCheck={r.hallucination}
        tabs={tabs}
        initialTab={initialTab}
        onRescan={(t, o) => void rescan(t, o?.withAi)}
        // Ratings only (no question on the dashboard in v1); the rating stores the dashboard scan id.
        scanId={r.ai ? scan.id : undefined}
        labelSurface="dashboard"
      />
    </div>
  );
}
