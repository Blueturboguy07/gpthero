"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Copy, Info, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { ShowInText } from "@/components/scan/show-in-text";
import { Tooltip } from "@/components/ui/tooltip";
import { findVocab, studioAvailable, studioError, vocabAlternatives } from "@/lib/writing-studio/api";
import { REGISTERS, type AlternativesResponse, type Register, type VocabBand, type VocabEntrySummary, type VocabMatch, type VocabResponse } from "@/lib/writing-studio/types";
import { isHostedClient } from "@/lib/publik/client";

export const VOCAB_MIN_CHARS = 250;

/** Band colors: highlight fill, chip background, chip text. */
export const BAND_STYLE: Record<VocabBand, { fill: string; line: string; chip: string; text: string }> = {
  "Very high": { fill: "rgba(89,132,239,.34)", line: "#3F63C9", chip: "#D6E0FB", text: "#22408F" },
  High: { fill: "rgba(89,132,239,.22)", line: "#5984EF", chip: "#E3EAFC", text: "#2F4FA8" },
  Moderate: { fill: "rgba(89,132,239,.12)", line: "#A9BEF5", chip: "#EEF2FD", text: "#4A5C8C" },
  Low: { fill: "rgba(150,150,150,.10)", line: "#C9C9C9", chip: "#F1F1F1", text: "#727172" },
};
const BANDS: VocabBand[] = ["Very high", "High", "Moderate", "Low"];

/** A highlight for one match, in ENGINE offsets (code points). id = "v-<index>". */
export interface VocabMark {
  id: string;
  start: number;
  end: number;
  band: VocabBand;
  label: string;
}

export function ratioText(r: number | null) {
  if (r == null) return "On open lists of AI-typical words";
  if (r >= 100) return "100x+ more likely in AI text";
  return `${r >= 10 ? Math.round(r) : r.toFixed(1)}x more likely in AI text`;
}

/** The sentence around [start, end) in code-point offsets (for the alternatives prompt). */
function sentenceAround(cps: string[], start: number, end: number): string {
  let a = start;
  while (a > 0 && !/[.!?\n]/.test(cps[a - 1])) a--;
  let b = end;
  while (b < cps.length && !/[.!?\n]/.test(cps[b])) b++;
  return cps.slice(a, Math.min(cps.length, b + 1)).join("").trim();
}

/**
 * AI vocabulary panel: finds words and phrases that models use much more often than people,
 * lists them by band, jumps to each match and offers alternatives in five registers.
 * Works in engine offsets; the host converts them (result view: as they are; studio: to UTF-16).
 *
 * Used by the AI Vocab tab of the writing studio, the AI Vocab segment of the result view
 * (scan-extensions.tsx) and the /ai-vocabulary page.
 */
