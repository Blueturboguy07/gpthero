"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Lock, Sparkle, Upload, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { extract, errorMessage } from "@/lib/scan/engine";
import { handoff } from "@/lib/writing-studio/draft";
import { DetectorRingIcon, SourceSpiralIcon } from "@/components/scan/icons";
import type { StudioExample } from "./examples";
import { isHostedClient } from "@/lib/publik/client";

const MIN_CHARS = 250;
/** Engine limit per text (writing-studio and detector). */
const MAX_CHARS = 60_000;
const ACCEPT = ".txt,.md,.markdown,.pdf,.docx";

/**
 * Landing card for the writing tools. Three pill tabs: the two detectors link to their pages, the
 * active "Improve writing" tab takes text and opens the editor with it.
 */
export function ImproveCard({
  examples,
  to = "/grammar-check/editor",
  from = "landing-proofread",
  actionLabel = "Improve",
  toolLabel = "Improve writing",
  toolIcon,
  extra,
  className,
}: {
  examples: StudioExample[];
  to?: string;
  from?: string;
  actionLabel?: string;
  /** label of the active (middle) tab */
  toolLabel?: string;
  toolIcon?: React.ReactNode;
  /** extra hand-off fields, for example { template: "cover-letter" } */
  extra?: Record<string, string>;
  className?: string;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const chars = text.length;

  const go = () => {
    const t = text.trim();
    if (t.length < MIN_CHARS) {
      setError(`Enter at least ${MIN_CHARS} characters. You have ${t.length}.`);
      return;
    }
    setBusy(true);
    handoff(t, from, { ...(extra ?? {}), ...(title ? { title } : {}) });
    router.push(to);
  };

  const handleFile = async (f: File) => {
    setError(null);
    setFile(f.name);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const r = await extract(f, ac.signal);
      setText(r.text);
      setTitle(f.name.replace(/\.[a-z0-9]+$/i, ""));
    } catch (e) {
      if (!ac.signal.aborted) setError(errorMessage(e));
    } finally {
      setFile(null);
    }
  };

  return (
    <div className={cn("flex w-full flex-col", className)}>
      <div className="w-full rounded-2xl bg-white shadow-depth4">
        <div role="tablist" aria-label="Tool" className="flex flex-wrap gap-2 rounded-t-2xl border-b border-line bg-sand px-3 py-3 sm:gap-4">
          <Link
            href="/"
            role="tab"
            aria-selected={false}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 text-[14px] text-green-600 transition-colors hover:bg-green-75 focus-ring"
          >
            <DetectorRingIcon />
            AI Detector
          </Link>
          <span
            role="tab"
            aria-selected
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#FBF1D0] px-3 text-[14px] text-ink shadow-depth2"
          >
            {toolIcon ?? <Sparkle className="size-4 text-[#E3B341]" strokeWidth={1.75} aria-hidden />}
            {toolLabel}
          </span>
          <Link
            href="/hallucination-detector"
            role="tab"
            aria-selected={false}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 text-[14px] text-blue-600 transition-colors hover:bg-blue-50 focus-ring max-sm:hidden"
          >
            <SourceSpiralIcon />
            Hallucination Detector
          </Link>
        </div>

        <div className="relative pt-4 sm:pt-6">
          <label htmlFor="improve-text" className="sr-only">
            Text to improve
          </label>
          <textarea
            id="improve-text"
            value={text}
            readOnly={busy}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            spellCheck={false}
            className="block h-[150px] w-full resize-none bg-transparent px-6 pt-2 text-[14px] leading-7 text-ink outline-none sm:h-[239px] sm:px-8"
          />
          {!text && !file ? (
            <div className="pointer-events-none absolute left-6 right-6 top-6 flex flex-wrap items-center gap-1.5 sm:left-8 sm:right-8 sm:top-8">
              <span className="text-[14px] leading-7 text-placeholder">Paste your text or</span>
              <button
                type="button"
                className="pointer-events-auto inline-flex h-[26px] items-center gap-1 rounded-full bg-gray-75/50 px-3 text-label-xs text-ink transition-colors hover:bg-[#d1d5db] focus-ring"
                onClick={() => inputRef.current?.click()}
              >
                <Upload className="size-3.5" strokeWidth={1.75} aria-hidden />
                Upload files
              </button>
            </div>
          ) : null}
          {file ? (
            <div className="absolute left-6 top-6 flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-[13px] text-ink ring-1 ring-inset ring-gray-75 sm:left-8">
              <Spinner className="size-3.5 text-muted" />
              <span className="max-w-[260px] truncate">{file}</span>
              <button
                type="button"
                aria-label="Cancel upload"
                className="text-muted hover:text-ink"
                onClick={() => {
                  abortRef.current?.abort();
                  setFile(null);
                }}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 px-6 pb-3 pt-2 sm:px-8">
          <span className="mr-0.5 text-[14px] leading-5 text-muted">Examples:</span>
          {examples.map((ex) => (
            <button
              key={ex.key}
              type="button"
              disabled={busy}
              onClick={() => {
                setText(ex.text);
                setTitle(ex.title);
                setError(null);
              }}
              className="inline-flex h-7 items-center rounded-md bg-[#FBF1D0] px-2 text-[14px] text-ink transition-colors hover:bg-[#F6E4A8] focus-ring disabled:opacity-50"
              data-example={ex.key}
            >
              {ex.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-line px-6 py-4 sm:min-h-[77px] sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-3">
            <span className={cn("text-body-sm tabular-nums", chars > MAX_CHARS ? "font-semibold text-red-500" : "text-muted")} aria-live="polite">
              {chars.toLocaleString("en-US")} characters (limit {MAX_CHARS.toLocaleString("en-US")})
            </span>
          </div>
          <div className="flex flex-1 items-center gap-3 max-sm:flex-row-reverse max-sm:justify-end">
            {error ? (
              <p role="alert" className="flex-1 text-body-sm font-semibold text-red-500">
                {error}
              </p>
            ) : (
              <span className="flex-1" />
            )}
            <Button variant="dark" size="lg" onClick={go} loading={busy} arrow={!busy} className="min-w-[103px] px-5 text-[15px]" data-testid="improve-button">
              {actionLabel}
            </Button>
          </div>
        </div>
      </div>
      <p className="mx-auto mt-2 inline-flex items-center gap-1 text-label-sm font-normal text-muted">
        <Lock className="size-3" strokeWidth={2} aria-hidden />
        {isHostedClient() ? "Your text goes through the publik API" : "Your text stays on this computer"}
      </p>
    </div>
  );
}
