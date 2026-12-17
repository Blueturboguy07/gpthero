import { NextResponse } from "next/server";
import { deleteScans, getScan, patchScan, rescanScan } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";
import { MAX_TEXT_CHARS, type FeatureKey, type StoredResult } from "@/lib/dashboard/types";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: { code: "not_found", message: "This scan does not exist." } }, { status: 404 });

export async function GET(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    const s = await getScan((await ctx.params).id);
    return s ? NextResponse.json({ scan: s }) : notFound();
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => ({}))) as { title?: unknown; folder?: unknown };
    const patch: { title?: string; folder?: string | null } = {};
    if (typeof b.title === "string") patch.title = b.title;
    if (b.folder === null || typeof b.folder === "string") patch.folder = b.folder as string | null;
    const s = await patchScan((await ctx.params).id, patch);
    return s ? NextResponse.json({ scan: s }) : notFound();
  });
}

const KEYS: FeatureKey[] = ["ai", "plagiarism", "hallucination", "feedback"];

/** Re-scan: replace the text and the result of this scan (same id, same row in the history). */
export async function PUT(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b.text !== "string" || !b.text.trim()) {
      return NextResponse.json({ error: { code: "invalid_request", message: "`text` is required." } }, { status: 400 });
    }
    if (b.text.length > MAX_TEXT_CHARS) {
      return NextResponse.json(
        { error: { code: "text_too_long", message: `At most ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters.` } },
        { status: 413 },
      );
    }
    const text = b.text;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const selected = (Array.isArray(b.selected) ? b.selected : ["ai"]).filter((k): k is FeatureKey => KEYS.includes(k as FeatureKey));
    const s = await rescanScan((await ctx.params).id, {
      text,
      words,
      credits: words * Math.max(1, selected.length),
      selected,
      result: (b.result && typeof b.result === "object" ? b.result : {}) as StoredResult,
    });
    return s ? NextResponse.json({ scan: s }) : notFound();
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    const n = await deleteScans([(await ctx.params).id]);
    return n ? NextResponse.json({ deleted: n }) : notFound();
  });
}
