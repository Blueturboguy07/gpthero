"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ChevronDown, ExternalLink, HelpCircle, Info, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { RingGauge } from "@/components/ui/ring-gauge";
import { Spinner } from "@/components/ui/spinner";
import type { Mark, ResultTabContext } from "@/components/scan/types";
import { plagiarismReport } from "@/lib/source-check/report";
import { contextBefore, plagiarismKey, requestSources, startPlagiarism, useJob } from "@/lib/source-check/store";
import type { MissingCitation, PlagiarismResult, PlagSource } from "@/lib/source-check/types";
import { CopyCitation } from "./copy-citation";
import { ErrorCard, MarkedExcerpt, NotInstalled, TabHeader, Working, hostOf, useScrollIntoView, useSourceCheckFeature } from "./parts";

export const PLAG_FILL = "#FBE4DF";
export const PLAG_LINE = "#E06E5C";

const MISSING_TITLE: Record<string, string> = {
  copied_without_citation: "Matches a source, but has no citation",
  missing_in_bibliography: "Citation is missing in the bibliography",
  needs_citation: "Claim without a citation",
};

/**
 * A passage that spans a blank line would paint the empty line. Split it at paragraph breaks.
 * Offsets are engine (code point) offsets; the split is skipped for text with astral characters.
 */
function splitAtParagraphs(text: string, start: number, end: number): [number, number][] {
  if (/[\uD800-\uDFFF]/.test(text)) return [[start, end]];
  const out: [number, number][] = [];
  const re = /\s*\n\s*/g;
  const seg = text.slice(start, end);
  let pos = 0;
  for (let m = re.exec(seg); m; m = re.exec(seg)) {
    if (m.index > pos) out.push([start + pos, start + m.index]);
    pos = m.index + m[0].length;
  }
  if (pos < seg.length) out.push([start + pos, end]);
  return out.length ? out : [[start, end]];
}

/** Plagiarism tab of the result view (replaces the built-in one through scan-extensions.tsx). */
export function PlagiarismPanel({ ctx }: { ctx: ResultTabContext }) {
  const ok = useSourceCheckFeature();
  const key = plagiarismKey(ctx.text);
  const job = useJob<PlagiarismResult>(key);
  const d = job.status === "done" ? job.data : undefined;
  const { setMarks } = ctx;

  const sourceNo = useMemo(() => new Map((d?.sources ?? []).map((s, i) => [s.id, i + 1])), [d]);

  useEffect(() => {
    if (!d) {
      setMarks([]);
      return;
    }
    const byId = new Map(d.sources.map((s) => [s.id, s]));
    const marks: Mark[] = [];
    d.passages.forEach((p, i) => {
      const s = byId.get(p.source_id);
      const label = s ? `[${sourceNo.get(s.id)}] ${s.publisher || hostOf(s.url)}` : "Matched an online source";
      splitAtParagraphs(ctx.text, p.start, p.end).forEach(([a, b], k) =>
        marks.push({ start: a, end: b, color: PLAG_FILL, underline: PLAG_LINE, id: k ? `p-${i}-${k}` : `p-${i}`, label }),
      );
    });
    setMarks(marks);
  }, [d, setMarks, sourceNo, ctx.text]);

  // A click on a passage in the document selects its source card.
  const activeSource = useMemo(() => {
    const m = ctx.activeMarkId?.match(/^p-(\d+)(?:-\d+)?$/);
    return m && d ? d.passages[Number(m[1])]?.source_id ?? null : null;
  }, [ctx.activeMarkId, d]);

  if (ok === null)
    return (
      <div className="flex items-center gap-2 px-6 py-10 text-[14px] text-muted">
        <Spinner /> Connecting to the engine...
      </div>
    );

  if (job.status === "idle")
    return (
      <div className="flex flex-col items-start gap-3 px-6 py-5">
        <TabHeader title="Plagiarism" />
        {ok ? (
          <>
            <p className="text-[14px] leading-6 text-muted">
              Search the web, an online encyclopedia and research abstracts for passages of this text. The check reads the pages that
              match and takes about a minute.
            </p>
            <button
              type="button"
              data-testid="run-plagiarism"
              onClick={() => void startPlagiarism(ctx.text)}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-white hover:bg-gray-600 focus-ring"
            >
              Check for plagiarism
            </button>
          </>
        ) : (
          <NotInstalled what="plagiarism check" />
        )}
      </div>
    );

  if (job.status === "running")
    return (
      <div className="flex flex-col gap-5 px-6 py-5">
        <TabHeader title="Plagiarism" />
        <Working
          title="Searching for matching text..."
          since={job.startedAt}
          lines={[
            "Search phrases from the text on the web, in an online encyclopedia and in research abstracts.",
            "Read the pages that match and align them with your text.",
            "This takes 20 to 90 seconds. A repeat check of the same text is faster.",
          ]}
        />
      </div>
    );

  if (job.status === "error" || !d)
    return (
      <div className="flex flex-col gap-5 px-6 py-5">
        <TabHeader title="Plagiarism" />
        <ErrorCard title="The plagiarism check did not finish" message={job.error} onRetry={() => void startPlagiarism(ctx.text, true)} />
      </div>
    );

  return <PlagiarismResultView ctx={ctx} d={d} activeSource={activeSource} sourceNo={sourceNo} />;
}

