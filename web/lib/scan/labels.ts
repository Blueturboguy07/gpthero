"use client";

// Client of the local training store (engine/features/labels, docs/ENGINE.md "Labels store").
// Every call goes through /api/engine/labels/* with a 2-second timeout. A label call never blocks or
// slows a scan: scan records and ratings are "fire and forget" and their errors are swallowed.
// The browser keeps a random install id, the question switch, the Skip pause and the consent-card
// state in localStorage (keys litmus:labels:*). The engine stores only SHA-256(salt + install id).

import { useEffect, useSyncExternalStore } from "react";
import { isHostedClient } from "@/lib/publik/client";
import aiTools from "./ai-tools.json";
import { textCounter } from "./ask-rule";
import type { DetectResult } from "./types";

export type SourceValue = "self" | "ai" | "mixed" | "not_mine";
export type EditLevel = "none" | "light" | "heavy";
export type ConsentScope = "train" | "declined" | null;
export type RatingValue = "right" | "wrong" | "cleared";
export type RatingReason = "ai_but_mine" | "human_but_ai" | "sentences_wrong" | "percent_wrong" | "other";
export type LabelSurface = "scan_page" | "dashboard";
export type InputKind = "paste" | "upload" | "example" | "rescan" | "editor";

/**
 * The answer "who wrote this text?" that goes with a scan (the design notes section 4.2).
 * "row-v1": the old optional row on the scanner card, before the verdict (verdict_visible 0).
 * "after-v1": the required dialog on /scan, 2.5 s after the result shows (verdict_visible 1). The engine never
 * keeps the text for an answer given after the verdict (engine/features/labels/store.py), so consent does not apply.
 */
export interface SourceAnswer {
  value: SourceValue | null;
  ai_tool: string | null;
  edit_level: EditLevel | null;
  /** ms from the first render of the question to the tap */
  answer_ms: number | null;
  /** 0: asked before the result page opened; 1: asked while the result shows */
  verdict_visible: 0 | 1;
  ask_mode: "row";
  /** share of texts like this one that get the question (lib/scan/ask-rule.ts) */
  p_ask: number;
  wording_version: "row-v1" | "after-v1";
  order_variant: "fixed";
  skips_before: number;
  skipped: boolean;
  paused: boolean;
  consent_shown: boolean;
}

export const SOURCE_OPTIONS: { value: SourceValue; label: string; tooltip?: string }[] = [
  { value: "self", label: "I wrote it" },
  { value: "ai", label: "An AI tool wrote it" },
  { value: "mixed", label: "Part me, part AI", tooltip: "You wrote some parts. An AI tool wrote other parts." },
  { value: "not_mine", label: "Someone else / not sure" },
];
export const SOURCE_LABEL: Record<SourceValue, string> = Object.fromEntries(
  SOURCE_OPTIONS.map((o) => [o.value, o.label]),
) as Record<SourceValue, string>;
/** The choices of the dialog after the result ("after-v1"). "Not sure" is a small text button that records "not_mine". */
export const AFTER_OPTIONS: { value: Exclude<SourceValue, "not_mine">; label: string }[] = [
  { value: "ai", label: "Entirely AI" },
  { value: "mixed", label: "Partly AI" },
  { value: "self", label: "Entirely human" },
];
export const NOT_SURE: SourceValue = "not_mine";
const AFTER_LABEL: Record<SourceValue, string> = { ai: "Entirely AI", mixed: "Partly AI", self: "Entirely human", not_mine: "Not sure" };

/** The words of the answer as the person saw them ("You said: ..."). */
export function answerLabel(a: SourceAnswer): string {
  if (!a.value) return "";
  return a.wording_version === "after-v1" ? AFTER_LABEL[a.value] : SOURCE_LABEL[a.value];
}

/** The answer record of the dialog after the result. */
export function afterAnswer(value: SourceValue, answerMs: number | null): SourceAnswer {
  return {
    value,
    ai_tool: null,
    edit_level: null,
    answer_ms: answerMs,
    verdict_visible: 1,
    ask_mode: "row",
    p_ask: 1,
    wording_version: "after-v1",
    order_variant: "fixed",
    skips_before: 0,
    skipped: false,
    paused: false,
    consent_shown: false,
  };
}
export const AI_TOOLS: { value: string; label: string }[] = aiTools.tools;
export const EDIT_OPTIONS: { value: EditLevel; label: string }[] = [
  { value: "none", label: "No" },
  { value: "light", label: "A little" },
  { value: "heavy", label: "A lot" },
];
export const CONSENT_VERSION = "local-2026-12-v1";

