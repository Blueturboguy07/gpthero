// One catch-all proxy: /api/engine/<path> -> <LITMUS_ENGINE_URL>/v1/<path>.
// Every method; query string kept; request body streamed through (JSON and
// multipart with its boundary); response body streamed back unchanged.
// Feature routers (/v1/<key>/...) are reachable the same way.
//
// Hosted version (PUBLIK_APP_TOKEN set; see lib/publik/): every request needs a person who signed in with publik
// (401 sign_in_required otherwise), except GET health and GET examples, which cost nothing and hold no data.
//   POST detect        does not reach the engine: publik's own detector (POST {PUBLIK_ORIGIN}/api/v1/detect) runs
//                      it with the person's key; the answer keeps the engine's shape, plus meta.charge_micros and
//                      meta.billed_seconds.
//   POST detect/batch  the same, one call per text, at most 5 texts.
//   anything else      goes to the engine with the engine key and `x-publik-key: <the person's key>`, so that the
//                      engine pays its LLM calls with that person's balance.
//   A 402 from publik or from the engine becomes {"error": {"code": "insufficient_credit", "message", "inside_url", "url"}}.
// The person's key never goes into an answer, a log line or an error message.

import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { withCookies, type PublikSession } from "@/lib/publik/cookie-store";
import { claimedUser, markSignedOut, signInRequired } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";
import { ORIGIN, topUpUrlFrom402 } from "@/lib/publik/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 1800; // long CPU scans and humanizer steps can run for several minutes
const UPSTREAM_TIMEOUT_MS = 1_800_000; // 30 minutes (avoids undici's default 5-minute headersTimeout)

const ENGINE = (process.env.LITMUS_ENGINE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");

// Hop-by-hop headers and headers that fetch() sets or rewrites itself.
const DROP_REQUEST = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "content-length",
  "accept-encoding",
  "cookie",
  "origin",
  "referer",
  // set only by this proxy (hosted version), never by the browser
  "x-publik-key",
]);
const DROP_RESPONSE = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "vary",
  "set-cookie",
]);

type Ctx = { params: Promise<{ path?: string[] }> };

async function proxy(req: NextRequest, ctx: Ctx) {
  const { path = [] } = await ctx.params;
  if (path.some((p) => p === ".." || p === ".")) {
    return Response.json({ error: { code: "invalid_request", message: "Bad path." } }, { status: 400 });
  }
  if (isHosted()) return hosted(req, path);
  return forward(req, path);
}

const RETRY_DELAYS_MS = [2000, 4000];

type UpstreamResult = {
  status: number;
  statusText: string;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
  readText: () => Promise<string>;
};

function requestUpstream(
  target: string,
  method: string,
  headers: Headers,
  body: ArrayBuffer | undefined,
  signal: AbortSignal,
): Promise<UpstreamResult> {
  return new Promise((resolve, reject) => {
    const url = new URL(target);
    const mod = url.protocol === "https:" ? https : http;
    const reqHeaders: Record<string, string> = {};
    headers.forEach((value, key) => {
      reqHeaders[key] = value;
    });
    const payload = body !== undefined ? Buffer.from(body) : undefined;
    if (payload !== undefined) {
      reqHeaders["content-length"] = String(payload.byteLength);
    }

    let settled = false;
    const req = mod.request(
      url,
      { method, headers: reqHeaders, timeout: UPSTREAM_TIMEOUT_MS },
      (res) => {
        if (settled) return;
        settled = true;
        const resHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === undefined) continue;
          if (Array.isArray(v)) {
            for (const item of v) resHeaders.append(k, item);
          } else {
            resHeaders.set(k, v);
          }
        }
        const status = res.statusCode ?? 502;
        const statusText = res.statusMessage ?? "";
        const shouldBufferForRetry = [429, 500, 503].includes(status);
        if (method === "HEAD") {
          res.resume();
          resolve({ status, statusText, headers: resHeaders, body: null, readText: async () => "" });
        } else if (shouldBufferForRetry) {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => {
            const buf = Buffer.concat(chunks);
            const stream = new ReadableStream<Uint8Array>({
              start(controller) {
                if (buf.byteLength > 0) controller.enqueue(new Uint8Array(buf));
                controller.close();
              },
            });
            resolve({
              status,
              statusText,
              headers: resHeaders,
              body: stream,
              readText: async () => buf.toString("utf8"),
            });
          });
          res.on("error", reject);
        } else {
          const stream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
          resolve({ status, statusText, headers: resHeaders, body: stream, readText: async () => "" });
        }
      },
    );

    const onAbort = () => {
      req.destroy(Object.assign(new Error("aborted"), { name: "AbortError" }));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });

    req.on("timeout", () => {
      req.destroy(new Error(`Upstream timeout after ${UPSTREAM_TIMEOUT_MS / 1000}s`));
    });
    req.on("error", (err) => {
      signal.removeEventListener("abort", onAbort);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    req.on("close", () => {
      signal.removeEventListener("abort", onAbort);
    });

    if (payload !== undefined && payload.byteLength > 0) req.write(payload);
    req.end();
  });
}

