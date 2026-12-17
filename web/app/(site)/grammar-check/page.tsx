import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, ChevronRight, GraduationCap, Megaphone, PenLine, School, SquarePen, UserRound } from "lucide-react";
import { AnnouncementBar } from "@/components/site/announcement-bar";
import { FaqBlock, FeatureRow, IntegrationTiles, LogoStrip } from "@/components/site/blocks";
import { HandoffRedirect } from "@/components/writing-studio/landing/handoff-redirect";
import { ImproveCard } from "@/components/writing-studio/landing/improve-card";
import { GRAMMAR_EXAMPLES } from "@/components/writing-studio/landing/examples";
import {
  AcceptStepMockup,
  AskMockup,
  FeedbackPopoverMockup,
  FeedbackStepMockup,
  PasteStepMockup,
} from "@/components/writing-studio/landing/mockups";
import { ProcessCircles, UseCaseCarousel, type ProcessStep, type UseCase } from "@/components/writing-studio/landing/sections";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Grammar Check",
  description: (isHosted() ? "Fix grammar, spelling and clarity. A rules engine runs in your browser and a language model finds the rest." : "Fix grammar, spelling and clarity. A rules engine runs in your browser and a local language model finds the rest."),
};

const STATS = [
  { value: "In browser", label: "Rules engine" },
  { value: "2 passes", label: (isHosted() ? "Rules + language model" : "Rules + local model") },
  { value: "0 uploads", label: "Text stays local" },
];

const STEPS: ProcessStep[] = [
  {
    word: "Content",
    title: "Get feedback on what you say",
    text: "A reviewer reads the whole draft and scores it against clear criteria. Each comment points to the sentence it is about, so you know where to start.",
    cta: { label: "Open a review", href: "/expert-feedback" },
    tone: { bg: "#E6ECFC", ring: "#8DA6EE", text: "#4466C9" },
  },
  {
    word: "Clarity",
    title: "Make each sentence clear",
    text: "The clarity pass finds wordy, vague and tangled sentences. It shows a shorter version next to the original. You decide which one stays.",
    cta: { label: "Try it", href: "/grammar-check/editor" },
    tone: { bg: "#E3F1E8", ring: "#7DBB95", text: "#1E6B3F" },
  },
  {
    word: "Grammar",
    title: "Catch every small mistake",
    text: "Rules check spelling, agreement, punctuation and word choice as soon as you paste. A language model then reads each sentence for errors that rules miss.",
    cta: { label: "Try it", href: "/grammar-check/editor" },
    tone: { bg: "#FBE7E3", ring: "#E79A8C", text: "#A23A26" },
  },
];

const HOW = [
  {
    n: 1,
    title: "Paste or upload your draft",
    text: "Paste text or upload a .docx, .pdf or .txt file. The check starts at 250 characters.",
    media: <PasteStepMockup />,
  },
  {
    n: 2,
    title: "Accept or dismiss each suggestion",
    text: "Each card shows the change in context. Accept it with one click, or dismiss it.",
    media: <AcceptStepMockup />,
  },
  {
    n: 3,
    title: "Go past grammar",
    text: "Ask about any sentence, check the readability numbers, or send the draft to a reviewer for feedback on content.",
    media: <FeedbackStepMockup />,
  },
];

const WHO = [
  {
    icon: <PenLine strokeWidth={1.25} />,
    tint: "#F4E6C8",
    title: "Students and writers",
    text: "Clean up essays, reports and stories before you hand them in. Learn from each correction.",
  },
  {
    icon: <School strokeWidth={1.25} />,
    tint: "#D9E4D6",
    title: "Teachers and schools",
    text: "Show students why a sentence is wrong and how to fix it, without rewriting their work for them.",
  },
  {
    icon: <Megaphone strokeWidth={1.25} />,
    tint: "#DCE3F5",
    title: "Teams that publish",
    text: "Check posts, emails and product copy fast. Keep a plain, consistent voice across the team.",
  },
];

const USES: UseCase[] = [
  {
    icon: <GraduationCap />,
    who: "Before a deadline",
    role: "Example use · student",
    text: "Paste the final draft, accept the spelling fixes, then read the clarity cards one by one. The long sentences get shorter.",
  },
  {
    icon: <BookOpenCheck />,
    who: "In a writing class",
    role: "Example use · teacher",
    text: "Open a student paragraph and highlight one sentence. Ask why it is unclear and talk through the answer together.",
  },
  {
    icon: <UserRound />,
    who: "On a product team",
    role: "Example use · editor",
    text: "Run release notes through the check before they ship. The readability card shows when the text gets too dense.",
  },
];

const FAQ = [
  {
    q: "Is the grammar check free?",
    a: "Yes. GPTHero is open source. The rules engine runs in your browser and the language model runs on the same computer as the server, so there is no cost per check.",
  },
  {
    q: "Where does my text go?",
    a: (isHosted() ? "The rules engine (Harper) checks the text inside your browser. The second pass sends the text to a language model through the publik API. The text goes to the language model providers that publik uses." : "The rules engine (Harper) checks the text inside your browser. The second pass sends the text to a local Ollama model on the GPTHero server. GPTHero does not send your text to an outside service."),
  },
  {
    q: "What is the difference between the two groups of suggestions?",
    a: "\"Correct grammar\" holds clear errors: spelling, agreement, punctuation and wrong words. \"Improve clarity\" holds optional rewrites for wordy or unclear sentences.",
  },
  {
    q: "Can I ask about one sentence only?",
    a: "Yes. Select text in the editor and click \"Ask about the selection\". The answer comes from the " + (isHosted() ? "language model" : "local model") + " and can include a rewrite that you can put back into the text.",
  },
  {
    q: "How accurate are the suggestions?",
    a: "Rules are precise for the errors they know. The language model finds more, but it can be wrong. Read each card before you accept it.",
  },
];

