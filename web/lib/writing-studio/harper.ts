"use client";

// Harper (harper.js 3.2.0, Apache-2.0): rule-based grammar and spelling checker compiled to
// WebAssembly. It runs in a web worker in the browser, so the text never leaves the page.
// The 20 MB binary comes from /api/writing-studio/harper/<file> and is cached by the browser.

import { codePointToUtf16 } from "@/lib/scan/offsets";
import type { Suggestion } from "./types";

type PlainLint = import("./harper.worker").PlainLint;

interface HarperClient {
  lint(text: string): Promise<PlainLint[]>;
}

let clientPromise: Promise<HarperClient> | null = null;

/** Start the Harper worker once per page (the 20 MB binary is cached by the browser). */
export function harperLinter(): Promise<HarperClient> {
  if (!clientPromise) {
    clientPromise = new Promise<HarperClient>((resolve, reject) => {
      const worker = new Worker(new URL("./harper.worker.ts", import.meta.url), { type: "module" });
      let seq = 0;
      const pending = new Map<number, { resolve: (v: PlainLint[]) => void; reject: (e: Error) => void }>();
      const timer = setTimeout(() => reject(new Error("The grammar engine did not start in 60 seconds.")), 60_000);
      worker.onmessage = (e: MessageEvent<{ id: number; ready?: boolean; lints?: PlainLint[]; error?: string }>) => {
        const m = e.data;
        if (m.id === 0) {
          clearTimeout(timer);
          if (m.error) reject(new Error(m.error));
          else
            resolve({
              lint: (text) =>
                new Promise<PlainLint[]>((res, rej) => {
                  const id = ++seq;
                  pending.set(id, { resolve: res, reject: rej });
                  worker.postMessage({ id, text });
                }),
            });
          return;
        }
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error));
        else p.resolve(m.lints ?? []);
      };
      worker.onerror = (e) => {
        clearTimeout(timer);
        reject(new Error(e.message || "The grammar worker failed."));
      };
      // The worker needs an absolute URL for the binary.
      const url = new URL("/api/writing-studio/harper/harper_wasm_slim_bg.wasm", window.location.origin).href;
      worker.postMessage({ id: 0, url });
    }).catch((e) => {
      clientPromise = null;
      throw e;
    });
  }
  return clientPromise;
}

/** Lint kinds that read as "Correct grammar"; the rest are "Improve clarity". */
const GRAMMAR_KINDS = new Set([
  "Agreement",
  "BoundaryError",
  "Capitalization",
  "Eggcorn",
  "Grammar",
  "Malapropism",
  "Punctuation",
  "Spelling",
  "Typo",
  "Usage",
  "WordChoice",
  "WordOrder",
  "Formatting",
  "Nonstandard",
  "Regionalism",
  "Miscellaneous",
]);

const KIND_LABEL: Record<string, string> = {
  Spelling: "Spelling",
  Typo: "Spelling",
  Capitalization: "Capitalization",
  Punctuation: "Punctuation",
  Agreement: "Agreement",
  Grammar: "Grammar",
  WordChoice: "Word choice",
  Usage: "Usage",
  Redundancy: "Wordiness",
  Repetition: "Repetition",
  Readability: "Readability",
  Style: "Style",
  Enhancement: "Clarity",
};

/** Lint the text with Harper and return suggestions in UTF-16 offsets. */
export async function harperSuggestions(text: string): Promise<Suggestion[]> {
  const linter = await harperLinter();
  const lints = await linter.lint(text);
  const f = codePointToUtf16(text);
  const out: Suggestion[] = [];
  lints.forEach((l, i) => {
    const start = f(l.start);
    const end = f(l.end);
    const kind = l.kind;
    const original = text.slice(start, end);
    const reps: string[] = [];
    for (const s of l.suggestions) {
      // SuggestionKind: 0 Replace, 1 Remove, 2 InsertAfter
      reps.push(s.kind === 1 ? "" : s.kind === 2 ? original + s.text : s.text);
    }
    const uniq = [...new Set(reps)].filter((r) => r !== original).slice(0, 4);
    if (!uniq.length && kind !== "Spelling") return; // nothing to accept
    out.push({
      id: `h-${start}-${end}-${i}`,
      start,
      end,
      original,
      replacement: uniq[0] ?? original,
      alternatives: uniq.slice(1),
      note: l.message,
      group: GRAMMAR_KINDS.has(kind) ? "grammar" : "clarity",
      kind: KIND_LABEL[kind] ?? l.kindPretty ?? kind,
      source: "harper",
      noFix: !uniq.length,
    });
  });
  return out;
}
