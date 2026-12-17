"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ExternalLink, HelpCircle, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { ComingSoon } from "@/components/ui/coming-soon";
import { RingGauge } from "@/components/ui/ring-gauge";
import { Spinner } from "@/components/ui/spinner";
import { engineFetch, errorMessage, loadedFeatures } from "@/lib/scan/engine";
import {
  SOURCE_CHECK_KEY,
  runPlagiarism,
  runSourceCheck,
  type Claim,
  type CitationReference,
  type PlagiarismResponse,
  type SourceCheckResult,
} from "@/lib/scan/source-check";
import type { ResultTabContext } from "./types";
import { isHostedClient } from "@/lib/publik/client";

/** Hand-off key: other pages may read the text that the user scanned. */
export const HANDOFF_KEY = "litmus:handoff";
export function handoffText(text: string, from: string) {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ text, from, at: Date.now() }));
  } catch {
    /* ignore */
  }
}

function useFeature(key: string) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    loadedFeatures().then((s) => alive && setOk(s.has(key)));
    return () => {
      alive = false;
    };
  }, [key]);
  return ok;
}

function Checking() {
  return (
    <div className="flex items-center gap-2 px-6 py-10 text-[14px] text-muted">
      <Spinner /> Checking which engine features are installed...
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Plagiarism                                                          */
/* ------------------------------------------------------------------ */

export function PlagiarismTab({ ctx }: { ctx: ResultTabContext }) {
  const ok = useFeature(SOURCE_CHECK_KEY);
  const [state, setState] = useState<{ status: "idle" | "running" | "done" | "error"; data?: PlagiarismResponse; error?: string }>({
    status: "idle",
  });
  const { setMarks } = ctx;

  useEffect(() => {
    if (state.data) {
      setMarks(
        state.data.passages.map((p, i) => ({
          start: p.start,
          end: p.end,
          color: "#FDF7F6",
          underline: "#E06E5C",
          id: `p-${i}`,
          label: "Matched an online source",
        })),
      );
    } else setMarks([]);
  }, [state.data, setMarks]);

  if (ok === null) return <Checking />;
  if (!ok)
    return (
      <div className="p-6">
        <ComingSoon title="Plagiarism check is not installed yet">
          The plagiarism engine (package source-check) adds web source search and passage matching. This tab uses it as soon as the
          engine loads it.
        </ComingSoon>
      </div>
    );

  const run = async () => {
    setState({ status: "running" });
    try {
      const data = await runPlagiarism(ctx.text);
      setState(data ? { status: "done", data } : { status: "error", error: "The plagiarism engine is not available." });
    } catch (e) {
      setState({ status: "error", error: errorMessage(e) });
    }
  };

  if (state.status === "idle" || state.status === "error")
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <h2 className="text-[18px] font-semibold leading-7 text-ink">Plagiarism check</h2>
        <p className="text-[14px] leading-6 text-muted">
          Search the web for passages of this text and show the matching sources. {isHostedClient() ? "The search runs on GPTHero's server" : "The search runs from this computer"} and takes about a minute.
        </p>
        {state.error ? <p className="text-body-sm font-semibold text-red-500">{state.error}</p> : null}
        <Button variant="dark" size="lg" arrow onClick={run}>
          Check for plagiarism
        </Button>
      </div>
    );
  if (state.status === "running")
    return (
      <div className="flex items-center gap-2 p-6 text-[14px] text-muted">
        <Spinner /> Searching sources and aligning passages...
      </div>
    );

  const d = state.data!;
  const sim = Math.round((d.similarity ?? 0) * (d.similarity <= 1 ? 100 : 1));
  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="flex items-center gap-4">
        <RingGauge value={sim / 100} color="#E06E5C">
          <span className="text-[14px] font-medium text-red-400">{sim}%</span>
        </RingGauge>
        <div>
          <p className="text-[18px] leading-7 text-ink">
            <span className="font-semibold">{sim}%</span> of this text was found online
          </p>
          <p className="text-[14px] text-muted">{d.matched_words.toLocaleString("en-US")} words matched</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {d.sources.length === 0 ? <p className="text-[14px] text-muted">No matching sources found.</p> : null}
        {d.sources.map((s) => (
          <div key={s.id} className="rounded-xl border border-line bg-white p-4">
            <a href={s.url} target="_blank" rel="noreferrer" className="flex items-start gap-1 text-[14px] font-semibold leading-5 text-ink hover:underline">
              {s.title || s.url}
              <ExternalLink className="mt-0.5 size-3.5 shrink-0" />
            </a>
            <p className="mt-0.5 truncate text-[12px] text-muted">{s.publisher ? `${s.publisher} · ` : ""}{s.url}</p>
            {s.excerpt ? <p className="mt-2 text-[13px] leading-5 text-ink underline decoration-red-400 decoration-1 underline-offset-2">{s.excerpt}</p> : null}
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[12px] text-muted">{s.matched_words ?? 0} words matched</span>
              <button
                type="button"
                className="text-[12px] text-blue-500 underline"
                onClick={() => {
                  const p = d.passages.find((x) => x.source_id === s.id);
                  if (p) ctx.focusRange(p.start, p.end);
                }}
              >
                Show in text
              </button>
            </div>
          </div>
        ))}
      </div>
      {d.missing_citations && d.missing_citations.length ? (
        <div className="rounded-xl bg-blue-50 p-4">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
            <AlertTriangle className="size-4 text-orange-500" /> {d.missing_citations.length} sentences may need a citation
          </p>
          <Button variant="blue" size="sm" className="mt-3" onClick={() => ctx.setTab("hallucination")}>
            Get relevant sources
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hallucination (citations + claims)                                  */
/* ------------------------------------------------------------------ */

const STATUS_OK = new Set(["verified", "ok", "found", "match", "exists"]);
const STATUS_UNKNOWN = new Set(["could_not_check", "unknown", "error", "unchecked"]);

function refIcon(r: CitationReference) {
  if (r.retracted) return <XCircle className="size-5 shrink-0 text-red-500" aria-label="retracted" />;
  if (STATUS_OK.has(r.status)) return <CheckCircle2 className="size-5 shrink-0 text-human-500" aria-label="verified" />;
  if (STATUS_UNKNOWN.has(r.status)) return <HelpCircle className="size-5 shrink-0 text-muted" aria-label="could not check" />;
  if (r.status === "partial") return <AlertTriangle className="size-5 shrink-0 text-orange-500" aria-label="partial match" />;
  return <XCircle className="size-5 shrink-0 text-red-500" aria-label="not found" />;
}

const VERDICT_STYLE: Record<string, string> = {
  support: "bg-human-75 text-human-700",
  conflict: "bg-red-100 text-red-500",
};

export function HallucinationTab({ ctx }: { ctx: ResultTabContext }) {
  const ok = useFeature(SOURCE_CHECK_KEY);
  const [data, setData] = useState<SourceCheckResult | null>(ctx.sourceCheck?.available ? ctx.sourceCheck : null);
  const [running, setRunning] = useState(false);
  const [openClaim, setOpenClaim] = useState<number | null>(null);
  const [openRef, setOpenRef] = useState<number | null>(null);
  const { setMarks } = ctx;

  useEffect(() => {
    const marks = [
      ...(data?.claims?.claims || []).map((c, i) => ({
        start: c.start,
        end: c.end,
        color: "#E6ECFD",
        underline: "#5984EF",
        id: `c-${i}`,
        label: `Claim: ${c.verdict}`,
      })),
      ...(data?.citations?.flagged_sentences || []).map((f, i) => ({
        start: f.start,
        end: f.end,
        color: "#FEE8AD",
        id: `f-${i}`,
        label: f.reason || "Needs a citation",
      })),
    ];
    setMarks(marks);
  }, [data, setMarks]);

  if (ok === null && !data) return <Checking />;
  if (!ok && !data)
    return (
      <div className="p-6">
        <ComingSoon title="Hallucination check is not installed yet">
          The source-check engine verifies references against open scholarly indexes and checks claims against retrieved sources. This
          tab uses it as soon as the engine loads it.
        </ComingSoon>
      </div>
    );

  const run = async () => {
    setRunning(true);
    try {
      setData(await runSourceCheck(ctx.text));
    } finally {
      setRunning(false);
    }
  };

  if (!data)
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <h2 className="text-[18px] font-semibold leading-7 text-ink">Hallucination check</h2>
        <p className="text-[14px] leading-6 text-muted">
          Check every reference in the text against open scholarly indexes, and test the factual claims against sources.
        </p>
        <Button variant="dark" size="lg" arrow loading={running} onClick={run}>
          {running ? "Checking" : "Check sources and claims"}
        </Button>
      </div>
    );

  const refs = data.citations?.references || [];
  const verified = refs.filter((r) => STATUS_OK.has(r.status) && !r.retracted).length;
  const flagged = data.citations?.flagged_sentences || [];
  const claims = data.claims?.claims || [];

  return (
    <div className="flex flex-col gap-5 p-6">
      {data.errors.length ? (
        <div className="rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-5 text-red-500">{data.errors.join(" ")}</div>
      ) : null}
      {flagged.length ? (
        <p className="flex items-center gap-2 text-[16px] leading-6 text-ink">
          <AlertTriangle className="size-5 text-orange-500" /> There {flagged.length === 1 ? "is 1 claim" : `are ${flagged.length} claims`} missing citations
        </p>
      ) : null}

      <section>
        <div className="flex items-center gap-4">
          <RingGauge value={refs.length ? verified / refs.length : 0} color="#38966D" size={72}>
            <span className="text-[13px] font-semibold text-ink">
              {verified}/{refs.length}
            </span>
          </RingGauge>
          <div>
            <h3 className="text-[16px] font-semibold text-ink">Bibliography scan</h3>
            <p className="text-[14px] text-muted">
              {verified} of {refs.length} citations verified
            </p>
          </div>
        </div>
        <ul className="mt-3 flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
          {refs.length === 0 ? <li className="px-4 py-3 text-[14px] text-muted">No references found in the text.</li> : null}
          {refs.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                aria-expanded={openRef === i}
                onClick={() => setOpenRef(openRef === i ? null : i)}
                className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-gray-50"
              >
                {refIcon(r)}
                <span className="line-clamp-2 flex-1 text-[13px] leading-5 text-ink">{r.raw}</span>
                <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted transition-transform", openRef === i && "rotate-180")} />
              </button>
              {openRef === i ? (
                <div className="space-y-2 px-4 pb-4 pl-12 text-[12px] leading-5 text-muted">
                  <p>
                    Status: <span className="font-semibold text-ink">{r.retracted ? "retracted" : r.status.replace(/_/g, " ")}</span>
                  </p>
                  {r.field_matches ? (
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(r.field_matches).map(([k, v]) => (
                        <span key={k} className="rounded-full bg-gray-75 px-2 text-ink">
                          {k}: {v}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {r.best_match?.title ? (
                    <p>
                      Closest record:{" "}
                      {r.best_match.url ? (
                        <a href={String(r.best_match.url)} target="_blank" rel="noreferrer" className="text-blue-500 underline">
                          {r.best_match.title}
                        </a>
                      ) : (
                        r.best_match.title
                      )}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="text-[16px] font-semibold text-ink">Claim accuracy</h3>
        <p className="text-[12px] text-muted">Support, Conflict or No clear answer, based on the sources that were found. Not a true or false verdict.</p>
        <ul className="mt-3 flex flex-col gap-2">
          {claims.length === 0 ? <li className="text-[14px] text-muted">No checkable claims found.</li> : null}
          {claims.map((c, i) => (
            <ClaimRow key={i} c={c} open={openClaim === i} onToggle={() => setOpenClaim(openClaim === i ? null : i)} onFocus={() => ctx.focusRange(c.start, c.end)} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function ClaimRow({ c, open, onToggle, onFocus }: { c: Claim; open: boolean; onToggle: () => void; onFocus: () => void }) {
  const [sources, setSources] = useState<{ status: "idle" | "running" | "done" | "error"; items?: unknown[]; error?: string }>({ status: "idle" });
  const v = (c.verdict || "").toLowerCase();
  const find = async () => {
    setSources({ status: "running" });
    try {
      const r = await engineFetch<{ suggestions?: unknown[] } | unknown[]>(`${SOURCE_CHECK_KEY}/sources`, { method: "POST", json: { claim: c.claim } });
      setSources({ status: "done", items: Array.isArray(r) ? r : r.suggestions || [] });
    } catch (e) {
      setSources({ status: "error", error: errorMessage(e) });
    }
  };
  return (
    <li className="rounded-lg bg-sand">
      <button type="button" aria-expanded={open} onClick={() => { onToggle(); onFocus(); }} className="flex w-full items-start gap-3 px-3 py-3 text-left">
        <span className="flex-1 text-[15px] leading-6 text-ink">{c.claim}</span>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium", VERDICT_STYLE[v] || "bg-gray-75 text-ink")}>{c.verdict}</span>
        <ChevronDown className={cn("mt-1 size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-2 px-3 pb-3 text-[12px] leading-5 text-muted">
          {(c.evidence || []).map((e, k) => (
            <div key={k} className="rounded-md bg-white p-2">
              {e.url ? (
                <a href={e.url} target="_blank" rel="noreferrer" className="font-semibold text-ink hover:underline">
                  {e.title || e.url}
                </a>
              ) : (
                <span className="font-semibold text-ink">{e.title || e.source}</span>
              )}
              {e.snippet ? <p className="mt-0.5">{e.snippet}</p> : null}
            </div>
          ))}
          {!(c.evidence || []).length ? (
            <p className="flex items-center gap-1">
              <Info className="size-3.5" /> No evidence was attached to this claim.
            </p>
          ) : null}
          {sources.status === "idle" ? (
            <Button variant="blue" size="xs" onClick={find}>
              Get relevant sources
            </Button>
          ) : sources.status === "running" ? (
            <span className="flex items-center gap-1">
              <Spinner className="size-3" /> Searching...
            </span>
          ) : sources.status === "error" ? (
            <span className="text-red-500">{sources.error}</span>
          ) : (
            <ul className="space-y-1">
              {(sources.items || []).map((s, k) => {
                const o = s as { title?: string; url?: string; snippet?: string };
                return (
                  <li key={k}>
                    <a href={o.url} target="_blank" rel="noreferrer" className="text-blue-500 underline">
                      {o.title || o.url}
                    </a>
                    {o.snippet ? <span className="block">{o.snippet}</span> : null}
                  </li>
                );
              })}
              {!(sources.items || []).length ? <li>No sources found.</li> : null}
            </ul>
          )}
        </div>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Feedback                                                            */
/* ------------------------------------------------------------------ */

export function FeedbackTab({ ctx }: { ctx: ResultTabContext }) {
  const ok = useFeature("writing-studio");
  const { setMarks } = ctx;
  useEffect(() => setMarks([]), [setMarks]);
  if (ok === null) return <Checking />;
  if (!ok)
    return (
      <div className="p-6">
        <ComingSoon title="Expert feedback is not installed yet">
          Rubric-based reviews come from the writing-studio package and {isHostedClient() ? "a language model" : "a local language model"}. This tab opens them as soon as the
          engine loads that package.
        </ComingSoon>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <h2 className="text-[18px] font-semibold leading-7 text-ink">Expert feedback</h2>
      <p className="text-[14px] leading-6 text-muted">
        Choose a reviewer template and get scores per criterion, comments anchored to sentences and concrete next steps.
      </p>
      <Link
        href="/expert-feedback"
        onClick={() => handoffText(ctx.currentText, "scan")}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-button text-gray-50 hover:bg-gray-600"
      >
        Review this text
      </Link>
    </div>
  );
}
