import { NextResponse } from "next/server";
import { getSummary } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return withDashboardUser(req, async () => {
    return NextResponse.json(await getSummary());
  });
}
