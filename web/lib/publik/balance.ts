// What a person has left, in words (hosted version). Pure functions: the same words in every bar and in the settings.
// A person with no plan sees the balance in dollars. With a plan: only the share of the plan that is left, never an amount.
import { runUse, type Left } from "@/lib/scan/humanizer-cost";

export interface Balance extends Left {
  onPlan: boolean;
  /** credit next to the plan: bought, or a gift */
  extra: boolean;
  /** when the plan is full again (ISO), or null */
  resetsAt: string | null;
  /** publik's page where this person adds credit, or null */
  url: string | null;
}

/** The words of publik's own pages: whole percent, "under 1%" for a share that is not zero, 100% only when nothing is used. */
function share(x: number): string {
  const p = Math.round(Math.min(1, Math.max(0, x)) * 100);
  return p === 0 && x > 0 ? "under 1%" : p === 100 && x < 1 ? "99%" : `${p}%`;
}

export function balanceWords(b: Balance): string {
  if (!b.onPlan) return `$${(Math.max(0, b.left) / 1_000_000).toFixed(2)} left`;
  return b.plan > 0 ? `${share(b.planLeft / b.plan)} of your plan left` : "Your plan is active";
}

const WORDS = 500;
/** "empty": less than one cent. "low": a rewrite of 500 words can use more than all that is left. */
export function balanceLevel(b: Balance): "ok" | "low" | "empty" {
  return b.left < 10_000 ? "empty" : b.left < runUse(WORDS) ? "low" : "ok";
}

/** The second line in the settings. Null: nothing to add. */
export function balanceNote(b: Balance): string | null {
  const day = b.onPlan && b.resetsAt ? new Date(b.resetsAt) : null;
  const resets = day && !Number.isNaN(+day) ? `Your plan resets on ${day.toLocaleDateString("en-US", { month: "long", day: "numeric" })}.` : "";
  const level = balanceLevel(b);
  const first =
    level === "empty"
      ? `There is not enough left for a rewrite. ${b.onPlan ? "Add credit to go on now." : "Add credit or take a plan to go on."}`
      : level === "low"
        ? `This can be too little for a rewrite of ${WORDS} words. A scan uses much less.`
        : !b.extra
          ? ""
          : b.planLeft > 0
            ? "You also have extra credit."
            : "Your extra credit pays now.";
  return [first, resets].filter(Boolean).join(" ") || null;
}
