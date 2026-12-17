// Types for the GPTHero engine JSON (docs/ENGINE.md). Shared by the scanner,
// the result view and the package agents. Read-only for packages.

export type DocClass = "human" | "mixed" | "ai";
export type Confidence = "high" | "moderate" | "uncertain";

export interface DetectDocument {
  raw_score: number;
  raw_logit: number;
  /** calibrated P(AI), 0..1 */
  ai_probability: number;
  class: DocClass;
  class_probabilities: { human: number; mixed: number; ai: number };
  confidence: Confidence;
  result_key: string;
  result_message: string;
  /** share of words in sentences with P(AI) >= 0.5 */
  ai_share: number;
  windows: number;
}

export interface DetectSentence {
  text: string;
  /** Python code point offsets into the scanned text; see lib/scan/offsets.ts */
  start: number;
  end: number;
  paragraph: number;
  ai_probability: number;
  label: "ai" | "human";
  highlight: boolean;
}

export interface DetectParagraph {
  text: string;
  start: number;
  end: number;
  sentences: [number, number];
  ai_probability: number;
  label: "ai" | "human";
  highlight: boolean;
}

export interface AiVocabHit {
  word: string;
  count: number;
  ratio: number;
  offsets: [number, number][];
}

export interface DetectStats {
  words: number;
  characters: number;
  characters_no_spaces: number;
  sentences: number;
  paragraphs: number;
  avg_words_per_sentence: number;
  sentence_length_sd: number;
  burstiness: number;
  longest_sentence_words: number;
  shortest_sentence_words: number;
  avg_word_length: number;
  type_token_ratio: number;
  mattr_50: number;
  flesch_reading_ease: number;
  flesch_kincaid_grade: number;
  reading_time_seconds: number;
  speaking_time_seconds: number;
  ai_vocab?: { hits: AiVocabHit[]; total: number; per_1000_words: number };
}

export interface DetectResult {
  document: DetectDocument;
  sentences?: DetectSentence[];
  paragraphs?: DetectParagraph[];
  stats?: DetectStats;
  meta?: {
    model?: string;
    seconds?: number;
    model_calls?: number;
    tokens?: number;
    [k: string]: unknown;
  };
}

export interface EngineErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export class EngineError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ExampleText {
  key: string;
  label: string;
  kind: string;
  text: string;
  words: number;
  source?: string;
}

export interface ExtractResult {
  text: string;
  format: string;
  chars: number;
  words: number;
  paragraphs?: { index: number; start: number; end: number }[];
  pages?: { index: number; start: number; end: number }[];
  warnings: string[];
  filename: string;
  bytes: number;
  meets_min_length: boolean;
}

export interface EngineHealth {
  ok: boolean;
  version: string;
  model: { loaded: boolean; device: string; repo: string; load_seconds: number | null; error: string | null };
  limits: {
    min_chars: number;
    min_words: number;
    max_chars: number;
    max_batch: number;
    max_upload_bytes: number;
    file_types: string[];
  };
  features: {
    loaded: { key: string; prefix: string; routes: number }[];
    broken: { key: string; error: string }[];
  };
}
