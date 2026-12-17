"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, ExternalLink, HelpCircle, Info, Search, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { RingGauge } from "@/components/ui/ring-gauge";
import { Spinner } from "@/components/ui/spinner";
import type { Mark, ResultTabContext } from "@/components/scan/types";
import { useScan } from "@/lib/scan/store";
import { hallucinationReport } from "@/lib/source-check/report";
import {
  citationsKey,
  claimsKey,
  contextBefore,
  requestSources,
  seedJob,
  sourcesKey,
  startCitations,
  startClaims,
  startHallucination,
  startSources,
  useJob,
  useRequestedClaims,
  type RequestedClaim,
} from "@/lib/source-check/store";
import type { BestMatch, CitationsResult, ClaimResult, ClaimsResult, CslJson, Evidence, RefResult, SourcesResult, Suggestion } from "@/lib/source-check/types";
import { CopyCitation } from "./copy-citation";
import { ErrorCard, NotInstalled, TabHeader, Working, hostOf, useElapsed, useSourceCheckFeature } from "./parts";
import { isHostedClient } from "@/lib/publik/client";

const BLUE = "#3A7BDB";
const CLAIM_FILL = "#E6ECFD";
const FLAG_FILL = "#FEE8AD";

const FLAG_TITLE: Record<string, string> = {
  missing_in_bibliography: "Citation is missing in the bibliography",
  not_found: "Cited source was not found",
  mismatch: "Cited source details do not match",
  retracted: "Cited source was retracted",
  partial: "Cited source matches only in part",
  needs_citation: "Claim without a citation",
};

const REF_STATUS: Record<string, { label: string; tone: string }> = {
  verified: { label: "Verified", tone: "bg-human-100 text-human-700" },
  partial: { label: "Partly matches", tone: "bg-mixed-100 text-mixed-700" },
  mismatch: { label: "Details do not match", tone: "bg-red-100 text-red-500" },
  not_found: { label: "No record found", tone: "bg-red-100 text-red-500" },
  could_not_check: { label: "Could not check", tone: "bg-gray-75 text-ink" },
};

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  authors: "Authors",
  year: "Year",
  doi: "DOI",
  arxiv: "arXiv ID",
  publisher: "Venue",
  url: "Link",
};
const GRADE: Record<string, { label: string; tone: string }> = {
  match: { label: "matches", tone: "bg-human-75 text-human-700" },
  partial: { label: "partly matches", tone: "bg-mixed-75 text-mixed-700" },
  weak: { label: "weak match", tone: "bg-mixed-75 text-mixed-700" },
  no_match: { label: "does not match", tone: "bg-red-50 text-red-500" },
  missing: { label: "not given", tone: "bg-gray-50 text-muted" },
  not_checked: { label: "not checked", tone: "bg-gray-50 text-muted" },
};

const VERDICT: Record<string, { label: string; tone: string }> = {
  Support: { label: "Support", tone: "bg-human-100 text-human-700" },
  Conflict: { label: "Conflict", tone: "bg-red-100 text-red-500" },
  "No clear answer": { label: "No clear answer", tone: "bg-gray-75 text-ink" },
};

const STANCE: Record<string, { label: string; tone: string }> = {
  supports: { label: "Supports claim", tone: "bg-human-100 text-human-700" },
  contradicts: { label: "Contradicts claim", tone: "bg-red-100 text-red-500" },
  debates: { label: "Debates claim", tone: "bg-mixed-100 text-mixed-700" },
  related: { label: "Related", tone: "bg-gray-75 text-ink" },
};

interface Issue {
  start: number;
  end: number;
  text: string;
  kind: string;
  reason: string;
  claim: string;
}

