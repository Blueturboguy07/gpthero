import { ArrowUp, Bold, Clipboard, Italic, Link2, MessageSquareText, Pause, Play, Redo2, Timer, Underline, Undo2 } from "lucide-react";
import { DetectorRingIcon } from "@/components/scan/icons";
import { GPTHeroMark } from "@/components/site/wordmark";
import { TypingGauge } from "../replay/report-parts";

/** Hero mockup: the GPTHero editor in a browser frame with the AI scan side panel (own drawing, sample text). */
export function AuthorshipHeroMockup() {
  return (
    <div className="mx-auto w-full max-w-[1376px] overflow-hidden rounded-2xl border border-line bg-white shadow-depth4" aria-hidden>
      <div className="flex h-9 items-center gap-2 border-b border-line bg-[#F3F2EF] px-4">
        <span className="size-3 rounded-full bg-[#F26B5E]" />
        <span className="size-3 rounded-full bg-[#F6BE4F]" />
        <span className="size-3 rounded-full bg-[#5FC454]" />
        <span className="mx-auto rounded-md bg-white px-10 py-0.5 text-[11px] text-muted">your-gpthero-server/authorship/write</span>
      </div>
      <div className="flex items-center gap-3 border-b border-line px-5 py-2.5">
        <GPTHeroMark className="size-5" />
        <span className="text-[13px] font-medium text-ink">Why our street needs the garden grant</span>
        <span className="flex-1" />
        <span className="flex items-center gap-1.5 rounded-full bg-green-75 px-2.5 py-0.5 text-[11px] font-medium text-green-600">
          <span className="size-1.5 rounded-full bg-green-500" /> Recording
        </span>
      </div>
      <div className="flex h-[420px] bg-[#F8F8F6] sm:h-[480px]">
        <div className="flex-1 overflow-hidden px-6 pt-8 sm:px-16">
          <div className="mx-auto max-w-[620px] rounded-sm bg-white px-8 py-8 font-serif text-[13px] leading-6 text-ink shadow-depth1 sm:px-12">
            <p className="text-right text-[12px]">Ruiz 1</p>
            <p>Sam Ruiz</p>
            <p>Civics 210</p>
            <p className="mb-3">14 November</p>
            <p className="mb-3 text-center">Why Our Street Needs the Garden Grant</p>
            <p className="indent-8">
              Community gardens do more than grow vegetables. In our town, the garden on Pine Street became a place where neighbors who had
              never spoken started trading seeds and advice. I volunteered there every Saturday last summer, and I saw how a shared plot can
              change a block.
            </p>
            <p className="indent-8">
              Still, the garden has problems. Water is expensive, and only a few people do most of the work.{" "}
              <span className="bg-human-100">A small grant could pay for a rain barrel system and a shared tool shed,</span> so that the
              work no longer depends on three volunteers with their own hoses.
            </p>
            <p className="indent-8">
              The city council will decide in March. If the grant goes through, the plan is to add six raised beds for older neighbors and
              a weekly class for children from the school on the corner. A garden that more people can use is a garden that more people
              will protect.
            </p>
          </div>
        </div>
        <div className="hidden w-[300px] shrink-0 p-4 md:block">
          <div className="rounded-2xl border border-line bg-white p-4 shadow-depth3">
            <div className="flex items-center gap-2 text-[12px] font-medium text-ink">
              <DetectorRingIcon className="size-4" /> AI scan
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full border-4 border-human-500 text-[11px] font-semibold text-human-700">8%</span>
              <p className="text-[12px] leading-4 text-ink">
                <span className="font-semibold">8% AI probability.</span> This text is likely written by a person.
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-[11px] text-muted">
              Show AI sentences <span className="h-3.5 w-6 rounded-full bg-gray-200" />
            </div>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-[12px] text-ink">
              <Play className="size-3.5 text-blue-500" /> Play writing report
            </div>
            <div className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-[11px] text-muted">
              Ask about edits, wording or the log…
              <div className="mt-2 flex justify-end">
                <span className="flex size-6 items-center justify-center rounded-full bg-ink text-white">
                  <ArrowUp className="size-3.5" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "In the GPTHero editor" card picture: the editor bar with the recording chip. */
export function EditorRecordingMockup() {
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-line bg-white p-3 shadow-depth2" aria-hidden>
      <div className="flex items-center gap-2">
        <GPTHeroMark className="size-5" />
        <span className="flex-1 truncate text-[13px] font-medium text-ink">Lab report: seed growth</span>
        <span className="rounded-md border border-line px-2 py-0.5 text-[11px] text-ink">Scan</span>
        <span className="rounded-md border border-line px-2 py-0.5 text-[11px] text-ink">Replay</span>
      </div>
      <div className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-[11px] text-muted">
        <span className="size-1.5 rounded-full bg-green-500" /> Writing history saved automatically
        <span className="flex-1" />
        <span>31 min · 598 edits</span>
      </div>
      <div className="mt-2 flex gap-2 text-ink">
        {[Undo2, Redo2, Bold, Italic, Underline].map((I, i) => (
          <I key={i} className="size-3.5" />
        ))}
      </div>
    </div>
  );
}

/** "Share with one link" card picture: the share link and the saved sessions. */
export function ShareMockup() {
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-line bg-white p-3 shadow-depth2" aria-hidden>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate rounded-md bg-gray-50 px-2.5 py-1.5 font-mono text-[11px] text-ink">/replay/w-4fQ9xT2LkPa</span>
        <span className="inline-flex items-center gap-1 rounded-md bg-ink px-2.5 py-1.5 text-[11px] text-white">
          <Link2 className="size-3" /> Copy link
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-ink">
        <span className="rounded-full border border-line px-2.5 py-0.5">Session 1 · Mon 14:02 · 18 min</span>
        <span className="rounded-full border border-line px-2.5 py-0.5">Session 2 · Tue 09:40 · 13 min</span>
      </div>
      <p className="mt-2 text-[11px] text-muted">Shared view · read only · works on this server only</p>
    </div>
  );
}

