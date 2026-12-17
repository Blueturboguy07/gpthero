"use client";

import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { pieces } from "./highlighted-text";
import type { Mark } from "./types";

/** One contiguous edit: the code points [p, oldEnd) of the text before the edit were replaced, and the length changed by `delta`. */
export interface EditStep {
  p: number;
  oldEnd: number;
  delta: number;
}

/** The single changed region between two versions of a text (offsets in Unicode code points, like the engine offsets). */
export function diffStep(before: string, after: string): EditStep {
  const a = Array.from(before);
  const b = Array.from(after);
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return { p, oldEnd: a.length - s, delta: b.length - a.length };
}

/**
 * Move marks from the scanned text to the edited text through the list of edits.
 * A mark before an edit stays, a mark after it shifts, and a mark that the edit
 * touches is dropped: an edited sentence has no valid score until the next scan.
 */
export function applySteps(marks: Mark[], steps: EditStep[]): Mark[] {
  if (!steps.length || !marks.length) return marks;
  let out = marks;
  for (const st of steps) {
    const next: Mark[] = [];
    for (const m of out) {
      if (m.end <= st.p) next.push(m);
      else if (m.start >= st.oldEnd) next.push(st.delta ? { ...m, start: m.start + st.delta, end: m.end + st.delta } : m);
    }
    out = next;
  }
  return out;
}

/** Add an edit to the list. Long lists are folded into one step (less exact, but bounded work on each key press). */
export function pushStep(steps: EditStep[], step: EditStep, scanned: string, edited: string): EditStep[] {
  if (edited === scanned) return [];
  const last = steps[steps.length - 1];
  // Typing in one place: join the insertions into one step.
  if (last && last.oldEnd === last.p && step.oldEnd === step.p && step.p >= last.p && step.p <= last.p + last.delta) {
    return [...steps.slice(0, -1), { p: last.p, oldEnd: last.p, delta: last.delta + step.delta }];
  }
  if (steps.length >= 400) return [diffStep(scanned, edited)];
  return [...steps, step];
}

export interface EditableTextHandle {
  focus: () => void;
}

interface Props {
  /** The current (possibly edited) text. */
  value: string;
  /** Marks with offsets into `value`. */
  marks: Mark[];
  onChange: (value: string) => void;
  activeId?: string | null;
  flashId?: string | null;
  onMarkClick?: (m: Mark) => void;
  readOnly?: boolean;
  dimmed?: boolean;
  /** Cmd/Ctrl + Enter. */
  onSubmit?: () => void;
  className?: string;
}

/**
 * The document text, always editable, with the highlights kept in place.
 *
 * Two layers with the same text metrics: a backdrop that draws the text and
 * the highlights, and a transparent textarea on top that takes the caret,
 * the selection and the typing. The highlighted spans must not change the
 * text layout (no padding, no border), or the two layers drift apart.
 */
export const EditableHighlightedText = forwardRef<EditableTextHandle, Props>(function EditableHighlightedText(
  { value, marks, onChange, activeId, flashId, onMarkClick, readOnly, dimmed, onSubmit, className },
  ref,
) {
  const list = useMemo(() => pieces(value, marks), [value, marks]);
  const byId = useMemo(() => {
    const map = new Map<string, Mark>();
    for (const p of list) if (p.mark) map.set(p.mark.id ?? `m${p.idx}`, p.mark);
    return map;
  }, [list]);
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [hover, setHover] = useState<{ id: string; label?: string; x: number; y: number } | null>(null);

  useImperativeHandle(ref, () => ({ focus: () => areaRef.current?.focus() }), []);

  /** The highlighted span under a screen point (the textarea covers the spans, so hit-test by hand). */
  const markAt = useCallback((x: number, y: number): HTMLElement | null => {
    const root = rootRef.current;
    if (!root) return null;
    for (const el of document.elementsFromPoint(x, y)) {
      if (el instanceof HTMLElement && el.dataset.markId && root.contains(el)) return el;
    }
    return null;
  }, []);

  return (
    <div ref={rootRef} data-hl-root className={cn("relative text-[14px] leading-7 text-ink", className)}>
      <div aria-hidden className={cn("min-h-[50vh] whitespace-pre-wrap break-words transition-opacity", dimmed && "opacity-60")}>
        {list.map((p, i) => {
          if (!p.mark) return <span key={i}>{p.text}</span>;
          const m = p.mark;
          const id = m.id ?? `m${p.idx}`;
          return (
            <span
              key={i}
              data-mark-id={id}
              className={cn(
                "rounded-[2px] transition-[background-color,box-shadow] duration-150",
                activeId === id && "ring-2 ring-ink/70",
                flashId === id && "animate-pulse-soft",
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
        {/* Gives a last empty line its height, like the textarea does. */}
        {"​"}
      </div>
      <textarea
        ref={areaRef}
        value={value}
        readOnly={readOnly}
        aria-label="Document text"
        placeholder="Type here, or paste your text"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
        onMouseMove={(e) => {
          const el = markAt(e.clientX, e.clientY);
          if (!el) {
            if (hover) setHover(null);
            return;
          }
          const id = el.dataset.markId as string;
          const host = (rootRef.current as HTMLDivElement).getBoundingClientRect();
          let top = el.getBoundingClientRect().top;
          for (const r of Array.from(el.getClientRects())) if (e.clientY >= r.top && e.clientY <= r.bottom) top = r.top;
          const y = Math.round(top - host.top);
          if (hover && hover.id === id && hover.y === y) return;
          setHover({ id, label: byId.get(id)?.label, x: e.clientX - host.left, y });
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          if (!onMarkClick) return;
          const t = e.currentTarget;
          if (t.selectionStart !== t.selectionEnd) return; // a text selection, not a click on a sentence
          const el = markAt(e.clientX, e.clientY);
          const m = el ? byId.get(el.dataset.markId as string) : undefined;
          if (m) onMarkClick(m);
        }}
        className={cn(
          "absolute inset-0 block h-full w-full resize-none overflow-hidden whitespace-pre-wrap break-words border-0 bg-transparent p-0 text-transparent outline-none",
          "[font:inherit] [letter-spacing:inherit] [word-spacing:inherit] placeholder:text-muted",
          "selection:bg-[rgba(59,130,246,0.28)] selection:text-transparent print:hidden",
          readOnly && "cursor-default",
        )}
        style={{ caretColor: "var(--color-ink)", textRendering: "inherit" }}
      />
      {hover?.label ? (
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
});
