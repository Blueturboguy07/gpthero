"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronsRight, Copy, PenLine, Play, RotateCcw, SpellCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { ScanProgress } from "./scan-progress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { wordCount } from "@/lib/scan/analysis";
import { NO_HIGHLIGHT, mayScroll, type FocusScroll } from "@/lib/scan/focus-scroll";
import type { DetectResult } from "@/lib/scan/types";
import type { LabelSurface, SourceAnswer } from "@/lib/scan/labels";
import { keepTyped, typedDraft } from "@/lib/scan/typed-draft";
import { useHosted } from "@/components/publik/publik-provider";
import { leaveRun, openRun, sameText, stepLabel, useHumanizerRun } from "@/lib/scan/humanizer-run";
import { useDetails } from "@/lib/scan/humanizer-view";
import { changedRanges, changedWordCount } from "@/lib/scan/word-diff";
import { AiTab, sentenceMarks } from "./ai-tab";
import { useCopyText } from "./copy-text";
import { EditableHighlightedText, applySteps, diffStep, pushStep, type EditStep, type EditableTextHandle } from "./editable-text";
import { HighlightedText } from "./highlighted-text";
import { HumanizeDock } from "./humanize-button";
import { endWords, meaningLine } from "./humanize-panel";
import { DetectorRingIcon, FeedbackPenIcon, PlagiarismDocIcon } from "./icons";
import { FeedbackTab, PlagiarismTab, handoffText } from "./source-tabs";
import { beforeLosingWords, TypedWordsDialog, useTypedWords } from "./typed-words";
import { PACKAGE_AI_SEGMENTS, PACKAGE_TABS, mergeByKey } from "./extensions";
import type { AiSegment, Mark, ResultTab, ResultTabContext } from "./types";

export interface ResultViewProps {
  /** The text that was scanned. Engine offsets index into it. */
  text: string;
  /** JSON from POST /v1/detect (null while scanning, or when only a source check ran). */
  result: DetectResult | null;
  /** "running" shows skeletons, "error" shows the error card. Default "done". */
  status?: "running" | "done" | "error";
  error?: { code: string; message: string } | null;
  /** Extra tabs. A tab with a built-in key ("ai", "feedback", "plagiarism") replaces it. */
  tabs?: ResultTab[];
  /** Extra or replacement segments of the AI tab ("sentences", "patterns", "vocab"). */
  aiSegments?: AiSegment[];
  /** Extra content at the end of the AI tab. */
  aiExtra?: ReactNode;
  /** Tab to open first. Default: "ai". */
  initialTab?: string;
  /**
   * Re-scan with the edited text. Without it the Re-scan button is hidden.
   * `opts.withAi` is set by the buttons of the AI tab ("Scan for AI", "Try again"): the scan must include the AI check.
   */
  onRescan?: (text: string, opts?: { withAi?: boolean }) => void;
  /** "Scan this version" failed (no credit, no connection): back to the versions, which are paid. */
  onBack?: () => void;
  /** Called on every edit of the document text. */
  onTextChange?: (text: string) => void;
  /** The document pane is an editor: the user types in the scanned text and re-scans (default true). */
  editable?: boolean;
  /** Content above the document text (for example a title field). */
  documentHeader?: ReactNode;
  /** Hide the document pane and show only the panel. */
  panelOnly?: boolean;
  className?: string;
  /** Id of this scan in the labels store (/scan and the dashboard scan page): the AI tab records thumbs ratings. */
  scanId?: string;
  /** "scan_page" (default) or "dashboard" */
  labelSurface?: LabelSurface;
  /** The before-verdict answer of this scan, if any ("You said: ..." on the AI tab). */
  sourceAnswer?: SourceAnswer | null;
  /** Called after "Undo" on the "You said" line deleted the answer. */
  onAnswerUndone?: () => void;
  /**
   * Show the "Humanize this text" dock at the top of the document pane (for "ai" and "mixed" results, and not
   * while a humanizer run of this text exists). /scan sets it after the "who wrote this text?" dialog.
   */
  humanizeDock?: boolean;
  /** Scan `text` and start its rewrite: "Humanize this text" on a text that was edited after the scan. */
  onHumanize?: (text: string) => void;
}

