// GET /api/publik/state: the publik sign-in state of this browser (hosted version).
// Makes this browser's publik install on the first call (ensureUser), then answers what the page must show:
//   {hosted: false}                                          the local version: no sign-in
//   {hosted: true, state: "claimed", hasPlan}                 signed in
//   {hosted: true, state: "sign_in", embedUrl, claimUrl}      show Publik.signIn({ embedUrl }) (no key in it)
//   {hosted: true, state: "unreachable", message}             show the message and Retry
// Sets or refreshes the two sign-in cookies (lib/publik/cookie-store.ts).
import { after } from "next/server";
import { sessionFrom, withCookies } from "@/lib/publik/cookie-store";
import { serverNotReady } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";
import { ensureUser, trackActive } from "@/lib/publik/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(req: Request) {
  if (!isHosted()) return Response.json({ hosted: false }, { headers: NO_STORE });
  let session;
  try {
    session = sessionFrom(req);
  } catch (e) {
    return serverNotReady(e);
  }
  const s = await ensureUser(session.store, session.userId);
  if (s.state === "claimed") {
    await trackActive(session.store, session.userId, after);
    return withCookies(session, Response.json({ hosted: true, state: "claimed", hasPlan: s.hasPlan }, { headers: NO_STORE }));
  }
  if (s.state === "sign_in") {
    return withCookies(
      session,
      Response.json({ hosted: true, state: "sign_in", embedUrl: s.embedUrl, claimUrl: s.claimUrl }, { headers: NO_STORE }),
    );
  }
  return withCookies(session, Response.json({ hosted: true, state: "unreachable", message: s.message }, { headers: NO_STORE }));
}
