"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Clipboard, Loader2, Play } from "lucide-react";
import { analyze, clock, LARGE_PASTE_WORDS } from "@/lib/writing-studio/analysis";
import { useStudio } from "../studio/context";
import { StatTiles, TypingAnalysis } from "./report-parts";
import { isHostedClient } from "@/lib/publik/client";

/** Replay tab of the writing studio: live typing analysis of this document and a link to the full Writing Report. */
export function ReplayPanel({ active }: { active: boolean }) {
  const { recorder, text, title } = useStudio();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const version = useSyncExternalStore(
    useCallback((fn: () => void) => (recorder ? recorder.subscribe(fn) : () => {}), [recorder]),
    () => (recorder ? `${recorder.events.length}|${recorder.state}|${recorder.id ?? ""}` : "none"),
    () => "none",
  );
  const a = useMemo(
    () => (recorder && active ? analyze({ events: recorder.events, sessions: recorder.sessions, text, base_text: recorder.baseText }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recorder, active, version, text],
  );
  if (!recorder || !a) return <div className="p-6" />;
  const large = a.pastes.filter((p) => p.words >= LARGE_PASTE_WORDS);

  const open = async () => {
    setOpening(true);
    await recorder.flush();
    setOpening(false);
    if (recorder.id) router.push(`/writing-report?id=${recorder.id}`);
  };

  return (
    <div className="flex flex-col gap-5 p-6" data-replay-panel>
      <div>
        <h2 className="text-[18px] font-semibold leading-7 text-ink">Writing replay</h2>
        <p className="text-[13px] leading-5 text-muted">
          GPTHero records how “{title}” is written: typing, pastes and edits, with time and position. {isHostedClient() ? "The log is saved on GPTHero's server for a while." : "The log is saved to your local engine."}
        </p>
      </div>
      <TypingAnalysis a={a} compact />
      <StatTiles a={a} />
      {large.length ? (
        <div>
          <h3 className="mb-2 text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Large pastes</h3>
          <ul className="flex flex-col gap-2">
            {large.slice(0, 4).map((p) => (
              <li key={p.event} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-[13px]">
                <Clipboard className="size-4 text-muted" />
                <span className="min-w-0 flex-1 truncate text-ink">{p.text.trim()}</span>
                <span className="shrink-0 text-muted">
                  {p.words} words · {clock(p.t)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => void open()}
        disabled={opening || (!recorder.id && !recorder.events.length)}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-white hover:bg-gray-600 disabled:bg-gray-75 disabled:text-muted"
        data-testid="open-report"
      >
        {opening ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Play writing report
      </button>
      {!recorder.id && !recorder.events.length ? (
        <p className="text-[12px] text-muted">Start typing. The replay is saved a few seconds after you stop.</p>
      ) : recorder.state === "error" ? (
        <p className="text-[12px] text-red-500">The log could not be saved: {recorder.error}. GPTHero tries again on the next change.</p>
      ) : null}
    </div>
  );
}
