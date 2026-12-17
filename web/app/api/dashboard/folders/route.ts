import { NextResponse } from "next/server";
import { createFolder, listFolders } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return withDashboardUser(req, async () => {
    return NextResponse.json({ folders: await listFolders() });
  });
}

export async function POST(req: Request) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => ({}))) as { name?: unknown };
    return NextResponse.json({ folder: await createFolder(typeof b.name === "string" ? b.name : "") }, { status: 201 });
  });
}
