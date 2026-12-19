// Plain-text reports for "Copy report" and "Export" in the source-check result tabs.

import type { CitationsResult, ClaimsResult, PlagiarismResult } from "./types";

const pct = (v: number) => `${Math.round((v <= 1 ? v * 100 : v) || 0)}%`;
const today = () => new Date().toISOString().slice(0, 10);

export function plagiarismReport(text: string, d: PlagiarismResult): string {
  const out: string[] = [];
  out.push("GPTHero plagiarism report", `Date: ${today()}`, "");
  out.push(`Similarity: ${pct(d.similarity)} (${d.matched_words} of ${d.total_words} words matched online sources)`, "");
  if (d.sources.length) {
    out.push("Sources");
    d.sources.forEach((s, i) => {
      out.push(`[${i + 1}] ${s.title || s.url}`, `    ${s.url}`, `    ${s.matched_words} words matched`);
    });
    out.push("");
  }
  if (d.passages.length) {
    out.push("Matched passages");
    const n = new Map(d.sources.map((s, i) => [s.id, i + 1]));
    for (const p of d.passages) out.push(`[${n.get(p.source_id) ?? "?"}] "${text.slice(p.start, p.end)}"`);
    out.push("");
  }
  if (d.missing_citations.length) {
    out.push("Sentences missing citations");
    for (const m of d.missing_citations) out.push(`- "${m.text}"`, `  ${m.reason}`);
    out.push("");
  }
  out.push(`Checked ${d.meta.queries ?? 0} search phrases and read ${d.meta.pages_read ?? 0} pages.`);
  for (const note of d.meta.notes || []) out.push(`Note: ${note}`);
  return out.join("\n");
}

export function downloadText(name: string, body: string) {
  const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
