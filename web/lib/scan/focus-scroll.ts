/**
 * When `focusRange` of a result tab may scroll to the range:
 * - "always": a button that only goes to the text ("Show in text").
 * - "beside": a click on a row that opens details. It scrolls only while the document is a column of its own beside
 *   the panel. Below 1024px both share one page, so the jump would hide the details; <ShowInText> goes there.
 * - "never": pointer over a row, or keyboard focus. The range only flashes.
 */
export type FocusScroll = "always" | "beside" | "never";

/** 64rem is the `lg` breakpoint, where the document and the panel get their own scroll. */
export function mayScroll(scroll: FocusScroll): boolean {
  return scroll === "always" || (scroll === "beside" && window.matchMedia("(min-width: 64rem)").matches);
}
