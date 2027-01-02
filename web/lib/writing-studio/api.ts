"use client";

// Browser client for the writing-studio engine router (/api/engine/writing-studio/* -> /v1/writing-studio/*).

import { dailyLimitMessage, ENGINE_BASE, engineFetch, gateAction, loadedFeatures, reportEngineError } from "@/lib/scan/engine";
import { isHostedClient, spending } from "@/lib/publik/client";
import { EngineError } from "@/lib/scan/types";
import { codePointToUtf16 } from "@/lib/scan/offsets";
import type {
  AlternativesResponse,
  EngineSuggestion,
  ProofreadPart,
  ReplayRecord,
  ReplaySummary,
  ReviewResult,
  Reviewer,
  Suggestion,
  VocabListResponse,
  VocabResponse,
  WritingStats,
} from "./types";

export const WS_KEY = "writing-studio";
const P = WS_KEY;

export async function studioAvailable(): Promise<boolean> {
  return (await loadedFeatures()).has(WS_KEY);
}

let modelName: Promise<string | null> | null = null;

/** Name of the local model that answers chat questions (from GET /info). Null when the engine does not say. */
export function studioModel(): Promise<string | null> {
  modelName ??= engineFetch<{ llm?: { default_model?: string } }>(`${P}/info`)
    .then((r) => r.llm?.default_model || null)
    .catch(() => {
      modelName = null;
      return null;
    });
  return modelName;
}

async function errorFrom(res: Response): Promise<EngineError> {
  const body = await res.json().catch(() => null);
  const e = body?.error;
  reportEngineError(res.status, e, "POST");
  return new EngineError(res.status, e?.code || `http_${res.status}`, e?.message || `The engine answered with HTTP ${res.status}.`, e?.details);
}

