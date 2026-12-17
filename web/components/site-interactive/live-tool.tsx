"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import { ArrowRight, Mic, MonitorUp, FileAudio, Square, LineChart as LineIcon, Loader2 } from "lucide-react";
import { GPTHeroMark } from "@/components/site/wordmark";
import { RingGauge } from "@/components/ui/ring-gauge";
import { cn } from "@/lib/cn";
import { LiveSession, MIN_CHARS, SCAN_EVERY, initialState, type LiveState, type LiveSource } from "@/lib/site-interactive/live-session";
import type { DocClass } from "@/lib/scan/types";
import { isHostedClient } from "@/lib/publik/client";

const COLORS: Record<DocClass, string> = { human: "#38966d", mixed: "#685dae", ai: "#e5b92f" };
const LABEL: Record<DocClass, string> = { human: "human", mixed: "mixed", ai: "AI" };

function mmss(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

export function LiveTool() {
  const [sess] = useState(() => new LiveSession());
  const [s, setS] = useState<LiveState>(initialState);
  const [title, setTitle] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const un = sess.subscribe(setS);
    return () => {
      un();
      void sess.stop();
    };
  }, [sess]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [s.entries.length]);

  const begin = (src: LiveSource, f?: File) => {
    if (!sess) return;
    const name = title.trim() || `Live session ${new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
    void sess.start(src, f, name);
  };

  // which transcript lines are mostly inside AI-labelled sentences
  const hot = useMemo(() => {
    const r = s.result;
    if (!r?.sentences) return new Set<number>();
    const out = new Set<number>();
    let pos = 0;
    const ranges = s.entries.map((e) => {
      const len = Array.from(e.text).length;
      const rg: [number, number] = [pos, pos + len];
      pos += len + 1;
      return rg;
    });
    ranges.forEach(([a, b], i) => {
      let ai = 0;
      for (const se of r.sentences!) {
        if (se.label !== "ai") continue;
        ai += Math.max(0, Math.min(b, se.end) - Math.max(a, se.start));
      }
      if (ai / Math.max(1, b - a) > 0.5) out.add(i);
    });
    return out;
  }, [s.result, s.entries]);

  const live = s.phase === "live";
  const busy = s.phase === "loading" || s.phase === "stopping";
  const doc = s.result?.document;
  const cls = doc?.class;
  const p = doc?.class_probabilities;

  return (
    <div id="live-tool" className="scroll-mt-20 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_8px_30px_rgba(0,0,0,.08)]">
      <div className="flex items-center gap-3 border-b border-gray-75 px-5 py-3">
        <GPTHeroMark className="size-6" />
        <input
          aria-label="Session title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={live || busy}
          placeholder="Name this session (optional)"
          className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-ink outline-none placeholder:text-gray-300"
        />
        <span className="text-xs text-muted">{s.phase === "done" ? "Done. The session stays in this tab." : (isHostedClient() ? "Audio stays in this browser" : "Audio stays on this computer")}</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-h-[460px] flex-col border-gray-75 lg:border-r">
          <div ref={scroller} className="max-h-[460px] flex-1 overflow-y-auto px-6 py-4" data-testid="transcript">
            {s.phase === "idle" || s.phase === "error" ? (
              <Picker onPick={begin} fileRef={fileRef} error={s.error} />
            ) : s.phase === "loading" ? (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-3 text-sm text-muted">
                <Loader2 className="size-6 animate-spin" />
                {s.modelReady ? "Starting audio..." : `Loading the speech model (${Math.round(s.modelProgress * 100)}%). It downloads once from Hugging Face and your browser keeps it.`}
              </div>
            ) : s.entries.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted">{live ? "Listening... the first words appear after about 8 seconds of speech." : "No speech was found."}</p>
            ) : (
              s.entries.map((e, i) => (
                <div key={i} className="flex gap-4 py-2.5 text-[15px] leading-[26px] text-ink">
                  <span className="w-10 shrink-0 pt-px text-[13px] tabular-nums text-gray-300">{mmss(e.t)}</span>
                  <span className={cn(hot.has(i) && "rounded bg-ai-100 box-decoration-clone px-0.5")}>{e.text}</span>
                </div>
              ))
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-gray-75 bg-gray-50 px-4 py-2.5">
            <span className="inline-flex h-8 items-center gap-2 rounded-lg bg-gray-75 px-3 text-xs text-ink">
              <span className={cn("size-2 rounded-full", live ? "animate-pulse bg-red-500" : "bg-gray-300")} />
              {live ? "Live" : s.phase === "stopping" ? "Finishing" : s.phase === "done" ? "Ended" : "Ready"}
              <span className="tabular-nums">{mmss(s.elapsed)}</span>
            </span>
            <div className="flex h-6 items-end gap-px" aria-hidden>
              {s.level.map((v, i) => (
                <span key={i} className="w-[3px] rounded-sm bg-gray-300" style={{ height: `${Math.max(12, v * 100)}%` }} />
              ))}
            </div>
            <span className="ml-auto text-xs tabular-nums text-muted" data-testid="chars">
              {Math.min(s.sinceScan, SCAN_EVERY)}/{SCAN_EVERY} characters{s.pending > 0 ? " (transcribing)" : ""}
            </span>
            <button
              onClick={() => void sess.scan()}
              disabled={!(live || s.phase === "done") || s.scanning}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-gray-600 disabled:bg-gray-100 disabled:text-muted"
            >
              {s.scanning ? <Loader2 className="size-3.5 animate-spin" /> : null} Scan Now <ArrowRight className="size-3.5" />
            </button>
            {s.phase === "done" || s.phase === "error" ? (
              <button onClick={() => sess.reset()} className="inline-flex h-9 items-center rounded-full bg-white px-4 text-[13px] font-medium text-ink ring-1 ring-gray-100 hover:bg-gray-50">
                New session
              </button>
            ) : (
              <button
                onClick={() => (s.source === "file" ? (sess.abortFile(), void sess.stop()) : void sess.stop())}
                disabled={!live}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-[#c8321e] px-4 text-[13px] font-medium text-white hover:bg-[#a82917] disabled:bg-gray-100 disabled:text-muted"
              >
                <Square className="size-3 fill-current" /> Stop
              </button>
            )}
          </div>
          {s.notice && <p className="border-t border-gray-75 bg-ai-50 px-4 py-2 text-xs text-ai-700" role="status">{s.notice}</p>}
        </div>
        <aside className="bg-sand/50 p-6">
          <div className="flex items-center gap-4">
            <RingGauge value={doc ? Math.max(p!.ai, p!.mixed, p!.human) : 0} color={cls ? COLORS[cls] : "#bcbcbc"} size={80} stroke={5}>
              <span className="text-[13px] text-ink">{cls ? LABEL[cls] : "..."}</span>
            </RingGauge>
            <div className="text-[13px] leading-5 text-ink" data-testid="verdict">
              {doc ? (
                <>
                  GPTHero is <b>{doc.confidence === "high" ? "highly confident" : doc.confidence === "moderate" ? "fairly confident" : "unsure"}</b> this text is{" "}
                  {cls === "mixed" ? "partly AI" : cls === "ai" ? "AI generated" : "human"}.
                </>
              ) : (
                <span className="text-muted">No result yet. A scan runs every {SCAN_EVERY} new characters, or when you press Scan Now.</span>
              )}
            </div>
          </div>
          <p className="mt-5 text-xs text-muted">Chance this entire transcript is...</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(["ai", "mixed", "human"] as DocClass[]).map((k) => (
              <span key={k} className="rounded-full px-3 py-1 text-xs ring-1 ring-inset" style={{ color: k === cls ? "#111" : "#727172", boxShadow: `inset 0 0 0 ${k === cls ? 2 : 1}px ${COLORS[k]}` }}>
                {LABEL[k]} {p ? Math.round(p[k] * 100) : 0}%
              </span>
            ))}
          </div>
          <div className="mt-6 border-t border-gray-75 pt-4">
            <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
              <LineIcon className="size-4 text-muted" /> Score Over Time
            </h3>
            <div className="mt-3 h-[170px]" data-testid="chart">
              <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={120}>
                <AreaChart data={s.points} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#dcdcdc" vertical={false} />
                  <XAxis dataKey="t" type="number" domain={[0, (m: number) => Math.max(60, m)]} tickFormatter={mmss} tick={{ fontSize: 10, fill: "#727172" }} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 10, fill: "#727172" }} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v) => [`${v}%`, "AI probability"]} labelFormatter={(l) => mmss(Number(l))} />
                  <ReferenceLine y={50} stroke="#e5b92f" strokeOpacity={0.3} />
                  <Area type="linear" dataKey="ai" stroke="#3b3a3b" strokeWidth={1.5} fill="#e5b92f" fillOpacity={0.18} dot={{ r: 3, fill: "#e5b92f", stroke: "#3b3a3b" }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[11px] text-muted" data-testid="points">{s.points.length} check{s.points.length === 1 ? "" : "s"} so far. A check needs {MIN_CHARS}+ characters.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Picker({ onPick, fileRef, error }: { onPick: (s: LiveSource, f?: File) => void; fileRef: React.RefObject<HTMLInputElement | null>; error: string | null }) {
  const opt = "flex w-full items-center gap-3 rounded-xl border border-gray-100 bg-white px-4 py-3 text-left text-sm text-ink hover:bg-gray-50 focus-ring";
  return (
    <div className="mx-auto max-w-[340px] py-8">
      <div className="rounded-xl border border-gray-100 p-3 shadow-sm">
        <button className={opt} onClick={() => onPick("tab")}>
          <MonitorUp className="size-4" /> Share a tab
        </button>
        <button className={cn(opt, "mt-2")} onClick={() => onPick("mic")}>
          <Mic className="size-4" /> Use microphone
        </button>
        <button className={cn(opt, "mt-2")} onClick={() => fileRef.current?.click()}>
          <FileAudio className="size-4" /> Check an audio file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.wav,.mp3,.m4a"
          data-testid="audio-file"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPick("file", f);
            e.target.value = "";
          }}
        />
        <p className="mt-3 px-1 text-xs leading-5 text-muted">
          The speech model (about 40 MB) downloads once from Hugging Face, and its runtime from the jsDelivr CDN. {isHostedClient() ? "Your audio stays in this browser: the browser turns speech into text, and only the transcript goes to GPTHero's detector through publik." : "Your audio stays on this computer: the browser turns speech into text, and only the transcript goes to your local GPTHero engine."}
        </p>
      </div>
      {error && <p className="mt-3 text-sm text-red-500" role="alert">{error}</p>}
    </div>
  );
}
