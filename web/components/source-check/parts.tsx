"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Download } from "lucide-react";
import { cn } from "@/lib/cn";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { loadedFeatures } from "@/lib/scan/engine";
import { downloadText } from "@/lib/source-check/report";

/** null while the engine answers, then true or false. */
export function useSourceCheckFeature(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    loadedFeatures()
      .then((s) => alive && setOk(s.has("source-check")))
      .catch(() => alive && setOk(false));
    return () => {
      alive = false;
    };
  }, []);
  return ok;
}

/** Seconds since `since` (updates every second while `active`). */
export function useElapsed(since: number | undefined, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return since ? Math.max(0, Math.round((now - since) / 1000)) : 0;
}

const pill =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[14px] text-ink transition-colors hover:bg-gray-50 focus-ring";

/** Title row: title on the left, Copy report and Export on the right. */
export function TabHeader({ title, report, fileName }: { title: string; report?: () => string; fileName?: string }) {
  const { toast } = useToast();
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h2 className="text-[18px] font-semibold leading-7 text-ink">{title}</h2>
      {report ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={pill}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(report());
                toast({ kind: "success", message: "Report copied." });
              } catch {
                toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
              }
            }}
          >
            <Copy className="size-4" strokeWidth={1.5} /> <span className="max-sm:sr-only">Copy</span>
          </button>
          <button
            type="button"
            className={pill}
            onClick={() => downloadText(fileName || `gpthero-report-${new Date().toISOString().slice(0, 10)}.txt`, report())}
          >
            <Download className="size-4" strokeWidth={1.5} /> <span className="max-sm:sr-only">Export</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Progress block while a check runs. */
export function Working({ title, lines, since }: { title: string; lines: string[]; since?: number }) {
  const secs = useElapsed(since, true);
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex items-center gap-4">
        <div className="relative flex size-[88px] shrink-0 items-center justify-center rounded-full border-[6px] border-gray-75">
          <Spinner className="size-6 text-blue-500" />
        </div>
        <div>
          <p className="text-[16px] font-medium leading-6 text-ink">{title}</p>
          <p className="mt-1 text-[13px] tabular-nums text-muted">{since ? `${secs} s` : ""}</p>
        </div>
      </div>
      <ul className="space-y-1.5 text-[13px] leading-5 text-muted">
        {lines.map((l) => (
          <li key={l} className="flex gap-2">
            <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-gray-200" />
            {l}
          </li>
        ))}
      </ul>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[92px] rounded-xl bg-gray-50 animate-pulse-soft" />
      ))}
    </div>
  );
}

export function ErrorCard({ title, message, onRetry }: { title: string; message?: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl bg-red-50 p-5">
      <p className="text-[14px] font-semibold text-red-500">{title}</p>
      {message ? <p className="mt-1 text-[14px] leading-6 text-ink">{message}</p> : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex h-8 items-center rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-gray-600 focus-ring"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function NotInstalled({ what }: { what: string }) {
  return (
    <div className="rounded-xl bg-blue-50 p-5 text-[14px] leading-6 text-ink">
      <p className="font-semibold">The {what} needs the source-check engine</p>
      <p className="mt-1 text-muted">
        Start the GPTHero engine (engine/run.sh). The engine loads the source-check package and this tab uses it at once.
      </p>
    </div>
  );
}

/** Scrolls an element into view when `on` becomes true. */
export function useScrollIntoView<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [on]);
  return ref;
}

/** Excerpt with bold ranges. */
export function MarkedExcerpt({ text: raw, marks: rawMarks, className }: { text: string; marks: [number, number][]; className?: string }) {
  // The engine may already put an ellipsis at the ends; the view adds its own.
  const lead = raw.match(/^\s*(\.\.\.|\u2026)\s*/)?.[0].length ?? 0;
  const tail = raw.match(/\s*(\.\.\.|\u2026)\s*$/)?.[0].length ?? 0;
  const text = raw.slice(lead, raw.length - tail);
  const marks = rawMarks
    .map(([s, e]) => [Math.max(0, s - lead), Math.min(text.length, e - lead)] as [number, number])
    .filter(([s, e]) => e > s);
  const parts: ReactNode[] = [];
  let pos = 0;
  const sorted = [...marks].sort((a, b) => a[0] - b[0]);
  sorted.forEach(([s, e], i) => {
    if (s > pos) parts.push(<span key={`t${i}`}>{text.slice(pos, s)}</span>);
    parts.push(
      <strong key={`m${i}`} className="font-semibold text-ink">
        {text.slice(Math.max(s, pos), e)}
      </strong>,
    );
    pos = Math.max(pos, e);
  });
  if (pos < text.length) parts.push(<span key="end">{text.slice(pos)}</span>);
  return (
    <p className={cn("line-clamp-5 text-[14px] leading-6 text-muted", className)}>
      ... {parts} ...
    </p>
  );
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