async function post(path: string, json: unknown, signal?: AbortSignal): Promise<Response> {
  await gateAction("POST");
  let res: Response;
  try {
    res = await fetch(`${ENGINE_BASE}/${P}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(json),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new EngineError(0, "network_error", "GPTHero could not reach the engine.");
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

/** Human message for writing-studio errors (LLM codes included). */
export function studioError(e: unknown): string {
  if (e instanceof EngineError) {
    switch (e.code) {
      case "llm_unavailable":
        return isHostedClient()
          ? "The language model service did not answer. Try again in a minute."
          : "The local language model (Ollama) is not running. Start Ollama and try again.";
      case "llm_model_missing":
        return "The local model is not installed. Run: ollama pull qwen2.5:7b";
      case "llm_timeout":
        return isHostedClient()
          ? "The language model took too long to answer. Try a shorter text."
          : "The local model took too long to answer. Try a shorter text.";
      case "llm_bad_json":
        return isHostedClient()
          ? "The language model returned an answer that GPTHero could not read. Try again."
          : "The local model returned an answer that GPTHero could not read. Try again.";
      case "engine_unreachable":
        return isHostedClient() ? e.message : "The GPTHero engine is not running. Start it with engine/run.sh.";
      case "daily_cap_reached":
        return dailyLimitMessage();
      case "text_too_short":
        return "Enter at least 250 characters.";
      default:
        return e.message;
    }
  }
  if ((e as Error)?.name === "AbortError") return "Stopped.";
  return (e as Error)?.message || "Something went wrong.";
}

export function getStats(text: string, signal?: AbortSignal) {
  return engineFetch<WritingStats>(`${P}/stats`, { method: "POST", json: { text }, signal });
}

/** Convert engine suggestions (code points) to editor suggestions (UTF-16). */
export function fromEngine(text: string, list: EngineSuggestion[], prefix: string): Suggestion[] {
  const f = codePointToUtf16(text);
  return list.map((s, i) => ({
    id: `${prefix}-${i}-${s.start}`,
    start: f(s.start),
    end: f(s.end),
    original: s.original,
    replacement: s.replacement,
    note: s.note,
    group: s.group,
    kind: s.kind === "wordiness" ? "Wordiness" : s.kind.charAt(0).toUpperCase() + s.kind.slice(1),
    source: "llm" as const,
  }));
}

/** Streamed proofread: calls onPart for each pass and chunk. */
export async function proofread(
  text: string,
  onPart: (p: ProofreadPart) => void,
  opts: { focus?: "all" | "grammar" | "clarity"; signal?: AbortSignal } = {},
): Promise<void> {
  await spending(async () => {
    const res = await post("proofread", { text, stream: true, focus: opts.focus ?? "all" }, opts.signal);
    await readNdjson(res, (obj) => {
      if (obj.error) {
        // a 402 in the middle of a stream (the balance ran out between two chunks)
        reportEngineError(obj.error.code === "insufficient_credit" ? 402 : 502, obj.error, "POST");
        throw new EngineError(502, obj.error.code || "llm_error", obj.error.message || "Proofread failed.");
      }
      if (obj.suggestions) onPart(obj as ProofreadPart);
    });
  });
}

async function readNdjson(res: Response, onLine: (obj: Record<string, any>) => void) {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onLine(JSON.parse(line));
    }
  }
  if (buf.trim()) onLine(JSON.parse(buf));
}

/** Stream a text answer; calls onText with the full text so far. Returns the final text. */
export function streamText(path: string, json: unknown, onText: (t: string) => void, signal?: AbortSignal): Promise<string> {
  return spending(() => readText(path, json, onText, signal));
}

async function readText(path: string, json: unknown, onText: (t: string) => void, signal?: AbortSignal): Promise<string> {
  const res = await post(path, json, signal);
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
    onText(out);
  }
  out += dec.decode();
  onText(out);
  return out;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export function askEditor(
  args: { text: string; question: string; selection?: { start: number; end: number; text: string } | null; history?: ChatTurn[] },
  onText: (t: string) => void,
  signal?: AbortSignal,
) {
  return streamText("chat", { ...args, selection: args.selection ?? undefined }, onText, signal);
}

/* ---------------------------------------------------------------- vocab */

export function findVocab(text: string, signal?: AbortSignal) {
  return engineFetch<VocabResponse>(`${P}/vocab`, { method: "POST", json: { text }, signal });
}

export function vocabList(params: { q?: string; band?: string; limit?: number; offset?: number; source?: string }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  return engineFetch<VocabListResponse>(`${P}/vocab/list?${qs}`);
}

export function vocabAlternatives(phrase: string, sentence: string, signal?: AbortSignal) {
  return engineFetch<AlternativesResponse>(`${P}/vocab/alternatives`, { method: "POST", json: { phrase, sentence }, signal });
}

/* ---------------------------------------------------------------- review */

export function listTemplates() {
  return engineFetch<{ templates: Reviewer[]; categories: string[] }>(`${P}/templates`);
}

export function runReview(args: { text: string; template_id?: string; reviewer?: Reviewer }, signal?: AbortSignal) {
  return engineFetch<ReviewResult>(`${P}/review`, { method: "POST", json: args, signal });
}

export function generateReviewer(
  args: { description: string; rubric_text?: string; tone?: string; grade_level?: string; name?: string },
  signal?: AbortSignal,
) {
  return engineFetch<{ reviewer: Reviewer; model: string; seconds: number }>(`${P}/reviewers/generate`, {
    method: "POST",
    json: args,
    signal,
  });
}

export function saveReviewer(reviewer: Reviewer) {
  return engineFetch<Reviewer>(`${P}/reviewers`, { method: "POST", json: reviewer });
}

export function listReviewers() {
  return engineFetch<{ reviewers: Reviewer[] }>(`${P}/reviewers`);
}

export function getReviewer(id: string) {
  return engineFetch<Reviewer>(`${P}/reviewers/${encodeURIComponent(id)}`);
}

export function deleteReviewer(id: string) {
  return engineFetch<{ ok: boolean }>(`${P}/reviewers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/* ---------------------------------------------------------------- replays */

export function saveReplay(rec: Partial<ReplayRecord> & { id?: string }) {
  if (rec.id) return engineFetch<ReplaySummary>(`${P}/replays/${encodeURIComponent(rec.id)}`, { method: "PUT", json: rec });
  return engineFetch<ReplaySummary>(`${P}/replays`, { method: "POST", json: rec });
}

export function listReplays() {
  return engineFetch<{ replays: ReplaySummary[] }>(`${P}/replays`);
}

export function getReplay(id: string) {
  return engineFetch<ReplayRecord>(`${P}/replays/${encodeURIComponent(id)}`);
}

export function deleteReplay(id: string) {
  return engineFetch<{ ok: boolean }>(`${P}/replays/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function replayDigest(id: string) {
  return engineFetch<Record<string, unknown>>(`${P}/replays/${encodeURIComponent(id)}/digest`);
}

export function investigate(
  id: string,
  args: { question: string; history?: ChatTurn[]; analysis?: unknown },
  onText: (t: string) => void,
  signal?: AbortSignal,
) {
  return streamText(`replays/${encodeURIComponent(id)}/investigate`, args, onText, signal);
}
