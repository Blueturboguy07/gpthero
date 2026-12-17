"use client";

// Client store for source-check jobs (plagiarism, citations, claims, source finder).
// A job is keyed by its kind and a hash of its input, so a page and a result tab that check the same
// text share one request. Finished jobs are kept in sessionStorage (reload-safe, this tab only).

import { useSyncExternalStore } from "react";
import { detect, engineFetch, errorMessage } from "@/lib/scan/engine";
import type { DetectResult } from "@/lib/scan/types";
import type { CitationsResult, ClaimsResult, PlagiarismResult, SourcesResult } from "./types";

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
export const citationsKey = (text: string) => `cit:${hashText(text)}`;
export const claimsKey = (text: string) => `clm:${hashText(text)}`;
export const sourcesKey = (claim: string) => `src:${hashText(claim.trim())}`;

export function startPlagiarism(text: string, force = false) {
  return runJob<PlagiarismResult>(
    plagiarismKey(text),
    () => engineFetch<PlagiarismResult>(`${BASE}/plagiarism`, { method: "POST", json: { text } }),
    force,
  );
}

export function startCitations(text: string, force = false) {
  return runJob<CitationsResult>(
    citationsKey(text),
    () => engineFetch<CitationsResult>(`${BASE}/citations`, { method: "POST", json: { text } }),
    force,
  );
}

export function startClaims(text: string, force = false) {
  return runJob<ClaimsResult>(
    claimsKey(text),
    () => engineFetch<ClaimsResult>(`${BASE}/claims`, { method: "POST", json: { text } }),
    force,
  );
}

/** Hallucination check = bibliography scan + claim check, in parallel. */
export function startHallucination(text: string, force = false) {
  return Promise.all([startCitations(text, force), startClaims(text, force)]);
}

// The source finder asks the local language model once per claim. Two claims at a time keep the
// model queue short, so the first results show early.
const SOURCE_SLOTS = 2;
let sourceActive = 0;
const sourceWaiting: (() => void)[] = [];

function inSourceSlot<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const go = () => {
      sourceActive++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          sourceActive--;
          sourceWaiting.shift()?.();
        });
    };
    if (sourceActive < SOURCE_SLOTS) go();
    else sourceWaiting.push(go);
  });
}

/** `context` = the sentences before the claim; the engine uses it for claims such as "These changes ...". */
export function startSources(claim: string, force = false, context = "") {
  return runJob<SourcesResult>(
    sourcesKey(claim),
    () =>
      inSourceSlot(() =>
        engineFetch<SourcesResult>(`${BASE}/sources`, { method: "POST", json: context ? { claim, context } : { claim } }),
      ),
    force,
  );
}

/** The last one or two sentences before `start` (at most 400 characters). */
export function contextBefore(text: string, start: number): string {
  const before = text.slice(Math.max(0, start - 600), start).trim();
  const sentences = before.split(/(?<=[.!?])\s+/).filter((x) => x.trim());
  let out = "";
  for (let i = sentences.length - 1; i >= 0 && i >= sentences.length - 2; i--) {
    const next = sentences[i] + (out ? " " + out : "");
    if (next.length > 400) break;
    out = next;
  }
  return out;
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
/* "Get relevant sources": claims handed from the plagiarism result     */
/* ------------------------------------------------------------------ */

export interface RequestedClaim {
  start: number;
  end: number;
  text: string;
  claim: string;
  reason?: string;
  /** sentences before the claim (see contextBefore) */
  context?: string;
}

const requests = new Map<string, RequestedClaim[]>();
const EMPTY: RequestedClaim[] = [];

export function requestSources(text: string, claims: RequestedClaim[]) {
  requests.set(hashText(text), claims);
  try {
    sessionStorage.setItem(`${PREFIX}req:${hashText(text)}`, JSON.stringify(claims));
  } catch {
    /* ignore */
  }
  emit();
  for (const c of claims) void startSources(c.claim, false, c.context);
}

function getRequests(text: string): RequestedClaim[] {
  const k = hashText(text);
  let r = requests.get(k);
  if (!r && typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(`${PREFIX}req:${k}`);
      if (raw) {
        r = JSON.parse(raw) as RequestedClaim[];
        requests.set(k, r);
      }
    } catch {
      /* ignore */
    }
  }
  return r || EMPTY;
}

export function useRequestedClaims(text: string): RequestedClaim[] {
  return useSyncExternalStore(
    subscribe,
    () => getRequests(text),
    () => EMPTY,
  );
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

export function saveDoc(kind: "plagiarism" | "hallucination", text: string) {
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

export function loadDoc(kind: "plagiarism" | "hallucination"): ScDoc | null {
  try {
    const raw = sessionStorage.getItem(`${PREFIX}doc:${kind}`);
    return raw ? (JSON.parse(raw) as ScDoc) : null;
  } catch {
    return null;
  }
}

function getDoc(kind: "plagiarism" | "hallucination"): ScDoc | null {
  if (!docs.has(kind)) docs.set(kind, loadDoc(kind));
  return docs.get(kind) ?? null;
}

/** The document of a result page: undefined during server rendering, null when there is none. */
export function useDoc(kind: "plagiarism" | "hallucination"): ScDoc | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => getDoc(kind),
    () => undefined,
  );
}
