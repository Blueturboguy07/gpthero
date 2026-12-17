"use client";

import { createContext, useContext } from "react";
import type { StudioEditorApi } from "../editor/studio-editor";
import type { ReplayRecorder } from "@/lib/writing-studio/recorder";

export type StudioTab = "scan" | "proofread" | "vocab" | "review" | "replay";

export interface StudioSelection {
  start: number;
  end: number;
  text: string;
}

export interface StudioCtx {
  api: StudioEditorApi | null;
  /** current plain text of the document */
  text: string;
  title: string;
  selection: StudioSelection | null;
  tab: StudioTab;
  setTab: (t: StudioTab) => void;
  recorder: ReplayRecorder | null;
  /** register a click handler for a highlight layer (one per layer) */
  onLayerClick: (layer: string, fn: ((id: string) => void) | null) => void;
  /** register a handler for items that the editor dropped because their text changed */
  onLayerDropped: (layer: string, fn: ((ids: string[]) => void) | null) => void;
  /** options given by the page (for example the template to review with) */
  options: StudioOptions;
}

export interface StudioOptions {
  /** run the proofread when the studio opens with handed-over text */
  autoProofread?: boolean;
  /** expert-feedback template or saved reviewer id to preselect */
  reviewerId?: string;
  autoReview?: boolean;
  autoVocab?: boolean;
  autoScan?: boolean;
}

export const StudioContext = createContext<StudioCtx | null>(null);

export function useStudio(): StudioCtx {
  const c = useContext(StudioContext);
  if (!c) throw new Error("useStudio outside WritingStudio");
  return c;
}

export const MIN_CHARS = 250;
