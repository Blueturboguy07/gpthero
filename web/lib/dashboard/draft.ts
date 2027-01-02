// The text of the dashboard editor, kept in this browser tab.
import { keepTyped, typedDraft } from "@/lib/scan/typed-draft";

export const DRAFT_KEY = "litmus:dashboard-draft";
/** The text that the Humanizer got the last time. */
const TAKEN_KEY = "litmus:dashboard-taken";

/** A link from the editor to the Humanizer takes the text along. When the same text is there already, maybe with changes of
 *  the person, it stays as it is there. */
export function toHumanizer() {
  try {
    const text = (JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as { text?: string }).text;
    if (!text?.trim() || (typedDraft("scanner") && sessionStorage.getItem(TAKEN_KEY) === text)) return;
    keepTyped("scanner", text, "paste");
    sessionStorage.setItem(TAKEN_KEY, text);
  } catch {
    /* storage is blocked: the Humanizer opens empty */
  }
}