/** Typing analysis card picture. */
export function TypingCardMockup() {
  return (
    <div className="w-full max-w-[360px] rounded-xl border border-line bg-white p-4 shadow-depth2" aria-hidden>
      <p className="text-[12px] font-medium text-ink">Typing analysis</p>
      <div className="mt-2 flex items-center gap-3">
        <TypingGauge typing={{ score: 74, label: "", detail: "", factors: [] }} size={124} />
        <div>
          <p className="text-[13px] font-semibold text-ink">Mostly natural typing</p>
          <p className="text-[11px] leading-4 text-muted">steady rhythm, pauses to think, and regular corrections</p>
        </div>
      </div>
      <div className="mt-3 flex gap-1.5 text-[11px] text-blue-600">
        <span className="rounded-md bg-blue-50 px-2 py-0.5">412 words · 31 min</span>
        <span className="rounded-md bg-blue-50 px-2 py-0.5">1 paste</span>
        <span className="rounded-md bg-blue-50 px-2 py-0.5">598 edits</span>
      </div>
    </div>
  );
}

/** 60-second player picture. */
export function PlayerMockup() {
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-line bg-white p-4 shadow-depth2" aria-hidden>
      <p className="truncate rounded bg-blue-100 px-1 text-[11px] text-ink">…whether it can afford not to.</p>
      <div className="mt-3 flex items-end gap-0.5">
        {[3, 6, 4, 8, 5, 2, 7, 9, 4, 3, 6, 8, 5, 4, 7, 3, 5, 6, 8, 4, 2, 6, 7, 5].map((h, i) => (
          <span key={i} className="w-full rounded-sm bg-[#8DA6EE]" style={{ height: h * 3 }} />
        ))}
      </div>
      <div className="mt-1 h-1 rounded-full bg-blue-500" />
      <div className="mt-3 flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-full bg-blue-500 text-white">
          <Pause className="size-4" />
        </span>
        <span className="flex-1" />
        <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink">16x</span>
        <span className="inline-flex items-center gap-1 rounded-full border border-ai-300 px-2 py-0.5 text-[11px] text-ink">
          <Timer className="size-3" /> Watch in 60 s
        </span>
      </div>
    </div>
  );
}

/** Paste on the timeline picture. */
export function PasteMockup() {
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-line bg-white p-4 shadow-depth2" aria-hidden>
      <div className="flex items-center gap-2 text-[10px] text-muted">
        <span className="w-10">Pastes</span>
        <div className="relative h-3 flex-1">
          <span className="absolute left-[58%] top-0 size-3 rounded-full bg-ai-500" />
        </div>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[10px] text-muted">
        <span className="w-10">Edits</span>
        <div className="flex h-3 flex-1 gap-0.5">
          <span className="h-full w-[55%] rounded-sm bg-human-300" />
          <span className="h-full w-[45%] rounded-sm bg-ai-200" />
        </div>
      </div>
      <div className="mt-3 rounded-lg border border-line p-2.5">
        <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
          <Clipboard className="size-3.5" /> Large paste <span className="font-normal text-muted">· 58 words (357 characters)</span>
        </p>
        <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-muted">
          Research suggests that community gardens can increase access to fresh produce, strengthen social ties…
        </p>
      </div>
    </div>
  );
}

/** Investigate chat picture. */
export function InvestigateMockup() {
  return (
    <div className="w-full max-w-[420px] rounded-xl border border-line bg-white p-4 shadow-depth2" aria-hidden>
      <div className="flex gap-1 text-[11px]">
        <span className="flex-1 rounded-md px-2 py-1 text-center text-muted">Activity</span>
        <span className="flex flex-1 items-center justify-center gap-1 rounded-md border border-line px-2 py-1 text-ink">
          <MessageSquareText className="size-3" /> Investigate
        </span>
      </div>
      <p className="ml-auto mt-3 w-fit rounded-lg bg-gray-50 px-2.5 py-1 text-[11px] text-ink">Which parts were pasted, and when?</p>
      <p className="mt-2 text-[11px] leading-4 text-ink">
        One signal stands out: paste #1 at 2:03 added 58 words in a single step, in session 1. Everything else in that session was typed
        with normal pauses. A paste is not proof by itself; it can come from the author&apos;s own notes.
      </p>
    </div>
  );
}
