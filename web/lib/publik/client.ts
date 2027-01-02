// Browser side of Sign in with publik (hosted version). No React here: the fetch helpers (lib/scan/engine.ts,
// lib/writing-studio/api.ts, lib/dashboard/client.ts) import it too. components/publik/publik-provider.tsx shows
// the state (sign-in card, "Get a plan" notice) and calls initPublik() with the server's hosted flag.
//
// The browser never gets a publik key or the app token: only the state, the embed URL (not a secret) and the
// plan URL, which the server reads fresh at each press.

import type { Balance } from "./balance";
import { startSignOut, watchSignOut } from "./signed-out";

export type PublikState = "loading" | "claimed" | "sign_in" | "unreachable";

export type PublikNotice =
  | { kind: "plan"; message: string }
  | { kind: "unreachable"; message: string }
  | { kind: "still_signed_in" };

export interface PublikSnapshot {
  hosted: boolean;
  state: PublikState;
  hasPlan: boolean;
  /** what the person can still use (readLeft); null: not known */
  left: Balance | null;
  /** when publik last answered for `left`, also with nothing. 0: not yet for this person */
  leftAt: number;
  message: string | null;
  embedUrl: string | null;
  claimUrl: string | null;
  notice: PublikNotice | null;
  /** the sign-in frame or the plans frame is open */
  framing: boolean;
}

interface PublikEmbed {
  signIn(opts: { embedUrl: string }): Promise<unknown>;
}
declare global {
  interface Window {
    Publik?: PublikEmbed;
  }
}

export const UNREACHABLE = "publik is not reachable. Check your connection.";
export const SIGN_IN_MESSAGE = "Sign in with publik to use GPTHero.";

let snap: PublikSnapshot = {
  hosted: false,
  state: "claimed",
  hasPlan: false,
  left: null,
  leftAt: 0,
  message: null,
  embedUrl: null,
  claimUrl: null,
  notice: null,
  framing: false,
};
let embedScript = "";
const listeners = new Set<() => void>();
let leftInflight: Promise<void> | null = null;

