import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { FaqBlock, FeatureRow, IntegrationTiles } from "@/components/site/blocks";
import { ScannerCard } from "@/components/scan/scanner-card";
import { AnnouncementBar } from "@/components/site/announcement-bar";
import { BibliographyArt, ClaimArt, SourceCheckOverviewArt, SuggestionArt } from "@/components/source-check/hallucination-art";
import { UseCaseCarousel } from "@/components/source-check/use-case-carousel";
import { isHosted } from "@/lib/publik/hosted";

export const metadata: Metadata = {
  title: "Hallucination Detector",
  description:
    "Check the references and factual claims in a text. GPTHero looks up each citation in open research indexes, flags the ones it cannot find, and suggests real sources.",
};

// Open indexes that the check looks up (plain wordmarks, no logos).
const INDEXES = ["Crossref", "OpenAlex", "arXiv", "Wikipedia", "Open Library", "DataCite"];

const FAQ = [
  {
    q: "What is the GPTHero source finder?",
    a: "The source finder is the part of the hallucination detector that looks for published work about a claim. For each claim it searches research indexes and an online encyclopedia, reads the abstracts, and lists the sources that support, debate or contradict the claim, with a short reason for each one.",
  },
  {
    q: "How do I use the source finder?",
    a: "Paste a text in the box at the top of this page and click Detect. In the result, open a claim and click \"Find sources for this claim\", or click \"Get relevant sources\" to search for all the claims that have no citation. You can also start from a plagiarism result: its \"Get relevant sources\" button opens the same search.",
  },
  {
    q: "Does the source finder use AI?",
    a: (isHosted() ? "Yes, in two places. A language model, reached through the publik API, finds the factual claims in your text and reads the abstracts to decide if a source supports a claim. The reference check itself does not use AI: it compares the DOI, title, authors and year with the published record." : "Yes, in two places. A local language model (Qwen 2.5, run by Ollama on your own computer) finds the factual claims in your text and reads the abstracts to decide if a source supports a claim. The reference check itself does not use AI: it compares the DOI, title, authors and year with the published record."),
  },
  {
    q: "Can the source finder check facts?",
    a: "It can tell you whether the sources it found support a claim, conflict with it, or give no clear answer. It does not say that a claim is true or false. A claim can be correct even when the indexes have no abstract about it, so check important claims yourself.",
  },
  {
    q: "Where do the sources come from?",
    a: "GPTHero uses free public indexes: Crossref and DataCite for DOIs, OpenAlex for papers and abstracts, arXiv for preprints, Open Library for books and Wikipedia for general facts. When an index does not answer, the reference shows \"Could not check\", never \"No record found\".",
  },
  {
    q: "Which citation styles can I copy?",
    a: "Each suggested or verified source has a \"Copy citation\" menu with MLA, APA, Chicago (author-date), IEEE and BibTeX. The menu shows a preview before you copy. Check the details before you use a citation: the records in the indexes are sometimes incomplete.",
  },
  {
    q: "Does it work in languages other than English?",
    a: (isHosted() ? "The reference check works for any language, because it compares identifiers, titles and names. The claim check and the source finder work best in English: the language model and most abstracts in the indexes are in English." : "The reference check works for any language, because it compares identifiers, titles and names. The claim check and the source finder work best in English: the local language model and most abstracts in the indexes are in English."),
  },
];

export default function Page() {
  return (
    <>
      <AnnouncementBar />
      <section className="container-page">
        <div className="flex flex-col gap-6 pb-14 pt-6 sm:pt-10 lg:min-h-[651px] lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:pb-[60px] lg:pt-20">
          <div className="max-w-[600px] lg:self-center">
            <Link
              href="/research"
              className="inline-flex h-8 items-center gap-2 rounded-full bg-sand-dark px-3.5 text-[12px] text-muted transition-colors hover:bg-sand-darker focus-ring lg:h-[31px]"
            >
              See our detector benchmark
              <ExternalLink className="size-3.5" strokeWidth={1.6} aria-hidden />
            </Link>
            <h1 className="mt-2 text-[32px] leading-[1.15] tracking-[-1.2px] text-ink sm:text-[38px] lg:text-[44px] lg:leading-[48px]">
              <span className="block font-medium">Hallucination Detector</span>
              <span className="block font-semibold">for Reliable Sources.</span>
            </h1>
            <p className="mt-10 hidden max-w-[590px] text-[16px] leading-6 text-muted sm:block">
              Check the references and factual claims in essays, reports and research papers. GPTHero looks up each citation in
              open research indexes, flags the ones it cannot find, and suggests real sources for the claims that need one.
            </p>
          </div>
          <ScannerCard
            initialMode="hallucination"
            resultHref="/hallucination-detector/scan"
            className="lg:w-[550px] lg:shrink-0"
          />
        </div>
      </section>

      <section className="container-page py-10" aria-label="Indexes that GPTHero checks">
        <p className="text-center text-label-sm uppercase text-ink">Checks references in</p>
        <div className="mx-auto mt-8 grid max-w-[1180px] grid-cols-2 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
          {INDEXES.map((name) => (
            <span
              key={name}
              className="flex h-10 items-center justify-center whitespace-nowrap text-[22px] font-semibold tracking-[-0.6px] text-gray-300"
            >
              {name}
            </span>
          ))}
        </div>
      </section>

      <section className="px-5 pt-10 md:px-8 lg:pt-16">
        <div className="mx-auto max-w-[1184px] divide-y divide-line">
          <FeatureRow
            className="pt-8 lg:pt-12"
            eyebrow="Bibliography scan"
            title={
              <span className="block text-[30px] font-medium leading-[38px] tracking-[-0.8px] md:text-[36px] md:leading-[48px]">
                Hallucination Detector - Check Sources &amp; Reference Lists
              </span>
            }
            text="The GPTHero hallucination detector finds references that do not exist and claims that no source supports. Check essays and papers against open research indexes before you grade, review or publish them."
            cta={{ label: "Try today", href: "/hallucination-detector/scan" }}
            media={<SourceCheckOverviewArt />}
          />
          <FeatureRow
            reverse
            title="Find Invented Citations & Fake Academic Sources"
            text="AI writing tools often write references that look real but point to papers that were never published. GPTHero looks up each entry by DOI, arXiv ID and title, and compares the title, authors and year field by field, so you do not have to search for each one."
            cta={{ label: "Start checking", href: "/hallucination-detector/scan" }}
            media={<BibliographyArt />}
          />
          <FeatureRow
            title="Sentence-Level Citation Verification"
            text="See the exact sentences that cite a missing or changed source, and the claims that no source supports. Spend your review time on the few citations that need it, not on every entry in the list."
            cta={{ label: "Try today", href: "/hallucination-detector/scan" }}
            media={<ClaimArt />}
          />
          <FeatureRow
            reverse
            title="Find New Sources for Missing Citations"
            text="Get suggestions of research papers and encyclopedia articles for claims without a citation. Each one shows if it supports, debates or contradicts the claim, and why."
            cta={{ label: "Search for sources", href: "/hallucination-detector/scan" }}
            media={<SuggestionArt />}
          />
        </div>
      </section>

      <UseCaseCarousel />

      <IntegrationTiles />

      <div className="border-t border-line bg-paper">
        <FaqBlock
          title={
            <>
              General FAQs
              <br className="hidden md:block" /> about the GPTHero
              <br className="hidden md:block" /> Source Finder
            </>
          }
          lead="Answers about how GPTHero checks references and claims, and how to read the result."
          items={FAQ}
        />
      </div>
    </>
  );
}
