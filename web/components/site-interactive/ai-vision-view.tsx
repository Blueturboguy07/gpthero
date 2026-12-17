"use client";

import { useState } from "react";
import Link from "next/link";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Cloud, Globe, ExternalLink, MessageSquare, ScanSearch, Mic, BookOpen } from "lucide-react";
import { cn } from "@/lib/cn";
import { SOURCE_NAME, type Agg, type Loaded, type SourceKey, type TopPost } from "@/lib/site-interactive/ai-vision";

/** Days of data before the per-day chart shows (one or two points read as a trend that is not there). */
const MIN_CHART_DAYS = 3;

const pct = (a: Agg | null | undefined, d = 1) => (a && a.rate != null ? (a.rate * 100).toFixed(d) + "%" : "n/a");
const COLORS: Record<SourceKey, string> = { bluesky: "#1954e9", hackernews: "#e5703a" };
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

function SourceIcon({ s, className }: { s: SourceKey | "all"; className?: string }) {
  const I = s === "bluesky" ? Cloud : s === "hackernews" ? MessageSquare : Globe;
  return <I className={cn("size-4", className)} />;
}

function PostCard({ p, compact }: { p: TopPost; compact?: boolean }) {
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn("group flex flex-col rounded-xl border border-gray-100 bg-white p-4 hover:border-gray-200", compact ? "min-h-[190px]" : "")}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <SourceIcon s={p.source} /> {SOURCE_NAME[p.source]} · {p.day}
        </span>
        <span className="rounded-full bg-ai-100 px-2 py-0.5 font-medium text-ai-700">{Math.round(p.p_ai * 100)}% AI</span>
      </div>
      <p className={cn("mt-3 text-[14px] leading-6 text-ink", compact && "line-clamp-5")}>{p.excerpt}</p>
      <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs text-muted group-hover:text-ink">
        Open original <ExternalLink className="size-3" />
      </span>
    </a>
  );
}

