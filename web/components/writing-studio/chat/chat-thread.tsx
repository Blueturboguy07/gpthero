"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Square } from "lucide-react";
import { cn } from "@/lib/cn";
import { studioError, studioModel, type ChatTurn } from "@/lib/writing-studio/api";
import { isHostedClient } from "@/lib/publik/client";

/**
 * A small streamed chat: message list, quick prompts and an input. `ask` streams the answer and calls
 * onText with the text so far. Used by the editor chat and by Investigate.
 */
export function ChatThread({
  ask,
  quick = [],
  placeholder = "Ask a question",
  intro,
  className,
  compact,
  renderAnswer,
  modelLabel,
}: {
  ask: (question: string, history: ChatTurn[], onText: (t: string) => void, signal: AbortSignal) => Promise<string>;
  quick?: string[];
  placeholder?: string;
  intro?: ReactNode;
  className?: string;
  compact?: boolean;
  renderAnswer?: (text: string, done: boolean) => ReactNode;
  modelLabel?: string;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const [model, setModel] = useState<string | null>(null);
  useEffect(() => {
    if (modelLabel) return;
    let live = true;
    studioModel().then((m) => {
      if (live) setModel(m);
    });
    return () => {
      live = false;
    };
  }, [modelLabel]);
  const label = modelLabel ?? (isHostedClient() ? "a language model through publik" : model ? `${model} · local` : "the local model");

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setDraft("");
    setError(null);
    const history = turns;
    setTurns([...history, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setBusy(true);
    const c = new AbortController();
    ctrl.current = c;
    try {
      await ask(question, history, (t) => {
        setTurns((ts) => {
          const copy = ts.slice();
          copy[copy.length - 1] = { role: "assistant", content: t };
          return copy;
        });
      }, c.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(studioError(e));
      setTurns((ts) => (ts[ts.length - 1]?.content ? ts : ts.slice(0, -2)));
    } finally {
      setBusy(false);
      ctrl.current = null;
    }
  };

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {turns.length === 0 && intro ? <div>{intro}</div> : null}
      {turns.length ? (
        <div className={cn("flex flex-col gap-3", compact ? "max-h-[260px] overflow-y-auto pr-1" : "")} aria-live="polite">
          {turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="ml-8 self-end rounded-2xl rounded-br-md bg-sand px-3.5 py-2 text-[14px] leading-6 text-ink">
                {t.content}
              </div>
            ) : (
              <div key={i} className="text-[14px] leading-6 text-ink">
                {t.content ? (
                  renderAnswer ? (
                    renderAnswer(t.content, !(busy && i === turns.length - 1))
                  ) : (
                    <p className="whitespace-pre-wrap">{t.content}</p>
                  )
                ) : (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <span className="size-1.5 rounded-full bg-muted animate-pulse-soft" />
                    <span className="size-1.5 rounded-full bg-muted animate-pulse-soft [animation-delay:.2s]" />
                    <span className="size-1.5 rounded-full bg-muted animate-pulse-soft [animation-delay:.4s]" />
                  </span>
                )}
              </div>
            ),
          )}
          <div ref={endRef} />
        </div>
      ) : null}
      {error ? <p className="text-[12px] font-semibold text-red-500">{error}</p> : null}
      {quick.length && !busy ? (
        <div className="flex flex-wrap gap-1.5">
          {quick.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void send(q)}
              className="rounded-full bg-gray-50 px-2.5 py-1 text-[12px] text-ink ring-1 ring-inset ring-gray-75 hover:bg-gray-75 focus-ring"
            >
              {q}
            </button>
          ))}
        </div>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
        className="flex items-end gap-2 rounded-2xl border border-line bg-white p-2 pl-3.5 shadow-depth0 focus-within:border-ink/40"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
          rows={1}
          placeholder={placeholder}
          aria-label={placeholder}
          className="max-h-28 min-h-8 flex-1 resize-none bg-transparent py-1 text-[14px] leading-6 text-ink outline-none placeholder:text-placeholder"
        />
        {busy ? (
          <button
            type="button"
            aria-label="Stop"
            onClick={() => ctrl.current?.abort()}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-gray-600"
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send"
            disabled={!draft.trim()}
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-gray-600 disabled:bg-gray-100 disabled:text-muted"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </form>
      <p className="text-[11px] text-muted">Answers come from {label}{isHostedClient() ? "" : " on this computer"}. Check them before you use them.</p>
    </div>
  );
}
