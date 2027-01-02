"use client";

// A tiny client store for the current scan. The in-flight request lives in
// module memory, so it survives the client-side move from the scanner card to
// /scan. The finished scan is also kept in sessionStorage (reload-safe).

import { useSyncExternalStore } from "react";
import { onSignOut } from "@/lib/publik/signed-out";
import { askChance, isAsked } from "./ask-rule";
import { detect, errorMessage } from "./engine";
import { countText, labelPrefs, recordScan, type InputKind, type SourceAnswer } from "./labels";
import type { DetectResult } from "./types";
import { EngineError } from "./types";

/** "humanizer" scans run the same detection as "ai" scans. With `humanize`, a rewrite starts after it. */
export type ScanKind = "ai" | "humanizer";

/** Old stored scans can hold a kind that no longer exists (for example "hallucination"): read it as "ai". */
function normalizeKind(kind: unknown): ScanKind {
  return kind === "humanizer" ? "humanizer" : "ai";
}

export interface ScanRecord {
  id: string;
  kind: ScanKind;
  title: string;
  text: string;
  status: "running" | "done" | "error";
  startedAt: number;
  finishedAt?: number;
  result?: DetectResult;
  error?: { code: string; message: string };
  /** the scan that this one re-scans (edit pair in the labels store) */
  parentId?: string;
  /** the answer "who wrote this text?" of this scan, if any */
  answer?: SourceAnswer | null;
  /** how the text came in (paste, upload, example); kept for the labels record that waits for the answer */
  inputKind?: InputKind;
  /**
   * "pending": /scan asks "who wrote this text?" 2.5 s after the result; the labels record waits for the answer
   * (answerScan). "done": the question was answered (or not needed). Absent: the scan asks nothing.
   */
  ask?: "pending" | "done";
  /** p_ask of the answer of this scan (only with `ask`) */
  pAsk?: number;
  /** "Humanize" was pressed on the scanner card, and the rewrite did not start yet (takeHumanize) */
  humanize?: boolean;
  /** "Scan this version": the scan whose rewrite gave this text (scanBack) */
  back?: ScanRecord;
  /** the answer of the second step of the dialog ("Share this result to improve GPTHero?"), this scan only */
  shared?: "yes" | "no";
}

const KEY = "litmus:current-scan";
let current: ScanRecord | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function persist() {
  if (!current) return;
  const scan = current.status === "running" ? { ...current, result: undefined } : current;
  for (const s of [scan, { ...scan, back: undefined }]) {
    try {
      return sessionStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* storage full: once more without the way back. Full or blocked: keep it in memory only */
    }
  }
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const rec = JSON.parse(raw) as ScanRecord;
      current = { ...rec, kind: normalizeKind(rec.kind) };
    }
  } catch {
    current = null;
  }
}

function set(next: ScanRecord) {
  current = next;
  persist();
  emit();
}

