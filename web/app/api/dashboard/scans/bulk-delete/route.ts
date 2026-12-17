import { NextResponse } from "next/server";
import { deleteScans } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

export async function POST(req: Request) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => null)) as { ids?: unknown } | null;
    if (!b || !Array.isArray(b.ids)) {
      return NextResponse.json({ error: { code: "invalid_request", message: "`ids` must be a list." } }, { status: 400 });
    }
    const deleted = await deleteScans(b.ids.filter((x): x is string => typeof x === "string"));
    return NextResponse.json({ deleted });
  });
}
