"use client";

// "Copy citation" in MLA, APA, Chicago, IEEE and BibTeX with citation-js (MIT).
// APA ships with @citation-js/plugin-csl; MLA, Chicago (author-date) and IEEE come from the CSL style
// repository (CC BY-SA 3.0) in ./csl and are registered on first use. Everything loads on demand.

import type { CslJson } from "./types";

export type CiteStyle = "mla" | "apa" | "chicago" | "ieee" | "bibtex";

export const CITE_STYLES: { key: CiteStyle; label: string }[] = [
  { key: "mla", label: "MLA" },
  { key: "apa", label: "APA" },
  { key: "chicago", label: "Chicago" },
  { key: "ieee", label: "IEEE" },
  { key: "bibtex", label: "BibTeX" },
];

type CoreModule = typeof import("@citation-js/core");
let loading: Promise<CoreModule> | null = null;

function load(): Promise<CoreModule> {
  if (!loading) {
    loading = (async () => {
      // The package is CommonJS: the bundler may put the exports on `default`.
      const mod = (await import("@citation-js/core")) as CoreModule & { default?: CoreModule };
      const core: CoreModule = mod.default && "Cite" in mod.default ? mod.default : mod;
      await import("@citation-js/plugin-csl");
      await import("@citation-js/plugin-bibtex");
      const [mla, chicago, ieee] = await Promise.all([import("./csl/mla"), import("./csl/chicago"), import("./csl/ieee")]);
      const config = core.plugins.config.get("@csl") as unknown as { styles: { add: (k: string, v: string) => void; has: (k: string) => boolean } };
      if (!config.styles.has("mla")) config.styles.add("mla", mla.default);
      if (!config.styles.has("chicago")) config.styles.add("chicago", chicago.default);
      if (!config.styles.has("ieee")) config.styles.add("ieee", ieee.default);
      return core;
    })();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** Make sure the CSL item has the fields citation-js needs. */
function prepare(csl: CslJson): CslJson {
  const item: CslJson = { ...csl };
  if (!item.id) item.id = "item-1";
  if (!item.type) item.type = "webpage";
  return item;
}

/** Format one item. Plain text for the CSL styles, BibTeX source for "bibtex". */
export async function formatCitation(csl: CslJson, style: CiteStyle): Promise<string> {
  const { Cite } = await load();
  const cite = new Cite(prepare(csl));
  if (style === "bibtex") return String(cite.format("bibtex")).trim();
  const out = cite.format("bibliography", { format: "text", template: style, lang: "en-US" });
  return String(out).replace(/\s+$/, "").replace(/^\[1\]\s*/, style === "ieee" ? "[1] " : "");
}

/** Copy a formatted citation to the clipboard; returns the text. */
export async function copyCitation(csl: CslJson, style: CiteStyle): Promise<string> {
  const text = await formatCitation(csl, style);
  await navigator.clipboard.writeText(text);
  return text;
}
