"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Loader2, RefreshCw, SpellCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { askEditor, fromEngine, proofread, studioError } from "@/lib/writing-studio/api";
import { harperSuggestions } from "@/lib/writing-studio/harper";
import type { Suggestion, SuggestionGroup } from "@/lib/writing-studio/types";
import { MIN_CHARS, useStudio } from "../studio/context";
import { ChatThread } from "../chat/chat-thread";
import { GROUP_COLOR, SuggestionCard } from "./suggestion-card";
import { StatsCard } from "./stats-card";
import { isHostedClient } from "@/lib/publik/client";

const LAYER = "grammar";

const GROUPS: { key: SuggestionGroup; title: string; hint: string }[] = [
  { key: "grammar", title: "Correct grammar", hint: "Grammar, spelling, punctuation and fluency" },
  { key: "clarity", title: "Improve clarity", hint: "Wordy, vague or hard-to-follow passages" },
];

function styleFor(s: Suggestion) {
  const c = GROUP_COLOR[s.group];
  return `border-bottom: 2px solid ${c}; background-color: ${s.group === "grammar" ? "rgba(224,110,92,.10)" : "rgba(89,132,239,.10)"};`;
}

type Status = "idle" | "running" | "done" | "error";

/**
 * Proofread: Harper (rules, in the browser) right away, then the local model (grammar Harper misses,
 * clarity and wordiness rewrites) streamed in. Accept, Dismiss and Copy each suggestion.
 */