const KEYS = {
  install: "litmus:labels:install-id",
  prefs: "litmus:labels:prefs",
  card: "litmus:labels:consent-card",
  /** number of texts with a new AI scan (lib/scan/ask-rule.ts) */
  texts: "litmus:labels:texts",
  /** Test flag: "1" sends every label call to a path that does not exist (proves that scans still work). */
  testBreak: "litmus:labels:test-break",
};
const TIMEOUT_MS = 2000;
const PAUSE_AFTER_SKIPS = 3;
const PAUSE_MS = 7 * 24 * 3600 * 1000;
const REASK_MS = 30 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

function ls(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = ls()?.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as T) } : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    ls()?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: keep it in memory only */
  }
}

function randomId(): string {
  const c = typeof crypto !== "undefined" ? crypto : null;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  c?.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

let memInstall: string | null = null;
/** Random install id (UUID) in localStorage, made on first use. */
export function installId(): string {
  // The hosted version has no training store: the id stays in memory and is never sent.
  const s = isHostedClient() ? null : ls();
  try {
    const have = s?.getItem(KEYS.install);
    if (have) return have;
    const id = randomId();
    s?.setItem(KEYS.install, id);
    if (s) return id;
  } catch {
    /* fall through */
  }
  memInstall ??= randomId();
  return memInstall;
}

export function newRatingId(): string {
  return `rt-${randomId().replace(/-/g, "").slice(0, 16)}`;
}

// ------------------------------------------------------------------ HTTP

export class LabelsError extends Error {}

function basePath(): string {
  return ls()?.getItem(KEYS.testBreak) === "1" ? "/api/engine/labels-test-broken" : "/api/engine/labels";
}

async function call<T>(path: string, init: { method?: string; json?: unknown; query?: Record<string, string> } = {}): Promise<T> {
  // The hosted version has no training store: it would not keep anything (Vercel's disk is temporary), and its
  // consent text speaks of this computer. No scan text and no rating leaves the browser for it.
  if (isHostedClient()) throw new LabelsError("The training store is not part of the hosted version.");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const qs = init.query ? `?${new URLSearchParams(init.query)}` : "";
  try {
    const res = await fetch(`${basePath()}/${path}${qs}`, {
      method: init.method || (init.json !== undefined ? "POST" : "GET"),
      headers: init.json !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      signal: ctrl.signal,
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new LabelsError(body?.error?.message || `The training store answered with HTTP ${res.status}.`);
    return body as T;
  } catch (e) {
    if (e instanceof LabelsError) throw e;
    throw new LabelsError((e as Error).name === "AbortError" ? "The training store did not answer in time." : "The training store did not answer.");
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ question settings (localStorage)

export interface LabelPrefs {
  /** "Never ask me" / Settings > Privacy "Ask me who wrote my texts" off */
  asksOff: boolean;
  /** Skip clicks in a row */
  skips: number;
  /** ms epoch; the row hides until then */
  pausedUntil: number;
  /** pausedUntil is in the future (computed when the prefs are read or changed) */
  paused: boolean;
}
const DEFAULT_PREFS: LabelPrefs = { asksOff: false, skips: 0, pausedUntil: 0, paused: false };
const SERVER_PREFS: LabelPrefs = { asksOff: true, skips: 0, pausedUntil: 0, paused: false };
let prefs: LabelPrefs | null = null;
const prefListeners = new Set<() => void>();

function withPaused(p: LabelPrefs): LabelPrefs {
  return { ...p, paused: p.pausedUntil > Date.now() };
}

function getPrefs(): LabelPrefs {
  prefs ??= withPaused(readJson(KEYS.prefs, DEFAULT_PREFS));
  return prefs;
}

function setPrefs(next: LabelPrefs) {
  prefs = withPaused(next);
  writeJson(KEYS.prefs, { asksOff: prefs.asksOff, skips: prefs.skips, pausedUntil: prefs.pausedUntil });
  for (const l of prefListeners) l();
}

/** The question settings now (outside React). */
export function labelPrefs(): LabelPrefs {
  return getPrefs();
}

function subscribePrefs(fn: () => void) {
  prefListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEYS.prefs) {
      prefs = null;
      fn();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    prefListeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** Question settings. On the server (and before hydration) questions count as off, so the row never flashes. */
export function useLabelPrefs(): LabelPrefs {
  return useSyncExternalStore(subscribePrefs, getPrefs, () => SERVER_PREFS);
}

const texts = textCounter(ls, KEYS.texts);

/** Count one more text with a new AI scan. Returns its number in this browser. */
export function countText(): number {
  return texts.next();
}

/** Turn the "who wrote this text?" question on or off (also stored with the install in the engine). */
export function setQuestionsOn(on: boolean) {
  if (on) texts.skipFirst();
  setPrefs({ ...getPrefs(), asksOff: !on, skips: 0, pausedUntil: on ? 0 : getPrefs().pausedUntil });
  call("consent", { json: { install_id: installId(), asks_off: !on } }).catch(() => {});
}

/** A Skip click. Three in a row pause the row for 7 days. Returns the skips before this one and the pause. */
export function noteSkip(): { skipsBefore: number; paused: boolean } {
  const p = getPrefs();
  const skips = p.skips + 1;
  const paused = skips >= PAUSE_AFTER_SKIPS;
  setPrefs({ ...p, skips: paused ? 0 : skips, pausedUntil: paused ? Date.now() + PAUSE_MS : p.pausedUntil });
  return { skipsBefore: p.skips, paused };
}

/** An answer ends a run of Skips. */
export function noteAnswered() {
  const p = getPrefs();
  if (p.skips) setPrefs({ ...p, skips: 0 });
}

export function skipsBefore(): number {
  return getPrefs().skips;
}

// ------------------------------------------------------------------ consent (engine) + consent card (localStorage)

export interface ConsentState {
  /** "unknown" until the first answer; "error" when the training store did not answer */
  status: "unknown" | "ready" | "error";
  scope: ConsentScope;
  adultConfirmed: boolean;
}
const UNKNOWN: ConsentState = { status: "unknown", scope: null, adultConfirmed: false };
let consent: ConsentState = UNKNOWN;
let consentLoad: Promise<ConsentState> | null = null;
let consentLoadedAt = 0;
/** The last consent change; a scan record waits for it so that "Yes" applies to the scan that showed the card. */
let pendingConsent: Promise<unknown> = Promise.resolve();
const consentListeners = new Set<() => void>();

function setConsentState(next: ConsentState) {
  consent = next;
  for (const l of consentListeners) l();
}

interface ConsentBody {
  scope: ConsentScope;
  adult_confirmed: boolean;
  asks_off: boolean;
  texts_deleted?: number;
}

function fromBody(b: ConsentBody): ConsentState {
  return { status: "ready", scope: b.scope ?? null, adultConfirmed: !!b.adult_confirmed };
}

/** Read the consent from the engine (deduplicated; cached for 5 s unless forced). */
export function refreshConsent(force = false): Promise<ConsentState> {
  if (!force && consentLoad && Date.now() - consentLoadedAt < 5000) return consentLoad;
  consentLoadedAt = Date.now();
  consentLoad = call<ConsentBody>("consent", { query: { install_id: installId() } })
    .then((b) => {
      const s = fromBody(b);
      setConsentState(s);
      return s;
    })
    .catch(() => {
      const s: ConsentState = { ...consent, status: "error" };
      setConsentState(s);
      return s;
    });
  return consentLoad;
}

/** Consent state, shared by the scanner card, the AI tab and Settings > Privacy. Loads it on mount when `enabled`. */
export function useConsent(enabled = true): ConsentState {
  useEffect(() => {
    if (enabled) void refreshConsent();
  }, [enabled]);
  return useSyncExternalStore(
    (fn) => {
      consentListeners.add(fn);
      return () => consentListeners.delete(fn);
    },
    () => consent,
    () => UNKNOWN,
  );
}

/** "Yes, keep my texts" (train, adult confirmed) or "No" / switch off (declined; deletes kept texts). Throws on error. */
export async function setConsent(scope: "train" | "declined"): Promise<ConsentState & { textsDeleted: number }> {
  const p = call<ConsentBody>("consent", {
    json: { install_id: installId(), scope, version: CONSENT_VERSION, adult_confirmed: scope === "train" },
  });
  pendingConsent = p.catch(() => {});
  const b = await p;
  const s = fromBody(b);
  setConsentState(s);
  return { ...s, textsDeleted: b.texts_deleted ?? 0 };
}

interface CardState {
  shown: number;
  lastAt: number;
  /** the user chose in Settings > Privacy: never show the card again */
  settings: boolean;
}

/** F5 shows once after the first labeled answer; after a "No" or a close it may ask once more after 30 days. */
export function shouldShowConsentCard(c: ConsentState): boolean {
  if (c.status !== "ready" || c.scope === "train") return false;
  const card = readJson<CardState>(KEYS.card, { shown: 0, lastAt: 0, settings: false });
  if (card.settings) return false;
  if (card.shown === 0) return c.scope === null || c.scope === "declined";
  return card.shown === 1 && Date.now() - card.lastAt >= REASK_MS;
}

export function noteConsentCardShown() {
  const card = readJson<CardState>(KEYS.card, { shown: 0, lastAt: 0, settings: false });
  writeJson(KEYS.card, { ...card, shown: card.shown + 1, lastAt: Date.now() });
}

export function noteConsentFromSettings() {
  const card = readJson<CardState>(KEYS.card, { shown: 0, lastAt: 0, settings: false });
  writeJson(KEYS.card, { ...card, settings: true });
}

// ------------------------------------------------------------------ records (fire and forget)

/** Record one finished AI scan with its optional answer. Never throws, never waits. */
export function recordScan(input: {
  scanId: string;
  parentId?: string | null;
  surface: LabelSurface;
  inputKind: InputKind;
  text: string;
  result: DetectResult;
  answer?: SourceAnswer | null;
}): void {
  const d = input.result.document;
  const modelVersion = detectorOf(input.result);
  void (async () => {
    try {
      await pendingConsent;
      await call("scans", {
        json: {
          scan_id: input.scanId,
          parent_scan_id: input.parentId || null,
          install_id: installId(),
          surface: input.surface,
          input_kind: input.inputKind,
          text: input.text,
          document: { raw_score: d.raw_score, ai_probability: d.ai_probability, class: d.class, confidence: d.confidence, ai_share: d.ai_share },
          model_version: modelVersion,
          answer: input.answer ?? undefined,
        },
      });
    } catch {
      /* a label error never reaches the user */
    }
  })();
}

/**
 * "Yes, share it" on the second step of the dialog after the result: the text, the answer and the result go to
 * GPTHero's public dataset (POST /api/labels/share, same origin). Fire and forget: an error or a 404 never
 * reaches the user. Not part of the local training store, so it also runs in the hosted version.
 */
export function shareLabel(input: {
  scanId: string;
  text: string;
  answer: SourceValue;
  resultClass: DetectResult["document"]["class"];
  aiProbability: number;
  detector: string;
}): void {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  fetch("/api/labels/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal: ctrl.signal,
    cache: "no-store",
  })
    .catch(() => {
      /* a share error never reaches the user */
    })
    .finally(() => clearTimeout(timer));
}

/** The detector name of a result (model version), for records and shares. */
export function detectorOf(result: DetectResult): string {
  const meta = result.meta || {};
  return String(meta.model_version || meta.model || "unknown");
}

/** F3 "Undo" after the verdict: deletes the answer (and a kept text of this scan). */
export function undoAnswer(scanId: string): Promise<void> {
  return call("answers", { json: { scan_id: scanId, install_id: installId(), op: "undo" } }).then(() => undefined);
}

/** F4 rating. Upserts by rating id. Never throws. */
export function recordRating(input: {
  ratingId: string;
  scanId: string;
  surface: LabelSurface;
  value: RatingValue;
  reason?: RatingReason | null;
  note?: string | null;
  result: DetectResult;
}): void {
  const d = input.result.document;
  call("ratings", {
    json: {
      rating_id: input.ratingId,
      scan_id: input.scanId,
      install_id: installId(),
      surface: input.surface,
      value: input.value,
      reason: input.reason ?? null,
      note: input.note || null,
      verdict: d.class,
      confidence: d.confidence,
      score_cal: d.ai_probability,
    },
  }).catch(() => {});
}

// ------------------------------------------------------------------ Settings > Privacy

export interface StoredCounts {
  scans: number;
  answers: number;
  ratings: number;
  texts: number;
  notes: number;
}

export function myCounts(): Promise<StoredCounts> {
  return call<StoredCounts>("mine", { query: { install_id: installId() } });
}

export function deleteMine(): Promise<{ deleted: Record<string, number> }> {
  return call("mine", { method: "DELETE", query: { install_id: installId() } });
}

/** Days until the row shows again after a pause (0 when not paused). */
export function pauseDaysLeft(p: LabelPrefs): number {
  return p.paused ? Math.max(1, Math.ceil((p.pausedUntil - Date.now()) / DAY_MS)) : 0;
}
