/// <reference lib="webworker" />
// Web worker that runs Harper (harper.js 3.2.0, Apache-2.0) with its LocalLinter, so the grammar check
// never blocks the page. Protocol: {id, url} -> {id, ready}; {id, text} -> {id, lints: PlainLint[]} | {id, error}.

import { createBinaryModuleFromUrl, Dialect, LocalLinter } from "harper.js";

export interface PlainLint {
  start: number;
  end: number;
  kind: string;
  kindPretty: string;
  message: string;
  problem: string;
  suggestions: { kind: number; text: string }[];
}

let linter: LocalLinter | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; url?: string; text?: string }>) => {
  const { id, url, text } = e.data;
  try {
    if (url) {
      const binary = createBinaryModuleFromUrl(url, "slim");
      linter = new LocalLinter({ binary, dialect: Dialect.American });
      await linter.lint("", { language: "plaintext" });
      (self as unknown as Worker).postMessage({ id, ready: true });
      return;
    }
    if (!linter) throw new Error("Harper is not set up.");
    const lints = await linter.lint(text ?? "", { language: "plaintext" });
    const out: PlainLint[] = lints.map((l) => {
      const span = l.span();
      const p: PlainLint = {
        start: span.start,
        end: span.end,
        kind: l.lint_kind(),
        kindPretty: l.lint_kind_pretty(),
        message: l.message(),
        problem: l.get_problem_text(),
        suggestions: l.suggestions().map((s) => ({ kind: s.kind() as number, text: s.get_replacement_text() })),
      };
      l.free();
      return p;
    });
    (self as unknown as Worker).postMessage({ id, lints: out });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
