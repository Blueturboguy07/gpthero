"use client";

import { forwardRef } from "react";
import { Check, Copy, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Tooltip } from "@/components/ui/tooltip";
import { contextAround, wordDiff } from "@/lib/writing-studio/diff";
import type { Suggestion } from "@/lib/writing-studio/types";
import { isHostedClient } from "@/lib/publik/client";

export const GROUP_COLOR = { grammar: "#E06E5C", clarity: "#5984EF" } as const;

/** One suggestion: kind label, inline diff (struck-through removal, bold insertion), note, actions. */
export const SuggestionCard = forwardRef<
  HTMLDivElement,
  {
    s: Suggestion;
    text: string;
    active: boolean;
    onSelect: () => void;
    onAccept: (replacement: string) => void;
    onDismiss: () => void;
    onCopy: (replacement: string) => void;
  }
>(function SuggestionCard({ s, text, active, onSelect, onAccept, onDismiss, onCopy }, ref) {
  const color = GROUP_COLOR[s.group];
  const ctx = contextAround(text, s.start, s.end, s.group === "clarity" ? 0 : 5);
  const parts = s.noFix ? [{ text: s.original, op: "same" as const }] : wordDiff(s.original, s.replacement);
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      data-suggestion={s.id}
      className={cn(
        "group relative cursor-pointer overflow-hidden rounded-xl border bg-white text-left transition-shadow focus-ring",
        active ? "border-transparent shadow-depth3 ring-2 ring-blue-400/60" : "border-line hover:shadow-depth2",
      )}
    >
      <span className="absolute inset-y-0 left-0 w-[3px]" style={{ backgroundColor: color }} aria-hidden />
      <div className="flex items-center gap-2 px-4 pt-3">
        <span className="text-[13px] font-medium text-ink underline decoration-2 underline-offset-4" style={{ textDecorationColor: color }}>
          {s.kind}
        </span>
        <Tooltip content={s.note || "No details."} width={240}>
          <span className="inline-flex text-muted" aria-label={s.note}>
            <Info className="size-3.5" />
          </span>
        </Tooltip>
        <span className="ml-auto text-[11px] text-muted">{s.source === "harper" ? "Rules" : (isHostedClient() ? "Language model" : "Local model")}</span>
      </div>
      <p className="px-4 pt-2 text-[14px] leading-6 text-ink">
        {ctx.before ? <span className="text-muted">{ctx.before}</span> : null}
        {parts.map((p, i) =>
          p.op === "same" ? (
            <span key={i}>{p.text}</span>
          ) : p.op === "del" ? (
            <span key={i} className="mr-1 text-muted line-through decoration-red-400">
              {p.text}
            </span>
          ) : (
            <strong key={i} className="font-semibold text-ink">
              {p.text}
            </strong>
          ),
        )}
        {ctx.after ? <span className="text-muted">{ctx.after}</span> : null}
      </p>
      {s.note ? <p className="px-4 pt-1 text-[12px] leading-5 text-muted">{s.note}</p> : null}
      {s.alternatives?.length && active ? (
        <div className="flex flex-wrap gap-1.5 px-4 pt-2">
          <span className="text-[12px] text-muted">Other options:</span>
          {s.alternatives.map((a) => (
            <button
              key={a}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAccept(a);
              }}
              className="rounded-full bg-gray-50 px-2 py-0.5 text-[12px] text-ink ring-1 ring-inset ring-gray-75 hover:bg-gray-75"
            >
              {a || "(remove)"}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-2 px-4 pb-3 pt-3">
        {!s.noFix ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAccept(s.replacement);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-white px-3 text-[12px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-green-50 hover:text-green-600 hover:ring-green-200 focus-ring"
          >
            <Check className="size-3.5" strokeWidth={2.25} /> Accept
          </button>
        ) : (
          <span className="text-[12px] text-muted">No automatic fix: edit the text by hand.</span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] font-medium text-muted hover:bg-gray-50 hover:text-ink focus-ring"
        >
          <X className="size-3.5" /> Dismiss
        </button>
        {!s.noFix ? (
          <button
            type="button"
            aria-label="Copy suggestion"
            title="Copy suggestion"
            onClick={(e) => {
              e.stopPropagation();
              onCopy(s.replacement);
            }}
            className="ml-auto inline-flex size-7 items-center justify-center rounded-full text-muted hover:bg-gray-50 hover:text-ink focus-ring"
          >
            <Copy className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
});
