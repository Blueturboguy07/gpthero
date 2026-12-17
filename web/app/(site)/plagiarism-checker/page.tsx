import type { Metadata } from "next";
import Link from "next/link";
import { Code2, FileUp } from "lucide-react";
import { FaqBlock, FeatureRow } from "@/components/site/blocks";
import { PlagiarismScanner } from "@/components/source-check/plagiarism-scanner";
import {
  AiHighlightMockup,
  ClassroomMockup,
  CreatorArt,
  EducatorArt,
  MatchMockup,
  ResearcherArt,
  ShelfIcon,
  StepPasteMockup,
  StepScoreMockup,
  StepSourcesMockup,
  WriterArt,
} from "@/components/source-check/illustrations";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Plagiarism Checker",
  description:
    "Check text against web pages, encyclopedia articles and research abstracts. See the matched passages, the sources and the citations that are missing.",
};

const STEPS = [
  {
    n: "01",
    title: "Add your text to the GPTHero checker",
    text: "Paste the text or upload a file. Then click the check button to look for matching text.",
    media: <StepPasteMockup />,
  },
  {
    n: "02",
    title: "See how much of the text matches",
    text: "Get a similarity score that shows which part of the text also appears in sources online.",
    media: <StepScoreMockup />,
  },
  {
    n: "03",
    title: "Read the source report",
    text: "Open each matched source and copy a citation for it, so that every borrowed idea gets credit.",
    media: <StepSourcesMockup />,
  },
];

const AUDIENCES = [
  {
    title: "Writers and authors",
    text: "Make sure that your draft is your own and that no copied sentence slips in before you publish.",
    art: <WriterArt />,
  },
  {
    title: "Teachers and schools",
    text: "Support honest work in class and show students how and when to cite a source.",
    art: <EducatorArt />,
  },
  {
    title: "Researchers and scholars",
    text: "Compare your paper with published work and find the passages that need a reference before you submit.",
    art: <ResearcherArt />,
  },
  {
    title: "Teams and content creators",
    text: "Keep your website, product pages and campaigns original and avoid copyright problems with other sites.",
    art: <CreatorArt />,
  },
];

// What exists today: file upload and the local API (no extension, editor or classroom link).
const TOOLS = [
  { label: "File upload", href: "/dashboard", icon: FileUp, color: "text-blue-500" },
  { label: "API", href: "/developers", icon: Code2, color: "text-green-600" },
];

const FAQ = [
  {
    q: "What does a plagiarism checker do?",
    a: "A plagiarism checker compares a text with other texts. GPTHero searches the web, an online encyclopedia and research abstracts for phrases from your text. Then it aligns your text with each page it finds and marks the passages that are the same.",
  },
  {
    q: "How accurate is the GPTHero plagiarism checker?",
    a: "GPTHero marks a passage only when the words in your text and the words in the source are the same or almost the same. It finds copied text well. It finds close paraphrases less often, and it cannot see pages that a web search does not return, such as private documents or paid journals.",
  },
  {
    q: "Is the plagiarism checker free?",
    a: (isHosted() ? "The search itself is free: the checker uses free public search and free public indexes. In this hosted version, you sign in with publik to use it." : "Yes. GPTHero is open source and runs on your own computer or server. The checker uses free public search and free public indexes. It does not need an account or an API key."),
  },
  {
    q: "How do I check a text for plagiarism?",
    a: "Paste your text in the box above or upload a file, then click \"Check for plagiarism\". The check reads the matching pages, so it can take up to a minute. The result shows the score, the matched passages and the sources.",
  },
  {
    q: "Which sources does GPTHero compare my text with?",
    a: "GPTHero compares your text with public web pages, encyclopedia articles and research paper abstracts. Each source card shows the page title, the address and the matched words.",
  },
  {
    q: "Is text from an AI tool plagiarism?",
    a: "It depends on the rules of your school or workplace. Many schools ask you to say when you used an AI tool. Use the AI detector to see which sentences look AI generated, and the plagiarism checker to see which sentences match other sources.",
  },
  {
    q: "What does the similarity score mean?",
    a: "The score is the part of your text that matches one or more sources, in percent. A quote with quotation marks and a citation also counts as a match, so a high score does not always mean plagiarism. Read the matched passages before you decide.",
  },
  {
    q: "How can I avoid plagiarism?",
    a: "Put each quote in quotation marks and add a citation. Cite the source when you put an idea into your own words. Use the \"Copy citation\" button on a source card to get the citation in MLA, APA, Chicago, IEEE or BibTeX format.",
  },
];

