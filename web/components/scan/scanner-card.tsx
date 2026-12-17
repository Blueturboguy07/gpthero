"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock, Upload, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Chip, type ChipTone } from "@/components/ui/chip";
import { Spinner } from "@/components/ui/spinner";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { examples as fetchExamples, errorMessage, extract } from "@/lib/scan/engine";
import { HALLUCINATION_EXAMPLES } from "@/lib/scan/hallucination-examples";
import { sourceCheckAvailable } from "@/lib/scan/source-check";
import { startScan, type ScanKind } from "@/lib/scan/store";
import type { ExampleText } from "@/lib/scan/types";
import { wordCount } from "@/lib/scan/analysis";
import { setConsent, setQuestionsOn, useConsent, useLabelPrefs, type InputKind } from "@/lib/scan/labels";
import { usePublik } from "@/components/publik/publik-provider";
import { ConsentCard } from "./consent-card";
import { DetectorRingIcon, SourceSpiralIcon } from "./icons";
import { PrivacyModal } from "./privacy-modal";
import { EMPTY_ROW, SourceRow, rowAnswer, type RowState } from "./source-row";

export const MIN_CHARS = 250;
export const MIN_WORDS = 40;
/** Engine limit per scan. */
export const MAX_CHARS = 60_000;
const ACCEPT = ".txt,.md,.markdown,.pdf,.docx";

interface ChipDef {
  key: string;
  label: string;
  short: string;
  tone: ChipTone;
  text: string;
}

function chipsFromExamples(list: ExampleText[]): ChipDef[] {
  const tone = (k: string): ChipTone => (k === "ai" ? "ai" : k === "human" ? "human" : "mixed");
  const label = (e: ExampleText) => (e.kind === "paraphrased" ? "Paraphrased by AI" : e.label);
  const order = (e: ExampleText) => ({ ai: 0, human: 1, mixed: 2, paraphrased: 3 })[e.kind as "ai"] ?? 4;
  return [...list]
    .sort((a, b) => order(a) - order(b))
    .map((e) => ({
      key: e.key,
      label: label(e),
      short: e.kind === "ai" ? "AI" : e.kind === "human" ? "Human" : e.kind === "mixed" ? "Mixed" : label(e),
      tone: tone(e.kind),
      text: e.text,
    }));
}

/**
 * Landing scanner card (ui-spec.md section e). Two modes: AI Detector and
 * Hallucination Detector. A scan stays in this tab: the button shows a loading
 * state, then the result opens at /scan.
 */
