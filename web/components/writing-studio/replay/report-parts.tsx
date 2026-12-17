"use client";

import { useState } from "react";
import { ChevronDown, Clipboard, Clock, FileText, Info, Keyboard, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Tooltip } from "@/components/ui/tooltip";
import { detect, errorMessage } from "@/lib/scan/engine";
import type { DetectResult } from "@/lib/scan/types";
import { clock, type PasteInfo, type ReplayAnalysis, type TypingScore } from "@/lib/writing-studio/analysis";

/** Half-ring gauge from "unnatural" to "natural" with the heuristic typing score. */
export function TypingGauge({ typing, size = 132 }: { typing: TypingScore; size?: number }) {
  const s = typing.score;
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const arc = (from: number, to: number) => {
    const a0 = Math.PI * (1 - from);
    const a1 = Math.PI * (1 - to);
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy - r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy - r * Math.sin(a1);
    return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
  };
  const color = s == null ? "#C9C9C9" : s >= 70 ? "#38966D" : s >= 45 ? "#E5B92F" : "#C99A12";
  const needle = s == null ? null : (() => {
    const a = Math.PI * (1 - s / 100);
    return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
  })();
  return (
    <div className="flex flex-col items-center" style={{ width: size }}>
      <svg width={size} height={size / 2 + 14} viewBox={`0 0 ${size} ${size / 2 + 14}`} role="img" aria-label={s == null ? "Not enough typing" : `${s}% natural typing`}>
        <path d={arc(0, 1)} stroke="#EEE" strokeWidth={10} fill="none" strokeLinecap="round" />
        {s != null ? <path d={arc(0, Math.max(0.02, s / 100))} stroke={color} strokeWidth={10} fill="none" strokeLinecap="round" /> : null}
        {needle ? <circle cx={needle.x} cy={needle.y} r={6} fill="#fff" stroke={color} strokeWidth={3} /> : null}
        <text x={cx} y={cy - 8} textAnchor="middle" className="fill-ink" style={{ fontSize: 22, fontWeight: 600 }}>
          {s == null ? "–" : `${s}%`}
        </text>
      </svg>
      <div className="-mt-1 flex w-full justify-between px-1 text-[11px] text-muted">
        <span>unnatural</span>
        <span>natural</span>
      </div>
    </div>
  );
}

