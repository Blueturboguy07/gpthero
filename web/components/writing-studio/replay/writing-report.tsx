"use client";

import Link from "next/link";
import { BugButton } from "@/components/report/bug-button";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Activity, Check, ChevronRight, Link2, Loader2, MessageSquareText, PenLine, ScanSearch, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { GPTHeroMark } from "@/components/site/wordmark";
import { DetectorRingIcon } from "@/components/scan/icons";
import { detect, errorMessage } from "@/lib/scan/engine";
import { startScan } from "@/lib/scan/store";
import type { DetectResult } from "@/lib/scan/types";
import { analyze, analysisForChat, clock, LARGE_PASTE_WORDS } from "@/lib/writing-studio/analysis";
import { deleteReplay, investigate } from "@/lib/writing-studio/api";
import { saveDraft } from "@/lib/writing-studio/draft";
import type { ReplayRecord } from "@/lib/writing-studio/types";
import { ChatThread } from "../chat/chat-thread";
import { PasteCard, StatTiles, TypingAnalysis } from "./report-parts";
import { ReplayPlayer, type PlayerHandle } from "./replay-player";
import { isHostedClient } from "@/lib/publik/client";

type Side = "activity" | "investigate" | "scan";

/**
 * The Writing Report of one replay: player with timeline on the left; typing analysis, analytics,
 * activity (pastes, sessions), Investigate chat and an AI scan on the right.
 * `shared` = the read-only share view (/replay/[id]).
 */
