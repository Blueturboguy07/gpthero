import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, SquarePen, Type } from "lucide-react";
import { AnnouncementBar } from "@/components/site/announcement-bar";
import { FaqBlock } from "@/components/site/blocks";
import { HandoffRedirect } from "@/components/writing-studio/landing/handoff-redirect";
import { ImproveCard } from "@/components/writing-studio/landing/improve-card";
import { VOCAB_EXAMPLES } from "@/components/writing-studio/landing/examples";
import { VocabExplorer, VocabSources } from "@/components/writing-studio/vocab/vocab-explorer";

export const metadata: Metadata = {
  title: "AI Vocabulary Checker",
  description: "Find the words and phrases that language models use far more often than people, and replace them.",
};

const STATS = [
  { value: "6,400+", label: "Words and phrases" },
  { value: "11,322", label: "Texts measured" },
  { value: "5", label: "Rewrite styles" },
];

const BANDS = [
  { band: "Very high", rule: "8 times or more", text: "Strong tells. Models reach for these far more often than people do.", tone: "#FBEFC4", ink: "#7A5B00" },
  { band: "High", rule: "4 to 8 times", text: "Common in model output. One or two are normal; many in a row stand out.", tone: "#FCF5DC", ink: "#8A6A08" },
  { band: "Moderate", rule: "2.5 to 4 times", text: "Slightly more common in AI text. Worth a look in a short piece.", tone: "#F6F3EA", ink: "#6B5F3A" },
  { band: "Low", rule: "Under 2.5 times", text: "On open lists of AI-typical words, but weak in our data. Hidden by default.", tone: "#F1F1F1", ink: "#727172" },
];

const STEPS = [
  { n: 1, title: "Paste your draft", text: "Paste at least 250 characters, or upload a .docx, .pdf or .txt file." },
  { n: 2, title: "See the matches", text: "Each match is highlighted in your text and listed with its band and how much more often models use it." },
  { n: 3, title: "Pick a replacement", text: "Open a match to get alternatives in five styles: academic, business, simple, casual and creative." },
];

const FAQ = [
  {
    q: "What is AI vocabulary?",
    a: "Words and phrases that language models use much more often than people, for example \"delve\", \"tapestry\" or \"plays a pivotal role\". GPTHero measured them on its own benchmark of AI and human texts and added four open lists.",
  },
  {
    q: "Does a match mean that the text was written by AI?",
    a: "No. People use these words too. The check shows style habits, and it does not change the AI score. Use the AI detector for a judgment about the whole text.",
  },
  {
    q: "How is \"x times more likely\" computed?",
    a: "For each phrase, GPTHero counts the share of AI documents that contain it and the share of human documents that contain it, and divides the two (with +1 smoothing). The word list uses 5,880 AI texts from 20 models and 5,442 human texts across 14 domains (11,322 texts). The detector benchmark on the research page leaves out 7 AI answers under 40 words, which are refusals or failed calls, so it has 11,315 texts.",
  },
  {
    q: "Where do the alternatives come from?",
    a: "From the language model set in the GPTHero engine (a local Ollama model, or an API provider). It reads the sentence around the match and suggests replacements in five styles. With Ollama, your text does not leave the computer.",
  },
  {
    q: "Why do some entries say \"Not in our data\"?",
    a: "They come only from an open list (for example a list of overused phrases in AI fiction). Our benchmark did not have enough examples to measure them, so they get the band Low or Moderate.",
  },
];

/** /ai-vocabulary: check a draft for AI-typical words and browse the list. */
export default function AiVocabularyPage() {
  return (
    <>
      <HandoffRedirect to="/ai-vocabulary/editor" from={["scan-vocab"]} />
      <AnnouncementBar />
      <section className="container-page">
        <div className="flex flex-col gap-8 pb-16 pt-8 sm:pt-12 lg:min-h-[651px] lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:pb-[60px] lg:pt-20">
          <div className="max-w-[560px]">
            <h1 className="text-[32px] font-semibold leading-[1.15] tracking-[-1px] text-gray-600 sm:text-[36px]">AI Vocabulary Checker</h1>
            <p className="mt-6 max-w-[440px] text-body-md text-muted">
              Some words show up far more often in AI text than in human writing. GPTHero finds them in your draft, shows how strong each one is and
              suggests plain replacements.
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
              href="/ai-vocabulary/editor"
              className="mt-8 inline-flex h-14 items-center gap-3 rounded-2xl border border-blue-100 bg-gradient-to-b from-white to-blue-50 px-6 text-[16px] font-medium text-blue-600 shadow-depth3 transition-shadow hover:shadow-depth4 focus-ring"
            >
              <SquarePen className="size-5" strokeWidth={1.75} aria-hidden />
              Open the full editor
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </div>
          <ImproveCard
            examples={VOCAB_EXAMPLES}
            to="/ai-vocabulary/editor"
            from="landing-vocab"
            actionLabel="Scan"
            toolLabel="AI Vocabulary"
            toolIcon={<Type className="size-4 text-blue-400" strokeWidth={1.75} aria-hidden />}
            className="lg:w-[550px] lg:shrink-0"
          />
        </div>
      </section>

      <section className="border-t border-line bg-sand-dark">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-[24px] font-medium leading-8 text-ink md:text-[28px]">Four bands, one question: how much more often do models use it?</h2>
          <p className="mt-3 max-w-[680px] text-body-md text-muted">
            Each match gets a band from the ratio between AI and human documents in our data. A text with many high-band matches reads like a
            model wrote it, even when a person did.
          </p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BANDS.map((b) => (
              <li key={b.band} className="rounded-2xl border border-line bg-white p-5">
                <span className="rounded-full px-2.5 py-1 text-[13px] font-medium" style={{ background: b.tone, color: b.ink }}>
                  {b.band}
                </span>
                <p className="mt-4 text-[20px] font-medium leading-7 text-ink">{b.rule}</p>
                <p className="text-[13px] text-muted">more likely in AI text</p>
                <p className="mt-3 text-body-sm text-muted">{b.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-[24px] font-medium leading-8 text-ink md:text-[28px]">How does the check work?</h2>
          <ol className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-3">
                <span className="text-[32px] font-medium leading-8 text-ink">{s.n}</span>
                <div>
                  <h3 className="text-[18px] font-medium leading-6 text-ink">{s.title}</h3>
                  <p className="mt-2 text-body-sm text-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-t border-line bg-[#E1E7F8]" id="list">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-[24px] font-medium leading-8 text-ink md:text-[28px]">Browse the list</h2>
          <p className="mt-3 max-w-[680px] text-body-md text-muted">
            Search any word to see its band, how much more often models use it, and in how many AI and human documents it appeared.
          </p>
          <div className="mt-8">
            <VocabExplorer />
          </div>
        </div>
      </section>

      <section className="border-t border-line">
        <div className="container-page py-16 md:py-20">
          <h2 className="text-[24px] font-medium leading-8 text-ink md:text-[28px]">Where the list comes from</h2>
          <p className="mt-3 max-w-[720px] text-body-md text-muted">
            GPTHero counted every word and phrase of one to three words in its benchmark and kept those that appear in AI text across many models,
            topics and prompts. Open lists from other projects fill the gaps. Each source keeps its license.
          </p>
          <div className="mt-8">
            <VocabSources />
          </div>
        </div>
      </section>

      <FaqBlock title={<>Questions about AI vocabulary</>} items={FAQ} />
    </>
  );
}
