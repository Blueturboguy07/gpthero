// Dashboard routes in the hosted version (server only): a person who signed in with publik, and the store calls
// inside that person's folder (lib/dashboard/scope.ts). The local version runs the route as it is.
import { withCookies } from "@/lib/publik/cookie-store";
import { claimedUser } from "@/lib/publik/guard";
import { isHosted } from "@/lib/publik/hosted";
import { dashboardScope, scopeFor } from "./scope";

export async function withDashboardUser(req: Request, fn: () => Promise<Response>): Promise<Response> {
  if (!isHosted()) return fn();
  const g = await claimedUser(req);
  if (!g.ok) return g.response;
  const res = await dashboardScope.run(scopeFor(g.userId), fn);
  return withCookies(g.session, res);
}
