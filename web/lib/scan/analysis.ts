// Derived values for the result view: verdict wording, sentence impact levels,
// colors and lists. Pure functions (no React).

import type { DetectResult, DetectSentence, DocClass } from "./types";

export const CLASS_COLOR: Record<DocClass, string> = {
  ai: "#E5B92F",
  mixed: "#685DAE",
  human: "#38966D",
};

export const CLASS_WORD: Record<DocClass, string> = {
  ai: "AI",
  mixed: "Mixed",
  human: "human",
};

/** Highlight threshold of the engine (sentence P >= 0.579 lights up). */
export const SENTENCE_HIGHLIGHT = 0.579;

export type ImpactSide = "ai" | "human" | "none";
export interface SentenceImpact {
  index: number;
  side: ImpactSide;
  /** 1 (light) .. 3 (strong); 0 = no highlight */
  level: 0 | 1 | 2 | 3;
}

/** Impact level of one sentence. AI side uses the engine highlight flag. */
export function sentenceImpact(s: DetectSentence, index: number): SentenceImpact {
  const p = s.ai_probability;
  if (s.highlight || p >= SENTENCE_HIGHLIGHT) {
    return { index, side: "ai", level: p >= 0.9 ? 3 : p >= 0.75 ? 2 : 1 };
  }
  if (p < 0.25) {
    return { index, side: "human", level: p < 0.05 ? 3 : p < 0.12 ? 2 : 1 };
  }
  return { index, side: "none", level: 0 };
}

export const AI_SHADES = ["transparent", "#FDEFD5", "#FBE3B4", "#F0C05C"] as const;
export const HUMAN_SHADES = ["transparent", "#D0E6DE", "#A5DFBE", "#83CFA0"] as const;

export function shadeFor(imp: SentenceImpact): string {
  if (imp.side === "ai") return AI_SHADES[imp.level];
  if (imp.side === "human") return HUMAN_SHADES[imp.level];
  return "transparent";
}

export function wordCount(s: string): number {
  const m = s.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export const NOT_ENGLISH = "The detector is made for English. It cannot check this text.";

/** Most letters are not Latin, and the detector finds too few words (the same rule as litmus_engine/detect.py). */
export function otherScript(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const words = text.match(/[A-Za-z0-9À-ɏ]+(?:['’][A-Za-z]+)*/g) ?? [];
  return words.length < 40 && 2 * letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length > letters.length;
}

export function pct(x: number): number {
  return Math.round(Math.max(0, Math.min(1, x)) * 100);
}

/** Class percentages that add up to exactly 100 (largest remainder). */
export function classPercents(cp: { human: number; mixed: number; ai: number }) {
  const keys = ["ai", "mixed", "human"] as const;
  const raw = keys.map((k) => Math.max(0, cp[k]) * 100);
  const floor = raw.map(Math.floor);
  let rest = 100 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - floor[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floor[i] += 1;
    rest -= 1;
  }
  return { ai: floor[0], mixed: floor[1], human: floor[2] };
}

export interface Verdict {
  cls: DocClass;
  confidence: "high" | "moderate" | "uncertain";
  lead: string; // "We are highly confident" / "We are uncertain about this text"
  phrase: string | null; // underlined class phrase
  before: string; // text between lead and phrase
  explanation: string;
}

export function verdictFor(result: DetectResult): Verdict {
  const d = result.document;
  const cls = d.class;
  const explanation =
    "This is the model's confidence that the whole text belongs to this class. It is not the share of AI sentences. Short texts, poetry and edited AI text are less reliable.";
  if (d.confidence === "uncertain") {
    return {
      cls,
      confidence: "uncertain",
      lead: "We are uncertain about this text",
      phrase: null,
      before: "",
      explanation:
        "No class is clearly ahead. The text may be short, heavily edited, or a style the detector has seen little of. Read the sentence highlights with care.",
    };
  }
  const lead = d.confidence === "high" ? "highly confident" : "moderately confident";
  if (cls === "ai") return { cls, confidence: d.confidence, lead, before: "this text was", phrase: "AI generated", explanation };
  if (cls === "mixed")
    return { cls, confidence: d.confidence, lead, before: "this text is a", phrase: "mix of AI and human", explanation };
  return { cls, confidence: d.confidence, lead, before: "this text is entirely", phrase: "human", explanation };
}

/** Sentences sorted for the "Your most AI / human sentences" lists. */
export function topSentences(result: DetectResult, side: "ai" | "human", limit = 5) {
  const list = (result.sentences || []).map((s, i) => ({ s, i, imp: sentenceImpact(s, i) }));
  if (side === "ai") {
    return list
      .filter((x) => x.s.label === "ai" || x.imp.side === "ai")
      .sort((a, b) => b.s.ai_probability - a.s.ai_probability)
      .slice(0, limit);
  }
  return list
    .filter((x) => x.s.label === "human")
    .sort((a, b) => a.s.ai_probability - b.s.ai_probability)
    .slice(0, limit);
}

/** Short reason line for one sentence (no model internals). */
export function sentenceReason(s: DetectSentence, cls: DocClass): string {
  const p = s.ai_probability;
  if (p >= 0.9) return "Reads very much like model output in its context: even rhythm, generic wording and safe transitions.";
  if (p >= 0.75) return "Leans toward AI writing in this passage. Its neighbors point the same way.";
  if (p >= SENTENCE_HIGHLIGHT) return "A weak AI signal. Check it together with the sentences around it.";
  if (p >= 0.5) return "Slightly more AI-like than human-like, but below the highlight threshold.";
  if (p < 0.05) return "Strongly human-like: specific, uneven or personal wording that models rarely produce.";
  if (cls === "ai") return "Less AI-like than the rest of the text.";
  return "Reads like human writing in its context.";
}

/** Segments for the impact bar: sentences sorted from high AI to high human impact. */
export function impactSegments(result: DetectResult) {
  const sents = result.sentences || [];
  const items = sents
    .map((s, i) => ({ i, p: s.ai_probability, w: Math.max(1, wordCount(s.text)), imp: sentenceImpact(s, i) }))
    .sort((a, b) => b.p - a.p);
  const total = items.reduce((a, b) => a + b.w, 0) || 1;
  const aiWords = items.filter((x) => x.p >= 0.5).reduce((a, b) => a + b.w, 0);
  return {
    segments: items.map((x) => ({
      index: x.i,
      share: x.w / total,
      color:
        x.imp.side === "ai"
          ? AI_SHADES[x.imp.level]
          : x.imp.side === "human"
            ? HUMAN_SHADES[x.imp.level]
            : x.p >= 0.5
              ? "#FCF7E8"
              : "#E9F3EF",
    })),
    marker: aiWords / total,
  };
}

export function formatSeconds(s: number): string {
  if (s < 60) return `${Math.round(s)} sec`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return r ? `${m} min ${r} sec` : `${m} min`;
}

export function fmt(n: number): string {
  return n.toLocaleString("en-US");
}
