"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { codePointToUtf16 } from "@/lib/scan/offsets";
import { cn } from "@/lib/cn";
import type { Mark } from "./types";

interface Piece {
  text: string;
  mark?: Mark;
  idx?: number;
}

/** Split the text into plain and marked pieces (marks are clipped so they never overlap). */
export function pieces(text: string, marks: Mark[]): Piece[] {
  const f = codePointToUtf16(text);
  const sorted = marks
    .map((m, i) => ({ m, i, s: f(m.start), e: f(m.end) }))
    .filter((x) => x.e > x.s)
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out: Piece[] = [];
  let pos = 0;
  for (const x of sorted) {
    const s = Math.max(x.s, pos);
    if (s >= x.e) continue;
    if (s > pos) out.push({ text: text.slice(pos, s) });
    out.push({ text: text.slice(s, x.e), mark: x.m, idx: x.i });
    pos = x.e;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

/**
 * The scanned text with highlighted ranges. Whitespace and line breaks are
 * kept. Hover shows a small bubble with the mark label; click calls onMark.
 */
export function HighlightedText({
  text,
  marks,
  activeId,
  flashId,
  onMarkClick,
  onMarkHover,
  className,
  style,
}: {
  text: string;
  marks: Mark[];
  activeId?: string | null;
  flashId?: string | null;
  onMarkClick?: (m: Mark) => void;
  onMarkHover?: (m: Mark | null) => void;
  className?: string;
  style?: CSSProperties;
}) {
  const list = useMemo(() => pieces(text, marks), [text, marks]);
  const [hover, setHover] = useState<{ id: string; label: string; x: number; y: number } | null>(null);

  return (
    <div data-hl-root className={cn("relative whitespace-pre-wrap break-words text-[14px] leading-7 text-ink", className)} style={style}>
      {list.map((p, i) => {
        if (!p.mark) return <span key={i}>{p.text}</span>;
        const m = p.mark;
        const id = m.id ?? `m${p.idx}`;
        const active = activeId === id;
        return (
          <span
            key={i}
            data-mark-id={id}
            onMouseEnter={(e) => {
              onMarkHover?.(m);
              if (m.label) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const host = (e.currentTarget as HTMLElement).closest("[data-hl-root]")?.getBoundingClientRect();
                setHover({ id, label: m.label, x: e.clientX - (host?.left ?? 0), y: r.top - (host?.top ?? 0) });
              }
            }}
            onMouseMove={(e) => {
              if (!m.label) return;
              const host = (e.currentTarget as HTMLElement).closest("[data-hl-root]")?.getBoundingClientRect();
              const r = (e.currentTarget as HTMLElement).getClientRects();
              let top = 0;
              for (const rr of Array.from(r)) if (e.clientY >= rr.top && e.clientY <= rr.bottom) top = rr.top;
              setHover({ id, label: m.label, x: e.clientX - (host?.left ?? 0), y: (top || r[0]?.top || 0) - (host?.top ?? 0) });
            }}
            onMouseLeave={() => {
              onMarkHover?.(null);
              setHover(null);
            }}
            onClick={() => onMarkClick?.(m)}
            className={cn(
              "rounded-[2px] px-px transition-[background-color,box-shadow] duration-150 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]",
              onMarkClick && "cursor-pointer",
              active && "ring-2 ring-ink/70",
              flashId === id && "animate-pulse-soft",
              m.className,
            )}
            style={{
              backgroundColor: m.color,
              textDecorationLine: m.underline ? "underline" : undefined,
              textDecorationColor: m.underline,
              textDecorationThickness: m.underline ? "2px" : undefined,
              textUnderlineOffset: m.underline ? "3px" : undefined,
              filter: hover && hover.id === id && m.color ? "saturate(1.35) brightness(0.97)" : undefined,
            }}
          >
            {p.text}
          </span>
        );
      })}
      {hover ? (
        <span
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-gray-700 px-2 py-1 text-[12px] font-medium leading-4 text-white shadow-depth2"
          style={{ left: hover.x, top: hover.y - 6 }}
          role="tooltip"
        >
          {hover.label}
        </span>
      ) : null}
    </div>
  );
}
