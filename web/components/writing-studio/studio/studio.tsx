"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { BalanceLink } from "@/components/publik/balance";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Bold,
  ChevronsRight,
  Copy,
  FilePlus2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  MoreVertical,
  Play,
  Redo2,
  SpellCheck,
  Type,
  Underline,
  Undo2,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { DetectorRingIcon, FeedbackPenIcon } from "@/components/scan/icons";
import { GPTHeroMark } from "@/components/site/wordmark";
import { errorMessage, extract } from "@/lib/scan/engine";
import { clearDraft, loadDraft, saveDraft, takeHandoff, titleFrom } from "@/lib/writing-studio/draft";
import { ReplayRecorder } from "@/lib/writing-studio/recorder";
import { EDITOR_CSS, StudioEditor, type EditorChange, type StudioEditorApi } from "../editor/studio-editor";
import { AskSelection } from "../proofread/ask-selection";
import { AiScanPanel } from "../aiscan/ai-scan-panel";
import { ProofreadPanel } from "../proofread/proofread-panel";
import { VocabStudioPanel } from "../vocab/vocab-studio-panel";
import { ReviewPanel } from "../review/review-panel";
import { ReplayPanel } from "../replay/replay-panel";
import { MIN_CHARS, StudioContext, type StudioCtx, type StudioOptions, type StudioSelection, type StudioTab } from "./context";
import { isHostedClient } from "@/lib/publik/client";

const TAB_LAYER: Record<StudioTab, string | null> = {
  scan: "ai",
  proofread: "grammar",
  vocab: "vocab",
  review: "review",
  replay: "paste",
};

const ALL_TABS: StudioTab[] = ["scan", "proofread", "vocab", "review", "replay"];

interface Boot {
  text: string;
  title: string;
  replayId: string | null;
  fromHandoff: boolean;
  template?: string;
}

function computeBoot(): Boot {
  const h = takeHandoff();
  if (h && h.text.trim()) {
    return { text: h.text, title: h.title || titleFrom(h.text), replayId: null, fromHandoff: true, template: h.template };
  }
  const d = loadDraft();
  if (d) return { text: d.text, title: d.title || "Untitled Document", replayId: d.replayId ?? null, fromHandoff: false };
  return { text: "", title: "Untitled Document", replayId: null, fromHandoff: false };
}

/**
 * The writing studio: a document editor with a side panel (AI scan, Proofread, AI Vocab, Expert review,
 * Writing replay). The same document follows the user across the studio routes (localStorage draft),
 * and every change is recorded for the Writing Report.
 */
