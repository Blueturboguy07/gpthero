// What a rewrite can use, said in one line before it starts. Pure functions. The numbers are only here.

import { HUMANIZER_MAX_WORDS, PART_TARGET_WORDS } from "./humanizer-parts";

/** [words of one part, use]. At most one of ten runs uses more than this: 512 finished runs of Dec 23 to 31, 2026,
 *  calculated for the order "AI check first, then Claude" at the prices of Dec 31, 2026 (two times the list price). They had
 *  5 rounds. Rounds 6 to 10 add at most 30 sweeps at 5.6 for each word (170 real sweeps of Dec 31, texts of 720 to 910
 *  words). The unit is the one of the publik wallet (*_micros). Between two rows the use grows evenly. */
const USE: [number, number][] = [
  [100, 100_000],
  [500, 335_000],
  [700, 435_000],
  [1000, 610_000],
  [2500, 1_335_000],
];

/** What a person can still use, in the unit of the publik wallet. */
export interface Left {
  /** all together: the plan, bought credit and free credit */
  left: number;
  /** the plan for the whole month (0: no plan), and what is left of it */
  plan: number;
  planLeft: number;
}

/** The use of a rewrite of `words` words, each part on its own (humanizer-parts.ts). */
export function runUse(words: number): number {
  const parts = words <= HUMANIZER_MAX_WORDS ? 1 : Math.ceil(words / PART_TARGET_WORDS);
  const w = Math.max(words / parts, USE[0][0]);
  const row = USE.findIndex(([n]) => n >= w);
  const i = row < 0 ? USE.length - 1 : Math.max(1, row);
  const [[w0, u0], [w1, u1]] = [USE[i - 1], USE[i]];
  return parts * (u0 + ((w - w0) / (w1 - w0)) * (u1 - u0));
}

const SHARES: [number, string][] = [
  [1 / 10, "a tenth"],
  [1 / 5, "a fifth"],
  [1 / 4, "a quarter"],
  [1 / 3, "a third"],
  [1 / 2, "half"],
  [2 / 3, "two thirds"],
  [3 / 4, "three quarters"],
];
/** The next larger share that has a short name. */
function share(x: number): string {
  const name = SHARES.find(([n]) => x <= n * 1.05)?.[1];
  return name ? `up to about ${name}` : "nearly all";
}

/** The line before a rewrite of `words` words. Null: it uses at most a tenth of what is left, or publik did not say what
 *  is left. Against the plan while the plan can pay for it alone, else against all that is left. Never an amount. */
export function costLine(words: number, l: Left | null): string | null {
  const use = runUse(words);
  if (!l || !(l.left > 0) || use <= l.left / 10) return null;
  const ofPlan = use <= l.planLeft && use > l.plan / 10;
  const what =
    use >= l.left ? "all that you have left" : ofPlan ? `${share(use / l.plan)} of your plan for this month` : `${share(use / l.left)} of what you have left`;
  return `This text can use ${what}. You can stop at any time and keep the last version.`;
}
