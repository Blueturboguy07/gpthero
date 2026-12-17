import { NextResponse } from "next/server";
import { getUsage } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";
import type { UsagePeriod } from "@/lib/dashboard/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return withDashboardUser(req, async () => {
    const sp = new URL(req.url).searchParams;
    const p = sp.get("period");
    const period: UsagePeriod = p === "30d" || p === "90d" ? p : "month";
    return NextResponse.json(await getUsage(period, sp.get("scope") === "all" ? "all" : "month"));
  });
}