export function ScannerCard({
  initialMode = "ai",
  className,
  resultHref = "/scan",
}: {
  initialMode?: ScanKind;
  className?: string;
  resultHref?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [mode, setMode] = useState<ScanKind>(initialMode);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const [aiChips, setAiChips] = useState<ChipDef[]>([]);
  const [chipsError, setChipsError] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [sourceReady, setSourceReady] = useState<boolean | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  // F1 + F2 "who wrote this text?" (source-row.tsx). The ref holds the latest answer: a scan reads it when the
  // result arrives, because the user may answer while the scan runs.
  const [row, setRow] = useState<RowState>(EMPTY_ROW);
  const rowRef = useRef<RowState>(EMPTY_ROW);
  const [inputKind, setInputKind] = useState<InputKind>("paste");
  const prefs = useLabelPrefs();
  const publik = usePublik();
  // The hosted version has no training store: no "who wrote this text?" row and no consent card.
  const consent = useConsent(!publik.hosted);
  const updateRow = useCallback((next: RowState) => {
    rowRef.current = next;
    setRow(next);
  }, []);
  const focusScan = () =>
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>('[data-testid="scan-button"]')?.focus());

  useEffect(() => {
    let alive = true;
    fetchExamples()
      .then((list) => alive && setAiChips(chipsFromExamples(list)))
      .catch(() => alive && setChipsError(true));
    return () => {
      alive = false;
    };
  }, []);

  const chars = text.length;
  const overLimit = chars > MAX_CHARS;
  const chips: ChipDef[] =
    mode === "ai"
      ? aiChips
      : HALLUCINATION_EXAMPLES.map((e) => ({ key: e.key, label: e.label, short: e.label, tone: e.tone, text: e.text }));

  const loadExample = (c: ChipDef) => {
    setText(c.text);
    setError(null);
    updateRow(EMPTY_ROW);
    setInputKind("example");
    requestAnimationFrame(() => {
      if (areaRef.current) areaRef.current.scrollTop = 0;
    });
  };

  const handleFile = useCallback(
    async (f: File) => {
      // Hosted version: reading a file runs on the server, so the person signs in first.
      if (publik.hosted && !(await publik.requireSignIn())) return;
      uploadAbort.current?.abort();
      const ctrl = new AbortController();
      uploadAbort.current = ctrl;
      setFile(f.name);
      setError(null);
      try {
        const r = await extract(f, ctrl.signal);
        setText(r.text);
        updateRow(EMPTY_ROW);
        setInputKind("upload");
        if (r.warnings?.length) toast({ kind: "info", message: r.warnings.join(" ") });
        if (!r.meets_min_length) setError(`Please enter at least ${MIN_CHARS} characters to scan.`);
      } catch (e) {
        if ((e as Error).name !== "AbortError") toast({ kind: "error", message: errorMessage(e) });
      } finally {
        if (uploadAbort.current === ctrl) {
          setFile(null);
          uploadAbort.current = null;
        }
      }
    },
    [toast, updateRow, publik],
  );

  const trimmedText = text.trim();
  const meetsMin = useMemo(
    () => trimmedText.length >= MIN_CHARS && wordCount(trimmedText) >= MIN_WORDS,
    [trimmedText],
  );
  // The row shows only in AI mode, at the engine minimum, with questions on and not paused (plan section 4.2).
  const rowVisible = !publik.hosted && mode === "ai" && meetsMin && !prefs.asksOff && !prefs.paused && !row.skipped;

  const chooseConsent = (choice: "train" | "declined") => {
    updateRow({ ...rowRef.current, step: "saved" });
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-source-row]")?.focus());
    setConsent(choice).catch(() =>
      toast({ kind: "error", message: "The training store did not answer. Your choice was not saved." }),
    );
  };

  const scan = async () => {
    if (busy) return;
    const trimmed = text.trim();
    if (trimmed.length < MIN_CHARS) {
      setError(`Please enter at least ${MIN_CHARS} characters to scan.`);
      return;
    }
    if (mode === "ai" && wordCount(trimmed) < MIN_WORDS) {
      setError(`Please enter at least ${MIN_WORDS} words to scan.`);
      return;
    }
    if (chars > MAX_CHARS) {
      setError(`This text has ${chars.toLocaleString("en-US")} characters. The limit is ${MAX_CHARS.toLocaleString("en-US")}.`);
      return;
    }
    // Hosted version: a person who has not signed in sees the publik sign-in over the page first; the scan goes on after it.
    if (publik.hosted && !(await publik.requireSignIn())) return;
    if (mode === "hallucination") {
      const ok = await sourceCheckAvailable();
      setSourceReady(ok);
      if (!ok) {
        setError("The source check did not answer.");
        return;
      }
    }
    setError(null);
    setBusy(true);
    let moved = false;
    const timer = setTimeout(() => {
      moved = true;
      router.push(resultHref);
    }, 1500);
    const rec = await startScan({
      text,
      kind: mode,
      title: firstWords(text),
      inputKind,
      answer: () => rowAnswer(rowRef.current),
    });
    clearTimeout(timer);
    if (moved) return;
    if (rec.status === "error") {
      setBusy(false);
      // A publik answer (no credit, sign-in needed) already shows its own notice (lib/publik/client.ts).
      const publikCode = ["insufficient_credit", "sign_in_required", "publik_unreachable"].includes(rec.error?.code ?? "");
      if (!publikCode)
        toast({ kind: "error", message: rec.error?.message || "The scan failed.", action: { label: "Try again", onClick: () => void scan() } });
      else if (rec.error?.code === "insufficient_credit") setError(rec.error.message);
      return;
    }
    router.push(resultHref);
  };

  const scanLabel = mode === "ai" ? "Scan" : "Detect";

  return (
    <div ref={rootRef} className={cn("flex w-full flex-col", className)}>
      <div
        className={cn(
          "w-full rounded-2xl bg-white shadow-depth4 transition-shadow",
          dragOver && "ring-2 ring-blue-400 ring-offset-2 ring-offset-sand",
        )}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
      >
        <Tabs
          ariaLabel="Scanner mode"
          className="overflow-hidden rounded-t-2xl max-lg:h-auto max-lg:min-h-14"
          value={mode}
          onChange={(k) => {
            setMode(k as ScanKind);
            setError(null);
          }}
          items={[
            { key: "ai", label: "AI Detector", icon: <DetectorRingIcon /> },
            { key: "hallucination", label: "Hallucination Detector", icon: <SourceSpiralIcon /> },
          ]}
        />

        <div className="flex flex-col pt-4 sm:pt-6">
          <div className="relative">
            <label htmlFor="scanner-text" className="sr-only">
              Text to scan
            </label>
            <textarea
              id="scanner-text"
              ref={areaRef}
              value={text}
              readOnly={busy}
              aria-busy={busy || undefined}
              onChange={(e) => {
                setText(e.target.value);
                // A validation message belongs to the last Scan press; editing the text clears it.
                if (error) setError(null);
                // A new text gets a new question.
                if (!e.target.value) {
                  updateRow(EMPTY_ROW);
                  setInputKind("paste");
                }
              }}
              onPaste={(e) => {
                const el = e.currentTarget;
                if (el.selectionStart === 0 && el.selectionEnd === el.value.length) {
                  updateRow(EMPTY_ROW);
                  setInputKind("paste");
                }
              }}
              spellCheck={false}
              className={cn(
                "block h-[150px] w-full resize-none bg-transparent px-6 pt-2 text-[14px] leading-7 text-ink outline-none transition-opacity sm:h-[239px] sm:px-8",
                busy && "opacity-60",
              )}
            />
            {!text && !file ? (
              <div className="pointer-events-none absolute left-6 right-6 top-2 flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:left-8 sm:right-8">
                <span className="text-[14px] leading-7 text-placeholder">Paste your text or</span>
                <button
                  type="button"
                  className="pointer-events-auto inline-flex h-[26px] items-center gap-1 rounded-full bg-gray-75/50 px-3 text-label-xs text-ink transition-colors hover:bg-[#d1d5db] focus-ring"
                  onClick={() => inputRef.current?.click()}
                >
                  <Upload className="size-3.5" strokeWidth={1.75} aria-hidden />
                  <span className="hidden sm:inline">Upload files</span>
                  <span className="sm:hidden">Upload</span>
                </button>
              </div>
            ) : null}
            {file ? (
              <div className="absolute left-6 top-2 flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-1.5 text-[13px] text-ink ring-1 ring-inset ring-gray-75 sm:left-8">
                <Spinner className="size-3.5 text-muted" />
                <span className="max-w-[260px] truncate">{file}</span>
                <button
                  type="button"
                  aria-label="Cancel upload"
                  className="text-muted hover:text-ink"
                  onClick={() => {
                    uploadAbort.current?.abort();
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
            {chips.length === 0 && !chipsError ? (
              <span className="h-7 w-48 rounded-lg bg-gray-50 animate-pulse-soft" aria-hidden />
            ) : null}
            {chipsError && mode === "ai" ? <span className="text-body-sm text-muted">Examples need the engine.</span> : null}
            {chips.map((c, i) => {
              const compactHidden = mode === "ai" && !isCompactChip(chips, i);
              return (
                <Chip
                  key={c.key}
                  tone={c.tone}
                  disabled={busy}
                  onClick={() => loadExample(c)}
                  className={cn(compactHidden && "max-sm:hidden")}
                  title={`Load the ${c.label} example`}
                  data-example={c.key}
                >
                  <span className="max-sm:hidden">{c.label}</span>
                  <span className="sm:hidden">{mode === "ai" ? c.short : c.label}</span>
                </Chip>
              );
            })}
          </div>

          {rowVisible ? (
            row.step === "consent" ? (
              <ConsentCard onChoice={chooseConsent} />
            ) : (
              <SourceRow
                state={row}
                onChange={updateRow}
                consent={consent}
                onNeverAsk={() => {
                  setQuestionsOn(false);
                  toast({ kind: "info", message: "GPTHero will not ask again. You can turn the question on in Settings > Privacy." });
                  focusScan();
                }}
                onSkip={focusScan}
              />
            )
          ) : null}

          {mode === "hallucination" && sourceReady === false ? (
            <p className="mx-6 mb-3 rounded-lg bg-blue-50 px-3 py-2 text-body-sm text-ink sm:mx-8">
              GPTHero could not reach the source check. Make sure the engine runs, then click Detect again.
            </p>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-line px-6 py-4 sm:min-h-[77px] sm:flex-row sm:items-center sm:gap-3 sm:px-8">
            <div className="flex items-center gap-3">
              <span
                className={cn("text-body-sm tabular-nums lg:hidden xl:inline", overLimit ? "font-semibold text-red-500" : "text-muted")}
                aria-live="polite"
              >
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
              <div className="flex items-center gap-3">
                <Button
                  data-testid="upload-pdf-button"
                  variant="white"
                  size="lg"
                  disabled={busy || !!file}
                  onClick={() => inputRef.current?.click()}
                  icon={<Upload className="size-4" strokeWidth={1.75} aria-hidden />}
                  className="px-5 text-[15px] disabled:opacity-60"
                >
                  Upload PDF
                </Button>
                <Button data-testid="scan-button" variant="dark" size="lg" onClick={scan} loading={busy} arrow={!busy} className="min-w-[103px] px-5 text-[15px]">
                  {busy ? "Scanning" : scanLabel}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setPrivacy(true)}
        className="mx-auto mt-2 inline-flex items-center gap-1 rounded-sm px-1 text-label-sm font-normal text-muted transition-colors hover:text-ink focus-ring"
      >
        <Lock className="size-3" strokeWidth={2} aria-hidden />
        Privacy Guarantee
      </button>
      <PrivacyModal open={privacy} onClose={() => setPrivacy(false)} />
    </div>
  );
}

/** In compact mode (< 640px) only the first AI, human and mixed chip show. */
function isCompactChip(chips: ChipDef[], i: number): boolean {
  const tone = chips[i].tone;
  return chips.findIndex((c) => c.tone === tone) === i;
}

function firstWords(t: string): string {
  const w = t.trim().split(/\s+/).slice(0, 6).join(" ");
  return w.length > 48 ? w.slice(0, 48) + "..." : w || "Untitled document";
}
