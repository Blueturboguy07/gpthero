import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PenLine } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { FaqBlock, LogoStrip, SafeForSchools } from "@/components/site/blocks";
import {
  AuthorshipHeroMockup,
  EditorRecordingMockup,
  InvestigateMockup,
  PasteMockup,
  PlayerMockup,
  ShareMockup,
  TypingCardMockup,
} from "@/components/writing-studio/landing/authorship-mockups";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Authorship",
  description:
    "Writing Replay records every edit in the GPTHero editor. The Writing Report replays the draft, measures the typing rhythm and points out large pastes.",
};

const FAQ = [
  {
    q: "What is Writing Replay?",
    a: "Writing Replay is a recorder in the GPTHero editor. While you write, it saves each insert, delete and paste with a time stamp. The log becomes a Writing Report. Anyone who can reach your GPTHero server can open its link.",
  },
  {
    q: "What is the Writing Report?",
    a: "The Writing Report is a page built from the edit log. It has a player that rebuilds the document step by step, a timeline of edits and pastes, a typing analysis, a list of sessions and an AI scan of the final text.",
  },
  {
    q: "How does GPTHero record the writing process?",
    a: "The editor watches its own document changes. It does not read your keyboard outside the editor, it does not take screenshots and it does not use the camera or microphone. Only the text changes and their times go into the log.",
  },
  {
    q: "Where is the writing history stored?",
    a: (isHosted() ? "The browser keeps the current draft, and the log is saved on GPTHero's server for a while. GPTHero does not send it to an outside service." : "The browser keeps the current draft, and the log is saved to the GPTHero engine that you run. GPTHero does not send it to an outside service."),
  },
  {
    q: "What is the typing analysis?",
    a: "It is a heuristic score from five signals: the share of text that was typed, the rhythm of the keystrokes, the typing speed, the pauses and the corrections. It shows the weakest signal so that you can see why the score is low or high.",
  },
  {
    q: "Is the typing score proof that someone used AI?",
    a: "No. The score describes a pattern, not a cause. People paste their own notes, type fast or dictate. Use the report as a starting point for a conversation, never as the only reason for a decision.",
  },
  {
    q: "Does the Writing Report catch copy and paste?",
    a: "Yes. Every paste and drop goes into the log with its size and position. Pastes of 25 words or more get their own card, a dot on the timeline and an optional AI check of the pasted text.",
  },
  {
    q: "How does the 60-second replay work?",
    a: "The player rebuilds the text from the log. Long breaks are shortened to two seconds, and Watch in 60 s sets the speed so that the whole history plays in about one minute. You can also pick 1x, 4x, 16x or 60x and drag the slider.",
  },
  {
    q: "What does Investigate do?",
    a: (isHosted() ? "Investigate is a chat about the edit log. A language model, reached through the publik API, reads a summary of the sessions, pastes and deletions and answers with times and numbers from the log. It is told to treat signals as signals, not proof." : "Investigate is a chat about the edit log. A local language model reads a summary of the sessions, pastes and deletions and answers with times and numbers from the log. It is told to treat signals as signals, not proof."),
  },
  {
    q: "Can I share a Writing Report?",
    a: "Yes. Copy link copies a link to a read-only view of the report. This link works on this server only: anyone who can reach your GPTHero server can open it. Delete removes the report and its log from the engine.",
  },
  {
    q: "Can I write over several days?",
    a: "Yes. Continue writing opens the same draft and adds a new session to the log. The report shows each session on the timeline.",
  },
  {
    q: "Does Writing Replay work in other editors?",
    a: "Not yet. Recording works only in the GPTHero editor. A browser extension for other sites is planned but not built.",
  },
  {
    q: "Which languages does it support?",
    a: "The recorder works with any language because it logs characters. The typing analysis assumes a keyboard; the AI scan works best on English text.",
  },
  {
    q: "How much does it cost?",
    a: (isHosted() ? "Recording and playback cost nothing. Investigate uses a language model, and publik bills it by the tokens that it uses." : "Nothing. GPTHero is open source, and Writing Replay runs on your own server with no account and no usage limit."),
  },
  {
    q: "What are the limits of the Writing Report?",
    a: "It only sees what happened in the GPTHero editor. Text typed from a second screen looks like normal typing, and a person can paste their own earlier work. Read the whole report and talk with the writer.",
  },
];

/** Card with a dotted picture area on top and a title and text below. */
function ReportCard({ media, title, text, className }: { media: ReactNode; title: string; text: string; className?: string }) {
  return (
    <div className={`flex flex-col overflow-hidden rounded-2xl border border-line bg-white ${className ?? ""}`}>
      <div className="flex min-h-[220px] items-center justify-center border-b border-line bg-sand bg-[radial-gradient(#d7d4cb_1px,transparent_1px)] p-6 [background-size:18px_18px]">
        {media}
      </div>
      <div className="p-5">
        <h3 className="text-[16px] font-semibold leading-6 text-ink">{title}</h3>
        <p className="mt-2 text-[15px] leading-6 text-muted">{text}</p>
      </div>
    </div>
  );
}

