import { NextResponse } from "next/server";
import { wipeAll } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

/** Delete all local dashboard data: scans, folders and the profile. */
export async function DELETE(req: Request) {
  return withDashboardUser(req, async () => {
    await wipeAll();
    return NextResponse.json({ deleted: true });
  });
}
