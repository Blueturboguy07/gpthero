// POST /api/publik/plan: where "Get a plan" goes (hosted version). Read fresh at each press from GET /wallet:
// the plan page's ticket lasts 30 minutes, so nobody keeps this answer.
//   {insideUrl, url}: the page calls Publik.signIn({ embedUrl: insideUrl }); it opens `url` only when insideUrl is null.
import { sessionFrom, withCookies } from "@/lib/publik/cookie-store";
import { serverNotReady, signInRequired } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";
import { planFor } from "@/lib/publik/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!isHosted()) {
    return Response.json({ error: { code: "not_hosted", message: "This version has no plans." } }, { status: 404 });
  }
  let session;
  try {
    session = sessionFrom(req);
  } catch (e) {
    return serverNotReady(e);
  }
  if (!session.store.current()) return signInRequired();
  const p = await planFor(session.store, session.userId);
  return withCookies(session, Response.json({ insideUrl: p.insideUrl, url: p.url }, { headers: { "cache-control": "no-store" } }));
}