/** Hallucination tab: bibliography scan, claim check and source finder. */
export function HallucinationPanel({ ctx }: { ctx: ResultTabContext }) {
  const ok = useSourceCheckFeature();
  const text = ctx.text;
  const cit = useJob<CitationsResult>(citationsKey(text));
  const clm = useJob<ClaimsResult>(claimsKey(text));
  const requested = useRequestedClaims(text);
  const scan = useScan();
  const sc = ctx.sourceCheck;
  const { setMarks } = ctx;

  // Results from the scanner card (foundation hook) fill the store, so every tab shows the same result.
  useEffect(() => {
    if (sc?.citations) seedJob(citationsKey(text), sc.citations as unknown as CitationsResult);
    if (sc?.claims) seedJob(claimsKey(text), sc.claims as unknown as ClaimsResult);
  }, [sc, text]);

  const outsideRunning = !!scan && scan.kind === "hallucination" && scan.text === text && scan.status === "running";
  const citRunning = cit.status === "running" || (cit.status === "idle" && outsideRunning);
  const clmRunning = clm.status === "running" || (clm.status === "idle" && outsideRunning);
  const citData = cit.status === "done" ? cit.data : undefined;
  const clmData = clm.status === "done" ? clm.data : undefined;
  const citError = cit.status === "error" ? cit.error : !citRunning && sc?.errors?.find((e) => e.startsWith("Citations"));
  const clmError = clm.status === "error" ? clm.error : !clmRunning && sc?.errors?.find((e) => e.startsWith("Claims"));

  const issues = useMemo(() => collectIssues(citData, clmData), [citData, clmData]);

  useEffect(() => {
    const marks: Mark[] = [];
    const taken: [number, number][] = [];
    issues.forEach((f, i) => {
      marks.push({ start: f.start, end: f.end, color: FLAG_FILL, id: `f-${i}`, label: FLAG_TITLE[f.kind] || "Citation problem" });
      taken.push([f.start, f.end]);
    });
    (clmData?.claims ?? []).forEach((c, i) => {
      if (taken.some(([s, e]) => c.start < e && s < c.end)) return;
      marks.push({
        start: c.start,
        end: c.end,
        color: CLAIM_FILL,
        underline: c.verdict === "Conflict" ? "#D4351C" : undefined,
        id: `c-${i}`,
        label: `Claim: ${c.verdict}`,
      });
    });
    setMarks(marks.sort((a, b) => a.start - b.start));
  }, [issues, clmData, setMarks]);

  if (ok === null)
    return (
      <div className="flex items-center gap-2 px-6 py-10 text-[14px] text-muted">
        <Spinner /> Connecting to the engine...
      </div>
    );

  const nothingYet = cit.status === "idle" && clm.status === "idle" && !outsideRunning && !citError && !clmError;
  const findSources = (items: RequestedClaim[]) => {
    const seen = new Set(requested.map((r) => r.claim));
    requestSources(text, [...requested, ...items.filter((i) => !seen.has(i.claim))]);
  };

  return (
    <div className="flex flex-col gap-6 px-6 py-5" data-testid="hallucination-result">
      <TabHeader
        title="Source check"
        report={citData || clmData ? () => hallucinationReport(citData, clmData) : undefined}
        fileName="gpthero-source-check-report.txt"
      />

      {!ok ? <NotInstalled what="hallucination check" /> : null}

      {requested.length ? <SourceFinder ctx={ctx} claims={requested} /> : null}

      {ok && nothingYet ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-[14px] leading-6 text-muted">
            Check the reference list against Crossref, OpenAlex, arXiv and Open Library, and check each factual claim against
            research abstracts and the encyclopedia. The check takes 20 to 90 seconds.
          </p>
          <button
            type="button"
            data-testid="run-hallucination"
            onClick={() => void startHallucination(text)}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-white hover:bg-gray-600 focus-ring"
          >
            Check sources and claims
          </button>
        </div>
      ) : null}

      {citRunning && clmRunning ? (
        <Working
          title="Checking sources and claims..."
          since={cit.startedAt || clm.startedAt || scan?.startedAt}
          lines={[
            "Find the reference list and look up each entry by DOI, arXiv ID or title.",
            "Find the factual claims and compare them with research abstracts and the encyclopedia.",
            (isHostedClient() ? "A language model reads the evidence. This takes 20 to 90 seconds." : "The local language model reads the evidence. This takes 20 to 90 seconds."),
          ]}
        />
      ) : null}

      {issues.length ? (
        <IssueList
          ctx={ctx}
          items={issues}
          onFindSources={() =>
            findSources(
              issues.map((f) => ({
                start: f.start,
                end: f.end,
                text: f.text,
                claim: f.claim,
                reason: f.reason,
                context: contextBefore(text, f.start),
              })),
            )
          }
        />
      ) : null}

      {!(citRunning && clmRunning) ? (
        <>
          {citData ? (
            <Bibliography ctx={ctx} d={citData} />
          ) : citRunning ? (
            <SmallWorking label="Checking the reference list..." />
          ) : citError ? (
            <ErrorCard title="The bibliography scan did not finish" message={String(citError)} onRetry={() => void startCitations(text, true)} />
          ) : null}
          {clmData ? (
            <ClaimList ctx={ctx} d={clmData} onFind={(c) => findSources([{ start: c.start, end: c.end, text: c.sentence, claim: c.claim, context: contextBefore(text, c.start) }])} />
          ) : clmRunning ? (
            <SmallWorking label="Checking the claims..." />
          ) : clmError ? (
            <ErrorCard title="The claim check did not finish" message={String(clmError)} onRetry={() => void startClaims(text, true)} />
          ) : null}
        </>
      ) : null}

      {citData || clmData ? (
        <p className="text-[12px] leading-5 text-muted">
          Verdicts come from {isHostedClient() ? "a language model" : "a local language model"} that reads the evidence. &ldquo;No clear answer&rdquo; means that the sources
          neither support nor contradict the claim. Check important claims yourself.
          {[...(citData?.meta.notes ?? []), ...(clmData?.meta.notes ?? [])].map((n) => (
            <span key={n} className="block">
              {n}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function collectIssues(cit?: CitationsResult, clm?: ClaimsResult): Issue[] {
  const out: Issue[] = [];
  for (const f of cit?.flagged_sentences ?? []) {
    out.push({ start: f.start, end: f.end, text: f.text, kind: f.kind, reason: f.reason, claim: f.text });
  }
  for (const c of clm?.claims ?? []) {
    if (c.cited) continue;
    if (out.some((o) => c.start < o.end && o.start < c.end)) continue;
    out.push({
      start: c.start,
      end: c.end,
      text: c.sentence || c.claim,
      kind: "needs_citation",
      reason: "This sentence states a fact but cites no source.",
      claim: c.claim,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

function SmallWorking({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line px-4 py-3 text-[14px] text-muted">
      <Spinner className="size-4" /> {label}
    </div>
  );
}

/* ------------------------------------------------------------ issues */

function IssueList({ ctx, items, onFindSources }: { ctx: ResultTabContext; items: Issue[]; onFindSources: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const n = items.length;
  const allMissing = items.every((i) => i.kind === "missing_in_bibliography" || i.kind === "needs_citation");
  const head = allMissing
    ? n === 1
      ? "There is 1 claim missing a citation"
      : `There are ${n} claims missing citations`
    : n === 1
      ? "There is 1 claim with a citation problem"
      : `There are ${n} claims with citation problems`;
  return (
    <div data-testid="claims-missing">
      <p className="flex items-center gap-3 text-[16px] leading-6 text-ink">
        <AlertCircle className="size-6 shrink-0" strokeWidth={1.6} aria-hidden />
        {head}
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
        {items.map((m, i) => {
          const active = ctx.activeMarkId === `f-${i}`;
          const isOpen = open === i || active;
          return (
            <div key={`${m.start}-${i}`} className="border-b border-[#E3E5EC]">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : i);
                  if (active) ctx.setActiveMarkId(null);
                  ctx.focusRange(m.start, m.end);
                }}
                className="flex w-full items-start gap-3 py-4 text-left focus-ring"
              >
                <HelpCircle className="mt-0.5 size-5 shrink-0 fill-gray-75 text-white" aria-hidden />
                <span className={cn("flex-1 text-[15px] leading-6 text-ink", !isOpen && "line-clamp-2")}>{m.text}</span>
                <ChevronDown className={cn("mt-1 size-5 shrink-0 text-ink transition-transform", isOpen && "rotate-180")} aria-hidden />
              </button>
              {isOpen ? (
                <div className="flex gap-2 pb-4 pl-4">
                  <Info className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />
                  <div>
                    <p className="text-[14px] leading-5 text-ink">{FLAG_TITLE[m.kind] || "Citation problem"}</p>
                    <p className="mt-0.5 text-[12px] leading-4 text-muted">{m.reason}</p>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- bibliography */

function refIcon(r: RefResult) {
  if (r.retracted) return <AlertTriangle className="size-5 shrink-0 text-red-500" aria-label="Retracted" />;
  if (r.status === "verified") return <CheckCircle2 className="size-5 shrink-0 text-human-500" aria-label="Verified" />;
  if (r.status === "partial") return <AlertTriangle className="size-5 shrink-0 text-mixed-500" aria-label="Partly matches" />;
  if (r.status === "could_not_check") return <HelpCircle className="size-5 shrink-0 text-gray-300" aria-label="Could not check" />;
  return <XCircle className="size-5 shrink-0 text-red-500" aria-label="Not verified" />;
}

function bestMatchCsl(b: BestMatch): CslJson {
  const names = (b.author_names as string[] | undefined) ?? [];
  const author = names.length
    ? names.slice(0, 20).map((n) => {
        const parts = n.trim().split(/\s+/);
        return parts.length > 1 ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(" ") } : { literal: n };
      })
    : (b.authors ?? []).map((f) => ({ family: f }));
  const csl: CslJson = {
    id: "match",
    type: b.type === "book" ? "book" : b.arxiv && !b.doi ? "article" : "article-journal",
    title: b.title,
    author,
  };
  if (b.year) csl.issued = { "date-parts": [[b.year]] };
  if (b.doi) csl.DOI = b.doi;
  if (b.url) csl.URL = b.url;
  if (b.container) csl["container-title"] = b.container;
  if (b.publisher) csl.publisher = b.publisher;
  if (b.arxiv && !b.container) csl["container-title"] = "arXiv";
  if (b.arxiv) csl.number = b.arxiv;
  return csl;
}

function Bibliography({ ctx, d }: { ctx: ResultTabContext; d: CitationsResult }) {
  const [open, setOpen] = useState<number | null>(null);
  const total = d.summary.total ?? d.references.length;
  const verified = d.summary.verified ?? 0;
  if (!d.bibliography.found || !d.references.length)
    return (
      <section className="rounded-xl border border-line p-5" data-testid="bibliography">
        <p className="text-[16px] font-semibold text-ink">Bibliography scan</p>
        <p className="mt-1 text-[14px] leading-6 text-muted">
          No reference list found. Add a list under a heading such as &ldquo;References&rdquo; or &ldquo;Works Cited&rdquo; to check
          each entry.
        </p>
      </section>
    );
  return (
    <section data-testid="bibliography">
      <div className="flex items-center gap-5">
        <RingGauge value={total ? verified / total : 0} color={BLUE} size={72} stroke={7} track="#EEF1F8">
          <span className="text-[15px] font-semibold text-ink">
            {verified}/{total}
          </span>
        </RingGauge>
        <div>
          <p className="text-[16px] font-semibold leading-6 text-ink">Bibliography scan</p>
          <p className="text-[14px] leading-6 text-muted">
            {verified} of {total} citations verified
            {d.summary.could_not_check ? ` · ${d.summary.could_not_check} could not be checked` : ""}
            {d.summary.retracted ? ` · ${d.summary.retracted} retracted` : ""}
          </p>
        </div>
      </div>
      <div className="mt-4 border-t border-line">
        {d.references.map((r, i) => {
          const st = REF_STATUS[r.status] || REF_STATUS.could_not_check;
          const isOpen = open === i;
          return (
            <div key={i} className="border-b border-line" data-ref-status={r.status}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : i);
                  ctx.focusRange(r.start, r.end);
                }}
                className="flex w-full items-start gap-3 py-3.5 text-left focus-ring"
              >
                <span className="mt-0.5">{refIcon(r)}</span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[14px] leading-6 text-ink", !isOpen && "line-clamp-2")}>{r.raw}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <span className={cn("rounded-full px-2 py-0.5 text-[12px]", st.tone)}>{st.label}</span>
                    {r.retracted ? <span className="rounded-full bg-red-500 px-2 py-0.5 text-[12px] text-white">Retracted</span> : null}
                    {r.cited_in_text === false ? (
                      <span className="rounded-full bg-gray-50 px-2 py-0.5 text-[12px] text-muted">Not cited in the text</span>
                    ) : null}
                  </span>
                </span>
                <ChevronDown className={cn("mt-1 size-5 shrink-0 text-ink transition-transform", isOpen && "rotate-180")} aria-hidden />
              </button>
              {isOpen ? <RefDetail r={r} /> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RefDetail({ r }: { r: RefResult }) {
  const grades = Object.entries(r.field_matches || {}).filter(([, g]) => g && g !== "not_checked");
  const b = r.best_match;
  return (
    <div className="mb-4 ml-8 space-y-3 rounded-lg bg-sand p-3 text-[13px] leading-5 text-ink">
      {r.note ? <p>{r.note}</p> : null}
      {grades.length ? (
        <div className="flex flex-wrap gap-1.5">
          {grades.map(([k, g]) => {
            const gr = GRADE[g as string] || GRADE.not_checked;
            return (
              <span key={k} className={cn("rounded px-1.5 py-0.5 text-[12px]", gr.tone)}>
                {FIELD_LABEL[k] || k} {gr.label}
              </span>
            );
          })}
        </div>
      ) : null}
      {b && b.title ? (
        <div>
          <p className="text-[12px] text-muted">Closest record{b.source ? ` (${b.source})` : ""}</p>
          {b.url || b.doi ? (
            <a
              href={b.url || `https://doi.org/${b.doi}`}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-0.5 inline-flex items-start gap-1 font-medium underline underline-offset-2 hover:opacity-80"
            >
              {b.title}
              <ExternalLink className="mt-1 size-3 shrink-0" aria-hidden />
            </a>
          ) : (
            <p className="mt-0.5 font-medium">{b.title}</p>
          )}
          <p className="text-[12px] text-muted">
            {[((b.author_names as string[]) || b.authors || []).slice(0, 4).join(", "), b.container, b.year].filter(Boolean).join(" · ")}
          </p>
          {r.status !== "not_found" ? (
            <div className="mt-2">
              <CopyCitation csl={bestMatchCsl(b)} />
            </div>
          ) : null}
        </div>
      ) : null}
      {r.checks?.length ? (
        <p className="text-[12px] text-muted">
          Looked up: {Array.from(new Set(r.checks.map((c) => c.source))).join(", ")}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------- claims */

function ClaimList({ ctx, d, onFind }: { ctx: ResultTabContext; d: ClaimsResult; onFind: (c: ClaimResult) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const checked = d.claims.filter((c) => c.checked !== false);
  const supported = checked.filter((c) => c.verdict === "Support").length;
  if (!d.claims.length)
    return (
      <section className="rounded-xl border border-line p-5" data-testid="claims">
        <p className="text-[16px] font-semibold text-ink">Claim check</p>
        <p className="mt-1 text-[14px] leading-6 text-muted">No factual claim found to check. Opinions and personal stories are not checked.</p>
      </section>
    );
  return (
    <section data-testid="claims">
      <div className="flex items-center gap-5">
        <RingGauge value={checked.length ? supported / checked.length : 0} color={BLUE} size={72} stroke={7} track="#EEF1F8">
          <span className="text-[15px] font-semibold text-ink">
            {supported}/{checked.length}
          </span>
        </RingGauge>
        <div>
          <p className="text-[16px] font-semibold leading-6 text-ink">Claim check</p>
          <p className="text-[14px] leading-6 text-muted">
            {supported} of {checked.length} claims have support
            {d.summary.Conflict ? ` · ${d.summary.Conflict} in conflict` : ""}
          </p>
        </div>
      </div>
      <div className="mt-4 border-t border-line">
        {d.claims.map((c, i) => {
          const v = VERDICT[c.verdict] || VERDICT["No clear answer"];
          const active = ctx.activeMarkId === `c-${i}`;
          const isOpen = open === i || active;
          return (
            <div key={i} className="border-b border-line" data-verdict={c.verdict}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : i);
                  if (active) ctx.setActiveMarkId(null);
                  ctx.focusRange(c.start, c.end);
                }}
                className="flex w-full items-start gap-3 py-3.5 text-left focus-ring"
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[15px] leading-6 text-ink", !isOpen && "line-clamp-2")}>{c.claim}</span>
                  <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-[12px]", v.tone)}>{v.label}</span>
                </span>
                <ChevronDown className={cn("mt-1 size-5 shrink-0 text-ink transition-transform", isOpen && "rotate-180")} aria-hidden />
              </button>
              {isOpen ? (
                <div className="mb-4 space-y-3 rounded-lg bg-sand p-3 text-[13px] leading-5 text-ink">
                  {c.explanation ? <p>{c.explanation}</p> : null}
                  {c.evidence.length ? (
                    <ol className="space-y-2">
                      {c.evidence.slice(0, 5).map((e, j) => (
                        <EvidenceItem key={j} e={e} n={j + 1} />
                      ))}
                    </ol>
                  ) : (
                    <p className="text-muted">No evidence found in the research indexes or the encyclopedia.</p>
                  )}
                  <button
                    type="button"
                    onClick={() => onFind(c)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-100 bg-white px-2.5 text-[13px] text-ink hover:bg-gray-50 focus-ring"
                  >
                    <Search className="size-3.5" aria-hidden /> Find sources for this claim
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EvidenceItem({ e, n }: { e: Evidence; n: number }) {
  const st = e.stance ? STANCE[e.stance] : undefined;
  return (
    <li className="rounded-md bg-white p-2.5">
      <div className="flex items-start gap-2">
        <span className="text-[12px] text-muted">[{n}]</span>
        <div className="min-w-0 flex-1">
          {e.url ? (
            <a href={e.url} target="_blank" rel="noreferrer noopener" className="font-medium underline underline-offset-2 hover:opacity-80">
              {e.title || hostOf(e.url)}
            </a>
          ) : (
            <span className="font-medium">{e.title || e.source}</span>
          )}
          <p className="text-[12px] text-muted">
            {e.source}
            {st && e.stance !== "unrelated" ? (
              <span className={cn("ml-2 rounded-full px-1.5 py-px text-[11px]", st.tone)}>{st.label}</span>
            ) : null}
          </p>
          {e.snippet ? <p className="mt-1 line-clamp-3 text-[12px] leading-[18px] text-ink">{e.snippet}</p> : null}
        </div>
      </div>
    </li>
  );
}

/* -------------------------------------------------------- source finder */

function SourceFinder({ ctx, claims }: { ctx: ResultTabContext; claims: RequestedClaim[] }) {
  return (
    <section className="rounded-xl bg-[#F3F6FE] p-4" data-testid="source-finder">
      <p className="text-[16px] font-semibold leading-6 text-ink">Relevant sources</p>
      <p className="text-[13px] leading-5 text-muted">
        Sources from OpenAlex, Crossref, arXiv and the encyclopedia for {claims.length === 1 ? "1 claim" : `${claims.length} claims`}.
      </p>
      <div className="mt-3 space-y-4">
        {claims.map((c) => (
          <ClaimSources key={c.claim} ctx={ctx} c={c} />
        ))}
      </div>
    </section>
  );
}

function ClaimSources({ ctx, c }: { ctx: ResultTabContext; c: RequestedClaim }) {
  const job = useJob<SourcesResult>(sourcesKey(c.claim));
  const secs = useElapsed(job.startedAt, job.status === "running");
  useEffect(() => {
    if (job.status === "idle") void startSources(c.claim, false, c.context);
  }, [job.status, c.claim, c.context]);
  const list = job.data?.suggestions ?? [];
  return (
    <div className="rounded-lg bg-white p-3">
      <button
        type="button"
        onClick={() => ctx.focusRange(c.start, c.end)}
        className="line-clamp-2 text-left text-[14px] leading-5 text-ink hover:underline"
      >
        &ldquo;{c.text}&rdquo;
      </button>
      <div className="mt-3 space-y-3">
        {job.status === "running" || job.status === "idle" ? (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <Spinner className="size-3.5" /> Searching research indexes and the encyclopedia... {secs ? `${secs} s` : ""}
          </p>
        ) : job.status === "error" ? (
          <ErrorCard title="The source search did not finish" message={job.error} onRetry={() => void startSources(c.claim, true, c.context)} />
        ) : list.length ? (
          list.map((s, i) => <SuggestionCard key={`${s.title}-${i}`} s={s} />)
        ) : (
          <p className="text-[13px] text-muted">No relevant source found for this claim.</p>
        )}
        {job.data?.meta.notes?.map((n) => (
          <p key={n} className="text-[12px] text-muted">
            {n}
          </p>
        ))}
      </div>
    </div>
  );
}

function SuggestionCard({ s }: { s: Suggestion }) {
  const st = STANCE[s.stance] || STANCE.related;
  const href = s.url || (s.doi ? `https://doi.org/${s.doi}` : undefined);
  return (
    <div className="rounded-lg border border-line p-3" data-stance={s.stance}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[12px] text-blue-600">Relevance: {Math.round(s.relevance)}%</span>
        <span className={cn("rounded-full px-2 py-0.5 text-[12px]", st.tone)}>{st.label}</span>
      </div>
      <p className="mt-2 text-[14px] font-semibold leading-5 text-ink">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer noopener" className="hover:underline">
            {s.title}
          </a>
        ) : (
          s.title
        )}
      </p>
      <p className="mt-0.5 text-[12px] leading-4 text-muted">
        {[s.authors.slice(0, 3).join(", ") + (s.authors.length > 3 ? " et al." : ""), s.venue, s.year].filter(Boolean).join(" · ")}
      </p>
      {s.why ? (
        <p className="mt-2 rounded-md bg-sand px-2.5 py-2 text-[13px] leading-5 text-ink">
          <span className="font-medium">Why: </span>
          {s.why}
        </p>
      ) : null}
      {s.snippet ? <p className="mt-2 line-clamp-3 text-[12px] leading-[18px] text-muted">{s.snippet}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <CopyCitation csl={s.csl} />
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] text-muted hover:text-ink focus-ring"
          >
            Open <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ) : null}
      </div>
    </div>
  );
}