function update(patch: Partial<PublikSnapshot>) {
  // Not signed in any more: the next person never sees this balance, also when its answer is still on the way.
  if (patch.state && patch.state !== "claimed") {
    patch = { ...patch, left: null, leftAt: 0 };
    leftInflight = null;
  }
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getSnapshot(): PublikSnapshot {
  return snap;
}

// "Nobody is signed in" and "somebody signed in after it", for the other open tabs of this browser. publik can end a sign-in
// by itself, and then another person can sign in in one tab: the other tabs read the balance again at once. They do not know
// if it is the same person, so nothing else changes there: a text or a paid result stays (signed-out.ts clears at a sign-out).
const SIGN_INS = "gpthero:sign-ins";
function tellSignIn(now: "claimed" | "sign_in") {
  try {
    const last = localStorage.getItem(SIGN_INS);
    if (now === "sign_in") localStorage.setItem(SIGN_INS, "none");
    else if (last === "none") localStorage.setItem(SIGN_INS, String(Date.now()));
  } catch {
    /* storage is blocked: the other tabs look again when a person comes to them */
  }
}
function heardSignIn(e: StorageEvent) {
  if (e.key !== SIGN_INS || snap.state !== "claimed") return;
  leftInflight = null;
  update({ left: null, leftAt: 0 });
  void readLeft();
}

/** The provider sets the hosted flag (from the server) once, before its children render. */
export function initPublik(hosted: boolean, scriptUrl: string) {
  embedScript = scriptUrl;
  if (snap.hosted === hosted) return;
  snap = { ...snap, hosted, state: hosted ? "loading" : "claimed" };
  if (hosted) {
    watchSignOut();
    if (typeof window !== "undefined") window.addEventListener("storage", heardSignIn);
  }
}

/** True in the hosted version (only after the provider mounted; false on the server). */
export function isHostedClient(): boolean {
  return snap.hosted;
}

// ------------------------------------------------------------------ state

let inflight: Promise<PublikSnapshot> | null = null;

/** Read /api/publik/state again (one request at a time). */
export function refresh(): Promise<PublikSnapshot> {
  if (!snap.hosted) return Promise.resolve(snap);
  inflight ??= (async () => {
    try {
      const r = await fetch("/api/publik/state", { cache: "no-store", credentials: "same-origin" });
      const b = (await r.json().catch(() => null)) as Record<string, unknown> | null;
      const state = b?.state;
      if (state === "claimed") update({ state: "claimed", hasPlan: !!b?.hasPlan, message: null, embedUrl: null });
      else if (state === "sign_in")
        update({
          state: "sign_in",
          embedUrl: typeof b?.embedUrl === "string" ? b.embedUrl : null,
          claimUrl: typeof b?.claimUrl === "string" ? b.claimUrl : null,
          message: null,
        });
      else {
        const msg = (b?.message as string) || ((b?.error as { message?: string })?.message ?? UNREACHABLE);
        update({ state: "unreachable", message: msg });
      }
      if (state === "claimed" || state === "sign_in") tellSignIn(state);
    } catch {
      update({ state: "unreachable", message: UNREACHABLE });
    } finally {
      inflight = null;
    }
    return snap;
  })();
  return inflight;
}

/** Read what the person can still use (one request at a time). No answer is no error: the page then says nothing about it. */
export function readLeft(): Promise<void> {
  if (leftInflight) return leftInflight;
  const mine = fetch("/api/publik/left", { cache: "no-store", credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((b: { left?: Balance | null } | null) => {
      if (leftInflight !== mine) return; // another person, or nobody, is here now
      leftInflight = null;
      update({ left: b?.left ?? null, leftAt: Date.now() });
    });
  return (leftInflight = mine);
}

/** For the balance on the page and the line about the cost: when they show, and when the person comes back to the tab. At most
 *  one time in 30 s. While something costs credit, the number on the page stays: the read after it is enough (spending). */
export function freshLeft() {
  if (snap.state !== "claimed" || Date.now() - snap.leftAt <= 30_000) return;
  if (!snap.leftAt || !(paying || paid)) void readLeft();
}

let paying = 0;
let paid: ReturnType<typeof setTimeout> | undefined;

/** Run `work`, which can cost credit. The balance is read again when nothing that costs credit runs for 3 s: one time after
 *  a scan, and one time after a rewrite, whose steps follow each other. */
export async function spending<T>(work: () => Promise<T>): Promise<T> {
  if (!snap.hosted) return work();
  paying++;
  clearTimeout(paid);
  try {
    return await work();
  } finally {
    if (--paying === 0)
      paid = setTimeout(() => {
        paid = undefined;
        if (snap.state === "claimed") void readLeft();
      }, 3000);
  }
}

/** The state, read once (the first call loads it). */
export function ensureLoaded(): Promise<PublikSnapshot> {
  if (!snap.hosted || snap.state !== "loading") return Promise.resolve(snap);
  return refresh();
}

// ------------------------------------------------------------------ embed.js and the frames

let embedLoad: Promise<boolean> | null = null;

/** Load publik's embed.js once. True when window.Publik is there. */
export function loadEmbed(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Publik) return Promise.resolve(true);
  if (!embedScript) return Promise.resolve(false);
  embedLoad ??= new Promise<boolean>((done) => {
    const s = document.createElement("script");
    s.src = embedScript;
    s.async = true;
    s.dataset.publikEmbed = "";
    const timer = setTimeout(() => done(!!window.Publik), 10_000);
    s.onload = () => {
      clearTimeout(timer);
      done(!!window.Publik);
    };
    s.onerror = () => {
      clearTimeout(timer);
      embedLoad = null; // a later press tries again
      s.remove();
      done(false);
    };
    document.head.appendChild(s);
  });
  return embedLoad.then((ok) => ok || !!window.Publik);
}

function withReturn(url: string): string {
  return url + (url.includes("?") ? "&" : "?") + "return_to=" + encodeURIComponent(location.href);
}

/**
 * Show the publik sign-in in a frame over the page (Publik.signIn), then read the state again.
 * True when the person is signed in afterwards. With no embed.js (blocked or down), publik's claim page opens in
 * this tab with return_to, as the publik reference module does.
 */
export async function signIn(): Promise<boolean> {
  if (!snap.hosted) return true;
  let s = await ensureLoaded();
  if (s.state === "claimed") return true;
  if (s.state !== "sign_in") s = await refresh();
  if (s.state === "claimed") return true;
  if (s.state === "unreachable") {
    update({ notice: { kind: "unreachable", message: s.message || UNREACHABLE } });
    return false;
  }
  const ok = await loadEmbed();
  if (!s.embedUrl || !ok || !window.Publik) {
    if (s.claimUrl) location.assign(withReturn(s.claimUrl));
    return false;
  }
  update({ framing: true });
  try {
    await window.Publik.signIn({ embedUrl: s.embedUrl }).catch(() => null);
  } finally {
    update({ framing: false });
  }
  return (await refresh()).state === "claimed";
}

/** The gate before an action that needs the engine: true at once when signed in, else the sign-in frame first. */
export async function requireSignIn(): Promise<boolean> {
  if (!snap.hosted) return true;
  const s = await ensureLoaded();
  if (s.state === "claimed") return true;
  return signIn();
}

/** "Get a plan": the plans in a frame over the page. The server reads the plan URL now (its ticket lasts 30 minutes). */
export async function getPlan(): Promise<void> {
  update({ notice: null });
  let p: { insideUrl?: string | null; url?: string | null } | null = null;
  try {
    const r = await fetch("/api/publik/plan", { method: "POST", cache: "no-store", credentials: "same-origin" });
    p = r.ok ? await r.json() : null;
    if (r.status === 401) {
      await signIn();
      return;
    }
  } catch {
    update({ notice: { kind: "unreachable", message: UNREACHABLE } });
    return;
  }
  if (p?.insideUrl && (await loadEmbed()) && window.Publik) {
    update({ framing: true });
    try {
      await window.Publik.signIn({ embedUrl: p.insideUrl }).catch(() => null);
    } finally {
      update({ framing: false });
    }
    await refresh();
    void readLeft();
    return;
  }
  if (p?.url) location.assign(p.url);
}

export function dismissNotice() {
  update({ notice: null });
}

export function showUnreachable(message?: string | null) {
  update({ notice: { kind: "unreachable", message: message || UNREACHABLE } });
}

/**
 * The one place where the browser reacts to a publik error from the server (hosted version):
 *   402 insufficient_credit  the message and one button, "Get a plan" (the provider shows it)
 *   401 sign_in_required     the sign-in frame, for an action the person started (not for a page load)
 * Returns true when it handled the error.
 */
export function handlePublikError(status: number, code: string | undefined, message: string | undefined, action: boolean): boolean {
  if (!snap.hosted) return false;
  if (status === 402 || code === "insufficient_credit") {
    update({ notice: { kind: "plan", message: message || "Your publik balance is too low for this." } });
    return true;
  }
  if (status === 401 && code === "sign_in_required") {
    update({ state: "loading" });
    if (action) void signIn();
    return true;
  }
  if (code === "publik_unreachable") {
    update({ notice: { kind: "unreachable", message: message || UNREACHABLE } });
    return true;
  }
  return false;
}

/** Sign out of publik in this browser: clears the two cookies, and the texts and rewrites in every open tab. Only the
 *  server can clear the cookies: with no answer the person is still signed in, and the page says so. */
export async function signOut(): Promise<void> {
  const end = startSignOut();
  const ok = await fetch("/api/publik/signout", { method: "POST", credentials: "same-origin" }).then((r) => r.ok, () => false);
  if (!ok) {
    end("failed");
    update({ notice: { kind: "still_signed_in" } });
    return;
  }
  update({ state: "loading" });
  await refresh();
  end("done");
}
