// Shared types of the dashboard package (client and server).
import type { DetectResult } from "@/lib/scan/types";
import type { PlagiarismResponse, SourceCheckResult } from "@/lib/scan/source-check";
import type { ReviewResult } from "@/lib/writing-studio/types";

export type FeatureKey = "ai" | "plagiarism" | "hallucination" | "feedback";

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  ai: "Advanced AI Scan",
  plagiarism: "Plagiarism Check",
  hallucination: "AI Hallucinations",
  feedback: "Expert Feedback",
};

/** Summary of POST /api/engine/writing-studio/review; `raw` keeps the full review for the Feedback tab. */
export interface FeedbackResult {
  score: number;
  summary: string;
  criteria?: { name: string; score: number; comment: string }[];
  reviewer?: { id: string; name: string };
  raw?: ReviewResult;
}

export interface StoredResult {
  ai?: DetectResult;
  plagiarism?: PlagiarismResponse;
  hallucination?: SourceCheckResult;
  feedback?: FeedbackResult;
  /** features that were selected but whose engine is missing */
  unavailable?: FeatureKey[];
  /** error text per feature */
  errors?: Partial<Record<FeatureKey, string>>;
}

export type AiClass = "human" | "mixed" | "ai";

/** Fields the history table needs. Computed when the scan is stored. */
export interface ScanSummary {
  aiClass: AiClass | null;
  /** 0..100, null when no AI scan */
  aiProbability: number | null;
  /** 0..100, null when not scanned */
  plagiarism: number | null;
  /** expert feedback score 0..100 */
  reviewer: number | null;
}

export interface ScanListItem {
  id: string;
  title: string;
  author: string;
  created: string;
  folder: string | null;
  words: number;
  credits: number;
  selected: FeatureKey[];
  summary: ScanSummary;
}

export interface ScanRecord extends ScanListItem {
  text: string;
  result: StoredResult;
}

export interface Folder {
  id: string;
  name: string;
  created: string;
}

export interface Profile {
  firstName: string;
  lastName: string;
  role: string;
  level: string;
  email: string;
}

export const DEFAULT_PROFILE: Profile = { firstName: "", lastName: "", role: "Student", level: "College/University", email: "" };

/** Same limit as the engine (LITMUS_MAX_CHARS, 60,000): a longer text cannot be scanned, so it is not stored. */
export const MAX_TEXT_CHARS = 60_000;

export interface Usage {
  /** Words of the scans saved in the chosen window (a count, not a limit). */
  wordsUsed: number;
  scans: number;
  composition: { ai: number; mixed: number; human: number };
  period: UsagePeriod;
}
export type UsagePeriod = "month" | "30d" | "90d";

export interface Summary {
  /** Words of the scans saved this month (a count, not a limit). */
  wordsUsed: number;
  scans: number;
  profile: Profile;
  folders: Folder[];
}
