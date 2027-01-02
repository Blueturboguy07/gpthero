// GET /api/publik/left: what this person can still use (hosted version), for the balance on the page (lib/publik/balance.ts) and
// the line before a rewrite (lib/scan/humanizer-cost.ts). Read fresh from GET /wallet with the key of the person, which stays
// here. {left: null}: not signed in, or publik did not say.
import { sessionFrom } from "@/lib/publik/cookie-store";
import { serverNotReady } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";
import { leftFor } from "@/lib/publik/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  const answer = (left: unknown) => Response.json({ left }, { headers: { "cache-control": "no-store" } });
  if (!isHosted()) return answer(null);
  try {
    const session = sessionFrom(req);
    return answer(await leftFor(session.store, session.userId));
  } catch (e) {
    return serverNotReady(e);
  }
}
