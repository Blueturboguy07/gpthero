import { NextResponse } from "next/server";
import { deleteFolder, renameFolder } from "@/lib/dashboard/server-store";
import { withDashboardUser } from "@/lib/dashboard/guard";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: { code: "not_found", message: "This folder does not exist." } }, { status: 404 });

export async function PATCH(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    const b = (await req.json().catch(() => ({}))) as { name?: unknown };
    const f = await renameFolder((await ctx.params).id, typeof b.name === "string" ? b.name : "");
    return f ? NextResponse.json({ folder: f }) : notFound();
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return withDashboardUser(req, async () => {
    return (await deleteFolder((await ctx.params).id)) ? NextResponse.json({ deleted: true }) : notFound();
  });
}
