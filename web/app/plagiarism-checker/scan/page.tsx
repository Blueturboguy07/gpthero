"use client";

import { useEffect } from "react";
import { ResultView } from "@/components/scan/result-view";
import { Spinner } from "@/components/ui/spinner";
import { PlagiarismScanner } from "@/components/source-check/plagiarism-scanner";
import { ResultTopBar, StartPanel } from "@/components/source-check/result-shell";
import { aiKey, hashText, saveDoc, startAi, startPlagiarism, useDoc, useJob } from "@/lib/source-check/store";
import type { DetectResult } from "@/lib/scan/types";

/**
 * Result workspace of the plagiarism checker: the document with matched passages on the left,
 * the result panel on the right (Plagiarism tab first). No account: the text and the result stay in this tab.
 */
export default function PlagiarismScanPage() {
  const doc = useDoc("plagiarism");
  const text = doc?.text ?? "";
  const ai = useJob<DetectResult>(doc ? aiKey(text) : null);

  useEffect(() => {
    if (!text) return;
    void startPlagiarism(text);
    void startAi(text);
  }, [text]);

  return (
    <>
      <ResultTopBar title={doc ? doc.title : "Plagiarism check"} newHref="/plagiarism-checker" newLabel="New check" />
      {doc === undefined ? (
        <div className="flex flex-1 items-center justify-center text-muted">
          <Spinner />
        </div>
      ) : doc ? (
        <ResultView
          key={hashText(text)}
          className="min-h-0 flex-1"
          text={text}
          result={ai.status === "done" ? (ai.data ?? null) : null}
          status={ai.status === "running" ? "running" : ai.status === "error" ? "error" : "done"}
          error={ai.status === "error" ? { code: "error", message: ai.error || "The AI scan failed." } : null}
          initialTab="plagiarism"
          onRescan={(t) => {
            if (t === text) void startAi(t, true);
            else saveDoc("plagiarism", t);
          }}
        />
      ) : (
        <StartPanel title="Check a text for plagiarism" lead="Paste a text or load an example. The result opens here.">
          <PlagiarismScanner />
        </StartPanel>
      )}
    </>
  );
}
