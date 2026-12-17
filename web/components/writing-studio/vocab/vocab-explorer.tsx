"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { studioError, vocabList } from "@/lib/writing-studio/api";
import type { VocabBand, VocabListResponse } from "@/lib/writing-studio/types";
import { BAND_STYLE, ratioText } from "./vocab-panel";

const BANDS: VocabBand[] = ["Very high", "High", "Moderate", "Low"];
const PAGE = 25;

const SOURCE_SHORT: Record<string, string> = {
  "litmus-bench": "GPTHero data",
  "excess-words": "Excess words",
  "antislop-words": "Antislop words",
  "antislop-phrases": "Antislop phrases",
  "slop-forensics": "Slop forensics",
};

/** Searchable table of the AI vocabulary list (GET /v1/writing-studio/vocab/list). */
export function VocabExplorer() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [band, setBand] = useState<VocabBand | "">("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<VocabListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The request key that the table shows; "loading" while it differs from the current one.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = `${query}|${band}|${page}`;
  const loading = loadedKey !== key;

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim().toLowerCase());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let alive = true;
    const k = `${query}|${band}|${page}`;
    vocabList({ q: query, band, limit: PAGE, offset: page * PAGE })
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError(null);
      })
      .catch((e) => alive && setError(studioError(e)))
      .finally(() => alive && setLoadedKey(k));
    return () => {
      alive = false;
    };
  }, [query, band, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="rounded-2xl border border-line bg-white shadow-depth1" data-vocab-explorer>
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search the list</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search a word or phrase, for example delve"
            className="h-10 w-full rounded-full border border-line bg-white pl-9 pr-4 text-[14px] text-ink outline-none placeholder:text-placeholder focus:border-gray-300"
          />
        </label>
        <div role="group" aria-label="Frequency band" className="flex flex-wrap gap-1.5">
          {(["", ...BANDS] as (VocabBand | "")[]).map((b) => (
            <button
              key={b || "all"}
              type="button"
              aria-pressed={band === b}
              onClick={() => {
                setBand(b);
                setPage(0);
              }}
              className={cn(
                "h-8 rounded-full px-3 text-[13px] transition-colors focus-ring",
                band === b ? "bg-ink text-white" : "bg-gray-50 text-ink hover:bg-gray-75",
              )}
            >
              {b || "All"}
              {b && data?.bands?.[b] != null ? <span className="ml-1 opacity-70 tabular-nums">{data.bands[b].toLocaleString("en-US")}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p role="alert" className="px-4 py-6 text-[14px] text-red-500">
          {error}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                <th className="px-4 py-2.5 font-medium">Word or phrase</th>
                <th className="px-4 py-2.5 font-medium">Frequency in AI documents</th>
                <th className="px-4 py-2.5 font-medium">Compared with human text</th>
                <th className="px-4 py-2.5 font-medium">AI / human documents</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
              </tr>
            </thead>
            <tbody className={cn(loading && "opacity-60")}>
              {data?.entries.map((e) => (
                <tr key={e.phrase} className="border-b border-line/70 last:border-0">
                  <td className="px-4 py-2.5 font-medium text-ink">{e.phrase}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded-full px-2 py-0.5 text-[12px] font-medium" style={{ background: BAND_STYLE[e.band].chip, color: BAND_STYLE[e.band].text }}>
                      {e.band}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-blue-500">{e.ratio == null ? <span className="text-muted">Not in our data</span> : ratioText(e.ratio)}</td>
                  <td className="px-4 py-2.5 tabular-nums text-muted">
                    {e.ai_df.toLocaleString("en-US")} / {e.human_df.toLocaleString("en-US")}
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-muted">{e.sources.map((s) => SOURCE_SHORT[s] ?? s).join(", ")}</td>
                </tr>
              ))}
              {data && !data.entries.length ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    No entry matches “{query}”.
                  </td>
                </tr>
              ) : null}
              {!data && loading
                ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={i}>
                      <td colSpan={5} className="px-4 py-2">
                        <div className="h-6 rounded bg-gray-50 animate-pulse-soft" />
                      </td>
                    </tr>
                  ))
                : null}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] text-muted">
        <span className="tabular-nums">
          {data ? `${data.total.toLocaleString("en-US")} ${data.total === 1 ? "entry" : "entries"}` : "Loading the list"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Previous page"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-full p-1.5 hover:bg-gray-50 disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="tabular-nums">
            {page + 1} / {pages}
          </span>
          <button
            type="button"
            aria-label="Next page"
            disabled={page + 1 >= pages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-full p-1.5 hover:bg-gray-50 disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** List sources with licenses (from the list metadata). */
export function VocabSources() {
  const [data, setData] = useState<VocabListResponse | null>(null);
  useEffect(() => {
    vocabList({ limit: 1 }).then(setData).catch(() => setData(null));
  }, []);
  if (!data) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {data.meta.sources.map((s) => (
        <li key={s.key} className="rounded-xl border border-line bg-white p-4">
          <p className="text-[14px] font-medium text-ink">
            {s.url ? (
              <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                {s.name} <ExternalLink className="size-3.5 text-muted" />
              </a>
            ) : (
              s.name
            )}
          </p>
          <p className="mt-1 text-[13px] leading-5 text-muted">
            {s.detail ?? `${(s.entries ?? 0).toLocaleString("en-US")} entries used`} · License: {s.license}
          </p>
        </li>
      ))}
    </ul>
  );
}