export function WritingStudio({
  initialTab = "proofread",
  tabs = ALL_TABS,
  options = {},
  backHref = "/grammar-check",
  backLabel = "Back",
  embedded = false,
  className,
}: {
  initialTab?: StudioTab;
  tabs?: StudioTab[];
  options?: StudioOptions;
  backHref?: string;
  backLabel?: string;
  /** inside a page card: no top bar, fixed height from the parent */
  embedded?: boolean;
  className?: string;
}) {
  // The boot state reads sessionStorage and localStorage, so this component renders on the client only
  // (the route pages load it with next/dynamic and ssr: false).
  const [boot] = useState<Boot>(() => computeBoot());
  const [docKey, setDocKey] = useState(0);
  const [text, setText] = useState(boot.text);
  const [title, setTitleState] = useState(boot.title);
  const [api, setApi] = useState<StudioEditorApi | null>(null);
  const [tab, setTab] = useState<StudioTab>(tabs.includes(initialTab) ? initialTab : tabs[0]);
  const [visited, setVisited] = useState<Set<StudioTab>>(() => new Set([tabs.includes(initialTab) ? initialTab : tabs[0]]));
  const [selection, setSelection] = useState<StudioSelection | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [recorder, setRecorder] = useState<ReplayRecorder | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const docScroll = useRef<HTMLDivElement>(null);
  const clickHandlers = useRef(new Map<string, (id: string) => void>());
  const dropHandlers = useRef(new Map<string, (ids: string[]) => void>());
  const opts = useMemo<StudioOptions>(
    () => ({
      ...options,
      reviewerId: options.reviewerId ?? boot.template,
      autoProofread: options.autoProofread && boot.fromHandoff,
      autoReview: options.autoReview && boot.fromHandoff && !!(options.reviewerId ?? boot.template),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Recorder: resume the saved replay of this draft, or start a new one.
  useEffect(() => {
    let alive = true;
    const start = async () => {
      let rec: ReplayRecorder | null = null;
      if (boot.replayId) {
        try {
          rec = await ReplayRecorder.resume(boot.replayId);
          if (rec.text !== boot.text) rec = null; // the draft moved on without the log: start fresh
        } catch {
          rec = null;
        }
      }
      if (!rec) rec = new ReplayRecorder({ title: boot.title, text: boot.text, base_text: boot.text });
      rec.openSession();
      if (alive) setRecorder(rec);
    };
    void start();
    return () => {
      alive = false;
    };
  }, [boot]);

  useEffect(() => {
    if (!recorder) return;
    const save = () => void recorder.flush();
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      void recorder.flush();
    };
  }, [recorder]);

  // Keep the draft in localStorage.
  useEffect(() => {
    const t = setTimeout(() => saveDraft({ title, text, replayId: recorder?.id ?? null, updatedAt: Date.now() }), 400);
    return () => clearTimeout(t);
  }, [title, text, recorder]);
  const recState = useSyncExternalStore(
    useCallback((fn: () => void) => (recorder ? recorder.subscribe(fn) : () => {}), [recorder]),
    () => (recorder ? `${recorder.state}|${recorder.id ?? ""}|${recorder.events.length}` : "none"),
    () => "none",
  );

  useEffect(() => {
    if (recorder?.id) saveDraft({ title, text, replayId: recorder.id, updatedAt: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recState]);

  const onChange = useCallback(
    (c: EditorChange) => {
      recorder?.record(c, api?.getText() ?? "");
    },
    [recorder, api],
  );

  const setTitle = (t: string) => {
    setTitleState(t);
    recorder?.setTitle(t);
  };

  const switchTab = useCallback((t: StudioTab) => {
    setTab(t);
    setVisited((v) => (v.has(t) ? v : new Set([...v, t])));
  }, []);

  const newDocument = async () => {
    await recorder?.flush();
    clearDraft();
    const rec = new ReplayRecorder({ title: "Untitled Document", text: "" });
    rec.openSession();
    setRecorder(rec);
    setTitleState("Untitled Document");
    setText("");
    api?.setText("");
    setDocKey((k) => k + 1);
    setVisited(new Set([tab]));
  };

  const handleFile = async (f: File) => {
    setUploading(f.name);
    try {
      const r = await extract(f);
      if (!api) return;
      const cur = api.getText();
      // A file counts as a paste: the replay shows that this text did not come from typing.
      api.setText(cur.trim() ? cur.replace(/\s+$/, "") + "\n\n" + r.text : r.text, { record: true, via: "paste" });
      if (title === "Untitled Document") setTitle(f.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      toast({ kind: "error", message: errorMessage(e) });
    } finally {
      setUploading(null);
    }
  };

  const ctx: StudioCtx = useMemo(
    () => ({
      api,
      text,
      title,
      selection,
      tab,
      setTab: switchTab,
      recorder,
      onLayerClick: (layer, fn) => {
        if (fn) clickHandlers.current.set(layer, fn);
        else clickHandlers.current.delete(layer);
      },
      onLayerDropped: (layer, fn) => {
        if (fn) dropHandlers.current.set(layer, fn);
        else dropHandlers.current.delete(layer);
      },
      options: opts,
    }),
    [api, text, title, selection, tab, switchTab, recorder, opts],
  );

  const chars = text.trim().length;
  const empty = chars === 0;

  const tabItems = tabs.map((t) => TAB_ITEMS[t]);

  const panel = (
    <aside
      className={cn(
        "relative flex min-h-0 flex-col bg-white max-lg:flex-none max-lg:border-t max-lg:border-line lg:border-l lg:border-line",
        collapsed ? "lg:w-0 lg:overflow-hidden lg:border-l-0" : "w-full lg:w-[460px] lg:shrink-0 2xl:w-[480px]",
      )}
      aria-label="Writing tools"
    >
      {tabs.length > 1 ? (
        <Tabs
          ariaLabel="Writing tools"
          size="sm"
          value={tab}
          onChange={(k) => switchTab(k as StudioTab)}
          items={tabItems}
          className="shrink-0 max-[479px]:[&>button>span:first-child]:hidden max-[359px]:[&>button]:tracking-normal [&>button]:gap-1 [&>button]:px-0.5"
        />
      ) : null}
      <div className="relative min-h-0 flex-1 lg:overflow-y-auto">
        {tabs.map((t) =>
          visited.has(t) ? (
            <div key={`${t}-${docKey}`} hidden={t !== tab} className="min-h-full">
              <PanelFor tab={t} active={t === tab} />
            </div>
          ) : null,
        )}
      </div>
    </aside>
  );

  return (
    <StudioContext.Provider value={ctx}>
      <style>{EDITOR_CSS}</style>
      <div className={cn("flex min-h-0 flex-col bg-white", !embedded && "h-dvh", className)}>
        {!embedded ? (
          <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-[#FBFAF8] px-4 sm:px-6">
            <Link href={backHref} aria-label={backLabel} title={backLabel} className="flex items-center gap-2 rounded-md p-1 hover:bg-black/5 focus-ring">
              <GPTHeroMark className="size-6" />
            </Link>
            <span className="text-muted" aria-hidden>
              ›
            </span>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Document title</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => !title.trim() && setTitle("Untitled Document")}
                className="w-full max-w-[520px] truncate rounded-md bg-transparent px-2 py-1 text-[16px] font-medium text-ink outline-none hover:bg-black/[.03] focus:bg-white focus:ring-1 focus:ring-line"
              />
            </label>
            <RecordingChip recorder={recorder} />
            <BalanceLink className="max-sm:hidden" />
            <BugButton />
            <button
              type="button"
              onClick={() => void newDocument()}
              className="hidden h-8 items-center gap-1.5 rounded-full px-3 text-label-sm text-ink ring-1 ring-inset ring-line hover:bg-white sm:inline-flex focus-ring"
            >
              <FilePlus2 className="size-4" strokeWidth={1.75} /> New document
            </button>
          </header>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <section
            className="relative flex min-h-[60vh] min-w-0 flex-1 flex-col lg:min-h-0"
            aria-label="Document"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDragOver(true);
              }
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              const f = e.dataTransfer.files?.[0];
              if (f) {
                e.preventDefault();
                setDragOver(false);
                void handleFile(f);
              }
            }}
          >
            <div ref={docScroll} className="relative min-h-0 flex-1 overflow-y-auto">
              <div className="relative mx-auto w-full max-w-[760px] px-6 pb-24 pt-8 sm:px-10 sm:pt-12">
                <StudioEditor
                  key={docKey}
                  initialText={boot.text && docKey === 0 ? boot.text : ""}
                  onReady={setApi}
                  onTextChange={setText}
                  onChange={onChange}
                  onSelectionChange={setSelection}
                  showLayer={TAB_LAYER[tab]}
                  onMarkClick={(layer, id) => clickHandlers.current.get(layer)?.(id)}
                  onMarksDropped={(layer, ids) => dropHandlers.current.get(layer)?.(ids)}
                  className="min-h-[50vh]"
                />
                <AskSelection scrollRef={docScroll} />
              </div>
            </div>
            {empty ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-[92px] px-6">
                <div
                  className={cn(
                    "pointer-events-auto mx-auto flex max-w-[1000px] flex-wrap items-center justify-center gap-3 rounded-lg border border-dashed border-blue-400/50 bg-blue-50 px-4 py-6",
                    dragOver && "border-blue-400 bg-blue-100",
                  )}
                >
                  <span className="text-[14px] text-ink">Drag and drop or</span>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-blue-100 px-3.5 text-[12px] font-medium text-blue-500 hover:bg-[#c5d4fa] focus-ring"
                  >
                    {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" strokeWidth={2} />}
                    {uploading ? uploading : "Upload files"}
                  </button>
                  <span className="text-[12px] text-muted">.txt, .md, .pdf or .docx</span>
                </div>
              </div>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.markdown,.pdf,.docx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = "";
              }}
            />
            <div className="flex h-9 shrink-0 items-center justify-center gap-2 px-3 text-[12px] text-muted">
              {chars < MIN_CHARS ? <span>Enter at least {MIN_CHARS} characters to check</span> : null}
              <span className="rounded-full bg-gray-50 px-2 py-0.5 tabular-nums ring-1 ring-inset ring-gray-75">
                {text.length.toLocaleString("en-US")} characters · {countWords(text).toLocaleString("en-US")} words
              </span>
            </div>
            <Toolbar api={api} text={text} onProofread={() => switchTab("proofread")} onReplay={() => switchTab("replay")} hasProofread={tabs.includes("proofread")} hasReplay={tabs.includes("replay")} />
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Show the side panel" : "Hide the side panel"}
              className="absolute right-0 top-1/2 z-10 hidden size-7 -translate-y-1/2 translate-x-1/2 items-center justify-center rounded-full border border-line bg-white text-ink shadow-depth1 hover:bg-gray-50 lg:flex"
            >
              <ChevronsRight className={cn("size-4 transition-transform", collapsed && "rotate-180")} />
            </button>
          </section>
          {panel}
        </div>
      </div>
    </StudioContext.Provider>
  );
}

function countWords(t: string) {
  const m = t.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function PanelFor({ tab, active }: { tab: StudioTab; active: boolean }) {
  switch (tab) {
    case "scan":
      return <AiScanPanel active={active} />;
    case "proofread":
      return <ProofreadPanel active={active} />;
    case "vocab":
      return <VocabStudioPanel active={active} />;
    case "review":
      return <ReviewPanel active={active} />;
    case "replay":
      return <ReplayPanel active={active} />;
  }
}

const TAB_ITEMS: Record<StudioTab, { key: string; label: string; icon: ReactNode }> = {
  scan: { key: "scan", label: "AI Scan", icon: <DetectorRingIcon /> },
  proofread: { key: "proofread", label: "Proofread", icon: <SpellCheck className="text-green-500" /> },
  vocab: { key: "vocab", label: "AI Vocab", icon: <Type className="text-blue-400" /> },
  review: { key: "review", label: "Review", icon: <FeedbackPenIcon /> },
  replay: { key: "replay", label: "Replay", icon: <Play className="text-blue-400" /> },
};

function RecordingChip({ recorder }: { recorder: ReplayRecorder | null }) {
  const state = useSyncExternalStore(
    useCallback((fn: () => void) => (recorder ? recorder.subscribe(fn) : () => {}), [recorder]),
    () => recorder?.state ?? "idle",
    () => "idle",
  );
  if (!recorder) return null;
  const label =
    state === "saving" ? "Saving…" : state === "pending" ? "Recording" : state === "error" ? "Not saved" : state === "saved" ? "Saved" : "Recording";
  return (
    <Tooltip
      content={
        state === "error"
          ? `The writing log could not be saved: ${recorder.error ?? "engine offline"}. GPTHero tries again on the next change.`
          : (isHostedClient() ? "Writing Replay records your edits in this browser and saves them on GPTHero's server for a while." : "Writing Replay records your edits in this browser and saves them to your local GPTHero engine. Nothing leaves this computer.")
      }
      width={260}
    >
      <span
        className={cn(
          "hidden h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium sm:inline-flex",
          state === "error" ? "bg-red-50 text-red-500" : "bg-green-75 text-green-600",
        )}
      >
        <span className={cn("size-2 rounded-full", state === "error" ? "bg-red-500" : "bg-green-500", state === "pending" && "animate-pulse-soft")} />
        {label}
      </span>
    </Tooltip>
  );
}

function Toolbar({
  api,
  text,
  onProofread,
  onReplay,
  hasProofread,
  hasReplay,
}: {
  api: StudioEditorApi | null;
  text: string;
  onProofread: () => void;
  onReplay: () => void;
  hasProofread: boolean;
  hasReplay: boolean;
}) {
  const { toast } = useToast();
  const [styleOpen, setStyleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const ed = api?.editor;
  // re-render on selection and mark changes
  const [, force] = useState(0);
  useEffect(() => {
    if (!ed) return;
    const fn = () => force((x) => x + 1);
    ed.on("transaction", fn);
    return () => {
      ed.off("transaction", fn);
    };
  }, [ed]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ kind: "success", message: "Text copied." });
    } catch {
      toast({ kind: "error", message: "Copy failed. Your browser blocked the clipboard." });
    }
  };
  const link = () => {
    if (!ed) return;
    if (ed.isActive("link")) {
      ed.chain().focus().unsetLink().run();
      return;
    }
    const url = window.prompt("Link address (https://...)");
    if (url && /^https?:\/\//i.test(url)) ed.chain().focus().setLink({ href: url }).run();
  };
  return (
    <div className="relative flex h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-line bg-white px-2 text-ink scrollbar-none sm:px-4">
      <ToolBtn label="Copy text" onClick={copy}>
        <Copy className="size-[18px]" />
      </ToolBtn>
      <Sep />
      <ToolBtn label="Undo" onClick={() => ed?.chain().focus().undo().run()} disabled={!ed?.can().undo()}>
        <Undo2 className="size-[18px]" />
      </ToolBtn>
      <ToolBtn label="Redo" onClick={() => ed?.chain().focus().redo().run()} disabled={!ed?.can().redo()}>
        <Redo2 className="size-[18px]" />
      </ToolBtn>
      <span className="flex-1" />
      <div className="relative">
        <ToolBtn label="Text style" onClick={() => setStyleOpen((o) => !o)} active={styleOpen}>
          <Type className="size-[18px]" />
        </ToolBtn>
        {styleOpen ? (
          <Menu onClose={() => setStyleOpen(false)}>
            {(
              [
                ["Normal text", () => ed?.chain().focus().setParagraph().run(), ed?.isActive("paragraph")],
                ["Heading 1", () => ed?.chain().focus().toggleHeading({ level: 1 }).run(), ed?.isActive("heading", { level: 1 })],
                ["Heading 2", () => ed?.chain().focus().toggleHeading({ level: 2 }).run(), ed?.isActive("heading", { level: 2 })],
                ["Heading 3", () => ed?.chain().focus().toggleHeading({ level: 3 }).run(), ed?.isActive("heading", { level: 3 })],
              ] as [string, () => void, boolean | undefined][]
            ).map(([label, fn, on]) => (
              <MenuItem
                key={label}
                active={!!on}
                onClick={() => {
                  fn();
                  setStyleOpen(false);
                }}
              >
                {label}
              </MenuItem>
            ))}
          </Menu>
        ) : null}
      </div>
      <Sep />
      <ToolBtn label="Bold" onClick={() => ed?.chain().focus().toggleBold().run()} active={ed?.isActive("bold")}>
        <Bold className="size-[18px]" />
      </ToolBtn>
      <ToolBtn label="Italic" onClick={() => ed?.chain().focus().toggleItalic().run()} active={ed?.isActive("italic")}>
        <Italic className="size-[18px]" />
      </ToolBtn>
      <ToolBtn label="Underline" onClick={() => ed?.chain().focus().toggleUnderline().run()} active={ed?.isActive("underline")}>
        <Underline className="size-[18px]" />
      </ToolBtn>
      <ToolBtn label="Link" onClick={link} active={ed?.isActive("link")}>
        <Link2 className="size-[18px]" />
      </ToolBtn>
      <div className="relative">
        <ToolBtn label="More" onClick={() => setMoreOpen((o) => !o)} active={moreOpen}>
          <MoreVertical className="size-[18px]" />
        </ToolBtn>
        {moreOpen ? (
          <Menu onClose={() => setMoreOpen(false)}>
            <MenuItem
              onClick={() => {
                ed?.chain().focus().toggleBulletList().run();
                setMoreOpen(false);
              }}
              active={!!ed?.isActive("bulletList")}
            >
              <List className="size-4" /> Bulleted list
            </MenuItem>
            <MenuItem
              onClick={() => {
                ed?.chain().focus().toggleOrderedList().run();
                setMoreOpen(false);
              }}
              active={!!ed?.isActive("orderedList")}
            >
              <ListOrdered className="size-4" /> Numbered list
            </MenuItem>
            <MenuItem
              onClick={() => {
                ed?.chain().focus().toggleStrike().run();
                setMoreOpen(false);
              }}
              active={!!ed?.isActive("strike")}
            >
              <span className="w-4 text-center line-through">S</span> Strikethrough
            </MenuItem>
          </Menu>
        ) : null}
      </div>
      <span className="flex-1" />
      {hasProofread ? (
        <button
          type="button"
          onClick={onProofread}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[14px] font-medium text-green-500 hover:bg-green-50 focus-ring"
        >
          <SpellCheck className="size-4" /> Proofread
        </button>
      ) : null}
      {hasReplay ? (
        <>
          <Sep />
          <ToolBtn label="Writing replay" onClick={onReplay}>
            <Play className="size-[18px]" />
          </ToolBtn>
        </>
      ) : null}
    </div>
  );
}

function Sep() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />;
}

function ToolBtn({
  label,
  onClick,
  children,
  active,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md text-ink hover:bg-gray-50 focus-ring disabled:text-gray-200 disabled:hover:bg-transparent",
        active && "bg-gray-75",
      )}
    >
      {children}
    </button>
  );
}

function Menu({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(() => document.addEventListener("click", onClose, { once: true }), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("click", onClose);
    };
  }, [onClose]);
  return (
    <div role="menu" className="absolute bottom-10 left-1/2 z-30 w-48 -translate-x-1/2 rounded-xl border border-line bg-white p-1 shadow-depth3">
      {children}
    </div>
  );
}

function MenuItem({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[14px] text-ink hover:bg-gray-50", active && "font-semibold")}
    >
      {children}
    </button>
  );
}