/** Typing analysis block: gauge, label, detail and the factors behind the score. */
export function TypingAnalysis({ a, compact }: { a: ReplayAnalysis; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const t = a.typing;
  return (
    <div data-typing-score={t.score ?? "none"}>
      <div className="flex items-center gap-4">
        <TypingGauge typing={t} size={compact ? 112 : 132} />
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold leading-6 text-ink">
            <span className={cn("underline decoration-2 underline-offset-4", t.score == null ? "decoration-gray-300" : t.score >= 70 ? "decoration-human-500" : "decoration-ai-500")}>
              {t.label}
            </span>
          </p>
          <p className="mt-1 text-[13px] leading-5 text-muted">{t.detail}</p>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-[12px] text-muted">
        <Tooltip
          width={300}
          content="A heuristic, not a trained model: it weighs typed share, key rhythm, speed, pauses and revisions with fixed weights. It cannot prove how a text was written."
        >
          <span className="inline-flex items-center gap-1">
            <Info className="size-3.5" /> Heuristic score
          </span>
        </Tooltip>
        {t.factors.length ? (
          <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-0.5 hover:text-ink" aria-expanded={open}>
            {open ? "Hide" : "Show"} the signals <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        ) : null}
      </div>
      {open ? (
        <ul className="mt-3 flex flex-col gap-2" data-typing-factors>
          {t.factors.map((f) => (
            <li key={f.key} className="rounded-lg bg-sand px-3 py-2">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-ink">{f.label}</span>
                <span className="tabular-nums text-muted">
                  {Math.round(f.value * 100)}% · weight {Math.round(f.weight * 100)}%
                </span>
              </div>
              <div className="mt-1 h-1 rounded-full bg-gray-75">
                <div className="h-1 rounded-full bg-human-500" style={{ width: `${f.value * 100}%` }} />
              </div>
              <p className="mt-1 text-[12px] leading-4 text-muted">{f.detail}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Four analytics tiles: edits, pastes, minutes, words. */
export function StatTiles({ a }: { a: ReplayAnalysis }) {
  const t = a.totals;
  const tiles = [
    { v: t.edits.toLocaleString("en-US"), l: "Edits", icon: Keyboard },
    { v: t.pastes.toLocaleString("en-US"), l: t.largePastes ? `Pastes · ${t.largePastes} large` : "Pastes", icon: Clipboard },
    { v: t.activeMinutes < 1 ? "<1" : Math.round(t.activeMinutes).toLocaleString("en-US"), l: "Active minutes", icon: Clock },
    { v: t.words.toLocaleString("en-US"), l: t.startWords ? `Words · ${t.startWords} at start` : "Words", icon: FileText },
  ];
  return (
    <div className="grid grid-cols-2 gap-2" data-stat-tiles>
      {tiles.map((x) => (
        <div key={x.l} className="relative overflow-hidden rounded-lg bg-gray-50 px-3 py-2.5">
          <p className="text-[22px] font-medium leading-7 text-ink tabular-nums">{x.v}</p>
          <p className="text-[12px] text-muted">{x.l}</p>
          <x.icon className="absolute bottom-2 right-2 size-7 text-gray-200" strokeWidth={1.25} aria-hidden />
        </div>
      ))}
    </div>
  );
}

/** A large paste: when, how much, the text, and an on-demand AI check of the pasted text. */
export function PasteCard({ p, onJump, startedAt }: { p: PasteInfo; onJump?: (p: PasteInfo) => void; startedAt: number }) {
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState<{ status: "running" | "done" | "error"; result?: DetectResult; error?: string } | null>(null);
  const canScan = p.text.trim().length >= 250 && p.words >= 40;
  const when = new Date(startedAt + p.t);
  return (
    <li className="rounded-xl border border-line bg-white p-3" data-paste-card={p.event}>
      <div className="flex items-center gap-2">
        <Clipboard className="size-4 text-ink" strokeWidth={1.75} />
        <span className="text-[14px] font-medium text-ink">{p.words >= 25 ? "Large paste" : "Paste"}</span>
        <span className="text-[12px] text-muted">
          at {clock(p.t)} · session {p.session + 1}
        </span>
        <span className="flex-1" />
        {onJump ? (
          <button type="button" onClick={() => onJump(p)} className="text-[12px] text-blue-500 hover:underline">
            Play from here
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="mt-2 w-full rounded-lg bg-gray-50 px-3 py-2 text-left text-[13px] leading-5 text-muted"
        aria-expanded={open}
        title={when.toLocaleString()}
      >
        <span className={cn("block", !open && "line-clamp-2")}>{p.text.trim()}</span>
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
        <span>{p.words.toLocaleString("en-US")} words</span>
        <span>{p.chars.toLocaleString("en-US")} characters</span>
        <span>{p.kept >= 0.99 ? "all kept" : p.kept <= 0 ? "deleted later" : `${Math.round(p.kept * 100)}% kept`}</span>
        <span className="flex-1" />
        {scan?.status === "done" && scan.result ? (
          <span className={cn("rounded-full px-2 py-0.5 font-medium", scan.result.document.class === "human" ? "bg-human-50 text-human-700" : scan.result.document.class === "ai" ? "bg-ai-75 text-ink" : "bg-mixed-75 text-ink")}>
            {scan.result.document.class === "human" ? "Human" : scan.result.document.class === "ai" ? "AI" : "Mixed"} · AI probability{" "}
            {Math.round(scan.result.document.ai_probability * 100)}%
          </span>
        ) : scan?.status === "running" ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" /> Checking
          </span>
        ) : scan?.status === "error" ? (
          <span className="text-red-500">{scan.error}</span>
        ) : canScan ? (
          <button
            type="button"
            onClick={async () => {
              setScan({ status: "running" });
              try {
                setScan({ status: "done", result: await detect(p.text) });
              } catch (e) {
                setScan({ status: "error", error: errorMessage(e) });
              }
            }}
            className="rounded-full px-2 py-0.5 text-blue-500 ring-1 ring-inset ring-blue-200 hover:bg-blue-50"
            data-testid="paste-ai-check"
          >
            Check for AI
          </button>
        ) : (
          <span>too short for an AI check</span>
        )}
      </div>
    </li>
  );
}
