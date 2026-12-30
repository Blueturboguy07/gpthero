// Which texts get the dialog "Who wrote this text?": the first 3 texts of a browser, then every 5th one
// (texts 1, 2, 3, 8, 13, 18 ...). A text counts when a new AI scan of it finishes; a re-scan does not count.
// No imports: tests/ask-rule.test.mjs runs this file with node.

export const ASK_FIRST = 3;
export const ASK_EVERY = 5;

/** Does text number `n` (the first text is 1) get the question? */
export function isAsked(n: number): boolean {
  return n <= ASK_FIRST || (n - ASK_FIRST) % ASK_EVERY === 0;
}

/** The share of texts like number `n` that get the question (p_ask of the labels record). */
export function askChance(n: number): number {
  return n <= ASK_FIRST ? 1 : 1 / ASK_EVERY;
}

/**
 * The number of texts of this browser. Each call reads the storage again, so that all open tabs share one count.
 * When the storage is blocked, the count stays in memory.
 */
export function textCounter(storage: () => Pick<Storage, "getItem" | "setItem"> | null, key: string) {
  let memory = 0;
  let kept = true; // false when the last write did not reach the storage
  const read = () => {
    try {
      const s = storage();
      // The storage is the truth, so that "Clear" also counts in an open page.
      return s && kept ? Math.floor(Number(s.getItem(key))) || 0 : memory;
    } catch {
      return memory;
    }
  };
  const write = (n: number) => {
    memory = n;
    try {
      storage()?.setItem(key, String(n));
      kept = true;
    } catch {
      kept = false; // storage full or blocked
    }
  };
  return {
    /** One more text. Returns its number. */
    next(): number {
      const n = read() + 1;
      write(n);
      return n;
    },
  };
}