export function getScan(): ScanRecord | null {
  load();
  return current;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let seq = 0;
let controller: AbortController | null = null;

/**
 * Start a scan. Resolves with the finished record (also on error).
 * `answer` (optional, before the verdict) is read when the AI result arrives. A finished AI scan is recorded in
 * the labels store, fire and forget (lib/scan/labels.ts): it never delays the result. A first scan of kind "ai"
 * without an answer counts as one text. Some texts (lib/scan/ask-rule.ts) get `ask: "pending"` (none when "Ask me
 * who wrote my texts" is off): /scan asks the question after the result, and the record goes to the store with the
 * answer (answerScan). Each other scan sends its record at once, without an answer.
 */
export async function startScan(opts: {
  text: string;
  title?: string;
  kind?: ScanKind;
  parentId?: string;
  inputKind?: InputKind;
  answer?: () => SourceAnswer | null;
  /** /scan starts the rewrite when the result is there */
  humanize?: boolean;
  /** the scan to go back to (scanBack). A re-scan of a version keeps it. */
  back?: ScanRecord;
}): Promise<ScanRecord> {
  load();
  const back = opts.back ?? (opts.parentId && opts.parentId === current?.id ? current.back : undefined);
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const id = `${Date.now().toString(36)}-${(++seq).toString(36)}`;
  const kind = normalizeKind(opts.kind);
  const base: ScanRecord = {
    id,
    kind,
    title: opts.title || "Untitled document",
    text: opts.text,
    status: "running",
    startedAt: Date.now(),
    ...(opts.parentId ? { parentId: opts.parentId } : {}),
    ...(opts.humanize ? { humanize: true } : {}),
    ...(back ? { back } : {}),
  };
  set(base);
  try {
    {
      const result = await detect(opts.text, signal);
      if (current?.id !== id) return current!;
      const answer = opts.parentId ? null : (opts.answer?.() ?? null);
      const inputKind: InputKind = opts.parentId ? "rescan" : opts.inputKind || "paste";
      const fresh = kind === "ai" && !opts.parentId && !answer;
      // Count also while the question is off, so that the number stays true.
      const textNo = fresh ? countText() : 0;
      const ask = fresh && isAsked(textNo) && !labelPrefs().asksOff;
      const asking = ask ? { ask: "pending" as const, pAsk: askChance(textNo) } : {};
      set({ ...base, status: "done", result, finishedAt: Date.now(), answer, inputKind, ...asking });
      if (!ask)
        recordScan({
          scanId: id,
          parentId: opts.parentId,
          surface: "scan_page",
          inputKind,
          text: opts.text,
          result,
          answer,
        });
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return current!;
    const code = e instanceof EngineError ? e.code : "error";
    // A page that reloads ends its requests as a network error. It is gone before this wait ends, so the stored scan
    // stays "running" and goes on after the reload (resumeIfNeeded).
    if (code === "network_error") await new Promise((r) => setTimeout(r, 300));
    if (current?.id !== id) return current!;
    set({ ...base, status: "error", error: { code, message: errorMessage(e) }, finishedAt: Date.now() });
  }
  return current!;
}

/**
 * The answer of the question after the result (null: the question did not show, for example because it was
 * turned off). Sends the waiting labels record with the answer, once per scan.
 */
export function answerScan(id: string, given: SourceAnswer | null) {
  load();
  if (current?.id !== id || current.ask !== "pending" || !current.result) return;
  const answer = given && { ...given, p_ask: current.pAsk ?? 1 };
  set({ ...current, ask: "done", answer });
  recordScan({
    scanId: id,
    surface: "scan_page",
    inputKind: current.inputKind || "paste",
    text: current.text,
    result: current.result,
    answer,
  });
}

/** The second step of the dialog ("Share this result?") was answered for this scan. */
export function markShared(id: string, choice: "yes" | "no") {
  load();
  if (current?.id === id && !current.shared) set({ ...current, shared: choice });
}

/** The dialog after the result still has a step for this scan: the question, or the share step after an answer. */
export function dialogStep(s: ScanRecord | null): "who" | "share" | null {
  if (!s || s.status !== "done" || !s.result) return null;
  if (s.ask === "pending") return "who";
  if (s.ask === "done" && s.answer?.value && s.answer.wording_version === "after-v1" && !s.shared) return "share";
  return null;
}

/** The F3 "Undo" on the AI tab removed the answer of the current scan. */
export function clearAnswer(id: string) {
  load();
  if (current?.id === id && current.answer) set({ ...current, answer: null });
}

/** The finished scan whose "Humanize" press waits for its rewrite. One press gives it one time, also after a reload. */
export function takeHumanize(): ScanRecord | null {
  load();
  if (!current?.humanize || current.status !== "done" || !current.result) return null;
  set({ ...current, humanize: undefined });
  return current;
}

/** Re-run the scan of a page that was reloaded while a scan was running. */
export function resumeIfNeeded() {
  load();
  if (current && current.status === "running" && !controller) {
    void startScan({ text: current.text, title: current.title, kind: current.kind, parentId: current.parentId, humanize: current.humanize, back: current.back });
  }
}

/** From "Scan this version" back to the scan with the versions. Its result is still here, so nothing runs again. */
export function scanBack() {
  load();
  if (current?.back) set(current.back);
}

/** Sign-out: the next person in this tab must not see the text. A scan in flight ends. */
export function clearScan() {
  controller?.abort();
  controller = null;
  current = null;
  loaded = true;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* blocked: nothing was stored */
  }
  emit();
}
onSignOut(clearScan);

export function useScan(): ScanRecord | null {
  return useSyncExternalStore(
    subscribe,
    () => getScan(),
    () => null,
  );
}
