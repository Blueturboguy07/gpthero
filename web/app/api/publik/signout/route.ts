// POST /api/publik/signout: this browser forgets its publik sign-in (hosted version). Clears both cookies.
// The next visit makes a new anonymous ID, so the old scan history folder is not reachable from this browser any more.
import { sessionFrom, withCookies } from "@/lib/publik/cookie-store";
import { serverNotReady } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!isHosted()) return Response.json({ hosted: false, signedOut: false });
  let session;
  try {
    session = sessionFrom(req);
  } catch (e) {
    return serverNotReady(e);
  }
  session.clear = true;
  return withCookies(session, Response.json({ hosted: true, signedOut: true }, { headers: { "cache-control": "no-store" } }));
}
