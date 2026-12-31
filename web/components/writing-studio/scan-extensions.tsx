"use client";

import { useCallback } from "react";
import { Type } from "lucide-react";
import type { ResultTabContext, ScanExtensions } from "@/components/scan/types";
import { FeedbackPenIcon } from "@/components/scan/icons";
import { ResultFeedback } from "./review/result-feedback";
import { BAND_STYLE, VocabPanel, type VocabMark } from "./vocab/vocab-panel";

/**
 * Slot of the "writing-studio" package in the shared result view (/scan and the dashboard scan page).
 * - AI tab, "AI Vocab" segment: the VocabPanel (bands, "x times more likely", alternatives in five
 *   registers; alternatives are copied, because the result view has no in-place replace).
 * - Feedback tab: an inline expert review (reviewer picker, scores, comments anchored in the document).
 *
 * Rules: import shared code from exact files, not from the "@/components/scan" barrel (import cycle).
 */
function ResultVocab({ ctx }: { ctx: ResultTabContext }) {
  const { setMarks, focusRange, setActiveMarkId } = ctx;
  const onMarks = useCallback(
    (marks: VocabMark[] | null) =>
      setMarks(
        (marks ?? []).map((m) => ({
          id: m.id,
          start: m.start,
          end: m.end,
          color: BAND_STYLE[m.band].fill,
          underline: BAND_STYLE[m.band].line,
          label: m.label,
        })),
      ),
    [setMarks],
  );
  return (
    <VocabPanel
      padded={false}
      text={ctx.text}
      onMarks={onMarks}
      activeMarkId={ctx.activeMarkId}
      onFocus={(start, end, id) => {
        setActiveMarkId(id);
        focusRange(start, end, "beside");
      }}
      onShowInText={focusRange}
    />
  );
}

export const scanExtensions: ScanExtensions = {
  tabs: [
    {
      key: "feedback",
      label: "Feedback",
      icon: <FeedbackPenIcon />,
      render: (ctx) => <ResultFeedback ctx={ctx} />,
    },
  ],
  aiSegments: [
    {
      key: "vocab",
      label: "AI Vocab",
      icon: <Type className="size-4 text-blue-400" />,
      render: (ctx) => <ResultVocab ctx={ctx} />,
    },
  ],
};