/** Send the request to the engine and stream its answer back. `publikKey`: the hosted version's x-publik-key. */
async function forward(req: NextRequest, path: string[], publikKey?: string): Promise<Response> {
  const target = `${ENGINE}/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!DROP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });
  // A hosted engine accepts only callers with its key. The browser never sees the key.
  headers.delete("authorization");
  if (process.env.LITMUS_ENGINE_SECRET) headers.set("authorization", `Bearer ${process.env.LITMUS_ENGINE_SECRET}`);
  if (publikKey) headers.set("x-publik-key", publikKey);

  const hasBody = !["GET", "HEAD"].includes(req.method);
  // Read the body once, so the request can be sent again (bodies here are small: JSON or one upload).
  const body = hasBody ? await req.arrayBuffer() : undefined;
  let upstream: UpstreamResult;
  try {
    // The engine runs one request per server (Google Cloud Run, concurrency 1). In a burst, Cloud Run can answer
    // "no available instance" while new servers start (~10 s): try again after 2 s, then 4 s.
    for (let attempt = 0; ; attempt++) {
      upstream = await requestUpstream(target, req.method, headers, body, req.signal);
      if (attempt >= RETRY_DELAYS_MS.length || ![429, 500, 503].includes(upstream.status)) break;
      const raw = await upstream.readText().catch(() => "");
      if (!/available instance/i.test(raw)) break;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  } catch (e) {
    const err = e as Error & { cause?: { code?: string }; code?: string };
    if (err.name === "AbortError") return new Response(null, { status: 499 });
    return Response.json(
      {
        error: {
          code: "engine_unreachable",
          message: isHosted()
            ? "The GPTHero engine did not answer. Try again in a minute."
            : `The GPTHero engine at ${ENGINE} did not answer. Start it with engine/run.sh.`,
          details: { cause: err.cause?.code || err.code || err.message },
        },
      },
      { status: 502 },
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_RESPONSE.has(key.toLowerCase())) out.set(key, value);
  });
  out.set("cache-control", "no-store");
  // Tell intermediaries not to buffer streamed answers (chat, NDJSON, SSE).
  out.set("x-accel-buffering", "no");

  return new Response(req.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

// ------------------------------------------------------------------------------------------ hosted version

/** Free, read-only engine routes that the public pages call before anyone signs in. */
const OPEN = new Set(["GET health", "HEAD health", "GET examples"]);
const MIN_CHARS = 250;
const MIN_WORDS = 40;
const MAX_CHARS = 60_000;
const MAX_HOSTED_BATCH = 5;
const DETECT_TIMEOUT_MS = 120_000;

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const engineError = (status: number, code: string, message: string, details?: Record<string, unknown>) =>
  json(status, { error: { code, message, ...(details ? { details } : {}) } });

async function hosted(req: NextRequest, path: string[]): Promise<Response> {
  const route = path.join("/");
  if (OPEN.has(`${req.method} ${route}`)) return forward(req, path);
  const g = await claimedUser(req);
  if (!g.ok) return g.response;
  const { session, key } = g;
  let res: Response;
  if (req.method === "POST" && route === "detect") res = await detectRoute(req, session, key);
  else if (req.method === "POST" && route === "detect/batch") res = await batchRoute(req, session, key);
  else res = await engineRoute(req, path, session, key);
  return withCookies(session, res);
}

/** The person's text to publik's detector. Returns the engine's answer shape or the engine's error shape. */
async function publikDetect(
  text: string,
  options: Record<string, unknown>,
  key: string,
  signal: AbortSignal,
): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; status: number; body: Record<string, unknown>; signedOut?: boolean }> {
  const fail = (status: number, code: string, message: string, extra?: Record<string, unknown>) => ({
    ok: false as const,
    status,
    body: { error: { code, message, ...extra } },
  });
  if (typeof text !== "string" || !text.trim()) return fail(400, "invalid_request", "`text` is required.");
  if (text.length > MAX_CHARS) {
    return fail(413, "text_too_long", `The text has ${text.length.toLocaleString("en-US")} characters. The limit is 60,000.`, {
      details: { chars: text.length, max_chars: MAX_CHARS },
    });
  }
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  if (trimmed.length < MIN_CHARS || words < MIN_WORDS) {
    return fail(422, "text_too_short", "Please enter at least 250 characters and 40 words to scan.", {
      details: { chars: trimmed.length, words, min_chars: MIN_CHARS, min_words: MIN_WORDS },
    });
  }
  const opts = { sentences: true, paragraphs: true, stats: true };
  for (const k of ["sentences", "paragraphs", "stats"] as const) if (typeof options[k] === "boolean") opts[k] = options[k] as boolean;

  let res: Response;
  try {
    res = await fetch(`${ORIGIN}/api/v1/detect`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ text, options: opts }),
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(DETECT_TIMEOUT_MS)]),
    });
  } catch (e) {
    if ((e as Error).name === "AbortError" && signal.aborted) throw e;
    return fail(502, "engine_unreachable", "The publik detector did not answer. Try again in a minute.");
  }
  const b = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (res.ok && b && typeof b.document === "object") {
    const result: Record<string, unknown> = { document: b.document };
    for (const k of ["sentences", "paragraphs", "stats"]) if (b[k] !== undefined) result[k] = b[k];
    // publik's rule for apps: never show an amount of money on a screen. The charge stays in the server log.
    console.info(`gpthero: detect request=${typeof b.request_id === "string" ? b.request_id : "-"} billed_seconds=${typeof b.billed_seconds === "number" ? b.billed_seconds : "-"} charge_micros=${typeof b.charge_micros === "number" ? b.charge_micros : "-"}`);
    result.meta = {
      ...(b.meta && typeof b.meta === "object" ? b.meta : {}),
      ...(typeof b.request_id === "string" ? { request_id: b.request_id } : {}),
    };
    return { ok: true, result };
  }
  const message = typeof b?.error?.message === "string" ? b.error.message : null;
  if (res.status === 402) {
    const t = topUpUrlFrom402(b);
    return { ok: false, status: 402, body: { error: { code: "insufficient_credit", message: t.message, inside_url: t.insideUrl, url: t.url } } };
  }
  if (res.status === 401 || res.status === 403) return { ...fail(401, "sign_in_required", "Sign in with publik again to use GPTHero."), signedOut: true };
  if (res.status === 400) {
    const short = /at least|too short|minimum/i.test(message ?? "");
    return fail(422, short ? "text_too_short" : "invalid_request", message ?? "publik refused this text.");
  }
  if (res.ok) return fail(502, "engine_unreachable", "The publik detector sent an answer that GPTHero could not read.");
  return fail(502, "engine_unreachable", "The publik detector did not answer. Try again in a minute.");
}

async function readJson(req: NextRequest): Promise<Record<string, unknown> | null> {
  const b = await req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
}

async function detectRoute(req: NextRequest, session: PublikSession, key: string): Promise<Response> {
  const b = await readJson(req);
  if (!b || typeof b.text !== "string") return engineError(400, "invalid_request", "The request body is not valid.");
  const options = (b.options && typeof b.options === "object" ? b.options : {}) as Record<string, unknown>;
  try {
    const r = await publikDetect(b.text, options, key, req.signal);
    if (r.ok) return json(200, r.result);
    if (r.signedOut) await markSignedOut(session);
    return json(r.status, r.body);
  } catch {
    return new Response(null, { status: 499 });
  }
}

async function batchRoute(req: NextRequest, session: PublikSession, key: string): Promise<Response> {
  const b = await readJson(req);
  if (!b) return engineError(400, "invalid_request", "The request body is not valid.");
  const items: { id: string | null; text: unknown }[] = [
    ...(Array.isArray(b.texts) ? b.texts.map((t) => ({ id: null, text: t })) : []),
    ...(Array.isArray(b.items)
      ? b.items.map((it) => ({ id: typeof it?.id === "string" ? it.id : null, text: (it as { text?: unknown })?.text }))
      : []),
  ];
  if (!items.length) return engineError(400, "invalid_request", "Send `texts` (a list of strings) or `items` ([{id, text}]).");
  if (items.length > MAX_HOSTED_BATCH) {
    return engineError(413, "batch_too_large", `The hosted version scans at most ${MAX_HOSTED_BATCH} texts per batch.`, {
      count: items.length,
      max_batch: MAX_HOSTED_BATCH,
    });
  }
  const options = (b.options && typeof b.options === "object" ? b.options : {}) as Record<string, unknown>;
  const t0 = Date.now();
  const results: Record<string, unknown>[] = [];
  try {
    for (const [i, it] of items.entries()) {
      const r = await publikDetect(typeof it.text === "string" ? it.text : "", options, key, req.signal);
      if (r.ok) {
        results.push({ index: i, id: it.id, ok: true, result: r.result });
        continue;
      }
      // No credit or no sign-in stops the whole batch: the page shows it once.
      if (r.status === 402) return json(402, r.body);
      if (r.signedOut) {
        await markSignedOut(session);
        return json(401, r.body);
      }
      results.push({ index: i, id: it.id, ok: false, error: (r.body as { error: unknown }).error });
    }
  } catch {
    return new Response(null, { status: 499 });
  }
  return json(200, {
    count: results.length,
    ok_count: results.filter((r) => r.ok).length,
    seconds: Math.round((Date.now() - t0) / 10) / 100,
    results,
  });
}

async function engineRoute(req: NextRequest, path: string[], session: PublikSession, key: string): Promise<Response> {
  const res = await forward(req, path, key);
  if (res.status !== 402 && res.status !== 401) return res;
  const b = (await res.json().catch(() => null)) as Record<string, any> | null;
  const err = b?.error ?? {};
  if (res.status === 401 && err.code === "sign_in_required") {
    await markSignedOut(session);
    return signInRequired();
  }
  if (res.status === 401) return json(401, b ?? { error: { code: "unauthorized", message: "The engine refused the request." } });
  // The engine's 402 has publik's URLs in error.details (engine/llm_provider.py).
  const d = (err.details && typeof err.details === "object" ? err.details : {}) as Record<string, unknown>;
  const t = topUpUrlFrom402({ error: { message: err.message, top_up_url: d.top_up_url, plan_embed_url: d.plan_embed_url, embed_url: d.embed_url } });
  return json(402, { error: { code: "insufficient_credit", message: t.message, inside_url: t.insideUrl, url: t.url } });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
export const HEAD = proxy;
