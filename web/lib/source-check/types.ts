// Response shapes of the source-check engine router (/v1/source-check, browser path /api/engine/source-check).
// They extend the looser shapes in lib/scan/source-check.ts (foundation hook).

export type CslJson = Record<string, unknown>;

export interface PlagSource {
  id: string;
  url: string;
  title: string;
  publisher: string;
  kind: "web" | "wikipedia" | "arxiv" | string;
  excerpt: string;
  /** [start, end) ranges inside `excerpt` that match the text */
  excerpt_marks: [number, number][];
  matched_words: number;
  passages: { start: number; end: number }[];
  primary_passages: number;
  csl: CslJson;
}

export interface PlagPassage {
  start: number;
  end: number;
  source_id: string;
  score: number;
  also?: string[];
}

export type MissingKind = "missing_in_bibliography" | "copied_without_citation" | "needs_citation";

export interface MissingCitation {
  start: number;
  end: number;
  kind: MissingKind | string;
  text: string;
  reason: string;
  citation?: string;
  claim?: string;
}

export interface CheckMeta {
  seconds: number;
  notes: string[];
  [k: string]: unknown;
}

export interface PlagiarismResult {
  similarity: number;
  matched_words: number;
  total_words: number;
  passages: PlagPassage[];
  sources: PlagSource[];
  missing_citations: MissingCitation[];
  meta: CheckMeta & { queries?: number; pages_read?: number; cached?: boolean; errors?: Record<string, number> };
}

export type FieldGrade = "match" | "partial" | "weak" | "no_match" | "missing" | "not_checked";

export interface BestMatch {
  source?: string;
  title?: string;
  authors?: string[];
  author_names?: string[];
  year?: number;
  doi?: string;
  url?: string;
  container?: string;
  publisher?: string;
  arxiv?: string;
  abstract?: string;
  type?: string;
  [k: string]: unknown;
}

export type RefStatus = "verified" | "partial" | "mismatch" | "not_found" | "could_not_check";

export interface RefResult {
  raw: string;
  fields: { title?: string; authors?: string[]; year?: number; venue?: string; doi?: string; arxiv?: string; urls?: string[]; parsed_by?: string };
  status: RefStatus | string;
  field_matches: Partial<Record<"title" | "authors" | "year" | "doi" | "arxiv" | "url" | "publisher", FieldGrade>>;
  best_match: BestMatch | null;
  retracted: boolean;
  note: string | null;
  start: number;
  end: number;
  index: number;
  number: number | null;
  cited_in_text?: boolean;
  checks?: { source: string; kind: string; outcome: string }[];
}

export interface FlaggedSentence {
  start: number;
  end: number;
  text: string;
  kind: string;
  reason: string;
  citation?: string;
  refs?: number[];
}

export interface CitationsResult {
  references: RefResult[];
  flagged_sentences: FlaggedSentence[];
  citations: { start: number; end: number; text: string; refs: number[]; missing: (string | number)[]; statuses: string[] }[];
  bibliography: { heading: string; start: number; body_end: number; found: boolean };
  summary: Record<RefStatus | "total" | "retracted", number>;
  meta: CheckMeta;
}

export interface Evidence {
  title?: string;
  url?: string;
  snippet: string;
  source: string;
  kind: string;
  stance?: "supports" | "contradicts" | "unrelated" | string;
  csl?: CslJson;
}

export type Verdict = "Support" | "Conflict" | "No clear answer";

export interface ClaimResult {
  start: number;
  end: number;
  claim: string;
  sentence: string;
  cited: boolean;
  citations: { text: string; refs: number[]; missing: (string | number)[] }[];
  verdict: Verdict | string;
  explanation: string;
  evidence: Evidence[];
  checked: boolean;
}

export interface ClaimsResult {
  claims: ClaimResult[];
  summary: Record<string, number>;
  meta: CheckMeta;
}

export type Stance = "supports" | "debates" | "contradicts" | "related";

export interface Suggestion {
  title: string;
  url?: string;
  doi?: string;
  authors: string[];
  year?: number;
  venue?: string;
  snippet: string;
  source: string;
  kind: string;
  csl: CslJson;
  stance: Stance | string;
  relevance: number;
  why: string;
}

export interface SourcesResult {
  claim: string;
  suggestions: Suggestion[];
  meta: CheckMeta;
}
