// POST /api/labels/share: a person said "Yes, share it" after a scan. The text, their answer and the detector result
// go to GPTHero's public labels table in the publik database (migration 0159, function gpthero_add_label).
// Hosted version only, and only for a signed-in person. Without the store settings (GPTHERO_LABELS_URL,
// GPTHERO_LABELS_ANON_KEY, GPTHERO_LABELS_SECRET) the route answers 204 and keeps nothing.
import type { NextRequest } from "next/server";
import { claimedUser } from "@/lib/publik/guard";
import { withCookies } from "@/lib/publik/cookie-store";
import { isHosted } from "@/lib/publik/hosted";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ANSWERS = new Set(["ai", "mixed", "self", "not_mine"]);
const CLASSES = new Set(["ai", "mixed", "human"]);
const MAX_CHARS = 60_000;
const CONSENT_VERSION = "share-v1";

const quiet = () => new Response(null, { status: 204 });
const bad = (message: string) =>
  Response.json({ error: { code: "invalid_request", message } }, { status: 400 });

export async function POST(req: NextRequest): Promise<Response> {
  if (!isHosted()) return quiet();
  const g = await claimedUser(req);
  if (!g.ok) return g.response;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return withCookies(g.session, bad("The body must be JSON."));
  }
  const { scanId, text, answer, resultClass, aiProbability, detector } = body;
  if (typeof scanId !== "string" || !scanId || scanId.length > 100) return withCookies(g.session, bad("`scanId` is not valid."));
  if (typeof text !== "string" || !text.trim() || text.length > MAX_CHARS) return withCookies(g.session, bad("`text` is not valid."));
  if (typeof answer !== "string" || !ANSWERS.has(answer)) return withCookies(g.session, bad("`answer` is not valid."));
  const cls = typeof resultClass === "string" && CLASSES.has(resultClass) ? resultClass : null;
  const p = typeof aiProbability === "number" && aiProbability >= 0 && aiProbability <= 1 ? aiProbability : null;
  const det = typeof detector === "string" ? detector.slice(0, 100) : null;

  const url = (process.env.GPTHERO_LABELS_URL || "").replace(/\/+$/, "");
  const anon = process.env.GPTHERO_LABELS_ANON_KEY || "";
  const secret = process.env.GPTHERO_LABELS_SECRET || "";
  if (!url || !anon || !secret) return withCookies(g.session, quiet());

  try {
    const res = await fetch(`${url}/rest/v1/rpc/gpthero_add_label`, {
      method: "POST",
      headers: { apikey: anon, authorization: `Bearer ${anon}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_key: secret,
        p_scan_id: scanId,
        p_text: text,
        p_answer: answer,
        p_result_class: cls,
        p_ai_probability: p,
        p_detector: det,
        p_consent_version: CONSENT_VERSION,
      }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) console.error("labels share: store answered", res.status);
  } catch (e) {
    console.error("labels share: store not reachable", e instanceof Error ? e.name : "error");
  }
  return withCookies(g.session, quiet());
}
