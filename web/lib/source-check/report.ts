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

const STATUS_WORD: Record<string, string> = {
  verified: "Verified",
  partial: "Partly matches",
  mismatch: "Details do not match",
  not_found: "No record found",
  could_not_check: "Could not check",
};

export function hallucinationReport(cit: CitationsResult | undefined, clm: ClaimsResult | undefined): string {
  const out: string[] = ["GPTHero source check report", `Date: ${today()}`, ""];
  if (cit) {
    const s = cit.summary;
    out.push(`Bibliography: ${s.verified ?? 0} of ${s.total ?? cit.references.length} references verified`);
    cit.references.forEach((r, i) => {
      out.push(`${i + 1}. [${STATUS_WORD[r.status] || r.status}${r.retracted ? ", RETRACTED" : ""}] ${r.raw}`);
      if (r.note) out.push(`   ${r.note}`);
    });
    if (cit.flagged_sentences.length) {
      out.push("", "Sentences with a citation problem");
      for (const f of cit.flagged_sentences) out.push(`- "${f.text}"`, `  ${f.reason}`);
    }
    out.push("");
  }
  if (clm) {
    out.push("Claims");
    for (const c of clm.claims) {
      out.push(`- [${c.verdict}] ${c.claim}`);
      if (c.explanation) out.push(`  ${c.explanation}`);
      for (const e of c.evidence.slice(0, 3)) out.push(`  Evidence: ${e.title || e.source}${e.url ? ` (${e.url})` : ""}`);
    }
  }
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
