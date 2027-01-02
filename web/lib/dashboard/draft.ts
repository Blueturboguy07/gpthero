// The text of the dashboard editor, kept in this browser tab.
import { keepTyped } from "@/lib/scan/typed-draft";

export const DRAFT_KEY = "litmus:dashboard-draft";

/** A link from the editor to the Humanizer takes the text along. */
export function toHumanizer() {
  try {
    const text = (JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as { text?: string }).text;
    if (text?.trim()) keepTyped("scanner", text, "paste");
  } catch {
    /* storage is blocked: the Humanizer opens empty */
  }
}