export function VocabPanel({
  text,
  active = true,
  auto = false,
  onMarks,
  onFocus,
  onShowInText,
  onReplace,
  replaceLabel = "Replace",
  activeMarkId,
  padded = true,
  className,
}: {
  /** p-6 around the panel (off inside a host that pads its content) */
  padded?: boolean;
  text: string;
  /** the panel is visible (marks are published only while active) */
  active?: boolean;
  /** check again when the text changes (debounced) */
  auto?: boolean;
  onMarks?: (marks: VocabMark[] | null) => void;
  onFocus?: (start: number, end: number, id: string) => void;
  /** opened phrases get a "Show in text" button below 1024px (a host whose onFocus does not scroll there) */
  onShowInText?: (start: number, end: number) => void;
  /** replace one match with an alternative; without it, alternatives are copied */
  onReplace?: (match: VocabMatch & { id: string }, replacement: string) => boolean | void;
  replaceLabel?: string;
  /** id of a mark that the user clicked in the document ("v-<index>") */
  activeMarkId?: string | null;
  className?: string;
}) {
  const [res, setRes] = useState<VocabResponse | null>(null);
  const [scannedText, setScannedText] = useState("");
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error" | "missing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [cursor, setCursor] = useState<Record<string, number>>({});
  const [showLow, setShowLow] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const chars = text.trim().length;

  const run = useCallback(
    async (t: string) => {
      ctrl.current?.abort();
      if (t.trim().length < VOCAB_MIN_CHARS) {
        setRes(null);
        setStatus("idle");
        return;
      }
      const ac = new AbortController();
      ctrl.current = ac;
      setStatus("running");
      setError(null);
      try {
        if (!(await studioAvailable())) {
          setStatus("missing");
          return;
        }
        const r = await findVocab(t, ac.signal);
        if (ac.signal.aborted) return;
        setRes(r);
        setScannedText(t);
        setStatus("done");
      } catch (e) {
        if (ac.signal.aborted) return;
        setError(studioError(e));
        setStatus("error");
      }
    },
    [],
  );

  // First run, and again after edits when `auto` is on.
  const lastRun = useRef<string | null>(null);
  useEffect(() => {
    if (!active) return;
    if (lastRun.current === text) return;
    if (lastRun.current !== null && !auto) return;
    const first = lastRun.current === null;
    const t = setTimeout(
      () => {
        lastRun.current = text;
        void run(text);
      },
      first ? 0 : 900,
    );
    return () => clearTimeout(t);
  }, [text, active, auto, run]);

  useEffect(() => () => ctrl.current?.abort(), []);

  const marks = useMemo<VocabMark[]>(
    () =>
      (res?.matches ?? []).map((m, i) => ({
        id: `v-${i}`,
        start: m.start,
        end: m.end,
        band: m.band,
        label: `${m.band} · ${ratioText(m.ratio)}`,
      })),
    [res],
  );
  const shownMarks = useMemo(() => marks.filter((m) => showLow || m.band !== "Low"), [marks, showLow]);

  useEffect(() => {
    if (!active) return;
    onMarks?.(status === "done" ? shownMarks : []);
  }, [active, shownMarks, status, onMarks]);

  // A click on a highlight opens its phrase (adjusted during render when the mark or the result changes).
  const [seenMark, setSeenMark] = useState<{ id: string | null | undefined; res: typeof res }>({ id: null, res: null });
  if (seenMark.id !== activeMarkId || seenMark.res !== res) {
    setSeenMark({ id: activeMarkId, res });
    const m = activeMarkId?.startsWith("v-") && res ? res.matches[Number(activeMarkId.slice(2))] : undefined;
    if (m) setOpen(m.phrase);
  }

  const cps = useMemo(() => Array.from(scannedText), [scannedText]);

  const phrases = res?.phrases ?? [];
  const main = phrases.filter((p) => p.band !== "Low");
  const low = phrases.filter((p) => p.band === "Low");
  const bandCounts = BANDS.map((b) => ({ band: b, n: (res?.matches ?? []).filter((m) => m.band === b).length }));
  const totalMatches = res?.matches.length ?? 0;

  const jump = (p: VocabEntrySummary) => {
    const k = cursor[p.phrase] ?? 0;
    const idx = p.matches[k % p.matches.length];
    const m = res!.matches[idx];
    setCursor((c) => ({ ...c, [p.phrase]: k + 1 }));
    setOpen(p.phrase);
    if (p.band === "Low" && !showLow) setShowLow(true);
    onFocus?.(m.start, m.end, `v-${idx}`);
  };

  /** The use that the last click on the row marked, or the first one. */
  const show = (p: VocabEntrySummary) => {
    const active = Number(activeMarkId?.slice(2));
    const last = p.matches[Math.max(0, (cursor[p.phrase] ?? 0) - 1) % p.matches.length];
    const m = res!.matches[p.matches.includes(active) ? active : last];
    onShowInText?.(m.start, m.end);
  };

  if (chars < VOCAB_MIN_CHARS) {
    return (
      <div className={cn("flex flex-col gap-2", padded && "p-6", className)}>
        <Header />
        <p className="rounded-lg bg-gray-50 px-4 py-3 text-[14px] leading-6 text-muted">
          Enter at least {VOCAB_MIN_CHARS} characters to check the vocabulary. You have {chars}.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-4", padded && "p-6", className)} data-vocab-panel>
      <div className="flex items-start justify-between gap-3">
        <Header />
        <button
          type="button"
          onClick={() => {
            lastRun.current = text;
            void run(text);
          }}
          disabled={status === "running"}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-gray-50 disabled:opacity-60 focus-ring"
        >
          {status === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {status === "running" ? "Checking" : "Check again"}
        </button>
      </div>

      {status === "missing" ? (
        <p className="rounded-lg border border-dashed border-line bg-sand/60 px-4 py-3 text-[14px] leading-6 text-muted">
          The AI vocabulary check is not installed. Start the GPTHero engine with the writing-studio package.
        </p>
      ) : null}
      {status === "error" ? (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-[14px] leading-6 text-red-500">
          {error}
        </p>
      ) : null}
      {status === "running" && !res ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-gray-50 animate-pulse-soft" />
          ))}
        </div>
      ) : null}

      {res ? (
        <>
          <div className="rounded-xl border border-line bg-white p-4">
            <div className="flex items-baseline gap-2">
              <span className="text-[28px] font-semibold leading-8 text-ink tabular-nums">{totalMatches}</span>
              <span className="text-[14px] text-ink">{totalMatches === 1 ? "match" : "matches"}</span>
              <span className="text-[13px] text-muted">· {res.per_1000_words.toFixed(1)} per 1,000 words</span>
            </div>
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-gray-50" aria-hidden>
              {bandCounts.map((b) =>
                b.n ? <span key={b.band} style={{ width: `${(100 * b.n) / Math.max(1, totalMatches)}%`, background: BAND_STYLE[b.band].line }} /> : null,
              )}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
              {bandCounts.map((b) => (
                <li key={b.band} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: BAND_STYLE[b.band].line }} />
                  {b.band} <span className="tabular-nums text-ink">{b.n}</span>
                </li>
              ))}
            </ul>
          </div>

          {!phrases.length ? (
            <p className="rounded-lg bg-human-50 px-4 py-3 text-[14px] leading-6 text-human-700" data-vocab-empty>
              No common AI vocabulary in this text.
            </p>
          ) : (
            <div>
              <div className="mb-2 flex items-center justify-between text-[12px] font-medium uppercase tracking-[0.06em] text-muted">
                <span>Matches</span>
                <span>Frequency in AI documents</span>
              </div>
              <ul className="flex flex-col gap-2">
                {main.map((p) => (
                  <PhraseRow
                    key={p.phrase}
                    p={p}
                    res={res}
                    cps={cps}
                    open={open === p.phrase}
                    onOpen={() => jump(p)}
                    onClose={() => setOpen(null)}
                    onShowInText={onShowInText && (() => show(p))}
                    onReplace={onReplace}
                    replaceLabel={replaceLabel}
                  />
                ))}
              </ul>
              {low.length ? (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowLow((s) => !s)}
                    className="flex w-full items-center gap-2 rounded-lg px-1 py-2 text-left text-[13px] text-muted hover:text-ink focus-ring"
                    aria-expanded={showLow}
                  >
                    <ChevronDown className={cn("size-4 transition-transform", showLow && "rotate-180")} />
                    {showLow ? "Hide" : "Show"} {low.length} low-frequency {low.length === 1 ? "phrase" : "phrases"}
                  </button>
                  {showLow ? (
                    <ul className="flex flex-col gap-2">
                      {low.map((p) => (
                        <PhraseRow
                          key={p.phrase}
                          p={p}
                          res={res}
                          cps={cps}
                          open={open === p.phrase}
                          onOpen={() => jump(p)}
                          onClose={() => setOpen(null)}
                          onShowInText={onShowInText && (() => show(p))}
                          onReplace={onReplace}
                          replaceLabel={replaceLabel}
                        />
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
          <p className="flex gap-2 text-[12px] leading-5 text-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            People use these words too. A match is a hint about style, not proof of AI use, and it does not change the AI score.
          </p>
        </>
      ) : null}
    </div>
  );
}

function Header() {
  return (
    <div>
      <h2 className="text-[18px] font-semibold leading-7 text-ink">Top AI vocabulary</h2>
      <p className="text-[13px] leading-5 text-muted">Words and phrases that models use far more often than people.</p>
    </div>
  );
}

function PhraseRow({
  p,
  res,
  cps,
  open,
  onOpen,
  onClose,
  onShowInText,
  onReplace,
  replaceLabel,
}: {
  p: VocabEntrySummary;
  res: VocabResponse;
  cps: string[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onShowInText?: () => void;
  onReplace?: (match: VocabMatch & { id: string }, replacement: string) => boolean | void;
  replaceLabel: string;
}) {
  const st = BAND_STYLE[p.band];
  const first = res.matches[p.matches[0]];
  return (
    <li className={cn("rounded-xl border bg-white transition-shadow", open ? "border-gray-300 shadow-depth2" : "border-line")} data-phrase={p.phrase}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left focus-ring rounded-md" aria-expanded={open}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink">
              <span className="rounded px-0.5" style={{ background: st.fill }}>
                {first.text}
              </span>
              {p.count > 1 ? <span className="ml-2 text-[12px] font-normal text-muted">×{p.count}</span> : null}
            </span>
            <span className="block text-[12px] leading-5 text-muted">{ratioText(p.ratio)}</span>
          </span>
          <span className="shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium" style={{ background: st.chip, color: st.text }}>
            {p.band}
          </span>
        </button>
        {open ? (
          <button type="button" onClick={onClose} aria-label="Close alternatives" className="rounded p-1 text-muted hover:bg-gray-50">
            <ChevronDown className="size-4 rotate-180" />
          </button>
        ) : null}
      </div>
      {open ? (
        <Alternatives p={p} res={res} cps={cps} onReplace={onReplace} replaceLabel={replaceLabel} onShowInText={onShowInText} />
      ) : null}
    </li>
  );
}

const altCache = new Map<string, AlternativesResponse>();

function Alternatives({
  p,
  res,
  cps,
  onReplace,
  replaceLabel,
  onShowInText,
}: {
  p: VocabEntrySummary;
  res: VocabResponse;
  cps: string[];
  onReplace?: (match: VocabMatch & { id: string }, replacement: string) => boolean | void;
  replaceLabel: string;
  onShowInText?: () => void;
}) {
  const idx = p.matches[0];
  const m = res.matches[idx];
  const sentence = useMemo(() => sentenceAround(cps, m.start, m.end), [cps, m.start, m.end]);
  const key = `${p.phrase}|${sentence}`;
  const [data, setData] = useState<AlternativesResponse | null>(() => altCache.get(key) ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [reg, setReg] = useState<Register>("Simple");
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (altCache.has(key)) return;
    const ac = new AbortController();
    vocabAlternatives(p.phrase, sentence, ac.signal)
      .then((r) => {
        altCache.set(key, r);
        setData(r);
      })
      .catch((e) => {
        if (!ac.signal.aborted) setErr(studioError(e));
      });
    return () => ac.abort();
  }, [key, p.phrase, sentence]);

  const list = data?.registers[reg] ?? [];
  const keepCase = (alt: string) => (/^[A-Z]/.test(m.text) ? alt.charAt(0).toUpperCase() + alt.slice(1) : alt);

  return (
    <div className="border-t border-line px-3 pb-3 pt-2.5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
        <Sparkles className="size-3.5 text-blue-400" /> Alternatives
        <Tooltip content={isHostedClient() ? "Suggestions from a language model. They fit the first sentence where the phrase appears." : "Suggestions from the local language model. They fit the first sentence where the phrase appears."} width={240}>
          <Info className="size-3.5" />
        </Tooltip>
      </div>
      <div role="tablist" aria-label="Register" className="mt-2 flex flex-wrap gap-1">
        {REGISTERS.map((r) => (
          <button
            key={r}
            role="tab"
            type="button"
            aria-selected={reg === r}
            onClick={() => setReg(r)}
            className={cn(
              "h-7 rounded-full px-2.5 text-[12px] transition-colors focus-ring",
              reg === r ? "bg-ink text-white" : "bg-gray-50 text-ink hover:bg-gray-75",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="mt-2 min-h-[40px]" data-alternatives={reg}>
        {err ? (
          <p className="text-[13px] text-red-500">{err}</p>
        ) : !data ? (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <Loader2 className="size-3.5 animate-spin" /> Finding alternatives…
          </p>
        ) : !list.length ? (
          <p className="text-[13px] text-muted">No alternatives for this register.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {list.map((alt) => (
              <li key={alt}>
                <button
                  type="button"
                  onClick={async () => {
                    const value = keepCase(alt);
                    if (onReplace) {
                      onReplace({ ...m, id: `v-${idx}` }, value);
                      return;
                    }
                    try {
                      await navigator.clipboard.writeText(value);
                      setCopied(alt);
                      setTimeout(() => setCopied(null), 1200);
                    } catch {
                      /* clipboard blocked */
                    }
                  }}
                  title={onReplace ? `${replaceLabel} "${m.text}" with "${keepCase(alt)}"` : "Copy"}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[13px] text-ink hover:border-blue-300 hover:bg-blue-50 focus-ring"
                >
                  {onReplace ? null : <Copy className="size-3.5 text-muted" />}
                  {copied === alt ? "Copied" : keepCase(alt)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {onShowInText ? <ShowInText onClick={onShowInText} /> : null}
    </div>
  );
}
