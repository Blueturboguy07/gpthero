// Hook for the source-check engine (package "source-check", mounted by the
// engine at /v1/source-check, reached at /api/engine/source-check/...).
// The foundation only calls the endpoints and renders the documented shapes;
// the package agent builds the engine side. When the router is not loaded,
// every call returns { available: false } and the UI shows a neutral state.

import { engineFetch, loadedFeatures } from "./engine";

export const SOURCE_CHECK_KEY = "source-check";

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

export async function sourceCheckAvailable(): Promise<boolean> {
  return (await loadedFeatures()).has(SOURCE_CHECK_KEY);
}

/** Plagiarism check. Returns null when the router is not loaded. */
export async function runPlagiarism(text: string, signal?: AbortSignal): Promise<PlagiarismResponse | null> {
  if (!(await sourceCheckAvailable())) return null;
  return engineFetch<PlagiarismResponse>(`${SOURCE_CHECK_KEY}/plagiarism`, { method: "POST", json: { text }, signal });
}
