// Hook for the source-check engine (package "source-check", mounted by the
// engine at /v1/source-check, reached at /api/engine/source-check/...).
// The foundation only calls the endpoints and renders the documented shapes;
// the package agent builds the engine side. When the router is not loaded,
// every call returns { available: false } and the UI shows a neutral state.

import { engineFetch, errorMessage, loadedFeatures } from "./engine";

export const SOURCE_CHECK_KEY = "source-check";

export interface CitationReference {
  raw: string;
  fields?: Record<string, unknown>;
  /** for example "verified", "partial", "not_found", "could_not_check" */
  status: string;
  field_matches?: Record<string, string>;
  best_match?: { title?: string; url?: string; doi?: string; authors?: string[]; year?: number | string; [k: string]: unknown } | null;
  retracted?: boolean;
  start?: number;
  end?: number;
}

export interface CitationsResponse {
  references: CitationReference[];
  flagged_sentences?: { start: number; end: number; text?: string; reason?: string; kind?: string }[];
}

export interface ClaimEvidence {
  title?: string;
  url?: string;
  snippet?: string;
  source?: string;
  stance?: string;
  [k: string]: unknown;
}

export interface Claim {
  start: number;
  end: number;
  claim: string;
  /** "Support" | "Conflict" | "No clear answer" */
  verdict: string;
  evidence?: ClaimEvidence[];
}

export interface ClaimsResponse {
  claims: Claim[];
}

export interface PlagiarismResponse {
  similarity: number;
  matched_words: number;
  passages: { start: number; end: number; source_id: string; score?: number }[];
  sources: {
    id: string;
    url: string;
    title?: string;
    publisher?: string;
    excerpt?: string;
    matched_words?: number;
    csl?: unknown;
  }[];
  missing_citations?: { start: number; end: number; kind: string }[];
}

export interface SourceCheckResult {
  available: boolean;
  citations?: CitationsResponse;
  claims?: ClaimsResponse;
  errors: string[];
}

export async function sourceCheckAvailable(): Promise<boolean> {
  return (await loadedFeatures()).has(SOURCE_CHECK_KEY);
}

/** Hallucination check: citations and claims in parallel. */
export async function runSourceCheck(text: string, signal?: AbortSignal): Promise<SourceCheckResult> {
  if (!(await sourceCheckAvailable())) return { available: false, errors: [] };
  const [c, k] = await Promise.allSettled([
    engineFetch<CitationsResponse>(`${SOURCE_CHECK_KEY}/citations`, { method: "POST", json: { text }, signal }),
    engineFetch<ClaimsResponse>(`${SOURCE_CHECK_KEY}/claims`, { method: "POST", json: { text }, signal }),
  ]);
  const errors: string[] = [];
  if (c.status === "rejected") errors.push(`Citations: ${errorMessage(c.reason)}`);
  if (k.status === "rejected") errors.push(`Claims: ${errorMessage(k.reason)}`);
  return {
    available: true,
    citations: c.status === "fulfilled" ? c.value : undefined,
    claims: k.status === "fulfilled" ? k.value : undefined,
    errors,
  };
}

/** Plagiarism check. Returns null when the router is not loaded. */
export async function runPlagiarism(text: string, signal?: AbortSignal): Promise<PlagiarismResponse | null> {
  if (!(await sourceCheckAvailable())) return null;
  return engineFetch<PlagiarismResponse>(`${SOURCE_CHECK_KEY}/plagiarism`, { method: "POST", json: { text }, signal });
}
