"use client";

// "Show details" of the humanizer. Closed: only "Working", then the finished text. Open: the rounds, the scores and the
// versions. The choice stays in this browser until the next sign-out, because it holds the mark of the last one.

import { useSyncExternalStore } from "react";
import { lastSignOut } from "@/lib/publik/signed-out";

const KEY = "gpthero:humanizer-details";
const listeners = new Set<() => void>();
let open: boolean | undefined;

function detailsOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (open ??= localStorage.getItem(KEY) === `open ${lastSignOut()}`);
  } catch {
    return (open ??= false); // storage is blocked: the choice stays until the page goes away
  }
}

export function showDetails(next: boolean) {
  open = next;
  try {
    if (next) localStorage.setItem(KEY, `open ${lastSignOut()}`);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage is blocked */
  }
  for (const l of listeners) l();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Only a run reads it, and a page starts without one: the first picture of a page is the same for both choices. */
export const useDetails = () => useSyncExternalStore(subscribe, detailsOpen, detailsOpen);