const NO_TABS: ResultTab[] = [];

/** Words that the humanizer changed from the previous version (document pane, during a humanizer run). */
const DIFF_COLOR = "#DFEEFF";

const LEGENDS: Record<string, { color: string; label: string; underline?: boolean }[]> = {
  ai: [
    { color: "#F0C05C", label: "Likely AI" },
    { color: "#FDEFD5", label: "Weak AI signal" },
  ],
  human: [
    { color: "#83CFA0", label: "Strongly human" },
    { color: "#D0E6DE", label: "Likely human" },
  ],
  vocab: [{ color: "#D6E0FB", label: "AI-typical word" }],
  plagiarism: [{ color: "#E06E5C", label: "Matched an online source", underline: true }],
};

/**
 * The complete result view: document with highlights on the left, result
 * panel on the right (stacked below 1024px). Reused by /scan and /dashboard.
 * See docs/BUILD.md ("Result view contract").
 */
export function ResultView({
  text,
  result,
  status = "done",
  error,
  tabs = NO_TABS,
  aiSegments,
  aiExtra,
  initialTab,
  onRescan,
  onBack,
  onTextChange,
  editable = true,
  documentHeader,
  panelOnly,
  className,
  scanId,
  labelSurface,
  sourceAnswer,
  onAnswerUndone,
  humanizeDock,
  onHumanize,
}: ResultViewProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<string>(initialTab || "ai");
  // Changes that nobody scanned come back after a reload, the logo or Back. They belong to this scan only.
  const docId = `${scanId ?? ""} ${text}`;
  const [typed] = useState(() => (editable ? typedDraft("result") : null));
  const [current, setCurrent] = useState(typed?.of === docId ? typed.text : text);
  /** The edits since the scan, in order. They move the highlights with the text. */
  const [steps, setSteps] = useState<EditStep[]>(() => pushStep([], diffStep(text, current), text, current));
  const keptFor = useRef(docId);
  useEffect(() => {
    // A new scan has the changes now. The changes in another document stay.
    if (current !== text) keepTyped("result", current, docId);
    else if ([docId, keptFor.current].includes(typedDraft("result")?.of ?? "")) keepTyped("result", "");
    keptFor.current = docId;
  }, [docId, text, current]);
  const [marks, setMarks] = useState<Mark[] | null>(null);
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [tempMark, setTempMark] = useState<Mark | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const docRef = useRef<HTMLDivElement>(null);
  const scanWords = useMemo(() => wordCount(text), [text]);
  const editorRef = useRef<EditableTextHandle>(null);
  const marksRef = useRef<Mark[]>([]);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A new scan resets the editor text and the view (adjust state during render, no effect). A result that comes later for the
  // same text (the plagiarism page runs the AI check again after a reload) keeps the changes of the person.
  const [seen, setSeen] = useState({ text, result });
  if (seen.text !== text || seen.result !== result) {
    setSeen({ text, result });
    if (seen.text !== text) {
      setCurrent(text);
      setSteps([]);
    }
    setActiveMarkId(null);
    // The AI colors belong to the result before. Another tab (plagiarism) keeps its own marks: the AI scan can end after it.
    if (tab === "ai") setMarks(null);
  }

  // A humanizer run of this text: the document shows the selected version, read-only, without the old AI highlights.
  const run = useHumanizerRun();
  const kept = run && sameText(run.original, text) ? run : null;
  // Its panel is in the AI tab. Before a person sees that tab (the plagiarism page, a scan without an AI result), the
  // document stays the scanned text: a kept version there would not fit the findings, and nothing could close it.
  const [panelSeen, setPanelSeen] = useState(tab === "ai");
  if (tab === "ai" && !panelSeen) setPanelSeen(true);
  const hz = kept && !kept.closed && panelSeen && result ? kept : null;
  // Without "Show details" it stays the text of the person until the run ends, and no change is marked.
  const simple = !useDetails() && !!hz;
  const hzEnded = hz?.status === "done" || hz?.status === "stopped";
  const hzAt = !hz || (simple && !hzEnded) ? 0 : hz.cursor;
  const hzText = hz ? hz.versions[hzAt].text : null;
  const hzPrev = hz && !simple && hzAt > 0 ? hz.versions[hzAt - 1].text : null;
  const hzLong = !!hz && hz.parts.length > 1;
  const hzRanges = useMemo(() => (hzText !== null && hzPrev !== null ? changedRanges(hzPrev, hzText, hzLong) : []), [hzText, hzPrev, hzLong]);
  const hzMarks = useMemo<Mark[]>(() => hzRanges.map(([start, end], i) => ({ start, end, color: DIFF_COLOR, id: `hz-${i}`, className: "animate-hz-flash" })), [hzRanges]);
  // The kept run of this text comes back (a reload, or the same text again). Without its view a run waits.
  useEffect(() => {
    openRun(text);
    return () => leaveRun(text);
  }, [text]);
  const docText = hzText ?? current;

  const changed = current !== text;
  useTypedWords(!sameText(current, text));
  const defaultMarks = useMemo(() => (result ? sentenceMarks(result, "ai") : []), [result]);
  const shownMarks = useMemo(() => {
    const base = marks ?? defaultMarks;
    return tempMark ? [tempMark, ...base] : base;
  }, [marks, defaultMarks, tempMark]);
  useLayoutEffect(() => {
    marksRef.current = shownMarks;
  }, [shownMarks]);
  // While the text is edited, the highlights follow the unchanged sentences; edited sentences lose theirs.
  const liveMarks = useMemo(() => (changed ? applySteps(shownMarks, steps) : shownMarks), [changed, steps, shownMarks]);

  const scrollToMark = useCallback(
    (id: string, scroll: FocusScroll) => {
      requestAnimationFrame(() => {
        const el = docRef.current?.querySelector<HTMLElement>(`[data-mark-id="${CSS.escape(id)}"]`);
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
        if (!el && scroll === "always") toast({ kind: "info", message: NO_HIGHLIGHT });
      });
    },
    [toast],
  );

  const focusRange = useCallback(
    (start: number, end: number, scroll: FocusScroll = "always") => {
      const go = mayScroll(scroll);
      const hit = marksRef.current.find((m) => m.id !== "focus" && m.start <= start && start < m.end);
      // One flash at a time: the end of an earlier flash must not cut this one short.
      clearTimeout(flashTimer.current);
      setFlashId(hit?.id ?? null);
      setTempMark(hit?.id ? null : { start, end, color: "#D6E0FB", id: "focus" });
      if (go) scrollToMark(hit?.id ?? "focus", scroll);
      flashTimer.current = setTimeout(() => (hit?.id ? setFlashId(null) : setTempMark(null)), hit?.id ? 1600 : 2500);
    },
    [scrollToMark],
  );

  const ctx: ResultTabContext = useMemo(
    () => ({
      text,
      currentText: current,
      result,
      setMarks,
      focusRange,
      setTab,
      activeMarkId,
      setActiveMarkId,
      scanId,
      labelSurface,
      sourceAnswer,
      onAnswerUndone,
      onHumanizeEdited: onHumanize && (() => onHumanize(current)),
      showsRewrite: !panelOnly,
      rewrite: hzAt > 0 ? docText : undefined,
    }),
    [text, current, result, focusRange, activeMarkId, scanId, labelSurface, sourceAnswer, onAnswerUndone, onHumanize, panelOnly, docText, hzAt],
  );

  const segments = useMemo(() => [...PACKAGE_AI_SEGMENTS, ...(aiSegments ?? [])], [aiSegments]);
  const builtIn: ResultTab[] = useMemo(
    () => [
      {
        key: "ai",
        label: "Advanced",
        icon: <DetectorRingIcon />,
        render: (c) =>
          c.result ? (
            <AiTab ctx={c} segments={segments} extra={aiExtra} />
          ) : (
            <NoAiResult onRun={onRescan ? () => onRescan(c.currentText, { withAi: true }) : undefined} />
          ),
      },
      { key: "feedback", label: "Feedback", icon: <FeedbackPenIcon />, render: (c) => <FeedbackTab ctx={c} /> },
      { key: "plagiarism", label: "Plagiarism", icon: <PlagiarismDocIcon />, render: (c) => <PlagiarismTab ctx={c} /> },
    ],
    [segments, aiExtra, onRescan],
  );
  // Built-in tabs <- package slots (components/<key>/scan-extensions.tsx) <- `tabs` prop.
  const allTabs = useMemo(() => mergeByKey(builtIn, [...PACKAGE_TABS, ...tabs]), [builtIn, tabs]);
  const activeTab = allTabs.find((t) => t.key === tab) || allTabs[0];

  // Reset tab highlights when the tab changes; the tab sets its own marks.
  const switchTab = (k: string) => {
    setMarks(k === "ai" ? null : []);
    setTab(k);
  };

  const legendKey =
    tab === "ai"
      ? shownMarks.some((m) => m.id?.startsWith("v-"))
        ? "vocab"
        : shownMarks.some((m) => m.color && ["#83CFA0", "#A5DFBE", "#D0E6DE"].includes(m.color))
          ? "human"
          : "ai"
      : tab;
  const legend = LEGENDS[legendKey] || [];

  const copy = useCopyText();

  const docClass = result?.document.class;
  const dockClass = humanizeDock && status === "done" && !kept && (docClass === "ai" || docClass === "mixed") ? docClass : null;
  // The dock starts the run; the live panel shows in the AI tab, so open it and bring the panel into view.
  const onDockStart = () => {
    switchTab("ai");
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-testid="humanize-panel"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      ),
    );
  };

  const chars = docText.length;
  const words = wordCount(docText);

  const panel = (
    <aside
      className={cn(
        "relative flex min-h-0 flex-col bg-white max-lg:flex-none lg:border-l lg:border-line",
        panelOnly ? "w-full" : collapsed ? "lg:w-0 lg:overflow-hidden lg:border-l-0" : "w-full lg:w-[480px] lg:shrink-0 2xl:w-[520px]",
      )}
      aria-label="Scan result"
    >
      <div className="flex shrink-0 items-stretch border-b border-line bg-sand">
        <span className="flex w-10 shrink-0 items-center justify-center border-r border-line" aria-hidden>
          {status === "running" ? <Spinner className="size-4 text-ai-500" /> : <DetectorRingIcon className="size-5" />}
        </span>
        <Tabs
          ariaLabel="Result views"
          size="sm"
          value={activeTab.key}
          onChange={switchTab}
          items={allTabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon, dot: t.dot }))}
          className="[&>button]:gap-1 [&>button]:border-b-0 [&>button]:px-1"
        />
      </div>
      {/* Below 1024px the bar at the bottom stays on the screen: a button that gets the focus must stop above it. */}
      <div className="min-h-0 flex-1 max-lg:[&_:is(a,button)]:scroll-mb-20 lg:overflow-y-auto">
        {status === "running" && !result && activeTab.key === "ai" ? (
          <PanelSkeleton />
        ) : status === "error" && activeTab.key === "ai" ? (
          <div className="m-6 rounded-xl bg-red-50 p-5">
            <p className="text-[14px] font-semibold text-red-500">The scan did not finish</p>
            <p className="mt-1 text-[14px] leading-6 text-ink">{error?.message || "Unknown error."}</p>
            {onRescan ? (
              <Button variant="dark" size="sm" className="mt-3" onClick={() => onRescan(current, { withAi: true })}>
                Try again
              </Button>
            ) : null}
            {onBack ? (
              <Button variant="white" size="sm" className="ml-2 mt-3" onClick={() => beforeLosingWords(onBack)}>
                Back to the versions
              </Button>
            ) : null}
          </div>
        ) : (
          // ctx.focusRange reads marksRef, but only in event handlers, never during render.
          // eslint-disable-next-line react-hooks/refs
          activeTab.render(ctx)
        )}
      </div>
      <div className="sticky bottom-0 flex h-16 shrink-0 items-center justify-between gap-3 border-t border-line bg-white px-6">
        <div className="flex min-w-0 items-center gap-2">
          {simple ? null : hz ? (
            <span className="shrink-0 rounded bg-blue-75 px-2 py-0.5 text-[11px] font-medium text-blue-600">
              Version {hz.cursor + 1} of {hz.versions.length}
            </span>
          ) : (
            <span
              className={cn(
                "shrink-0 rounded px-2 py-0.5 text-[11px] font-medium",
                changed ? "bg-ai-100 text-ai-700" : "bg-gray-75 text-ink",
              )}
            >
              {changed ? "Text changed" : "Text up-to-date"}
            </span>
          )}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[12px] text-muted">
              {chars.toLocaleString("en-US")} characters · {words.toLocaleString("en-US")} words
            </span>
          </span>
        </div>
        {onRescan ? (
          <Button variant="dark" size="sm" className="h-9" disabled={!changed || status === "running" || !!hz} onClick={() => onRescan(current)}>
            Re-scan
          </Button>
        ) : null}
      </div>
    </aside>
  );

  if (panelOnly) return <div className={cn("flex min-h-0 flex-col", className)}>{panel}</div>;

  return (
    <div className={cn("flex min-h-0 flex-col overflow-y-auto bg-white lg:flex-row lg:overflow-hidden", className)}>
      {/* Below 1024px the simple view has the finished text at its top: the same text again below it helps nobody. */}
      <section
        className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col max-lg:order-2 max-lg:flex-none max-lg:border-t max-lg:border-line", simple && hzEnded && activeTab.key === "ai" && "max-lg:hidden")}
        aria-label="Document"
      >
        {dockClass && result ? (
          <HumanizeDock
            cls={dockClass}
            text={text}
            scanId={scanId}
            originalScan={{ ai_probability: result.document.ai_probability, class: result.document.class }}
            edited={!sameText(current, text)}
            onHumanizeEdited={ctx.onHumanizeEdited}
            onStart={onDockStart}
          />
        ) : null}
        <div ref={docRef} className="min-h-0 flex-1 lg:overflow-y-auto">
          <ScanProgress running={status === "running"} words={scanWords} />
          <div className="mx-auto w-full max-w-[720px] px-6 pb-16 pt-8 sm:px-8 sm:pt-10">
            {documentHeader}
            {hz && simple ? (
              <p className="no-print mb-4 text-[12px] text-muted" data-testid="humanize-doc-header">
                {hzEnded ? <span className="font-medium text-ink">{endWords(hz).title}</span> : hz.status === "running" ? "Your text. The new text shows here when it is ready." : "Your text. The humanizer waits for you in the Advanced tab."}
              </p>
            ) : hz ? (
              <div className="no-print mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted" data-testid="humanize-doc-header">
                <span className="font-medium text-ink">{hz.versions[hz.cursor].label}</span>
                {hz.cursor > 0 ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-3 w-5 rounded-[3px]" style={{ backgroundColor: DIFF_COLOR }} />
                    {changedWordCount(hzRanges, docText).toLocaleString("en-US")} words changed from the previous version
                  </span>
                ) : (
                  <span>Your text before the humanizer</span>
                )}
                {hz.cursor > 0 ? <span>{meaningLine(hz.versions[hz.cursor])}</span> : null}
                {hz.inFlight ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Spinner className="size-3 text-ai-500" />
                    {stepLabel(hz.round, hz.step, hz.sweep, hz.parts.length > 1 ? hz.part : undefined)} runs now
                  </span>
                ) : null}
              </div>
            ) : null}
            {hz ? (
              <HighlightedText key={hzAt} text={docText} marks={hzMarks} className="min-h-[50vh]" />
            ) : null}
            {!hz && legend.length && (result || marks?.length) ? (
              <div className="no-print mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
                <span className="font-medium text-ink">Highlights</span>
                {legend.map((l) => (
                  <span key={l.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-3 w-5 rounded-[3px]"
                      style={l.underline ? { borderBottom: `2px solid ${l.color}` } : { backgroundColor: l.color }}
                    />
                    {l.label}
                  </span>
                ))}
                <span className="text-muted">
                  {changed ? "· edited sentences have no highlight until the next scan" : "· click a sentence for details"}
                </span>
              </div>
            ) : null}
            {hz ? null : editable ? (
              <EditableHighlightedText
                ref={editorRef}
                value={current}
                marks={status === "running" ? [] : liveMarks}
                onChange={(v) => {
                  setSteps((st) => pushStep(st, diffStep(current, v), text, v));
                  setCurrent(v);
                  onTextChange?.(v);
                }}
                activeId={activeMarkId}
                flashId={flashId}
                onMarkClick={(m) => {
                  setActiveMarkId(m.id ?? null);
                  if (m.id?.startsWith("s-") && tab !== "ai") setTab("ai");
                }}
                readOnly={status === "running"}
                dimmed={status === "running"}
                onSubmit={onRescan && changed && status !== "running" ? () => onRescan(current) : undefined}
              />
            ) : (
              <HighlightedText
                text={text}
                marks={status === "running" ? [] : shownMarks}
                activeId={activeMarkId}
                flashId={flashId}
                onMarkClick={(m) => {
                  setActiveMarkId(m.id ?? null);
                  if (m.id?.startsWith("s-") && tab !== "ai") setTab("ai");
                }}
                className={cn(status === "running" && "opacity-60")}
              />
            )}
          </div>
        </div>
        <div className="no-print flex h-10 shrink-0 items-center gap-1 border-t border-line bg-white px-3 text-muted">
          <ToolButton label="Copy text" onClick={() => void copy(docText)}>
            <Copy className="size-4" />
          </ToolButton>
          <span className="mx-1 h-5 w-px bg-line" />
          {editable && !hz ? (
            <ToolButton label="Edit text" onClick={() => editorRef.current?.focus()}>
              <PenLine className="size-4" />
            </ToolButton>
          ) : null}
          {changed && !hz ? (
            <ToolButton
              label="Undo all edits"
              onClick={() => {
                setCurrent(text);
                setSteps([]);
              }}
            >
              <RotateCcw className="size-4" />
            </ToolButton>
          ) : null}
          <span className="flex-1" />
          <Link
            href="/grammar-check"
            onClick={() => handoffText(docText, "scan")}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[14px] font-medium text-green-500 hover:bg-green-50"
          >
            <SpellCheck className="size-4" /> Proofread
          </Link>
          <span className="mx-1 h-5 w-px bg-line" />
          <Tooltip content="Open the list of your saved writing replays. It does not replay this text." width={240}>
            <Link href="/replay" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[14px] font-medium text-ink hover:bg-gray-50">
              <Play className="size-4" /> <span className="max-sm:sr-only">Writing replays</span>
            </Link>
          </Tooltip>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Show result panel" : "Hide result panel"}
          className="no-print absolute right-0 top-1/2 z-10 hidden size-7 -translate-y-1/2 translate-x-1/2 items-center justify-center rounded-full border border-line bg-white text-ink shadow-depth1 hover:bg-gray-50 lg:flex"
        >
          <ChevronsRight className={cn("size-4 transition-transform", collapsed && "rotate-180")} />
        </button>
      </section>
      {panel}
      <TypedWordsDialog />
    </div>
  );
}

function ToolButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      aria-pressed={active}
      className={cn("flex size-8 items-center justify-center rounded-md hover:bg-gray-50 hover:text-ink focus-ring", active && "bg-gray-75 text-ink")}
    >
      {children}
    </button>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-5 px-6 py-5" aria-busy="true" aria-label="Scanning">
      <div className="h-6 w-40 rounded bg-gray-75 animate-pulse-soft" />
      <div className="flex items-center gap-4">
        <div className="size-[88px] rounded-full border-[6px] border-gray-75 animate-pulse-soft" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-1/2 rounded bg-gray-75 animate-pulse-soft" />
          <div className="h-5 w-full rounded bg-gray-75 animate-pulse-soft" />
          <div className="h-5 w-2/3 rounded bg-gray-75 animate-pulse-soft" />
        </div>
      </div>
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-7 w-24 rounded-full bg-gray-75 animate-pulse-soft" />
        ))}
      </div>
      <div className="h-[68px] rounded-xl bg-gray-75 animate-pulse-soft" />
      <div className="h-11 rounded-full bg-gray-75 animate-pulse-soft" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-12 rounded-lg bg-gray-75 animate-pulse-soft" />
      ))}
    </div>
  );
}

function NoAiResult({ onRun }: { onRun?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 p-6">
      <h2 className="text-[18px] font-semibold leading-7 text-ink">No AI scan yet</h2>
      <p className="text-[14px] leading-6 text-muted">This document was checked for sources only. Run an AI scan to see the verdict and the sentence highlights.</p>
      {onRun ? (
        <Button variant="dark" size="lg" arrow onClick={onRun}>
          Scan for AI
        </Button>
      ) : null}
    </div>
  );
}
