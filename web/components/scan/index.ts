// Result view and scanner components (shared, read-only for package agents).
// Contract and example: docs/BUILD.md, section "Result view contract".
export { ResultView } from "./result-view";
export type { ResultViewProps } from "./result-view";
export { ScannerCard } from "./scanner-card";
export { AiTab, sentenceMarks, vocabMarks } from "./ai-tab";
export { HighlightedText } from "./highlighted-text";
export { VerdictBlock, ProbabilityChips } from "./verdict";
export { ImpactBar, IntensityDots } from "./impact";
export { PlagiarismTab, HallucinationTab, FeedbackTab, HANDOFF_KEY, handoffText } from "./source-tabs";
export { PrivacyModal } from "./privacy-modal";
export { ExportMenu, reportText } from "./export";
export { DetectorRingIcon, SourceSpiralIcon, PlagiarismDocIcon, FeedbackPenIcon } from "./icons";
export type { Mark, ResultTab, ResultTabContext, AiSegment, ScanExtensions } from "./types";
export { mergeByKey } from "./extensions";
