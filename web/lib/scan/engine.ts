// Browser-side client for the GPTHero engine. Every call goes through the
// Next.js proxy at /api/engine/<path> (never to the engine port directly).

import { NOT_ENGLISH } from "./analysis";
import { handlePublikError, isHostedClient, requireSignIn, SIGN_IN_MESSAGE, spending } from "@/lib/publik/client";
import { stopIfSignedOut } from "@/lib/publik/signed-out";
import {
  EngineError,
  type DetectResult,
  type EngineHealth,
  type ExampleText,
  type ExtractResult,
} from "./types";

export const ENGINE_BASE = "/api/engine";

/**
 * Hosted version: an action (any method but GET and HEAD) needs a person who signed in with publik. When the
 * person has not signed in, the sign-in frame opens first and the action goes on after it. Local version: no-op.
 */
export async function gateAction(method: string): Promise<void> {
  if (!isHostedClient() || method === "GET" || method === "HEAD") return;
  stopIfSignedOut();
  if (!(await requireSignIn())) throw new EngineError(401, "sign_in_required", SIGN_IN_MESSAGE);
}

/** The one place where an engine error reaches the publik layer (402 "Get a plan", 401 sign-in). */
export function reportEngineError(status: number, err: { code?: string; message?: string } | null | undefined, method: string) {
  handlePublikError(status, err?.code, err?.message, method !== "GET" && method !== "HEAD");
}

async function parse<T>(res: Response, method = "GET"): Promise<T> {
  const ct = res.headers.get("content-type") || "";
  const body = ct.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = body?.error;
    reportEngineError(res.status, err, method);
    throw new EngineError(
      res.status,
      err?.code || "http_" + res.status,
      err?.message || `The engine answered with HTTP ${res.status}.`,
      err?.details,
    );
  }
  return body as T;
}

/** Generic JSON call: engineFetch("source-check/plagiarism", { method: "POST", json: {...} }) */
export async function engineFetch<T = unknown>(
  path: string,
  init: { method?: string; json?: unknown; body?: BodyInit; signal?: AbortSignal; headers?: HeadersInit } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  const method = init.method || (body ? "POST" : "GET");
  await gateAction(method);
  const run = () => send<T>(path, method, { headers, body, signal: init.signal });
  return method === "GET" ? run() : spending(run);
}

async function send<T>(path: string, method: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ENGINE_BASE}/${path.replace(/^\/+/, "")}`, {
      method,
      ...init,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new EngineError(0, "network_error", "GPTHero could not reach the server. Check your connection and try again.");
  }
  return parse<T>(res, method);
}

export function detect(text: string, signal?: AbortSignal): Promise<DetectResult> {
  return engineFetch<DetectResult>("detect", { method: "POST", json: { text }, signal });
}

export function extract(file: File, signal?: AbortSignal): Promise<ExtractResult> {
  const fd = new FormData();
  fd.append("file", file, file.name);
  return engineFetch<ExtractResult>("extract", { method: "POST", body: fd, signal });
}

export async function examples(): Promise<ExampleText[]> {
  const r = await engineFetch<{ examples: ExampleText[] } | ExampleText[]>("examples");
  return Array.isArray(r) ? r : r.examples;
}

export function health(): Promise<EngineHealth> {
  return engineFetch<EngineHealth>("health");
}

let featureCache: { at: number; keys: Set<string> } | null = null;

/** Keys of the feature routers that the engine has loaded (cached for 15 s). */
export async function loadedFeatures(force = false): Promise<Set<string>> {
  if (!force && featureCache && Date.now() - featureCache.at < 15_000) return featureCache.keys;
  try {
    const h = await health();
    const keys = new Set((h.features?.loaded || []).map((f) => (typeof f === "string" ? f : f.key)));
    featureCache = { at: Date.now(), keys };
    return keys;
  } catch {
    return new Set();
  }
}

/** The daily limit of publik: no other text of a list gets an answer today, so the list stops and says it one time. */
export const isDailyLimit = (e: unknown) => e instanceof EngineError && e.code === "daily_cap_reached";

/** publik counts a day in UTC. The page names the day and the time of the person, which stay true after a reload. */
export function dailyLimitMessage(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const day = next.toLocaleDateString("en-US", { weekday: "long" });
  return `You reached the daily limit of publik. It starts again on ${day} at ${next.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
}

/** Human message for an engine error code. */
export function errorMessage(e: unknown): string {
  if (e instanceof EngineError) {
    switch (e.code) {
      case "text_too_short":
        return e.details?.other_script ? NOT_ENGLISH : "Please enter at least 250 characters and 40 words to scan.";
      case "text_too_long":
        // The humanizer has its own limit in words; the scan limit is in characters.
        return typeof e.details?.max_words === "number"
          ? `This text is too long for the humanizer. The limit is ${e.details.max_words.toLocaleString("en-US")} words.`
          : "This text is too long. The limit is 60,000 characters per scan.";
      case "unsupported_file_type":
        return "This file type is not supported. Use .txt, .md, .pdf or .docx.";
      case "file_too_large":
        return "This file is larger than 15 MB.";
      case "empty_document":
        return "No text found in this file. Scanned PDFs without a text layer are not supported.";
      case "extraction_failed":
        return "GPTHero could not read this file.";
      case "engine_unreachable":
        return isHostedClient() ? e.message : "The detection engine is not running. Start it with engine/run.sh.";
      case "daily_cap_reached":
        return dailyLimitMessage();
      case "model_unavailable":
        return "The detection model could not be loaded.";
      default:
        return e.message;
    }
  }
  return (e as Error)?.message || "Something went wrong.";
}
