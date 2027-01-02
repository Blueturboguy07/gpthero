import type { ReactNode } from "react";
import type { DetectResult } from "@/lib/scan/types";
import type { FocusScroll } from "@/lib/scan/focus-scroll";
import type { LabelSurface, SourceAnswer } from "@/lib/scan/labels";

/**
 * A highlighted range in the document pane. Offsets are ENGINE offsets
 * (Python code points into the scanned text); the view converts them.
 */
export interface Mark {
  start: number;
  end: number;
  /** background color */
  color?: string;
  /** underline color (2px) */
  underline?: string;
  /** short text for the hover bubble */
  label?: string;
  /** stable id, used for focus and click callbacks */
  id?: string;
  /** extra class of the highlighted span (for example an animation) */
  className?: string;
}

/** What a result tab receives. */
export interface ResultTabContext {
  /** the text that was scanned (engine offsets index into it) */
  text: string;
  /** the editor text now (differs from `text` after an edit) */
  currentText: string;
  /** the version of the humanizer that the document shows in place of `currentText` */
  rewrite?: string;
  /** AI scan result; null while scanning or when only a source check ran */
  result: DetectResult | null;
  /** Set the document highlights while this tab is active (null = default AI highlights). */
  setMarks: (marks: Mark[] | null) => void;
  /** Flash a range (engine offsets) of the document and scroll to it, if `scroll` allows it (default "always"). */
  focusRange: (start: number, end: number, scroll?: FocusScroll) => void;
  /** Switch the active tab. */
  setTab: (key: string) => void;
  /** id of the mark that the user clicked in the document (sentence marks use "s-<index>") */
  activeMarkId: string | null;
  setActiveMarkId: (id: string | null) => void;
  /**
   * Id of this scan in the labels store. Only /scan and the dashboard scan page set it; the AI tab then
   * records thumbs ratings (otherwise a rating is a local toast only).
   */
  scanId?: string;
  /** Where the scan lives: "scan_page" (default) or "dashboard". */
  labelSurface?: LabelSurface;
  /** The before-verdict answer "who wrote this text?" of this scan, if any (the "You said" line). */
  sourceAnswer?: SourceAnswer | null;
  /** Called after "Undo" on the "You said" line deleted the answer. */
  onAnswerUndone?: () => void;
  /** "Humanize this text" after an edit: scan `currentText` and start its rewrite. Only /scan sets it. */
  onHumanizeEdited?: () => void;
  /** From 1024px the document beside the tab shows the version that the humanizer made. Missing: the tab shows it itself. */
  showsRewrite?: boolean;
}

/** A tab of the result panel. A tab with the key of a built-in tab replaces it. */
export interface ResultTab {
  /** built-in keys: "ai", "feedback", "plagiarism" */
  key: string;
  label: string;
  icon?: ReactNode;
  /** green dot after the label (unseen result) */
  dot?: boolean;
  render: (ctx: ResultTabContext) => ReactNode;
}

/** A segment of the AI tab's segmented control. Built-in keys: "sentences", "patterns", "vocab". */
export interface AiSegment {
  key: string;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  render: (ctx: ResultTabContext) => ReactNode;
}

/**
 * What a package adds to the shared result view. Each package with a slot owns
 * its file: web/components/<key>/scan-extensions.tsx (export `scanExtensions`).
 */
export interface ScanExtensions {
  /** Extra tabs; a tab with a built-in key ("ai", "feedback", "plagiarism") replaces it. */
  tabs?: ResultTab[];
  /** Extra or replacement segments of the AI tab ("sentences", "patterns", "vocab"). */
  aiSegments?: AiSegment[];
}
