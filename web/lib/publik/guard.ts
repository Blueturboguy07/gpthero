// Route guard of the hosted version (server only): the routes that cost money or hold a person's data need a
// person who signed in with publik. Local mode never calls this.
import { after } from "next/server";
import { sessionFrom, withCookies, type PublikSession } from "./cookie-store";
import { ensureUser, keyFor, trackActive } from "./server";

export const SIGN_IN_MESSAGE = "Sign in with publik to use GPTHero.";
export const BUSY_MESSAGE = "publik is busy right now. Try again in a minute.";
const CLAIMED_RECHECK_MS = 10 * 60_000;

export function signInRequired(session?: PublikSession): Response {
  const res = Response.json(
    { error: { code: "sign_in_required", message: SIGN_IN_MESSAGE } },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
  return session ? withCookies(session, res) : res;
}

export type Guard =
  | { ok: true; session: PublikSession; userId: string; key: string }
  | { ok: false; response: Response };

/**
 * The signed-in person of this request, with their publik key (a secret: server only).
 * A browser with no record gets 401 sign_in_required at once (only /api/publik/state makes a record).
 * A record that is not claimed, or claimed more than 10 minutes ago, is checked again with GET /wallet.
 */
export async function claimedUser(req: Request): Promise<Guard> {
  let session: PublikSession;
  try {
    session = sessionFrom(req);
  } catch (e) {
    return { ok: false, response: serverNotReady(e) };
  }
  const rec = session.store.current();
  if (!rec) return { ok: false, response: signInRequired() };
  if (!(rec.claimed && Date.now() - rec.checkedAt < CLAIMED_RECHECK_MS)) {
    const s = await ensureUser(session.store, session.userId);
    if (s.state === "unreachable") {
      return {
        ok: false,
        response: withCookies(session, Response.json({ error: { code: "publik_unreachable", message: s.message } }, { status: 503 })),
      };
    }
    if (s.state !== "claimed") return { ok: false, response: signInRequired(session) };
  }
  const key = await keyFor(session.store, session.userId);
  if (!key) return { ok: false, response: signInRequired(session) };
  await trackActive(session.store, session.userId, after);
  return { ok: true, session, userId: session.userId, key };
}

/**
 * The engine says that publik refused the person's key: read GET /wallet with it now.
 *   "yes"  the key works, so something else stopped the call
 *   "no"   publik ended this key: the record is a new install and the sign-in shows again
 *   "?"    publik did not answer (the record stays as it is)
 */
export async function stillSignedIn(session: PublikSession): Promise<"yes" | "no" | "?"> {
  const rec = session.store.current();
  if (!rec) return "no";
  await session.store.set(session.userId, { ...rec, checkedAt: 0 });
  const s = await ensureUser(session.store, session.userId);
  if (s.state === "unreachable") return "?";
  if (s.state !== "claimed") return "no";
  return session.store.current()?.checkedAt ? "yes" : "?";
}

/** publik refused the person's key (401 or 403): the record is not signed in any more. The next state check reads
 *  GET /wallet with it; a revoked key then gets a new install and the sign-in shows again. */
export async function markSignedOut(session: PublikSession): Promise<void> {
  const rec = session.store.current();
  if (rec) await session.store.set(session.userId, { ...rec, claimed: false, checkedAt: 0 });
}

/** A server without PUBLIK_INSTALL_SECRET (or a bad one) cannot keep anyone signed in. No secret goes in the answer. */
export function serverNotReady(e: unknown): Response {
  const msg = e instanceof Error && /PUBLIK_/.test(e.message) ? e.message : "The server is not set up for publik.";
  return Response.json({ error: { code: "not_configured", message: msg } }, { status: 503 });
}
