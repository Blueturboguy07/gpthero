import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { FaqBlock, FeatureRow, IntegrationTiles } from "@/components/site/blocks";
import { ScannerCard } from "@/components/scan/scanner-card";
import { AnnouncementBar } from "@/components/site/announcement-bar";
import { AiHighlightMockup } from "@/components/source-check/illustrations";
import { UseCaseCarousel } from "@/components/source-check/use-case-carousel";

export const metadata: Metadata = {
  title: "Humanizer",
  description:
    "Scan a text. If GPTHero finds AI writing, press Humanize this text. GPTHero rewrites the text so that it reads like a person wrote it, then scans it again and shows the new result.",
};

const FAQ = [
  {
    q: "What does the GPTHero Humanizer do?",
    a: "The Humanizer rewrites a text so that it reads like a person wrote it. It keeps the meaning of the text. After the rewrite, GPTHero scans the new text again and shows you the new result.",
  },
  {
    q: "How do I use the Humanizer?",
    a: "Paste a text in the box at the top of this page and click Scan. If GPTHero finds AI writing in the text, press \"Humanize this text\" in the result. GPTHero then rewrites the text and scans it again.",
  },
  {
    q: "Does the meaning of my text stay the same?",
    a: "The rewrite aims to keep the meaning, the facts and the names. A rewrite can still change a detail. Read the result before you use it, and compare it with your original text.",
  },
  {
    q: "Does the Humanizer change the result of the AI detector?",
    a: "The new text gets a new scan, and the new result can be lower or higher than the first one. GPTHero shows you the new result as it is. A scan is an estimate, not a proof of who wrote a text.",
  },
  {
    q: "Do I have to scan the text first?",
    a: "Yes. The scan comes first, because the Humanizer works on the text that GPTHero scanned. The scan button on this page runs the same AI detection as on the home page.",
  },
  {
    q: "Which rules apply to the text that I submit?",
    a: "Use the Humanizer on your own writing, or on text that you have the right to change. Follow the rules of your school, your employer or your publisher about the use of AI tools.",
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
              <span className="block font-medium">Humanizer</span>
              <span className="block font-semibold">for Natural Writing.</span>
            </h1>
            <p className="mt-10 hidden max-w-[590px] text-[16px] leading-6 text-muted sm:block">
              Scan a text. If GPTHero finds AI writing, press &quot;Humanize this text&quot;. GPTHero rewrites the text so that it
              reads like a person wrote it, then scans it again and shows the new result.
            </p>
          </div>
          <ScannerCard initialMode="humanizer" className="lg:w-[550px] lg:shrink-0" />
        </div>
      </section>

      <section className="px-5 pt-10 md:px-8 lg:pt-16">
        <div className="mx-auto max-w-[1184px] divide-y divide-line">
          <FeatureRow
            className="pt-8 lg:pt-12"
            eyebrow="Scan, rewrite, scan again"
            title={
              <span className="block text-[30px] font-medium leading-[38px] tracking-[-0.8px] md:text-[36px] md:leading-[48px]">
                Humanizer - Rewrite AI Text in a Natural Voice
              </span>
            }
            text="GPTHero scans your text first. When it finds AI writing, the Humanizer rewrites the text and keeps the meaning. GPTHero then scans the new text and shows the new result next to your scan. Read the result before you use it."
            cta={{ label: "Try today", href: "/" }}
            media={<AiHighlightMockup />}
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
              <br className="hidden md:block" /> Humanizer
            </>
          }
          lead="Answers about how the Humanizer works, and how to read the result."
          items={FAQ}
        />
      </div>
    </>
  );
}
