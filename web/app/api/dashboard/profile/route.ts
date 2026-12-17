import { NextResponse } from "next/server";
import { getProfile, saveProfile } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return withDashboardUser(req, async () => {
    return NextResponse.json({ profile: await getProfile() });
  });
}

export async function PUT(req: Request) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ profile: await saveProfile(b) });
  });
}
