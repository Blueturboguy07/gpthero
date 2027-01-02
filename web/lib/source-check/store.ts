"use client";

// Client store for source-check jobs (plagiarism, citations, claims, source finder).
// A job is keyed by its kind and a hash of its input, so a page and a result tab that check the same
// text share one request. Finished jobs are kept in sessionStorage (reload-safe, this tab only).

import { useSyncExternalStore } from "react";
import { onSignOut } from "@/lib/publik/signed-out";
import { detect, engineFetch, errorMessage } from "@/lib/scan/engine";
import type { DetectResult } from "@/lib/scan/types";
import type { PlagiarismResult } from "./types";

export interface JobState<T> {
  status: "idle" | "running" | "done" | "error";
  data?: T;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

const IDLE: JobState<never> = Object.freeze({ status: "idle" }) as JobState<never>;
const PREFIX = "litmus:sc:";
const jobs = new Map<string, JobState<unknown>>();
const inflight = new Map<string, Promise<JobState<unknown>>>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** FNV-1a hash of a string (stable, fast, not cryptographic). */
export function hashText(t: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + t.length.toString(36);
}

function readStored(key: string): JobState<unknown> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as JobState<unknown>) : null;
  } catch {
    return null;
  }
}

function store(key: string, s: JobState<unknown>) {
  jobs.set(key, s);
  if (s.status === "done" && typeof window !== "undefined") {
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(s));
    } catch {
      /* storage full: keep it in memory */
    }
  }
  emit();
}

export function getJob<T>(key: string | null): JobState<T> {
  if (!key) return IDLE;
  let s = jobs.get(key);
  if (!s) {
    const stored = readStored(key);
    if (stored && stored.status === "done") {
      jobs.set(key, stored);
      s = stored;
    }
  }
  return (s as JobState<T>) || IDLE;
}

export function runJob<T>(key: string, fn: () => Promise<T>, force = false): Promise<JobState<T>> {
  const cur = getJob<T>(key);
  if (!force && cur.status === "done") return Promise.resolve(cur);
  const running = inflight.get(key);
  if (running) return running as Promise<JobState<T>>;
  const startedAt = Date.now();
  store(key, { status: "running", startedAt });
  const p = fn()
    .then((data) => {
      const s: JobState<T> = { status: "done", data, startedAt, finishedAt: Date.now() };
      store(key, s);
      return s;
    })
    .catch((e) => {
      const s: JobState<T> = { status: "error", error: errorMessage(e), startedAt, finishedAt: Date.now() };
      store(key, s);
      return s;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p as Promise<JobState<unknown>>);
  return p;
}

export function useJob<T>(key: string | null): JobState<T> {
  return useSyncExternalStore(
    subscribe,
    () => getJob<T>(key),
    () => IDLE,
  );
}

/* ------------------------------------------------------------------ */
/* Engine calls                                                        */
/* ------------------------------------------------------------------ */

const BASE = "source-check";

export const plagiarismKey = (text: string) => `plag:${hashText(text)}`;

export function startPlagiarism(text: string, force = false) {
  return runJob<PlagiarismResult>(
    plagiarismKey(text),
    () => engineFetch<PlagiarismResult>(`${BASE}/plagiarism`, { method: "POST", json: { text } }),
    force,
  );
}

/** AI detection of the same text, for the "Advanced" tab of the source-check result pages. */
export const aiKey = (text: string) => `ai:${hashText(text)}`;
export function startAi(text: string, force = false) {
  return runJob<DetectResult>(aiKey(text), () => detect(text), force);
}

/** Seed the store with a result that came from elsewhere (for example the scanner card hook). */
export function seedJob<T>(key: string, data: T) {
  if (getJob(key).status === "done") return;
  store(key, { status: "done", data, startedAt: Date.now(), finishedAt: Date.now() });
}

/* ------------------------------------------------------------------ */
/* Document hand-off between a landing page and its result page         */
/* ------------------------------------------------------------------ */

export interface ScDoc {
  text: string;
  title: string;
  at: number;
}

const docs = new Map<string, ScDoc | null>();

export function saveDoc(kind: "plagiarism", text: string) {
  const title = text.trim().split(/\s+/).slice(0, 6).join(" ") || "Untitled document";
  const doc: ScDoc = { text, title: title.length > 48 ? title.slice(0, 48) + "..." : title, at: Date.now() };
  try {
    sessionStorage.setItem(`${PREFIX}doc:${kind}`, JSON.stringify(doc));
  } catch {
    /* ignore */
  }
  docs.set(kind, doc);
  emit();
  return doc;
}

export function loadDoc(kind: "plagiarism"): ScDoc | null {
  try {
    const raw = sessionStorage.getItem(`${PREFIX}doc:${kind}`);
    return raw ? (JSON.parse(raw) as ScDoc) : null;
  } catch {
    return null;
  }
}

function getDoc(kind: "plagiarism"): ScDoc | null {
  if (!docs.has(kind)) docs.set(kind, loadDoc(kind));
  return docs.get(kind) ?? null;
}

/** Sign-out: the checked texts and their results go out of this tab. */
export function clearChecks() {
  jobs.clear();
  docs.clear();
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch {
    /* blocked: nothing was stored */
  }
  emit();
}
onSignOut(clearChecks);

/** The document of a result page: undefined during server rendering, null when there is none. */
export function useDoc(kind: "plagiarism"): ScDoc | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => getDoc(kind),
    () => undefined,
  );
}