export function AiVisionView({ data }: { data: Loaded }) {
  const { summary: s, mode } = data;
  const [source, setSource] = useState<SourceKey | "all">("all");
  const [win, setWin] = useState<"week" | "month" | "all">("week");
  const [more, setMore] = useState(6);

  const headline = source === "all" ? s.total : s.sources[source];
  const posts = s.top[win].filter((p) => source === "all" || p.source === source);
  const keys = Object.keys(SOURCE_NAME) as SourceKey[];

  return (
    <div className="bg-white">
      {/* hero: the sub-brand header (components/site/header.tsx) is 100px tall, the site main pads 56px */}
      <section className="container-page pt-[90px] text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-gray-100 bg-white px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-muted">
          <span className={cn("size-1.5 rounded-full", mode === "live" && s.running ? "bg-green-400" : "bg-gray-300")} />
          {mode === "live" ? (s.running ? "Live data feed" : "Stored data, sampler off") : "Offline snapshot"}
        </span>
        <h1 className="mx-auto mt-6 max-w-[760px] text-[40px] font-bold leading-[1.1] tracking-tight text-ink md:text-[60px] md:leading-[66px]">
          So far, <span className="underline decoration-ai-500 decoration-4 underline-offset-4" data-testid="headline-rate">{pct(headline)}</span>{" "}
          of {source === "all" ? "sampled posts are" : `sampled ${SOURCE_NAME[source]} posts are`} AI.
        </h1>
        <p className="mx-auto mt-5 max-w-[600px] text-[18px] leading-6 text-muted">
          GPTHero scores a small stream of new public posts with its open detector. The numbers come from a small sample of{" "}
          {s.total.scanned.toLocaleString("en-US")} posts, not a census.
          {mode === "snapshot" ? " You see the saved snapshot, because the live sampler is not running." : ""}
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          {(["all", ...keys] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSource(k)}
              className={cn(
                "inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] transition-colors focus-ring",
                source === k ? "bg-ink text-white" : "bg-white/70 text-muted ring-1 ring-gray-100 hover:bg-white",
              )}
            >
              <SourceIcon s={k} />
              {k === "all" ? "All sources" : SOURCE_NAME[k]}
              <span className="text-xs opacity-70">{pct(k === "all" ? s.total : s.sources[k])}</span>
            </button>
          ))}
        </div>
        <h2 className="mt-12 text-left text-[18px] font-semibold text-ink">Top AI-detected posts</h2>
        {posts.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-gray-200 p-8 text-left text-sm text-muted">No high-confidence AI posts in this view yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
            {posts.slice(0, 4).map((p) => <PostCard key={p.url} p={p} compact />)}
          </div>
        )}
      </section>

      {/* numbers */}
      <section className="container-page mt-20 py-12">
        <h2 className="text-center text-[30px] font-bold leading-9 text-ink">What the sample shows</h2>
        <p className="mx-auto mt-3 max-w-[560px] text-center text-muted">Counts come from the sampler running on this GPTHero install. Nothing is estimated for other sites.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            ["Texts scanned", s.total.scanned.toLocaleString(), "text-ink"],
            ["AI detected", s.total.ai.toLocaleString(), "text-ai-700"],
            ["AI rate", pct(s.total), "text-blue-500"],
          ].map(([l, v, c]) => (
            <div key={l} className="rounded-xl border border-gray-100 bg-white p-6 text-center">
              <div className={cn("text-[32px] font-semibold tabular-nums", c)}>{v}</div>
              <div className="mt-1 text-xs uppercase tracking-wider text-muted">{l}</div>
            </div>
          ))}
        </div>
        <div className="mt-6 rounded-xl border border-gray-100 bg-white p-6">
          <div className="mb-2 text-sm font-medium text-ink">Share of scanned posts flagged as AI, per day</div>
          {s.series.length < MIN_CHART_DAYS ? (
            <p className="flex h-[120px] items-center justify-center rounded-lg border border-dashed border-gray-200 px-6 text-center text-sm text-muted" data-testid="ai-chart-wait">
              The chart appears when the sampler has {MIN_CHART_DAYS} days of data. It has {s.series.length} {s.series.length === 1 ? "day" : "days"} so far.
            </p>
          ) : (
          <div className="h-[280px]" data-testid="ai-chart">
            <ResponsiveContainer width="100%" height="100%" minWidth={240} minHeight={200}>
              <LineChart data={s.series} margin={{ left: -10, right: 10, top: 8 }}>
                <CartesianGrid stroke="#e9e9e9" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`} domain={[0, (m: number) => Math.max(0.2, Math.ceil(m * 10) / 10)]} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => (v == null ? "n/a" : `${(Number(v) * 100).toFixed(1)}%`)} />
                <Legend />
                {keys.map((k) => (
                  <Line key={k} type="monotone" dataKey={k} name={SOURCE_NAME[k]} stroke={COLORS[k]} strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          )}
          <p className="mt-3 text-xs text-muted">
            Time frames: last 7 days {pct(s.windows.week)} ({s.windows.week.scanned} scanned) · last 30 days {pct(s.windows.month)} ({s.windows.month.scanned}) · all time {pct(s.windows.all)} ({s.windows.all.scanned}).
            Small samples move a lot. The detector also has a false alarm rate, so read these as rough, not exact.
          </p>
        </div>
      </section>

      {/* actions */}
      <section className="container-page py-12 text-center">
        <h2 className="text-[30px] font-bold leading-9 text-ink">See for yourself</h2>
        <p className="mx-auto mt-3 max-w-[520px] text-muted">Try the same detector on your own text, on speech, or read how it works.</p>
        <div className="mt-8 grid gap-4 text-left md:grid-cols-3">
          {[
            [ScanSearch, "Scan your text", "Paste text or upload a file and see sentence scores.", "/", "Open the detector"],
            [Mic, "Check speech", "Transcribe a tab or microphone and score it live.", "/live-detection", "Open Live Detection"],
            [BookOpen, "Learn the method", "Drag the threshold on real detector scores.", "/how-it-works", "How it works"],
          ].map(([I, t, d, href, cta]) => {
            const Icon = I as typeof Mic;
            return (
              <Link key={href as string} href={href as string} className="rounded-xl border border-gray-100 bg-white p-6 hover:border-gray-200">
                <Icon className="size-6 text-green-500" />
                <h3 className="mt-3 font-semibold text-ink">{t as string}</h3>
                <p className="mt-1 text-sm text-muted">{d as string}</p>
                <span className="mt-4 inline-block text-sm text-blue-500">{cta as string} →</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* feed */}
      <section className="container-page py-12">
        <h2 className="text-center text-[30px] font-bold leading-9 text-ink">AI-flagged posts from the sample</h2>
        <p className="mx-auto mt-3 max-w-[560px] text-center text-muted">Only posts with at least 90% AI probability are kept. They show as excerpts, without author names.</p>
        <div className="mt-8 grid gap-6 lg:grid-cols-[220px_1fr]">
          <div className="space-y-1">
            {(["all", ...keys] as const).map((k) => (
              <button
                key={k}
                onClick={() => { setSource(k); setMore(6); }}
                className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm", source === k ? "bg-white font-medium text-ink ring-1 ring-gray-100" : "text-muted hover:bg-white/60")}
              >
                <SourceIcon s={k} />
                {k === "all" ? "All sources" : SOURCE_NAME[k]}
                <span className="ml-auto tabular-nums text-xs">{(k === "all" ? s.total : s.sources[k]).scanned}</span>
              </button>
            ))}
          </div>
          <div>
            <div className="mb-4 flex gap-1 text-sm">
              {([["week", "Last week"], ["month", "Last month"], ["all", "All time"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => { setWin(k); setMore(6); }} className={cn("rounded-md px-3 py-1.5", win === k ? "bg-ink text-white" : "text-muted hover:bg-white")}>{l}</button>
              ))}
            </div>
            {posts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 p-8 text-sm text-muted">Nothing flagged in this view.</p>
            ) : (
              <div className="space-y-3" data-testid="feed">
                {posts.slice(0, more).map((p) => <PostCard key={p.url} p={p} />)}
              </div>
            )}
            {posts.length > more && (
              <button onClick={() => setMore((m) => m + 6)} className="mx-auto mt-6 block rounded-full bg-white px-6 py-2 text-sm ring-1 ring-gray-100 hover:bg-gray-50">Load more</button>
            )}
          </div>
        </div>
      </section>

      {/* sources */}
      <section className="container-page py-12 text-center">
        <h2 className="text-[30px] font-bold leading-9 text-ink">Sources</h2>
        <div className="mx-auto mt-8 grid max-w-[450px] gap-3 sm:grid-cols-2">
          {[
            ["Bluesky", "Live (Jetstream, no key)", true],
            ["Hacker News", "Live (public API)", true],
          ].map(([n, st, on]) => (
            <div key={n as string} className="rounded-xl border border-gray-100 bg-white p-4 text-left">
              <div className="font-medium text-ink">{n as string}</div>
              <div className={cn("mt-1 text-xs", on ? "text-green-500" : "text-muted")}>{st as string}</div>
            </div>
          ))}
        </div>
        <p className="mx-auto mt-10 max-w-[620px] text-xs leading-5 text-muted">
          Method: English posts of at least 250 characters and 40 words (Bluesky posts are limited to 300 characters). The sampler scores about 4 posts per minute per source and keeps daily totals.
          {" "}Snapshot generated {s.generated.slice(0, 10)}. The sampler is off by default. Start the engine with LITMUS_AI_VISION=1 to turn it on.
        </p>
      </section>
    </div>
  );
}
