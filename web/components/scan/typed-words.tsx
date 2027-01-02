"use client";

// Words that a person typed into the scanned text and did not scan have no scan (result-view.tsx). An action that throws
// them away goes through beforeLosingWords: with such words the dialog asks first, else it runs at once. A reload, the logo
// and Back do not throw them away: lib/scan/typed-draft.ts keeps them.

import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { keepTyped } from "@/lib/scan/typed-draft";

let typed = false;
let waiting: (() => void) | null = null;
const listeners = new Set<() => void>();

function ask(action: (() => void) | null) {
  waiting = action;
  for (const l of listeners) l();
}

export function beforeLosingWords(action: () => void) {
  if (typed) ask(action);
  else action();
}

/** The result view has typed words that no scan has. */
export function useTypedWords(now: boolean) {
  useEffect(() => {
    typed = now;
    return () => void (typed = false);
  }, [now]);
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const keep = () => ask(null);

export function TypedWordsDialog() {
  const action = useSyncExternalStore(subscribe, () => waiting, () => null);
  useEffect(() => keep, []); // the page went away (Back of the browser): the next text has no question
  return (
    <Modal open={!!action} onClose={keep} labelledBy="typed-words-title" width={420}>
      <div data-testid="typed-words">
        <h2 id="typed-words-title" className="text-[18px] font-semibold leading-7 text-ink">
          You changed this text
        </h2>
        <p className="mt-1 text-[14px] leading-6 text-muted">You did not scan your changes. If you go on, they are lost.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button variant="dark" size="md" onClick={keep}>
            Keep my changes
          </Button>
          <Button
            variant="white"
            size="md"
            onClick={() => {
              keep();
              keepTyped("result", "");
              action?.();
            }}
          >
            Go on without them
          </Button>
        </div>
      </div>
    </Modal>
  );
}
