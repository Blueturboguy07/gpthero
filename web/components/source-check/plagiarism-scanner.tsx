"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Upload, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { errorMessage, extract } from "@/lib/scan/engine";
import { sourceCheckAvailable } from "@/lib/scan/source-check";
import { PLAGIARISM_EXAMPLES } from "@/lib/source-check/examples";
import { saveDoc, startPlagiarism } from "@/lib/source-check/store";
import { keepTyped, useTypedDraft } from "@/lib/scan/typed-draft";

const MIN_CHARS = 250;
const MAX_CHARS = 60_000;

/**
 * Plagiarism scanner card (reference: plagiarism checker hero). Examples row on top, text box, counter,
 * Upload in the footer, and the "Check for plagiarism" button under the card.
 */
export function PlagiarismScanner({ className }: { className?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useTypedDraft("plagiarism", text, undefined, (d) => setText(d.text));

  useEffect(() => {
    let alive = true;
    sourceCheckAvailable().then((ok) => alive && setReady(ok));
    return () => {
      alive = false;
    };
  }, []);

  const chars = text.length;

  const onFile = async (f: File) => {
    setFile(f.name);
    setError(null);
    try {
      const r = await extract(f);
      setText(r.text);
      if (r.text.trim().length < MIN_CHARS) setError(`Please enter at least ${MIN_CHARS} characters.`);
    } catch (e) {
      toast({ kind: "error", message: errorMessage(e) });
    } finally {
      setFile(null);
    }
  };

  const check = async () => {
    if (busy) return;
    const t = text.trim();
    if (t.length < MIN_CHARS) {
      setError(`Please enter at least ${MIN_CHARS} characters.`);
      return;
    }
    if (chars > MAX_CHARS) {
      setError(`The limit is ${MAX_CHARS.toLocaleString("en-US")} characters.`);
      return;
    }
    const ok = await sourceCheckAvailable();
    setReady(ok);
    if (!ok) {
      setError("The plagiarism engine is not running. Start the engine with engine/run.sh.");
      return;
    }
    setError(null);
    setBusy(true);
    saveDoc("plagiarism", text);
    void startPlagiarism(text);
    keepTyped("plagiarism", "");
    router.push("/plagiarism-checker/scan");
  };

  return (
    <div className={cn("flex w-full flex-col items-start", className)}>
      <div
        className="w-full overflow-hidden rounded-2xl bg-white shadow-depth4"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) void onFile(f);
        }}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-[18px]">
          <span className="mr-3 w-full text-[12px] leading-4 text-muted sm:w-auto">Examples:</span>
          {PLAGIARISM_EXAMPLES.map((ex) => (
            <button
              key={ex.key}
              type="button"
              data-example={ex.key}
              disabled={busy}
              onClick={() => {
                setText(ex.text);
                setError(null);
                requestAnimationFrame(() => area.current && (area.current.scrollTop = 0));
              }}
              className="inline-flex h-[26px] items-center rounded-full border border-gray-200 px-2.5 text-[12px] leading-4 text-ink transition-colors hover:bg-gray-50 focus-ring disabled:opacity-50"
            >
              {ex.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <label htmlFor="plagiarism-text" className="sr-only">
            Text to check for plagiarism
          </label>
          <textarea
            id="plagiarism-text"
            ref={area}
            value={text}
            readOnly={busy}
            onChange={(e) => setText(e.target.value)}
            placeholder={file ? "" : "Paste your text"}
            spellCheck={false}
            className={cn(
              "block h-[200px] w-full resize-none bg-transparent px-8 pt-5 text-[14px] leading-7 text-ink outline-none placeholder:text-placeholder sm:h-[246px]",
              busy && "opacity-60",
            )}
          />
          {file ? (
            <div className="absolute left-8 top-5 flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-[13px] text-ink ring-1 ring-inset ring-gray-75">
              <Spinner className="size-3.5 text-muted" />
              <span className="max-w-[240px] truncate">{file}</span>
              <button type="button" aria-label="Cancel upload" onClick={() => setFile(null)} className="text-muted hover:text-ink">
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}
        </div>
        <div className="px-[19px] pb-4 pt-1">
          <p
            className={cn("px-1 text-[13px] tabular-nums", chars > MAX_CHARS ? "font-semibold text-red-500" : "text-muted")}
            aria-live="polite"
          >
            {chars.toLocaleString("en-US")} characters (limit {MAX_CHARS.toLocaleString("en-US")})
          </p>
          <div className="mt-3 flex items-center gap-3">
            {error ? (
              <p role="alert" className="flex-1 text-body-sm font-semibold text-red-500">
                {error}
              </p>
            ) : (
              <span className="flex-1" />
            )}
            <button
              type="button"
              onClick={() => input.current?.click()}
              aria-label="Upload a file"
              className="inline-flex size-10 items-center justify-center gap-2 rounded-full border border-gray-200 text-[13px] text-ink transition-colors hover:bg-black/5 focus-ring sm:size-auto sm:h-8 sm:border-0 sm:px-3"
            >
              <Upload className="size-[18px]" strokeWidth={1.6} aria-hidden />
              <span className="hidden sm:inline">Upload</span>
            </button>
            <input
              ref={input}
              type="file"
              accept=".txt,.md,.markdown,.pdf,.docx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </div>
      {ready === false ? (
        <p className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-body-sm text-ink">
          The plagiarism engine (source-check) is not loaded. Start the engine with engine/run.sh to check text.
        </p>
      ) : null}
      <button
        type="button"
        data-testid="plagiarism-check"
        onClick={check}
        disabled={busy}
        aria-busy={busy || undefined}
        className="mt-8 inline-flex h-12 w-full items-center justify-between gap-3 rounded-xl bg-ink px-[18px] text-[16px] font-medium text-white shadow-depth2 transition-colors hover:bg-gray-600 focus-ring disabled:opacity-90 sm:w-[256px]"
      >
        {busy ? "Starting check" : "Check for plagiarism"}
        {busy ? <Spinner className="size-4" /> : <ArrowRight className="size-5" strokeWidth={1.6} aria-hidden />}
      </button>
    </div>
  );
}
