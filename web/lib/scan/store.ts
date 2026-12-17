"use client";

// A tiny client store for the current scan. The in-flight request lives in
// module memory, so it survives the client-side move from the scanner card to
// /scan. The finished scan is also kept in sessionStorage (reload-safe).

import { useSyncExternalStore } from "react";
import { detect, errorMessage } from "./engine";
import { recordScan, type InputKind, type SourceAnswer } from "./labels";
import { runSourceCheck, type SourceCheckResult } from "./source-check";
import type { DetectResult } from "./types";
import { EngineError } from "./types";

export type ScanKind = "ai" | "hallucination";

export interface ScanRecord {
  id: string;
  kind: ScanKind;
  title: string;
  text: string;
  status: "running" | "done" | "error";
  startedAt: number;
  finishedAt?: number;
  result?: DetectResult;
  sourceCheck?: SourceCheckResult;
  error?: { code: string; message: string };
  /** the scan that this one re-scans (edit pair in the labels store) */
  parentId?: string;
  /** the before-verdict answer from the scanner card ("who wrote this text?"), if any */
  answer?: SourceAnswer | null;
}

const KEY = "litmus:current-scan";
let current: ScanRecord | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function persist() {
  try {
    if (current && current.status !== "running") sessionStorage.setItem(KEY, JSON.stringify(current));
    if (current && current.status === "running")
      sessionStorage.setItem(KEY, JSON.stringify({ ...current, result: undefined }));
  } catch {
    /* storage full or blocked: keep it in memory only */
  }
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) current = JSON.parse(raw) as ScanRecord;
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
 * `answer` is read when the AI result arrives (the user may answer while the scan runs). A finished AI scan
 * is recorded in the labels store, fire and forget (lib/scan/labels.ts): it never delays the result.
 */
export async function startScan(opts: {
  text: string;
  title?: string;
  kind?: ScanKind;
  parentId?: string;
  inputKind?: InputKind;
  answer?: () => SourceAnswer | null;
}): Promise<ScanRecord> {
  load();
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const id = `${Date.now().toString(36)}-${(++seq).toString(36)}`;
  const kind = opts.kind || "ai";
  const base: ScanRecord = {
    id,
    kind,
    title: opts.title || "Untitled document",
    text: opts.text,
    status: "running",
    startedAt: Date.now(),
    ...(opts.parentId ? { parentId: opts.parentId } : {}),
  };
  set(base);
  try {
    if (kind === "ai") {
      const result = await detect(opts.text, signal);
      if (current?.id !== id) return current!;
      const answer = opts.parentId ? null : (opts.answer?.() ?? null);
      set({ ...base, status: "done", result, finishedAt: Date.now(), answer });
      recordScan({
        scanId: id,
        parentId: opts.parentId,
        surface: "scan_page",
        inputKind: opts.parentId ? "rescan" : opts.inputKind || "paste",
        text: opts.text,
        result,
        answer,
      });
    } else {
      const sourceCheck = await runSourceCheck(opts.text, signal);
      if (current?.id !== id) return current!;
      set({ ...base, status: "done", sourceCheck, finishedAt: Date.now() });
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return current!;
    const code = e instanceof EngineError ? e.code : "error";
    set({ ...base, status: "error", error: { code, message: errorMessage(e) }, finishedAt: Date.now() });
  }
  return current!;
}

/** The F3 "Undo" on the AI tab removed the answer of the current scan. */
export function clearAnswer(id: string) {
  load();
  if (current?.id === id && current.answer) set({ ...current, answer: null });
}

/** Re-run the scan of a page that was reloaded while a scan was running. */
export function resumeIfNeeded() {
  load();
  if (current && current.status === "running" && !controller) {
    void startScan({ text: current.text, title: current.title, kind: current.kind });
  }
}

export function useScan(): ScanRecord | null {
  return useSyncExternalStore(
    subscribe,
    () => getScan(),
    () => null,
  );
}
