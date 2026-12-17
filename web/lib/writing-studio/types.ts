// Types of the writing-studio package (engine routes under /v1/writing-studio and the browser parts).

export type SuggestionGroup = "grammar" | "clarity";

/** A proofread suggestion. Offsets are UTF-16 offsets into the editor text at check time. */
export interface Suggestion {
  id: string;
  start: number;
  end: number;
  original: string;
  replacement: string;
  alternatives?: string[];
  note: string;
  group: SuggestionGroup;
  /** short label: Spelling, Grammar, Wordiness, ... */
  kind: string;
  source: "harper" | "llm";
  /** Harper found a problem but has no replacement (for example an unknown word) */
  noFix?: boolean;
}

/** Engine suggestion (code point offsets). */
export interface EngineSuggestion {
  start: number;
  end: number;
  original: string;
  replacement: string;
  note: string;
  group: SuggestionGroup;
  kind: string;
  source: "llm";
  context_start?: number;
  context_end?: number;
}

export interface ProofreadPart {
  pass: "grammar" | "clarity";
  chunk: number;
  of: number;
  suggestions: EngineSuggestion[];
  seconds: number;
  model: string;
}

export interface WritingStats {
  words: number;
  characters: number;
  characters_no_spaces?: number;
  sentences: number;
  paragraphs: number;
  syllables?: number;
  avg_sentence_words?: number;
  sentence_length_sd?: number;
  longest_sentence_words?: number;
  long_sentences?: number;
  avg_word_length?: number;
  unique_words?: number;
  lexical_diversity?: number;
  difficult_words?: number;
  flesch_reading_ease?: number;
  flesch_reading_ease_label?: string;
  flesch_kincaid_grade?: number;
  grade_label?: string;
  gunning_fog?: number;
  smog_index?: number;
  coleman_liau_index?: number;
  automated_readability_index?: number;
  dale_chall?: number;
  text_standard?: string;
  reading_time_seconds?: number;
  speaking_time_seconds?: number;
  empty?: boolean;
}

/* ---------------------------------------------------------------- AI vocabulary */

export type VocabBand = "Very high" | "High" | "Moderate" | "Low";

export interface VocabMatch {
  start: number;
  end: number;
  /** the matched text as written */
  text: string;
  /** the list entry (lower case) */
  phrase: string;
  /** x times more likely in AI text; null for entries that come only from an open list */
  ratio: number | null;
  band: VocabBand;
  sources: string[];
}

export interface VocabEntrySummary {
  phrase: string;
  ratio: number | null;
  band: VocabBand;
  count: number;
  sources: string[];
  /** indexes into matches */
  matches: number[];
}

export interface VocabResponse {
  matches: VocabMatch[];
  phrases: VocabEntrySummary[];
  words: number;
  per_1000_words: number;
  list_size: number;
}

export interface VocabListEntry {
  phrase: string;
  n: number;
  ratio: number | null;
  band: VocabBand;
  ai_df: number;
  human_df: number;
  sources: string[];
}

export interface VocabSource {
  key: string;
  name: string;
  license: string;
  url?: string;
  detail?: string;
  entries?: number;
}

export interface VocabListResponse {
  total: number;
  entries: VocabListEntry[];
  bands: Record<VocabBand, number>;
  meta: { built_at: string; n_ai_docs: number; n_human_docs: number; sources: VocabSource[]; method: string };
}

export const REGISTERS = ["Academic", "Business", "Simple", "Casual", "Creative"] as const;
export type Register = (typeof REGISTERS)[number];

export interface AlternativesResponse {
  phrase: string;
  registers: Record<Register, string[]>;
  model: string;
}

/* ---------------------------------------------------------------- expert feedback */

export interface Criterion {
  id: string;
  name: string;
  description: string;
  /** what a top score looks like */
  guidance?: string;
}

export interface Reviewer {
  id: string;
  name: string;
  category: "Professional" | "Academic" | "Exam types" | "Custom";
  group?: string;
  summary: string;
  icon?: string;
  doc_type?: string;
  scale: { min: number; max: number; labels?: Record<string, string> };
  criteria: Criterion[];
  focus?: string;
  tone?: string;
  grade_level?: string;
  custom?: boolean;
  created_at?: number;
}

export interface CriterionScore {
  id: string;
  name: string;
  /** null when the model did not score it */
  score: number | null;
  min: number;
  max: number;
  rationale: string;
}

export interface Annotation {
  id: string;
  start: number;
  end: number;
  quote: string;
  comment: string;
  kind: "strength" | "issue" | "suggestion";
  criterion?: string;
  suggestion?: string;
}

export interface ReviewResult {
  reviewer: Reviewer;
  overall: { score: number | null; min: number; max: number; percent: number | null; label: string };
  summary: string;
  criteria: CriterionScore[];
  annotations: Annotation[];
  recommendations: string[];
  model: string;
  seconds: number;
  unanchored?: number;
  truncated?: boolean;
  reviewed_chars?: number;
  words?: number;
}

/* ---------------------------------------------------------------- writing replay */

export interface ReplayEvent {
  /** ms since the replay's started_at */
  t: number;
  /** offset in the text before the change (UTF-16) */
  p: number;
  /** deleted text */
  d: string;
  /** inserted text */
  i: string;
  /** how: type, paste, drop, cut, undo, redo, suggestion, load */
  v: string;
  /** session index */
  s: number;
}

export interface ReplayRecord {
  id: string;
  title: string;
  started_at: number;
  updated_at: number;
  events: ReplayEvent[];
  text: string;
  base_text?: string;
  sessions: { start: number; end: number }[];
  share?: boolean;
  author?: string;
}

export interface ReplaySummary {
  id: string;
  title: string;
  started_at: number;
  updated_at: number;
  words: number;
  events: number;
}
