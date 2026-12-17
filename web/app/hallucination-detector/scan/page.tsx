"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ResultView } from "@/components/scan/result-view";
import { ScannerCard } from "@/components/scan/scanner-card";
import { ResultTopBar, StartPanel } from "@/components/source-check/result-shell";
import { resumeIfNeeded, startScan, useScan } from "@/lib/scan/store";
import type { DetectResult } from "@/lib/scan/types";
import { aiKey, startAi, useJob } from "@/lib/source-check/store";

/**
 * Result workspace of the hallucination detector. The scanner card (shared) runs the source check
 * through the foundation scan store; this page shows it with the Hallucination tab first and adds
 * an AI scan of the same text for the Advanced tab.
 */
export default function HallucinationScanPage() {
  const router = useRouter();
  const scan = useScan();
  const own = scan && scan.kind === "hallucination" ? scan : null;
  // The scanner card on /hallucination-detector also has the AI Detector tab, and it sends both
  // kinds of scan here. A fresh AI scan belongs to the shared result view at /scan.
  useEffect(() => {
    if (scan && scan.kind === "ai" && (scan.status === "running" || Date.now() - scan.startedAt < 60_000)) router.replace("/scan");
  }, [scan, router]);
  const text = own?.text ?? "";
  const ai = useJob<DetectResult>(own ? aiKey(text) : null);

  useEffect(() => resumeIfNeeded(), []);
  useEffect(() => {
    if (text) void startAi(text);
  }, [text]);

  return (
    <>
      <ResultTopBar title={own ? own.title : "Hallucination check"} newHref="/hallucination-detector" newLabel="New check" />
      {own ? (
        <ResultView
          key={own.id}
          className="min-h-0 flex-1"
          text={text}
          result={ai.status === "done" ? (ai.data ?? null) : null}
          status={ai.status === "running" ? "running" : ai.status === "error" ? "error" : "done"}
          error={ai.status === "error" ? { code: "error", message: ai.error || "The AI scan failed." } : null}
          sourceCheck={own.sourceCheck}
          initialTab="hallucination"
          onRescan={(t) => {
            if (t === text) void startAi(t, true);
            else void startScan({ text: t, kind: "hallucination", title: own.title });
          }}
        />
      ) : (
        <StartPanel title="Check sources and claims" lead="Paste a text with citations or load an example. The result opens here.">
          <ScannerCard initialMode="hallucination" resultHref="/hallucination-detector/scan" />
        </StartPanel>
      )}
    </>
  );
}
