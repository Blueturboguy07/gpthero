"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Bar, ComposedChart, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { Pause, Play, SkipBack, SkipForward, Timer } from "lucide-react";
import { cn } from "@/lib/cn";
import { clock, eventsBefore, PASTE_KINDS, TextTimeline, type ReplayAnalysis } from "@/lib/writing-studio/analysis";
import type { ReplayRecord } from "@/lib/writing-studio/types";

const SPEEDS = [1, 4, 16, 60] as const;

export interface PlayerHandle {
  /** jump to an event index (the document after that event) and pause */
  seekEvent: (k: number) => void;
}

/**
 * Writing replay player: re-applies the edit log over time. Long gaps are shortened to 2 s.
 * "Watch in 60 s" fits the whole log into one minute; speed presets and the scrub bar move freely.
 * The timeline (recharts) shows typing per moment, pastes as dots and session starts.
 */
export const ReplayPlayer = forwardRef<PlayerHandle, { rec: ReplayRecord; a: ReplayAnalysis; className?: string; finalRanges?: { start: number; end: number }[] }>(
  function ReplayPlayer({ rec, a, className }, ref) {
    const tl = useMemo(() => new TextTimeline(rec.base_text ?? "", rec.events), [rec]);
    const D = Math.max(1, a.duration);
    const [x, setX] = useState(D); // virtual ms; start at the end (final text)
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState<number | "60s">("60s");
    const raf = useRef<number | null>(null);
    const xRef = useRef(D);
    useEffect(() => {
      xRef.current = x;
    }, [x]);
    const last = useRef<number | null>(null);
    const docRef = useRef<HTMLDivElement>(null);
    const markRef = useRef<HTMLSpanElement>(null);

    const rate = speed === "60s" ? D / 60_000 : speed;
    const n = eventsBefore(a.vt, x);
    const text = useMemo(() => tl.at(n), [tl, n]);
    const cur = n > 0 ? rec.events[n - 1] : null;
    const isPaste = !!cur && PASTE_KINDS.has(cur.v);

    const stop = useCallback(() => {
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = null;
      last.current = null;
      setPlaying(false);
    }, []);

    useEffect(() => {
      if (!playing) return;
      const step = (now: number) => {
        const dt = last.current == null ? 0 : now - last.current;
        last.current = now;
        const nv = xRef.current + dt * rate;
        if (nv >= D) {
          xRef.current = D;
          setX(D);
          stop();
          return;
        }
        xRef.current = nv;
        setX(nv);
        raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
      return () => {
        if (raf.current) cancelAnimationFrame(raf.current);
        raf.current = null;
        last.current = null;
      };
    }, [playing, rate, D, stop]);

    useImperativeHandle(ref, () => ({
      seekEvent: (k: number) => {
        stop();
        setX(a.vt[Math.max(0, Math.min(a.vt.length - 1, k))] ?? 0);
        setTimeout(() => markRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
      },
    }));

    // keep the edit in view while playing
    useEffect(() => {
      if (playing) markRef.current?.scrollIntoView({ block: "nearest" });
    }, [n, playing]);

    // the current change: inserted text highlighted, a caret after it
    let before = text,
      ins = "",
      after = "";
    if (cur && n < rec.events.length + 1) {
      const p = Math.min(cur.p, text.length);
      before = text.slice(0, p);
      ins = text.slice(p, p + cur.i.length);
      after = text.slice(p + cur.i.length);
    }

    const scatter = a.pastes.map((p) => ({ x: a.vt[p.event], y: 1.8, words: p.words, chars: p.chars }));
    const maxTyped = Math.max(1, ...a.bins.map((b) => b.typed + b.deleted));
    const bins = a.bins.map((b) => ({ x: b.x, edits: (b.typed + b.deleted) / maxTyped }));
    const realAt = cur ? cur.t : 0;

    return (
      <div className={cn("flex min-h-0 flex-col", className)} data-replay-player>
        <div ref={docRef} className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-white px-6 py-6 shadow-depth1 sm:px-10">
          <div className="mx-auto max-w-[680px] whitespace-pre-wrap break-words text-[15px] leading-7 text-ink" data-replay-text>
            {before}
            {ins ? (
              <span
                ref={markRef}
                className={cn("rounded-sm", isPaste ? "bg-human-100 ring-1 ring-human-300" : "bg-blue-100")}
                title={isPaste ? `Paste · ${cur!.i.length} characters` : "Typed"}
              >
                {ins}
              </span>
            ) : (
              <span ref={markRef} />
            )}
            {n < rec.events.length || playing ? <span className="ml-px inline-block h-5 w-0.5 translate-y-1 animate-blink bg-ink" aria-hidden /> : null}
            {after}
            {!text ? <span className="text-muted">(empty document)</span> : null}
          </div>
        </div>

        <div className="mt-3 rounded-xl bg-white px-3 pb-2 pt-1 shadow-depth0" data-timeline>
          <div className="flex text-[11px] text-muted">
            <div className="flex w-12 shrink-0 flex-col justify-around py-1">
              <span>Pastes</span>
              <span>Edits</span>
            </div>
            <div className="h-[86px] min-w-0 flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={bins}
                  margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
                  onClick={(e) => {
                    const v = (e as unknown as { activeLabel?: number | string })?.activeLabel;
                    if (v != null) {
                      stop();
                      setX(Number(v));
                    }
                  }}
                >
                  <XAxis dataKey="x" type="number" domain={[0, D]} hide />
                  <YAxis domain={[0, 2.2]} hide />
                  <Bar dataKey="edits" fill="#8DA6EE" isAnimationActive={false} barSize={Math.max(2, 600 / Math.max(1, bins.length) - 1)} />
                  <Scatter data={scatter} dataKey="y" fill="#E5B92F" shape="circle" isAnimationActive={false} />
                  {a.sessionMarks.slice(1).map((s) => (
                    <ReferenceLine key={s.session} x={s.x} stroke="#9CA3AF" strokeDasharray="3 3" />
                  ))}
                  <ReferenceLine x={x} stroke="#1954E9" strokeWidth={2} />
                  <Tooltip
                    cursor={{ stroke: "#DCDCDC" }}
                    content={({ label }) => {
                      if (label == null) return null;
                      const k = eventsBefore(a.vt, Number(label));
                      const ev = rec.events[Math.max(0, k - 1)];
                      return (
                        <div className="rounded-md bg-ink px-2 py-1 text-[11px] text-white">
                          {ev ? `${clock(ev.t)} · edit ${k}` : "start"}
                        </div>
                      );
                    }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={D}
            step={Math.max(1, D / 1000)}
            value={x}
            onChange={(e) => {
              stop();
              setX(Number(e.target.value));
            }}
            aria-label="Scrub through the replay"
            className="ml-12 w-[calc(100%-48px)] accent-blue-500"
            data-testid="replay-scrub"
          />
          <div className="flex flex-wrap items-center gap-2 pl-12 text-[12px] text-muted">
            <span className="tabular-nums">
              edit {n.toLocaleString("en-US")} / {rec.events.length.toLocaleString("en-US")} · {clock(realAt)}
            </span>
            <span className="flex-1" />
            <button type="button" aria-label="Back to the start" onClick={() => (stop(), setX(0))} className="rounded p-1.5 text-ink hover:bg-gray-50">
              <SkipBack className="size-4" />
            </button>
            <button
              type="button"
              aria-label={playing ? "Pause" : "Play"}
              onClick={() => {
                if (playing) stop();
                else {
                  if (x >= D) setX(0);
                  setPlaying(true);
                }
              }}
              className="flex size-9 items-center justify-center rounded-full bg-blue-500 text-white hover:bg-blue-600"
              data-testid="replay-play"
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
            </button>
            <button type="button" aria-label="Jump to the end" onClick={() => (stop(), setX(D))} className="rounded p-1.5 text-ink hover:bg-gray-50">
              <SkipForward className="size-4" />
            </button>
            <span className="flex-1" />
            <label className="sr-only" htmlFor="replay-speed">
              Speed
            </label>
            <select
              id="replay-speed"
              value={speed === "60s" ? "60s" : String(speed)}
              onChange={(e) => setSpeed(e.target.value === "60s" ? "60s" : Number(e.target.value))}
              className="h-8 rounded-full border border-line bg-white px-2 text-[12px] text-ink"
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
              <option value="60s">fit to 60 s</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setSpeed("60s");
                setX(0);
                setPlaying(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-transparent bg-white px-3 text-[12px] font-medium text-ink [background:linear-gradient(#fff,#fff)_padding-box,linear-gradient(90deg,#E5B92F,#5984EF)_border-box]"
              data-testid="watch-60"
            >
              <Timer className="size-3.5" /> Watch in 60 s
            </button>
          </div>
        </div>
      </div>
    );
  },
);
