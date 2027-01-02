"use client";

// Sign in with publik in the browser (hosted version). The root layout renders <PublikProvider hosted embedScript>
// with the server's flag; in the local version (hosted false) nothing here shows and nothing loads.
//   usePublik()     {hosted, state, hasPlan, left, leftAt, signIn(), getPlan(), refresh(), requireSignIn()}
//   useHosted()     the flag alone
//   <PublikGate>    a centered "Sign in with publik" card in place of its children until the person signed in
//   The notice      "Get a plan" after a 402, "publik is not reachable" with Retry, or a sign-out that did not work
//                   (lib/publik/client.ts)

import { BugButton } from "@/components/report/bug-button";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import {
  dismissNotice,
  ensureLoaded,
  getPlan,
  getSnapshot,
  initPublik,
  loadEmbed,
  refresh,
  requireSignIn,
  signIn,
  signOut,
  subscribe,
  type PublikSnapshot,
} from "@/lib/publik/client";

export function PublikProvider({ hosted, embedScript, children }: { hosted: boolean; embedScript: string; children: ReactNode }) {
  // Before any child renders: the fetch helpers read the flag from the module (idempotent).
  initPublik(hosted, embedScript);
  useEffect(() => {
    if (!hosted) return;
    void ensureLoaded();
    void loadEmbed();
  }, [hosted]);
  return (
    <>
      {children}
      {hosted ? <PublikNotice /> : null}
    </>
  );
}

function useSnapshot(): PublikSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function usePublik() {
  const s = useSnapshot();
  return { hosted: s.hosted, state: s.state, hasPlan: s.hasPlan, left: s.left, leftAt: s.leftAt, message: s.message, framing: s.framing, signIn, getPlan, refresh, requireSignIn };
}

export function useHosted(): boolean {
  return useSnapshot().hosted;
}

function PublikNotice() {
  const s = useSnapshot();
  const n = s.notice;
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={!!n} onClose={dismissNotice} labelledBy="publik-notice-title" showClose width={440}>
      {n?.kind === "plan" ? (
        <div className="flex flex-col items-center text-center" data-testid="publik-plan-notice">
          <h2 id="publik-notice-title" className="text-[16px] font-semibold leading-6 text-ink" data-testid="publik-plan-message">
            {n.message}
          </h2>
          <Button variant="dark" size="md" className="mt-5" data-testid="publik-get-plan" onClick={() => void getPlan()}>
            Get a plan
          </Button>
        </div>
      ) : n?.kind === "unreachable" ? (
        <div className="flex flex-col items-center text-center" data-testid="publik-unreachable">
          <h2 id="publik-notice-title" className="text-[18px] font-semibold leading-7 text-ink">
            publik is not reachable
          </h2>
          <p className="mt-2 text-[14px] leading-6 text-muted">{n.message}</p>
          <Button
            variant="dark"
            size="md"
            className="mt-5"
            onClick={async () => {
              const r = await refresh();
              if (r.state !== "unreachable") dismissNotice();
            }}
          >
            Retry
          </Button>
        </div>
      ) : n?.kind === "still_signed_in" ? (
        <div className="flex flex-col items-center text-center" data-testid="publik-still-signed-in">
          <h2 id="publik-notice-title" className="text-[18px] font-semibold leading-7 text-ink">
            You are still signed in
          </h2>
          <p className="mt-2 text-[14px] leading-6 text-muted">
            GPTHero did not answer, so the sign-out did not work. The scans and the rewrites in your open tabs are deleted. Check your connection and try again.
          </p>
          <Button
            variant="dark"
            size="md"
            className="mt-5"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              await signOut();
              setBusy(false);
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </Modal>
  );
}

/** In the hosted version: the children only for a person who signed in; else one centered card. */
export function PublikGate({ children }: { children: ReactNode }) {
  const s = useSnapshot();
  if (!s.hosted || s.state === "claimed") return <>{children}</>;
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <BugButton floating />
      <div className="w-full max-w-[400px] rounded-2xl border border-line bg-white p-8 text-center shadow-depth1" data-testid="publik-gate">
        {s.state === "loading" ? (
          <Spinner className="mx-auto size-5 text-muted" />
        ) : s.state === "unreachable" ? (
          <>
            <h1 className="text-[18px] font-semibold leading-7 text-ink">publik is not reachable</h1>
            <p className="mt-2 text-[14px] leading-6 text-muted">{s.message || "publik is not reachable. Check your connection."}</p>
            <Button variant="dark" size="md" className="mt-5" onClick={() => void refresh()}>
              Retry
            </Button>
          </>
        ) : (
          <>
            <h1 className="text-[18px] font-semibold leading-7 text-ink">Sign in with publik</h1>
            <p className="mt-2 text-[14px] leading-6 text-muted">
              GPTHero uses your publik account. The sign-in opens over this page. No new tab opens.
            </p>
            <Button variant="dark" size="md" className="mt-5" data-testid="publik-gate-sign-in" loading={s.framing} onClick={() => void signIn()}>
              Sign in with publik
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** One text for the local version and one for the hosted version (any component, server or client). */
export function HostedText({ local, hosted }: { local: ReactNode; hosted: ReactNode }) {
  return <>{useHosted() ? hosted : local}</>;
}
