"use client";

import { useEffect } from "react";
import { PlagiarismDocIcon, FeedbackPenIcon } from "@/components/scan/icons";
import type { ResultTab, ResultTabContext } from "@/components/scan/types";
import { RingGauge } from "@/components/ui/ring-gauge";
import { percent } from "@/lib/dashboard/scans";
import type { FeedbackResult } from "@/lib/dashboard/types";
import type { PlagiarismResponse } from "@/lib/scan/source-check";

function StoredPlagiarism({ ctx, data }: { ctx: ResultTabContext; data: PlagiarismResponse }) {
  const { setMarks } = ctx;
  useEffect(() => {
    setMarks(
      data.passages.map((p, i) => ({ start: p.start, end: p.end, color: "#FDF7F6", underline: "#E06E5C", id: `p-${i}`, label: "Matched an online source" })),
    );
  }, [data, setMarks]);
  const pct = percent(data.similarity);
  return (
    <div className="flex flex-col gap-5 p-6" data-testid="stored-plagiarism">
      <div className="flex items-center gap-4">
        <RingGauge value={pct / 100} color="#E06E5C" size={88}>
          <span className="text-[18px] font-semibold text-ink">{pct}%</span>
        </RingGauge>
        <div>
          <p className="text-[18px] font-semibold leading-7 text-ink">{pct}% was found online</p>
          <p className="text-[14px] leading-5 text-muted">{data.matched_words} words matched in {data.sources.length} {data.sources.length === 1 ? "source" : "sources"}</p>
        </div>
      </div>
      {data.sources.map((s) => (
        <div key={s.id} className="rounded-xl border border-line bg-white p-4">
          <a href={s.url} target="_blank" rel="noreferrer" className="text-[14px] font-semibold leading-5 text-blue-500 hover:underline">
            {s.title || s.url}
          </a>
          <p className="truncate text-[12px] leading-4 text-muted">{s.url}</p>
          {s.excerpt && <p className="mt-2 text-[13px] leading-5 text-ink">{s.excerpt}</p>}
          {typeof s.matched_words === "number" && <p className="mt-1 text-[12px] text-muted">{s.matched_words} words matched</p>}
        </div>
      ))}
      {!data.sources.length && <p className="text-[14px] text-muted">No matching online sources were found for this text.</p>}
    </div>
  );
}

function StoredFeedback({ ctx, data }: { ctx: ResultTabContext; data: FeedbackResult }) {
  const { setMarks } = ctx;
  useEffect(() => setMarks([]), [setMarks]);
  return (
    <div className="flex flex-col gap-4 p-6" data-testid="stored-feedback">
      <div className="flex items-center gap-4">
        <RingGauge value={data.score / 100} color="#1954E9" size={88}>
          <span className="text-[18px] font-semibold text-ink">{Math.round(data.score)}</span>
        </RingGauge>
        <p className="text-[14px] leading-6 text-ink">{data.summary}</p>
      </div>
      {data.criteria?.map((c) => (
        <div key={c.name} className="rounded-xl border border-line bg-white p-4">
          <div className="flex justify-between text-[14px] font-semibold text-ink">
            <span>{c.name}</span>
            <span>{Math.round(c.score)}</span>
          </div>
          <p className="mt-1 text-[13px] leading-5 text-muted">{c.comment}</p>
        </div>
      ))}
    </div>
  );
}

export function plagiarismTab(data: PlagiarismResponse): ResultTab {
  return { key: "plagiarism", label: "Plagiarism", icon: <PlagiarismDocIcon />, render: (ctx) => <StoredPlagiarism ctx={ctx} data={data} /> };
}

export function feedbackTab(data: FeedbackResult): ResultTab {
  return { key: "feedback", label: "Feedback", icon: <FeedbackPenIcon />, render: (ctx) => <StoredFeedback ctx={ctx} data={data} /> };
}