export default function Page() {
  return (
    <>
      <section className="bg-[linear-gradient(180deg,#FBF7F5_0%,#E4EBFB_100%)]">
        <div className="mx-auto grid max-w-[1180px] grid-cols-1 items-center gap-10 px-5 pb-16 pt-12 md:px-8 lg:min-h-[670px] lg:grid-cols-[1fr_524px] lg:gap-16 lg:pb-[76px] lg:pt-[124px]">
          <div className="max-w-[480px] lg:pl-[24px]">
            <h1 className="text-[34px] font-semibold leading-[44px] tracking-[-0.5px] text-strong md:text-[36px] md:leading-[48px]">
              Fast Plagiarism
              <br className="hidden md:block" /> Checker
            </h1>
            <p className="mt-6 text-[15px] leading-6 text-ink md:mt-8 md:text-[16px]">
              Find copied text in seconds. The free GPTHero checker compares essays, reports and articles with sources
              online, marks each matching passage, and shows a clear similarity score with links to the sources.
            </p>
          </div>
          <PlagiarismScanner />
        </div>
      </section>

      <section className="bg-[#FBF7F5]">
        <div className="mx-auto max-w-[1440px] px-5 py-16 md:px-16 lg:py-[88px]">
          <h2 className="text-[24px] font-medium leading-8 text-strong md:text-[26px]">How does the plagiarism check work?</h2>
          <div className="mt-12 grid grid-cols-1 gap-12 md:grid-cols-3 md:gap-[132px] md:gap-y-12">
            {STEPS.map((s) => (
              <div key={s.n} className="flex flex-col">
                <div className="flex gap-4 px-2">
                  <span className="text-[36px] font-medium leading-[40px] text-strong">{s.n}</span>
                  <div className="pt-1">
                    <h3 className="text-[18px] font-medium leading-[26px] text-strong">{s.title}</h3>
                    <p className="mt-3 text-[15px] leading-[21px] text-ink">{s.text}</p>
                  </div>
                </div>
                <div className="mt-10 md:mt-auto md:pt-10">{s.media}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-[#FFE9E9]">
        <div className="mx-auto grid max-w-[1060px] grid-cols-1 gap-8 px-5 py-14 md:grid-cols-[1fr_620px] md:px-8 md:py-[96px]">
          <div className="flex items-center gap-4 self-start">
            <ShelfIcon className="h-[60px] w-[50px] text-strong" />
            <h2 className="text-[24px] font-medium text-strong">What is plagiarism?</h2>
          </div>
          <div className="text-[16px] leading-6 text-ink">
            <p className="underline underline-offset-2">
              &ldquo;Using another person&rsquo;s words, data or ideas as if they were your own, by putting them into your
              work without clear credit to the source, with or without that person&rsquo;s consent.&rdquo;
            </p>
            <p className="mt-4">
              The GPTHero plagiarism checker shows how much of your text is original, which passages also appear online,
              and on which pages they appear.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-[#DFE7F8]">
        <div className="mx-auto max-w-[1100px] px-5 py-16 md:px-8 md:py-[112px]">
          <h2 className="text-center text-[24px] font-medium text-strong md:text-[28px]">Who uses the plagiarism checker?</h2>
          <div className="mt-14 grid grid-cols-1 gap-12 sm:grid-cols-2 lg:mt-[110px] lg:grid-cols-4 lg:gap-10">
            {AUDIENCES.map((a) => (
              <div key={a.title}>
                <div className="flex h-[160px] items-end">{a.art}</div>
                <h3 className="mt-8 text-[18px] font-medium leading-6 text-strong">{a.title}</h3>
                <p className="mt-3 text-[14px] leading-6 text-ink">{a.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-[#FBF7F5] px-5 md:px-8">
        <div className="mx-auto max-w-[1100px] divide-y divide-line">
          <FeatureRow
            reverse
            title="Find AI-generated text too."
            text="Run the AI detector on the same text. Download a report that shows the AI and human sentences and a summary of the writing."
            media={<AiHighlightMockup />}
          />
          <FeatureRow
            title="How to avoid accidental plagiarism"
            text="Check your draft for text that matches sources online. Then add the quotation marks and citations that your sources need."
            media={<MatchMockup />}
          />
          <FeatureRow
            title="Use it with the tools you have."
            text={
              <>
                <p>Upload TXT, MD, PDF or DOCX files in the dashboard, or call the local API from your own scripts.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  {TOOLS.map((t) => (
                    <Link
                      key={t.label}
                      href={t.href}
                      className="inline-flex h-12 items-center gap-2 rounded-full border border-gray-300 px-6 text-[15px] text-ink transition-colors hover:bg-white focus-ring"
                    >
                      <t.icon className={`size-[18px] ${t.color}`} aria-hidden />
                      {t.label}
                    </Link>
                  ))}
                </div>
              </>
            }
            media={<ClassroomMockup />}
          />
        </div>
      </section>

      <div className="border-t border-line bg-[#FBF7F5]">
        <FaqBlock
          title="Plagiarism checker FAQ"
          lead="Answers about how the GPTHero plagiarism checker works and how to read the result."
          items={FAQ}
        />
      </div>
    </>
  );
}