export function ProofreadPanel({ active }: { active: boolean }) {
  const { api, text, onLayerClick, onLayerDropped, options } = useStudio();
  const { toast } = useToast();
  const [list, setList] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [harperState, setHarperState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [llm, setLlm] = useState<{ step: number; of: number; pass: string } | null>(null);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [accepted, setAccepted] = useState(0);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const listRef = useRef<Suggestion[]>([]);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const autoRan = useRef(false);

  // Sync stored offsets with the editor (the plugin maps them through edits).
  const synced = useCallback((items: Suggestion[]): Suggestion[] => {
    if (!api) return items;
    return items.map((s) => {
      const r = api.getRange(LAYER, s.id);
      return r ? { ...s, start: r.start, end: r.end } : s;
    });
  }, [api]);

  const publish = useCallback(
    (items: Suggestion[]) => {
      if (!api) return;
      const cur = synced(items);
      listRef.current = cur;
      setList(cur);
      api.setLayer(
        LAYER,
        cur.map((s) => ({ id: s.id, start: s.start, end: s.end, style: styleFor(s), title: `${s.kind}: ${s.note}` })),
      );
    },
    [api, synced],
  );

  // Dropped by the editor = the text under it changed (accepted or edited by hand).
  useEffect(() => {
    onLayerDropped(LAYER, (ids) => {
      const gone = new Set(ids);
      const next = listRef.current.filter((s) => !gone.has(s.id));
      listRef.current = next;
      setList(next);
    });
    onLayerClick(LAYER, (id) => {
      setActiveId(id);
      api?.setActive(LAYER, id);
      requestAnimationFrame(() => cardRefs.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    });
    return () => {
      onLayerDropped(LAYER, null);
      onLayerClick(LAYER, null);
    };
  }, [api, onLayerClick, onLayerDropped]);

  useEffect(() => () => ctrl.current?.abort(), []);

  /** Keep only new suggestions whose text still matches the document; drop overlaps with Harper grammar fixes. */
  const merge = useCallback(
    (base: Suggestion[], incoming: Suggestion[], checked: string) => {
      const cur = api?.getText() ?? checked;
      const out = synced(base);
      for (const s of incoming) {
        let start = s.start;
        let end = s.end;
        if (cur !== checked) {
          if (cur.slice(start, end) !== s.original) {
            const near = cur.indexOf(s.original, Math.max(0, start - 300));
            if (near < 0 || Math.abs(near - start) > 600) continue;
            start = near;
            end = near + s.original.length;
          }
        }
        const overlaps = out.some((o) => o.group === "grammar" && s.group === "grammar" && !(end <= o.start || start >= o.end));
        if (overlaps) continue;
        out.push({ ...s, start, end });
      }
      out.sort((a, b) => a.start - b.start);
      return out;
    },
    [api, synced],
  );

  const run = useCallback(async () => {
    if (!api) return;
    const t = api.getText();
    if (t.trim().length < MIN_CHARS) {
      setStatus("error");
      setLlmError(`Enter at least ${MIN_CHARS} characters to proofread. The document has ${t.trim().length}.`);
      return;
    }
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setStatus("running");
    setLlmError(null);
    setActiveId(null);
    setAccepted(0);
    setCheckedAt(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    publish([]);
    // 1) Harper in the worker
    setHarperState("loading");
    let base: Suggestion[] = [];
    try {
      const h = await harperSuggestions(t);
      if (c.signal.aborted) return;
      base = merge([], h, t);
      publish(base);
      setHarperState("done");
    } catch (e) {
      console.error(e);
      setHarperState("error");
    }
    // 2) local model, streamed per pass and chunk
    setLlm({ step: 0, of: 1, pass: "grammar" });
    try {
      let n = 0;
      await proofread(
        t,
        (part) => {
          if (c.signal.aborted) return;
          const incoming = fromEngine(t, part.suggestions, `m${part.chunk}`);
          n += incoming.length;
          publish(merge(listRef.current, incoming, t));
          setLlm({ step: part.chunk, of: part.of, pass: part.pass });
        },
        { signal: c.signal },
      );
      void n;
      if (!c.signal.aborted) setStatus("done");
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setLlmError(studioError(e));
      setStatus("done");
    } finally {
      if (!c.signal.aborted) setLlm(null);
    }
  }, [api, merge, publish]);

  // Auto-run when the studio opened with text from the landing page.
  useEffect(() => {
    if (!api || autoRan.current || !options.autoProofread) return;
    autoRan.current = true;
    const id = setTimeout(() => void run(), 50);
    return () => clearTimeout(id);
  }, [api, options.autoProofread, run]);

  // `text` is a dependency on purpose: ranges move when the user types.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => synced(list), [list, synced, text]);
  const counts = { grammar: view.filter((s) => s.group === "grammar").length, clarity: view.filter((s) => s.group === "clarity").length };

  const accept = (s: Suggestion, replacement: string) => {
    if (!api) return;
    const ok = api.replaceItem(LAYER, s.id, replacement);
    if (!ok) {
      toast({ kind: "info", message: "This part of the text changed, so the suggestion no longer applies." });
      publish(listRef.current.filter((x) => x.id !== s.id));
      return;
    }
    setAccepted((a) => a + 1);
  };
  const dismiss = (s: Suggestion) => publish(listRef.current.filter((x) => x.id !== s.id));
  const copy = async (r: string) => {
    try {
      await navigator.clipboard.writeText(r);
      toast({ kind: "success", message: "Suggestion copied." });
    } catch {
      toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
    }
  };
  const acceptAll = (group: SuggestionGroup) => {
    if (!api) return;
    // from the end, so earlier ranges stay valid
    const items = synced(listRef.current).filter((s) => s.group === group && !s.noFix).sort((a, b) => b.start - a.start);
    let n = 0;
    for (const s of items) if (api.replaceItem(LAYER, s.id, s.replacement)) n++;
    setAccepted((a) => a + n);
    toast({ kind: "success", message: `${n} suggestion${n === 1 ? "" : "s"} accepted.` });
  };

  const select = (s: Suggestion) => {
    setActiveId(s.id);
    api?.setActive(LAYER, s.id);
    const r = api?.getRange(LAYER, s.id);
    if (r) api?.focusRange(r.start, r.end, { select: false });
  };

  const short = text.trim().length < MIN_CHARS;

  return (
    <div className="flex flex-col gap-5 px-5 py-5 sm:px-6" data-active={active || undefined}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold leading-7 text-ink">Writing feedback</h2>
          <p className="text-[13px] leading-5 text-muted">
            {status === "idle" ? "Grammar, spelling, clarity and wordiness." : checkedAt ? `Checked at ${checkedAt}` : ""}
          </p>
        </div>
        {status !== "idle" ? (
          <Button variant="white" size="sm" onClick={() => void run()} disabled={status === "running" || short} icon={<RefreshCw className="size-3.5" />}>
            Re-check
          </Button>
        ) : null}
      </div>

      {status === "idle" ? (
        <div className="flex flex-col items-start gap-3 rounded-xl bg-sand px-4 py-4">
          <p className="text-[14px] leading-6 text-ink">
            Two checkers read your text. Harper, a grammar engine that runs in this browser, finds spelling and grammar slips at once.{" "}
            {isHostedClient() ? "Then a language model, through the publik API," : "Then a local language model"} looks for errors the rules miss and for wordy or unclear sentences.
          </p>
          <Button variant="dark" size="lg" arrow onClick={() => void run()} disabled={short} icon={<SpellCheck className="size-4" />}>
            Proofread
          </Button>
          {short ? (
            <p className="text-[12px] font-semibold text-red-500">
              Enter at least {MIN_CHARS} characters ({text.trim().length}/{MIN_CHARS}).
            </p>
          ) : null}
        </div>
      ) : null}

      {status === "error" && llmError && !view.length ? <p className="text-[13px] font-semibold text-red-500">{llmError}</p> : null}

      {status === "running" || llm ? (
        <div className="rounded-xl border border-line px-4 py-3" aria-live="polite">
          <div className="flex items-center gap-2 text-[13px] text-ink">
            <Loader2 className="size-4 animate-spin text-green-500" />
            {harperState === "loading"
              ? "Loading the grammar engine…"
              : llm && llm.step > 0
                ? `${isHostedClient() ? "Language model" : "Local model"}: ${llm.pass === "grammar" ? "grammar" : "clarity"} pass, part ${llm.step} of ${llm.of}`
                : (isHostedClient() ? "The language model is reading your text…" : "Local model is reading your text…")}
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-gray-75">
            <div
              className="h-full rounded-full bg-green-500 transition-[width] duration-500"
              style={{ width: `${llm ? Math.max(8, (llm.step / Math.max(1, llm.of)) * 100) : 5}%` }}
            />
          </div>
          {harperState === "done" ? (
            <p className="mt-2 text-[12px] text-muted">Rule-based results are ready below. Model results join them as they arrive.</p>
          ) : null}
        </div>
      ) : null}

      {status !== "idle" && status !== "error" ? (
        <>
          {harperState === "error" ? (
            <p className="rounded-lg bg-ai-75 px-3 py-2 text-[12px] text-ai-700">The in-browser grammar engine could not start, so only model results are shown.</p>
          ) : null}
          {llmError ? <p className="rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-500">{llmError}</p> : null}
          {status === "done" && view.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl bg-green-50 px-4 py-6 text-center">
              <CheckCircle2 className="size-7 fill-green-500 text-white" />
              <p className="text-[14px] font-semibold text-ink">{accepted ? "All suggestions handled" : "No issues found"}</p>
              <p className="text-[12px] text-muted">{accepted ? `${accepted} accepted.` : "Both checkers passed this text."}</p>
            </div>
          ) : null}
          {GROUPS.map((g) => {
            const items = view.filter((s) => s.group === g.key);
            if (!items.length && status === "done") return null;
            const open = !collapsed[g.key];
            return (
              <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [g.key]: !c[g.key] }))}
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-left focus-ring"
                  >
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: GROUP_COLOR[g.key] }} />
                    <span className="text-[15px] font-semibold text-ink">{g.title}</span>
                    <span className="rounded-full bg-gray-75 px-2 py-px text-[12px] font-medium text-ink tabular-nums">{counts[g.key]}</span>
                    <ChevronDown className={cn("size-4 text-muted transition-transform", !open && "-rotate-90")} />
                  </button>
                  {items.filter((s) => !s.noFix).length > 1 ? (
                    <button type="button" onClick={() => acceptAll(g.key)} className="text-[12px] font-medium text-green-500 hover:underline">
                      Accept all
                    </button>
                  ) : null}
                </div>
                {open ? (
                  items.length ? (
                    items.map((s) => (
                      <SuggestionCard
                        key={s.id}
                        ref={(el) => {
                          if (el) cardRefs.current.set(s.id, el);
                          else cardRefs.current.delete(s.id);
                        }}
                        s={s}
                        text={text}
                        active={activeId === s.id}
                        onSelect={() => select(s)}
                        onAccept={(r) => accept(s, r)}
                        onDismiss={() => dismiss(s)}
                        onCopy={(r) => void copy(r)}
                      />
                    ))
                  ) : (
                    <p className="pl-5 text-[12px] text-muted">{status === "running" ? "Checking…" : g.hint}</p>
                  )
                ) : null}
              </section>
            );
          })}
        </>
      ) : null}

      <StatsCard text={text} />

      <section className="flex flex-col gap-2 border-t border-line pt-4" aria-label="Ask about your writing">
        <h3 className="text-[14px] font-semibold text-ink">Ask about your writing</h3>
        <ChatThread
          placeholder="Ask anything about this document…"
          quick={["What is the main weakness?", "Is the structure clear?", "Suggest a stronger opening"]}
          ask={(q, history, onText, signal) => askEditor({ text: api?.getText() ?? text, question: q, history }, onText, signal)}
          intro={<p className="text-[12px] text-muted">Tip: select a sentence in the document to ask about that sentence only.</p>}
        />
      </section>
    </div>
  );
}