/** /grammar-check: landing page for the proofreading tool. */
export default function GrammarCheckPage() {
  return (
    <>
      <HandoffRedirect to="/grammar-check/editor" />
      <AnnouncementBar />
      <section className="container-page">
        <div className="flex flex-col gap-8 pb-16 pt-8 sm:pt-12 lg:min-h-[651px] lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:pb-[60px] lg:pt-20">
          <div className="max-w-[560px]">
            <h1 className="text-[32px] font-semibold leading-[1.15] tracking-[-1px] text-gray-600 sm:text-[36px]">Free Grammar Check</h1>
            <p className="mt-6 max-w-[430px] text-body-md text-muted">
              GPTHero checks spelling, grammar and clarity in one pass. You see each change in context and keep only the ones you want.
            </p>
            <dl className="mt-8 flex items-stretch">
              {STATS.map((s, i) => (
                <div key={s.label} className={i ? "border-l border-line pl-3 pr-3 sm:pl-5 sm:pr-8" : "pr-3 sm:pr-8"}>
                  <dt className="sr-only">{s.label}</dt>
                  <dd className="whitespace-nowrap text-[16px] font-medium leading-7 text-ink sm:text-[20px]">{s.value}</dd>
                  <dd className="text-[13px] leading-5 text-muted sm:text-[14px] sm:leading-6">{s.label}</dd>
                </div>
              ))}
            </dl>
            <Link
              href="/grammar-check/editor"
              className="mt-8 inline-flex h-14 items-center gap-3 rounded-2xl border border-blue-100 bg-gradient-to-b from-white to-blue-50 px-6 text-[16px] font-medium text-blue-600 shadow-depth3 transition-shadow hover:shadow-depth4 focus-ring"
            >
              <SquarePen className="size-5" strokeWidth={1.75} aria-hidden />
              Open the full editor
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </div>
          <ImproveCard examples={GRAMMAR_EXAMPLES} className="lg:w-[550px] lg:shrink-0" />
        </div>
      </section>

      <div className="bg-sand-dark">
        <LogoStrip label="Built on open work" />
      </div>

      <section className="container-page">
        <FeatureRow
          title={
            <>
              From grammar to content:
              <br className="max-sm:hidden" /> know what to fix next
            </>
          }
          text="GPTHero finds the small slips and the bigger problems in one place. Each card says what is wrong, where it is and how to fix it."
          cta={{ label: "Try today", href: "/grammar-check/editor" }}
          media={<FeedbackPopoverMockup />}
        />
      </section>

      <section className="border-t border-line">
        <div className="container-page py-16 md:py-24">
          <h2 className="mx-auto max-w-[760px] text-center text-[28px] font-medium leading-9 tracking-[-0.8px] text-ink md:text-[36px] md:leading-[44px]">
            Three steps from first draft to final copy
          </h2>
          <p className="mx-auto mt-3 max-w-[640px] text-center text-body-md text-muted md:text-body-lg">
            Work from the big picture down to the commas. Each step uses its own tool.
          </p>
          <ProcessCircles steps={STEPS} />
        </div>
      </section>

      <section className="border-t border-line">
        <div className="container-page">
          <FeatureRow
            reverse
            title={
              <>
                Need a second opinion?
                <br className="max-sm:hidden" /> Select a sentence and ask.
              </>
            }
            text="The editor has a chat built in. Select any passage and ask for a shorter version, a more formal tone or a grammar check of that part only."
            cta={{ label: "Try today", href: "/grammar-check/editor" }}
            media={<AskMockup />}
          />
        </div>
      </section>

      <section className="border-t border-line">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-[24px] font-medium leading-8 text-ink md:text-[28px]">How does the grammar check work?</h2>
          <ol className="mt-10 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
            {HOW.map((h) => (
              <li key={h.n} className="flex flex-col">
                <div className="flex gap-3">
                  <span className="text-[32px] font-medium leading-8 text-ink">{h.n}</span>
                  <div>
                    <h3 className="text-[18px] font-medium leading-6 text-ink">{h.title}</h3>
                    <p className="mt-2 text-body-sm text-muted">{h.text}</p>
                  </div>
                </div>
                <div className="mt-6">{h.media}</div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-[#E1E7F8]">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-center text-[24px] font-medium leading-8 text-ink md:text-[28px]">Who uses the grammar check?</h2>
          <div className="mx-auto mt-12 grid max-w-[1080px] grid-cols-1 gap-10 md:grid-cols-3">
            {WHO.map((w) => (
              <div key={w.title}>
                <div className="flex h-[140px] items-center justify-center">
                  <span
                    className="flex size-[120px] items-center justify-center rounded-3xl text-ink shadow-depth2 [&_svg]:size-14"
                    style={{ background: w.tint }}
                    aria-hidden
                  >
                    {w.icon}
                  </span>
                </div>
                <h3 className="mt-6 text-[16px] font-medium leading-6 text-ink">{w.title}</h3>
                <p className="mt-2 text-body-sm text-ink/80">{w.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <UseCaseCarousel title="Ways to use it" items={USES} />

      <div className="bg-[#E7F0EA]">
        <LogoStrip label="Open-source parts inside the grammar check" />
      </div>

      <IntegrationTiles />
      <FaqBlock title={<>Questions about the grammar check</>} items={FAQ} />
    </>
  );
}