function SectionHead({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="grid items-end gap-4 lg:grid-cols-[1fr_auto]">
      <h2 className="text-[30px] font-semibold leading-10 tracking-[-1px] text-gray-900 md:text-[36px] md:leading-[48px]">{title}</h2>
      <p className="max-w-[560px] text-body-md text-muted md:text-[16px] md:leading-7">{lead}</p>
    </div>
  );
}

/** /authorship: landing page for Writing Replay and the Writing Report. */
export default function AuthorshipPage() {
  return (
    <>
      <section className="container-page pb-14 pt-16 sm:pb-16 md:pt-24">
        <div className="text-center">
          <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[13px] font-medium uppercase tracking-[0.6px] text-ink shadow-depth0">
            <span className="size-1.5 rounded-full bg-ink" /> GPTHero Authorship
          </p>
          <h1 className="mx-auto mt-5 max-w-[720px] text-[36px] font-semibold leading-[44px] tracking-[-1px] text-ink sm:text-[48px] sm:leading-[56px]">
            Your draft has a history.
            <br />
            Let it speak for you.
          </h1>
          <p className="mx-auto mt-5 max-w-[640px] text-body-md text-muted md:text-[17px] md:leading-7">
            Writing Replay records each edit while you write in the GPTHero editor. Share the report, and a reader can watch the document grow
            from the first word to the last.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <ButtonLink href="/authorship/write" variant="dark" size="lg" icon={<PenLine className="size-4" />} data-testid="authorship-start">
              Start writing
            </ButtonLink>
            <ButtonLink href="#report" variant="white" size="lg" arrow>
              See how it works
            </ButtonLink>
          </div>
          <p className="mt-6 flex flex-wrap items-center justify-center gap-3 text-[14px] text-muted">
            <span>
              <span className="font-semibold text-ink">Open source</span> and free
            </span>
            <span className="h-4 w-px bg-line" aria-hidden />
            <span>
              {isHosted() ? (<><span className="font-semibold text-ink">Sign in with publik</span> to record or share</>) : (<><span className="font-semibold text-ink">No account</span> needed to record or share</>)}
            </span>
          </p>
        </div>
        <div className="mt-12">
          <AuthorshipHeroMockup />
        </div>
      </section>

      <div className="bg-white">
        <LogoStrip label="Built on open work" />
      </div>

      <div className="bg-white pb-20">
        <div className="container-page">
          <section className="border-t border-line pt-14 md:pt-20">
            <SectionHead
              title="Recording starts when you do"
              lead="Open the GPTHero editor and type. Each insert, delete and paste goes into a log on your own GPTHero engine, and one link shares the result."
            />
            <div className="mt-10 grid gap-4 lg:grid-cols-2">
              <ReportCard
                media={<EditorRecordingMockup />}
                title="In the GPTHero editor, nothing to switch on"
                text="Every draft keeps its writing history as you type. The Replay tab shows the live log, and the full report is one click away."
              />
              <ReportCard
                media={<ShareMockup />}
                title="One link for a reader"
                text="Share a read-only report with a teacher, an editor or a client. Come back the next day and the new session joins the same timeline."
              />
            </div>
          </section>

          <section id="report" className="mt-16 scroll-mt-20 border-t border-line pt-14 md:mt-20 md:pt-20">
            <SectionHead
              title="Read the Writing Report"
              lead="The report turns the edit log into facts a reader can check: a typing analysis, a fast replay, the pastes and a chat about the history."
            />
            <div className="mt-10 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
              <ReportCard
                media={<TypingCardMockup />}
                title="Typing rhythm, measured"
                text="Five signals (typed share, rhythm, speed, pauses and corrections) give a heuristic score, and the weakest one is named."
              />
              <ReportCard
                media={<PlayerMockup />}
                title="Any session in about 60 seconds"
                text="Long breaks shrink to two seconds, so an hour of work plays in a minute. Or choose a speed and drag to any point yourself."
              />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <ReportCard
                media={<PasteMockup />}
                title="Pastes stand out"
                text="Large insertions show as dots on the timeline and get their own card: when they came in, how long they were and what they said."
              />
              <ReportCard
                media={<InvestigateMockup />}
                title="Ask the edit log questions"
                text="Investigate answers with times and numbers from the log: where the big changes are, how the draft grew and what changed at the end."
              />
            </div>
          </section>
        </div>
      </div>

      <SafeForSchools title={isHosted() ? "Writing history stays with GPTHero" : "Writing history stays on your server"} />

      <FaqBlock
        title={
          <>
            Questions about
            <br />
            the Writing Report
          </>
        }
        lead="How Writing Replay records a draft, what the report shows and where its limits are."
        items={FAQ}
      />

      <section className="container-page pb-20">
        <div className="flex flex-col items-start gap-5 rounded-2xl border border-line bg-sand-dark px-6 py-6 sm:flex-row sm:items-center sm:justify-between md:px-8">
          <div>
            <p className="text-[16px] font-semibold text-ink">Try Writing Replay in the GPTHero editor</p>
            <p className="mt-1 text-[14px] text-muted">Free and open source. Recording starts with the first keystroke.</p>
          </div>
          <ButtonLink href="/authorship/write" variant="dark" size="md" arrow>
            Start writing, free
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
