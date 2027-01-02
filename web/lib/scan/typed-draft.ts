"use client";

// Words that a person typed and did not scan yet. They stay in this browser tab (sessionStorage), like the scan itself: after
// a reload, the logo or Back of the browser they are there again. Keys with "litmus:" go away at the sign-out
// (lib/publik/signed-out.ts) and with the tab. The draft of the writing studio is another one (lib/writing-studio/draft.ts):
// it also stays after a sign-out.

import { useEffect, useRef } from "react";

export interface TypedDraft {
  text: string;
  /** scanner card: how the text came in. Changes in a scanned text: which scan they belong to */
  of?: string;
}

/** The scanner card of every page, the plagiarism card, and the changes in the scanned text of the result view. */
type Slot = "scanner" | "plagiarism" | "result";
const key = (slot: Slot) => `litmus:typed-${slot}`;

export function typedDraft(slot: Slot): TypedDraft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(key(slot)) ?? "null") as TypedDraft | null;
    return d && typeof d.text === "string" ? d : null;
  } catch {
    return null;
  }
}

/** No text: nothing to keep. */
export function keepTyped(slot: Slot, text: string, of?: string) {
  try {
    if (text) sessionStorage.setItem(key(slot), JSON.stringify({ text, of } satisfies TypedDraft));
    else sessionStorage.removeItem(key(slot));
  } catch {
    /* storage is full or blocked: the words are only on the screen */
  }
}

/** The text field of a card: `restore` gets the kept words one time, when the page opens. */
export function useTypedDraft(slot: Slot, text: string, of: string | undefined, restore: (d: TypedDraft) => void) {
  const opened = useRef(false);
  useEffect(() => {
    const kept = opened.current ? null : typedDraft(slot);
    opened.current = true;
    if (kept) restore(kept);
    else keepTyped(slot, text, of);
    // `restore` is a new function in each render: only a new text counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, text, of]);
}
