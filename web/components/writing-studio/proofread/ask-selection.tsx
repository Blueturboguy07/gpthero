"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Quote, Sparkles, X } from "lucide-react";
import { askEditor } from "@/lib/writing-studio/api";
import { useStudio, type StudioSelection } from "../studio/context";
import { ChatThread } from "../chat/chat-thread";

/** Lines of an answer that look like a proposed rewrite (a quoted line). */
export function extractRewrite(answer: string): string | null {
  const lines = answer.split("\n").map((l) => l.trim());
  for (const l of lines) {
    const m = l.match(/^(?:[-*>]\s*)?["“](.{8,})["”]$/);
    if (m) return m[1].trim();
  }
  return null;
}

/**
 * Highlight-and-ask: select text in the editor, then ask the local model about it. The answer streams
 * into a card under the selection; a quoted rewrite can replace the selection in one click.
 */
export function AskSelection({ scrollRef }: { scrollRef: RefObject<HTMLDivElement | null> }) {
  const { api, selection, text } = useStudio();
  const [pinned, setPinned] = useState<StudioSelection | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const sel = pinned ?? (selection && selection.text.trim().length >= 3 ? selection : null);

  // Position the bubble under the end of the selection (relative to the editor column).
  useLayoutEffect(() => {
    if (!sel || !api || !hostRef.current) {
      setPos(null);
      return;
    }
    const host = hostRef.current.parentElement;
    if (!host) return;
    try {
      const { to } = api.editor.state.selection;
      const c = api.editor.view.coordsAtPos(pinned ? Math.min(api.editor.state.doc.content.size, to) : to);
      const r = host.getBoundingClientRect();
      setPos({ top: c.bottom - r.top + 8, left: Math.max(0, Math.min(c.left - r.left - 40, r.width - 360)) });
    } catch {
      setPos(null);
    }
  }, [sel, api, pinned]);

  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPinned(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinned]);

  void scrollRef;

  return (
    <div ref={hostRef} className="contents">
      {sel && pos ? (
        pinned ? (
          <div
            className="absolute z-20 w-[min(400px,calc(100%-16px))] overflow-hidden rounded-2xl border border-line bg-white shadow-depth4 animate-fade-in"
            style={{ top: pos.top, left: pos.left }}
            role="dialog"
            aria-label="Ask about the selected text"
          >
            <div className="flex items-start gap-2 bg-blue-50 px-4 py-2.5">
              <Quote className="mt-0.5 size-3.5 shrink-0 fill-blue-500 text-blue-500" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium text-blue-500">Selected text</p>
                <p className="line-clamp-2 text-[12px] leading-5 text-ink">{pinned.text}</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setPinned(null)} className="rounded p-0.5 text-muted hover:text-ink">
                <X className="size-4" />
              </button>
            </div>
            <div className="p-3">
              <ChatThread
                compact
                placeholder="Ask for feedback on this passage…"
                quick={["Make it clearer", "Make it shorter", "Academic tone", "Check the grammar"]}
                ask={(q, history, onText, signal) =>
                  askEditor({ text: api?.getText() ?? text, question: q, selection: pinned, history }, onText, signal)
                }
                renderAnswer={(t, done) => {
                  const rw = done ? extractRewrite(t) : null;
                  return (
                    <div>
                      <p className="whitespace-pre-wrap">{t}</p>
                      {rw ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!api) return;
                            const cur = api.getText();
                            if (cur.slice(pinned.start, pinned.end) !== pinned.text) return;
                            api.replaceText(pinned.start, pinned.end, rw);
                            setPinned(null);
                          }}
                          className="mt-2 inline-flex h-7 items-center gap-1 rounded-full bg-ink px-3 text-[12px] font-medium text-white hover:bg-gray-600"
                        >
                          Replace the selection with this rewrite
                        </button>
                      ) : null}
                    </div>
                  );
                }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPinned(sel)}
            className="absolute z-20 inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12px] font-medium text-ink shadow-depth3 ring-1 ring-line hover:bg-gray-50 animate-fade-in"
            style={{ top: pos.top, left: pos.left }}
          >
            <Sparkles className="size-3.5 text-blue-400" /> Ask about the selection
          </button>
        )
      ) : null}
    </div>
  );
}
