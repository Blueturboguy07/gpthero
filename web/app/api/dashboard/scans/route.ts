import { NextResponse } from "next/server";
import { createScan, listScans } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";
import { MAX_TEXT_CHARS, type FeatureKey, type StoredResult } from "@/lib/dashboard/types";

export const dynamic = "force-dynamic";

const KEYS: FeatureKey[] = ["ai", "plagiarism", "hallucination", "feedback"];

export async function GET(req: Request) {
  return withDashboardUser(req, async () => {
    return NextResponse.json({ scans: await listScans() });
  });
}

export async function POST(req: Request) {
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
    const rec = await createScan({
      title: typeof b.title === "string" ? b.title : "",
      text,
      words,
      credits: words * Math.max(1, selected.length),
      selected,
      result: (b.result && typeof b.result === "object" ? b.result : {}) as StoredResult,
      folder: typeof b.folder === "string" ? b.folder : null,
    });
    return NextResponse.json({ scan: rec }, { status: 201 });
  });
}
