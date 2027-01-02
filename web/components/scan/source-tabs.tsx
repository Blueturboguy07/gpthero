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
  type PlagiarismResponse,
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
        </div>
      ) : null}
    </div>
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
        onClick={() => handoffText(ctx.rewrite ?? ctx.currentText, "scan")}
        className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-button text-gray-50 hover:bg-gray-600"
      >
        Review this text
      </Link>
    </div>
  );
}
