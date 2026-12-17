"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Quote } from "lucide-react";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { CITE_STYLES, copyCitation, formatCitation, type CiteStyle } from "@/lib/source-check/cite";
import type { CslJson } from "@/lib/source-check/types";

const LAST_STYLE = "litmus:sc:cite-style";

/**
 * "Copy citation" menu: MLA, APA, Chicago, IEEE, BibTeX. The menu shows a preview of the
 * citation in the selected style; a click on a style copies it.
 */
export function CopyCitation({ csl, className, align = "left" }: { csl: CslJson; className?: string; align?: "left" | "right" }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CiteStyle>("apa");
  const [preview, setPreview] = useState<{ style: CiteStyle; text: string } | null>(null);
  const [copied, setCopied] = useState<CiteStyle | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (!open) {
      try {
        const s = localStorage.getItem(LAST_STYLE) as CiteStyle | null;
        if (s && CITE_STYLES.some((c) => c.key === s)) setStyle(s);
      } catch {
        /* ignore */
      }
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    let alive = true;
    formatCitation(csl, style)
      .then((text) => alive && setPreview({ style, text }))
      .catch((e) => {
        console.warn("citation", e);
        if (alive) setPreview({ style, text: "This citation could not be made." });
      });
    return () => {
      alive = false;
    };
  }, [open, csl, style]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const copy = async (s: CiteStyle) => {
    setStyle(s);
    try {
      localStorage.setItem(LAST_STYLE, s);
    } catch {
      /* ignore */
    }
    try {
      await copyCitation(csl, s);
      setCopied(s);
      setTimeout(() => setCopied((c) => (c === s ? null : c)), 1500);
      toast({ kind: "success", message: `${CITE_STYLES.find((c) => c.key === s)?.label} citation copied.` });
    } catch {
      toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
    }
  };

  return (
    <div ref={root} className={cn("relative inline-block", className)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-100 bg-white px-2.5 text-[13px] text-ink transition-colors hover:bg-gray-50 focus-ring"
      >
        <Quote className="size-3.5" strokeWidth={1.8} aria-hidden />
        Copy citation
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          className={cn(
            "absolute z-30 mt-1 w-[320px] max-w-[80vw] rounded-xl border border-line bg-white p-2 shadow-depth4",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="flex flex-wrap gap-1 p-1">
            {CITE_STYLES.map((c) => (
              <button
                key={c.key}
                type="button"
                role="menuitem"
                data-style={c.key}
                onMouseEnter={() => setStyle(c.key)}
                onFocus={() => setStyle(c.key)}
                onClick={() => void copy(c.key)}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] transition-colors focus-ring",
                  style === c.key ? "bg-ink text-white" : "border border-line text-ink hover:bg-gray-50",
                )}
              >
                {copied === c.key ? <Check className="size-3" aria-hidden /> : null}
                {c.label}
              </button>
            ))}
          </div>
          <p
            className={cn(
              "m-1 max-h-[160px] overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-sand px-3 py-2 text-[12px] leading-5 text-ink",
              style === "bibtex" && "font-mono text-[11px]",
            )}
            aria-live="polite"
          >
            {preview && preview.style === style ? preview.text : "Making the citation..."}
          </p>
          <p className="px-2 pb-1 text-[11px] text-muted">Click a style to copy it. Check the details before you use it.</p>
        </div>
      ) : null}
    </div>
  );
}
