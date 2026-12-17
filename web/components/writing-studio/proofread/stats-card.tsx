"use client";

import { useEffect, useState } from "react";
import { BarChart3, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { getStats, studioError } from "@/lib/writing-studio/api";
import type { WritingStats } from "@/lib/writing-studio/types";

function fmtTime(s?: number) {
  if (!s) return "0 s";
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/**
 * Readability and writing statistics (engine POST /v1/writing-studio/stats, textstat). Updates
 * 1.2 s after the text stops changing.
 */
export function StatsCard({ text, className, defaultOpen = false }: { text: string; className?: string; defaultOpen?: boolean }) {
  const [stats, setStats] = useState<WritingStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (!text.trim()) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      getStats(text, ctrl.signal)
        .then((s) => {
          setStats(s);
          setError(null);
        })
        .catch((e) => {
          if ((e as Error).name !== "AbortError") setError(studioError(e));
        });
    }, 1200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text]);

  const s = text.trim() ? stats : null;
  const tiles: { label: string; value: string; hint: string }[] = s
    ? [
        { label: "Words", value: s.words.toLocaleString("en-US"), hint: "Word count" },
        { label: "Sentences", value: String(s.sentences), hint: "Sentence count" },
        { label: "Avg. sentence", value: `${s.avg_sentence_words ?? 0} words`, hint: "Average words per sentence. Under 20 reads easily." },
        { label: "Reading level", value: s.grade_label ?? "-", hint: `Flesch-Kincaid grade ${s.flesch_kincaid_grade ?? "-"}` },
      ]
    : [];
  const rows: [string, string, string][] = s
    ? [
        ["Flesch reading ease", `${s.flesch_reading_ease} (${s.flesch_reading_ease_label})`, "0-100; higher is easier. 60-70 is plain English."],
        ["Flesch-Kincaid grade", String(s.flesch_kincaid_grade), "US school grade needed to follow the text"],
        ["Gunning fog", String(s.gunning_fog), "Years of education for a first reading"],
        ["SMOG index", String(s.smog_index), "Grade from words with 3+ syllables"],
        ["Coleman-Liau", String(s.coleman_liau_index), "Grade from letters and sentences per 100 words"],
        ["Consensus grade", s.text_standard ?? "-", "Agreement of several formulas (textstat)"],
        ["Long sentences (30+ words)", String(s.long_sentences ?? 0), "Consider splitting these"],
        ["Longest sentence", `${s.longest_sentence_words ?? 0} words`, ""],
        ["Sentence length spread", `${s.sentence_length_sd ?? 0} words`, "Standard deviation; varied length keeps readers engaged"],
        ["Unique words", `${s.unique_words ?? 0} (${Math.round((s.lexical_diversity ?? 0) * 100)}%)`, "Share of different words"],
        ["Difficult words", String(s.difficult_words ?? 0), "Words outside the Dale-Chall easy list"],
        ["Reading time", fmtTime(s.reading_time_seconds), "At 238 words per minute"],
        ["Speaking time", fmtTime(s.speaking_time_seconds), "At 150 words per minute"],
      ]
    : [];

  return (
    <section className={cn("rounded-xl border border-line bg-white", className)} aria-label="Writing statistics">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left focus-ring rounded-xl"
      >
        <BarChart3 className="size-4 text-blue-400" />
        <span className="text-[14px] font-semibold text-ink">Readability and statistics</span>
        {s ? (
          <span className="ml-1 truncate text-[12px] text-muted">
            {s.words.toLocaleString("en-US")} words · {s.grade_label}
          </span>
        ) : null}
        <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {!text.trim() ? (
        <p className="px-4 pb-3 text-[12px] text-muted">Statistics appear when the document has text.</p>
      ) : error ? (
        <p className="px-4 pb-3 text-[12px] text-red-500">{error}</p>
      ) : !s ? (
        <div className="grid grid-cols-2 gap-2 px-4 pb-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-lg bg-gray-50 animate-pulse-soft" />
          ))}
        </div>
      ) : (
        <div className="px-4 pb-4">
          <div className="grid grid-cols-2 gap-2">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-lg bg-sand px-3 py-2" title={t.hint}>
                <p className="text-[12px] text-muted">{t.label}</p>
                <p className="text-[15px] font-semibold leading-6 text-ink">{t.value}</p>
              </div>
            ))}
          </div>
          {open ? (
            <dl className="mt-3 divide-y divide-gray-75 text-[13px]">
              {rows.map(([k, v, hint]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 py-1.5" title={hint}>
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-medium text-ink tabular-nums">{v}</dd>
                </div>
              ))}
              <p className="pt-2 text-[11px] text-muted">Formulas from textstat (MIT). They measure sentence and word length, not quality.</p>
            </dl>
          ) : null}
        </div>
      )}
    </section>
  );
}