function PlagiarismResultView({
  ctx,
  d,
  activeSource,
  sourceNo,
}: {
  ctx: ResultTabContext;
  d: PlagiarismResult;
  activeSource: string | null;
  sourceNo: Map<string, number>;
}) {
  const sim = Math.round((d.similarity <= 1 ? d.similarity * 100 : d.similarity) || 0);
  const webFailed = Number(d.meta.errors?.web_search ?? 0);
  const allFailed = webFailed > 0 && webFailed >= Number(d.meta.queries ?? 0);

  const findSources = () => {
    requestSources(
      ctx.text,
      d.missing_citations.map((m) => ({
        start: m.start,
        end: m.end,
        text: m.text,
        claim: m.claim || m.text,
        reason: m.reason,
        context: contextBefore(ctx.text, m.start),
      })),
    );
    ctx.setTab("hallucination");
  };

  return (
    <div className="flex flex-col gap-6 px-6 py-5" data-testid="plagiarism-result">
      <TabHeader title="Plagiarism" report={() => plagiarismReport(ctx.text, d)} fileName="gpthero-plagiarism-report.txt" />

      <div className="flex items-center gap-5">
        <RingGauge value={sim / 100} color={PLAG_LINE} size={72} stroke={7} track="#F3F3F3" />
        <div className="min-w-0">
          <p className="text-[20px] leading-7 text-ink" data-testid="similarity">
            <span className="font-semibold">{sim}%</span> was found online.
          </p>
          <span className="mt-2 inline-flex h-8 items-center gap-2 rounded-full bg-gray-50 px-3 text-[14px] text-ink">
            <Search className="size-3.5 text-muted" aria-hidden />
            {d.matched_words.toLocaleString("en-US")} words matched
          </span>
        </div>
      </div>

      {allFailed ? (
        <p className="rounded-lg bg-ai-75 px-3 py-2 text-[13px] leading-5 text-ai-700">
          The web search did not answer, so only the encyclopedia and research abstracts were checked. The web part of this result is
          &ldquo;could not check&rdquo;, not &ldquo;original&rdquo;. Try again later.
        </p>
      ) : null}

      {d.missing_citations.length ? <MissingList ctx={ctx} items={d.missing_citations} onFindSources={findSources} /> : null}

      {d.sources.length ? (
        <div className="flex flex-col gap-3">
          {d.sources.map((s) => (
            <SourceCard
              key={s.id}
              s={s}
              n={sourceNo.get(s.id) ?? 0}
              active={activeSource === s.id}
              onShow={() => {
                const p = s.passages[0];
                if (p) ctx.focusRange(p.start, p.end);
              }}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-line p-5 text-[14px] leading-6 text-muted">
          <p className="font-medium text-ink">No matching text found.</p>
          <p className="mt-1">
            No page in the search results has a passage of 6 or more words that is the same as your text. Private documents and paid
            journals are not searched.
          </p>
        </div>
      )}

      <p className="text-[12px] leading-5 text-muted">
        Checked {d.meta.queries ?? 0} search phrases and read {d.meta.pages_read ?? 0} pages
        {d.meta.seconds ? ` in ${Math.round(d.meta.seconds)} s` : ""}.{d.meta.cached ? " Result from the cache." : ""}
        {(d.meta.notes || []).map((n) => (
          <span key={n} className="block">
            {n}
          </span>
        ))}
      </p>
    </div>
  );
}

function SourceCard({ s, n, active, onShow }: { s: PlagSource; n: number; active: boolean; onShow: () => void }) {
  const ref = useScrollIntoView<HTMLDivElement>(active);
  return (
    <div
      ref={ref}
      data-source={s.id}
      className={cn(
        "rounded-xl border-2 bg-white p-5 transition-colors",
        active ? "border-[#E06E5C]" : "border-line",
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 shrink-0 rounded bg-[#FBE4DF] px-1.5 text-[14px] leading-6 text-ink">[{n}]</span>
        <div className="min-w-0 flex-1">
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer noopener"
            className="block truncate text-[15px] font-medium leading-6 text-ink underline underline-offset-2 hover:opacity-80"
            title={s.title || s.url}
          >
            {s.title || hostOf(s.url)}
          </a>
          <p className="truncate text-[12px] leading-5 text-muted">
            {s.kind === "wikipedia" ? "Encyclopedia" : s.kind === "arxiv" ? "Research abstract" : "Web page"} · {s.publisher || hostOf(s.url)}
          </p>
        </div>
      </div>
      {s.excerpt ? <MarkedExcerpt text={s.excerpt} marks={s.excerpt_marks} className="mt-3" /> : null}
      <p className="mt-3 text-[13px] text-muted">{s.matched_words.toLocaleString("en-US")} words matched</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onShow}
          className="inline-flex h-8 items-center rounded-lg border border-gray-100 px-2.5 text-[13px] text-ink hover:bg-gray-50 focus-ring"
        >
          Show in text
        </button>
        <CopyCitation csl={s.csl} />
        <a
          href={s.url}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] text-muted hover:text-ink focus-ring"
        >
          Open <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </div>
  );
}

function MissingList({ ctx, items, onFindSources }: { ctx: ResultTabContext; items: MissingCitation[]; onFindSources: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const n = items.length;
  return (
    <div data-testid="missing-citations">
      <p className="flex items-center gap-3 text-[16px] leading-6 text-ink">
        <AlertCircle className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
        {n === 1 ? "There is 1 claim missing a citation" : `There are ${n} claims missing citations`}
      </p>
      <button
        type="button"
        data-testid="get-relevant-sources"
        onClick={onFindSources}
        className="ml-9 mt-3 inline-flex h-10 items-center rounded-full bg-blue-500 px-5 text-[14px] font-medium text-white hover:bg-blue-600 focus-ring"
      >
        Get relevant sources
      </button>
      <div className="mt-4 border-t border-[#E3E5EC]">
        {items.map((m, i) => (
          <div key={`${m.start}-${i}`} className="border-b border-[#E3E5EC]">
            <button
              type="button"
              aria-expanded={open === i}
              onClick={() => {
                setOpen(open === i ? null : i);
                ctx.focusRange(m.start, m.end);
              }}
              className="flex w-full items-start gap-3 py-4 text-left focus-ring"
            >
              <HelpCircle className="mt-0.5 size-5 shrink-0 fill-gray-75 text-white" aria-hidden />
              <span className={cn("flex-1 text-[15px] leading-6 text-ink", open !== i && "line-clamp-2")}>{m.text}</span>
              <ChevronDown className={cn("mt-1 size-5 shrink-0 text-ink transition-transform", open === i && "rotate-180")} aria-hidden />
            </button>
            {open === i ? (
              <div className="flex gap-2 pb-4 pl-4">
                <Info className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />
                <div>
                  <p className="text-[14px] leading-5 text-ink">{MISSING_TITLE[m.kind] || "Citation problem"}</p>
                  <p className="mt-0.5 text-[12px] leading-4 text-muted">{m.reason}</p>
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
