"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Download, FileJson, Printer, Upload } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { useCopyText } from "./copy-text";
import { classPercents, pct, verdictFor } from "@/lib/scan/analysis";
import type { DetectResult } from "@/lib/scan/types";
import { isHostedClient } from "@/lib/publik/client";

/** Plain-text report of a scan (used by Copy summary and Export). */
export function reportText(text: string, result: DetectResult): string {
  const d = result.document;
  const v = verdictFor(result);
  const pc = classPercents(d.class_probabilities);
  const lines = [
    "GPTHero AI scan",
    `Date: ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
    `Verdict: ${v.confidence === "uncertain" ? v.lead : `We are ${v.lead} ${v.before} ${v.phrase}`}`,
    `Chance the entire text is: AI ${pc.ai}% · Mixed ${pc.mixed}% · Human ${pc.human}%`,
    `Words: ${result.stats?.words ?? "?"} · Sentences: ${result.sentences?.length ?? "?"}`,
    "",
    "Sentences (P(AI) in context):",
    ...(result.sentences || []).map((s) => `[${String(pct(s.ai_probability)).padStart(3)}%]${s.highlight ? " *" : "  "} ${s.text}`),
    "",
    `* = highlighted as likely AI. Scores come from the open Vanguard model, run ${isHostedClient() ? "by GPTHero through publik" : "locally by GPTHero"}.`,
    "",
    "--- Text ---",
    text,
  ];
  return lines.join("\n");
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copy summary and Export (download a report) outline pills. While the document shows a version of the humanizer
 *  (`rewrite`), Copy gives this text: the summary is about the text before it. */
export function ExportMenu({ text, result, rewrite }: { text: string; result: DetectResult; rewrite?: string }) {
  const { toast } = useToast();
  const copy = useCopyText();
  const copyName = rewrite === undefined ? "Copy summary" : "Copy the new text";
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const copySummary = async () => {
    const d = result.document;
    const pc = classPercents(d.class_probabilities);
    const summary = `GPTHero scan: ${d.class === "ai" ? "AI" : d.class === "mixed" ? "Mixed" : "Human"} (${d.confidence} confidence). AI ${pc.ai}% · Mixed ${pc.mixed}% · Human ${pc.human}%. ${result.stats?.words ?? ""} words.`;
    try {
      await navigator.clipboard.writeText(summary);
      toast({ kind: "success", message: "Summary copied." });
    } catch {
      toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
    }
  };

  const pill =
    "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-white px-3 text-[14px] text-ink transition-colors hover:bg-gray-50 focus-ring";
  const stamp = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex items-center gap-2" ref={ref}>
      <button type="button" className={pill} onClick={() => void (rewrite === undefined ? copySummary() : copy(rewrite))} aria-label={copyName} title={rewrite === undefined ? "Copy a short summary of the result" : copyName}>
        <Copy className="size-4" strokeWidth={1.5} /> <span className="max-sm:sr-only">Copy</span>
      </button>
      <div className="relative">
        <button type="button" className={pill} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
          <Upload className="size-4" strokeWidth={1.5} /> <span className="max-sm:sr-only">Export</span>
        </button>
        {open ? (
          <div role="menu" className="absolute right-0 top-10 z-30 w-56 rounded-xl bg-white p-1.5 shadow-depth4">
            <button
              role="menuitem"
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-gray-50"
              onClick={() => {
                download(`gpthero-report-${stamp}.txt`, reportText(text, result), "text/plain");
                setOpen(false);
              }}
            >
              <Download className="size-4" strokeWidth={1.5} /> Report (.txt)
            </button>
            <button
              role="menuitem"
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-gray-50"
              onClick={() => {
                download(`gpthero-result-${stamp}.json`, JSON.stringify({ text, result }, null, 2), "application/json");
                setOpen(false);
              }}
            >
              <FileJson className="size-4" strokeWidth={1.5} /> Raw result (.json)
            </button>
            <button
              role="menuitem"
              type="button"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-gray-50"
              onClick={() => {
                setOpen(false);
                setTimeout(() => window.print(), 50);
              }}
            >
              <Printer className="size-4" strokeWidth={1.5} /> Print or save as PDF
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