export function WritingReport({ rec, shared = false }: { rec: ReplayRecord; shared?: boolean }) {
  const router = useRouter();
  const a = useMemo(() => analyze(rec), [rec]);
  const [side, setSide] = useState<Side>("activity");
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const player = useRef<PlayerHandle>(null);
  const started = new Date(rec.started_at);

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/replay/${rec.id}` : `/replay/${rec.id}`;
  const pastes = [...a.pastes].sort((x, y) => y.words - x.words);
  const large = pastes.filter((p) => p.words >= LARGE_PASTE_WORDS);
  const small = pastes.filter((p) => p.words < LARGE_PASTE_WORDS);

  return (
    <div className="flex h-dvh flex-col bg-sand" data-writing-report={rec.id}>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-[#FBFAF8] px-4 sm:px-6">
        <Link href={shared ? "/authorship" : "/replay"} className="flex items-center gap-2 rounded-md p-1 text-[14px] font-medium text-ink hover:bg-black/5">
          <GPTHeroMark className="size-6" />
          <span className="max-sm:hidden">GPTHero Writing Report</span>
        </Link>
        <ChevronRight className="size-4 text-muted" />
        <h1 className="min-w-0 flex-1 truncate text-[14px] text-ink">{rec.title || "Untitled Document"}</h1>
        {shared ? <span className="hidden rounded-full bg-gray-75 px-2 py-0.5 text-[12px] text-muted sm:inline">Shared view</span> : null}
        <BugButton />
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(shareUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* blocked */
            }
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-white"
          data-share-url={shareUrl}
          title="This link works on this server only."
        >
          {copied ? <Check className="size-4" /> : <Link2 className="size-4" />} {copied ? "Link copied" : "Copy link"}
        </button>
        <span className="hidden text-[12px] text-muted lg:inline">This link works on this server only.</span>
        {!shared ? (
          <>
            <button
              type="button"
              onClick={() => {
                saveDraft({ title: rec.title, text: rec.text, replayId: rec.id, updatedAt: Date.now() });
                router.push("/authorship/write");
              }}
              className="hidden h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-white sm:inline-flex"
            >
              <PenLine className="size-4" /> Continue writing
            </button>
            {confirmDelete ? (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={async () => {
                    await deleteReplay(rec.id).catch(() => null);
                    router.push("/replay");
                  }}
                  className="h-8 rounded-full bg-red-500 px-3 text-[13px] font-medium text-white"
                >
                  Delete replay
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} aria-label="Cancel" className="rounded-full p-1.5 text-muted hover:bg-black/5">
                  <X className="size-4" />
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Delete this replay" className="rounded-full p-2 text-muted hover:bg-black/5 hover:text-red-500">
                <Trash2 className="size-4" />
              </button>
            )}
          </>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <section className="flex min-h-[70vh] min-w-0 flex-1 flex-col p-3 sm:p-5 lg:min-h-0" aria-label="Replay">
          {rec.events.length ? (
            <ReplayPlayer ref={player} rec={rec} a={a} className="min-h-0 flex-1" />
          ) : (
            <div className="flex flex-1 items-center justify-center rounded-xl bg-white p-10 text-center text-[14px] text-muted shadow-depth1">
              This replay has no edits yet. Write in the GPTHero editor and the log fills up as you type.
            </div>
          )}
        </section>

        <aside className="flex min-h-0 w-full flex-col border-line bg-white lg:w-[440px] lg:shrink-0 lg:border-l" aria-label="Writing analysis">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="border-b border-line p-5">
              <h2 className="text-[20px] font-medium text-ink">Typing analysis</h2>
              <div className="mt-3">
                <TypingAnalysis a={a} />
              </div>
            </div>
            <div className="flex items-center gap-3 border-b border-line px-5 py-3 text-[13px]">
              {rec.author ? (
                <>
                  <span className="flex size-7 items-center justify-center rounded-full bg-[#E1E7F8] text-[12px] font-semibold text-blue-600">
                    {rec.author.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink">{rec.author}</span>
                </>
              ) : null}
              <span className={cn("text-muted", !rec.author && "flex-1")}>
                {a.totals.sessions} {a.totals.sessions === 1 ? "session" : "sessions"}
              </span>
              <span className="font-medium tabular-nums text-ink">{Math.round((1 - a.totals.pasteShare) * 100)}% typed</span>
            </div>
            <div className="border-b border-line p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="text-[15px] font-medium text-ink">Analytics</h3>
                <span className="font-mono text-[12px] text-muted">
                  {started.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}{" "}
                  {started.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}
                </span>
              </div>
              <div className="mt-3">
                <StatTiles a={a} />
              </div>
            </div>

            <div role="tablist" aria-label="Report sections" className="sticky top-0 z-10 flex border-b border-line bg-white px-3">
              {(
                [
                  ["activity", "Activity", <Activity key="a" className="size-4" />],
                  ["investigate", "Investigate", <MessageSquareText key="i" className="size-4" />],
                  ["scan", "AI scan", <DetectorRingIcon key="s" className="size-4" />],
                ] as const
              ).map(([k, l, icon]) => (
                <button
                  key={k}
                  role="tab"
                  type="button"
                  aria-selected={side === k}
                  onClick={() => setSide(k)}
                  className={cn("flex h-11 flex-1 items-center justify-center gap-1.5 border-b-2 text-[13px]", side === k ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink")}
                  data-tab={k}
                >
                  {icon} {l}
                </button>
              ))}
            </div>

            <div className="p-5">
              {side === "activity" ? (
                <div className="flex flex-col gap-5" data-activity>
                  {large.length ? (
                    <ul className="flex flex-col gap-2">
                      {large.map((p) => (
                        <PasteCard key={p.event} p={p} startedAt={rec.started_at} onJump={(x) => player.current?.seekEvent(x.event)} />
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-lg bg-human-50 px-3 py-2 text-[13px] text-human-700">No large pastes in this log.</p>
                  )}
                  {small.length ? (
                    <details className="text-[13px]">
                      <summary className="cursor-pointer text-muted hover:text-ink">
                        {small.length} smaller {small.length === 1 ? "paste" : "pastes"}
                      </summary>
                      <ul className="mt-2 flex flex-col gap-2">
                        {small.map((p) => (
                          <PasteCard key={p.event} p={p} startedAt={rec.started_at} onJump={(x) => player.current?.seekEvent(x.event)} />
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  <div>
                    <h3 className="mb-2 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Sessions</h3>
                    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line text-[13px]">
                      {sessionRows(rec).map((s) => (
                        <li key={s.n} className="flex items-center gap-3 px-3 py-2">
                          <span className="font-medium text-ink">Session {s.n}</span>
                          <span className="text-muted">
                            {clock(s.start)} to {clock(s.end)}
                          </span>
                          <span className="flex-1" />
                          <span className="tabular-nums text-muted">{s.edits.toLocaleString("en-US")} edits</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-[12px] leading-5 text-muted">
                    Typed {a.totals.typedChars.toLocaleString("en-US")} characters, pasted {a.totals.pastedChars.toLocaleString("en-US")}, deleted{" "}
                    {a.totals.deletedChars.toLocaleString("en-US")}
                    {a.totals.toolChars ? `, ${a.totals.toolChars.toLocaleString("en-US")} from accepted suggestions` : ""}
                    {a.totals.startWords ? `. ${a.totals.startWords.toLocaleString("en-US")} words were in the document when recording started` : ""}.
                  </p>
                </div>
              ) : side === "investigate" ? (
                <ChatThread
                  className="min-h-[360px]"
                  intro={
                    <p className="text-[13px] leading-5 text-muted">
                      {isHostedClient() ? "Ask about the writing history. Answers cite the log (pastes, sessions, timings) and come from a language model." : "Ask about the writing history. Answers cite the log (pastes, sessions, timings) and come from a local model."}
                    </p>
                  }
                  quick={["Show the clearest signs of AI use", "Which parts were pasted, and when?", "How did the draft change over time?"]}
                  placeholder="Ask about this writing history"
                  ask={(question, history, onText, signal) => investigate(rec.id, { question, history, analysis: analysisForChat(a) }, onText, signal)}
                />
              ) : (
                <AiScanCard text={rec.text} title={rec.title} />
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function sessionRows(rec: ReplayRecord) {
  const m = new Map<number, { n: number; start: number; end: number; edits: number }>();
  for (const e of rec.events) {
    const s = m.get(e.s) ?? { n: e.s + 1, start: e.t, end: e.t, edits: 0 };
    s.end = e.t;
    s.edits++;
    m.set(e.s, s);
  }
  return [...m.values()];
}

/** AI scan of the current text with the GPTHero detector (on demand). */
function AiScanCard({ text, title }: { text: string; title: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ status: "idle" | "running" | "done" | "error"; result?: DetectResult; error?: string }>({ status: "idle" });
  const words = (text.trim().match(/\S+/g) ?? []).length;
  const tooShort = text.trim().length < 250 || words < 40;
  const r = state.result?.document;
  return (
    <div className="flex flex-col gap-4" data-ai-scan>
      <p className="text-[13px] leading-5 text-muted">{isHostedClient() ? "Scan the current text of this document with the GPTHero AI detector, through the publik API." : "Scan the current text of this document with the GPTHero AI detector. The scan runs on this computer."}</p>
      {r ? (
        <div className="rounded-xl border border-line p-4">
          <p className="text-[13px] text-muted">AI probability</p>
          <p className="text-[28px] font-semibold leading-9 text-ink">{Math.round(r.ai_probability * 100)}%</p>
          <p className="mt-1 text-[14px] leading-6 text-ink">{r.result_message}</p>
          <p className="mt-1 text-[12px] text-muted">Confidence: {r.confidence}</p>
          <button
            type="button"
            onClick={() => {
              void startScan({ text, title });
              router.push("/scan");
            }}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] text-ink ring-1 ring-inset ring-line hover:bg-gray-50"
          >
            <ScanSearch className="size-4" /> Show AI sentences
          </button>
        </div>
      ) : null}
      {state.status === "error" ? <p className="text-[13px] text-red-500">{state.error}</p> : null}
      {tooShort ? (
        <p className="text-[13px] text-muted">The text needs at least 250 characters and 40 words for a scan.</p>
      ) : (
        <button
          type="button"
          disabled={state.status === "running"}
          onClick={async () => {
            setState({ status: "running" });
            try {
              setState({ status: "done", result: await detect(text) });
            } catch (e) {
              setState({ status: "error", error: errorMessage(e) });
            }
          }}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-white hover:bg-gray-600 disabled:opacity-60"
          data-testid="report-scan"
        >
          {state.status === "running" ? <Loader2 className="size-4 animate-spin" /> : <DetectorRingIcon className="size-4" />}
          {r ? "Scan again" : "Scan for AI"}
        </button>
      )}
    </div>
  );
}
